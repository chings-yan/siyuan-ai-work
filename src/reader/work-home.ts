import {workListLabel} from '../work/destinations.ts';
import type {ReaderLibraryPort} from './contracts.ts';
import type {ReaderWorkContextPort,ReaderWorkSummary} from './work-context.ts';
import type {ReaderWorkReading,ReaderWorkReadingState} from './work-reading.ts';

const reason=(error:unknown)=>error instanceof Error?error.message:String(error);
type ReadingCheck='checking'|'failed'|ReaderWorkReadingState;
interface CardOptions {
 taskIntegration?:boolean;
 reading:ReaderWorkReading;current:()=>boolean;open:()=>Promise<void>;onError:(error:unknown)=>void;
 onCheck?:(state:ReadingCheck)=>void;
}
export function workCard(doc:Document,row:ReaderWorkSummary,options:CardOptions):HTMLButtonElement{
 const button=doc.createElement('button');button.type='button';button.className='reader-button reader-workspace-card';button.dataset.readerOpenWork=row.id;
 const name=doc.createElement('strong'),goal=doc.createElement('span'),counts=doc.createElement('span'),issue=doc.createElement('span'),action=doc.createElement('span');
 name.textContent=row.title;goal.textContent=row.goal||'尚未填写目标';goal.className='reader-card-caption';
 counts.textContent=row.error?'暂不可读取：'+row.error:`${row.internalCount} 份内部资料 · ${row.referenceCount} 份引用资料` +
  (options.taskIntegration!==false&&row.taskCount!==null?' · '+row.taskCount+' 项任务':'');
 counts.className=issue.className='reader-card-caption';issue.hidden=true;action.className='reader-card-action';
 button.append(name,goal,counts,issue,action);
 const check=async()=>{
  if(!options.current())return;
  button.disabled=true;button.setAttribute('aria-busy','true');issue.hidden=true;issue.textContent='';action.textContent='正在核对阅读记录…';
  options.onCheck?.('checking');
  try{
   const state=await options.reading.read(row.id);if(!options.current())return;
   action.textContent=row.error?'工作区暂不可读':state.activeSourceId?'继续阅读 →':'阅读资料 →';
   button.disabled=!!row.error;
   button.onclick=async()=>{
    if(button.disabled||!button.isConnected||!options.current())return;
    button.disabled=true;
    try{await options.open();}catch(error){options.onError(error);}
    finally{if(options.current())button.disabled=!!row.error;}
   };
   options.onCheck?.(state);
  }catch(error){
   if(!options.current())return;
   issue.hidden=false;issue.textContent='阅读记录核对失败：'+reason(error);
   action.textContent='重新核对阅读记录';button.disabled=false;
   button.onclick=()=>{if(!button.disabled&&button.isConnected)void check();};
   options.onCheck?.('failed');
  }finally{if(options.current())button.removeAttribute('aria-busy');}
 };
 void check();return button;
}

