import {quickChild} from '../todos/quick-child.ts';
import {categoryNames,bindCategory,sortedTags,fillCategoryFilter,pendingCategoryFilter} from '../category.ts';
import type {TaskColors} from './task-color.ts';
import {toggleReviewed} from '../todos/completion-review.ts';
import {taskStyle} from './task-tint.ts';
import {dismissIcon,showTaskWindow} from '../todos/task-window.ts';
import {isValidDocumentRootId as validId} from '../core.ts';
import {parseTodoInput} from '../todos/date.ts';
import {taskReceipt} from '../todos/labels.ts';
import {appendTaskView,createActions,creationDetails,taskCreateFields} from '../todos/task-create.ts';
import {bindTimeFields,refreshTimeFields} from '../todos/time-fields.ts';
import {syncScheduleInputs,touchScheduleInput} from '../todos/schedule-inputs.ts';
import {UnconfirmedAppend} from '../todos/inbox-id.ts';
import {treePageSize} from '../todos/project-tree.ts';
import type {TodoService,TodoMeta,TransferReceipt} from '../todos/service.ts';
import {mountInboxPicker} from './project-task-picker.ts';
import {rowTime,rowTimeText,taskScheduleText} from '../todos/timing.ts';
import type {NativeTodo} from '../todos/types.ts';
import {safe} from './calendar-plan-view.ts';
import {trapDialogKey} from './dialog-focus.ts';
import {cardOffset,cardPageSize,previewSize,type CardWindow,taskCards,taskTree,taskParent,type TaskPage,type TaskRow} from './project-tasks-data.ts';

export type ProjectTaskService=Pick<TodoService,'kernel'|'read'|'toggle'|'reorder'|'reparent'|'add'>&Partial<Pick<TodoService,'batch'|'reschedule'|'setOpenMarker'|'transfer'>>;
// Only manual schedule overrides are stored. Missing fields still follow the title.
export type ProjectTaskDraft={
  title:string;category?:string;day?:string;endDay?:string;clock?:string;endTime?:string;
  important?:boolean;note?:string;deadlineDay?:string;deadlineClock?:string;reminder?:string;repeat?:string;
  repeatInterval?:string;repeatWeekday?:string;
};
type Edit=(workId:string,id:string,day:string)=>void;
type Entry={key:string;row:TaskRow};
type Undo={key:string;task:NativeTodo;expected:TodoMeta;marker?:'/'|' ';assigned?:boolean;move?:TransferReceipt};
type Drop={dest?:Entry;target:HTMLElement;kind:'child'|'root'|'before'|'after'|'project'};
const btn=(act:string,body:string,attr='')=>'<button type="button" data-pt="'+act+'" '+attr+'>'+body+'</button>';
const name=(task:NativeTodo)=>task.title||'未命名任务';
const shortDate=(value:string,today:string)=>value.slice(0,4)===today.slice(0,4)?value.slice(5).replace('T',' '):value.replace('T',' ');
const errorText=(err:unknown)=>err instanceof Error?err.message:'操作未完成，请刷新后重试。';

export const projectProgress='<span data-project-progress role="img" aria-label="正在读取任务进度">…</span>';

function paintProgress(target:HTMLElement,page?:TaskPage){
  const total=page?page.done+page.open:0;
  const hint=!page?'暂时无法读取任务进度':total?`已完成 ${page.done} / ${total} 项任务`:'暂无任务';
  target.title=hint;
  if(!page||!total){
    target.textContent='—';
    target.style.removeProperty('--pt-percent');
    target.setAttribute('aria-label',hint);
    return;
  }
  // Rounding a nearly complete project up to 100% would hide outstanding work.
  const value=page.open?Math.min(99,Math.round(100*page.done/total)):100;
  target.textContent=value+'%';
  target.style.setProperty('--pt-percent',value+'%');
  target.setAttribute('aria-label',`任务进度 ${value}%，${hint}`);
}

// One controller per WorkPage, shared by all project cards or one tree.
// Rows, drag state and listeners are dropped when a page leaves the screen.
export class ProjectTasks{
  private events?:AbortController;
  private disposed=false;
  private timer?:ReturnType<typeof setTimeout>;
  private hosts=new Map<string,HTMLElement>();
  private readonly composeOnly:boolean;
  private pages=new Map<string,TaskPage>();
  private progress=new Map<string,HTMLElement>();
  private closed=new Set<string>();
  private offset=0;
  private done?:boolean;
  private loading?:Set<string>;
  private addedWhileLoading=false;
  private busy=false;
  private undo?:Undo;
  private moving?:Entry;
  private drop?:Drop;
  private dialog?:HTMLDialogElement;
  private unmountPicker?:()=>void;
  private onConfirm?:()=>void;
  private back?:HTMLElement;
  private info?:{key:string;message:string;added?:string};
  private composeKey?:string;
  private releaseComposer?:()=>void;
  private keepWindow(key:string,view:CardWindow){
    this.windows.delete(key);
    if(view.open===undefined&&view.done===undefined)return;
    this.windows.set(key,view);
    if(this.windows.size>120)this.windows.delete(this.windows.keys().next().value!);
  }
  private resetPage(key:string,done:boolean){
    if(this.project){this.offset=0;return;}
    const view=this.windows.get(key)??{};
    if(done)view.done=0;
    else if(view.open!==undefined)view.open=0;
    this.keepWindow(key,view);
  }
  private releaseChild?:()=>void;
  private closeComposer(){
    this.unmountPicker?.();this.unmountPicker=undefined;
    this.releaseComposer?.();this.releaseComposer=undefined;
  }
  private notebookTicket=0;
  private live=()=>!this.disposed&&this.current();

