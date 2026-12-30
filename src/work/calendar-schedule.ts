import type {TodoService,TodoMeta} from '../todos/service.ts';
import type {NativeTodo,WorkGroupScope} from '../todos/types.ts';
import {dayOffset,todayKey} from '../todos/date.ts';
import {projectTodos} from '../todos/projection.ts';
import {deadlineOf,minutes,timeString,shiftEndDay,daysBetween,planLabel} from '../todos/timing.ts';
import {periodBounds} from './calendar-trends.ts';
import {visitDue,visibleDays} from './calendar-due.ts';

export type ScheduleService=Pick<TodoService,'read'|'kernel'|'reschedule'|'add'|'toggle'|'documents'>;
export type PlanView='day'|'week'|'month';
export const defaultCalendarView='month';
export const calendarViewNames={month:'月',week:'周',day:'日'} as const;
export type OpenProjectTimeline=(workId:string,day:string)=>void;
type ReadPort=Pick<ScheduleService,'read'|'kernel'>;
export type PlanIntent=({kind:'new'}|{kind:'edit';id:string;fromTask?:boolean;timelineWorkId?:string;openProjectTimeline?:OpenProjectTimeline}|{kind:'day'}|{kind:'browse'})&{view?:PlanView;category?:string;group?:WorkGroupScope};
export interface ScheduleRow {task:NativeTodo; meta?:TodoMeta; projectName?:string; implicitProject?:boolean}
export interface Slot {day:string;endDay?:string;start?:number;end?:number}
export interface Scheduled extends ScheduleRow {slot:Slot}
export interface Placement {row:Scheduled;start:number;end:number;lane:number;lanes:number}
export {minutes,timeString};
export const clockRange=({start,end}:Slot)=>start===undefined?'全天':timeString(start)+(end!==undefined?'–'+timeString(end):'');
export const fieldsFor=(slot?:Slot)=>slot?{
  due:slot.day+(slot.start===undefined?'':'T'+timeString(slot.start)),
  ...slot.endDay&&{endDay:slot.endDay},
  endTime:slot.end===undefined?undefined:timeString(slot.end),
}:{};
// Only the first move of a legacy row needs to pin the original deadline.
// An explicit empty deadline means that a plan alone is never overdue.
export function moveDeadline(meta?:TodoMeta){
  return meta?.deadline===undefined?{deadline:deadlineOf(meta)??''}:{};
}
export const fromMeta=(m:TodoMeta):Slot=>({
  day:m.due!.slice(0,10),...m.endDay&&{endDay:m.endDay},
  start:m.due!.length>10?minutes(m.due!.slice(11)):undefined,
  end:m.endTime?minutes(m.endTime):undefined
});
export const slotLabel=(slot:Slot)=>slot.endDay?planLabel(fieldsFor(slot)):clockRange(slot);
// Only the first and last days can occupy partial hours. Intermediate
// days stay in the all-day row, leaving the time grid free for other work.
export function visibleStart(slot:Slot,day:string){
  if(!slot.endDay||day===slot.day)return slot.start;
  return day===slot.endDay&&slot.start!==undefined&&slot.end!==undefined?0:undefined;
}
export function visibleSlot(slot:Slot,day:string):Slot {
  if(!slot.endDay)return slot;
  const start=visibleStart(slot,day);
  return start===undefined?{day}:{day,start,end:day===slot.day?1440:slot.end};
}
export const checkDay=(day:string)=>/^[1-9]\d{3}-\d\d-\d\d$/.test(day)&&todayKey(new Date(day+'T12:00'))===day;
export function rangeFor(view:PlanView,day:string){
  if(view==='day')return {start:day,end:day};
  const {start,end}=periodBounds(view,day);
  if(view==='week')return {start,end};
  // Month cells include adjacent days for cross-month drops.
  return {start:periodBounds('week',start).start,end:periodBounds('week',end).end};
}
export function dayKeys(start:string,end:string){
  const days:string[]=[];
  for(let day=start;day<=end&&days.length<42;day=dayOffset(1,day)){
    days.push(day);
    if(day===end)break;
  }
  return days;
}