interface Options {element:HTMLElement;context:ReaderWorkContextPort;reading:ReaderWorkReading;library:ReaderLibraryPort;openWork:(id:string)=>Promise<void>;openLegacy:(id:string)=>Promise<void>;manageWorks:()=>void|Promise<void>}
export class ReaderWorkHome {
 private disposed=false;private generation=0;
 constructor(private readonly options:Options){void this.render();}
 private async render(){
  if(this.disposed)return;
  const generation=++this.generation,{element,context,reading}=this.options,doc=element.ownerDocument;
  const current=()=>!this.disposed&&generation===this.generation;
  element.innerHTML=`<div class="reader-picker reader-home"><header class="reader-home-hero">
   <div class="reader-home-section-head">
    <h1>选择阅读工作区</h1>
    <div role="group" aria-label="工作区操作">
     <button type="button" class="reader-button" data-reader-manage-works>${workListLabel}</button>
     <button type="button" class="reader-button reader-quiet" data-reader-refresh-works>刷新</button>
    </div>
   </div>
   <p>首次阅读时选择资料。继续阅读时，原文和笔记会回到上次的位置。</p>
  </header><section class="reader-home-resume" aria-label="阅读工作区列表"><div class="reader-workspace-grid" data-reader-work-list>正在读取工作区…</div></section><p data-reader-work-home-status role="status"></p><details class="reader-advanced" data-reader-legacy><summary>旧版单篇阅读记录</summary><p>从独立保存的单篇记录恢复笔记、阅读位置和导图。</p><div class="reader-workspace-grid" data-reader-legacy-list>正在核对各工作区的阅读记录…</div></details><p class="reader-home-capabilities">在工作区的「资料」中可添加 PDF 或 EPUB，边读边记。</p></div>`;
  const status=element.querySelector<HTMLElement>('[data-reader-work-home-status]')!;
  const list=element.querySelector<HTMLElement>('[data-reader-work-list]')!,legacy=element.querySelector<HTMLElement>('[data-reader-legacy-list]')!;
  const error=(e:unknown)=>{if(current()){status.textContent=reason(e);status.setAttribute('role','alert');}};
  element.querySelector<HTMLButtonElement>('[data-reader-manage-works]')!.onclick=()=>{void Promise.resolve().then(()=>this.options.manageWorks()).catch(error);};
  element.querySelector<HTMLButtonElement>('[data-reader-refresh-works]')!.onclick=()=>void this.render();
  try{
   const rows=await context.list();if(!current())return;
   const records=new Map<string,ReaderWorkReadingState>(),failed=new Set<string>();
   const updateLegacy=()=>{
    if(failed.size){legacy.textContent='部分阅读记录无法加载。请在对应工作区点击「重新核对阅读记录」。';return;}
    if(records.size<rows.length){legacy.textContent='正在核对各工作区的阅读记录…';return;}
    void this.showLegacy(legacy,records.values(),current,error);
   };
   const cards=rows.map(row=>workCard(doc,row,{
    current,reading,taskIntegration:context.taskIntegration,open:()=>this.options.openWork(row.id),onError:error,
    onCheck:state=>{
     failed.delete(row.id);
     if(state==='failed')failed.add(row.id);
     else if(state!=='checking')records.set(row.id,state);
     updateLegacy();
    },
   }));
   list.replaceChildren(...cards);
   if(!rows.length){list.textContent='还没有工作区。点击「'+workListLabel+'」新建，再回到这里刷新。';updateLegacy();}
  }catch(e){
   if(!current())return;
   list.textContent='工作区列表暂不可读取，请刷新重试。';legacy.textContent='工作区列表恢复后，会重新核对旧版阅读记录。';error(e);
  }
 }
 private async showLegacy(list:HTMLElement,records:Iterable<ReaderWorkReadingState>,current:()=>boolean,onError:(e:unknown)=>void){
  const bound=new Set<string>(),pendingSources=new Set<string>();
  for(const state of records){
   for(const [source,binding] of Object.entries(state.bindings)){
    if(binding.workspaceId)bound.add(binding.workspaceId);else pendingSources.add(source);
   }
  }
  try{
   const recent=await this.options.library.recent();if(!current())return;
   const doc=list.ownerDocument;list.replaceChildren();let deferred=false;
   for(const workspace of recent){
    if(bound.has(workspace.workspaceId))continue;
    if(pendingSources.has(workspace.sourceDocumentId)){deferred=true;continue;}
    const button=doc.createElement('button');button.type='button';button.className='reader-button reader-workspace-card';
    button.dataset.readerOpenWorkspace=workspace.workspaceId;button.textContent=workspace.sourceTitle+' · '+workspace.title;
    button.onclick=()=>{if(current()&&button.isConnected)void this.options.openLegacy(workspace.workspaceId).catch(onError);};list.append(button);
   }
   if(deferred){
    const note=doc.createElement('p');note.textContent='部分阅读记录仍待核对，暂时无法从这里打开。';list.append(note);
   }else if(!list.childElementCount)list.textContent='没有独立的旧版阅读记录。';
  }catch(error){if(current())list.textContent='旧版记录暂不可读取：'+reason(error);}
 }
 dispose(){this.disposed=true;++this.generation;}
}