  constructor(private root:HTMLElement,private service:ProjectTaskService,private project:string|undefined,
    private today:string,private current:()=>boolean,private edit:Edit,private drafts=new Map<string,ProjectTaskDraft>(),
    private changed?:()=>void,private verifyTarget?:(id:string)=>Promise<boolean>,
    private expanded?:(id:string,card:HTMLElement)=>void,
    private windows=new Map<string,CardWindow>(),private restoreScroll?:number,private colors?:TaskColors,
    private tags?:{category?:string;group?:import('../todos/types.ts').WorkGroupScope;scope:()=>ReadonlySet<string>;clear:()=>void}){
    const detail=project?root.querySelector<HTMLElement>('[data-project-todos],[data-project-compose-only]'):null;
    this.composeOnly=!!detail?.hasAttribute('data-project-compose-only');
    if(project){
      const host=detail;
      if(host&&validId(project))this.hosts.set(project,host);
    }else{
      for(const el of root.querySelectorAll<HTMLElement>('div[data-project-summary]')){
        const id=el.dataset.workId,card=el.closest<HTMLElement>('[data-work-card]');
        if(!id||!validId(id)||card?.dataset.workCard!==id)continue;
        const progress=card.querySelector<HTMLElement>('[data-project-progress]');
        if(progress)this.progress.set(id,progress);
        if(!el.hidden)this.hosts.set(id,el);
      }
    }
    if(!this.hosts.size&&!this.progress.size)return;
    for(const [key,host] of this.hosts){
      host.dataset.ptProject=key;
      if(!this.composeKey&&drafts.has(key))this.composeKey=key;
    }
    if(this.hosts.size)this.listen();
    if(this.composeOnly)return;
    if(project)void this.load();
    else this.timer=setTimeout(this.initialCards,60);
  }
  private readonly incoming=new Set<string>();
  syncCards(){
    if(this.project||!this.live())return;
    for(const [key,bar] of this.progress)if(!this.root.contains(bar)){
      this.progress.delete(key);this.hosts.delete(key);this.pages.delete(key);
      this.loading?.delete(key);this.incoming.delete(key);this.windows.delete(key);
      if(this.composeKey===key){this.composeKey=undefined;this.closeComposer();}
    }
    for(const host of this.root.querySelectorAll<HTMLElement>('div[data-project-summary]')){
      const id=host.dataset.workId,card=host.closest<HTMLElement>('[data-work-card]');
      if(!id||this.progress.has(id)||!validId(id)||card?.dataset.workCard!==id)continue;
      const bar=card.querySelector<HTMLElement>('[data-project-progress]');
      if(!bar)continue;
      this.progress.set(id,bar);this.incoming.add(id);
      if(!host.hidden){host.dataset.ptProject=id;this.hosts.set(id,host);this.listen();}
    }
    if(!this.timer&&!this.loading&&this.incoming.size)void this.load();
  }
  refreshProject(key:string){
    if(!this.live()||this.composeOnly||!this.owns(key)&&!this.progress.has(key))return;
    if(this.undo?.key===key)this.undo=undefined;
    if(this.info?.key===key&&!this.info.added)this.info=undefined;
    if(this.loading||this.timer){this.incoming.add(key);return;}
    void this.load(key);
  }
  private initialCards=()=>{
    this.timer=undefined;
    const target=this.restoreScroll;
    this.restoreScroll=undefined;
    const scroller=target?this.root.querySelector<HTMLElement>('.sac-work-page'):null;
    const top=scroller?.scrollTop;
    void this.load(undefined,undefined,true).then(()=>{
      // The initial empty cards may be too short to restore a deep scroll.
      if(target&&scroller&&this.live()&&scroller.scrollTop===top&&top<target)scroller.scrollTop=target;
    });
  };
  private listen(){
    if(this.events)return;
    const root=this.root;
    const win=root.ownerDocument.defaultView;
    this.events=new (win?.AbortController??AbortController)();
    const {signal}=this.events;
    root.addEventListener('click',this.click,{signal});
    root.addEventListener('keydown',this.key,{signal});
    root.addEventListener('submit',this.submit,{signal});
    root.addEventListener('input',this.input,{signal});
    root.addEventListener('change',this.changeStatus,{signal});
    for(const ev of ['dragstart','dragover','dragleave','dragend','drop'] as const)
      root.addEventListener(ev,this.drag,{signal});
  }
  // Share the page controller. Expanding a second project never repaints the
  // first one (its focused input, selection and undo button stay intact).
  setAllExpanded(hosts:HTMLElement[],expanded:boolean){
    if(this.project||this.busy||this.composeKey||this.releaseChild||!this.live())return false;
    // Keep the progress bars and cards mounted. Read only the missing previews
    // in one pass, including when the user toggles during the initial read.
    for(const host of hosts){
      if(host.hidden!==expanded)continue;
      if(!this.setExpanded(host.dataset.workId!,host,expanded,true))return false;
    }
    if(expanded&&!this.loading&&!this.timer)void this.load();
    return true;
  }
  setExpanded(key:string,host:HTMLElement,expanded:boolean,batch=false){
    if(this.project||this.busy||!this.live()||!validId(key)||host.dataset.workId!==key||
      host.closest<HTMLElement>('[data-work-card]')?.dataset.workCard!==key||!this.root.contains(host))return false;
    if(expanded){
      this.listen();
      this.hosts.set(key,host);
      host.dataset.ptProject=key;
      if(!this.composeKey&&this.drafts.has(key))this.composeKey=key;
      if(this.loading)this.addedWhileLoading=true;
      else if(!batch&&!this.timer)void this.load(key);
    }else{
      if(this.composeKey===key){this.composeKey=undefined;this.closeComposer();}
      delete host.dataset.ptPeek;
      if(!this.progress.has(key))this.loading?.delete(key);
      this.hosts.delete(key);this.pages.delete(key);if(!batch)this.windows.delete(key);
      if(!this.hosts.size){
        this.events?.abort();this.events=undefined;
        this.clearMove();this.close();
      }
      host.replaceChildren();delete host.dataset.ptProject;delete host.dataset.ptPeek;
    }
    return true;
  }
  dispose(){
    if(this.disposed)return;
    this.disposed=true;
    this.releaseChild?.();
    this.closeComposer();
    this.events?.abort();
    if(this.timer)clearTimeout(this.timer);
    this.clearMove();
    this.close();
    for(const [key,host] of this.hosts)if(host.dataset.ptProject===key){
      host.replaceChildren();delete host.dataset.ptProject;delete host.dataset.ptPeek;
    }
    this.hosts.clear();this.pages.clear();this.incoming.clear();this.progress.clear();this.closed.clear();
    this.undo=undefined;
  }
  private owns(key:string){
    const host=this.hosts.get(key);
    return !!host&&this.live()&&this.root.contains(host);
  }
  private async load(key?:string,reveal?:string,includeFolded=false,also?:string){
    if(!this.live()||this.loading)return;
    const keys=new Set(key?[key]:[...this.hosts.keys()].filter(id=>!this.pages.has(id)));
    if(also)keys.add(also);
    const previews=new Set(keys);
    for(const id of this.incoming)if(this.hosts.has(id))previews.add(id);
    // Only the first, batched read also needs counts for initially folded rows.
    if(includeFolded)for(const id of this.progress.keys())keys.add(id);
    for(const id of this.incoming)keys.add(id);
    this.incoming.clear();
    if(!keys.size)return;
    this.loading=keys;
    try{
      if(this.project){
        const page=await taskTree(this.service,this.project,this.live,this.closed,this.done,this.offset,reveal);
        if(!this.live())return;
        this.done??=page.rows[0]?.task.done??false;
        this.offset=page.offset;this.pages.set(this.project,page);
      }else{
        const current=()=>this.live()&&keys.size>0;
        const filter=this.tags?{category:this.tags.category,scope:this.tags.scope(),counts:new Map<string,number|null>()}:undefined;
        const res=await taskCards(this.service,keys,current,reveal,previews,this.windows,filter);
        if(current()&&filter&&this.tags&&filter.category===this.tags.category){
          const field=this.root.querySelector<HTMLSelectElement>('[data-project-tag]');
          if(field){
            const names=sortedTags(filter.counts.keys()).filter(Boolean);
            field.hidden=!names.length&&filter.category===undefined;
            field.toggleAttribute('data-selected',filter.category!==undefined);
            fillCategoryFilter(field,names,filter.category,filter.counts,this.colors);
          }
        }
        if(!current())return;
        for(const [k,p] of res)if(keys.has(k)){
          const target=this.progress.get(k);
          if(target&&this.root.contains(target))paintProgress(target,p);
          if(previews.has(k)&&this.hosts.has(k))this.pages.set(k,p);
        }
      }
      for(const [id,host] of this.hosts){
        if(!keys.has(id)||!this.owns(id))continue;
        const page=this.pages.get(id);
        if(!page)continue;
        if(this.composeKey===id)this.closeComposer();
        const active=this.root.ownerDocument.activeElement as HTMLElement|null;
        const oldRow=active&&host.contains(active)?active.closest<HTMLElement>('[data-project-task]'):null;
        const neighbor=oldRow?.nextElementSibling??oldRow?.previousElementSibling;
        host.innerHTML=this.render(id,page);
        if(this.project)paintProgress(host.querySelector<HTMLElement>('[data-project-progress]')!,page);
        this.status(id);
        if(this.composeKey===id)void this.form(id,host);
        if(oldRow){
          const control=active?.hasAttribute('data-pt-state')?'[data-pt-state]':active?.dataset.pt==='toggle'?'[data-pt=toggle]':'[data-pt=edit]';
          for(const target of [oldRow.dataset.projectTask,neighbor?.getAttribute('data-project-task')]){
            if(!validId(target))continue;
            const field=host.querySelector<HTMLElement>('[data-project-task="'+target+'"] '+control);
            if(field){field.focus({preventScroll:true});break;}
          }
        }else if(reveal)host.querySelector<HTMLElement>('[data-project-task="'+reveal+'"] [data-pt=edit]')?.focus({preventScroll:true});
      }
    }catch{
      if(!this.live())return;
      const field=this.tags&&this.root.querySelector<HTMLSelectElement>('[data-project-tag]');
      if(field)pendingCategoryFilter(field,this.tags?.category,this.colors);
      for(const id of keys){
        const target=this.progress.get(id);
        if(target&&this.root.contains(target))paintProgress(target);
      }
      for(const [id,host] of this.hosts)if(keys.has(id)){
        if(this.composeKey===id)this.closeComposer();
        this.reveal(id);
        this.pages.delete(id);
        host.innerHTML='无法读取本项目任务。'+btn('retry','重新读取');
        if(this.info?.key===id&&this.info.added){
          host.insertAdjacentHTML('beforeend','<div data-pt-status role="status"></div>');
          this.status(id);
        }
      }
    }finally{
      this.loading=undefined;
      if(this.addedWhileLoading||this.incoming.size){this.addedWhileLoading=false;void this.load();}
    }
  }