// Keep the original minute when dragging horizontally, and the real duration
// when moving near midnight. A legacy due time alone stays a point in time.
export const snap=(v:number)=>Math.round(v/15)*15;
const clamp=(v:number,min:number,max:number)=>Math.min(max,Math.max(min,v));
// The editor stores midnight as 24:00 on the last occupied day. Apply
// the same convention even if a drag shortens a range to a single day.
function timedSlot(day:string,start:number,finish:number):Slot{
  const days=Math.floor((finish-1)/1440);
  const endDay=days?dayOffset(days,day):undefined;
  if(!checkDay(day)||endDay&&!checkDay(endDay))throw Error('日期超出范围。');
  return {day,start,...endDay&&{endDay},end:finish-days*1440};
}
export function moveTo(slot:Slot|undefined,day:string,minute:number):Slot{
  if(slot?.endDay){
    if(slot.start===undefined||slot.end===undefined){
      const start=slot.start===undefined?clamp(snap(minute),0,1425):clamp(slot.start+snap(minute-slot.start),0,1439);
      return {day,endDay:shiftEndDay(fieldsFor(slot),day),start};
    }
    const duration=daysBetween(slot.day,slot.endDay)*1440+slot.end-slot.start;
    const target=slot.start+snap(minute-slot.start),offset=Math.floor(target/1440);
    const start=target-offset*1440;
    return timedSlot(offset?dayOffset(offset,day):day,start,start+duration);
  }
  if(slot?.start===undefined){
    const start=clamp(snap(minute),0,1425);
    return {day,start,end:Math.min(1440,start+60)};
  }
  const duration=slot.end===undefined?undefined:slot.end-slot.start;
  const start=clamp(slot.start+snap(minute-slot.start),0,1440-(duration??1));
  return {day,start,end:duration===undefined?undefined:start+duration};
}
export function stretch(slot:Slot,minute:number):Slot{
  if(slot.start===undefined)return slot;
  if(slot.endDay)return timedSlot(slot.day,slot.start,daysBetween(slot.day,slot.endDay)*1440+clamp(snap(minute),0,1440));
  return {...slot,end:clamp(snap(minute),Math.min(1440,slot.start+1),1440)};
}
export function selectTime(day:string,begin:number,finish?:number):Slot{
  const a=clamp(Math.floor(begin/15)*15,0,1425);
  if(finish===undefined)return {day,start:a,end:Math.min(1440,a+60)};
  const b=clamp(snap(finish),0,1440);
  return {day,start:Math.min(a,b),end:Math.max(a,b,a===b?a+15:0)};
}

// Interval partitioning, with a separate width per connected group. A short
// event needs a minimum clickable height; the stored times never change.
export function placeRows(rows:Scheduled[]):Placement[]{
  const result:Placement[]=[];
  const ends:number[]=[];
  let first=0,latest=-1;
  const finish=()=>{for(let i=first;i<result.length;i++)result[i].lanes=ends.length;};
  for(const row of rows){
    const {start,end}=row.slot;
    if(start===undefined)continue;
    const top=Math.min(1420,start);
    if(top>=latest){finish();first=result.length;ends.length=0;}
    const bottom=Math.min(1440,Math.max(top+20,end??start+30));
    let lane=ends.findIndex(v=>v<=top);
    if(lane<0)lane=ends.length;
    ends[lane]=bottom;latest=Math.max(latest,bottom);
    result.push({row,start:top,end:bottom,lane,lanes:1});
  }
  finish();
  return result;
}

const byStart=(a:Scheduled,b:Scheduled)=>(a.slot.start??-1)-(b.slot.start??-1);
// Month bars give priority to open tasks and multi-day spans.
export const byAgendaPriority=(a:Scheduled,b:Scheduled)=>
  Number(a.task.done)-Number(b.task.done) || Number(!!b.slot.endDay)-Number(!!a.slot.endDay) || byStart(a,b) ||
  Number(!!b.meta?.important)-Number(!!a.meta?.important) ||
  (a.task.id<b.task.id?1:a.task.id>b.task.id?-1:0);
// Use the visible segment: a middle day is all day, the last partial day
// starts at midnight. Completion is only a tie breaker within a time slot.
export const byDayTime=(a:Scheduled,b:Scheduled,date:string)=>
  (visibleStart(a.slot,date)??-1)-(visibleStart(b.slot,date)??-1)||
  Number(a.task.done)-Number(b.task.done)||Number(!!b.meta?.important)-Number(!!a.meta?.important);

export async function readSchedule(api:ReadPort,start:string,end:string,current:()=>boolean,
    onlyId?:string,category?:string,onCategories?:import('../category.ts').CategoryChoices,group?:WorkGroupScope,view?:PlanView){
  const groups=new Map<string,Scheduled[]>(),each=visibleDays(start,end);
  await visitDue(api,start,end,current,(task,meta)=>{
    const slot=fromMeta(meta),row={task,meta,slot,...group?.workId&&{implicitProject:true}};
    each(slot.day,slot.endDay,date=>{
      const rows=groups.get(date)??[];
      rows.push(row);groups.set(date,rows);
    });
  },onlyId,category,onCategories,group);
  for(const [date,rows] of groups)rows.sort(view==='month'?byAgendaPriority:(a,b)=>byDayTime(a,b,date));
  return groups;
}

// Only enumerate the selected collection when the user asks for the tray.
// Filtering in the shared query lets it skip fully scheduled batches within
// the same three-call budget as the task list, without a second journal read.
export async function readUnscheduled(api:ReadPort,current:()=>boolean,cursor?:string,category?:string,group?:WorkGroupScope){
  if(!current())return;
  const state=await api.read();
  if(!current())return;
  const page=await projectTodos(api.kernel,state,{view:'unscheduled',cursor,limit:32,category,group},current);
  if(!current())return;
  const rows:ScheduleRow[]=page.rows.map(task=>({task,meta:state.items[task.id]}));
  return {rows,next:page.next};
}
