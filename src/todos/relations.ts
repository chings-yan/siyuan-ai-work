import {isValidDocumentRootId as validId} from '../core.ts';
import {journalId} from '../work/local-journal.ts';
import {completion,getScheduleUndo,maxPredecessors,schedule,scheduleChanges,scheduleShifts,type ScheduleUndo} from './dependencies.ts';
import {scopesOf,within} from './projection.ts';
import type {TodoService,TodoState} from './service.ts';
import type {TodoKernel} from './types.ts';

export type RelationOp=Readonly<{workId:string;from:string;to:string;kind:'link'|'dependency';remove:boolean}>;
type DateChange=Readonly<import('./dependencies.ts').DateChange>;
export interface RelationPreview {
  readonly op:RelationOp;
  readonly changes:readonly DateChange[];
  readonly late:number;
}

// The view can display dates, never supply a replacement schedule. No
// persistent snapshot, task body or full copy of the journal is retained.
type Receipt={owner:TodoService;signature:string;reverse:boolean;undo?:ScheduleUndo};
const receipts=new WeakMap<RelationPreview,Receipt>();
const stale=()=>Error('任务或关系已变化，请刷新后重试。');
function signature(state:TodoState,op:RelationOp,changes:readonly DateChange[]){
  // Local notes, stars and other unrelated edits can safely merge.
  const row=(id:string)=>{
    const m=state.items[id];
    return !m?null:op.kind==='dependency'?schedule(m):[m.workId,m.box,m.rootId];
  };
  return journalId([row(op.from),row(op.to),changes.map(c=>[c.id,row(c.id)])]);
}

function receipt(owner:TodoService,state:TodoState,op:RelationOp,changes:DateChange[],reverse=false,undo?:ScheduleUndo){
  let late=0;
  for(const c of changes){Object.freeze(c);if(c.late)late++;}
  const preview=Object.freeze({op:Object.freeze(op),changes:Object.freeze(changes),late});
  receipts.set(preview,{owner,signature:signature(state,op,changes),reverse,undo});
  return preview;
}

async function project(kernel:TodoKernel,before:TodoState,op:RelationOp,current:()=>boolean,commit?:Receipt){
  if(!current())throw Error('项目已切换，本次未修改。');
  const {workId,from,to,kind,remove}=op;
  if(!validId(workId)||!validId(from)||!validId(to)||typeof remove!=='boolean'||
      (kind!=='link'&&kind!=='dependency'))throw stale();
  if(from===to)throw Error('请选择两个不同的任务。');
  const a=before.items[from],b=before.items[to];
  if(a?.workId!==workId||b?.workId!==workId)throw Error('请选择同一项目中的任务。');
  const scopes=scopesOf(before);
  if(!a.manual&&!within(scopes,a)||!b.manual&&!within(scopes,b))throw stale();
  const linked=a.related?.includes(to)||b.related?.includes(from);
  const waits=b.dependsOn?.includes(from);
  if(remove){
    if(!(kind==='link'?linked:waits))throw stale();
  }else{
    if(linked||waits)throw Error('任务之间已有关系，请先解除后再重新连接。');
    if(a.dependsOn?.includes(to)){
      if(kind==='dependency')throw Error('任务不能互相等待，请移除形成循环的前置任务。');
      throw Error('任务之间已有前置关系。');
    }
  }
  if(kind==='link'){
    await completion(kernel,before.items,new Set([from,to]),current);
    // No schedule simulation or journal copy for a plain-link preview.
    if(!commit)return {next:before,canUndo:false};
  }
  const items={...before.items},next={...before,items};
  if(kind==='link'){
    if(remove){
      for(const [id,peer] of [[from,to],[to,from]]){
        if(!items[id].related?.includes(peer))continue;
        const m=items[id]={...items[id]};
        m.related=m.related!.filter(p=>p!==peer);
        if(!m.related.length)delete m.related;
      }
    }else{
      const [id,peer]=from<to?[from,to]:[to,from];
      items[id]={...items[id],related:[...(items[id].related??[]),peer]};
    }
    return {next,canUndo:true};
  }

  const parents=b.dependsOn??[];
  if(!remove&&parents.length>=maxPredecessors)throw Error('每项任务最多可选 '+maxPredecessors+' 项前置任务。');
  const target=items[to]={...b};
  target.dependsOn=remove?parents.filter(id=>id!==from):[...parents,from];
  if(!target.dependsOn.length)delete target.dependsOn;
  // The same scheduler is used for preview, the locked write and undo.
  // It verifies both endpoints even if removing their only edge.
  const done=await scheduleChanges(kernel,before,next,[to],commit?.undo,{endpoints:[from,to],current});
  return {next,canUndo:!!getScheduleUndo(next)&&!done?.has(from)&&!done?.has(to)};
}

export async function inspectRelation(owner:TodoService,before:TodoState,op:RelationOp,current:()=>boolean):Promise<RelationPreview>{
  const {next}=await project(owner.kernel,before,op,current);
  return receipt(owner,before,op,op.kind==='link'?[]:scheduleShifts(next));
}

// Called only from TodoService's journal lock. Recompute from fresh native
// completion flags and reject added, missing or differently shifted rows.
export async function commitRelation(owner:TodoService,before:TodoState,preview:RelationPreview,current:()=>boolean){
  const token=receipts.get(preview);
  if(!token||token.owner!==owner)throw stale();
  receipts.delete(preview);
  const {op,changes}=preview;
  if(signature(before,op,changes)!==token.signature)throw stale();
  const {next,canUndo}=await project(owner.kernel,before,op,current,token);
  if(token.reverse)return {next};
  const actual=scheduleShifts(next);
  if(actual.length!==changes.length||actual.some((row,i)=>row.id!==changes[i].id||
    row.after!==changes[i].after||row.before!==changes[i].before||row.late!==changes[i].late||
    row.beforeEnd!==changes[i].beforeEnd||row.afterEnd!==changes[i].afterEnd))throw stale();
  const undo=canUndo?receipt(owner,next,{...op,remove:!op.remove},[],true,getScheduleUndo(next)):undefined;
  return {next,undo};
}
