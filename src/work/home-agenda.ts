import {taskLabels} from '../todos/labels.ts';
import type {VerifyGroupWork,WorkGroupScope} from '../todos/types.ts';
import type {TodoMeta,TodoService} from '../todos/service.ts';
import {CalendarDrag} from './calendar-drag.ts';
import {eventDetails,safe} from './calendar-plan-view.ts';
import {clockRange,dayKeys,fieldsFor,fromMeta,moveDeadline,type Scheduled,type ScheduleRow,type Slot} from './calendar-schedule.ts';
import {readAgenda,type AgendaDay} from './home-agenda-data.ts';
import type {OpenCalendar} from './home-calendar.ts';

export type AgendaService=Pick<TodoService,'read'|'kernel'|'reschedule'>&{verifyGroupWork?:VerifyGroupWork};
export interface AgendaHost {
  root:HTMLElement;
  preview(id:string):ScheduleRow|undefined;
  changed():void;
  filterCategory?(category?:string,defer?:boolean):void;
}
interface AgendaPort extends AgendaHost {
  open:OpenCalendar;
  select(day:string):void;
  visible():boolean;
}
type Undo={row:ScheduleRow;previous?:TodoMeta};
const weekdays='一二三四五六日';
const label=(day:string)=>Number(day.slice(5,7))+'月'+Number(day.slice(8))+'日';
const card=(row:Scheduled)=>{
  const {task,slot,meta}=row;
  const time=clockRange(slot);
  const {label:detail,progress,limit}=eventDetails(row);
  const name=safe(task.title);
  const category=meta?.category?safe(meta.category):'';
  const title=label(slot.day)+' '+time+' · '+name+(category?' · '+category:'')+detail;
  const notes=[limit,category].filter(Boolean).join(' · ');
  return `<button type="button" data-event="${safe(task.id)}"${meta?.important?' data-important':''}${task.done?' data-finished':''}
    title="${title}" aria-label="${taskLabels.edit} · ${title}" aria-haspopup="dialog"><time>${time.slice(0,5)}${time.length>5?'<span>'+time.slice(5)+'</span>':''}</time><b>${progress}${name}</b>${notes?'<small>'+notes+'</small>':''}</button>`;
};

