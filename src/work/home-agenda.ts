import {toggleReviewed} from '../todos/completion-review.ts';
import {reviewSchedule} from './schedule-review.ts';
import {getScheduleUndo,scheduleNotice,type ScheduleUndo} from '../todos/dependencies.ts';
import {repeatReceipt,taskLabels} from '../todos/labels.ts';
import type {VerifyGroupWork,WorkGroupScope} from '../todos/types.ts';
import type {TodoMeta,TodoPlan,TodoService} from '../todos/service.ts';
import {markDailyNotes,type DailyNoteLinks} from './daily-notes.ts';
import {monthBars,monthTaskLimit,barAttrs,barStyle,edges,renderBars} from './calendar-bars.ts';
import {CalendarDrag} from './calendar-drag.ts';
import {eventCaption,eventActions,eventDetails,moreLabel,safe} from './calendar-plan-view.ts';
import {clockRange,slotLabel,visibleSlot,dayKeys,defaultCalendarView,fieldsFor,fromMeta,moveDeadline,type PlanView,type Scheduled,type ScheduleRow,type Slot} from './calendar-schedule.ts';
import {readAgenda,type AgendaDay} from './home-agenda-data.ts';
import {taskStyle} from './task-tint.ts';
import {monthOverview} from './calendar-overview.ts';
import type {OpenCalendar} from './home-calendar.ts';

export type AgendaService=Pick<TodoService,'read'|'kernel'|'reschedule'>&Partial<Pick<TodoService,'toggle'>>&{verifyGroupWork?:VerifyGroupWork;dailyNotes?:DailyNoteLinks};
export interface AgendaHost {
  root:HTMLElement;
  projectNames?():ReadonlyMap<string,string>;
  preview(id:string):ScheduleRow|undefined;
  changed():void;
  filterCategory?(category?:string,defer?:boolean):void;
  selectAgendaView?():void;
}
interface AgendaPort extends AgendaHost {
  open:OpenCalendar;
  select(day:string):void;
  visible():boolean;
}
type Undo={toggle?:boolean;scheduleUndo?:ScheduleUndo;row:ScheduleRow;previous?:TodoMeta};
const previewLines=8;
const weekdays='一二三四五六日';
const label=(day:string)=>Number(day.slice(5,7))+'月'+Number(day.slice(8))+'日';
const card=(row:Scheduled,day:string,canCheck:boolean,names?:ReadonlyMap<string,string>,daily=false,span?:number)=>{
  const {task,slot,meta}=row;
  const part=visibleSlot(slot,day);
  const range=!!slot.endDay&&part.start===undefined;
  const time=range?slot.day.slice(5).replace('-','/')+'–'+slot.endDay!.slice(5).replace('-','/'):clockRange(part);
  const projectName=meta?.workId?names?.get(meta.workId):undefined;
  const {label:detail,progress,limit}=eventDetails({task,meta,projectName});
  const name=safe(task.title);
  const title='计划 '+(slot.endDay?slotLabel(slot):label(slot.day)+' '+time)+' · '+name+detail;
  const caption=eventCaption({task,meta,projectName},progress,limit,row.implicitProject);
  return `<div role="group" data-event="${safe(task.id)}"${taskStyle(meta,barStyle(span??1))}${barAttrs(span??1)}${part.start!==undefined?' data-timed':''}${meta?.important?' data-important':''}${task.done?' data-finished':''}
    title="${title}">${eventActions(row,title,canCheck)}${span===undefined?'':edges(row,day)}<time${range?' data-range':''}>${time.slice(0,5)}${time.length>5?'<span>'+time.slice(5)+'</span>':''}</time>${caption}</div>`;
};

