import {toggleReviewed} from '../todos/completion-review.ts';
import {taskStyle} from './task-tint.ts';
import {rowTime,rowTimeText,sameOccurrence} from '../todos/timing.ts';
import {repeatReceipt,scheduleRules,taskLabels} from '../todos/labels.ts';
import {dayOffset,todayKey} from '../todos/date.ts';
import {projectTodos,scopesOf,within} from '../todos/projection.ts';
import type {TodoMeta,TodoService} from '../todos/service.ts';
import type {NativeTodo, TodoSeed, VerifyGroupWork, WorkGroupScope} from '../todos/types.ts';
import {taskFocusButton,updateTaskFocusButton,taskFocusError,type TaskFocusPort} from './task-focus-controls.ts';
import {projectStyle} from './project-color.ts';
import {pageIcon} from './page-icons.ts';

const views = {all:'近 7 天新增', today:taskLabels.today, inbox:taskLabels.inbox};
type View = keyof typeof views;
type Preview = {task: NativeTodo;meta?:TodoMeta};
export interface HomeTodoPort {
  service:Pick<TodoService,'read'|'kernel'|'toggle'>;
  verifyGroupWork?:VerifyGroupWork;
  taskFocus?:TaskFocusPort;
  open(seed:TodoSeed):void;
  editTask?(id:string,group?:WorkGroupScope):void;
  openBlock(id:string):Promise<void>;
}
const limit=3;
const allTasksLabel='进入任务列表';
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);
const empty={all:'近 7 天没有新增的未完成任务。',today:taskLabels.emptyToday+'。',inbox:'收集箱已清空。未分配项目的任务会显示在这里。'};

// SiYuan block IDs start with the local creation time (YYYYMMDDhhmmss).
function recentTaskIds(){
  const today=todayKey();
  const midnight=(offset:number)=>dayOffset(offset,today).replaceAll('-','')+'000000-0000000';
  return {from:midnight(-6),before:midnight(1)};
}

// The Home preview is independent of the legacy task integration. It never
// retains a copy of the journal, or starts a query for each workspace.
export class HomeTodos {
  private view:View='all';
  private category?:string;
  private group?:WorkGroupScope;
  private rows:Preview[]=[];
  private more=false;
  private incomplete=false;
  private expanded=false;
  private loading=true;
  private failure=false;
  private status='';
  private undo?:{task:NativeTodo;workId?:string};
  private writing=false;
  private focusing=false;
  private unwatchFocus?:()=>void;
  private version=0;
  private reading=false;
  private readGeneration=0;
  private disposed=false;
  constructor(private readonly root:HTMLElement, private readonly port:HomeTodoPort,
    private readonly visible:()=>boolean,private readonly name:(id:string)=>string|undefined,
    private readonly names:()=>ReadonlyMap<string,string>,private readonly changed?:()=>void) {}

  setGroup(group?:WorkGroupScope){
    if(this.group===group)return;
    this.group=group;
    if(group&&this.view==='inbox')this.view='all';
    this.invalidateFilter();
    this.rows=[];this.more=false;this.loading=true;
  }
  // Don't let an obsolete native query block a newly selected group. Ordinary
  // refreshes within a filter still coalesce into a single follow-up read.
  private invalidateFilter(){
    this.expanded=false;
    this.version++;this.readGeneration++;this.reading=false;
    // Feedback belongs to this visit and filter, never to a newly mounted home page.
    this.clearReceipt();
  }
  private clearReceipt(){this.status='';this.undo=undefined;}
  setCategory(category?:string,defer=false){
    if(this.category===category)return;
    this.category=category;this.invalidateFilter();
    this.rows=[];
    if(!defer)this.refresh();
  }
  get listView(){return this.view==='today'?'today':'all';}
  scheduleRow(id:string){
    if(this.reading||this.writing||this.disposed||!this.visible())return;
    return this.rows.find(row=>row.task.id===id);
  }