// Only the visible period and the latest reversible move are retained. The
// same drop handler accepts items from the native todo preview below the calendar.
export class HomeAgenda {
  private readonly drag:CalendarDrag;
  private dates:string[]=[];
  private view:'week'|'month'='week';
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
    },(slot,row)=>{
      if(row&&this.dates.includes(slot.day))void this.move(row,slot);
    });
    port.root.addEventListener('keydown',this.key);
  }
  private row(source:HTMLElement){
    if(!this.el.contains(source))return;
    const date=source.closest<HTMLElement>('[data-month-day]')?.dataset.monthDay;
    return date?this.days.get(date)?.rows.find(r=>r.task.id===source.dataset.event):undefined;
  }
  ignore(event:MouseEvent){return this.drag.ignore(event);}
  async refresh(view:'week'|'month',start:string,end:string,selected:string,today:string,category?:string,options?:(names:string[])=>void,group?:WorkGroupScope){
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
      const days=await readAgenda(this.api,start,end,current,category,options,group,view==='week'?3:2);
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
    const previous=focus&&board.contains(focus)?focus.dataset:undefined;
    const month=this.view==='month';
    const offset=month?(new Date(this.dates[0]+'T12:00').getDay()+6)%7:0;
    const axis=month?'<div class="hc-weekdays" aria-hidden="true">'+[...weekdays].map(w=>'<span>周'+w+'</span>').join('')+'</div>':'';
    const cells=this.dates.map((day,index)=>{
      const group=this.days.get(day),total=group?.total??0,rows=group?.rows??[];
      const current=day===today,selected=day===this.selected;
      const count=total?' · '+total+' 项日程，已完成 '+group!.done+' 项':'';
      const more=total-rows.length;
      const weekday=weekdays[(index+offset)%7];
      return `<div data-month-day="${day}"${selected?' data-selected':''}${current?' data-today':''}>
        <button type="button" data-agenda-date="${day}" aria-pressed="${selected}"${current?' aria-current="date"':''}
          aria-label="${label(day)} 周${weekday}${count}"${total?' data-occupied':''}>
          ${month?'':'<span>周'+weekday+'</span>'}<b>${Number(day.slice(-2))}</b></button>
        <div class="ha-slots">${rows.map(card).join('')}
          ${more?`<button type="button" data-agenda-action="day" aria-label="查看${label(day)}全部 ${total} 项日程">${month?(more>99?'99+':'+'+more):'另 '+more+' 项'}</button>`:
            rows.length||this.group?.works.size===0?'':`<button type="button" data-agenda-action="add" aria-label="${label(day)} ${taskLabels.create}" title="${label(day)} ${taskLabels.create}">+</button>`}
        </div></div>`;
    });
    const period=month?'本月':'本周';
    const tip=this.days.size?'':this.group?.works.size===0?'本组暂无工作区。请先新建工作区或切换分组。':this.category!==undefined?period+'没有符合分类的日程。':this.group?'本组'+period+'暂无日程，可点空白处新建任务。':'点空白处新建任务，或把下方的任务拖到日期上';
    board.innerHTML=`${axis}<div class="ha-days${month?' ha-month':''}" style="--first:${offset+1}">${cells.join('')}</div>
      <div class="ha-note" role="status"><span>${safe(status||this.message||tip)}</span>${failed?
        '<button type="button" data-agenda-action="retry">重试</button>':this.undo&&!status?
        '<button type="button" data-agenda-action="undo">撤销</button>':''}</div>`;
    if(previous){
      const next=Array.from(board.querySelectorAll<HTMLButtonElement>('button')).find(b=>
        (previous.event&&b.dataset.event===previous.event)||(previous.agendaDate&&b.dataset.agendaDate===previous.agendaDate));
      (next??board.querySelector<HTMLElement>('[data-selected] [data-agenda-date]'))?.focus({preventScroll:true});
    }
  }
  private select(day:string){
    this.selected=day;
    this.port.select(day);
    for(const el of this.el.querySelectorAll<HTMLElement>('[data-month-day]')){
      const current=day===el.dataset.monthDay;
      el.toggleAttribute('data-selected',current);
      el.querySelector('[data-agenda-date]')!.setAttribute('aria-pressed',String(current));
    }
  }
  click(event:MouseEvent){
    if(this.disposed||this.saving||this.ignore(event))return;
    const target=event.target as Element;
    const button=target.closest<HTMLElement>('button');
    const day=target.closest<HTMLElement>('[data-month-day]')?.dataset.monthDay;
    const cmd=button?.dataset.agendaAction;
    if(day&&!this.dates.includes(day))return;
    if(cmd==='retry'){this.port.changed();return;}
    if(cmd==='undo'&&this.undo){
      const {row,previous}=this.undo;
      void this.move(row,previous?.due?fromMeta(previous):undefined,previous??null);
      return;
    }
    if(day&&day!==this.selected)this.select(day);
    if(button?.dataset.agendaDate||this.group?.works.size===0)return;
    if(cmd==='day')this.port.open(this.selected,true,{kind:'day'});
    else if(cmd==='new'||cmd==='add'||(day&&!button))this.port.open(this.selected,true,{kind:'new'});
    else if(button?.dataset.event&&!this.loading){
      const row=this.row(button);
      if(row)this.port.open(row.slot.day,true,{kind:'edit',id:row.task.id});
    }
  }
  private async move(row:ScheduleRow,slot?:Slot,restore?:TodoMeta|null){
    const undo=restore!==undefined;
    const pin=undo?(restore?.deadline===undefined?{deadline:undefined}:{}):moveDeadline(row.meta);
    const fields={...fieldsFor(slot),...pin};
    if(this.saving||this.disposed||this.loading||!this.port.visible()||
       (fields.due===row.meta?.due&&fields.endTime===row.meta?.endTime))return;
    const version=this.version;
    this.saving=true;
    this.el.setAttribute('aria-busy','true');
    try{
      const group=this.group;
      if(group&&this.api.verifyGroupWork){
        if(!row.meta?.workId||!await this.api.verifyGroupWork(row.meta.workId,group))throw Error();
        if(this.disposed||this.version!==version)return;
      }
      const state=await this.api.reschedule(row.task,row.meta,fields,group,restore);
      if(this.disposed||this.version!==version)return;
      this.undo=undo?undefined:{row:{task:row.task,meta:state.items[row.task.id]},previous:row.meta};
      this.message=undo?'已撤销改期':'已安排到 '+label(slot!.day)+' · '+clockRange(slot!);
      if(slot&&this.dates.includes(slot.day))this.select(slot.day);
    }catch{
      if(this.disposed||this.version!==version)return;
      this.undo=undefined;
      this.message='改期未确认，请核对最新日程。';
    }finally{
      this.saving=false;
      if(this.version===version)this.receiptVersion=version+1;
      this.port.changed();
    }
  }
  dispose(){
    this.disposed=true;this.version++;this.days.clear();this.undo=undefined;
    this.drag.dispose();this.port.root.removeEventListener('keydown',this.key);
  }
}
