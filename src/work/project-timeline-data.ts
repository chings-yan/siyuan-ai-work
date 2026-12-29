import {isValidDocumentRootId} from '../core.ts';
import {scopesOf,within} from '../todos/projection.ts';
import {deadlineOf} from '../todos/timing.ts';
import type {NativeTodo} from '../todos/types.ts';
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
interface TaskPage {rows:TimelineTask[];hasNext:boolean}
export const timelineTaskLimit=12;
export const timelineProjectLimit=20;
export type TimelineSource=Pick<TodoService,'kernel'|'read'>;

// The journal owns project membership, the kernel owns titles and completion.
// Read once for all visible expanded projects. No whole-library task searches,
// one id batch per 128 visible rows. Only the visible snapshots survive for
// concurrency checks on drop, never the whole journal.
export async function timelineTasks(source:TimelineSource,pages:ReadonlyMap<string,number>,
    start:string,end:string,current:()=>boolean):Promise<Map<string,TaskPage>>{
  const result=new Map<string,TaskPage>();
  if(!pages.size||!current())return result;
  if(pages.size>timelineProjectLimit)throw Error('请缩小项目范围。');
  const state=await source.read();
  if(!current())return result;
  const scopes=scopesOf(state),offsets=new Map<string,number>();
  for(const [id,page] of pages){
    offsets.set(id,page*timelineTaskLimit);
    result.set(id,{rows:[],hasNext:false});
  }
  const ids:string[]=[];
  const inside=(date?:string)=>!!date&&date.slice(0,10)>=start&&date.slice(0,10)<=end;
  // Prioritise visible markers. Keep at most a page of IDs per project even
  // if thousands of tasks are scheduled in the same fortnight.
  for(const active of [true,false]){
    for(const id in state.items){
      const m=state.items[id],owner=m.workId;
      if(!owner||!pages.has(owner))continue;
      const group=result.get(owner)!;
      if(group.hasNext||(inside(m.due)||inside(m.deadline))!==active)continue;
      if(!isValidDocumentRootId(id)||!m.manual&&!within(scopes,m))continue;
      const remaining=offsets.get(owner)!;
      if(remaining>0)offsets.set(owner,remaining-1);
      else if(remaining>-timelineTaskLimit){ids.push(id);offsets.set(owner,remaining-1);}
      else group.hasNext=true;
    }
  }
  for(let i=0;i<ids.length;i+=128){
    if(!current())return new Map();
    const batch=ids.slice(i,i+128);
    const found=await source.kernel.list({ids:batch,limit:batch.length});
    if(!current())return new Map();
    const byId=new Map(found.map(t=>[t.id,t]));
    for(const id of batch){
      const t=byId.get(id),m=state.items[id];
      if(!t||t.rootId!==m.rootId||t.box!==m.box||!m.workId)continue;
      result.get(m.workId)?.rows.push({id,native:t,meta:m,title:t.title,done:t.done,started:t.marker==='/',
        plan:m.due,deadline:deadlineOf(m)});
    }
  }
  const when=(task:TimelineTask)=>inside(task.plan)?task.plan!:inside(task.deadline)?task.deadline!:task.plan??task.deadline??'~';
  for(const {rows} of result.values())rows.sort((a,b)=>{
    const l=when(a),r=when(b);
    return Number(inside(r))-Number(inside(l))||(l===r?Number(a.done)-Number(b.done):l<r?-1:1);
  });
  return result;
}
