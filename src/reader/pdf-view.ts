import type {ReaderLibraryPort, ReaderWorkspace} from './contracts.ts';
import {isPdfPageNumber, isPendingPrimaryPdf, isUnavailablePrimaryPdf, pdfAssetUrl, PDF_CITATION_ATTR, type ReaderPdfAttachment, type ReaderPdfLocation} from './pdf-attachment.ts';
import type {ReaderWorkspaceUi} from './ui-state.ts';

export type ReaderMaterialMode = 'loading' | 'document' | 'pdf' | 'unavailable';

export const readerMaterialSwitch = `<div class="reader-resource-switch" data-reader-resource-switch role="group" aria-label="本篇阅读资料" hidden>
  <button type="button" data-reader-show-document>思源原文</button><button type="button" data-reader-pdf-action>绑定 PDF</button>
  <input data-reader-pdf-file type="file" accept=".pdf,application/pdf" aria-label="选择要绑定的 PDF" hidden>
</div>`;
export const readerPdfViewport = `<div class="reader-pdf-view" data-reader-pdf-view hidden>
  <div class="reader-pdf-actions" data-reader-pdf-actions hidden>
    <form data-reader-pdf-jump title="记住手动指定的页码，供此工作区下次打开">
      <label>打开页码 <input data-reader-pdf-page type="number" min="1" step="1" inputmode="numeric" placeholder="1" aria-label="手动指定打开页码" required></label>
      <button type="submit">跳转并记住</button>
    </form>
    <button type="button" data-reader-pdf-cite disabled>引用页码到笔记</button>
    <button type="button" data-reader-pdf-native title="在独立的思源 PDF 页签打开原始文件">在思源中打开</button>
    <a data-reader-pdf-link target="_blank" rel="noopener" hidden>在新标签页打开 PDF</a>
  </div>
  <p class="reader-unavailable" data-reader-pdf-notice role="status" hidden></p>
  <div class="reader-pdf-pages" data-reader-pdf-pages></div>
</div>`;
export const readerPdfCard = `<button type="button" class="reader-material-card" data-reader-pdf-card hidden><strong data-reader-pdf-card-title></strong><span data-reader-pdf-card-action></span></button>`;
export const readerPdfTools = `<section class="reader-right-panel" data-reader-pdf-tools role="tabpanel" hidden>
  <h3 class="reader-section-title" data-reader-pdf-tool-title></h3><p class="reader-unavailable" data-reader-pdf-tool-description></p>
  <button type="button" data-reader-tool-document>切换到思源原文</button>
</section>`;

export interface ReaderPdfNoteTarget {
  workspace:ReaderWorkspace;
  headingId:string|null;
  label:string;
  isCurrent:()=>boolean;
  flush:()=>Promise<void>;
  reload:()=>void;
}
interface Options {
  root:HTMLElement;
  tools?:HTMLElement;
  workspace:ReaderWorkspace;
  library:ReaderLibraryPort;
  state:()=>ReaderWorkspaceUi;
  persist:(patch:Partial<ReaderWorkspaceUi>)=>void;
  isCurrent:()=>boolean;
  verifyPdfScope?:()=>Promise<void>;
  noteTarget:(purpose:'write'|'read')=>ReaderPdfNoteTarget|undefined;
  beforePdf:()=>Promise<void>;
  beforeDocument?:()=>Promise<void>;
  modeChanged:(mode:ReaderMaterialMode, previous:ReaderMaterialMode)=>void;
  status:(message:string,error?:boolean)=>void;
  initialMaterial?:'pdf'|'document';
  openNativePdf?:(assetPath:string,page?:number)=>Promise<void>;
}
const reason=(error:unknown)=>error instanceof Error?error.message:String(error);

