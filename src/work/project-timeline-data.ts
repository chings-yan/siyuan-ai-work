import {isValidDocumentRootId} from '../core.ts';
import {scopesOf,within} from '../todos/projection.ts';
import {deadlineOf,planEndDay} from '../todos/timing.ts';
import type {NativeTodo,TodoLink} from '../todos/types.ts';
import type {TodoService,TodoMeta} from '../todos/service.ts';

export interface TimelineTask {
  native:NativeTodo;
  meta:TodoMeta;
  id:string;
  title:string;
  done:boolean;
  started:boolean;
  plan?:string;
  deadline?:string;
}
export interface TaskRange {start:string;end:string}
interface TaskPage {rows:TimelineTask[];hasNext:boolean;range?:TaskRange}
export const timelineTaskLimit=12;
export const timelineProjectLimit=20;
export type TimelineSource=Pick<TodoService,'kernel'|'read'>;

// The journal owns membership and plans. Only verify the two extremes
// per automatic project, sharing batches with the open task pages. If a
// boundary was deleted or moved, check the remaining contenders in chunks.
export async function timelineTasks(source:TimelineSource,pages:ReadonlyMap<string,number>,
    start:string,end:string,current:()=>boolean,automatic?:ReadonlySet<string>):Promise<Map<string,TaskPage>>{
  const result=new Map<string,TaskPage>();
  if(!current()||!pages.size&&!automatic?.size)return result;
  const offsets=new Map<string,number>();
  for(const id of automatic??[])result.set(id,{rows:[],hasNext:false});
  for(const [id,page] of pages){
    offsets.set(id,page*timelineTaskLimit);
    result.set(id,{rows:[],hasNext:false});
  }
  if(result.size>timelineProjectLimit)throw Error('请缩小项目范围。');
  const state=await source.read();
  if(!current())return new Map();
  const scopes=scopesOf(state),items=state.items;
  const valid=(id:string,m:TodoMeta)=>isValidDocumentRootId(id)&&(m.manual||within(scopes,m));
  const ids:string[]=[];
  const bounds=new Map<string,{first:string;last:string}>();
  const inside=(date?:string)=>!!date&&date.slice(0,10)>=start&&date.slice(0,10)<=end;
  const overlaps=(m:TodoMeta)=>!!m.due&&m.due.slice(0,10)<=end&&planEndDay(m)!>=start;
  for(const active of [true,false]){
    if(!active&&!pages.size)break;
    for(const id in items){
      const m=items[id],owner=m.workId;
      if(!owner)continue;
      const group=result.get(owner);
      if(!group)continue;
      const summary=active&&automatic?.has(owner)&&!!m.due;
      const visible=pages.has(owner)&&!group.hasNext&&(overlaps(m)||inside(m.deadline))===active;
      if(!(summary||visible)||!valid(id,m))continue;
      if(summary){
        const pair=bounds.get(owner);
        if(!pair)bounds.set(owner,{first:id,last:id});
        else {
          if(m.due!<items[pair.first].due!)pair.first=id;
          if(planEndDay(m)!>planEndDay(items[pair.last])!)pair.last=id;
        }
      }
      if(!visible)continue;
      const remaining=offsets.get(owner)!;
      if(remaining>0)offsets.set(owner,remaining-1);
      else if(remaining>-timelineTaskLimit){ids.push(id);offsets.set(owner,remaining-1);}
      else group.hasNext=true;
    }
  }
  const visibleCount=ids.length;
  const pending=new Set<string>();
  for(const {first,last} of bounds.values()){pending.add(first);pending.add(last);}
  for(const id of ids)pending.delete(id);
  ids.push(...pending);
  const matches=(task:TodoLink,m:TodoMeta)=>task.rootId===m.rootId&&task.box===m.box;
  const fallback=new Set<string>();
  const include=(group:TaskPage,m:TodoMeta)=>{
    const a=m.due!.slice(0,10),b=planEndDay(m)!;
    if(!group.range)group.range={start:a,end:b};
    else{
      if(a<group.range.start)group.range.start=a;
      if(b>group.range.end)group.range.end=b;
    }
  };
  const load=(batch:string[],titles:boolean)=>!titles&&source.kernel.links?
    source.kernel.links(batch):source.kernel.list({ids:batch,limit:batch.length});
  for(let i=0;i<ids.length;i+=128){
    if(!current())return new Map();
    const batch=ids.slice(i,i+128);
    const found=await load(batch,i<visibleCount);
    if(!current())return new Map();
    const byId=new Map(found.map(t=>[t.id,t]));
    for(const id of batch){
      const t=byId.get(id),m=items[id],owner=m.workId!,group=result.get(owner)!;
      if(!t||!matches(t,m)){
        const b=bounds.get(owner);
        if(id===b?.first||id===b?.last)fallback.add(owner);
        continue;
      }
      if(m.due&&automatic?.has(owner))include(group,m);
      if(pending.has(id)||!('title' in t))continue;
      const native=t as NativeTodo;
      group.rows.push({id,native,meta:m,title:native.title,done:t.done,started:native.marker==='/',
        plan:m.due,deadline:deadlineOf(m)});
    }
  }
  if(fallback.size){
    const seen=new Set(ids);
    const batch:string[]=[];
    const verify=async()=>{
      const rows=await load(batch,false);
      for(const t of rows){
        if(!batch.includes(t.id))continue;
        const m=items[t.id];
        if(matches(t,m))include(result.get(m.workId!)!,m);
      }
      batch.length=0;
    };
    for(const id in items){
      const m=items[id];
      if(!m.workId||!fallback.has(m.workId)||!m.due||seen.has(id))continue;
      const known=result.get(m.workId)!.range;
      if(known&&known.start<=m.due.slice(0,10)&&known.end>=planEndDay(m)!)continue;
      if(!valid(id,m))continue;
      batch.push(id);
      if(batch.length===128){await verify();if(!current())return new Map();}
    }
    if(batch.length){await verify();if(!current())return new Map();}
  }
  const when=(task:TimelineTask)=>overlaps(task.meta)?(task.plan!<start?start:task.plan!):
    inside(task.deadline)?task.deadline!:task.plan??task.deadline??'~';
  for(const {rows} of result.values())rows.sort((a,b)=>{
    const l=when(a),r=when(b);
    return Number(inside(r))-Number(inside(l))||(l===r?Number(a.done)-Number(b.done):l<r?-1:1);
  });
  return result;
}
