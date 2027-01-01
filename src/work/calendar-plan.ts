import {appendTaskView} from '../todos/task-create.ts';
import {toggleReviewed} from '../todos/completion-review.ts';
import {bindColorButton,colorButton} from './task-color-dialog.ts';
import type {TaskColors} from './task-color.ts';
import {prepareNameChange,nameWarning} from '../todos/task-name.ts';
import {linkWarning} from '../todos/document-picker.ts';
import {reviewSchedule} from './schedule-review.ts';
import {getScheduleUndo,scheduleNotice,samePredecessors,type ScheduleUndo} from '../todos/dependencies.ts';
import {repeatReceipt,taskLabels,taskReceipt} from '../todos/labels.ts';
import {categoryFilter,fillCategoryFilter,categoryNames,type CategoryCounts} from '../category.ts';
import {scopesOf,within} from '../todos/projection.ts';
import type {TodoMeta,TodoPlan,TodoFields} from '../todos/service.ts';
import {isValidDocumentRootId as validId} from '../core.ts';
import type {WorkGroupScope} from '../todos/types.ts';
import {UnconfirmedAppend} from '../todos/inbox-id.ts';
import {deadlineOf} from '../todos/timing.ts';
import {shiftPeriod} from './calendar-trends.ts';
import {markDailyNotes,type DailyNoteLinks} from './daily-notes.ts';
import {CalendarDrag} from './calendar-drag.ts';
import {monthOverview} from './calendar-overview.ts';
import {PlanEditor,type PlanWorks} from './calendar-plan-editor.ts';
import {taskFocusError,type TaskFocusPort} from './task-focus-controls.ts';
import {action,listView,mountMonth,planGrid,planTools,trayView} from './calendar-plan-view.ts';
import {byDayTime,checkDay,clockRange,slotLabel,visibleSlot,defaultCalendarView,fieldsFor,fromMeta,moveDeadline,rangeFor,readSchedule,readUnscheduled,selectTime,
  type OpenProjectTimeline,type PlanIntent,type PlanView,type ScheduleService,type Scheduled,type ScheduleRow,type Slot} from './calendar-schedule.ts';

