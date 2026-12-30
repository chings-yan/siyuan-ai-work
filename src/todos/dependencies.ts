import {isValidDocumentRootId as validId} from '../core.ts';
import {dayOffset} from './date.ts';
import {scopesOf,within} from './projection.ts';
import {deadlineOf,planEndDay,shiftEndDay,sameOccurrence,validDate} from './timing.ts';
import type {TodoMeta,TodoState} from './service.ts';
import type {TodoKernel} from './types.ts';

export const maxPredecessors=16;
export function validPredecessors(value:unknown):value is string[] {
  return Array.isArray(value)&&value.length<=maxPredecessors&&value.every(validId)&&new Set(value).size===value.length;
}
export function samePredecessors(a?:string[],b?:string[]){
  return (a?.length??0)===(b?.length??0)&&(!a||a.every((id,i)=>id===b?.[i]));
}

// Compact receipts live only as long as the view's last undo. Never put them
// in the journal or retain an entire task snapshot, document or task title.
const keys=['due','endDay','endTime','deadline','dependsOn'] as const;
export function schedule(m:TodoMeta):TodoMeta {
  const {rootId,box,workId,due,endDay,endTime,deadline,dependsOn,reminder,repeat}=m;
  return {rootId,box,workId,due,endDay,endTime,deadline,dependsOn,reminder,repeat};
}
type Delta={before:TodoMeta;after:TodoMeta};
export interface ScheduleUndo {readonly taskId:string}
const undos=new WeakMap<ScheduleUndo,Map<string,Delta>>();
const results=new WeakMap<TodoState,{undo?:ScheduleUndo;notice:string}>();
export const getScheduleUndo=(state:TodoState)=>results.get(state)?.undo;
export const scheduleNotice=(state:TodoState)=>results.get(state)?.notice??'';
export interface DateChange {id:string;before:string;after:string;beforeEnd?:string;afterEnd?:string;late:boolean}
function rangeEnd(m:TodoMeta){
  return m.endDay&&m.endDay+(m.endTime?'T'+m.endTime:'');
}
export const shiftLabel=(start:string,end?:string)=>start.replace('T',' ')+(end?'–'+end.replace('T',' '):'');
export function scheduleShifts(state:TodoState){
  const token=getScheduleUndo(state);
  const shifts:DateChange[]=[];
  if(token)for(const [id,{before,after}] of undos.get(token)!){
    if(before.due&&after.due&&before.due!==after.due)
      shifts.push({id,before:before.due,after:after.due,late:isLate(after),
        ...before.endDay&&{beforeEnd:rangeEnd(before)},...after.endDay&&{afterEnd:rangeEnd(after)}});
  }
  return shifts;
}
function isLate(m:TodoMeta){
  const deadline=deadlineOf(m);
  const finish=rangeEnd(m)??m.due;
  return !!deadline&&!!finish&&deadline<(deadline.length===10?finish.slice(0,10):finish);
}
const stale=()=>Error('任务或前置关系已变化，请刷新后重试。');
const cycle=()=>Error('任务不能互相等待，请移除形成循环的前置任务。');

// Links survive temporary collection changes. A new edge must not form
// a cycle through an inactive source when that source is collected again.
// Inspect only stored IDs here, never query inactive documents.
function checkAncestors(items:TodoState['items'],id:string,links:string[]){
  const ancestors=new Set(links);
  for(const parent of ancestors){
    if(parent===id)throw cycle();
    const m=items[parent];
    if(m&&m.workId===items[id].workId)for(const upstream of m.dependsOn??[])ancestors.add(upstream);
  }
}

function restoreChanges(before:TodoState,next:TodoState,undo:ScheduleUndo,ids:Set<string>){
  const changes=undos.get(undo);
  if(!changes||ids.size!==1||!ids.has(undo.taskId))throw stale();
  for(const [id,row] of changes){
    const current=before.items[id],expected=row.after;
    if(!current||!next.items[id]||current.rootId!==expected.rootId||current.box!==expected.box||
        current.workId!==expected.workId||!sameOccurrence(current,expected)||
        !samePredecessors(current.dependsOn,expected.dependsOn))throw stale();
    const restored={...next.items[id]};
    for(const key of keys){
      if(row.before[key]===undefined)delete restored[key];
      else Object.assign(restored,{[key]:row.before[key]});
    }
    next.items[id]=restored;
    ids.add(id);
  }
}