  private render(key:string,page:TaskPage){
    const {rows,open,done,more,offset}=page;
    const tools=this.project&&this.hosts.get(key)?.hasAttribute('data-task-tools')
      ? '<button type="button" data-page-action="todos" aria-haspopup="dialog" title="搜索、筛选或批量修改本项目任务">筛选与批量操作</button>' : '';
    const header=this.project?
      '<div class="sac-pt-top">'+projectProgress+btn('open','未完成 '+open,'aria-pressed="'+!this.done+'"')+
      (done||this.done?btn('done','已完成 '+done,'aria-pressed="'+this.done+'"'):'')+
      (offset||more?'<span>'+btn('prev','上一页',offset?'':'disabled')+btn('next','下一页',more?'':'disabled')+'</span>':'')+tools+'</div>':'';
    const content=this.project?rows.map(row=>this.line(row)).join(''):this.preview(key,page);
    const empty=page.matched&&!page.matched.open&&!page.matched.done?'<span class="sac-pt-empty">没有符合标签的任务</span>':
      !this.project&&!open&&!done?'<span class="sac-pt-empty">暂无任务</span>':
      this.project&&!rows.length?'<p>'+(this.done?'暂无已完成任务。':done?'本项目的任务都已完成。':'还没有任务，点上方「添加任务」即可开始。')+'</p>':'';
    return header+'<div data-pt-wrap><div data-pt-status role="status"></div><div data-pt-form></div>'+
      '<div data-pt-root>移到项目顶层</div>'+content+empty+'</div>';
  }
  private preview(key:string,page:TaskPage){
    const view=this.windows.get(key)??{};
    const section=(group:'open'|'done')=>{
      const total=(page.matched??page)[group],done=group==='done';
      if(!total)return '';
      const expanded=view[group]!==undefined;
      const start=cardOffset(view[group]??0,total);
      const control=(act:string,label:string,attr='')=>btn(act,label,'data-group="'+group+'" '+attr);
      const rows=this.previewRows(page,done);
      const toggle=(label:string)=>control('preview',label,'aria-expanded="'+expanded+'"');
      if(!expanded&&!done){
        const left=total-previewSize;
        if(left<=0)return rows;
        return rows+toggle(left>20?'再显示 20 项待办':'展开剩余 '+left+' 项待办');
      }
      if(!done&&total<=previewSize)return rows;
      const pages=expanded&&total>cardPageSize?'<span class="sac-pt-pages">'+
        control('earlier','上一页',start?'':'disabled')+(start+1)+'–'+Math.min(start+cardPageSize,total)+' / '+total+
        control('later','下一页',start+cardPageSize<total?'':'disabled')+'</span>':'';
      return done?'<div>'+toggle('已完成 '+total+' 项')+pages+'</div>'+rows:
        rows+'<div>'+(total>previewSize?toggle('收起待办'):'')+pages+'</div>';
    };
    return section('open')+section('done');
  }
  // Only fold the hierarchy when all direct children are on this page. A
  // partial preview keeps the paged review so filtered children stay reachable.
  private previewRows(page:TaskPage,done:boolean){
    const visible=new Map<string,number>();
    for(const {task,level} of page.rows)if(level&&task.parentId)
      visible.set(task.parentId,(visible.get(task.parentId)??0)+1);
    let hiddenBelow=Infinity,html='';
    for(const row of page.rows){
      if(row.task.done!==done||row.level>hiddenBelow)continue;
      const inline=!!row.childCount&&visible.get(row.task.id)===row.childCount;
      hiddenBelow=inline&&this.closed.has(row.task.id)?row.level:Infinity;
      html+=this.line(row,inline);
    }
    return html;
  }
  private line({task,meta,children,childCount,level}:TaskRow,inline=false){
    const title=safe(name(task)),done=task.done;
    const when=rowTime(meta,'all',this.today);
    const date=meta.endDay&&meta.deadline?taskScheduleText(meta,done,this.today):
      when?rowTimeText(when,this.today,shortDate(when.value.slice(0,10),this.today),done):'安排日期';
    const movable=!this.project&&!!this.service.transfer;
    const drag=done&&!movable?'':btn('drag','⠿','draggable="true" aria-label="移动任务 · '+title+'" title="'+
      (movable?'拖到另一个项目可更改归属。':'')+(done?'':'上下拖动可给同级任务排序，拖到「设为子任务」可改层级。也可按 Alt 加方向键')+'"');
    const state=done?'done':task.marker==='/'?'active':'open';
    const picker=this.service.setOpenMarker?'<select data-pt-state="'+state+'" aria-label="任务状态 · '+title+'" title="更改任务状态">'+
      [['open','未开始'],['active','进行中'],['done',meta.repeat&&!done?'完成本次':'已完成']].map(([key,label])=>
        '<option value="'+key+'"'+(state===key?' selected':'')+'>'+label+'</option>').join('')+'</select>':'';
    const expand=this.project&&!done&&(children||level)?(children?
      btn('fold',this.closed.has(task.id)?'›':'⌄','aria-expanded="'+!this.closed.has(task.id)+'" aria-label="展开或收起「'+title+'」的 '+childCount+' 项子任务"'):'<i></i>'):'';
    return '<div data-project-task="'+task.id+'"'+(!this.project&&level?' data-pt-nested':'')+taskStyle(meta,'--pt-depth:'+Math.min(level,6))+'>'+
      drag+expand+btn('toggle',done?'✓':task.marker==='/'?'–':'','role="checkbox" aria-label="'+
        (done?'重新打开':meta.repeat?'完成本次':'完成')+' · '+title+'" aria-checked="'+done+'"')+
      btn('edit',(meta.important?'★ ':'')+title,'data-open-todo="'+task.id+'" aria-haspopup="dialog" title="'+title+'"')+
      (meta.category?'<span data-pt-tag title="#'+safe(meta.category)+'">#'+safe(meta.category)+'</span>':'')+
      (!done?btn('quick-child','＋ 子任务','aria-haspopup="dialog" aria-label="为「'+title+'」添加子任务"'+(children?' data-has-children':'')):'')+
      (!this.project&&!done&&children?(inline?
        btn('children','子任务 '+childCount,'aria-expanded="'+!this.closed.has(task.id)+'" aria-label="展开或收起「'+title+'」的 '+childCount+' 项子任务"'):
        btn('children','查看子任务 '+childCount,'aria-haspopup="dialog" title="含当前列表未显示的子任务" aria-label="查看「'+title+'」的 '+childCount+' 项直属子任务"')):'')+
      btn('date',safe(date),'title="修改日期和时间"'+(when?.late&&!done?' data-pt-late':'')+' aria-haspopup="dialog"')+picker+
      (!done?'<span data-pt-child>设为子任务</span>':'')+'</div>';
  }
  status(key:string){
    const el=this.hosts.get(key)?.querySelector<HTMLElement>('[data-pt-status]');
    if(!el)return;
    const open=this.pages.get(key)?.open;
    const conflict=open&&el.closest('[data-work-card],[data-workspace-screen]')?.querySelector('[data-quick-work-status][data-work-id="'+key+'"][data-current-status="completed"]');
    el.innerHTML=(conflict?'<button type="button" data-page-action="review-open" data-work-id="'+key+
      '" aria-haspopup="dialog">项目已完成，核对剩余 '+open+' 项任务</button>':'')+
      (this.info?.key===key?safe(this.info.message):'')+
      (this.undo?.key===key?btn('undo','撤销','title="'+(this.undo.move||this.undo.assigned?'撤销移动':'撤销任务状态变更')+'"'):'');
    if(this.info?.key===key&&this.info.added)appendTaskView(el,this.info.added,id=>{
      if(this.owns(key))return this.edit(key,id,this.today);
    });
  }
  private message(key:string,message:string,added?:string){
    const feedback=this.hosts.get(key)?.querySelector<HTMLElement>('[data-compose-status]');
    if(feedback){feedback.textContent=message;return;}
    const prev=this.info?.key;
    this.info={key,message,added};
    if(prev&&prev!==key)this.status(prev);
    this.status(key);
  }
  compose(key:string){
    const host=this.hosts.get(key);
    if(!host||!this.owns(key))return false;
    if(this.busy)return true;
    if(this.composeKey&&this.composeKey!==key){
      this.closeComposer();
      this.hosts.get(this.composeKey)?.querySelector('[data-pt-form]')?.replaceChildren();
    }
    this.composeKey=key;
    if(this.timer){clearTimeout(this.timer);this.initialCards();}
    else if(this.composeOnly||this.pages.has(key))void this.form(key,host);
    else if(!this.loading)void this.load(key);
    return true;
  }
  private async form(key:string,host:HTMLElement){
    const overlay=host.querySelector<HTMLElement>('[data-pt-form]');
    if(!overlay)return;
    const existing=overlay.querySelector<HTMLInputElement>('[name=title]');
    if(existing){existing.focus();return;}
    const version=++this.notebookTicket;
    const current=()=>this.owns(key)&&this.composeKey===key&&version===this.notebookTicket&&host.contains(overlay);
    const project=host.closest('[data-work-card]')?.getAttribute('aria-label')||this.root.querySelector('[data-workspace-screen] h2')?.textContent;
    overlay.innerHTML='<dialog data-project-composer aria-label="新建任务"><div class="sac-compose-head"><strong>新建任务</strong><span>'+safe(project??'')+'</span>'+
      btn('dismiss-add',dismissIcon,'aria-label="关闭" title="关闭"')+'</div>'+
      (this.service.batch?'<div class="sac-add-modes" role="group" aria-label="添加方式">'+
        btn('compose-new','新建任务','aria-pressed="true"')+btn('attach','从收集箱移入','aria-pressed="false"')+'</div><div data-pt-inbox hidden></div>':'')+
      '<div data-compose-status role="status"></div><form data-project-compose data-task-create aria-label="新建任务">'+
      taskCreateFields('<div data-create-owner>所属项目<span>'+safe(project||'当前项目')+'</span></div>',{category:this.drafts.get(key)?.category})+
      '<div data-pt-notebook></div><div class="sac-pt-actions">'+createActions('data-pt="cancel"','disabled')+'</div></form></dialog>';
    const form=overlay.querySelector('form')!;
    const input=form.querySelector<HTMLInputElement>('[name=title]')!;
    const draft=this.drafts.get(key);
    if(draft){
      input.value=draft.title;
      for(const name of ['day','endDay','clock','endTime'] as const){
        const value=draft[name];
        if(value===undefined)continue;
        const field=form.elements.namedItem(name) as HTMLInputElement;
        field.value=value;
        touchScheduleInput(field);
      }
      const parsed=this.parse(draft.title);
      syncScheduleInputs(form,parsed.due);
      form.querySelector<HTMLInputElement>('[name=important]')!.checked=draft.important??!!parsed.important;
      for(const name of ['note','deadlineDay','deadlineClock','reminder','repeat'] as const){
        if(draft[name])(form.elements.namedItem(name) as HTMLInputElement).value=draft[name]!;
      }
      refreshTimeFields(form);
      const interval=form.querySelector<HTMLInputElement>('[name=repeatInterval]');
      if(interval)interval.value=draft.repeatInterval??'';
      for(const field of form.querySelectorAll<HTMLInputElement>('[name=repeatWeekday]'))
        field.checked=!!draft.repeatWeekday?.includes(field.value);
      if(draft.deadlineDay||draft.deadlineClock||draft.reminder||draft.repeat)form.querySelector('details')!.open=true;
    }
    bindTimeFields(form);
    this.releaseComposer=showTaskWindow(overlay.querySelector('dialog')!,input,()=>this.clearDraft(key),()=>this.busy);
    try{
      const state=await this.service.read();
      if(!current())return;
      bindCategory(form.querySelector<HTMLInputElement>('[name=category]')!,categoryNames(state.items,this.tags?.group),this.colors,name=>{this.deletedTag(name);this.changed?.();});
      if(!state.inbox&&!state.pendingInbox){
        const books=await this.service.kernel.notebooks();
        if(!current())return;
        overlay.querySelector('[data-pt-notebook]')!.innerHTML='<label>任务收集箱保存到 <select required name="notebook"><option value="">选择笔记本</option>'+
          books.filter(b=>validId(b.id)).map(b=>'<option value="'+b.id+'">'+safe(b.title)+'</option>').join('')+'</select></label>';
      }
      overlay.querySelector<HTMLButtonElement>('[type=submit]')!.disabled=false;
    }catch{if(current())this.message(key,'无法读取收集箱，请刷新后重试。');}
  }
  private reveal(key:string){
    const host=this.hosts.get(key);
    if(!host?.hasAttribute('data-pt-peek'))return;
    delete host.dataset.ptPeek;
    const card=host.closest<HTMLElement>('[data-work-card]');
    if(card)this.expanded?.(key,card);
  }
  private tagsDirty=false;
  private deletedTag(name:string){
    if(this.tags?.category===name){this.tags.category=undefined;this.tags.clear();}
    for(const draft of this.drafts.values())if(draft.category===name)draft.category='';
    this.tagsDirty=true;
  }
  setTag(category?:string){
    if(!this.tags||!this.live())return;
    this.tags.category=category;
    for(const key of this.hosts.keys()){
      this.resetPage(key,false);
      this.incoming.add(key);
    }
    if(!this.loading&&!this.timer)void this.load();
  }
  private flushTags(){
    if(!this.tagsDirty)return;
    this.tagsDirty=false;
    for(const key of this.hosts.keys())this.incoming.add(key);
    if(!this.loading&&!this.timer&&!this.busy)void this.load();
  }
  private clearDraft(key:string,saved=false){
    this.closeComposer();
    const host=this.hosts.get(key);
    if(saved)this.reveal(key);
    else if(host?.hasAttribute('data-pt-peek')){
      this.setExpanded(key,host,false);
      host.hidden=true;
    }
    this.composeKey=undefined;
    this.drafts.delete(key);this.flushTags();
    this.hosts.get(key)?.querySelector('[data-pt-form]')?.replaceChildren();
  }
  private parse(raw:string){
    return parseTodoInput(raw,new Date(this.today+'T12:00'));
  }
  private input=(event:Event)=>{
    const input=event.target as HTMLInputElement;
    const form=input.form;
    if(!form?.matches('[data-project-compose]')||!input.matches('input,select,textarea'))return;
    const key=input.closest<HTMLElement>('[data-pt-project]')?.dataset.ptProject;
    if(key&&this.composeKey===key&&this.owns(key)){
      // A late save from a previous page may only clear its own snapshot.
      const draft:ProjectTaskDraft={title:'',...this.drafts.get(key)};
      const name=input.name;
      if(name==='title'){
        draft.title=input.value;
        const parsed=this.parse(input.value);
        if(syncScheduleInputs(form,parsed.due))refreshTimeFields(form);
        if(draft.important===undefined)form.querySelector<HTMLInputElement>('[name=important]')!.checked=!!parsed.important;
      }else if(name==='important')draft.important=input.checked;
      else if(name==='repeatWeekday')draft.repeatWeekday=Array.from(form.querySelectorAll<HTMLInputElement>('[name=repeatWeekday]:checked'),e=>e.value).join('');
      else if(name==='category'||name==='note'||name==='deadlineDay'||name==='deadlineClock'||name==='reminder'||name==='repeat'||name==='repeatInterval')draft[name]=input.value;
      else if(name==='day'||name==='endDay'||name==='clock'||name==='endTime'){
        draft[name]=input.value;
        touchScheduleInput(input);
      }
      if(Object.values(draft).some(Boolean)||draft.day!==undefined||draft.clock!==undefined||draft.important!==undefined)this.drafts.set(key,draft);
      else this.drafts.delete(key);
    }
  };
  private submit=(event:SubmitEvent)=>{
    const form=event.target as HTMLFormElement;
    if(!form.matches('[data-project-compose]'))return;
    event.preventDefault();
    const key=form.closest<HTMLElement>('[data-pt-project]')?.dataset.ptProject;
    if(form.hidden||!key||this.composeKey!==key||!this.owns(key)||this.busy||this.loading||
       form.querySelector<HTMLButtonElement>('[type=submit]')?.disabled)return;
    const input=form.querySelector<HTMLInputElement>('[name=title]')!;
    const draft=this.drafts.get(key);
    const {title,due}=this.parse(input.value);
    if(!title.trim()){this.message(key,'请填写任务名称。');input.focus();return;}
    syncScheduleInputs(form,due);
    let fields:ReturnType<typeof creationDetails>;
    try{fields=creationDetails(form);}
    catch(error){this.message(key,errorText(error));return;}
    const notebook=form.querySelector<HTMLSelectElement>('[name=notebook]')?.value;
    const project=form.querySelector('[data-create-owner] span')?.textContent||'当前项目';
    const submit=form.querySelector<HTMLButtonElement>('[type=submit]')!;
    form.inert=true;
    submit.disabled=true;
    submit.textContent='添加中…';
    void this.run(key,async()=>{
      try{
        if(this.verifyTarget&&!await this.verifyTarget(key))throw Error('找不到目标项目，请刷新项目列表。');
        if(!this.owns(key)||!form.isConnected)return;
        const result=await this.service.add({title,fields:{...fields,workId:key},notebook});
        if(this.drafts.get(key)===draft)this.drafts.delete(key);
        if(!this.owns(key))return;
        this.clearDraft(key,true);
        const hidden=this.done||this.tags?.category!==undefined&&this.tags.category!==(fields.category??'');
        this.message(key,result.warning||taskReceipt(project,fields.category)+(hidden?' · 当前筛选未显示':''),result.task.id);
      }catch(e){
        if(e instanceof UnconfirmedAppend){
          if(this.owns(key))this.clearDraft(key,true);
          else if(this.drafts.get(key)===draft)this.drafts.delete(key);
        }
        throw e;
      }finally{
        form.inert=false;
        submit.disabled=false;
        submit.textContent='添加';
      }
    });
  };