/** Only the host's local asset URL goes into the browser viewer. Its internal page and zoom are private. */
export class ReaderPdfView {
  mode:ReaderMaterialMode;
  private attachment:ReaderPdfAttachment|null=null;
  private pendingRead?:Promise<ReaderPdfAttachment|null>;
  private frame?:HTMLIFrameElement;
  private readError='';
  private unavailable='';
  private hasRead=false;
  private primaryFailure?:'pending'|'unavailable';
  private binding=false;
  private citing=false;
  private readonly notesHost:HTMLElement;
  private disposed=false;
  private intent=0;
  private fileIntent?:number;
  constructor(private readonly options:Options) {
    this.mode=options.library.readPdfAttachment?'loading':'document';
    const pick=()=>{
      if(!this.current()||this.binding)return;
      if(this.readError){void this.restore(this.mode==='unavailable'?'pdf':undefined);return;}
      if(this.attachment){void this.showPdf().catch(e=>this.report(e));return;}
      if(!this.hasRead||!options.library.bindPdfAttachment)return;
      const input=this.q<HTMLInputElement>('[data-reader-pdf-file]');
      this.fileIntent=++this.intent;input.value='';input.click();
    };
    this.q('[data-reader-pdf-action]').onclick=pick;
    this.q('[data-reader-pdf-card]').onclick=pick;
    for(const selector of ['[data-reader-show-document]','[data-reader-tool-document]','[data-reader-material-current]']){
      this.q(selector).onclick=()=>{void this.showDocument();};
    }
    const file=this.q<HTMLInputElement>('[data-reader-pdf-file]');
    file.onchange=()=>{
      const chosen=file.files?.[0],intent=this.fileIntent;this.fileIntent=undefined;
      if(chosen&&intent!==undefined&&this.current(intent))void this.bind(chosen,intent);
    };
    this.q<HTMLFormElement>('[data-reader-pdf-jump]').onsubmit=event=>{
      event.preventDefault();if(!this.current()||this.mode!=='pdf'||!this.attachment)return;
      const input=this.q<HTMLInputElement>('[data-reader-pdf-page]'),page=input.valueAsNumber;
      if(!isPdfPageNumber(page)){input.reportValidity();return;}
      this.jump(page);
    };
    this.q('[data-reader-pdf-native]').onclick=()=>{void this.openNative();};
    this.q('[data-reader-pdf-page]').oninput=()=>this.refreshCitation();
    this.q('[data-reader-pdf-cite]').onclick=()=>{void this.citePage();};
    this.notesHost=this.q('[data-reader-notes-editor]');
    this.notesHost.addEventListener('click',this.onNoteLink,true);
  }
  private q<T extends HTMLElement=HTMLElement>(selector:string):T{return (this.options.root.querySelector<T>(selector)??this.options.tools?.querySelector<T>(selector))!;}
  private current(intent=this.intent){return !this.disposed&&intent===this.intent&&this.options.isCurrent();}
  private report(error:unknown){if(!this.disposed)this.options.status(reason(error),true);}
  private accept(value:ReaderPdfAttachment|null){
    if(value){
      if(value.sourceDocumentId!==this.options.workspace.sourceDocumentId)throw Error('PDF 附件与当前原文不匹配，请重新检查资料。');
      pdfAssetUrl(value.assetPath);
    }
    if(value?.attachmentDocumentId!==this.attachment?.attachmentDocumentId||value?.assetPath!==this.attachment?.assetPath){
      this.frame?.remove();this.frame=undefined;
    }
    this.attachment=value;this.hasRead=true;this.readError='';this.primaryFailure=undefined;this.renderControls();
    return value;
  }
  private read():Promise<ReaderPdfAttachment|null>{
    if(this.pendingRead)return this.pendingRead;
    const {library,workspace}=this.options,read=library.readPdfAttachment;
    if(!read)return Promise.reject(Error('当前环境无法读取 PDF 关联。'));
    const pending=Promise.resolve().then(()=>read.call(library,workspace.sourceDocumentId)).then(value=>{
      if(this.disposed)return null;
      return this.accept(value);
    }).catch(error=>{
      if(!this.disposed){
        this.readError=reason(error);
        if(isPendingPrimaryPdf(error))this.primaryFailure='pending';
        else if(isUnavailablePrimaryPdf(error)){
          this.primaryFailure='unavailable';this.frame?.remove();this.frame=undefined;
        }
        this.renderControls();
      }
      throw error;
    }).finally(()=>{if(this.pendingRead===pending)this.pendingRead=undefined;});
    this.pendingRead=pending;return pending;
  }
  start(noPdf=false,shelfPdf?:ReaderPdfLocation){
    const initial=this.options.initialMaterial;
    if(shelfPdf&&!this.options.library.readPdfAttachment)throw Error('当前环境无法读取已选择的 PDF。');
    if(noPdf&&initial!=='pdf'&&this.options.state().activeResource.kind!=='pdf'){
      this.accept(null);this.setMode('document');return;
    }
    if(this.options.library.readPdfAttachment){
      this.setMode(this.mode);
      const restored=this.restore(initial);
      // Check the same read used by the preview before the shelf may replace
      // an existing book and its editors. A failed restore is not a match.
      if(shelfPdf)return restored.then(()=>{
        if(this.mode!=='pdf'||this.attachment?.attachmentDocumentId!==shelfPdf.attachmentDocumentId||
           this.attachment.assetPath!==shelfPdf.assetPath)throw Error('上次阅读的 PDF 已变化，请在工作区重新打开这份资料。');
      });
    }else if(initial==='pdf'||(initial!=='document'&&this.options.state().activeResource.kind==='pdf')){
      this.unavailable='当前环境无法读取已选择的 PDF。';this.setMode('unavailable');
    }else this.setMode('document');
  }
  private async restore(initial?:'pdf'|'document'){
    const intent=this.intent;
    try{
      const attachment=await this.read();if(this.disposed||intent!==this.intent)return;
      const selected=this.options.state().activeResource,kind=initial??selected.kind;
      if(attachment?.primary){
        this.setMode('pdf');
      }else if(kind==='pdf'){
        if(attachment&&(initial==='pdf'||(selected.kind==='pdf'&&selected.attachmentDocumentId===attachment.attachmentDocumentId)))this.setMode('pdf');
        else this.showUnavailable('未找到上次阅读的 PDF。可以返回思源原文，或在资料栏核对附件。');
      }else this.setMode('document');
    }catch(error){
      if(this.disposed||intent!==this.intent)return;
      if(this.primaryOnly||(initial??this.options.state().activeResource.kind)==='pdf')this.showUnavailable(reason(error));
      else this.setMode('document');
      this.report(error);
    }
  }
  private showUnavailable(message:string){this.unavailable=message;this.setMode('unavailable');}
  async refreshMaterials():Promise<void>{
    if(!this.options.library.readPdfAttachment||!this.current()||this.binding||(!this.hasRead&&!this.readError))return;
    const intent=this.intent;
    try{
      const attachment=await this.read();if(!this.current(intent))return;
      if(attachment?.primary)this.setMode('pdf');
      else if(!attachment&&this.mode==='pdf')this.showUnavailable('未找到本篇的 PDF 附件。请重新核对资料。');
    }catch(error){if(this.current(intent)){if(this.primaryOnly)this.showUnavailable(reason(error));this.report(error);}}
  }
  async showDocument():Promise<void>{
    if(!this.current())return;
    const intent=++this.intent;
    if(this.options.library.readPdfAttachment&&!this.hasRead){
      try{await this.read();}
      catch(error){if(this.current(intent)&&this.primaryFailure){this.showUnavailable(reason(error));return;}}
      if(!this.current(intent))return;
    }
    if(this.primaryFailure){this.showUnavailable(this.readError);return;}
    if(this.attachment?.primary){this.setMode('pdf');return;}
    if(this.mode==='pdf'&&this.options.beforeDocument){
      try{await this.options.beforeDocument();}catch(error){if(this.current(intent))this.report(error);return;}
      if(!this.current(intent))return;
    }
    if(this.options.state().activeResource.kind!=='document')this.options.persist({activeResource:{kind:'document'}});
    this.setMode('document');
  }
  async showPdf(expected?:ReaderPdfLocation,isCurrent:()=>boolean=()=>true):Promise<void>{
    if(!this.current()||!isCurrent())return;
    const intent=++this.intent;
    try {
      const attachment=await this.read();if(!this.current(intent)||!isCurrent())return;
      if(expected&&(attachment?.attachmentDocumentId!==expected.attachmentDocumentId||attachment.assetPath!==expected.assetPath))
        throw Error('上次阅读的 PDF 已变化，请在工作区重新打开这份资料。');
      if(!attachment){
        if(this.mode!=='document'){
          this.unavailable='未找到本篇的 PDF 附件。可以返回思源原文，或在资料栏核对附件。';
          this.setMode('unavailable');
        }
        throw Error('本篇尚未绑定 PDF。请在原文栏选择「绑定 PDF」。');
      }
      await this.selectPdf(attachment,intent,expected,isCurrent);
    }catch(error){
      if(!this.current(intent)||!isCurrent())return;
      if(expected||this.primaryOnly||this.mode==='loading')this.showUnavailable(reason(error));
      throw error;
    }
  }
  private async selectPdf(attachment:ReaderPdfAttachment,intent:number,expected?:ReaderPdfLocation,isCurrent:()=>boolean=()=>true){
    if(!isCurrent())return;
    if(this.mode==='document')await this.options.beforePdf();
    if(!this.current(intent)||!isCurrent())return;
    const patch:Partial<ReaderWorkspaceUi>={activeResource:{kind:'pdf',attachmentDocumentId:attachment.attachmentDocumentId}};
    if(expected&&expected.page!==this.savedPage()){
      patch.pdfPosition=expected.page===undefined?null:{attachmentDocumentId:attachment.attachmentDocumentId,page:expected.page};
      this.frame?.remove();this.frame=undefined;
    }
    this.options.persist(patch);
    this.setMode('pdf');
  }
  private async bind(file:File,intent:number){
    const {library,workspace}=this.options,bind=library.bindPdfAttachment;
    if(!bind||this.binding||this.attachment||!this.current(intent))return;
    this.binding=true;this.renderControls();
    try{
      const attachment=await bind.call(library,workspace,file,()=>this.current(intent),this.options.verifyPdfScope);
      if(!this.current(intent))return;
      this.accept(attachment);await this.selectPdf(attachment,intent);
    }catch(error){if(this.current(intent))this.report(error);}
    finally{this.binding=false;if(!this.disposed)this.renderControls();}
  }
  jump(page:number){
    if(!this.current()||this.mode!=='pdf'||!this.attachment||!isPdfPageNumber(page))return;
    this.options.persist({pdfPosition:{attachmentDocumentId:this.attachment.attachmentDocumentId,page}});
    this.frame?.remove();this.frame=undefined;
    this.renderPageControls();this.layoutChanged();
  }
  get fileName(){return this.attachment?.fileName;}
  get primaryOnly(){return !!this.primaryFailure||this.attachment?.primary===true;}
  private setMode(mode:ReaderMaterialMode){
    const previous=this.mode;this.mode=mode;this.renderControls();
    this.q('[data-reader-pdf-view]').hidden=mode==='document';
    if(mode==='pdf')this.renderPageControls();
    else if(mode!=='document'){
      this.q('[data-reader-pdf-actions]').hidden=true;this.q('[data-reader-pdf-pages]').hidden=true;
      this.notice(mode==='loading'?'正在读取本篇资料…':this.unavailable);
    }
    this.options.modeChanged(mode,previous);
  }
  private renderControls(){
    const {library,workspace}=this.options,enabled=!!library.readPdfAttachment;
    this.q('[data-reader-resource-switch]').hidden=(!enabled&&this.mode==='document')||(this.primaryOnly&&this.mode==='pdf');
    const doc=this.mode==='document',pdf=this.mode==='pdf';
    for(const selector of ['[data-reader-show-document]','[data-reader-material-current]']){
      const button=this.q(selector);button.setAttribute('aria-pressed',String(doc));button.hidden=this.primaryOnly||(selector==='[data-reader-show-document]'&&doc&&!this.attachment);
    }
    this.q('[data-reader-document-card-state]').textContent=doc?'思源原文 · 正在阅读':'思源原文 · 打开原文';
    const action=this.q<HTMLButtonElement>('[data-reader-pdf-action]'),card=this.q<HTMLButtonElement>('[data-reader-pdf-card]');
    card.hidden=!enabled;
    const text=this.binding?'正在绑定 PDF…':this.readError?'重试读取 PDF':!this.hasRead?'正在读取 PDF…':this.attachment?'查看 PDF 原页':'绑定 PDF';
    action.textContent=text;
    action.title=this.attachment?text:'把 PDF 附在这篇原文上，共用阅读笔记';
    this.q('[data-reader-resource-switch]').dataset.paired=String(!!this.attachment&&!this.primaryOnly);

    for(const button of [action,card]){
      button.disabled=!enabled||this.binding||(!this.hasRead&&!this.readError)||(!this.attachment&&!library.bindPdfAttachment&&!this.readError);
      if(this.attachment)button.setAttribute('aria-pressed',String(pdf));else button.removeAttribute('aria-pressed');
    }
    this.q('[data-reader-pdf-card-title]').textContent=this.attachment?.fileName??text;
    this.q('[data-reader-pdf-card-action]').textContent=this.primaryFailure==='unavailable'?this.readError:
      this.primaryFailure==='pending'?'返回工作区的「资料」完成 PDF 导入。':
      this.attachment?(pdf?'PDF 原页 · 正在阅读':'查看 PDF 原页'):'每篇可绑定一份 PDF，同篇工作区共享。';
    this.q('[data-reader-material-title]').textContent=workspace.sourceTitle;
    this.refreshCitation();
  }
  private savedPage(){
    const position=this.options.state().pdfPosition;
    return position&&position.attachmentDocumentId===this.attachment?.attachmentDocumentId&&isPdfPageNumber(position.page)?position.page:undefined;
  }
  private citationPage(){
    const page=this.savedPage();
    return this.mode==='pdf'&&!this.readError&&this.q<HTMLInputElement>('[data-reader-pdf-page]').valueAsNumber===page?page:undefined;
  }
  refreshCitation(){
    const button=this.q<HTMLButtonElement>('[data-reader-pdf-cite]');
    button.hidden=!this.options.library.savePdfPageReference;
    const page=this.citationPage(),note=this.options.noteTarget('write');
    button.disabled=this.citing||page===undefined||!note;
    button.textContent=this.citing?'正在写入笔记…':page===undefined?'引用页码到笔记':'引用第 '+page+' 页到笔记';
    button.title=page===undefined?'先输入页码并选择「跳转并记住」。':note?'追加到'+note.label:'请先选择可用的阅读笔记。';
  }
  private async citePage(){
    const {library}=this.options,save=library.savePdfPageReference;
    const note=this.options.noteTarget('write'),attachment=this.attachment,page=this.citationPage(),intent=this.intent;
    if(!save||!note||!attachment||page===undefined||this.citing||!this.current(intent))return;
    const current=()=>this.current(intent)&&note.isCurrent()&&this.citationPage()===page&&
      this.attachment?.attachmentDocumentId===attachment.attachmentDocumentId&&this.attachment.assetPath===attachment.assetPath;
    this.citing=true;this.refreshCitation();
    try{
      await note.flush();if(!current())return;
      await save.call(library,note.workspace,note.headingId,{attachment,page},current,this.options.verifyPdfScope);
      if(!current())return;
      await note.flush();if(!current())return;
      note.reload();this.options.status('第 '+page+' 页的 PDF 引用已保存在'+note.label+'。');
    }catch(error){if(this.current(intent))this.report(error);}
    finally{this.citing=false;if(!this.disposed)this.refreshCitation();}
  }
  private readonly onNoteLink=(event:MouseEvent)=>{
    const element=event.target as Element|null;
    const link=element?.closest?.<HTMLElement>('[data-type~="a"][data-href],a[href]');
    const block=link?.closest<HTMLElement>('[data-node-id]');
    if(!link||!block?.hasAttribute(PDF_CITATION_ATTR)||!this.notesHost.contains(block)||!this.options.library.readPdfPageReference)return;
    event.preventDefault();event.stopImmediatePropagation();
    const href=link.getAttribute('data-href')??link.getAttribute('href');
    if(href&&block.dataset.nodeId)void this.followReference(block.dataset.nodeId,href);
  };
  private async followReference(blockId:string,href:string){
    const note=this.options.noteTarget('read'),{library}=this.options;
    if(!this.current()||!library.readPdfPageReference)return;
    if(!note){this.report(Error('请先完成当前笔记编辑，再打开 PDF 原页。'));return;}
    const intent=++this.intent,current=()=>this.current(intent)&&note.isCurrent();
    try{
      await note.flush();if(!current())return;
      await this.options.verifyPdfScope?.();
      const {attachment,page}=await library.readPdfPageReference(note.workspace,blockId,href);
      if(!isPdfPageNumber(page))throw Error('PDF 引用的页码无效。');
      if(!current())return;
      if(this.mode==='document')await this.options.beforePdf();
      if(!current())return;
      this.accept(attachment);
      this.options.persist({activeResource:{kind:'pdf',attachmentDocumentId:attachment.attachmentDocumentId},
        pdfPosition:{attachmentDocumentId:attachment.attachmentDocumentId,page}});
      this.frame?.remove();this.frame=undefined;
      this.setMode('pdf');this.layoutChanged();
      if(this.options.root.ownerDocument.defaultView?.navigator.pdfViewerEnabled===false&&this.options.openNativePdf){
        await this.options.openNativePdf(attachment.assetPath,page);
      }
    }catch(error){if(current())this.report(error);}
  }
  private notice(text:string){const el=this.q('[data-reader-pdf-notice]');el.hidden=!text;el.textContent=text;}
  private pageUrl(attachment:ReaderPdfAttachment){
    const page=this.savedPage();
    return pdfAssetUrl(attachment.assetPath)+(page?'#page='+page:'');
  }
  private renderPageControls(){
    const attachment=this.attachment;if(!attachment)return;
    const doc=this.options.root.ownerDocument,page=this.savedPage();
    this.q('[data-reader-pdf-actions]').hidden=false;
    const native=this.q<HTMLButtonElement>('[data-reader-pdf-native]'),link=this.q<HTMLAnchorElement>('[data-reader-pdf-link]');
    native.hidden=!this.options.openNativePdf;link.hidden=!!this.options.openNativePdf;link.href=this.pageUrl(attachment);
    const input=this.q<HTMLInputElement>('[data-reader-pdf-page]');input.value=page?String(page):'';
    this.refreshCitation();
    const pages=this.q('[data-reader-pdf-pages]');
    if(doc.defaultView?.navigator.pdfViewerEnabled===false){
      pages.hidden=true;this.notice(this.options.openNativePdf?'当前浏览器未启用 PDF 原页预览，请在思源 PDF 页签打开。':'当前浏览器未启用 PDF 原页预览，可在新标签页打开文件。');return;
    }
    pages.hidden=false;
    if(!this.frame)this.notice('');
  }
  layoutChanged(){
    if(this.disposed||this.mode!=='pdf'||this.frame||!this.attachment)return;
    const pages=this.q('[data-reader-pdf-pages]'),doc=pages.ownerDocument;
    if(!pages.isConnected||doc.hidden||pages.closest('[hidden],.fn__none,[aria-hidden="true"]'))return;
    if(doc.defaultView?.getComputedStyle(pages).visibility!=='visible')return;
    const {width,height}=pages.getBoundingClientRect();
    // Chromium resolves the opening page against the viewport size at the moment the frame loads.
    if(!(width>0&&height>0))return;
    const frame=doc.createElement('iframe');frame.dataset.readerPdfFrame='';
    frame.title='PDF 原页 · '+this.attachment.fileName;frame.src=this.pageUrl(this.attachment);
    frame.onerror=()=>{if(!this.disposed&&this.frame===frame)this.notice('PDF 原页预览未能加载，可从上方打开原始文件。');};
    pages.replaceChildren(frame);this.frame=frame;
  }
  private async openNative(){
    if(!this.current()||!this.options.openNativePdf||!this.attachment||this.mode!=='pdf')return;
    const intent=this.intent,button=this.q<HTMLButtonElement>('[data-reader-pdf-native]');if(button.disabled)return;
    button.disabled=true;
    try{await this.options.openNativePdf(this.attachment.assetPath,this.savedPage());}
    catch(error){if(this.current(intent))this.report(error);}
    finally{if(!this.disposed)button.disabled=false;}
  }
  dispose(){this.disposed=true;++this.intent;this.notesHost.removeEventListener('click',this.onNoteLink,true);this.frame?.remove();this.frame=undefined;}
}
