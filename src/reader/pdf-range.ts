import {ReaderPdfWholePanel} from './pdf-whole-panel.ts';
import type {ReaderPdfWhole} from './pdf-whole.ts';
import type {ReaderPdfQuestionScope} from './pdf-question.ts';
import type {ReaderMapScope} from './contracts.ts';
import type {ReaderPdfTextInfo,ReaderPdfTextSnapshot,ReaderPdfTextService} from './pdf-text.ts';
import {checkedPdfTextCoverage} from './pdf-text.ts';

type PdfScope=Extract<ReaderMapScope,{kind:'pdf-pages'|'pdf-document'}>;
interface Options {
  whole?:ReaderPdfWhole;openModel?:(source:HTMLElement)=>void;
  element:HTMLElement;workId:string;sourceId:string;
  service:Pick<ReaderPdfTextService,'inspect'|'capture'>&Partial<Pick<ReaderPdfTextService,'recognize'|'ocrStatus'>>;
  savedPage:()=>number|undefined;
  isCurrent:()=>boolean;
  changed:()=>void;
}
const reason=(error:unknown)=>error instanceof Error?error.message:String(error);
function pageRanges(pages:readonly number[]):string{
  const ranges:string[]=[];
  for(let i=0;i<pages.length;){
    const start=pages[i];let end=start;i++;
    while(i<pages.length&&pages[i]===end+1)end=pages[i++];
    ranges.push(start===end?String(start):start+'—'+end);
    if(ranges.length===6&&i<pages.length){ranges.push('…');break;}
  }
  return ranges.join('、');
}
/** Local-only preparation; a range change immediately withdraws authority to send its previous text. */
export class ReaderPdfRangePanel {
  private info?:ReaderPdfTextInfo;
  private wholePanel?:ReaderPdfWholePanel;private mode:'whole'|'pages'='pages';
  private prepared?:ReaderPdfTextSnapshot;
  private disposed=false;
  private attempted=false;
  private revision=0;
  private reading?:AbortController;
  private ocrAvailable=false;
  private recognizing=false;
  private capability?:AbortController;
  constructor(private readonly options:Options){
    const {element}=options;element.className='reader-pdf-ai-range';element.dataset.readerPdfAiRange='';
    element.innerHTML='<div class="reader-pdf-ai-heading"><strong>PDF 取材范围</strong><span data-reader-pdf-ai-count></span></div>'+
      '<div class="reader-pdf-ai-fields"><label>起始页<input data-reader-pdf-ai-from type="number" min="1" step="1" inputmode="numeric" aria-label="PDF AI 起始页"></label>'+
      '<span aria-hidden="true">—</span><label>结束页<input data-reader-pdf-ai-to type="number" min="1" step="1" inputmode="numeric" aria-label="PDF AI 结束页"></label>'+
      '<button type="button" class="reader-button" data-reader-pdf-ai-read>读取所选页</button></div>'+
      '<p class="reader-source-caption">按 PDF 实际页码取材，不随左侧翻页自动改变。</p>'+
      '<div class="reader-pdf-ocr-actions"><button type="button" class="reader-button" data-reader-pdf-ai-ocr>OCR 识别所选页</button>'+
      '<button type="button" class="reader-button" data-reader-pdf-ai-stop hidden>停止识别</button></div>'+
      '<p class="reader-source-caption" data-reader-pdf-ai-ocr-hint>扫描页或提取不准时可用本地 OCR，每批最多 20 页。</p>'+
      '<p class="reader-source-caption" data-reader-pdf-ai-status role="status"></p>'+
      '<details class="reader-pdf-ai-preview" data-reader-pdf-ai-preview hidden><summary>查看提取文字</summary>'+
      '<p class="reader-source-caption" data-reader-pdf-ai-preview-note>仅展示提取的文字层；图片和图表未读取。长文本只预览开头。</p>'+
      '<pre data-reader-pdf-ai-preview-text tabindex="0" aria-label="PDF 提取文字预览"></pre></details>';
    for(const name of ['from','to'])this.q<HTMLInputElement>(name).oninput=()=>{
      this.invalidate();this.status('范围已改变，点击「读取所选页」后用于问答和导图。');
    };
    this.q<HTMLButtonElement>('read').onclick=()=>{void this.read();};
    this.q<HTMLButtonElement>('ocr').onclick=()=>{if(this.ocrAvailable)void this.read(true);};
    this.q<HTMLButtonElement>('stop').onclick=()=>{this.invalidate();this.status('已停止识别；已完成页会保留，再点 OCR 可继续。');};
    if(!options.service.recognize){this.q('ocr').hidden=true;this.q('ocr-hint').hidden=true;}
    this.controls(false);
    if(options.whole){
      const doc=element.ownerDocument,selected=doc.createElement('div'),whole=doc.createElement('div'),modes=doc.createElement('div');
      selected.append(...Array.from(element.childNodes));element.append(modes,whole,selected);selected.hidden=true;this.mode='whole';modes.className='reader-pdf-whole-modes';
      this.wholePanel=new ReaderPdfWholePanel({element:whole,savedPage:options.savedPage,service:options.whole,workId:options.workId,sourceId:options.sourceId,current:()=>this.current()&&this.mode==='whole',changed:options.changed,openModel:options.openModel});
      for(const [mode,label] of [['whole','整份资料'],['pages','指定页码']] as const){
        const button=doc.createElement('button');button.type='button';button.className='reader-button';button.textContent=label;button.dataset.pdfMode=mode;button.setAttribute('aria-pressed',String(mode==='whole'));modes.append(button);
        button.onclick=()=>{if(this.mode===mode)return;this.wholePanel?.pause();this.invalidate();this.mode=mode;selected.hidden=mode!=='pages';whole.hidden=mode!=='whole';
          for(const el of modes.querySelectorAll('button'))el.setAttribute('aria-pressed',String(el.dataset.pdfMode===mode));
          options.changed();if(mode==='whole')void this.wholePanel?.activate();else void this.start();};
      }
    }
  }
  private q<T extends HTMLElement=HTMLElement>(name:string):T{return this.options.element.querySelector<T>('[data-reader-pdf-ai-'+name+']')!;}
  private current(revision=this.revision){return !this.disposed&&revision===this.revision&&this.options.isCurrent();}
  private invalidate(){
    ++this.revision;this.reading?.abort();this.reading=undefined;this.prepared=undefined;this.recognizing=false;
    const preview=this.q<HTMLDetailsElement>('preview');preview.hidden=true;preview.open=false;this.q('preview-text').textContent='';
    this.controls(false);this.options.changed();
  }
  private status(message:string,error=false){const node=this.q('status');node.textContent=message;node.classList.toggle('reader-error',error);}
  private controls(busy:boolean){
    this.q<HTMLButtonElement>('read').disabled=busy;
    this.q<HTMLButtonElement>('read').textContent=busy&&!this.recognizing?'正在读取…':this.info?'读取所选页':'重新读取 PDF';
    this.q<HTMLButtonElement>('ocr').disabled=busy||!this.info||!this.ocrAvailable;
    this.q<HTMLButtonElement>('ocr').textContent=busy&&this.recognizing?'正在识别…':'OCR 识别所选页';
    this.q('stop').hidden=!busy||!this.recognizing;
    this.options.element.setAttribute('aria-busy',String(busy));
  }
  activate(){if(this.mode==='whole'){void this.wholePanel?.activate();return;}if(!this.attempted&&this.current())void this.start();}
  async start():Promise<void>{
    if(this.mode==='whole'){await this.wholePanel?.activate();return;}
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
      if(this.options.service.ocrStatus){
        this.capability?.abort();const capability=this.capability=new AbortController();
        void this.options.service.ocrStatus({signal:capability.signal}).then(status=>{
          if(this.disposed||capability!==this.capability||capability.signal.aborted)return;
          this.ocrAvailable=status.available;
          this.q('ocr-hint').textContent=status.available?status.message+' · 每批最多 20 页，已识别页可复用。识别期间请保持思源 OCR 为本地。':status.message;
          this.controls(this.options.element.getAttribute('aria-busy')==='true');
        }).catch(()=>{if(!this.disposed&&!capability.signal.aborted)this.q('ocr-hint').textContent='暂未取得 OCR 状态，可重新打开此资料重试。';});
      }
      await this.read();
    }catch(error){if(!this.disposed&&revision===this.revision){this.status(reason(error),true);this.controls(false);this.options.changed();}}
  }
  private async read(ocr=false):Promise<void>{
    if(!this.current())return;
    if(!this.info){await this.start();return;}
    this.invalidate();
    const fromPage=this.q<HTMLInputElement>('from').valueAsNumber,toPage=this.q<HTMLInputElement>('to').valueAsNumber;
    if(!Number.isSafeInteger(fromPage)||!Number.isSafeInteger(toPage)||fromPage<1||toPage<fromPage||toPage>this.info.pageCount){
      this.status('请输入 1—'+this.info.pageCount+' 内的连续页码，结束页不得小于起始页。',true);return;
    }
    if(ocr&&toPage-fromPage+1>20){this.status('每批 OCR 最多 20 页，请缩小范围；已完成页会保留。',true);return;}
    const revision=this.revision,controller=this.reading=new AbortController(),identity=this.info;this.recognizing=ocr;
    this.controls(true);this.status('正在读取第 '+fromPage+'—'+toPage+' 页的文字…');
    try{
      const data=ocr&&this.options.service.recognize?
        await this.options.service.recognize(this.options.workId,this.options.sourceId,{fromPage,toPage,signal:controller.signal,onProgress:p=>{
          if(this.current(revision))this.status('正在'+(p.cached?'复用':'识别')+'第 '+p.page+' 页 · 已完成 '+p.completed+'/'+p.total+' 页');
        }}):await this.options.service.capture(this.options.workId,this.options.sourceId,{fromPage,toPage,signal:controller.signal});
      if(!this.current(revision))return;
      if(data.workId!==identity.workId||data.sourceDocumentId!==identity.sourceDocumentId||data.attachmentDocumentId!==identity.attachmentDocumentId||
          data.assetPath!==identity.assetPath||data.sha256!==identity.sha256||data.pageCount!==identity.pageCount||
          data.fromPage!==fromPage||data.toPage!==toPage||!data.text.trim()||data.text.length>60000)throw Error('PDF 资料或取材范围已变化，请重新打开核对。');
      const coverage=checkedPdfTextCoverage(data.pages),empty=coverage.emptyPages;
      this.prepared=data;
      const extra=empty.length?'；'+empty.length+' 页没有可提取文字（第 '+pageRanges(empty)+' 页），可能是空白或扫描页。仅使用已提取部分。':'';
      this.status((empty.length?'部分可读：第 ':'已准备第 ')+fromPage+(fromPage===toPage?'':'—'+toPage)+' 页 · '+coverage.characters.toLocaleString()+' 字符'+(data.ocrPages?.length?' · OCR '+data.ocrPages.length+' 页，请核对文字':'')+extra);
      this.q('preview-note').textContent=data.ocrPages?.length?'包含本地 OCR 文字，请核对人名、数字和图表；识别结果不代表版式或含义准确。长文本只预览开头。':'仅展示提取的文字层；图片和图表未读取。长文本只预览开头。';
      this.q('preview-text').textContent=data.text.slice(0,2000)+(data.text.length>2000?'\n…（预览已省略后续文字）':'');
      this.q('preview').hidden=false;
    }catch(error){if(this.current(revision))this.status(reason(error),true);}
    finally{if(!this.disposed&&revision===this.revision){this.recognizing=false;this.controls(false);if(!this.options.isCurrent())this.status('资料选择已变化，请重新读取所选页。');this.options.changed();}}
  }
  get snapshot():ReaderPdfTextSnapshot|undefined{return this.current()?this.prepared:undefined;}
  scope():PdfScope|null{
    if(this.mode==='whole')return this.wholePanel?.ready?.scope??null;
    const s=this.snapshot;
    return s?{kind:'pdf-pages',attachmentDocumentId:s.attachmentDocumentId,assetPath:s.assetPath,fileDigest:s.sha256,totalPages:s.pageCount,fromPage:s.fromPage,toPage:s.toPage}:null;
  }
  questionScope():ReaderPdfQuestionScope|null{
    if(this.mode==='whole')return this.wholePanel?.ready?.questionScope??null;
    const s=this.snapshot;return s?{kind:'pdf-pages',attachmentDocumentId:s.attachmentDocumentId,sha256:s.sha256,fromPage:s.fromPage,toPage:s.toPage}:null;
  }
  label():string{if(this.mode==='whole')return this.wholePanel?.ready?'整份 PDF · '+this.wholePanel.ready.document.pageCount+' 页':'请先完成全文分析';const s=this.snapshot;return s?'PDF 第 '+s.fromPage+(s.fromPage===s.toPage?'':'—'+s.toPage)+' 页':'请先读取 PDF 页码范围';}
  dispose(){if(this.disposed)return;this.disposed=true;this.wholePanel?.dispose();++this.revision;this.reading?.abort();this.capability?.abort();this.prepared=undefined;}
}