  private async run(key:string,op:()=>Promise<string|undefined|void>){
    if(this.busy||this.loading||!this.owns(key))return;
    this.busy=true;
    const old=this.undo?.key;
    this.undo=undefined;
    if(old)this.status(old);
    try{
      const reveal=await op();
      if(this.live())this.changed?.();
      if(this.owns(key)&&!this.composeOnly)await this.load(key,reveal||undefined);
    }catch(e){
      if(this.owns(key)){
        this.message(key,errorText(e));
        if(!this.composeOnly&&!this.composeKey)await this.load(key);
      }
    }finally{this.busy=false;}
  }
  private toggle(key:string,task:NativeTodo,expected:TodoMeta,reverse=false){
    void this.run(key,async()=>{
      const result=await this.service.toggle(task,{name:'',works:new Map([[key,'']])},expected);
      if(!this.owns(key))return;
      if(!reverse)this.undo={key,task:result,expected:result.undoRepeat?.after??expected};
      this.message(key,reverse?'已撤销任务状态变更。':result.advancedTo?'已完成本次，下次 '+result.advancedTo.replace('T',' '):
        result.done?'任务已完成。':'任务已重新打开。');
      if(!result.done&&!this.done){this.resetPage(key,false);return result.id;}
    });
  }
  private marker(key:string,task:NativeTodo,expected:TodoMeta,next:'/'|' ',reverse=false){
    void this.run(key,async()=>{
      const result=await this.service.setOpenMarker!(task,key,next);
      if(!this.owns(key))return;
      if(!reverse)this.undo={key,task:result,expected,marker:task.marker==='/'?'/':' '};
      this.message(key,reverse?'已撤销任务状态变更。':next==='/'?'任务已开始。':'任务已改为未开始。');
      return task.id;
    });
  }
  private async complete(key:string,{task,meta,children}:TaskRow,childrenOnly=false){
    if(task.done){this.toggle(key,task,meta);return;}
    if(this.busy||this.loading||!this.owns(key))return;
    this.busy=true;
    try{
      const result=await toggleReviewed(this.root,this.service,task,meta,()=>this.owns(key),
        {name:'',works:new Map([[key,'']])},undefined,children,childrenOnly);
      if(!result||!this.owns(key))return;
      const saved=result.saved;
      const old=this.undo?.key;
      this.undo=saved?{key,task:saved,expected:saved.undoRepeat?.after??meta}:undefined;
      if(old&&old!==key)this.status(old);
      this.message(key,result.message??(saved?.advancedTo?'已完成本次，下次 '+saved.advancedTo.replace('T',' '):
        saved?.undoChildren?'已完成父任务和 '+saved.undoChildren.items.length+' 项子任务。':'任务已完成。'));
      this.changed?.();
      if(this.owns(key))await this.load(key,saved&&!saved.done?saved.id:undefined);
    }catch(e){
      if(this.owns(key)){this.message(key,errorText(e));await this.load(key);}
    }finally{this.busy=false;}
  }
  private changeStatus=(event:Event)=>{
    const field=event.target as HTMLSelectElement;
    if(!field.matches('select[data-pt-state]'))return;
    const next=field.value;
    field.value=field.dataset.ptState!;
    if(next===field.value||!this.service.setOpenMarker||!this.live()||this.dialog||this.busy||this.loading)return;
    const entry=this.entry(field);
    if(!entry)return;
    const {key,row}=entry,{task,meta}=row;
    if(next==='done')this.complete(key,row);
    else if(task.done)this.toggle(key,{...task,restoreMarker:next==='active'?'/':undefined},meta);
    else this.marker(key,task,meta,next==='active'?'/':' ');
  };

