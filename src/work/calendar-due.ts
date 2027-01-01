import {sortedTags,type CategoryChoices} from '../category.ts';
import {scopesOf,within} from '../todos/projection.ts';
import {dayOffset} from '../todos/date.ts';
import {deadlineOf,planEndDay} from '../todos/timing.ts';
import {inWorkGroup,type WorkGroupScope,type NativeTodo} from '../todos/types.ts';
import type {TodoService,TodoMeta} from '../todos/service.ts';

type Source=Pick<TodoService,'read'|'kernel'>;
export interface Due {
  kind:'task';day:string;id:string;title:string;time:string;endDay?:string;endTime?:string;done:boolean;category?:string;
  inProgress?:boolean;deadline?:string;source?:string;workId?:string;
}

// The home agenda and calendar start together. Share that one read only.
// Never keep a copy of the task journal for the lifetime of the page.
export function homeTodoSource(service:Source & Pick<TodoService,'toggle'>):typeof service {
  let pending:ReturnType<Source['read']>|undefined;
  return {
    kernel:service.kernel,toggle:(...args)=>service.toggle(...args),
    read(){
      if(!pending){
        pending=service.read();
        queueMicrotask(()=>{pending=undefined;});
      }
      return pending;
    },
  };
}

// Always confirm the block still belongs to the collected document. Restrict
// each kernel request to explicit, dated IDs and discard each batch in turn.
export async function visitDue(service:Source,start:string,end:string,current:()=>boolean,visit:(task:NativeTodo,meta:TodoMeta)=>void,
    onlyId?:string,category?:string,onCategories?:CategoryChoices,group?:WorkGroupScope){
  if(!current())return;
  const state=await service.read(),scopes=scopesOf(state);
  const ids:string[]=[];
  const counts=onCategories?new Map<string,number|null>():undefined;
  const load=async()=>{
    const batch=ids.splice(0);
    const tasks=await service.kernel.list({ids:batch,limit:batch.length});
    if(!current())return;
    const requested=new Set(batch);
    for(const t of tasks){
      const m=state.items[t.id];
      if(!requested.delete(t.id)||!m?.due||m.rootId!==t.rootId||m.box!==t.box||(!m.manual&&!within(scopes,t)))continue;
      // A span counts once here, before the visitor expands it into dates.
      const tag=m.category??'';
      if(counts)counts.set(tag,(counts.get(tag)??0)+1);
      visit(t,m);
    }
  };
  if(!current())return;
  function include(id:string){
    const item=state.items[id],day=item.due?.slice(0,10);
    if(day&&day<=end&&planEndDay(item)!>=start&&inWorkGroup(group,item.workId)&&
       (item.manual||within(scopes,item))){
      const tag=item.category??'';
      const selected=category===undefined||tag===category;
      if(counts&&!counts.has(tag))counts.set(tag,selected?0:null);
      if(selected)ids.push(id);
    }
  }
  if(onlyId!==undefined){
    if(Object.hasOwn(state.items,onlyId))include(onlyId);
  }else for(const id in state.items){
    include(id);
    if(ids.length===128){await load();if(!current())return;}
  }
  if(ids.length&&current())await load();
  if(counts&&current())onCategories?.(sortedTags(counts.keys()).filter(Boolean),counts);
}

// Clip before iterating, including tasks that started before this page.
// Cache at most one successor per visible day, not a date array per task.
export function visibleDays(start:string,end:string){
  const next=new Map<string,string>();
  return (first:string,last:string|undefined,visit:(date:string)=>void)=>{
    let date=first<start?start:first;
    const stop=(last??first)<end?(last??first):end;
    while(date<=stop){
      visit(date);
      if(date===stop)break;
      if(!next.has(date))next.set(date,dayOffset(1,date));
      date=next.get(date)!;
    }
  };
}

export async function dueDays(service:Source,start:string,end:string,current:()=>boolean,group?:WorkGroupScope,category?:string){
  const days=new Set<string>(),each=visibleDays(start,end);
  await visitDue(service,start,end,current,(_,m)=>each(m.due!.slice(0,10),m.endDay,day=>days.add(day)),undefined,category,undefined,group);
  return days;
}

export async function dueItems(service:Source,month:string,current:()=>boolean,group?:WorkGroupScope,category?:string){
  const items:Due[]=[];
  await visitDue(service,month+'-01',month+'-31',current,(t,m)=>items.push({
    kind:'task',id:t.id,title:t.title,done:t.done,day:m.due!.slice(0,10),time:m.due!.slice(11),
    ...m.endDay&&{endDay:m.endDay},...m.workId&&{workId:m.workId},...m.endTime&&{endTime:m.endTime},...m.category&&{category:m.category},
    ...t.marker==='/'&&{inProgress:true},deadline:deadlineOf(m),...m.source&&{source:m.source}
  }),undefined,category,undefined,group);
  return items; // Sort after expansion, since a span can have a different time each day.
}
