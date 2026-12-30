import type {WorkGroupScope} from '../todos/types.ts';
import type {TodoService} from '../todos/service.ts';
import {visitDue,visibleDays} from './calendar-due.ts';
import {byAgendaPriority,fromMeta,type Scheduled} from './calendar-schedule.ts';

export interface AgendaDay {rows:Scheduled[];total:number;done:number;continued?:number;continuedDone?:number}

// Count every verified item, but keep only the visible rows per day across batches.
export async function readAgenda(service:Pick<TodoService,'read'|'kernel'>,start:string,end:string,current:()=>boolean,
    category?:string,onCategories?:(names:string[])=>void,group?:WorkGroupScope,limit:2|3|8=3){
  const days=new Map<string,AgendaDay>(),each=visibleDays(start,end);
  await visitDue(service,start,end,current,(task,meta)=>{
    const slot=fromMeta(meta),row={task,meta,slot};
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
      const {rows}=day;
      let i=rows.length;
      while(i>0&&byAgendaPriority(row,rows[i-1])<0)i--;
      if(i===limit)return;
      if(rows.length===limit)rows.pop();
      rows.splice(i,0,row);
    });
  },undefined,category,onCategories,group);
  if(!current())days.clear();
  return days;
}
