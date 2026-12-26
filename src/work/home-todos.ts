import {todayKey} from '../todos/date.ts';
import {projectTodos} from '../todos/projection.ts';
import type {TodoService} from '../todos/service.ts';
import type {NativeTodo, TodoSeed} from '../todos/types.ts';
import {pageIcon} from './page-icons.ts';

const views = {all:'最近', today:'今天', inbox:'收集箱'};
type View = keyof typeof views;
type Preview = {task: NativeTodo; workId?:string; due?:string; important?:boolean};
export interface HomeTodoPort {
  service:Pick<TodoService,'read'|'kernel'|'toggle'>;
  open(seed:TodoSeed):void;
  openBlock(id:string):Promise<void>;
}
const limit=3;
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);
const empty={all:'还没有待办。可以直接添加，稍后再分配工作区。',today:'今天没有到期或逾期的待办。',inbox:'收集箱已清空。未分配工作区的待办会显示在这里。'};

// The Home preview is independent of the legacy task integration. It never
// retains a copy of the journal, or starts a query for each workspace.
export class HomeTodos {
  private view:View='all';
  private rows:Preview[]=[];
  private more=false;
  private loading=true;
  private failure=false;
  private status='';
  private undo?:NativeTodo;
  private writing=false;
  private version=0;
  private reading=false;
  private disposed=false;
  constructor(private readonly root:HTMLElement, private readonly port:HomeTodoPort,
    private readonly visible:()=>boolean,private readonly name:(id:string)=>string|undefined,
    private readonly names:()=>ReadonlyMap<string,string>) {}

  markup():string {
    const tabs=Object.entries(views).map(([key,title])=>
      `<button type="button" data-page-action="todo-filter" data-todo-view="${key}" aria-pressed="${key===this.view}" title="${key==='all'?'最近创建的未完成待办':key==='today'?'今天到期及已逾期':'未分配工作区'}">${title}</button>`).join('');
    return `<section data-home-todos aria-label="待办">
      <div class="sac-todo-bar"><h2>待办</h2>
        <div class="sac-todo-views" role="group" aria-label="筛选待办">${tabs}</div>
        <div class="sac-page-actions">
          <button type="button" data-page-action="todos" aria-haspopup="dialog">管理待办</button>
          <button type="button" class="sac-tool-action" data-page-action="todo-add" aria-haspopup="dialog">${pageIcon('create')}新建待办</button>
        </div>
      </div>
      <div data-home-todo-results>${this.results()}</div>
    </section>`;
  }

  private results():string {
    if(this.failure)return '<div role="status">待办暂时无法读取。<button type="button" data-page-action="todo-retry">重试</button></div>';
    if(this.loading && !this.rows.length)return '<div role="status">正在读取待办…</div>';
    const status=this.status?`<div role="status" class="sac-todo-status">${escape(this.status)}${this.undo?'<button type="button" data-page-action="todo-undo" '+(this.writing?'disabled':'')+'>撤销</button>':''}</div>`:'';
    const message=this.more?'还有更多待办，请在「管理待办」中查看。':empty[this.view];
    const today=todayKey();
    const rows=this.rows.map(({task,workId,due,important})=>{
      const title=escape(task.title),name=workId&&this.name(workId),date=due?.slice(0,10);
      const overdue=date && date<today;
      const day=date===today?'今天':date?.startsWith(today.slice(0,4))?date.slice(5):date;
      const when=due?`<time datetime="${escape(due)}" ${overdue?'data-overdue':''}>${overdue?'逾期 ':''}${escape(day!)}${due.length>10?' '+escape(due.slice(11)):''}</time>`:'';
      const owner=name?`<button type="button" data-page-action="work-todos" data-work-id="${escape(workId!)}" aria-haspopup="dialog" title="查看工作区待办 · ${escape(name)}">${pageIcon('layers')}<span>${escape(name)}</span></button>`
        :workId?'<span>工作区暂不可用</span>':'<span>收集箱</span>';
      return `<div data-home-todo="${escape(task.id)}">
        <button type="button" data-page-action="todo-toggle" aria-label="完成待办 ${title}" title="标为完成" ${this.writing?'disabled':''}><span></span></button>
        <button type="button" data-page-action="todo-source" title="在思源打开 · ${title}">${important?'<span aria-label="重要">★</span> ':''}${title}</button>
        ${when}<div class="sac-todo-owner">${owner}</div>
      </div>`;
    }).join('');
    return status+(rows || (status&&!this.more?'':'<div class="sac-todo-empty">'+message+'</div>'));
  }

