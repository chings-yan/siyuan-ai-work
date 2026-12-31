import type {ReaderOpening,ReaderWorkspace} from './contracts.ts';
import type {ReaderTaskTarget} from './ai-tasks.ts';
import {isReaderViewVisible,readerWorkActionButtons,ReaderWorkspaceView,waitForReaderSaves,type ReaderWorkspaceOptions} from './workspace.ts';
import {ReaderWorkMaterials} from './work-materials.ts';
import {workCard} from './work-home.ts';
import type {ReaderReturnAction,ReaderWorkActions,ReaderWorkContextPort,ReaderWorkScope} from './work-context.ts';
import type {RecentWorkReading,ReaderWorkReading,ReaderWorkReadingState} from './work-reading.ts';
import type {ReaderWorkspaceUi} from './ui-state.ts';
import type {FocusPort} from '../work/focus-timer.ts';
import type {ReaderChatMode} from './ai-panel.ts';
interface Options extends Omit<ReaderWorkspaceOptions,'workspaceId'|'workContext'>,ReaderWorkActions {workOpened?:(name:string)=>void;sidebars?:import('./sidebar.ts').ReadingSidebars;workId:string;context:ReaderWorkContextPort;reading:ReaderWorkReading;openWork:(id:string)=>Promise<void>;pdfSources?:(ids:string[])=>Promise<ReadonlySet<string>>;focusTimer?:FocusPort}
const reason=(e:unknown)=>e instanceof Error?e.message:String(e);
// A calendar or shelf entry carries a checked, existing workspace. Never let this
// request fall through to prepare(), which may allocate a new binding.
export interface HistoricalReading {
 fromShelf?:boolean;
 review?:import('./review-types.ts').ShelfReview;
 workspace:ReaderWorkspace;opening?:ReaderOpening;
 state:ReaderWorkReadingState;pdf?:RecentWorkReading['pdf'];current:()=>boolean;
}
interface ExplicitSource {
 history?:HistoricalReading;
 task?:ReaderTaskTarget;
 prefetch?:{existing:ReturnType<ReaderWorkReading['existing']>;scope?:Promise<ReaderWorkScope>};
 isRequested:()=>boolean;validateSource?:()=>Promise<void>;material?:'document'|'pdf';expectedReading?:RecentWorkReading}
