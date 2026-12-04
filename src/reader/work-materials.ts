import type {ReaderLibraryPort} from './contracts.ts';
import {isPendingPrimaryPdf,isUnavailablePrimaryPdf,type ReaderPdfAttachment} from './pdf-attachment.ts';
import {isReaderViewVisible} from './workspace.ts';
import type {ReaderWorkContextPort,ReaderWorkScope} from './work-context.ts';
const reason=(e:unknown)=>e instanceof Error?e.message:String(e);
interface Options {element:HTMLElement;workId:string;sourceId:string|null;taskId:string|null;initialScope?:ReaderWorkScope;context:ReaderWorkContextPort;library:ReaderLibraryPort;pdfSources?:(ids:string[])=>Promise<ReadonlySet<string>>;select:(id:string,mode?:'document'|'pdf')=>Promise<void>;setTask:(id:string|null)=>Promise<void>;onClose:()=>void}
export class ReaderWorkMaterials {
 private readonly overlay:HTMLElement;private readonly focus:HTMLElement|null;
 private disposed=false;private busy=false;private generation=0;private selected:string|null=null;private scope?:ReaderWorkScope;private taskId:string|null;private tasksReady=false;
 private readonly pdfs=new Map<string,ReaderPdfAttachment>();
 private readonly unavailablePdfs=new Map<string,string>();
 private readonly pdfIssues:string[]=[];
 constructor(private readonly options:Options){
  this.taskId=options.context.taskIntegration===false?null:options.taskId;const doc=options.element.ownerDocument;
  const reselect=options.sourceId===null?options.element.querySelector<HTMLElement>('[data-reader-select-source]'):null;
  this.focus=reselect??doc.activeElement as HTMLElement|null;
  this.overlay=doc.createElement('div');this.overlay.className='reader-overlay';this.overlay.dataset.readerWorkMaterials='';
  const taskFilter=options.context.taskIntegration===false?'':'<label>按任务筛选（可选）<select data-reader-work-task aria-label="筛选关联任务"><option value="">全部任务与资料</option></select></label>';
  this.overlay.innerHTML=`<section class="reader-dialog reader-source-dialog" role="dialog" aria-modal="true" aria-label="选择工作区阅读资料"><header><span class="reader-eyebrow">当前工作区的资料</span><h2 tabindex="-1" data-reader-material-work-title>选择阅读资料</h2><p>选择资料后，将同时打开原文和这篇资料的共享笔记。</p></header>${taskFilter}<p data-reader-material-issues></p><div class="reader-scoped-materials"><section data-reader-material-group="internal"><h3>本工作区资料</h3><div data-reader-internal-list></div></section><section data-reader-material-group="reference"><h3>已引用资料</h3><div data-reader-referenced-list></div></section></div><button class="reader-button reader-reference-entry" data-reader-reference-search>＋ 从文档库引用…</button><section data-reader-reference-area hidden><p>选中并确认后，文档才会加入当前工作区的引用资料。</p><form data-reader-reference-form><label>搜索其他思源文档<div class="reader-search-row"><input data-reader-reference-query maxlength="160" placeholder="输入文档标题或 ID"><button class="reader-button" type="submit">搜索</button></div></label></form><div class="reader-source-results" data-reader-reference-results></div><button class="reader-button reader-primary" data-reader-reference-confirm disabled>引用并阅读</button></section><p data-reader-material-status role="status">正在读取工作区资料…</p><div class="reader-dialog-actions"><button class="reader-button" data-reader-material-close>取消</button></div></section>`;
  options.element.append(this.overlay);
  this.query<HTMLButtonElement>('[data-reader-material-close]').onclick=()=>{if(!this.busy)this.dispose();};
  this.query<HTMLButtonElement>('[data-reader-reference-search]').onclick=()=>{this.query('[data-reader-reference-area]').hidden=false;this.query<HTMLInputElement>('[data-reader-reference-query]').focus();};
  this.query<HTMLFormElement>('[data-reader-reference-form]').onsubmit=e=>{e.preventDefault();void this.search();};
  this.query<HTMLInputElement>('[data-reader-reference-query]').oninput=()=>{++this.generation;this.selected=null;this.query('[data-reader-reference-results]').replaceChildren();this.query<HTMLButtonElement>('[data-reader-reference-confirm]').disabled=true;};
  this.query<HTMLButtonElement>('[data-reader-reference-confirm]').onclick=()=>{if(this.selected)void this.open(this.selected,true);};
  const taskSelect=this.overlay.querySelector<HTMLSelectElement>('[data-reader-work-task]');
  if(taskSelect)taskSelect.onchange=()=>{
   if(this.busy)return;
   const id=taskSelect.value||null;this.busy=true;
   void options.setTask(id).then(()=>{if(!this.disposed){this.taskId=id;this.render();}})
    .catch(e=>{this.status(reason(e),true);taskSelect.value=this.taskId??'';}).finally(()=>{this.busy=false;});
  };
  this.overlay.addEventListener('pointerdown',e=>{if(e.target===this.overlay&&!this.busy)this.dispose();});
  this.overlay.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();if(!this.busy)this.dispose();}if(e.key==='Tab'){const xs=Array.from(this.overlay.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled)')).filter(x=>!x.closest('[hidden]'));if(e.shiftKey&&(doc.activeElement===xs[0]||doc.activeElement===this.query('[data-reader-material-work-title]'))){e.preventDefault();xs.at(-1)?.focus();}else if(!e.shiftKey&&doc.activeElement===xs.at(-1)){e.preventDefault();xs[0]?.focus();}}});
  void this.load();
  this.focusDialog();
 }
 focusDialog(){
  if(!this.disposed&&isReaderViewVisible(this.overlay)&&!this.overlay.contains(this.overlay.ownerDocument.activeElement)){
   this.query('[data-reader-material-work-title]').focus();
  }
 }
 private query<T extends HTMLElement=HTMLElement>(s:string):T{return this.overlay.querySelector<T>(s)!;}
 private status(message:string,error=false){if(this.disposed)return;this.query('[data-reader-material-status]').textContent=message;this.query('[data-reader-material-status]').setAttribute('role',error?'alert':'status');}
 private async load(){try{const scope=this.options.initialScope??await this.options.context.load(this.options.workId);if(this.disposed)return;this.scope=scope;
  this.query<HTMLButtonElement>('[data-reader-reference-confirm]').disabled=!this.selected||this.busy;
  this.query('[data-reader-material-work-title]').textContent=scope.work.title+' · 选择阅读资料';
  const select=this.overlay.querySelector<HTMLSelectElement>('[data-reader-work-task]');
  const loadTasks=!!select&&scope.tasks.length>0;
  if(select)select.disabled=loadTasks;
  this.tasksReady=!loadTasks;
  this.render();this.status(loadTasks?'资料已就绪，正在补充任务筛选；可直接选择资料。':'优先阅读本工作区资料；引用其他文档需要明确确认。');
  if(loadTasks)void this.loadTasks();
  if(this.options.pdfSources&&this.options.library.readPdfAttachment)void this.loadPdfs(scope);
 }catch(e){this.status(reason(e),true);}}
 private async loadPdfs(scope:ReaderWorkScope){
  try{
   const ids=scope.materials.map(m=>m.documentId);
   const candidates=await this.options.pdfSources!(ids);
   if(this.disposed)return;
   for(const id of ids){
    if(!candidates.has(id))continue;
    try{
     const file=await this.options.library.readPdfAttachment!(id);
     if(this.disposed)return;
     if(file&&file.sourceDocumentId===id)this.pdfs.set(id,file);
     else throw Error('附件归属未核实');
    }catch(error){
     if(isPendingPrimaryPdf(error)||isUnavailablePrimaryPdf(error))this.unavailablePdfs.set(id,reason(error));
     else this.pdfIssues.push('PDF 暂不可读取：'+reason(error));
    }
   }
  }catch(error){this.pdfIssues.push('PDF 清单暂不可读取：'+reason(error));}
  if(!this.disposed&&!this.busy&&(this.pdfs.size||this.unavailablePdfs.size||this.pdfIssues.length))this.render();
 }
 private async loadTasks(){try{
  const scope=await this.options.context.load(this.options.workId,{tasks:true});if(this.disposed)return;
  this.scope=scope;this.tasksReady=true;const select=this.query<HTMLSelectElement>('[data-reader-work-task]');
  for(const t of scope.tasks){const option=this.overlay.ownerDocument.createElement('option');option.value=t.id;option.textContent=t.title+(t.completed?' · 已完成':'');option.disabled=!t.available;select.append(option);}
  const missing=this.taskId&&!scope.tasks.some(t=>t.id===this.taskId&&t.available);if(missing)this.taskId=null;
  select.value=this.taskId??'';this.query('[data-reader-material-issues]').textContent=scope.issues.join('；');
  if(!this.busy){select.disabled=false;this.render();this.status(missing?'原任务暂不可用于筛选，当前显示全部资料；已保存的任务选择保留。':'优先阅读本工作区资料；引用其他文档需要明确确认。');}
 }catch(e){if(!this.busy)this.status('任务筛选暂不可用，资料仍可直接选择：'+reason(e),true);}}
 private render(){if(!this.scope)return;const doc=this.overlay.ownerDocument;
  this.query('[data-reader-material-issues]').textContent=[...this.scope.issues,...new Set(this.pdfIssues)].join('；');
  for(const kind of ['internal','reference'] as const){const list=this.query(kind==='internal'?'[data-reader-internal-list]':'[data-reader-referenced-list]');list.replaceChildren();
   for(const m of this.scope.materials.filter(m=>(kind==='reference'?m.kind==='reference':m.kind!=='reference')&&(!this.tasksReady||!this.taskId||m.taskIds.includes(this.taskId)))){
    const recovery=this.unavailablePdfs.get(m.documentId);
    if(recovery){
     const pending=doc.createElement('p');pending.textContent=m.title+' · '+recovery;list.append(pending);continue;
    }
    const attachment=this.pdfs.get(m.documentId);
    const row=(titleText:string,detail:string,mode?:'document'|'pdf')=>{
     const b=doc.createElement('button');b.className='reader-button reader-source-result';
     if(mode!=='pdf'||attachment?.primary)b.dataset.readerWorkMaterial=m.documentId;
     if(mode==='pdf')b.dataset.readerWorkPdf=m.documentId;
     b.setAttribute('aria-pressed',String(m.documentId===this.options.sourceId && (!attachment || (mode==='pdf')===!!this.options.element.querySelector('[data-reader-pdf-view]:not([hidden])'))));
     const title=doc.createElement('strong'),caption=doc.createElement('span');
     title.textContent=titleText;caption.textContent=detail+(b.getAttribute('aria-pressed')==='true'?' · 正在阅读':'');
     b.append(title,caption);b.onclick=()=>void this.open(m.documentId,false,mode);list.append(b);
    };
    if(!attachment?.primary)row(m.title,m.kind==='root'?'主文档':m.kind==='child'?'工作区内文档':'引用文档',attachment?'document':undefined);
    if(attachment)row(attachment.fileName,attachment.primary?'PDF 资料':'PDF 附件 · '+m.title,'pdf');
   }if(!list.childElementCount)list.textContent=this.taskId?'当前任务没有这类关联资料。':kind==='internal'?'没有可读的内部资料。':'尚未引用其他资料。';
  }
 }
 private async search(){if(this.disposed||this.busy)return;const query=this.query<HTMLInputElement>('[data-reader-reference-query]').value.trim(),generation=++this.generation;this.selected=null;this.query<HTMLButtonElement>('[data-reader-reference-confirm]').disabled=true;
  if(!query){this.status('请输入要引用的文档标题或 ID。');return;}this.status('正在搜索文档库…');
  try{const result=await this.options.library.searchSources(query);if(this.disposed||generation!==this.generation)return;const doc=this.overlay.ownerDocument,list=this.query('[data-reader-reference-results]');list.replaceChildren();
   for(const m of result.items){const b=doc.createElement('button');b.className='reader-button reader-source-result';b.dataset.readerReferenceCandidate=m.documentId;b.textContent=m.title;b.onclick=()=>{if(this.busy)return;this.selected=m.documentId;list.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));this.query<HTMLButtonElement>('[data-reader-reference-confirm]').disabled=!this.scope;};list.append(b);}this.status(result.hasMore?'显示前 25 篇，可继续缩小搜索范围。':result.items.length?'请选择文档，再确认引用并阅读。':'没有找到文档。');
  }catch(e){if(generation===this.generation)this.status(reason(e),true);}
 }
 private async open(sourceId:string,reference:boolean,mode?:'document'|'pdf'){if(this.disposed||this.busy||!this.scope)return;this.busy=true;++this.generation;
  this.overlay.querySelectorAll<HTMLButtonElement|HTMLInputElement|HTMLSelectElement>('button,input,select').forEach(x=>x.disabled=true);this.status(reference?'正在核验引用并打开…':'正在打开工作区资料…');
  try{if(reference)await this.options.context.reference(this.options.workId,sourceId,()=>!this.disposed);if(this.disposed)return;await this.options.select(sourceId,mode);if(!this.disposed)this.dispose();}
  catch(e){this.status(reason(e),true);}finally{this.busy=false;if(!this.disposed){this.overlay.querySelectorAll<HTMLButtonElement|HTMLInputElement|HTMLSelectElement>('button,input,select').forEach(x=>x.disabled=false);this.query<HTMLButtonElement>('[data-reader-reference-confirm]').disabled=!this.selected;}}
 }
 dispose(restoreFocus=true){
  if(this.disposed)return;
  const target=restoreFocus&&isReaderViewVisible(this.overlay)?this.focus:null;
  this.disposed=true;++this.generation;this.overlay.remove();
  if(target&&isReaderViewVisible(target))target.focus();
  this.options.onClose();
 }
}