interface PlanPort {
  overview:HTMLElement;
  projectNames?():ReadonlyMap<string,string>|undefined;
  api:ScheduleService;
  taskColors?:TaskColors;
  taskFocus?:TaskFocusPort;
  dailyNotes?:DailyNoteLinks;
  afterNote?():void;
  openProjectTimeline?:OpenProjectTimeline;
  today:()=>string;
  works?:PlanWorks;
  verifyGroupWork?(id:string,group:WorkGroupScope):Promise<boolean>;
  selectView(view:PlanView):void;
  close:()=>void;
  changed:()=>void;
  open:(id:string)=>Promise<void>;
  quickReceipt:(message:string,id:string)=>void;
  openSource?:(id:string)=>Promise<void>;
}
type Details=Pick<TodoPlan,'category'|'important'|'note'|'deadline'|'reminder'|'repeat'|'dependsOn'>;
type Undo={scheduleUndo?:ScheduleUndo;row:ScheduleRow;slot?:Slot;details?:Details;toggle?:boolean;previous?:TodoMeta};
// A missing key preserves the latest value; an explicit undefined clears it.
function changes(from:Details|undefined,to:Details):Details|undefined{
  const patch:Details={};
  if(from?.category!==to.category)patch.category=to.category;
  if(!!from?.important!==!!to.important)patch.important=to.important;
  if(from?.note!==to.note)patch.note=to.note;
  if(from?.deadline!==to.deadline)patch.deadline=to.deadline;
  if(from?.reminder!==to.reminder)patch.reminder=to.reminder;
  if(from?.repeat!==to.repeat)patch.repeat=to.repeat;
  if(to.dependsOn!==undefined&&!samePredecessors(from?.dependsOn,to.dependsOn))patch.dependsOn=to.dependsOn;
  return Object.keys(patch).length?patch:undefined;
}
const listPageSize=48;
const hint='点按或拖选空白时段新建任务，拖动任务改期，拉动上下边缘调整时间。';
const before=(row:ScheduleRow)=>row.meta?.due?fromMeta(row.meta):undefined;
export class CalendarPlan {
  private view:PlanView;
  private stopMonth?:()=>void;
  category?:string;
  private categories:string[]=[];
  private readonly group?:WorkGroupScope;
  private readonly timelineWorkId?:string;
  private readonly fromTask?:boolean;
  // Scope timeline edits to their original project even when the global
  // project list has no active group. Reuse the service's atomic owner check.
  private get writeScope(){
    return this.group??(this.timelineWorkId?{name:'',works:new Map([[this.timelineWorkId,'']])}:undefined);
  }
  private dayList?:Scheduled[];
  private groups=new Map<string,Scheduled[]>();
  private rows=new Map<string,ScheduleRow>();
  private drag?:CalendarDrag;
  private readonly quick:boolean;
  private editor?:PlanEditor;
  private undo?:Undo;
  private tray=false;
  private cursor?:string;
  private next?:string;
  private version=0;
  private disposed=false;
  private loading=false;
  private saving=false;
  private lastFocus?:HTMLElement;
  get blocked(){return this.quick||this.saving||!!this.get('.plan-overlay');}
  get currentView(){return this.view;}
  canLeave(silent:boolean){
    if(!this.saving&&!this.editor)return true;
    if(!silent){
      const msg=this.saving?'正在保存，请稍后再切换。':'请先保存或取消当前日程。';
      // A navigation attempt must never unlock a pending write or replace
      // a warning about an unconfirmed save.
      if(this.editor){
        const note=this.get('.plan-error');
        if(!note.textContent)note.textContent=msg;
        note.scrollIntoView?.({block:'nearest'});
      }else this.status(msg);
    }
    return false;
  }
  addOnDay(){this.edit({day:this.day});}
  constructor(private root:HTMLElement,public day:string,private port:PlanPort,intent?:PlanIntent){
    this.view=intent?.kind==='day'?'day':intent?.view??defaultCalendarView;
    this.category=intent?.category;
    this.group=intent?.group;
    this.quick=intent?.kind==='new'||intent?.kind==='edit';
    root.onclick=e=>{e.stopPropagation();if(!this.drag?.ignore(e))this.click(e);};
    root.onsubmit=e=>{e.preventDefault();void this.save();};
    // Direct Home actions share the normal editor and write path, but never
    // allocate a week board, tray or pointer listeners behind the form.
    if(intent?.kind==='new'){this.edit({day});return;}
    if(intent?.kind==='edit'){this.fromTask=intent.fromTask;this.timelineWorkId=intent.timelineWorkId;void this.openTask(intent.id);return;}
    root.innerHTML='<div class="plan-surface"><div class="plan-tools"></div><div class="plan-tray" hidden></div>'+
      '<div class="plan-board"></div><div class="plan-bottom"><span role="status"></span>'+
      action('undo','撤销')+action('refresh','刷新')+'</div></div>';
    root.onchange=e=>{
      const filter=e.target as HTMLSelectElement;
      if(!filter.hasAttribute('data-plan-category'))return;
      if(this.blocked||this.disposed){filter.value=this.category??'*';return;}
      this.selectTag(categoryFilter(filter.value));
    };
    this.drag=new CalendarDrag(root,id=>this.rows.get(id),(slot,row,date)=>{
      if(this.blocked||this.loading)return;
      if(row)void this.change(row,slot,false,undefined,date);else this.edit(slot);
    });
    void this.load();
  }
  // A preview may contain an undated task. Check the current collection instead
  // of looking up a whole month or silently scheduling it for today.
  private async readTaskRow(id:string,project?:string):Promise<ScheduleRow|undefined>{
    if(!validId(id)||project!==undefined&&!validId(project))return;
    const state=await this.port.api.read(),meta=state.items[id];
    if(this.disposed||project!==undefined&&meta?.workId!==project||
       this.group&&(!meta?.workId||!this.group.works.has(meta.workId))||
       meta&&!meta.manual&&!within(scopesOf(state),meta))return;
    const task=await this.port.api.kernel.get(id);
    if(this.disposed||!task||task.id!==id)return;
    if(meta?task.rootId!==meta.rootId||task.box!==meta.box:!within(scopesOf(state),task))return;
    this.categories=categoryNames(state.items,this.group);
    return {task,meta};
  }
  private async openTask(id:string){
    this.root.innerHTML='<div class="plan-bottom"><span role="status">正在读取任务…</span>'+action('cancel','关闭')+'</div>';
    this.loading=true;this.busy();
    try{
      const row=this.fromTask||this.timelineWorkId!==undefined?await this.readTaskRow(id,this.timelineWorkId):
        (await readSchedule(this.port.api,this.day,this.day,()=>!this.disposed,id,this.category,names=>{this.categories=names;},this.group))
          .get(this.day)?.find(r=>r.task.id===id);
      if(this.disposed)return;
      if(!row){
        this.status(this.fromTask?'这条任务已移出当前范围，请关闭后刷新。':this.timelineWorkId?'项目任务已变更，请关闭后重新打开任务。':this.group?'这条任务不在本组当前日程中。关闭后将刷新首页。':'这条任务已不在当天的日程或当前标签中。关闭后将刷新首页。');
        this.port.changed();
        return;
      }
      this.root.replaceChildren();
      this.edit(before(row)??{day:this.day},row);
    }catch{
      if(!this.disposed)this.status('暂时无法读取任务，请关闭后重试。');
    }finally{this.loading=false;this.busy();}
  }
  private get<T extends HTMLElement=HTMLElement>(selector:string){return this.root.querySelector<T>(selector)!;}
  private status(text:string){
    if(this.quick){
      if(!this.editor)this.get('[role=status]').textContent=text;
      return;
    }
    this.get('[role=status]').textContent=text|| (this.view==='month'?'点击空白处新建任务，拖动任务调整日期。':hint);
    this.get('[data-plan=undo]').hidden=!this.undo;
  }
  private busy(){this.root.setAttribute('aria-busy',String(this.saving||this.loading));}
  private selectTag(tag?:string){
    this.category=tag;
    this.cursor=this.next=undefined;
    this.undo=undefined;
    void this.load();
  }
  private async load(message='',focus?:Slot){
    this.stopMonth?.();this.stopMonth=undefined;
    const version=++this.version;
    const current=()=>!this.disposed&&version===this.version;
    this.loading=true;this.busy();this.drag?.cancel();
    const {view,day}=this;
    const {start,end}=rangeFor(view,day);
    const board=this.get('.plan-board'),tray=this.get('.plan-tray');
    const revealMonth=view==='month'&&board.querySelector<HTMLElement>('[data-selected]')?.dataset.monthDay!==day;
    const same=board.dataset.view===view&&board.dataset.category===(this.category??'*')&&(view!=='month'||board.dataset.start===start);
    board.dataset.start=start;
    if(!same)this.port.overview.replaceChildren();
    board.dataset.category=this.category??'*';
    const top=same?board.scrollTop:0,left=same?board.scrollLeft:0;
    board.dataset.view=view;
    this.rows.clear();this.groups.clear();
    const tools=this.get('.plan-tools');
    const focused=this.root.ownerDocument.activeElement as HTMLElement|null;
    const restore=focused&&tools.contains(focused)?focused.dataset:undefined;
    tools.innerHTML=planTools(view,day,this.tray,this.port.taskColors?colorButton:'');
    bindColorButton(tools,this.port.taskColors,(from,to)=>{
      if(this.disposed)return;
      if(this.category===from)this.category=to;
      this.cursor=this.next=undefined;this.undo=undefined;
      this.port.changed();void this.load();
    });
    const filter=this.get<HTMLSelectElement>('[data-plan-category]');
    const showCategories=(names:string[],counts?:CategoryCounts|null)=>{
      filter.hidden=!names.length&&this.category===undefined;
      filter.toggleAttribute('data-filtered',this.category!==undefined);
      if(!filter.hidden){
        fillCategoryFilter(filter,names,this.category,counts,this.port.taskColors);
        filter.title=filter.selectedOptions[0].textContent??'';
      }
      this.categories=names;
    };
    showCategories(this.categories);
    if(restore){
      const next=restore.planView?tools.querySelector<HTMLElement>('[data-plan-view][aria-pressed=true]'):
        restore.plan?[...tools.querySelectorAll<HTMLElement>('[data-plan]')].find(b=>b.dataset.plan===restore.plan):filter;
      next?.focus({preventScroll:true});
    }
    // Keep the existing board steady during a write readback. While busy its
    // rows are not actionable and stale asynchronous loads are ignored.
    if(!same)board.replaceChildren();
    tray.replaceChildren();tray.hidden=!this.tray;
    this.status('正在读取日程…');
    try{
      // A single snapshot supplies the board, category choices and optional
      // unscheduled tray. Never hold it across interactions.
      const state=this.port.api.read();
      const source={kernel:this.port.api.kernel,read:()=>state};
      // The backlog includes undated tasks. Do not attribute date-range counts to it.
      const options=this.tray?undefined:showCategories;
      const [groups,batch,journal]=await Promise.all([
        readSchedule(source,start,end,current,undefined,this.category,options,this.group,view),
        this.tray?readUnscheduled(source,current,this.cursor,this.category,this.group).catch(()=>undefined):undefined,
        state
      ]);
      if(!current())return;
      if(this.tray)showCategories(categoryNames(journal.items,this.group));
      this.groups=groups;
      const names=groups.size||batch?.rows.length?this.group?.works??this.port.projectNames?.():undefined;
      const remember=(item:ScheduleRow)=>{
        if(item.meta?.workId&&names)item.projectName=names.get(item.meta.workId);
        if(this.group?.workId)item.implicitProject=true;
        this.rows.set(item.task.id,item);
      };
      for(const list of groups.values())for(const item of list)if(!this.rows.has(item.task.id))remember(item);
      if(batch){
        const available=batch.rows.filter(r=>!this.rows.has(r.task.id));
        for(const item of available)remember(item);
        tray.innerHTML=trayView(available,batch.next,!!this.cursor);this.next=batch.next;
      }else if(this.tray)tray.textContent='未能读取待安排的任务，请刷新。';
      if(view==='month'){
        this.port.overview.innerHTML=monthOverview(day,groups);
        this.stopMonth=mountMonth(board,day,this.port.today(),groups,()=>this.drag?.cancel());
      }else board.innerHTML=planGrid(view,day,this.port.today(),groups);
      if(this.port.dailyNotes)void markDailyNotes(board,this.port.dailyNotes,start,end,current);
      if(view==='month'){
        // Reveal a date near the end of the month within this board only.
        // Refreshing the same month must leave manual scrolling alone.
        if(revealMonth){
          const cell=board.querySelector<HTMLElement>('[data-selected]');
          if(cell&&board.scrollHeight>board.clientHeight){
            const header=board.querySelector<HTMLElement>('.plan-month>span')!.offsetHeight;
            if(cell.offsetTop<board.scrollTop+header)board.scrollTop=cell.offsetTop-header;
            else if(cell.offsetTop+cell.offsetHeight>board.scrollTop+board.clientHeight)
              board.scrollTop=Math.min(cell.offsetTop-header,cell.offsetTop+cell.offsetHeight-board.clientHeight);
          }
        }else board.scrollTop=top;
      }else{
        if(focus)focus=visibleSlot(focus,day);
        let initial=focus?.start;
        if(initial===undefined)for(const row of groups.get(day)??[]){
          const {start}=visibleSlot(row.slot,day);
          if(start!==undefined)initial=Math.min(start,initial??1440);
        }
        const visibleHeight=board.clientHeight-(board.querySelector<HTMLElement>('.plan-sticky')?.offsetHeight??0);
        const visible=focus?.start===undefined||
          (focus.start/60*64>=top&&(focus.end??focus.start+15)/60*64<=top+visibleHeight);
        board.scrollTop=same&&visible?top:Math.max(0,((initial??540)/60-1.5)*64);
        if(same)board.scrollLeft=left;
        if(board.scrollWidth>board.clientWidth){
          const el=board.querySelector<HTMLElement>('[data-slot="'+day+'"]');
          if(el&&(!same||focus))board.scrollLeft=el.offsetLeft-(board.clientWidth-el.offsetWidth)/2;
        }
      }
      const empty=!message&&!groups.size&&this.category!==undefined;
      this.status(message||(empty?'这段时间没有符合标签的日程。':''));
      if(empty)this.get('[role=status]').insertAdjacentHTML('beforeend',action('clear-tag','清除标签筛选'));
    }catch{
      if(!current())return;
      board.textContent='暂时无法读取日程。';
      if(!this.tray)showCategories(this.categories,null);
      this.port.overview.replaceChildren();
      this.status((message?message+' · ':'')+'请刷新后重试。');
    }finally{if(current()){this.loading=false;this.busy();}}
  }
  private overlay(){
    this.lastFocus=this.root.ownerDocument.activeElement as HTMLElement;
    const layer=this.root.ownerDocument.createElement('div');
    layer.className='plan-overlay';
    const panel=this.root.closest<HTMLElement>('.hwb-calendar')!;
    layer.setAttribute('role','dialog');
    if(!panel.hasAttribute('data-inline'))layer.setAttribute('aria-modal','true');
    this.get('.plan-surface').inert=true;
    panel.querySelector('header')!.inert=true;
    this.root.append(layer);return layer;
  }
  private refreshAfterEdit=false;
  private dismiss(){
    if(this.quick){this.port.close();return;}
    this.clearEditor();
    this.get('.plan-overlay')?.remove();
    this.get('.plan-surface').inert=false;
    this.root.closest('.hwb-calendar')!.querySelector('header')!.inert=false;
    if(this.lastFocus?.isConnected)this.lastFocus.focus({preventScroll:true});
    this.lastFocus=undefined;
    if(this.refreshAfterEdit){this.refreshAfterEdit=false;void this.load();}
  }
  private clearEditor(){
    this.dayList=undefined;
    this.editor?.dispose();
    this.editor=undefined;
  }
  private edit(slot:Slot,row?:ScheduleRow){
    const layer=this.quick?this.root:this.overlay();
    layer.setAttribute('aria-label',row?taskLabels.edit:taskLabels.create);
    const canOpen=!!(this.port.openProjectTimeline&&row?.meta?.workId&&validId(row.meta.workId));
    // Editing an independent deadline in the tray must not turn it into a
    // plan for the selected day. Keep quick scheduling for wholly undated rows.
    const optionalPlan=!row?.meta?.due&&!!(this.fromTask||this.timelineWorkId||row?.meta?.deadline);
    this.editor=new PlanEditor(layer,this.port.api,slot,row,this.category,this.categories,this.group,this.port.works,
      !!this.port.openSource,this.port.taskFocus,canOpen,optionalPlan,this.port.taskColors,from=>{
        if(this.disposed)return;
        if(from&&this.category===from)this.category=undefined;
        this.refreshAfterEdit=true;this.undo=undefined;this.port.changed();
      },this.group?async()=>{await this.verifyOwner(row?.meta?.workId);}:undefined,this.port.open);
    if(this.editor.documents)this.editor.documents.onOpened=()=>{if(!this.saving)this.dismiss();};
  }
  private list(day:string,page=0){
    // One busy day can contain thousands of items. Page the snapshot the
    // visible board already owns rather than building all those DOM nodes.
    const rows=this.groups.get(day),size=listPageSize;
    if(!rows?.length||page<0||page*size>=rows.length||!Number.isSafeInteger(page))return;
    const layer=this.get('.plan-overlay')??this.overlay();
    if(layer.dataset.listDay!==day||!this.dayList)
      this.dayList=this.view==='month'?rows.slice().sort((a,b)=>byDayTime(a,b,day)):rows;
    layer.setAttribute('aria-label','当日日程');
    layer.dataset.listDay=day;
    layer.dataset.listPage=String(page);
    const count=Math.ceil(rows.length/size);
    const pages=count>1?'<div class="plan-extras">'+(page?action('prev-list','上一页'):'')+
      '<span role="status">'+(page+1)+' / '+count+'</span>'+(page+1<count?action('next-list','下一页'):'')+'</div>':'';
    layer.innerHTML='<div class="plan-editor"><strong>'+day+'</strong><div class="plan-list">'+
      listView(this.dayList.slice(page*size,(page+1)*size),day)+'</div>'+pages+action('cancel','关闭')+'</div>';
    (layer.querySelector<HTMLElement>('[data-event-edit]')??this.get('[data-plan=cancel]')).focus();
  }
  private click(e:MouseEvent){
    if(this.saving||this.disposed)return;
    const target=e.target as HTMLElement;
    const button=target.closest<HTMLElement>('button');
    const {plan,planView,jump,list,quick}=button?.dataset??{};
    const event=target.closest<HTMLElement>('[data-event]')?.dataset.event;
    if(plan==='cancel'||plan==='dismiss'){this.dismiss();return;}
    if(this.editor){
      if(plan==='assign'){void this.editor.chooseWork();return;}
      const row=this.editor.row;
      if(row){
        if(button?.hasAttribute('data-task-focus')){
          if(!row.task.done&&e.detail<=1&&this.port.taskFocus&&this.editor.form.contains(button))
            void this.pressFocus(this.editor,row,this.port.taskFocus);
          return;
        }
        if(plan==='timeline'&&this.port.openProjectTimeline&&row.meta?.workId&&validId(row.meta.workId)){
          if(this.editor.edited){
            this.editor.error('请先保存修改，再查看项目时间线。');return;
          }
          const day=row.meta.due?.slice(0,10)??this.day;
          this.dismiss();
          this.port.openProjectTimeline(row.meta.workId,day);
          return;
        }
        if(plan==='skip-repeat'||plan==='toggle'||plan==='unschedule'){
          if(e.detail>1)return;
          if(this.editor.edited){
            this.editor.error('请先保存修改，再'+(plan==='skip-repeat'?taskLabels.skipOnce:plan==='unschedule'?'移出日历':'更改完成状态')+'。');
            return;
          }
          if(plan==='unschedule')void this.change(row);
          else if(plan==='toggle')void this.toggle(row);
          else if(row.meta?.repeat&&!row.task.done)void this.toggle(row,false,true);
          return;
        }
        if((plan==='original'||plan==='source')&&this.editor.edited){
          this.editor.error('请先保存修改，再查看原文。');return;
        }
        if(plan==='original')void this.write(async()=>{await this.port.open(row.task.id);return '';});
        if(plan==='source'&&row.meta?.source&&this.port.openSource){
          const source=row.meta.source;
          void this.write(async()=>{await this.port.openSource!(source);return '';});
        }
      }
      return;
    }
    if(plan==='undo'&&this.undo&&!this.loading){
      const {row,slot,toggle,details}=this.undo;
      if(toggle)void this.toggle(row,true);
      else void this.change(row,slot,true,details);
      return;
    }
    if(event&&!this.loading){
      const row=this.rows.get(event);
      if(row&&button?.hasAttribute('data-event-check'))void this.checkEvent(row,button);
      else if(row){
        if(this.get('.plan-overlay'))this.dismiss();
        this.edit(before(row)??{day:this.day},row);
      }
      return;
    }
    if(plan==='prev-list'||plan==='next-list'){
      const data=this.get('.plan-overlay')?.dataset;
      if(data?.listDay)this.list(data.listDay,Number(data.listPage)+(plan==='next-list'?1:-1));
      return;
    }
    if(this.blocked)return;
    if(button?.dataset.dailyNote){
      const ticket=this.version;
      const active=()=>!this.disposed&&!this.blocked&&this.version===ticket;
      if(!this.loading)void this.port.dailyNotes?.openExisting(button.dataset.dailyNote,active).then(opened=>{
        if(opened&&active())this.port.afterNote?.();
      });
      return;
    }
    if(planView==='week'||planView==='day'||planView==='month'){
      if(planView===this.view)return;
      this.view=planView;this.port.selectView(planView);void this.load();return;
    }
    if(plan==='prev'||plan==='next'||plan==='today'||jump){
      const step=plan==='prev'?-1:1;
      const next=jump??(plan==='today'?this.port.today():shiftPeriod(this.view,this.day,step));
      if(!checkDay(next)||next<'1001-01-01'||next>'9998-12-31')return;
      this.day=next;
      if(jump){this.view='day';this.port.selectView('day');}
      void this.load();return;
    }
    if(plan==='new'){this.edit(this.view==='month'?{day:this.day}:selectTime(this.day,540));return;}
    if(plan==='clear-tag'){this.selectTag();return;}
    if(plan==='refresh'){void this.load();return;}
    if(plan==='backlog'||plan==='first'||plan==='more'){
      if(plan==='backlog')this.tray=!this.tray;
      this.cursor=plan==='more'?this.next:undefined;
      void this.load();return;
    }
    if(this.loading)return;
    if(list){this.list(list);return;}
    const day=quick??target.dataset.monthDay??target.dataset.allday;
    if(day){this.edit({day});return;}
    const date=target.dataset.slot;
    if(date){
      const b=target.getBoundingClientRect();
      this.edit(selectTime(date,b.height?(e.clientY-b.top)*1440/b.height:540));
    }
  }
  // Timer actions use the saved task, not the proposed slot (in particular
  // the date prefilled for unscheduled items). Do not submit or rebuild the form.
  private async pressFocus(editor:PlanEditor,row:ScheduleRow,focus:TaskFocusPort){
    this.saving=true;this.busy();
    const live=()=>!this.disposed&&this.editor===editor&&editor.form.isConnected;
    try{
      if(editor.reassigned){editor.error('请先保存归属修改，再操作专注计时。');return;}
      const state=focus.getState(row.task.id);
      if(this.group)await this.verifyOwner(row.meta?.workId);
      if(!live())return;
      if(state!==focus.getState(row.task.id))throw Error('专注状态已变化，请重新操作。');
      const message=await focus.press(row.task,row.meta?.workId);
      // The button itself confirms normal changes. As on Home, call out a
      // paused interval from another workspace without shifting the draft.
      if(live())editor.focusResult(message.startsWith('已暂停上一轮')?message:'');
    }catch(error){
      if(live())editor.focusResult(taskFocusError(error));
    }finally{this.saving=false;this.busy();}
  }
  // Revalidate only the workspace being written. The scope supplied by Home
  // is a snapshot and may have been changed from another SiYuan window.
  private async verifyOwner(workId?:string){
    const group=this.group;
    let title:string|undefined;
    if(group){
      if(!workId||!group.works.has(workId)||!await this.port.verifyGroupWork?.(workId,group))
        throw Error('项目已移组或暂不可用，请回到首页刷新分组。');
      title=group.works.get(workId);
    }else{
      const owner=validId(workId)&&(await this.port.works?.(workId))?.find(w=>w.id===workId&&!w.unavailable);
      if(!owner)throw Error('项目暂不可用，请重新选择归属或改为收集箱。');
      title=owner.title;
    }
    if(this.disposed||!this.root.isConnected)throw Error('已关闭日历。');
    return title||'所选项目';
  }
  private async save(){
    const editor=this.editor;
    if(!editor||this.saving||this.disposed)return;
    const value=editor.value();if(!value)return;
    const {slot,title,notebook,category,important,note,workId,deadline,reminder,repeat}=value;
    if(editor.row){
      const {meta}=editor.row;
      // In the tray the selected day is just a suggestion. A document-only
      // change must not silently put a previously undated task on that day.
      if(!editor.reassigned&&!meta?.due&&(editor.documents?.dirty||editor.renamed)&&!editor.form.hasAttribute('data-edited'))
        return this.change(editor.row);
      // Showing an inherited deadline on the form must not migrate the
      // record when the user edits only a note, category or star.
      const unchanged=(deadlineOf(meta)??'')===deadline;
      return this.change(editor.row,value.unscheduled?undefined:slot,false,changes(meta,unchanged?{...value,deadline:meta?.deadline}:value));
    }
    let added:string|undefined;
    await this.write(async()=>{
      const project=workId?await this.verifyOwner(workId):undefined;
      const result=await this.port.api.add({title:title!,notebook,fields:{...fieldsFor(slot),deadline,reminder,repeat,...category&&{category},
        ...important&&{important},...note&&{note},...workId&&{workId}}});
      this.undo=undefined;this.port.changed();
      if(this.disposed)return;
      added=result.task.id;
      if(result.warning)return {warning:result.warning};
      const hidden=this.group&&!workId||this.category!==undefined&&this.category!==(category??'');
      const message=taskReceipt(project,category)+(hidden?' · 当前筛选未显示':'');
      if(this.quick){
        this.port.close();
        this.port.quickReceipt(message,added);
        return;
      }
      return message;
    });
    if(added&&!this.disposed)appendTaskView(this.get(this.quick?'.plan-error':'.plan-bottom [role=status]'),added,this.port.open);
  }
  private receipt(message:string,category?:string){
    return this.category===undefined||this.category===(category??'')?message:message+' · 不在当前标签中';
  }
  private async checkEvent(row:ScheduleRow,button:HTMLElement){
    const layer=button.closest<HTMLElement>('[data-list-day]');
    const listDay=layer?.dataset.listDay;
    const scroll=layer?.querySelector('.plan-editor')?.scrollTop??0;
    const focused=button===button.ownerDocument.activeElement;
    await this.toggle(row);
    if(this.disposed||this.loading)return;
    if(layer&&listDay){
      if(!layer.isConnected)return;
      const total=this.groups.get(listDay)?.length??0;
      if(!total){this.dismiss();return;}
      this.dayList=undefined;
      this.list(listDay,Math.min(Number(layer.dataset.listPage),Math.ceil(total/listPageSize)-1));
      layer.querySelector('.plan-editor')!.scrollTop=scroll;
    }
    if(focused&&(layer||button.ownerDocument.activeElement===button.ownerDocument.body)){
      const host=layer??this.get('.plan-board');
      for(const check of host.querySelectorAll<HTMLElement>('[data-event-check]')){
        if(check.closest<HTMLElement>('[data-event]')?.dataset.event===row.task.id){
          check.focus({preventScroll:true});break;
        }
      }
    }
  }
  private async toggle(row:ScheduleRow,undo=false,skip=false){
    await this.write(async()=>{
      if(this.group)await this.verifyOwner(row.meta?.workId);
      const result=undo||skip?{saved:undo&&row.task.undoRepeat?await this.port.api.toggle(row.task,this.writeScope):
        await this.port.api.toggle(row.task,this.writeScope,row.meta??null,skip)}:
        await toggleReviewed(this.root,this.port.api,row.task,row.meta??null,()=>!this.disposed,this.writeScope,
          this.group?async()=>{await this.verifyOwner(row.meta?.workId);}:undefined);
      if(!result)return;
      const updated=result.saved;
      if(!updated){this.undo=undefined;this.port.changed();return result.message;}
      this.undo=undo?undefined:{row:{task:updated,meta:row.meta},toggle:true};
      this.port.changed();
      if(undo)return '已撤销';
      if(updated.advancedTo)return repeatReceipt(updated.advancedTo,skip);
      return row.task.done?'已标记为未完成':'已标记完成';
    });
  }
  private async change(row:ScheduleRow,slot?:Slot,undo=false,details?:Details,date?:string){
    const editor=!undo&&this.editor?.row===row?this.editor:undefined;
    const picker=editor?.documents;
    const links=picker?.dirty?picker:undefined;
    const reassign=editor?.reassigned;
    const fields:TodoFields={...fieldsFor(slot),...details};
    if(reassign)fields.workId=editor.workId;
    if(row.meta?.endDay&&!slot?.endDay)fields.endDay=undefined;
    const rescheduled=fields.due!==row.meta?.due||fields.endDay!==row.meta?.endDay||fields.endTime!==row.meta?.endTime;
    if(!reassign&&!rescheduled&&!details&&!editor?.renamed){
      if(links)return this.write(async()=>{
        if(this.group)await this.verifyOwner(row.meta?.workId);
        await links.save();
        this.undo=undefined;this.port.changed();
        return '已更新关联文档';
      });
      if(this.editor)this.dismiss();return;
    }
    if(rescheduled&&!undo){
      details={...moveDeadline(row.meta),...details};
      if(!slot){
        // Removing a plan disables only reminders/rules without a date.
        // The journal drops the empty deadline sentinel without a plan.
        // Restore it on undo so a plan doesn't become a legacy deadline.
        if(row.meta?.deadline==='')details.deadline=undefined;
        if(row.meta?.reminder?.startsWith('plan'))details.reminder=undefined;
        if(row.meta?.repeat&&!deadlineOf(row.meta))details.repeat=undefined;
      }
      Object.assign(fields,details);
    }
    await this.write(async()=>{
      if(this.group)await this.verifyOwner(row.meta?.workId);
      const review=undo?undefined:reviewSchedule(this.root,this.port.api.kernel,()=>!this.disposed);
      if(reassign&&review)await editor.prepareMove(review);
      const rename=editor?.renamed?await prepareNameChange(editor.form,this.port.api.kernel,row.task):undefined;
      if(this.disposed)throw Error('已关闭任务编辑。');
      // A note/category-only edit may have merged into a newer occurrence
      // from another window. Never restore recurrence state on its undo.
      const restore=undo&&(rescheduled||details&&Object.hasOwn(details,'repeat'))?
        this.undo?.previous??null:undefined;
      const result=await this.port.api.reschedule(row.task,row.meta,fields,this.writeScope,restore,undo?this.undo?.scheduleUndo:undefined,
        review);
      const saved={task:row.task,meta:result.items[row.task.id]};
      // Reverse only fields edited here. A concurrently changed date, note
      // or category must not become part of this window's undo.
      const scheduleUndo=getScheduleUndo(result);
      const previous=details?.dependsOn?{...row.meta,dependsOn:row.meta?.dependsOn??[]}:row.meta;
      const reverse=details?changes({...row.meta,...details},previous??{}):undefined;
      const moved=saved.meta?.due!==row.meta?.due||saved.meta?.endDay!==row.meta?.endDay||saved.meta?.endTime!==row.meta?.endTime;
      this.undo=undo||reassign||links||rename||!moved&&!reverse?undefined:{row:saved,previous:row.meta,slot:before(rescheduled||scheduleUndo?row:saved),
        details:reverse,scheduleUndo};
      if(links)try{await links.save();}catch{this.port.changed();return {warning:linkWarning+(rename?' 名称未修改。':'')};}
      if(rename)try{await rename();}catch{this.port.changed();return {warning:nameWarning};}
      this.port.changed();
      const actual=before(saved);
      const message=undo?'已撤销日程修改':reassign?(fields.workId?'已更改任务项目':'已移至收集箱')+
        (this.group&&!this.group.works.has(fields.workId??'')?' · 不在当前分组中':''):!rescheduled?(rename?'已更新任务':'已更新日程详情'):actual?'已安排到 '+(actual.endDay?slotLabel(actual):actual.day+' · '+clockRange(actual)):'已移出日历，任务仍在任务列表中';
      return this.receipt(message+scheduleNotice(result),saved.meta?.category);
    },rescheduled?slot:undefined,date);
  }
  private async write(run:()=>Promise<string|{warning:string}|undefined>,slot?:Slot,date?:string){
    if(this.saving||this.disposed)return;
    this.saving=true;this.busy();this.drag?.cancel();
    this.editor?.setSaving(true);this.status('正在保存…');
    try{
      const result=await run();
      if(this.disposed)return;
      if(result===undefined){this.editor?.setSaving(false);this.status('');return;}
      if(this.undo?.scheduleUndo&&!this.undo.toggle)slot=before(this.undo.row);
      if(slot){
        const focus=date??this.day;
        this.day=slot.endDay&&slot.day<=focus&&focus<=slot.endDay?focus:slot.day;
      }
      if(this.quick){
        if(typeof result!=='string')this.editor!.error(result.warning,true);
        else if(this.undo&&(this.undo.toggle||this.undo.scheduleUndo||!this.undo.row.meta?.due)){
          this.clearEditor();
          this.root.innerHTML='<div class="plan-bottom"><span role="status"></span>'+action('undo','撤销')+action('cancel','关闭')+'</div>';
          this.status(result);this.get('[data-plan=cancel]').focus();
        }else this.port.close();
        return;
      }
      if(this.editor)this.dismiss();
      this.saving=false;
      await this.load(typeof result==='string'?result:result.warning,slot);
    }catch(err){
      if(this.disposed)return;
      const uncertain=err instanceof UnconfirmedAppend;
      const text=uncertain?err.message:err instanceof Error&&/^(请|该|原任务|无法|已|任务|收集箱|项目|来源)/.test(err.message)?
        err.message:'操作未完成，请刷新核对。';
      this.status(text);
      if(this.editor)this.editor.error(text,uncertain);
      else if(!this.quick)await this.load(text);
    }finally{this.saving=false;this.busy();}
  }
  escape(){
    if(this.drag?.cancel()||this.saving)return true;
    if(this.get('.plan-overlay')){this.dismiss();return true;}
    return false;
  }
  dispose(){
    this.disposed=true;this.version++;
    this.stopMonth?.();this.stopMonth=undefined;
    this.drag?.dispose();this.rows.clear();this.groups.clear();
    this.root.onclick=this.root.onsubmit=this.root.onchange=null;this.categories=[];
    this.clearEditor();this.lastFocus=undefined;this.undo=undefined;
    this.root.replaceChildren();
  }
}