  private watchFocus(visible:boolean){
    if(visible)this.unwatchFocus??=this.port.taskFocus?.subscribe(this.paintFocus);
    else{this.unwatchFocus?.();this.unwatchFocus=undefined;}
  }
  private readonly paintFocus=()=>{
    const port=this.port.taskFocus;
    if(!port||this.disposed||!this.visible())return;
    for(const button of this.root.querySelectorAll<HTMLButtonElement>('[data-page-action=todo-focus]')){
      const id=button.closest<HTMLElement>('[data-home-todo]')?.dataset.homeTodo;
      if(id)updateTaskFocusButton(button,port.getState(id));
    }
  };
  park(){
    this.watchFocus(false);
    this.invalidateFilter();this.rows=[];this.loading=true;this.failure=false;
  }
  markup(compact=false):string {
    const tabs=Object.entries(views).filter(([key])=>!compact||key!=='inbox').map(([key,title])=>
      `<button type="button" data-page-action="todo-filter" data-todo-view="${key}" aria-pressed="${key===this.view}" title="${key==='all'?'今天和前 6 天创建的未完成任务，按创建时间从新到旧排列':key==='today'?taskLabels.todayHint:'未分配项目'}">${title}</button>`).join('');
    return `<section data-home-todos aria-label="${taskLabels.tasks}">
      <div class="sac-todo-bar"><h2>${taskLabels.tasks}</h2>
        <div class="sac-todo-views" role="group" aria-label="筛选任务">${tabs}</div>
        <button data-page-action="clear-todo-category" type="button" title="清除日程与任务的标签筛选" ${this.category===undefined?'hidden':''}>${escape(this.category||'无标签')} ×</button>
        <div class="sac-page-actions">
          <button type="button" data-page-action="todos" ${compact?'':'aria-haspopup="dialog"'}>${allTasksLabel}</button>
          <button type="button" class="sac-tool-action" data-page-action="todo-add" aria-haspopup="dialog">${pageIcon('create')}${taskLabels.create}</button>
        </div>
      </div>
      <div data-home-todo-results>${this.results()}</div>
    </section>`;
  }

