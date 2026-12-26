import type {WorkGroupScope} from '../todos/types.ts';
import type {TodoService} from '../todos/service.ts';
import {visitDue} from './calendar-due.ts';
import {fromMeta,type Scheduled} from './calendar-schedule.ts';

export interface AgendaDay {rows:Scheduled[];total:number;done:number}
const compare=(a:Scheduled,b:Scheduled)=>
  Number(a.task.done)-Number(b.task.done) ||
  (a.slot.start??-1)-(b.slot.start??-1) ||
  Number(!!b.meta?.important)-Number(!!a.meta?.important) ||
  (a.task.id<b.task.id?1:a.task.id>b.task.id?-1:0);

// Count every verified item, but keep only the visible rows per day across batches.
export async function readAgenda(service:Pick<TodoService,'read'|'kernel'>,start:string,end:string,current:()=>boolean,
    category?:string,onCategories?:(names:string[])=>void,group?:WorkGroupScope,limit:2|3=3){
  const days=new Map<string,AgendaDay>();
  await visitDue(service,start,end,current,(task,meta)=>{
    const slot=fromMeta(meta);
    let day=days.get(slot.day);
    if(!day){
      day={rows:[],total:0,done:0};
      days.set(slot.day,day);
    }
    day.total++;
    if(task.done)day.done++;
    const {rows}=day,row={task,meta,slot};
    let i=rows.length;
    while(i>0&&compare(row,rows[i-1])<0)i--;
    if(i===limit)return;
    if(rows.length===limit)rows.pop();
    rows.splice(i,0,row);
  },undefined,category,onCategories,group);
  if(!current())days.clear();
  return days;
}
