import type {ReaderMapScope} from './contracts.ts';
import type {ReaderPdfTextInfo,ReaderPdfTextSnapshot,ReaderPdfTextService} from './pdf-text.ts';

type PdfScope=Extract<ReaderMapScope,{kind:'pdf-pages'}>;
interface Options {
  element:HTMLElement;workId:string;sourceId:string;
  service:Pick<ReaderPdfTextService,'inspect'|'capture'>;
  savedPage:()=>number|undefined;
  isCurrent:()=>boolean;
  changed:()=>void;
}
const reason=(error:unknown)=>error instanceof Error?error.message:String(error);
/** Local-only preparation; a range change immediately withdraws authority to send its previous text. */
export class ReaderPdfRangePanel {
  private info?:ReaderPdfTextInfo;
  private prepared?:ReaderPdfTextSnapshot;
  private disposed=false;
  private attempted=false;
  private revision=0;
  private reading?:AbortController;
  constructor(private readonly options:Options){
    const {element}=options;element.className='reader-pdf-ai-range';element.dataset.readerPdfAiRange='';
    element.innerHTML='<div class="reader-pdf-ai-heading"><strong>PDF 取材范围</strong><span data-reader-pdf-ai-count></span></div>'+
      '<div class="reader-pdf-ai-fields"><label>起始页<input data-reader-pdf-ai-from type="number" min="1" step="1" inputmode="numeric" aria-label="PDF AI 起始页"></label>'+
      '<span aria-hidden="true">—</span><label>结束页<input data-reader-pdf-ai-to type="number" min="1" step="1" inputmode="numeric" aria-label="PDF AI 结束页"></label>'+
      '<button type="button" class="reader-button" data-reader-pdf-ai-read>读取所选页</button></div>'+
      '<p class="reader-source-caption">按 PDF 实际页码取材，不随左侧翻页自动改变。只读取文字层。</p>'+
      '<p class="reader-source-caption" data-reader-pdf-ai-status role="status"></p>';
    for(const name of ['from','to'])this.q<HTMLInputElement>(name).oninput=()=>{
      this.invalidate();this.status('范围已改变，点击「读取所选页」后用于问答和导图。');
    };
    this.q<HTMLButtonElement>('read').onclick=()=>{void this.read();};
    this.controls(false);
  }
  private q<T extends HTMLElement=HTMLElement>(name:string):T{return this.options.element.querySelector<T>('[data-reader-pdf-ai-'+name+']')!;}
  private current(revision=this.revision){return !this.disposed&&revision===this.revision&&this.options.isCurrent();}
  private invalidate(){++this.revision;this.reading?.abort();this.reading=undefined;this.prepared=undefined;this.controls(false);this.options.changed();}
  private status(message:string,error=false){const node=this.q('status');node.textContent=message;node.classList.toggle('reader-error',error);}
  private controls(busy:boolean){
    this.q<HTMLButtonElement>('read').disabled=busy;
    this.q<HTMLButtonElement>('read').textContent=busy?'正在读取…':this.info?'读取所选页':'重新读取 PDF';
    this.options.element.setAttribute('aria-busy',String(busy));
  }
  activate(){if(!this.attempted&&this.current())void this.start();}
  async start():Promise<void>{
    if(!this.current())return;
    this.attempted=true;
    const revision=++this.revision,controller=this.reading=new AbortController();this.controls(true);this.status('正在核对 PDF 页数…');
    try{
      const info=await this.options.service.inspect(this.options.workId,this.options.sourceId,{signal:controller.signal});
      if(!this.current(revision)){if(!this.disposed&&revision===this.revision){this.attempted=false;this.controls(false);}return;}
      if(info.workId!==this.options.workId||info.sourceDocumentId!==this.options.sourceId||!Number.isSafeInteger(info.pageCount)||info.pageCount<1)throw Error('PDF 资料归属或页数无法核验。');
      this.info=info;
      const remembered=this.options.savedPage(),page=remembered&&Number.isSafeInteger(remembered)&&remembered>0&&remembered<=info.pageCount?remembered:1;
      for(const name of ['from','to']){const input=this.q<HTMLInputElement>(name);input.value=String(page);input.max=String(info.pageCount);}
      this.q('count').textContent='共 '+info.pageCount+' 页';
      await this.read();
    }catch(error){if(!this.disposed&&revision===this.revision){this.status(reason(error),true);this.controls(false);this.options.changed();}}
  }
  private async read():Promise<void>{
    if(!this.current())return;
    if(!this.info){await this.start();return;}
    this.invalidate();
    const fromPage=this.q<HTMLInputElement>('from').valueAsNumber,toPage=this.q<HTMLInputElement>('to').valueAsNumber;
    if(!Number.isSafeInteger(fromPage)||!Number.isSafeInteger(toPage)||fromPage<1||toPage<fromPage||toPage>this.info.pageCount){
      this.status('请输入 1—'+this.info.pageCount+' 内的连续页码，结束页不得小于起始页。',true);return;
    }
    const revision=this.revision,controller=this.reading=new AbortController(),identity=this.info;
    this.controls(true);this.status('正在读取第 '+fromPage+'—'+toPage+' 页的文字…');
    try{
      const data=await this.options.service.capture(this.options.workId,this.options.sourceId,{fromPage,toPage,signal:controller.signal});
      if(!this.current(revision))return;
      if(data.workId!==identity.workId||data.sourceDocumentId!==identity.sourceDocumentId||data.attachmentDocumentId!==identity.attachmentDocumentId||
          data.assetPath!==identity.assetPath||data.sha256!==identity.sha256||data.pageCount!==identity.pageCount||
          data.fromPage!==fromPage||data.toPage!==toPage||!data.text.trim()||data.text.length>60000)throw Error('PDF 资料或取材范围已变化，请重新打开核对。');
      this.prepared=data;
      const empty=data.emptyPages??[],extra=empty.length?'；第 '+empty.join('、')+' 页没有可提取文字，可能是空白或扫描页。':'';
      this.status('已准备第 '+fromPage+(fromPage===toPage?'':'—'+toPage)+' 页 · '+data.text.length.toLocaleString()+' 字符'+extra);
    }catch(error){if(this.current(revision))this.status(reason(error),true);}
    finally{if(!this.disposed&&revision===this.revision){this.controls(false);if(!this.options.isCurrent())this.status('资料选择已变化，请重新读取所选页。');this.options.changed();}}
  }
  get snapshot():ReaderPdfTextSnapshot|undefined{return this.current()?this.prepared:undefined;}
  scope():PdfScope|null{
    const s=this.snapshot;
    return s?{kind:'pdf-pages',attachmentDocumentId:s.attachmentDocumentId,assetPath:s.assetPath,fileDigest:s.sha256,totalPages:s.pageCount,fromPage:s.fromPage,toPage:s.toPage}:null;
  }
  label():string{const s=this.snapshot;return s?'PDF 第 '+s.fromPage+(s.fromPage===s.toPage?'':'—'+s.toPage)+' 页':'请先读取 PDF 页码范围';}
  dispose(){if(this.disposed)return;this.disposed=true;++this.revision;this.reading?.abort();this.prepared=undefined;}
}
