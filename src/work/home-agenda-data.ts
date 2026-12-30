import type {WorkGroupScope} from '../todos/types.ts';
import type {TodoService} from '../todos/service.ts';
import {visitDue,visibleDays} from './calendar-due.ts';
import {byAgendaPriority,byDayTime,fromMeta,visibleStart,type PlanView,type Scheduled} from './calendar-schedule.ts';

export interface AgendaDay {rows:Scheduled[];total:number;done:number;continued?:number;continuedDone?:number}

// Count every verified item, but keep only the visible rows per day across batches.
export async function readAgenda(service:Pick<TodoService,'read'|'kernel'>,start:string,end:string,current:()=>boolean,
    category?:string,onCategories?:import('../category.ts').CategoryChoices,group?:WorkGroupScope,limit:2|3|8=3,view:PlanView='month'){
  // A full row of floating tasks must not hide the next appointment. Keep
  // only a bounded preview of each type until we know the available room.
  const timed=new Map<string,Scheduled[]>();
  const days=new Map<string,AgendaDay>(),each=visibleDays(start,end);
  await visitDue(service,start,end,current,(task,meta)=>{
    const slot=fromMeta(meta),row={task,meta,slot,...group?.workId&&{implicitProject:true}};
    each(slot.day,slot.endDay,date=>{
      let day=days.get(date);
      if(!day){
        day={rows:[],total:0,done:0};
        days.set(date,day);
      }
      day.total++;
      if(task.done)day.done++;
      if(date!==slot.day&&!date.endsWith('-01')){
        day.continued=(day.continued??0)+1;
        if(task.done)day.continuedDone=(day.continuedDone??0)+1;
      }
      let rows=day.rows;
      if(view!=='month'&&visibleStart(slot,date)!==undefined){
        rows=timed.get(date)??[];
        if(!rows.length)timed.set(date,rows);
      }
      let i=rows.length;
      while(i>0&&(view==='month'?byAgendaPriority(row,rows[i-1]):byDayTime(row,rows[i-1],date))<0)i--;
      if(i===limit)return;
      if(rows.length===limit)rows.pop();
      rows.splice(i,0,row);
    });
  },undefined,category,onCategories,group);
  if(!current())days.clear();
  for(const [date,appointments] of timed){
    const rows=days.get(date)?.rows;
    if(!rows)continue;
    // When both sections overflow, reserve at least half for timed rows.
    rows.length=Math.min(rows.length,limit-Math.min(appointments.length,Math.ceil(limit/2)));
    rows.push(...appointments.slice(0,limit-rows.length));
  }
  return days;
}