interface Selection {sourceId:string;explicit?:ExplicitSource;done:Promise<void>}
export class ReaderWorkView {
 private disposed=false;private view?:ReaderWorkspaceView;private scope?:ReaderWorkScope;private state?:ReaderWorkReadingState;
 private reportingPause?:object;
 private selection?:Selection;private started=false;private entry?:object;private restoration?:object;
 private returnAction?:ReaderReturnAction;
 private chatMode?:ReaderChatMode;
 private staged?:ReaderWorkspaceView;private materials?:ReaderWorkMaterials;private switcher?:HTMLElement;
 private readonly sidebar;
 constructor(private readonly options:Options){
  this.sidebar=options.sidebars?.register(options.custom.element,options.workId);
  options.custom.element.dataset.readerWorkId=options.workId;options.custom.element.style.position='relative';options.custom.element.textContent='正在读取项目及其资料…';}
 get workId():string|null{return !this.disposed&&this.scope?.work.id===this.options.workId?this.options.workId:null;}
 generationPreferenceChanged(kind:'map'|'review'){this.view?.generationPreferenceChanged(kind);this.staged?.generationPreferenceChanged(kind);}
 private workActions():ReaderWorkActions {
  const {openWorkChat,openWorkDetail,openWorkTasks,openWorkTodos,addReadingTask,context}=this.options;
  // Work's own checklist is independent of the optional external task reader.
  return {openWorkChat,openWorkDetail,openWorkTodos,addReadingTask,openWorkTasks:context.taskIntegration===false?undefined:openWorkTasks};
 }
 private get busy(){return !!this.selection;}
 resume(explicit=false,origin?:ReaderReturnAction):void{
  if(this.disposed)return;
  if(explicit&&(this.entry||origin||this.returnAction)){
   this.entry=undefined;this.returnAction=origin;this.view?.setReturnAction(origin);
   if(this.selection?.explicit)this.cancelSelection();
   if(!this.view){
    const root=this.options.custom.element;
    root.querySelector(':scope > .reader-picker [data-reader-return]')?.remove();
    if(!this.selection&&!this.materials){this.started=false;root.textContent='正在读取项目及其资料…';}
   }
  }
  if(this.started){this.reopenFirstChooser();return;}
  this.started=true;
  const ticket=this.restoration={};
  const current=()=>!this.disposed&&this.restoration===ticket;
  void this.mount(current).catch(error=>{if(current())this.failure(error);});
 }
 async openSource(sourceId:string,returnAction:ReaderReturnAction|undefined,request:ExplicitSource):Promise<void>{
  if(this.disposed)throw Error('阅读页面已关闭，请重新打开');
  const entry=this.entry={};this.restoration=undefined;this.started=true;
  this.materials?.dispose(false);this.switcher?.remove();this.switcher=undefined;
  this.returnAction=returnAction;this.view?.setReturnAction(returnAction);
  if(!this.view){
   const root=this.options.custom.element;
   root.querySelector(':scope > .reader-picker')?.remove();
   if(!this.staged)root.textContent='正在打开指定的阅读资料…';
  }
  try{
   this.reportingPause=entry;
   await this.select(sourceId,request);
   if(!this.disposed&&this.entry===entry&&request.isRequested()){
    if(request.history)await this.view?.reopenMaterial(request.history.workspace,request.isRequested,request.material,request.history.pdf);
    else await this.showMaterial(sourceId,request.material,request.expectedReading?.pdf);
    if(this.entry===entry&&request.isRequested()){
     this.reportingPause=undefined;
     this.view?.reportReading(true,true);
    }
   }
  }
  catch(error){
   if(this.disposed||this.entry!==entry||!request.isRequested())return;
   const message='指定资料未能打开：'+reason(error)+'。请核对资料关联，或选择其他阅读资料。';
   if(this.view)this.view.status(message,true);else this.showContext(message);
   throw error;
  }finally{if(this.reportingPause===entry)this.reportingPause=undefined;}
  if(request.history?.review){
   if(!this.disposed&&this.entry===entry&&request.isRequested()&&this.state?.activeSourceId===sourceId)
    this.view?.revealSavedReview(request.history.review);
   return;
  }
  if(request.task){
   if(!this.disposed&&this.entry===entry&&request.isRequested()&&this.state?.activeSourceId===sourceId)
    await this.view?.revealAiTask(request.task);
   return;
  }
  if(!this.disposed&&this.entry===entry&&request.isRequested())this.view?.status('已打开指定的项目资料。',false,true);
 }
 private async mount(current:()=>boolean){
  const state=await this.options.reading.read(this.options.workId);if(!current())return;
  if(state.activeSourceId&&this.options.context.loadSelection){
   this.state=state;await this.select(state.activeSourceId);return;
  }
  const scope=await this.options.context.load(this.options.workId);if(!current())return;
  this.scope=scope;this.state=state;
  const source=state.activeSourceId;
  if(!source){
   this.showContext();
   this.chooseMaterials(scope);
   return;
  }
  if(!scope.materials.some(m=>m.documentId===source))throw Error('上次资料已移动或解除引用，请在本项目重新选择；笔记和旧记录保留');
  await this.select(source);
 }
 private failure(e:unknown){this.showContext('项目暂不能打开：'+reason(e));}
 private showContext(error?:string){
  if(this.disposed)return;
  const root=this.options.custom.element,doc=root.ownerDocument;
  const section=doc.createElement('section');section.className='reader-picker';
  const heading=doc.createElement('h2');heading.textContent=this.scope?.work.title??'项目阅读';
  if(this.scope)this.options.onTitle?.(this.scope.work.title+' · 阅读');
  const status=doc.createElement('p');status.textContent=error??'选择一份项目资料，开始阅读和记笔记。';
  if(error){status.className='reader-error';status.setAttribute('role','alert');}
  const actions=doc.createElement('div');actions.className='reader-dialog-actions';
  const select=doc.createElement('button');select.type='button';select.className='reader-button reader-primary';
  select.textContent='选择阅读资料';select.dataset.readerSelectSource='';select.setAttribute('aria-haspopup','dialog');
  select.onclick=()=>this.chooseMaterials();
  const back=doc.createElement('button');back.type='button';back.className='reader-button';back.dataset.readerPicker='';
  back.textContent=this.options.openShelf?'返回书架':'选择阅读项目';back.onclick=this.options.openShelf??this.options.openPicker;
  actions.append(select,...readerWorkActionButtons(root,{workId:this.options.workId,...this.workActions()},{
   returnAction:this.returnAction,isCurrent:()=>!this.disposed&&!this.busy&&!this.materials&&!this.switcher,
   onError:e=>{status.textContent=reason(e);status.setAttribute('role','alert');},
  }),back);
  section.append(heading,status,actions);root.replaceChildren(section);
 }
 private cancelSelection(){this.selection=undefined;this.staged?.dispose();this.staged=undefined;}
 private select(sourceId:string,explicit?:ExplicitSource):Promise<void>{
  if(this.disposed)return Promise.reject(Error('阅读页面已关闭'));
  if(this.selection?.sourceId===sourceId&&!this.selection.explicit?.history&&!explicit?.history){
   if(explicit)this.selection.explicit=explicit;
   return this.selection.done;
  }
  if(this.selection){
   if(!explicit)return Promise.reject(Error('上一资料仍在打开，请稍后重试'));
   this.cancelSelection();
  }
  const request:Selection={sourceId,explicit,done:Promise.resolve()};
  this.selection=request;
  const current=()=>!this.disposed&&this.selection===request&&(request.explicit?.isRequested()??true);
  const validate=async()=>{
   let verified:ExplicitSource|undefined;
   while(current()&&verified!==request.explicit){
    const latest=request.explicit;
    try{await latest?.validateSource?.();}catch(error){if(latest===request.explicit)throw error;}
    verified=latest;
   }
  };
  request.done=this.switchSource(sourceId,current,validate,()=>request.explicit)
   .catch(error=>{if(current())throw error;})
   .finally(()=>{if(this.selection===request){this.selection=undefined;this.view?.resize();}});
  return request.done;
 }
 private async switchSource(sourceId:string,current:()=>boolean,validate:()=>Promise<void>,requested:()=>ExplicitSource|undefined){
  const expected=requested()?.expectedReading,history=requested()?.history;
  const bound=this.state?.bindings[sourceId];
  if(this.view&&this.state?.activeSourceId===sourceId&&(!expected||bound?.workspaceId===expected.workspaceId)&&
     (!history||bound?.workspaceId===history.workspace.workspaceId&&bound?.operationId===history.state.bindings[sourceId].operationId)){
   await this.options.context.assertSource(this.options.workId,sourceId);if(current())await validate();return;
  }
  const root=this.options.custom.element,stage=root.ownerDocument.createElement('div');let candidate:ReaderWorkspaceView|undefined,published=false;
  let editors:typeof this.options.custom.editors=[];
  const owner=this,editorOwner={element:stage,get editors(){return editors;},set editors(value:typeof editors){editors=value;if(published)owner.options.custom.editors=value;}};
  try{
   const {reading,workId,context}=this.options;
   const [{workspace,opening,state},scope]=await Promise.all([
    history?{workspace:history.workspace,state:history.state,opening:history.opening}:
      reading.prepare(workId,sourceId,current,expected,requested()?.prefetch?.existing),
    requested()?.prefetch?.scope??context.loadSelection?.(workId,sourceId)??context.load(workId)
   ]);
   if(!current())return;
   if(scope.work.id!==this.options.workId||!scope.materials.some(m=>m.documentId===sourceId))throw Error('当前资料与项目的正式关联已变化，请重新选择。');
   stage.style.cssText='position:absolute;inset:0;visibility:hidden;pointer-events:none;width:100%;height:100%';root.append(stage);
   candidate=new ReaderWorkspaceView({...this.options,opening,custom:editorOwner,workspaceId:workspace.workspaceId,initialMaterial:requested()?.material,
    shelfPdf:history?.fromShelf?history.pdf:undefined,restoringReview:!!history?.review,
    canReportReading:()=>!this.reportingPause&&this.options.canReportReading?.()!==false,
    workContext:{workId:this.options.workId,sourceId,operationId:state.bindings[sourceId].operationId,title:scope.work.title,rightTab:state.rightTab,mapMode:state.mapMode,materials:scope.materials,
     loadMaterials:context.loadSelection?async()=>(await context.load(workId)).materials:undefined,
     toggleSidebar:this.sidebar?.toggle,chatMode:this.chatMode,onChatMode:mode=>{if(published)this.chatMode=mode;},
     flushWorkState:()=>this.options.reading.flush(this.options.workId),
     verifyMaterial:async()=>{
      const {context,reading,workId}=this.options;
      const source=await (context.assertReviewSource??context.assertSource).call(context,workId,sourceId);
      const binding=(await reading.read(workId)).bindings[sourceId];
      if(this.disposed||this.view!==candidate||source.documentId!==sourceId||binding?.workspaceId!==workspace.workspaceId)throw Error('资料与当前项目的关系已变化，请返回项目核对后重试。');
     },
     ...this.workActions(),
     ...(this.options.context.taskIntegration!==false?{taskTitle:this.taskTitle(scope,this.state??state),chooseTask:()=>this.chooseMaterials()}:{}),
     isCurrentSource:()=>published&&!this.disposed&&!this.busy&&!this.materials&&!this.switcher&&this.view===candidate&&this.state?.activeSourceId===sourceId,
     chooseSource:()=>this.chooseMaterials(),chooseWork:()=>void this.chooseWork(),selectSource:id=>this.select(id),onUiChange:patch=>{if(published)this.toolState(patch);}},
    onTitle:()=>{if(published)this.options.onTitle?.(scope.work.title+' · 阅读');}});
   stage.style.position='absolute';this.staged=candidate;
   await candidate.ready;if(!current())return;
   const check=this.view?.guardEdits();
   await this.view?.prepareNavigation();if(!current())return;
   // activate() checks this callback before and after saving its selection,
   // restoring the previous reading record if the visible editor changed.
   const confirm=async()=>{await validate();check?.();};
   const firstTaskId=this.options.context.taskIntegration!==false&&this.state?.activeSourceId===null?this.state.activeTaskId:undefined;
   const selected=await this.options.reading.activate(this.options.workId,sourceId,workspace.workspaceId,current,firstTaskId,confirm,{workspace,operationId:state.bindings[sourceId].operationId});if(!current())return;
   this.view?.dispose();this.view=candidate;this.staged=undefined;this.scope=scope;this.state=selected;
   // Keep the ready native editors connected: detaching and reinserting resets browser scroll.
   for(const child of Array.from(root.childNodes))if(child!==stage)child.remove();stage.style.position='relative';stage.style.visibility='';stage.style.pointerEvents='';
   published=true;this.options.workOpened?.(scope.work.title);candidate.publishOutlines();this.options.custom.editors=editorOwner.editors;candidate.setReturnAction(this.returnAction);candidate.updateWorkTools(selected.rightTab,selected.mapMode);candidate.resize();this.options.onTitle?.(scope.work.title+' · 阅读');
   if(this.options.focusTimer&&this.workId)candidate.mountFocusTimer(this.options.focusTimer);
   // Publish only after validation and activation. A failed staged selection
   // must never take the dock or replace the current conversation.
   const ready=candidate;
   this.sidebar?.publish({workId,sourceId,title:scope.work.title,chooseWork:()=>void this.chooseWork(),place:host=>ready.placeSidebar(host)});
  }finally{if(!published){candidate?.dispose();stage.remove();}if(this.staged===candidate)this.staged=undefined;}
 }

