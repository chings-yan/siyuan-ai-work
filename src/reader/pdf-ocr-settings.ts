import type {ReaderPdfLocalOcrProvider,ReaderPdfOcrPort,ReaderPdfOcrStatus} from './pdf-ocr.ts';

/** An explicit host preference, never an automatic provider change on opening a PDF. */
export class ReaderPdfOcrSettings {
  private state?:ReaderPdfOcrStatus;
  private busy=false;
  private saving=false;
  private disposed=false;
  private readonly controller=new AbortController();
  constructor(private readonly element:HTMLElement,private readonly ocr:ReaderPdfOcrPort,private readonly changed:()=>void=()=>{}){
    element.innerHTML='<details class="reader-pdf-ai-preview"><summary data-ocr-summary>本地文字识别</summary>'+
      '<p class="reader-source-caption" data-ocr-description>更换会影响思源全局 OCR，仅使用本机引擎。已完成页面继续复用。</p>'+
      '<label class="reader-source-caption">识别引擎 <select class="reader-input" data-ocr-engine aria-label="本地识别引擎" disabled></select></label>'+
      '<div class="reader-pdf-whole-actions"><button type="button" class="reader-button" data-ocr-apply disabled>应用到思源</button>'+
      '<button type="button" class="reader-button" data-ocr-refresh>刷新</button></div><p role="status" class="reader-source-caption" data-ocr-status></p></details>';
    this.q<HTMLSelectElement>('engine').onchange=()=>this.controls();
    this.q<HTMLButtonElement>('apply').onclick=()=>{void this.apply();};
    this.q<HTMLButtonElement>('refresh').onclick=()=>{void this.load();};
  }
  private q<T extends HTMLElement=HTMLElement>(name:string){return this.element.querySelector<T>('[data-ocr-'+name+']')!;}
  private controls(){
    const busy=this.busy||this.saving,select=this.q<HTMLSelectElement>('engine');
    select.disabled=busy||!this.state?.localProviders?.length||!this.ocr.selectProvider;
    this.q<HTMLButtonElement>('apply').disabled=select.disabled||!this.state?.fingerprint||select.value===this.state.provider;
    this.q<HTMLButtonElement>('refresh').disabled=busy;
  }
  setBusy(busy:boolean){this.busy=busy;this.controls();}
  get changing(){return this.saving;}
  private show(state:ReaderPdfOcrStatus){
    this.state=state;const select=this.q<HTMLSelectElement>('engine');select.replaceChildren();
    const names={tesseract:'Tesseract',paddleocr:'PaddleOCR'};
    for(const provider of state.localProviders??[]){const option=this.element.ownerDocument.createElement('option');option.value=provider;option.textContent=names[provider];select.append(option);}
    select.value=state.provider??'';
    this.q('summary').textContent='本地文字识别'+(state.provider?' · '+names[state.provider]:'');
    this.q('status').textContent=!state.available?state.message:state.provider==='tesseract'?
      'Tesseract 首次逐页识别较慢。可选择本机可用的 PaddleOCR 试用；更换不会重做已完成页。':'首次需要识别所有扫描页；暂停后可继续。';
    this.controls();
  }
  async load(){
    if(this.disposed||this.saving)return;
    this.saving=true;this.controls();this.changed();
    try{const state=await this.ocr.status({signal:this.controller.signal});if(!this.disposed)this.show(state);}
    catch{if(!this.disposed)this.q('status').textContent='无法读取本地 OCR，请稍后刷新。';}
    finally{this.saving=false;if(!this.disposed){this.controls();this.changed();}}
  }
  private async apply(){
    if(this.disposed||this.busy||this.saving||!this.state?.fingerprint||!this.ocr.selectProvider)return;
    const provider=this.q<HTMLSelectElement>('engine').value as ReaderPdfLocalOcrProvider;
    if(!this.state.localProviders?.includes(provider)||provider===this.state.provider)return;
    this.saving=true;this.controls();this.changed();
    try{
      const state=await this.ocr.selectProvider(provider,this.state.fingerprint,{signal:this.controller.signal});
      if(!this.disposed)this.show(state);
    }catch(e){if(!this.disposed)this.q('status').textContent=e instanceof Error?e.message:'更换本地 OCR 失败，请刷新核对。';}
    finally{this.saving=false;if(!this.disposed){this.controls();this.changed();}}
  }
  dispose(){this.disposed=true;this.controller.abort();}
}