// Resolve completion from collected native IDs only. For real SiYuan this
// returns IDs and flags, not titles or the contents of the source documents.
export async function completion(kernel:TodoKernel,items:TodoState['items'],needed:Set<string>,current?:()=>boolean){
  const done=new Set<string>(),ids=[...needed];
  for(let i=0;i<ids.length;i+=128){
    if(current&&!current())throw Error('项目已切换，本次未修改。');
    const batch=ids.slice(i,i+128);
    const rows=kernel.links?await kernel.links(batch):await kernel.list({ids:batch,limit:batch.length});
    if(current&&!current())throw Error('项目已切换，本次未修改。');
    const actual=new Map(rows.map(t=>[t.id,t]));
    for(const id of batch){
      const t=actual.get(id),m=items[id];
      if(!t||t.rootId!==m.rootId||t.box!==m.box)throw Error('任务已移动或删除，请先核对项目中的任务。');
      if(t.done)done.add(id);
    }
  }
  return done;
}

// Called under the same journal lock as the initiating edit. Build the
// reverse index only during a relevant write. Only the edited component
// needs native lookups, including any other direct prerequisites of a join.
export async function scheduleChanges(kernel:TodoKernel,before:TodoState,next:TodoState,edited:string[],undo?:ScheduleUndo,verify?:{endpoints:string[];current:()=>boolean}){
  const {items}=next;
  const roots=new Set(edited);
  if(undo)restoreChanges(before,next,undo,roots);
  const owners=new Set<string>();
  const moved=new Set<string>();
  for(const id of roots){
    const old=before.items[id],m=items[id];
    if(old?.workId&&old.workId!==m?.workId)moved.add(id);
    if(m?.dependsOn?.some(p=>!old?.dependsOn?.includes(p)))checkAncestors(items,id,m.dependsOn);
    if(!m?.workId&&m?.dependsOn?.length&&!moved.has(id))throw Error('请选择项目后再关联前置任务。');
    if(!undo&&old?.workId===m?.workId&&old?.due?.slice(0,10)===m?.due?.slice(0,10)&&
       old?.endDay===m?.endDay&&old?.repeat===m?.repeat&&samePredecessors(old?.dependsOn,m?.dependsOn))continue;
    if(old?.workId)owners.add(old.workId);
    if(m?.workId)owners.add(m.workId);
  }
  if(!owners.size)return;
  const scopes=scopesOf(next),active=(m?:TodoMeta)=>!!m&&(m.manual||within(scopes,m));
  const children=new Map<string,string[]>(),parents=new Map<string,string[]>();
  let removed=0,unlinked=0;
  // Moving the last property of a source task to Inbox drops its empty
  // journal row. Its incoming edges disappear with that row.
  for(const id of moved)if(!items[id]){
    removed+=before.items[id].dependsOn?.length??0;
    unlinked+=before.items[id].related?.length??0;
  }
  for(const id in items){
    let m=items[id];
    // Undirected links are stored only once. Moving either endpoint out of
    // the project removes the link. Moving the pair together keeps it.
    if(moved.size&&m.related?.length&&(moved.has(id)||m.related.some(peer=>moved.has(peer)))){
      const related=m.related.filter(peer=>!moved.has(id)&&!moved.has(peer)||
        !!m.workId&&m.workId===items[peer]?.workId);
      if(related.length!==m.related.length){
        unlinked+=m.related.length-related.length;
        m=items[id]={...m};
        if(related.length)m.related=related;else delete m.related;
      }
    }
    if(!m.dependsOn?.length||!m.workId&&!moved.has(id)||m.workId&&!owners.has(m.workId))continue;
    const retained:string[]=[];
    let changed=false;
    for(const parent of m.dependsOn){
      const p=items[parent];
      if(!p||!m.workId||p.workId!==m.workId){
        if((moved.has(id)||moved.has(parent))&&before.items[id]?.dependsOn?.includes(parent)){
          removed++;changed=true;continue;
        }
        if(roots.has(id))throw Error('请选择同一项目中的前置任务。');
        retained.push(parent);continue;
      }
      if(roots.has(id)&&!before.items[id]?.dependsOn?.includes(parent)&&
        (m.related?.includes(parent)||p.related?.includes(id)))throw Error('任务已关联，请先解除关联再设置前置任务。');
      retained.push(parent);
      if(!active(m)||!active(p)){
        if(roots.has(id)&&!before.items[id]?.dependsOn?.includes(parent))throw stale();
        continue;
      }
      if((p.repeat||m.repeat)&&(roots.has(id)||roots.has(parent)))
        throw Error('请先解除任务依赖，再设置重复。重复任务暂不能作为前置任务。');
      if(!children.has(parent))children.set(parent,[]);
      children.get(parent)!.push(id);
      if(!parents.has(id))parents.set(id,[]);
      parents.get(id)!.push(parent);
    }
    if(changed){
      const copy={...m};
      if(retained.length)copy.dependsOn=retained;else delete copy.dependsOn;
      items[id]=copy;
    }
  }
  const affected=new Set<string>();
  for(const id of roots)if(parents.has(id)||children.has(id)||undo&&items[id])affected.add(id);
  // Iteration over Set visits appended keys once, even for very deep chains.
  for(const id of affected)for(const child of children.get(id)??[])affected.add(child);
  const needed=new Set(affected),degree=new Map<string,number>(),order:string[]=[];
  for(const id of affected){
    if(!active(items[id]))throw stale();
    let n=0;
    for(const parent of parents.get(id)??[]){
      needed.add(parent);
      if(affected.has(parent))n++;
    }
    if(n)degree.set(id,n);else order.push(id);
  }
  for(const id of order)for(const child of children.get(id)??[]){
    const count=degree.get(child)!-1;
    if(count===0)order.push(child);else degree.set(child,count);
  }
  if(order.length!==affected.size)throw cycle();
  // Removing the final dependency can leave neither endpoint in the graph.
  if(verify)for(const id of verify.endpoints)needed.add(id);
  const done=await completion(kernel,items,needed,verify?.current);
  // No undo snapshot for bulk actions or for an edit that is itself an undo.
  const changes=!undo&&edited.length===1?new Map<string,Delta>():undefined;
  let shifted=0,late=0;
  for(const id of order){
    let m=items[id];
    if(done.has(id)){
      if(undo&&roots.has(id)||m.dependsOn?.some(p=>!before.items[id]?.dependsOn?.includes(p)))
        throw Error('任务已经完成，请刷新后重试。');
      continue;
    }
    if(roots.has(id)&&m.dependsOn?.some(p=>done.has(p)&&!before.items[id]?.dependsOn?.includes(p)))
      throw Error('请选择未完成的前置任务，刷新后再试。');
    if(!m.due)continue;
    let last='';
    for(const parent of parents.get(id)??[]){
      const day=planEndDay(items[parent]);
      if(day&&!done.has(parent)&&day>last)last=day;
    }
    if(last>=m.due.slice(0,10)){
      if(undo)throw stale();
      const day=dayOffset(1,last);
      if(!validDate(day))throw Error('任务顺延超出日期范围，本次未修改。');
      // Legacy plans double as deadlines until the first move. Pin that
      // deadline exactly like a manual drag in Calendar.
      m=items[id]={...m,due:day+m.due.slice(10),...m.endDay&&{endDay:shiftEndDay(m,day)},deadline:deadlineOf(m)??''};
      shifted++;
    }
    if(m.due!==before.items[id]?.due||m.endDay!==before.items[id]?.endDay){
      if(isLate(m))late++;
      if(changes&&before.items[id])changes.set(id,{before:schedule(before.items[id]),after:schedule(m)});
    }
  }
  if(undo)return done;
  let token:ScheduleUndo|undefined;
  const id=edited[0],prev=before.items[id],now=items[id];
  if(changes&&prev&&now&&prev.workId===now.workId&&!moved.size&&
     (shifted||!samePredecessors(prev.dependsOn,now.dependsOn))){
    token={taskId:id};
    changes.set(id,{before:schedule(prev),after:schedule(now)});
    undos.set(token,changes);
  }
  const notice=(shifted?'，已自动顺延 '+shifted+' 项':'')+(late?'，有 '+late+' 项计划晚于截止日':'')+
    (removed?'，已解除 '+removed+' 条跨项目依赖':'')+
    (unlinked?'，已解除 '+unlinked+' 条跨项目关联':'');
  if(token||notice)results.set(next,{undo:token,notice});
  return done;
}