 private async showMaterial(sourceId:string,material?:'document'|'pdf',expectedPdf?:RecentWorkReading['pdf']){
  if(!this.view||this.state?.activeSourceId!==sourceId)return;
  if(material==='pdf')await this.view.showPdf(expectedPdf);
  if(material==='document')await this.view.showDocument();
 }
 private taskTitle(scope=this.scope,state=this.state){return scope?.tasks.find(t=>t.id===state?.activeTaskId&&t.available)?.title??(state?.activeTaskId?'已选任务':'全部任务');}
 reopenFirstChooser(){
  if(this.disposed||this.busy||this.view||this.state?.activeSourceId!==null||!isReaderViewVisible(this.options.custom.element))return;
  if(this.materials)this.materials.focusDialog();else this.chooseMaterials();
 }
 private toolState(patch:Partial<ReaderWorkspaceUi>){if(!this.state)return;
  const value:Partial<Pick<ReaderWorkReadingState,'rightTab'|'mapMode'>>={};if(patch.rightTab)value.rightTab=patch.rightTab;if(patch.mapMode)value.mapMode=patch.mapMode;
  if(!Object.keys(value).length)return;this.state={...this.state,...value};void this.options.reading.update(this.options.workId,value).catch(this.options.onError);
 }
 private chooseMaterials(initialScope?:ReaderWorkScope){if(this.disposed||this.busy||this.materials||this.switcher)return;
  const dialog:ReaderWorkMaterials=new ReaderWorkMaterials({initialScope,element:this.options.custom.element,workId:this.options.workId,sourceId:this.state?.activeSourceId??null,taskId:this.state?.activeTaskId??null,context:this.options.context,library:this.options.library,pdfSources:this.options.pdfSources,select:async(id,material)=>{
    await this.select(id,material?{material,isRequested:()=>!this.disposed&&this.materials===dialog}:undefined);
    if(material&&!this.disposed&&this.materials===dialog){
     dialog.dispose(false);
     try{await this.showMaterial(id,material);}catch(error){this.view?.status(reason(error),true);}
    }
   },
   setTask:async id=>{
    const scope=await this.options.context.load(this.options.workId,{tasks:true});
    if(this.disposed||this.materials!==dialog)return;
    if(id&&!scope.tasks.some(t=>t.id===id&&t.available))throw Error('任务已变化，请刷新后重新选择');
    if(this.state?.activeSourceId)await this.options.reading.update(this.options.workId,{activeTaskId:id});
    if(this.disposed||this.materials!==dialog)return;
    if(this.state)this.state.activeTaskId=id;
    this.scope=scope;
    const label=this.options.custom.element.querySelector('[data-reader-work-task-button]');
    if(label)label.textContent='筛选资料：'+this.taskTitle();
   },
   onClose:()=>{if(this.materials===dialog){this.materials=undefined;this.view?.resize();}}});
  this.materials=dialog;
 }
 private async chooseWork(){
  if(this.disposed||this.busy||this.switcher||this.materials)return;const doc=this.options.custom.element.ownerDocument,focus=doc.activeElement as HTMLElement,overlay=doc.createElement('div');overlay.className='reader-overlay';overlay.dataset.readerWorkSwitcher='';
  overlay.innerHTML='<section class="reader-dialog reader-workspace-dialog" role="dialog" aria-modal="true" aria-label="切换阅读项目"><h2>切换阅读项目</h2><label>查找项目<input type="search" placeholder="搜索项目名称或目标"></label><div class="reader-picker-list" data-reader-work-switch-list>正在读取项目…</div><p data-reader-work-switch-status role="status"></p><div class="reader-dialog-actions"><button class="reader-button" data-reader-work-switch-close>取消</button></div></section>';
  this.options.custom.element.append(overlay);this.switcher=overlay;
  let intent=0;
  const close=(restoreFocus=true)=>{
   overlay.remove();if(this.switcher===overlay)this.switcher=undefined;
   if(restoreFocus&&focus&&isReaderViewVisible(focus))focus.focus();
  };
  const current=()=>!this.disposed&&this.switcher===overlay;
  const error=(e:unknown)=>{if(current())overlay.querySelector('[data-reader-work-switch-status]')!.textContent=reason(e);};
  overlay.querySelector<HTMLButtonElement>('[data-reader-work-switch-close]')!.onclick=()=>close();
  overlay.addEventListener('pointerdown',e=>{if(e.target===overlay)close();});
  overlay.addEventListener('keydown',e=>{
   if(e.key==='Escape'){e.stopPropagation();close();}
   if(e.key==='Tab'){
    const controls=Array.from(overlay.querySelectorAll<HTMLElement>('input,button:not(:disabled)'));
    if(e.shiftKey&&doc.activeElement===controls[0]){e.preventDefault();controls.at(-1)?.focus();}
    else if(!e.shiftKey&&doc.activeElement===controls.at(-1)){e.preventDefault();controls[0]?.focus();}
   }
  });
  const search=overlay.querySelector<HTMLInputElement>('input')!,list=overlay.querySelector('[data-reader-work-switch-list]')!;
  search.focus();
  try{
   const rows=await this.options.context.list();if(!current())return;
   const cards=rows.map(row=>{
    const button=workCard(doc,row,{current,taskIntegration:this.options.context.taskIntegration,reading:this.options.reading,onError:error,
     open:async()=>{
      const choice=++intent;
      await this.view?.prepareNavigation();
      if(!current()||choice!==intent||!isReaderViewVisible(overlay))return;
      await this.options.openWork(row.id);if(current()&&choice===intent)close(row.id===this.options.workId);
     },
    });
    button.setAttribute('aria-current',String(row.id===this.options.workId));return button;
   });
   const filter=()=>{
    ++intent;
    const query=search.value.trim().toLocaleLowerCase();
    list.replaceChildren(...cards.filter((_,i)=>(rows[i].title+' '+rows[i].goal).toLocaleLowerCase().includes(query)));
    if(!list.childElementCount)list.textContent=query?'未找到匹配的项目。':'还没有项目。';
   };
   search.oninput=filter;filter();
  }catch(e){error(e);}
 }
 resize(){this.view?.resize();}
 async prepareNavigation():Promise<void>{
  await waitForReaderSaves([this.view?.prepareNavigation(),this.staged?.prepareNavigation()]);
 }
 dispose(){if(this.disposed)return;this.disposed=true;this.sidebar?.dispose();this.staged?.dispose();this.staged=undefined;this.materials?.dispose(false);this.switcher?.remove();this.switcher=undefined;this.view?.dispose();this.view=undefined;}
}