  private results():string {
    if(this.failure)return '<div role="status">任务暂时无法读取。<button type="button" data-page-action="todo-retry">重试</button></div>';
    if(this.loading && !this.rows.length)return '<div role="status">正在读取任务…</div>';
    const status=this.status?`<div role="status" class="sac-todo-status">${escape(this.status)}${this.undo?'<button type="button" data-page-action="todo-undo" '+(this.writing?'disabled':'')+'>撤销</button>':''}</div>`:'';
    const message=this.more?`尚未查完，可点「${allTasksLabel}」继续查看。`:
      this.view==='all'?(this.group?'本组':'')+(this.category!==undefined?'近 7 天没有新增且符合标签的未完成任务。':empty.all):
      this.category!==undefined?'没有符合标签的任务。':empty[this.view];
    const today=todayKey();
    const rows=this.rows.map(({task,meta})=>{
      const {workId,important,category}=meta??{};
      const clock=rowTime(meta,this.view,today),due=clock?.value;
      const title=escape(task.title),name=workId&&this.name(workId),date=due?.slice(0,10);
      const day=date===today?'今天':date?.startsWith(today.slice(0,4))?date.slice(5):date;
      const rules=escape(scheduleRules(meta));
      const when=due&&clock?`<time datetime="${escape(due)}" ${rules?'title="'+rules+'"':''} ${clock.late?'data-overdue':''}>${escape(rowTimeText(clock,today,day!))}</time>`:'';
      const owner=this.group?.workId?'':name?`<button type="button" data-page-action="work-todos"${projectStyle(workId)} data-work-id="${escape(workId!)}" aria-haspopup="dialog" title="查看项目任务 · ${escape(name)}">${pageIcon('layers')}<span>${escape(name)}</span></button>`
        :workId?'<span>项目暂不可用</span>':'';
      return `<div data-home-todo="${escape(task.id)}"${taskStyle(meta)}>
        <button type="button" data-page-action="todo-toggle" aria-label="${meta?.repeat?taskLabels.completeOnce:'完成任务'} ${title}" title="${meta?.repeat?taskLabels.completeOnce+' · '+rules:taskLabels.complete}" ${this.writing?'disabled':''}><span></span></button>
        <button type="button" data-page-action="todo-source" ${this.changed?'data-agenda-source="'+escape(task.id)+'"':''} aria-haspopup="dialog" title="编辑任务 · ${title}">${important?'<span aria-label="重要">★</span> ':''}${task.marker==='/'?'<span>进行中 · </span>':''}${title}</button>
        ${this.port.taskFocus?taskFocusButton(this.port.taskFocus.getState(task.id),true,'home'):''}
        ${when}<div class="sac-todo-owner">${meta?.source?'<button type="button" data-page-action="todo-origin" aria-label="查看来源" title="查看来源">来源</button>':''}${owner}${category&&category!==name&&category!==task.title?'<span class="sac-todo-category">#'+escape(category)+'</span>':''}</div>
      </div>`;
    }).join('');
    const expand=this.more&&!this.expanded||this.expanded&&this.rows.length>limit?
      '<button type="button" data-page-action="todo-expand" aria-expanded="'+this.expanded+'">'+
        (this.expanded?'收起任务':rows?'展开更多任务':'继续查找')+'</button>':'';
    const hint=this.expanded&&this.more&&rows?
      '<div role="status" class="sac-todo-empty">已显示 '+this.rows.length+' 条，'+
        (this.incomplete?'尚未查完':'还有更多')+'。点「'+allTasksLabel+'」继续查看。</div>':'';
    return status+(rows || (status&&!this.more?'':'<div class="sac-todo-empty">'+message+'</div>'))+hint+expand;
  }

  private paint() {
    const area=this.root.querySelector<HTMLElement>('[data-home-todo-results]');
    if(!area || this.disposed)return;
    const active=area.ownerDocument.activeElement as HTMLElement|null;
    const focus=active && area.contains(active)?active.dataset.pageAction:undefined;
    const id=active?.closest<HTMLElement>('[data-home-todo]')?.dataset.homeTodo;
    for(const button of this.root.querySelectorAll<HTMLElement>('[data-todo-view]'))
      button.setAttribute('aria-pressed',String(button.dataset.todoView===this.view));
    const inbox=this.root.querySelector<HTMLButtonElement>('[data-todo-view=inbox]');
    if(inbox){
      inbox.title=this.group?'打开独立收集箱，查看未分配项目的任务':'未分配项目';
      if(this.group)inbox.setAttribute('aria-haspopup','dialog');else inbox.removeAttribute('aria-haspopup');
    }
    const chip=this.root.querySelector<HTMLButtonElement>('[data-page-action=clear-todo-category]');
    if(chip){
      chip.hidden=this.category===undefined;
      chip.textContent=(this.category||'无标签')+' ×';
    }
    this.watchFocus(this.rows.length>0&&this.visible());
    area.innerHTML=this.results();
    if(focus){
      const match=Array.from(area.querySelectorAll<HTMLButtonElement>('button:enabled')).find(btn=>
        btn.dataset.pageAction===focus && btn.closest<HTMLElement>('[data-home-todo]')?.dataset.homeTodo===id);
      (match || area.querySelector<HTMLButtonElement>('[data-page-action=todo-undo]:enabled') ||
        this.root.querySelector<HTMLButtonElement>('[data-todo-view][aria-pressed=true]'))?.focus({preventScroll:true});
    }
  }