// Only the visible period and the latest reversible move are retained. The
// same drop handler accepts items from the native todo preview below the calendar.
export class HomeAgenda {
  private readonly drag:CalendarDrag;
  private dates:string[]=[];
  private view:PlanView=defaultCalendarView;
  private days=new Map<string,AgendaDay>();
  private version=0;
  private loading=false;
  private saving=false;
  private disposed=false;
  private undo?:Undo;
  private message='';
  private receiptVersion=0;
  private selected='';
  private category?:string;
  private group?:WorkGroupScope;
  private readonly key=(event:KeyboardEvent)=>{
    if(event.key==='Escape'&&this.drag.cancel()){event.preventDefault();event.stopPropagation();}
  };
  constructor(private el:HTMLElement,private api:AgendaService,private port:AgendaPort){
    this.drag=new CalendarDrag(port.root,(id,source)=>{
      if(this.saving||this.loading||!this.port.visible())return;
      if(source.dataset.agendaSource)return this.port.preview(id);
      return this.row(source);
    },(slot,row,date)=>{
      if(row&&this.dates.includes(date))void this.move(row,slot,undefined,date);
    });
    port.root.addEventListener('keydown',this.key);
  }
  private row(source:HTMLElement){
    if(!this.el.contains(source))return;
    const date=source.closest<HTMLElement>('[data-month-day]')?.dataset.monthDay;
    return date?this.days.get(date)?.rows.find(r=>r.task.id===source.dataset.event):undefined;
  }
  ignore(event:MouseEvent){return this.drag.ignore(event);}
  async refresh(view:PlanView,start:string,end:string,selected:string,today:string,category?:string,options?:import('../category.ts').CategoryChoices,group?:WorkGroupScope){
    const ticket=++this.version;
    const current=()=>!this.disposed&&ticket===this.version&&this.port.visible();
    const moved=this.view!==view||start!==this.dates[0]||this.category!==category||this.group!==group;
    this.group=group;this.category=category;
    this.drag.cancel();
    this.loading=true;
    this.el.setAttribute('aria-busy','true');
    this.selected=selected;
    this.view=view;
    this.dates=dayKeys(start,end);
    // A move's receipt belongs to its immediate readback only. Another
    // editor or another period must never present an old destination as current.
    if(moved||ticket!==this.receiptVersion){
      // Same-period refreshes keep the old grid while the new rows load.
      // Remove a superseded receipt and its action together, before awaiting I/O.
      if(!moved && this.message)this.el.querySelector('.ha-note')?.replaceChildren();
      this.message='';this.undo=undefined;
    }
    if(moved){
      this.days.clear();
      this.paint(today,'正在读取日程…');
    }
    try{
      const days=await readAgenda(this.api,start,end,current,category,options,group,view==='week'?3:previewLines,view);
      if(!current())return;
      this.days=days;
      this.paint(today);
    }catch{
      if(!current())return;
      this.days.clear();
      this.paint(today,'暂时无法读取日程。',true);
    }finally{
      if(current()){this.loading=false;this.el.setAttribute('aria-busy',String(this.saving));}
    }
  }
  private paint(today:string,status='',failed=false){
    const board=this.el.querySelector<HTMLElement>('[data-agenda-body]')!;
    const focus=this.el.ownerDocument.activeElement as HTMLElement|null;
    const previous=focus&&board.contains(focus)?focus:undefined;
    const month=this.view==='month',daily=this.view==='day';
    const offset=month||daily?(new Date(this.dates[0]+'T12:00').getDay()+6)%7:0;
    const axis=month?'<div class="hc-weekdays" aria-hidden="true">'+[...weekdays].map(w=>'<span>周'+w+'</span>').join('')+'</div>':'';
    const names=this.days.size?this.group?.works??this.port.projectNames?.():undefined;
    // The dashboard has no fixed viewport. Bound its preview like the daily agenda.
    const max=(i:number)=>monthTaskLimit(this.days.get(this.dates[i])?.total??0,previewLines);
    const bars=month?monthBars(this.dates,d=>this.days.get(d)?.rows,max):undefined;
    const cells=this.dates.map((day,index)=>{
      const group=this.days.get(day),total=group?.total??0,rows=group?.rows??[];
      const lanes=bars?.[index];
      const cards=lanes?renderBars(lanes,({row,span})=>card(row,day,!!this.api.toggle,names,false,span)):
        rows.map(row=>card(row,day,!!this.api.toggle,names,daily)).join('');
      const current=day===today,selected=day===this.selected;
      const count=total?' · '+total+' 项日程，已完成 '+group!.done+' 项':'';
      const more=total-(month?Math.min(rows.length,max(index)):rows.length);
      const weekday=weekdays[(index+offset)%7];
      const dateText=daily?'当天任务 · 已完成 '+(group?.done??0)+' / '+total:
        (month?'':'<span>周'+weekday+'</span>')+'<b>'+Number(day.slice(-2))+'</b>';
      return `<div data-month-day="${day}"${selected?' data-selected':''}${current?' data-today':''}>
        <button type="button" data-agenda-date="${day}" ${daily?'title="查看当天完整日程"':'aria-pressed="'+selected+'"'}${current?' aria-current="date"':''}
          aria-label="${label(day)} 周${weekday}${count}"${total?' data-occupied':''}>
          ${dateText}</button>
        <div class="ha-slots">${cards}
          ${more?`<button type="button" data-agenda-action="day" aria-label="${moreLabel(more)}，查看${label(day)}全部 ${total} 项日程">${moreLabel(more)}</button>`:''}
          ${(!month&&rows.length)||(this.group?.choices??this.group?.works)?.size===0?'':`<button type="button" data-agenda-action="add" aria-label="${label(day)} ${taskLabels.create}" title="${label(day)} ${taskLabels.create}">+</button>`}
        </div></div>`;
    });
    const period=month?'本月':daily?'当天':'本周';
    const tip=this.days.size?'':this.group?.works.size===0?'本组暂无项目。请先新建项目或切换分组。':this.category!==undefined?period+'没有符合标签的日程。':this.group?'本组'+period+'暂无日程，可点空白处新建任务。':'点空白处新建任务，或把下方的任务拖到日期上';
    const overview=month&&!status?`<div data-month-overview>${monthOverview(this.selected,this.days)}</div>`:'';
    board.innerHTML=`${overview}${axis}<div class="ha-days${month?' ha-month':daily?' ha-day':''}" style="--first:${offset+1}">${cells.join('')}</div>
      <div class="ha-note" role="status"><span>${safe(status||this.message||tip)}</span>${failed?
        '<button type="button" data-agenda-action="retry">重试</button>':this.undo&&!status?
        '<button type="button" data-agenda-action="undo">撤销</button>':!status&&!this.days.size&&this.category!==undefined?
        '<button type="button" data-page-action="clear-todo-category">清除标签筛选</button>':''}</div>`;
    if(this.api.dailyNotes&&(!status||failed)){
      const ticket=this.version;
      void markDailyNotes(board,this.api.dailyNotes,this.dates[0],this.dates.at(-1)!,
        ()=>!this.disposed&&this.version===ticket&&this.port.visible());
    }
    if(previous){
      const id=previous.closest<HTMLElement>('[data-event]')?.dataset.event;
      const selector=previous.hasAttribute('data-event-check')?'[data-event-check]':'[data-event-edit]';
      const next=id?Array.from(board.querySelectorAll<HTMLElement>('[data-event]')).find(el=>
        el.dataset.event===id&&!el.hasAttribute('data-tail'))?.querySelector<HTMLElement>(selector):
        Array.from(board.querySelectorAll<HTMLElement>('[data-agenda-date]')).find(b=>b.dataset.agendaDate===previous.dataset.agendaDate);
      (next??board.querySelector<HTMLElement>('[data-selected] [data-agenda-date]'))?.focus({preventScroll:true});
    }
  }
  private select(day:string){
    this.selected=day;
    this.port.select(day);
    for(const el of this.el.querySelectorAll<HTMLElement>('[data-month-day]')){
      const current=day===el.dataset.monthDay;
      el.toggleAttribute('data-selected',current);
      if(this.view!=='day')el.querySelector('[data-agenda-date]')!.setAttribute('aria-pressed',String(current));
    }
  }
  click(event:MouseEvent){
    if(this.disposed||this.saving||this.ignore(event))return;
    const target=event.target as Element;
    const button=target.closest<HTMLElement>('button');
    const day=target.closest<HTMLElement>('[data-month-day]')?.dataset.monthDay;
    const cmd=button?.dataset.agendaAction;
    if(day&&!this.dates.includes(day))return;
    if(day&&button?.dataset.dailyNote===day){
      const ticket=this.version;
      void this.api.dailyNotes?.openExisting(day,()=>!this.disposed&&this.version===ticket&&this.port.visible());
      return;
    }
    if(cmd==='retry'){this.port.changed();return;}
    if(cmd==='undo'&&this.undo){
      const {row,previous}=this.undo;
      if(this.undo.toggle)void this.toggle(row,true);
      else void this.move(row,previous?.due?fromMeta(previous):undefined,previous??null);
      return;
    }
    const source=target.closest<HTMLElement>('[data-event]');
    if(source&&button?.hasAttribute('data-event-check')){
      const row=this.row(source);
      if(row&&!this.loading)void this.toggle(row);
      return;
    }
    if(day&&day!==this.selected)this.select(day);
    if(button?.dataset.agendaDate){
      if(this.view==='day')this.port.open(this.selected,true,{kind:'browse',view:'day'});
      return;
    }
    if(this.group?.works.size===0)return;
    if(cmd==='day')this.port.open(this.selected,true,{kind:'day'});
    else if(cmd==='new'||cmd==='add'||(day&&!button&&!source)){
      if((this.group?.choices??this.group?.works)?.size!==0)this.port.open(this.selected,true,{kind:'new'});
    }
    else if(source&&!this.loading){
      const row=this.row(source);
      if(row)this.port.open(day??row.slot.day,true,{kind:'edit',id:row.task.id});
    }
  }
  private async toggle(row:ScheduleRow,undo=false){
    if(!this.api.toggle)return;
    const service={kernel:this.api.kernel,read:()=>this.api.read(),toggle:this.api.toggle.bind(this.api)};
    await this.write(row,'任务状态未确认，请核对最新日程。',async(group,current)=>{
      const result=undo?{saved:row.task.undoRepeat?await this.api.toggle!(row.task,group):await this.api.toggle!(row.task,group,row.meta??null)}:
        await toggleReviewed(this.el,service,row.task,row.meta??null,current,group,
          group&&this.api.verifyGroupWork?async()=>{
            if(!row.meta?.workId||!await this.api.verifyGroupWork!(row.meta.workId,group))throw Error();
          }:undefined);
      if(!result||!current())return;
      const saved=result.saved;
      if(!saved){this.undo=undefined;this.message=result.message;return;}
      this.undo=undo?undefined:{row:{task:saved,meta:row.meta},toggle:true};
      this.message=undo?'已撤销':saved.advancedTo?repeatReceipt(saved.advancedTo,false):
        saved.done?'已标记完成':'已标记为未完成';
    });
  }
  private async move(row:ScheduleRow,slot?:Slot,restore?:TodoMeta|null,date?:string){
    const undo=restore!==undefined;
    const pin=undo?(restore?.deadline===undefined?{deadline:undefined}:{}):moveDeadline(row.meta);
    const fields:TodoPlan={...fieldsFor(slot),...pin};
    if(row.meta?.endDay&&!slot?.endDay)fields.endDay=undefined;
    if(fields.due===row.meta?.due&&fields.endDay===row.meta?.endDay&&fields.endTime===row.meta?.endTime)return;
    await this.write(row,'改期未确认，请核对最新日程。',async(group,current)=>{
      const state=await this.api.reschedule(row.task,row.meta,fields,group,restore,undo?this.undo?.scheduleUndo:undefined,
        undo?undefined:reviewSchedule(this.el,this.api.kernel,current));
      if(!current())return;
      const meta=state.items[row.task.id];
      const moved=meta?.due!==row.meta?.due||meta?.endDay!==row.meta?.endDay||meta?.endTime!==row.meta?.endTime||meta?.deadline!==row.meta?.deadline;
      this.undo=undo||!moved?undefined:{row:{task:row.task,meta},previous:row.meta,scheduleUndo:getScheduleUndo(state)};
      const actual=meta?.due?fromMeta(meta):slot;
      this.message=undo?'已撤销改期':'已安排到 '+(actual!.endDay?slotLabel(actual!):label(actual!.day)+' · '+clockRange(actual!))+scheduleNotice(state);
      if(date&&actual?.endDay&&actual.day<=date&&date<=actual.endDay)this.select(date);
      else if(actual&&this.dates.includes(actual.day))this.select(actual.day);
    });
  }
  private async write(row:ScheduleRow,failure:string,apply:(group:WorkGroupScope|undefined,current:()=>boolean)=>Promise<void>){
    if(this.saving||this.disposed||this.loading||!this.port.visible())return;
    const version=this.version,group=this.group;
    const current=()=>!this.disposed&&this.version===version&&this.port.visible();
    this.saving=true;this.drag.cancel();
    this.el.setAttribute('aria-busy','true');
    try{
      if(group&&this.api.verifyGroupWork){
        if(!row.meta?.workId||!await this.api.verifyGroupWork(row.meta.workId,group))throw Error();
        if(!current())return;
      }
      await apply(group,current);
    }catch(error){
      if(!current())return;
      this.undo=undefined;
      this.message=error instanceof Error&&error.message==='已取消改期。'?error.message:failure;
    }finally{
      this.saving=false;
      if(this.version===version)this.receiptVersion=version+1;
      if(!this.disposed)this.port.changed();
    }
  }
  dispose(){
    this.disposed=true;this.version++;this.days.clear();this.undo=undefined;
    this.drag.dispose();this.port.root.removeEventListener('keydown',this.key);
  }
}