  private paint() {
    const area=this.root.querySelector<HTMLElement>('[data-home-todo-results]');
    if(!area || this.disposed)return;
    const active=area.ownerDocument.activeElement as HTMLElement|null;
    const focus=active && area.contains(active)?active.dataset.pageAction:undefined;
    const id=active?.closest<HTMLElement>('[data-home-todo]')?.dataset.homeTodo;
    for(const button of this.root.querySelectorAll<HTMLElement>('[data-todo-view]'))
      button.setAttribute('aria-pressed',String(button.dataset.todoView===this.view));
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
    if(added){this.view='all';this.rows=[];this.status='';this.undo=undefined;}
    this.version++;
    if(!this.visible())return;
    this.loading=true;this.failure=false;
    if(!this.rows.length)this.paint();
    if(!this.reading)void this.read();
  }
  private async read():Promise<void> {
    this.reading=true;
    const ticket=this.version,view=this.view;
    try {
      const state=await this.port.service.read();
      if(ticket!==this.version||!this.visible())return;
      const page=await projectTodos(this.port.service.kernel,state,{view,limit:limit+1});
      if(ticket!==this.version||!this.visible())return;
      this.rows=page.rows.slice(0,limit).map(task=>{
        const {workId,due,important}=state.items[task.id]||{};
        return {task,workId,due,important};
      });
      this.more=Boolean(page.next || page.rows.length>limit);
    }catch{
      if(ticket===this.version){this.failure=true;this.rows=[];}
    }finally{
      this.reading=false;
      if(!this.disposed&&this.visible()){
        if(ticket!==this.version)void this.read();
        else {this.loading=false;this.paint();}
      }
    }
  }
  // All actions resolve against the latest trusted rows, never arbitrary IDs from markup.
  handle(target:HTMLButtonElement):boolean {
    if(this.disposed||!this.visible())return false;
    const action=target.dataset.pageAction;
    if(action==='work-todos'){
      const workId=target.dataset.workId;
      if(workId && this.name(workId))this.port.open({workId,workNames:this.names()});
      return true;
    }
    if(!target.closest('[data-home-todos]'))return false;
    if(action==='todos'||action==='todo-add'){
      this.port.open({view:this.view==='inbox'?undefined:this.view,compose:action==='todo-add',workNames:this.names()});
    }else if(action==='todo-filter'){
      const key=target.dataset.todoView;
      if(key && Object.hasOwn(views,key) && this.view!==key){
        this.view=key as View;this.rows=[];this.refresh();
      }
    }else if(action==='todo-retry')this.refresh();
    else {
      const id=target.closest<HTMLElement>('[data-home-todo]')?.dataset.homeTodo;
      const task=this.rows.find(row=>row.task.id===id)?.task;
      if(action==='todo-source'&&task){
        void this.port.openBlock(task.id).catch(()=>{this.status='暂时无法打开原待办，请刷新后重试。';this.undo=undefined;this.paint();});
      }else if(action==='todo-toggle'&&task)void this.toggle(task);
      else if(action==='todo-undo'&&this.undo)void this.toggle(this.undo);
    }
    return true;
  }
  private async toggle(task:NativeTodo) {
    if(this.writing)return;
    this.writing=true;this.paint();
    try{
      const updated=await this.port.service.toggle(task);
      if(this.disposed)return;
      this.undo=updated.done?updated:undefined;
      this.status=updated.done?'已完成「'+updated.title+'」':'已恢复待办';
      this.rows=this.rows.filter(row=>row.task.id!==task.id);
    }catch{
      this.undo=undefined;this.status='待办可能已变化，请核对原文。';
    }finally{
      this.writing=false;
      if(!this.disposed){this.paint();this.refresh();}
    }
  }
  dispose(){this.disposed=true;this.version++;this.rows=[];this.undo=undefined;}
}