  private modal(title:string){
    const el=this.dialog=this.root.ownerDocument.createElement('dialog');
    this.back=this.root.ownerDocument.activeElement as HTMLElement;
    el.className='sac-pt-confirm';
    el.setAttribute('aria-label',title);
    el.oncancel=e=>{e.preventDefault();this.close();};
    this.root.querySelector('.sac-page-inner')?.append(el);
    if(!el.parentNode)this.root.append(el);
    if(el.showModal)el.showModal();else el.setAttribute('open','');
    return el;
  }
  private confirm(title:string,body:string,accept:string,action:()=>void){
    const el=this.modal(title);
    this.onConfirm=action;
    el.innerHTML='<h3>'+safe(title)+'</h3><p>'+safe(body)+'</p><footer>'+btn('dismiss','取消')+btn('confirm',safe(accept))+'</footer>';
    el.querySelector('button')?.focus();
  }
  private composeMode(key:string,existing:boolean){
    const host=this.hosts.get(key)!;
    const dialog=host.querySelector<HTMLDialogElement>('[data-project-composer]');
    const box=dialog?.querySelector<HTMLElement>('[data-pt-inbox]');
    if(!dialog||!box||!this.service.batch||this.composeKey!==key||existing===!box.hidden)return;
    const form=dialog.querySelector('form')!;
    form.hidden=existing;box.hidden=!existing;
    for(const b of dialog.querySelectorAll<HTMLElement>('.sac-add-modes button'))
      b.setAttribute('aria-pressed',String((b.dataset.pt==='attach')===existing));
    this.unmountPicker?.();this.unmountPicker=undefined;box.replaceChildren();
    this.message(key,'');
    if(!existing){form.querySelector('input')?.focus();return;}
    const title=dialog.querySelector('.sac-compose-head span')!.textContent||'';
    const current=()=>this.owns(key)&&!box.hidden&&host.contains(box);
    this.unmountPicker=mountInboxPicker(box,this.service,title,this.today,current,(task,state)=>{
      void this.run(key,async()=>{
        if(this.verifyTarget&&!await this.verifyTarget(key))throw Error('找不到目标项目，请刷新项目列表。');
        if(!current())return;
        const result=await this.service.batch!([task],state,{kind:'work',workId:key});
        if(!this.owns(key))return;
        this.clearDraft(key,true);
        this.done=task.done;
        this.resetPage(key,task.done);
        if(this.service.reschedule)this.undo={key,task,expected:result.items[task.id],assigned:true};
        this.message(key,'已从收集箱移入本项目。');
        return task.id;
      });
    });
    box.querySelector('input')?.focus();
  }
  private close(){
    this.dialog?.close?.();this.dialog?.remove();
    this.dialog=this.onConfirm=undefined;
    if(this.live())this.back?.focus({preventScroll:true});
    this.back=undefined;
  }
  private entry(target:Element):Entry|undefined{
    const key=target.closest<HTMLElement>('[data-pt-project]')?.dataset.ptProject;
    const id=target.closest<HTMLElement>('[data-project-task]')?.dataset.projectTask;
    if(key&&id&&this.hosts.get(key)?.contains(target)){
      const row=this.pages.get(key)?.rows.find(r=>r.task.id===id);
      if(row)return {key,row};
    }
  }
  private click=(event:MouseEvent)=>{
    const el=(event.target as Element).closest<HTMLButtonElement>('button[data-pt]');
    if(!el||!this.live()||el.disabled||this.busy||this.loading)return;
    const act=el.dataset.pt;
    if(this.dialog){
      if(this.dialog.contains(el)){
        const fn=this.onConfirm;
        this.close();if(act==='confirm')fn?.();
      }
      return;
    }
    const key=el.closest<HTMLElement>('[data-pt-project]')?.dataset.ptProject;
    if(!key||!this.owns(key))return;
    if(act==='preview'||act==='earlier'||act==='later'){
      const group=el.dataset.group==='done'?'done':'open',page=this.pages.get(key);
      if(!page||this.project)return;
      const view=this.windows.get(key)??{};
      const start=cardOffset(view[group]??0,(page.matched??page)[group]);
      if(act==='preview')view[group]=view[group]===undefined?0:undefined;
      else view[group]=cardOffset(start+(act==='earlier'?-1:1)*cardPageSize,(page.matched??page)[group]);
      this.keepWindow(key,view);
      void this.load(key).then(()=>{
        const host=this.hosts.get(key);
        host?.querySelector<HTMLElement>('[data-group="'+group+'"][data-pt="'+act+'"]:enabled')?.focus({preventScroll:true});
      });
      return;
    }
    if(act==='attach'||act==='compose-new'){this.composeMode(key,act==='attach');return;}
    if(act==='cancel'||act==='dismiss-add'){this.clearDraft(key);return;}
    if(act==='retry'){void this.load(key);return;}
    if(act==='undo'&&this.undo?.key===key){
      const {task,expected,marker,move,assigned}=this.undo;
      if(assigned)void this.run(key,async()=>{
        await this.service.reschedule!(task,expected,{...expected,workId:undefined});
        if(this.owns(key))this.message(key,'已移回收集箱。');
      });
      else if(move)this.transfer(key,task,expected,move.from,move,true);
      else if(marker)this.marker(key,task,expected,marker,true);
      else this.toggle(key,task,expected,true);
      return;
    }
    if(act==='open'||act==='done'){this.offset=0;this.done=act==='done';void this.load(key);return;}
    if(act==='prev'||act==='next'){this.offset+=(act==='prev'?-1:1)*treePageSize;void this.load(key);return;}
    const row=this.entry(el)?.row;
    if(!row)return;
    const {task,meta}=row;
    if(act==='edit'||act==='date')this.edit(key,task.id,(meta.due||meta.deadline)?.slice(0,10)??this.today);
    if(act==='quick-child'&&!task.done){
      const host=this.hosts.get(key)!;
      const project=host.closest('[data-work-card]')?.getAttribute('aria-label')||this.root.querySelector('[data-workspace-screen] h2')?.textContent;
      this.releaseChild=quickChild(el,this.service,task,meta,{
        host:this.root,project:project||undefined,colors:this.colors,group:this.tags?.group,filter:this.tags?.category,current:()=>this.owns(key),
        view:id=>this.edit(key,id,this.today),
        verify:async()=>{
          if(this.verifyTarget&&!await this.verifyTarget(key))throw Error('项目已变更，请刷新后重试。');
        },
        removed:name=>this.deletedTag(name),
        changed:(child,dirty,receipt)=>{
          this.releaseChild=undefined;
          if(!dirty)return;
          if(child){
            this.message(key,receipt||'已添加子任务。',child.id);
            void this.load(key);
          }
          this.flushTags();this.changed?.();
        }
      });
    }
    if(act==='children'&&el.hasAttribute('aria-expanded')){
      if(this.closed.has(task.id))this.closed.delete(task.id);else this.closed.add(task.id);
      const page=this.pages.get(key)!,host=this.hosts.get(key)!;
      host.innerHTML=this.render(key,page);this.status(key);
      host.querySelector<HTMLElement>('[data-project-task="'+task.id+'"] [data-pt=children]')?.focus({preventScroll:true});
      return;
    }
    if(act==='fold'){
      if(this.closed.has(task.id))this.closed.delete(task.id);else this.closed.add(task.id);
      void this.load(key,task.id);
    }
    if(act==='toggle'||act==='children')this.complete(key,row,act==='children');
  };
  private reorder(entry:Entry,dest:Entry,after:boolean){
    const {key,row}=entry;
    if(key!==dest.key||row.task.id===dest.row.task.id)return;
    void this.run(key,async()=>{
      await this.service.reorder(key,row.task,dest.row.task,after,()=>this.owns(key));
      if(!this.owns(key))return;
      this.message(key,'已调整项目中的任务顺序。');
      return this.project?row.task.id:undefined;
    });
  }
  private parent(entry:Entry,dest?:Entry){
    const {key,row:{task}}=entry;
    const target=dest?.row.task??null;
    if(target&&(dest?.key!==key||target.done||target.rootId!==task.rootId||target.box!==task.box)){
      this.message(key,'请在本项目同一篇文档中选择未完成的父任务。');return;
    }
    if(target?.id===task.parentId||target?.id===task.id||target?.parentId===task.id){
      this.message(key,'请选择另一个父任务，不能移到自己的子任务下面。');return;
    }
    const place=target?'「'+name(target)+'」下':'项目顶层';
    this.confirm(target?'设为子任务':'移到项目顶层','将「'+name(task)+'」及其下方内容一起移到'+place+'，思源原文中的层级也会同步变化。','确认移动',()=>{
      void this.run(key,async()=>{
        await this.service.reparent(task,target,key);
        if(!this.owns(key))return;
        if(target)this.closed.delete(target.id);
        this.message(key,'已调整任务层级。');
        return task.id;
      });
    });
  }
  private async changeLevel(entry:Entry,promote:boolean){
    const {key,row}=entry;
    this.busy=true;
    try{
      const dest=await taskParent(this.service,key,row.task.id,promote,()=>this.owns(key));
      if(this.owns(key))this.parent(entry,dest?{key,row:dest}:undefined);
    }catch(e){if(this.owns(key))this.message(key,errorText(e));}
    finally{this.busy=false;}
  }
  private key=(event:KeyboardEvent)=>{
    if(this.dialog){trapDialogKey(event,this.dialog,false,()=>this.close());return;}
    if(event.isComposing||this.busy||this.loading||!this.live())return;
    const el=event.target as HTMLElement;
    if(event.key==='Escape'){
      if(this.moving){event.stopPropagation();this.clearMove();}
      else if(this.composeKey&&el.closest('[data-project-compose]')){
        event.stopPropagation();event.preventDefault();this.clearDraft(this.composeKey);
      }
      return;
    }
    if(!event.altKey||event.ctrlKey||event.metaKey||event.repeat||!el.matches('[data-pt=drag]')||
      !['ArrowUp','ArrowDown','ArrowRight','ArrowLeft'].includes(event.key))return;
    const entry=this.entry(el);
    if(!entry)return;
    event.preventDefault();event.stopPropagation();
    const {key,row}=entry,host=this.hosts.get(key)!;
    if(row.task.done)return;
    if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
      void this.changeLevel(entry,event.key==='ArrowLeft');
      return;
    }
    const rows=this.pages.get(key)!.rows.filter(r=>r.task.parentId===row.task.parentId);
    const down=event.key==='ArrowDown';
    const dest=rows[rows.indexOf(row)+(down?1:-1)];
    if(!dest){this.message(key,'当前页的这个方向已没有同级任务。');return;}
    if(!host.contains(el))return;
    this.reorder(entry,{key,row:dest},down);
  };
  private clearMove(){
    if(this.moving)this.hosts.get(this.moving.key)?.removeAttribute('data-pt-moving');
    this.drop?.target.removeAttribute('data-pt-drop');
    this.drop=this.moving=undefined;
  }
  private destination(el:HTMLElement,y:number,source:Entry):Drop|undefined{
    const host=this.hosts.get(source.key);
    if(!host?.contains(el)){
      const target=el.closest<HTMLElement>('[data-work-card]');
      const id=target?.dataset.workCard;
      if(!this.project&&this.service.transfer&&target&&id&&id!==source.key&&validId(id)&&
        (this.hosts.has(id)||this.progress.has(id))&&this.root.contains(target)&&
        target.querySelector('div[data-project-summary]')?.getAttribute('data-work-id')===id)
        return {kind:'project',target};
      return;
    }
    if(source.row.task.done)return;
    if(el.matches('[data-pt-root]')&&source.row.task.parentId)return {kind:'root',target:el};
    const dest=this.entry(el),target=el.closest<HTMLElement>('[data-project-task]');
    if(!dest||!target||dest.row.task.id===source.row.task.id||dest.row.task.done)return;
    if(el.matches('[data-pt-child]'))return {kind:'child',target,dest};
    if(dest.row.level!==source.row.level||dest.row.task.parentId!==source.row.task.parentId)return;
    const rect=target.getBoundingClientRect();
    return {dest,target,kind:y<rect.top+rect.height/2?'before':'after'};
  }
  private drag=(event:DragEvent)=>{
    if(event.type==='dragend'){this.clearMove();return;}
    if(event.type==='dragleave'){
      const el=this.drop?.target;
      if(el&&el.contains(event.target as Node)&&!el.contains(event.relatedTarget as Node|null)){
        el.removeAttribute('data-pt-drop');this.drop=undefined;
      }
      return;
    }
    if(!this.live()||this.dialog||this.busy||this.loading)return;
    const el=event.target as HTMLElement;
    if(event.type==='dragstart'){
      this.clearMove();
      if(!el.closest('[data-pt=drag]'))return;
      const source=this.entry(el);
      if(!source||source.row.task.done&&(this.project||!this.service.transfer))return;
      this.moving=source;
      if(!source.row.task.done)this.hosts.get(source.key)!.dataset.ptMoving=source.row.task.parentId?'nested':'root';
      if(event.dataTransfer){
        event.dataTransfer.effectAllowed='move';
        event.dataTransfer.setData('application/x-hwb-project-sort','sort');
        const line=el.closest<HTMLElement>('[data-project-task]');
        if(line)event.dataTransfer.setDragImage?.(line,12,14);
      }
      return;
    }
    const source=this.moving;
    if(!source)return;
    event.preventDefault();event.stopPropagation();
    const drop=this.destination(el,event.clientY,source);
    if(event.type==='dragover'){
      if(event.dataTransfer)event.dataTransfer.dropEffect=drop?'move':'none';
      if(this.drop?.target!==drop?.target||this.drop?.kind!==drop?.kind){
        this.drop?.target.removeAttribute('data-pt-drop');
        this.drop=drop;
        if(drop)drop.target.dataset.ptDrop=drop.kind;
      }
      return;
    }
    this.clearMove();
    if(!drop){this.message(source.key,'请拖到同级任务上方或下方，或拖到「设为子任务」。');return;}
    if(drop.kind==='project')this.transfer(source.key,source.row.task,source.row.meta,drop.target.dataset.workCard!);
    else if(drop.kind==='root'||drop.kind==='child')this.parent(source,drop.dest);
    else this.reorder(source,drop.dest!,drop.kind==='after');
  };
  private async transfer(from:string,task:NativeTodo,expected:TodoMeta,to:string,approval?:TransferReceipt,undo=false){
    if(this.busy||this.loading||this.project||!this.service.transfer||!this.owns(from)||!validId(to)||to===from)return;
    const card=this.root.querySelector<HTMLElement>('[data-work-card="'+to+'"]');
    const host=card?.querySelector<HTMLElement>('div[data-project-summary]');
    if(!card||host?.dataset.workId!==to)return;
    const current=()=>this.owns(from)&&this.root.contains(card)&&card.contains(host)&&card.dataset.workCard===to;
    const title=card.getAttribute('aria-label')||'目标项目';
    this.busy=true;
    try{
      if(this.verifyTarget&&!await this.verifyTarget(to))throw Error('找不到目标项目，请刷新项目列表。');
      if(!current())return;
      const {receipt,confirm}=await this.service.transfer(task,from,to,current,approval,undo);
      if(!current())return;
      if(confirm){
        const count=receipt.members.size-1;
        this.confirm('移动到「'+title+'」', '将「'+name(task)+'」'+(count?'和下方 '+count+' 项子任务':'')+
          '移入该项目。'+(task.parentId?'原父任务留在原项目。':'')+'思源原文中的位置和层级将保留。','确认移动',
          ()=>void this.transfer(from,task,expected,to,receipt));
        return;
      }
      if(host.hidden){
        this.hosts.set(to,host);host.dataset.ptProject=to;host.hidden=false;
        this.expanded?.(to,card);
      }
      const old=this.undo?.key;
      this.undo=undo?undefined:{key:to,task,expected,move:receipt};
      if(old)this.status(old);
      this.resetPage(to,task.done);
      this.message(to,undo?'已撤销移动。':'已移到「'+title+'」。');
      this.changed?.();
      await this.load(to,task.id,false,from);
    }catch(error){
      if(this.owns(from))this.message(from,errorText(error));
    }finally{this.busy=false;}
  }
}