  refresh(added=false):void {
    if(this.disposed)return;
    if(added)this.clearReceipt();
    this.version++;
    if(!this.visible())return;
    this.loading=true;this.failure=false;
    if(!this.rows.length)this.paint();
    if(!this.reading)void this.read();
  }
  private async read():Promise<void> {
    this.reading=true;
    const ticket=this.version,view=this.view,generation=this.readGeneration;
    const current=()=>ticket===this.version&&!this.disposed&&this.visible();
    try {
      const state=await this.port.service.read();
      if(!current())return;
      const size=this.expanded?limit+20:limit;
      const query={view,category:this.category,group:this.group,idRange:view==='all'?recentTaskIds():undefined};
      const kernel=this.port.service.kernel;
      const page=await projectTodos(kernel,state,{...query,limit:size+1},current);
      if(!current())return;
      // Completed or removed native rows may consume the entire first scan.
      // Continue once with the same snapshot and cursor, never scan to exhaustion.
      if(page.next&&page.rows.length<=size){
        const extra=await projectTodos(kernel,state,{...query,limit:size+1-page.rows.length,cursor:page.next},current);
        if(!current())return;
        page.rows.push(...extra.rows);
        page.next=extra.next;
      }
      this.incomplete=!!page.next&&page.rows.length<=size;
      if(this.undo){
        const {task,workId}=this.undo,meta=state.items[task.id];
        // The preview only returns open tasks. A matching ID disproves our
        // completion receipt even when it is just the lookahead row.
        if((task.undoRepeat?!sameOccurrence(meta,task.undoRepeat.after):page.rows.some(row=>row.id===task.id)) || meta?.workId!==workId ||
          (meta && (meta.rootId!==task.rootId || meta.box!==task.box)) ||
          (!meta?.manual && !within(scopesOf(state),task)))this.clearReceipt();
      }
      this.rows=page.rows.slice(0,size).map(task=>{
        return {task,meta:state.items[task.id]};
      });
      this.more=Boolean(page.next || page.rows.length>size);
    }catch{
      if(ticket===this.version){this.failure=true;this.rows=[];}
    }finally{
      if(generation===this.readGeneration){
        this.reading=false;
        if(!this.disposed&&this.visible()){
          if(ticket!==this.version)void this.read();
          else {this.loading=false;this.paint();}
        }
      }
    }
  }
  // All actions resolve against the latest trusted rows, never arbitrary IDs from markup.
  handle(target:HTMLButtonElement):boolean {
    if(this.disposed||!this.visible())return false;
    const action=target.dataset.pageAction;
    if(action==='work-todos'){
      const workId=target.dataset.workId;
      if(workId && this.name(workId))this.port.open({workId,workNames:this.names(),...target.closest('[data-home-todos]')&&this.category!==undefined&&{category:this.category}});
      return true;
    }
    if(action==='quick-todos'){
      this.port.open({view:'all',workNames:this.names(),group:this.group,category:this.category});
      return true;
    }
    if(!target.closest('[data-home-todos]'))return false;
    if(action==='todo-add'){
      this.port.open({compose:true,workNames:this.names()});
    }else if(action==='todos'){
      this.port.open({view:this.view==='inbox'?undefined:this.view,compose:false,workNames:this.names(),...this.group&&{group:this.group},...this.category!==undefined&&{category:this.category}});
    }else if(action==='todo-filter'){
      const key=target.dataset.todoView;
      // The inbox has no workspace owner. Keep the linked preview in place
      // and open the global inbox explicitly, without changing the group.
      if(key==='inbox'&&this.group){this.port.open({workNames:this.names()});return true;}
      if(key && Object.hasOwn(views,key) && this.view!==key){
        this.expanded=false;this.view=key as View;this.rows=[];this.refresh();
      }
    }else if(action==='todo-expand'){
      if(this.loading||this.writing)return true;
      this.expanded=!this.expanded;
      if(this.expanded)this.refresh();
      else{this.rows.length=Math.min(this.rows.length,limit);this.more=true;this.paint();}
    }else if(action==='todo-retry')this.refresh();
    else {
      const id=target.closest<HTMLElement>('[data-home-todo]')?.dataset.homeTodo;
      const row=this.rows.find(row=>row.task.id===id);
      const task=row?.task;
      if(action==='todo-source'&&task){
        if(this.port.editTask)this.port.editTask(task.id,this.group);
        else this.port.open({view:this.view,keyword:task.title,group:this.group});
      }else if(action==='todo-origin'&&row?.meta?.source){
        void this.port.openBlock(row.meta.source).catch(()=>{this.status='暂时无法打开任务原文，请刷新后重试。';this.undo=undefined;this.paint();});
      }else if(action==='todo-focus'&&row)void this.pressFocus(row);
      else if(action==='todo-toggle'&&task)void this.toggle(task,row?.meta?.workId,row?.meta??null);
      else if(action==='todo-undo'&&this.undo)void this.toggle(this.undo.task,this.undo.workId);
    }
    return true;
  }
  private async pressFocus(row:Preview){
    const focus=this.port.taskFocus;
    if(!focus||this.focusing||this.writing||this.loading)return;
    this.focusing=true;
    const {task,meta}=row,group=this.group;
    const current=()=>!this.disposed&&this.visible()&&this.rows.includes(row);
    try{
      const state=focus.getState(task.id);
      if(group&&(!meta?.workId||!await this.port.verifyGroupWork?.(meta.workId,group)))
        throw Error('项目已移组或暂不可用，请刷新。');
      if(!current())return;
      if(state!==focus.getState(task.id))throw Error('专注状态已变化，请重新操作。');
      const message=await focus.press(task,meta?.workId);
      if(current())this.focusResult(message.startsWith('已暂停上一轮')?message:'');
    }catch(error){
      if(current())this.focusResult(taskFocusError(error));
    }finally{this.focusing=false;}
  }
  private focusResult(message:string){
    // Separate transient feedback from the completion receipt and its Undo.
    const area=this.root.querySelector('[data-home-todo-results]');
    if(!area)return;
    area.querySelector('[data-focus-result]')?.remove();
    if(!message)return;
    const feedback=this.root.ownerDocument.createElement('div');
    feedback.dataset.focusResult='';feedback.className='sac-todo-status';
    feedback.setAttribute('role','status');feedback.textContent=message;area.append(feedback);
  }
  private async toggle(task:NativeTodo,workId?:string,expected?:TodoMeta|null) {
    if(this.writing||this.focusing)return;
    const generation=this.readGeneration,group=this.group;
    const current=()=>!this.disposed&&generation===this.readGeneration;
    this.writing=true;this.paint();
    try{
      if(group && this.port.verifyGroupWork){
        if(!workId||!await this.port.verifyGroupWork(workId,group))throw Error();
        if(!current())return;
      }
      const result=expected===undefined?{saved:await this.port.service.toggle(task,group,expected)}:
        await toggleReviewed(this.root,this.port.service,task,expected,current,group,async()=>{
          if(group && this.port.verifyGroupWork&&(!workId||!await this.port.verifyGroupWork(workId,group)))throw Error();
        });
      if(!result||!current())return;
      const updated=result.saved;
      if(!updated){this.undo=undefined;this.status=result.message;return;}
      this.undo=updated.done||updated.advancedTo?{task:updated,workId}:undefined;
      this.status=task.undoRepeat?'已撤销本次完成':updated.advancedTo?repeatReceipt(updated.advancedTo,false):updated.done?'已完成「'+updated.title+'」':'已标记为未完成';
      this.rows=this.rows.filter(row=>row.task.id!==task.id);
    }catch{
      if(!current())return;
      this.undo=undefined;this.status=group?'任务或项目可能已变化，请刷新后重试。':'任务可能已变化，请核对原文。';
    }finally{
      this.writing=false;
      if(!this.disposed){this.paint();this.refresh();this.changed?.();}
    }
  }
  dispose(){this.disposed=true;this.watchFocus(false);this.invalidateFilter();this.rows=[];this.undo=undefined;this.group=undefined;}
}
