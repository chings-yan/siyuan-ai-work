import {reopenSelection} from './completion-plan.ts';
import {projectMoveImpact} from './project-move.ts';
import {checkSchedule,PendingProjectMove,PendingSchedule,type ScheduleCheck,type ScheduleReview} from './schedule-review.ts';
import { isValidDocumentRootId as validId } from '../core.ts';
import {scheduleChanges,samePredecessors,validPredecessors,type ScheduleUndo} from './dependencies.ts';
import {inspectRelation,commitRelation,type RelationOp,type RelationPreview} from './relations.ts';
import {readProjectTree,readTreeRows} from './project-tree.ts';
import { categoryName } from '../category.ts';
import { changeLocal, readLocal } from '../work/local-journal.ts';
import type { StoragePort } from '../work/store.ts';
import {advance, daysBetween, deadlineOf, minutes, sameOccurrence, shiftEndDay, timeString, timingError, validDate, type reminderNames, type RepeatRule} from './timing.ts';
import {dayOffset} from './date.ts';
import { inboxId } from './inbox-id.ts';
import {TaskDocuments,type DocumentHost} from './documents.ts';
import { projectTodos, scopesOf, within, type TodoFilter, type TodoPage, type TodoView } from './projection.ts';
import { inWorkGroup, inboxDocumentTitle, isInboxReservationTitle, sameNative, type WorkGroupScope, type NativeTodo, type TodoKernel, type TodoRef, type TodoScope } from './types.ts';

export const TODO_KEY = 'native-todos-v1';
export type { TodoView, TodoPage, TodoFilter } from './projection.ts';
export type { RelationOp, RelationPreview } from './relations.ts';
// The start and optional end share one task. Single-day records need no endDay.
export interface TodoSchedule { due?:string; endDay?:string; endTime?:string }
export interface TodoPlan extends TodoSchedule {
  dependsOn?:string[];
  deadline?:string;
  reminder?:keyof typeof reminderNames;
  repeat?:RepeatRule;
  category?:string; important?:boolean; note?:string }
export interface TodoFields extends TodoPlan { workId?:string }
export type TransferReceipt={from:string;to:string;id:string;members:Map<string,TodoMeta['projectOrder']>};
export interface TodoMeta extends TodoFields {
  // Plain links are independent of scheduling and of SiYuan block nesting.
  related?:string[];
  projectOrder?:{index:number;parentId?:string};
  occurrence?:number;
  repeatDay?:number;
  lastAction?:'skip'|'complete';
  lastDay?:string;
  source?:string;
  // Only a deliberate single-block import can opt a block into collection independently.
  manual?:boolean;
  rootId:string;
  box:string;
}
export interface TodoState {
  schema:1;
  inbox?:TodoRef;
  pendingInbox?:TodoRef;
  scopes:TodoScope[];
  items:Record<string,TodoMeta>;
}
const MAX_SCOPES = 63;
const MAX_MANUAL = 1024;
const invalid = () => new Error('任务设置无法核实，已保留原数据。');
const ref = (v:unknown):v is TodoRef => !!v && typeof v==='object' && 'id' in v && validId(v.id)
  && 'title' in v && typeof v.title==='string' && (!('box' in v) || validId(v.box));
function validEnd({due,endDay,endTime}:TodoSchedule) {
  return endTime===undefined || (typeof due==='string' && due.length===16 && typeof endTime==='string'
    && /^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/.test(endTime)
    && (endDay!==undefined&&endDay>due.slice(0,10)||endTime>due.slice(11)));
}
function sameSchedule(a:TodoSchedule|undefined,b:TodoSchedule|undefined){
  return a?.due===b?.due && a?.endDay===b?.endDay && a?.endTime===b?.endTime;
}
function validCategory(raw:unknown) {
  if(raw===undefined)return true;
  try{return !!raw && categoryName(raw)===raw;}
  catch{return false;}
}
// A note is local user input. Never pass it to native task creation or AI.
function validNote(value:unknown) {
  return value===undefined || (typeof value==='string' && value.length<=500
    && !/[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f\ud800-\udfff]/u.test(value));
}
function validFields(value:TodoFields) {
  return (value.workId===undefined || validId(value.workId))
    && (value.dependsOn===undefined || validPredecessors(value.dependsOn))
    && validEnd(value)
    && (value.important===undefined || typeof value.important==='boolean')
    && !timingError(value);
}
function decode(raw:unknown,stats?:{linked:boolean;related:boolean}):TodoState {
  if(raw===undefined || raw==='') return {schema:1,scopes:[],items:{}};
  const state = raw as TodoState;
  if(!state || state.schema!==1 || (state.inbox!==undefined && !ref(state.inbox))
    || (state.pendingInbox!==undefined && (!ref(state.pendingInbox) || !validId(state.pendingInbox.box) || !!state.inbox))
    || !Array.isArray(state.scopes) || state.scopes.length>MAX_SCOPES
    || state.scopes.some(s=>!ref(s) || !['document','notebook'].includes(s.kind))
    || !state.items || typeof state.items!=='object' || Array.isArray(state.items)) throw invalid();
  let manual=0;
  for(const id in state.items){
    const m = state.items[id];
    if(stats&&m?.dependsOn?.length)stats.linked=true;
    if(stats&&m?.related?.length)stats.related=true;
    if(!validId(id) || !m || !validId(m.rootId) || !validId(m.box) || !validFields(m) || !validNote(m.note) || !validCategory(m.category)
      || (m.projectOrder!==undefined && (!m.workId||!m.projectOrder||!Number.isSafeInteger(m.projectOrder.index)||
        m.projectOrder.index<0||m.projectOrder.parentId!==undefined&&(!validId(m.projectOrder.parentId)||m.projectOrder.parentId===id)))
      || (m.related!==undefined && (!Array.isArray(m.related)||m.related.some(peer=>!validId(peer)||peer===id)
        || new Set(m.related).size!==m.related.length))
      || (m.occurrence!==undefined && (!Number.isSafeInteger(m.occurrence)||m.occurrence<1))
      || (m.lastDay!==undefined && !validDate(m.lastDay)) || (m.lastAction!==undefined && m.lastAction!=='skip' && m.lastAction!=='complete')
      || (m.repeatDay!==undefined && (!Number.isInteger(m.repeatDay)||m.repeatDay<1||m.repeatDay>31))
      || (m.source!==undefined && !validId(m.source)) || (m.manual!==undefined && typeof m.manual!=='boolean')
      || (m.manual && ++manual>MAX_MANUAL)) throw invalid();
  }
  return state;
}
function assertCollected(state:TodoState, task:NativeTodo) {
  if(!state.items[task.id]?.manual && !within(scopesOf(state),task))
    throw Error('这项任务已移出收集范围，请刷新。');
}
function fields(input:TodoFields):TodoFields {
  const error=timingError(input);
  if(error)throw Error(error);
  if(input.dependsOn!==undefined&&!validPredecessors(input.dependsOn))throw Error('请选择不超过 16 项的前置任务。');
  if (!validFields(input)) throw new Error(validEnd(input)?'请检查日期和项目。':'请选择开始时间，结束时间须晚于开始时间。跨天请设置结束日期。');
  if(!validNote(input.note))throw Error('请填写不超过 500 字的有效备注。');
  const note=input.note?.trim();
  const category=categoryName(input.category);
  return {...input.dependsOn!==undefined && {dependsOn:[...input.dependsOn]},...note && {note},...category && {category},...input.due && {due:input.due},...input.endTime && {endTime:input.endTime},
    ...input.endDay && input.endDay!==input.due?.slice(0,10) && {endDay:input.endDay,deadline:''},
    ...input.deadline!==undefined && (input.due||input.deadline) && {deadline:input.deadline},
    ...input.reminder && {reminder:input.reminder},...input.repeat && {repeat:input.repeat},
    ...input.workId && {workId:input.workId},...input.important && {important:true}};
}

function timeSettings(base:TodoMeta|undefined,patch:TodoPlan){
  const deadline=Object.hasOwn(patch,'deadline')?patch.deadline:
    patch.endDay&&!base?.endDay&&base?.deadline===undefined?base?.due:base?.deadline;
  const canRemind=base?.reminder?.startsWith('plan')?patch.due:deadline??patch.due;
  const reminder=Object.hasOwn(patch,'reminder')?patch.reminder:canRemind?base?.reminder:undefined;
  const repeat=Object.hasOwn(patch,'repeat')?patch.repeat:patch.due||deadline?base?.repeat:undefined;
  const endDay=Object.hasOwn(patch,'endDay')?patch.endDay:patch.due?shiftEndDay(base,patch.due):undefined;
  return {deadline,reminder,repeat,endDay};
}
function put(items:TodoState['items'],id:string,m:TodoMeta){
  if(!m.note&&!m.source&&!m.manual&&!m.due&&!m.deadline&&!m.important&&!m.workId&&!m.category)delete items[id];
  else items[id]=m;
}
export type BatchEdit={kind:'work';workId?:string}|{kind:'category';category?:string}|{kind:'date';day:string;clock?:string};

// No index of document text, no cached completion status, no background sync.
// The journal is read on demand. Only the reminder scheduler needs a startup check.
export class TodoService {
  readonly documents?:TaskDocuments;
  constructor(private readonly store:StoragePort,readonly kernel:TodoKernel,private readonly reserveId:()=>string=inboxId,host?:DocumentHost){
    if(host)this.documents=new TaskDocuments(store,this,host);
  }
  async read() { return decode(await readLocal(this.store,TODO_KEY)); }
  onChanged?:(state:TodoState)=>void;
  checkTag?:(name:string)=>Promise<void>;
  rememberTags?:(names:ReadonlySet<string>)=>Promise<void>;
  onCompleted?:(id:string,old:TodoMeta)=>void;
  // Capture the exact interval at the time of the user's action. The clock
  // runs independently and can change while the native write is pending.
  captureCompletion?:(id:string)=>(()=>Promise<void>)|undefined;
  private async change(mutator:(s:TodoState)=>TodoState,edited?:string[],undo?:ScheduleUndo,check?:ScheduleCheck,
      stage?:(state:TodoState)=>Promise<void>) {
    const tags=new Set<string>();
    const state=await changeLocal(this.store,TODO_KEY,async raw=>{
      const stats={linked:false,related:false};
      const before=decode(raw,stats);
      let next=mutator(before);
      if(edited&&this.checkTag){
        for(const id of edited){
          const name=next.items[id]?.category;
          if(name&&name!==before.items[id]?.category)tags.add(name);
        }
        for(const name of tags)await this.checkTag(name);
      }
      if(edited)for(const id of edited){
        const m=next.items[id];
        if(m?.projectOrder&&m.workId!==before.items[id]?.workId){
          next.items[id]={...m};delete next.items[id].projectOrder;
        }
      }
      if(undo&&next===before)next={...before,items:{...before.items}};
      if(edited&&next!==before&&(undo||stats.linked||edited.some(id=>next.items[id]?.dependsOn?.length||
        stats.related&&before.items[id]?.workId!==next.items[id]?.workId)))
        await scheduleChanges(this.kernel,before,next,edited,undo);
      if(check)checkSchedule(next,check);
      const validated=decode(next);
      if(stage)await stage(before);
      return validated;
    });
    // Do not acquire the palette lock inside the todo lock. The committed
    // references remain discoverable even if the palette cache cannot save.
    if(tags.size)await this.rememberTags?.(tags);
    this.onChanged?.(state);
    return state;
  }
  // Recheck exact membership before staging shared project and palette writes under
  // its write lock so an old confirmation cannot clear newly assigned tasks.
  async replaceCategory(from:string,to:string|undefined,expected:ReadonlySet<string>,current:()=>boolean,stage?:(state:TodoState)=>Promise<void>){
    if(!from||categoryName(from)!==from||to!==undefined&&(!to||categoryName(to)!==to||from===to))
      throw Error('请核对标签名称。');
    return this.change(state=>{
      if(!current())throw Error('标签窗口已关闭。');
      const items={...state.items};
      let count=0;
      for(const id in items){
        const meta=items[id];
        if(to&&meta.category===to)throw Error('该标签已存在，请换一个名称。');
        if(meta.category!==from)continue;
        if(!expected.has(id))throw Error('标签中的任务已变化，请重新核对。');
        count++;
        const next={...meta};
        if(to)next.category=to;else delete next.category;
        // Keep dependencies, links, manual collection and all other fields.
        if(Object.keys(next).every(k=>k==='rootId'||k==='box'))delete items[id];
        else items[id]=next;
      }
      if(count!==expected.size)throw Error('标签中的任务已变化，请重新核对。');
      return count?{...state,items}:state;
    },undefined,undefined,undefined,stage);
  }
  async previewRelation(op:RelationOp,current:()=>boolean=()=>true):Promise<RelationPreview>{
    const request={...op};
    return inspectRelation(this,await this.read(),request,current);
  }
  async applyRelation(preview:RelationPreview,current:()=>boolean=()=>true):Promise<{undo?:RelationPreview}>{
    let undo:RelationPreview|undefined;
    const state=await changeLocal(this.store,TODO_KEY,async raw=>{
      if(!current())throw Error('项目已切换，本次未修改。');
      const result=await commitRelation(this,decode(raw),preview,current);
      if(!current())throw Error('项目已切换，本次未修改。');
      undo=result.undo;
      return decode(result.next);
    });
    this.onChanged?.(state);
    return {undo};
  }
  async setScope(scope:TodoScope,enable:boolean) {
    if(!ref(scope)) throw invalid();
    return this.change(s=>{
      const scopes=s.scopes.filter(v=>v.id!==scope.id || v.kind!==scope.kind);
      if(enable){
        if(scope.kind==='document' && scope.id===s.inbox?.id) return s;
        if(scopes.length>=MAX_SCOPES) throw new Error('已选择 63 个范围，请先移除一个。');
        scopes.push({id:scope.id,title:scope.title,kind:scope.kind,...scope.box && {box:scope.box}});
      }
      return {...s,scopes};
    });
  }
  page(state:TodoState,view:TodoView,workId?:string,cursor?:string,search?:string,filter?:TodoFilter,current?:()=>boolean):Promise<TodoPage> {
    return projectTodos(this.kernel,state,{...filter,view,workId,cursor,search},current);
  }
  async inbox(notebook?:string) {
    const ensure=async()=>{
      const state=await this.read();
      if(state.inbox) return state.inbox;
      if(!state.pendingInbox && !validId(notebook)) throw new Error('请先选择存放收集箱的笔记本。');
      const reserved=state.pendingInbox ? state : await this.change(s=>s.inbox || s.pendingInbox ? s : {
        ...s,pendingInbox:{id:this.reserveId(),title:inboxDocumentTitle,box:notebook!},
      });
      if(reserved.inbox) return reserved.inbox;
      const target=reserved.pendingInbox!;
      if(!isInboxReservationTitle(target.title)) throw invalid();
      if(notebook && target.box!==notebook) throw Error('首次创建尚未完成，请刷新后继续使用原笔记本。');
      const matches=(v?:TodoRef)=>v?.id===target.id && v.box===target.box && v.title===target.title;
      const created=await this.kernel.createInbox(target.box!,target.id,target.title);
      if(!ref(created) || !matches(created)) throw invalid();
      const next=await this.change(s=>{
        if(matches(s.inbox)) return s;
        if(!matches(s.pendingInbox)) throw invalid();
        const {pendingInbox,...rest}=s;
        return {...rest,inbox:target};
      });
      return next.inbox!;
    };
    // Serialize first-use document creation across SiYuan windows as well as
    // serializing the journal itself. Never recreate a missing/closed inbox.
    return globalThis.navigator?.locks ? navigator.locks.request('hermes-todo-inbox-create',ensure) : ensure();
  }
  // Sort only the project projection. Never use a native block move to
  // reorder two unrelated documents or to change a task's parent.
  async reorder(workId:string,task:NativeTodo,target:NativeTodo,after:boolean,current:()=>boolean=()=>true){
    const stale=()=>Error('任务已变化，请刷新后再调整顺序。');
    if(!validId(workId)||task.id===target.id||!validId(task.id)||!validId(target.id)||task.done||target.done)throw stale();
    await changeLocal(this.store,TODO_KEY,async raw=>{
      const state=decode(raw);
      const tree=await readProjectTree(this.kernel,state,workId,current);
      const source=tree.nodes.get(task.id),dest=tree.nodes.get(target.id);
      if(!current()||!source||!dest)throw stale();
      if(source.parentId!==dest.parentId)throw Error('只可在同级任务之间排序。要调整层级，请拖到「设为子任务」。');
      const [a,b]=await readTreeRows(this.kernel,state,workId,tree,[task.id,target.id],current);
      if(!current()||!sameNative(task,a)||!sameNative(target,b))throw stale();
      const parentId=source.parentId;
      const list=parentId?tree.nodes.get(parentId)!.children:tree.roots;
      const start=list.indexOf(task.id);
      list.splice(start,1);
      const end=list.indexOf(target.id)+Number(after);
      if(start===end)return raw;
      list.splice(end,0,task.id);
      // Keep untouched tails ordered automatically until explicitly moved.
      const items={...state.items};
      for(let index=0;index<list.length;index++){
        const key=list[index],old=items[key];
        if(tree.nodes.get(key)!.done)break;
        if(index>Math.max(start,end)&&(!old.projectOrder||old.projectOrder.parentId!==parentId))break;
        if(old.projectOrder?.index!==index||old.projectOrder.parentId!==parentId)
          items[key]={...old,projectOrder:parentId?{parentId,index}:{index}};
      }
      return {...state,items};
    });
  }
  async reparent(task:NativeTodo,parent:NativeTodo|null,workId:string):Promise<NativeTodo> {
    if(!this.kernel.reparent)throw Error('暂时无法调整层级，请在思源原文中移动任务。');
    if(!validId(workId)||!validId(task.id)||!validId(task.rootId)||!validId(task.box)||
        (parent&&(!validId(parent.id)||task.rootId!==parent.rootId||task.box!==parent.box)))
      throw Error('只能移动同一项目、同一文档中的任务。');
    if(task.id===parent?.id||parent?.parentId===task.id)throw Error('不能移到自己或自己的子任务下。');
    if(task.parentId===parent?.id)throw Error('任务已在这个位置。');
    // Serialize against project assignment and collection changes without rewriting
    // the journal. The native block (including its ID) owns the hierarchy.
    const move=async(state:TodoState)=>{
      const check=(id:string)=>{
        const meta=state.items[id];
        if(meta?.workId!==workId||meta.rootId!==task.rootId||meta.box!==task.box)
          throw Error('请确认任务和所有子任务都属于同一项目、同一文档。');
        assertCollected(state,{...task,id});
      };
      check(task.id);
      if(parent)check(parent.id);
      const moved=await this.kernel.reparent!(task,parent,check);
      if(!sameNative({...task,parentId:parent?.id,updated:moved.updated},moved))
        throw Error('未能确认移动结果，请在思源原文中核对，勿重复移动。');
      return moved;
    };
    if(globalThis.navigator?.locks)return navigator.locks.request('hermes-'+TODO_KEY,
      async()=>move(decode(await this.store.loadData(TODO_KEY))));
    return move(await this.read());
  }
  // Changing an open marker must never complete a recurring occurrence or
  // fire its completion effects. Completed rows use the normal reopen path.
  async setOpenMarker(task:NativeTodo,workId:string,marker:'/'|' '){
    if(!validId(workId)||task.done||!['/',' '].includes(marker))throw Error('请刷新后重新设置任务状态。');
    const state=await this.read(),meta=state.items[task.id];
    assertCollected(state,task);
    if(meta?.workId!==workId||meta.rootId!==task.rootId||meta.box!==task.box)throw Error('任务归属已变化，请刷新后重试。');
    const saved=await this.kernel.toggle(task,false,true,marker);
    if(saved.done||saved.marker!==marker)throw Error('任务状态未确认，请检查原文。');
    this.onChanged?.(state);
    return saved;
  }
  // Move ownership in the local journal. Preserve native blocks, document
  // references and times. Never let the ordinary batch edit unlink edges.
  async transfer(task:NativeTodo,from:string,to:string,current:()=>boolean,
    approval?:TransferReceipt,undo=false){
    const stale=()=>Error('项目或任务已变化，请刷新后重新移动。');
    if(!validId(from)||!validId(to)||from===to||!validId(task.id)||undo&&!approval)throw stale();
    let receipt:TransferReceipt|undefined,saved:TodoState|undefined;
    await changeLocal(this.store,TODO_KEY,async raw=>{
      if(!current())throw stale();
      const links={linked:false,related:false};
      const state=decode(raw,links);
      const tree=await readProjectTree(this.kernel,state,from,current,task);
      const [native]=await readTreeRows(this.kernel,state,from,tree,[task.id],current);
      if(!sameNative(task,native)||!current())throw stale();
      const members=new Map<string,TodoMeta['projectOrder']>([[task.id,state.items[task.id].projectOrder]]);
      for(const id of members.keys()){
        const node=tree.nodes.get(id)!;
        for(const child of node.children)members.set(child,state.items[child].projectOrder);
      }
      receipt={from,to,id:task.id,members};
      const position=(id:string,order?:TodoMeta['projectOrder'])=>
        id!==task.id&&order?.parentId&&members.has(order.parentId)?order:undefined;
      if(approval){
        if(approval.id!==task.id||approval.from!==(undo?to:from)||approval.to!==(undo?from:to)||
          approval.members.size!==members.size)throw stale();
        for(const [id,order] of members){
          if(!approval.members.has(id))throw stale();
          const expected=undo?position(id,approval.members.get(id)):approval.members.get(id);
          if(expected?.index!==order?.index||expected?.parentId!==order?.parentId)throw stale();
        }
      }
      if(links.linked||links.related)for(const id in state.items){
        const m=state.items[id];
        if(!m.dependsOn?.length&&!m.related?.length)continue;
        const crosses=(peer:string)=>members.has(peer)!==members.has(id);
        if(m.dependsOn?.some(crosses)||m.related?.some(crosses))
          throw Error('这次移动会断开任务依赖或关联。请先在项目的「关系图」中调整，再移动。');
      }
      // Never wait for a dialog while holding the local write lock.
      if(!approval&&(members.size>1||task.parentId))return raw;
      const items={...state.items};
      for(const id of members.keys()){
        const row=items[id]={...items[id],workId:to};
        const prior=undo?approval?.members.get(id):position(id,row.projectOrder);
        if(prior)row.projectOrder=prior;else delete row.projectOrder;
      }
      if(!current())throw stale();
      saved=decode({...state,items});
      return saved;
    });
    if(saved)this.onChanged?.(saved);
    return {confirm:!saved,receipt:receipt!};
  }
  async toggle(task:NativeTodo,group?:WorkGroupScope,expected?:TodoMeta|null,skip=false):Promise<NativeTodo> {
    if(task.undoChildren){
      const {undoChildren,...receipt}=task;
      const {items,workId}=undoChildren;
      const result=await this.toggle(receipt,group,expected??task.undoRepeat?.after??{box:task.box,rootId:task.rootId,workId},skip);
      try{await reopenSelection(this,workId,items,()=>true);}
      catch{throw Error('已撤销父任务，部分子任务已变化，请刷新后核对。');}
      return result;
    }
    const finish=!task.done&&!task.undoRepeat&&!task.undoReopen?this.captureCompletion?.(task.id):undefined;
    const state=await this.read();
    assertCollected(state,task);
    const meta=state.items[task.id];
    const stale=()=>Error('任务或重复日期已变化，请刷新后重试。');
    if(expected!==undefined && (expected?.workId!==meta?.workId ||
       meta&&(meta.box!==task.box||meta.rootId!==task.rootId)))throw Error('任务归属已变化，请刷新后重试。');
    if(group && (!inWorkGroup(group,meta?.workId) || meta.rootId!==task.rootId || meta.box!==task.box))
      throw Error('任务归属已变化，请刷新后重试。');
    const undo=task.undoRepeat;
    if(expected!==undefined && (expected?.repeat||meta?.repeat) && !sameOccurrence(meta,expected))throw stale();
    if(undo || skip || (meta?.repeat && !task.done && !task.undoReopen)){
      // One reusable native task. The latest occurrence is guarded inside
      // the journal lock so even two windows cannot advance the same date.
      if(!meta?.repeat || task.done || !sameNative(task,await this.kernel.get(task.id)))throw stale();
      const result=await this.change(s=>{
        assertCollected(s,task);
        const m=s.items[task.id];
        if(!m || m.rootId!==task.rootId || m.box!==task.box || m.workId!==meta.workId ||
           !sameOccurrence(m,undo?.after??meta))throw stale();
        const next={...m};
        if(undo){
          for(const k of ['due','endDay','deadline','repeatDay','lastDay','lastAction','occurrence'] as const){
            const prev=undo.before[k];
            if(prev===undefined)delete next[k];else Object.assign(next,{[k]:prev});
          }
        }else Object.assign(next,advance(m,skip));
        return {...s,items:{...s.items,[task.id]:next}};
      });
      if(undo){const {undoRepeat,advancedTo,...rest}=task;return rest;}
      if(meta.reminder)this.onCompleted?.(task.id,meta);
      await finish?.();
      const after=result.items[task.id];
      return {...task,advancedTo:after.due||after.deadline,undoRepeat:{before:meta,after}};
    }
    const saved=await this.kernel.toggle(task,!task.done,true,task.restoreMarker);
    this.onChanged?.(state);
    if(saved.done&&!task.undoReopen){
      if(meta?.reminder)this.onCompleted?.(task.id,meta);
      await finish?.();
    }
    if(task.done&&meta?.repeat)return {...saved,undoReopen:true};
    return !task.done && task.marker==='/'?{...saved,restoreMarker:'/'}:saved;
  }
  async batch(rows:readonly NativeTodo[],base:TodoState,patch:BatchEdit,group?:WorkGroupScope){
    const ids=rows.map(t=>t.id);
    if(!ids.length||ids.length>48||ids.some(id=>!validId(id))||new Set(ids).size!==ids.length)throw Error('请在当前页选择任务。');
    if(patch.kind==='date'){
      if(!validDate(patch.day)||patch.day.length!==10)throw Error('请选择计划日期。');
      if(patch.clock!==undefined&&patch.clock!==''&&(typeof patch.clock!=='string'||!validDate(patch.day+'T'+patch.clock)))
        throw Error('请填写完整的开始时间，或留空保留原时段。');
    }
    if(patch.kind==='work'&&patch.workId!==undefined&&!validId(patch.workId))throw Error('请选择项目。');
    const category=patch.kind==='category'?categoryName(patch.category)||undefined:undefined;
    const stale=()=>Error('所选任务已变化，本次未修改。请刷新后再选择。');
    const current=await this.kernel.list({ids,limit:ids.length,done:rows[0].done});
    const byId=new Map(current.map(t=>[t.id,t]));
    if(rows.some(t=>!sameNative(t,byId.get(t.id))))throw stale();
    // Validate the entire page first. Only the selected property changes and
    // all edits commit together in a single local write.
    return this.change(s=>{
      const items={...s.items};
      for(const task of rows){
        const prev=base.items[task.id],m=s.items[task.id];
        assertCollected(s,task);
        if(!inWorkGroup(group,m?.workId) || m?.workId!==prev?.workId ||
           (m&&(m.rootId!==task.rootId||m.box!==task.box)))throw stale();
        const next:TodoMeta={...m,rootId:task.rootId,box:task.box};
        if(patch.kind==='date'){
          if(!sameOccurrence(prev,m)||!samePredecessors(prev?.dependsOn,m?.dependsOn))throw stale();
          next.deadline=deadlineOf(m)??'';
          next.due=patch.day+(patch.clock?'T'+patch.clock:m?.due?.slice(10)??'');
          if(m?.endDay)next.endDay=shiftEndDay(m,patch.day);
          if(patch.clock&&m?.endTime&&m.due){
            const end=minutes(patch.clock)+minutes(m.endTime)-minutes(m.due.slice(11))+
              (m.endDay?daysBetween(m.due,m.endDay)*1440:0);
            if(!m.endDay&&end>1440)throw Error('部分任务会跨天，本次未修改。请选择更早的开始时间，或留空保留原时段。');
            const offset=Math.floor((end-1)/1440);
            if(offset)next.endDay=dayOffset(offset,patch.day);else delete next.endDay;
            next.endTime=timeString(end-offset*1440);
            if(!validFields(next))throw Error('结束日期超出范围，本次未修改。');
          }
          if(patch.day!==(m?.due||m?.deadline)?.slice(0,10))delete next.repeatDay;
        }else if(patch.kind==='category'){
          if(prev?.category!==m?.category)throw stale();
          if(category)next.category=category;else delete next.category;
        }else if(patch.workId)next.workId=patch.workId;
        else delete next.workId;
        put(items,task.id,next);
      }
      return {...s,items};
    },ids);
  }
  async reschedule(task:NativeTodo,base:TodoMeta|undefined,next:TodoFields,group?:WorkGroupScope,restore?:TodoMeta|null,undo?:ScheduleUndo,review?:ScheduleReview):Promise<TodoState>{
    // Date-only drags and old clients omit optional fields. An explicit
    // undefined from the editor clears one field without replacing the others.
    const category=Object.hasOwn(next,'category')?next.category:base?.category;
    const important=Object.hasOwn(next,'important')?next.important:base?.important;
    const note=Object.hasOwn(next,'note')?next.note:base?.note;
    const settings=timeSettings(base,restore===undefined?next:{...next,endDay:restore?.endDay});
    const endTime=!Object.hasOwn(next,'endTime')&&base?.due?.slice(11)===next.due?.slice(11)?base?.endTime:next.endTime;
    const plan=fields({due:next.due,endTime,category,important,note,dependsOn:next.dependsOn,...settings});
    // A missing owner is a schedule-only operation. Only an explicit
    // change in the editor can reassign a task or return it to the inbox.
    if(Object.hasOwn(next,'workId')&&next.workId!==base?.workId){
      if(next.workId!==undefined&&!validId(next.workId))throw Error('请选择有效的项目。');
      plan.workId=next.workId;
    }
    if(!review||undo)return this.edit(task,base,plan,undefined,group,restore,undo);
    try{return await this.edit(task,base,plan,undefined,group,restore,undo,{review});}
    catch(error){
      if(error instanceof PendingProjectMove&&review.confirmMove){
        // Wait outside the storage lock, then recheck the exact endpoints.
        if(!review.current()||!await review.confirmMove(error.impact)||!review.current())throw Error('已取消移动，修改尚未保存。');
        return this.edit(task,base,plan,undefined,group,restore,undo,{review,approvedMove:error.signature});
      }
      if(!(error instanceof PendingSchedule))throw error;
      if(!review.current()||!await review.confirm(error.shifts)||!review.current())throw Error('已取消改期。');
      return this.edit(task,base,plan,undefined,group,restore,undo,{review,approved:error.signature});
    }
  }
  async saveDraft(task:NativeTodo,base:TodoMeta|undefined,input:TodoFields,source?:string,group?:WorkGroupScope) {
    // Older callers may only know the start. Keep the end on a date-only move
    // of the same time slot. An explicit undefined always removes it.
    const keep=base?.endTime && !Object.hasOwn(input,'endTime') && base.due?.slice(11)===input.due?.slice(11);
    const category=Object.hasOwn(input,'category')?input.category:base?.category;
    const note=Object.hasOwn(input,'note')?input.note:base?.note;
    const data=fields({...input,...timeSettings(base,input),category,note,endTime:keep?base.endTime:input.endTime});
    return this.edit(task,base,data,{workId:data.workId,source},group);
  }
  // Keep the edit baseline in the dialog, never in the persisted document.
  private async edit(task:NativeTodo,base:TodoMeta|undefined,next:TodoFields,
      details?:Pick<TodoMeta,'workId'|'source'>,group?:WorkGroupScope,restore?:TodoMeta|null,undo?:ScheduleUndo,check?:ScheduleCheck) {
    const current=await this.kernel.get(task.id);
    const moved=(m:TodoMeta|undefined)=>m && (m.rootId!==task.rootId || m.box!==task.box);
    const stale=()=>Error('原任务已变化，请刷新后再编辑。');
    if(!current || current.id!==task.id || current.title!==task.title || current.done!==task.done ||
       current.rootId!==task.rootId || current.box!==task.box || current.parentId!==task.parentId ||
       (!details && (current.updated!==task.updated || current.marker!==task.marker || moved(base))))
      throw stale();
    const source=details?.source;
    if(source && source!==base?.source && (!validId(source) || !(await this.kernel.document(source))))
      throw Error('无法找到关联笔记，请核对文档链接或块 ID。');
    return this.change(state=>{
      assertCollected(state,current);
      const latest=state.items[task.id];
      if(!details && moved(latest))throw stale();
      if(group && (moved(latest) || !inWorkGroup(group,latest?.workId) || latest?.workId!==base?.workId))throw stale();
      const merged:TodoMeta={...latest,box:current.box,rootId:current.rootId};
      const conflict=()=>Error('该字段已在其他位置修改。请刷新后再编辑。');
      // Dates and their rules form one occurrence. Never apply a stale
      // reminder, rule or drag to a different occurrence, even if the
      // resulting day happens to be the same (e.g. completion + N days).
      if((base?.repeat||latest?.repeat||next.repeat||base?.reminder||latest?.reminder||next.reminder)
          && (!sameSchedule(base,next)||base?.deadline!==next.deadline||base?.reminder!==next.reminder||base?.repeat!==next.repeat)
          && !sameOccurrence(base,latest))throw conflict();
      // A changed note, star or category can merge with a concurrent
      // move. A same-field conflict rejects the entire edit before saving.
      const reassign=!details&&Object.hasOwn(next,'workId')&&next.workId!==base?.workId;
      if(reassign){
        if(latest?.workId!==base?.workId)throw Error('任务归属已变化，请刷新后再编辑。');
        if(latest?.workId){
          const edges:string[]=[];
          const impact=projectMoveImpact(state,[task],next.workId,edges);
          const signature=edges.sort().join(',');
          if(check?.approvedMove&&check.approvedMove!==signature)throw Error('任务关系已变化，请重新核对后保存。');
          if(impact&&!check?.approvedMove)throw new PendingProjectMove(impact,signature);
        }
      }
      let scheduleOnly=!details;
      const desired={...next,...details};
      const scheduleEdited=!sameSchedule(base,next)||next.deadline!==base?.deadline;
      if(scheduleEdited&&!samePredecessors(base?.dependsOn,latest?.dependsOn))throw conflict();
      if(next.dependsOn!==undefined&&!samePredecessors(next.dependsOn,base?.dependsOn)){
        if(!samePredecessors(base?.dependsOn,latest?.dependsOn)||!sameOccurrence(base,latest)||latest?.workId!==base?.workId)throw conflict();
        scheduleOnly=false;
        if(next.dependsOn.length)merged.dependsOn=next.dependsOn;else delete merged.dependsOn;
      }
      for(const key of ['note','important','category','workId','source','deadline','reminder','repeat'] as const){
        if(!details && (key==='workId'&&!reassign||key==='source'))continue;
        const prev=base?.[key],want=desired[key],now=latest?.[key];
        if(prev===want)continue;
        scheduleOnly=false;
        if(now!==prev && now!==want)throw conflict();
        if(want===undefined)delete merged[key];
        else Object.assign(merged,{[key]:want});
      }
      // Treat both endpoints as one value. Otherwise a stale drag could merge
      // a duration from another window with the dragged start, even if valid.
      if(scheduleOnly || !sameSchedule(base,next)){
        if(!sameSchedule(base,latest) && (scheduleOnly || !sameSchedule(next,latest)))throw conflict();
        if(scheduleOnly && sameSchedule(next,latest))return state;
        if(next.due)merged.due=next.due;else delete merged.due;
        if(next.endDay)merged.endDay=next.endDay;else delete merged.endDay;
        if(next.endTime)merged.endTime=next.endTime;else delete merged.endTime;
      }
      if(merged.repeat!==latest?.repeat || (merged.due||merged.deadline)?.slice(0,10)!==(latest?.due||latest?.deadline)?.slice(0,10))delete merged.repeatDay;
      if(merged.repeat!==latest?.repeat){
        delete merged.lastDay;delete merged.lastAction;delete merged.occurrence;
      }
      if(restore!==undefined && (base?.repeat||restore?.repeat) && !sameOccurrence(base,restore)){
        if(!sameOccurrence(base,latest))throw conflict();
        for(const key of ['lastDay','lastAction','occurrence','repeatDay'] as const){
          if(restore?.[key]===undefined)delete merged[key];
          else Object.assign(merged,{[key]:restore[key]});
        }
      }
      if(timingError(merged))throw conflict();
      const items={...state.items};
      put(items,task.id,merged);
      return {...state,items};
    },[task.id],undo,check);
  }
  async add(input:{title:string;notebook?:string;source?:string;parent?:NativeTodo;parentCurrent?:()=>boolean;fields:TodoFields},
    receipt?:{beforeAppend(target:TodoRef):Promise<void>;appended(task:NativeTodo):Promise<void>}) {
    const title=input.title.replace(/\u200b/g,'').trim();
    if(!title || title.length>500 || /[\x00-\x1f\x7f\u2028\u2029]/.test(title)) throw new Error('请填写不超过 500 字的任务名称。');
    const extra=fields(input.fields);
    if(extra.category&&this.checkTag)await this.checkTag(extra.category);
    if(extra.dependsOn?.length)throw Error('请先创建任务，再选择前置任务。');
    if(input.source!==undefined && !validId(input.source)) throw invalid();
    if(input.parent){
      const parent=input.parent;
      const native=input.parentCurrent?await this.kernel.get(parent.id):undefined;
      const state=await this.read();
      assertCollected(state,parent);
      if(input.parentCurrent&&(!input.parentCurrent()||parent.done||!native||
          !sameNative({...parent,updated:native.updated},native)||state.items[parent.id]?.workId!==extra.workId))throw Error('父任务已完成、移组或发生变化，请刷新后重试。');
    }
    const target=input.parent || (receipt ? (await this.read()).inbox : await this.inbox(input.notebook));
    if(!target)throw Error('请先设置收集箱。');
    if(receipt)await receipt.beforeAppend(target);
    const task=await this.kernel.create(target.id,title,target.box,input.parent?.rootId ?? target.id);
    if(receipt)await receipt.appended(task);
    try{
      if(input.parent || input.source || Object.keys(extra).length){
        await this.update(task,extra,{source:input.source,child:!!input.parent});
      }
    }catch{
      // Never turn a failed auxiliary save into a duplicate native block.
      return {task,warning:'已写入思源，但附加信息未保存。请在原文核对，勿重复添加。'};
    }
    return {task};
  }
  async update(task:NativeTodo,input:TodoFields,opts:{source?:string;manual?:boolean;child?:boolean}={}) {
    const extra=fields(input);
    if(!validId(task.id)) throw invalid();
    return this.change(s=>{
      const old=s.items[task.id];
      const childOfManual=opts.child && task.parentId && s.items[task.parentId]?.manual;
      if(!childOfManual) assertCollected(s,task);
      const manual=opts.manual ?? (old?.manual || (childOfManual && !within(scopesOf(s),task)));
      if(manual && !old?.manual && Object.values(s.items).filter(m=>m.manual).length>=MAX_MANUAL)
        throw new Error('单独收集已达上限，请改用文档范围。');
      const source=opts.source ?? old?.source;
      const items={...s.items};
      const category=Object.hasOwn(input,'category')?extra.category:old?.category;
      const note=Object.hasOwn(input,'note')?extra.note:old?.note;
      if(!manual && !source && !category && !note && !Object.keys(extra).length) delete items[task.id];
      else items[task.id]={rootId:task.rootId,box:task.box,
        ...old?.repeat && old.repeat===extra.repeat && {occurrence:old.occurrence,lastDay:old.lastDay,lastAction:old.lastAction,repeatDay:old.repeatDay},...extra,...note && {note},...category && {category},...source && {source},...manual && {manual:true}};
      if(items[task.id]){
        if(old?.projectOrder&&old.workId===extra.workId)items[task.id].projectOrder=old.projectOrder;
        if(old?.related?.length)items[task.id].related=old.related;
        const links=extra.dependsOn??old?.dependsOn;
        if(links?.length)items[task.id].dependsOn=links;
        else delete items[task.id].dependsOn;
      }
      return {...s,items};
    },[task.id]);
  }
  async unbind(task:NativeTodo){
    return this.change(s=>{
      const old=s.items[task.id];
      if(!old?.manual || old.box!==task.box || old.rootId!==task.rootId)throw Error('收集范围已变化，请刷新。');
      const {manual,...meta}=old;
      const items={...s.items};
      put(items,task.id,meta);
      return {...s,items};
    });
  }
  async bind(blockId:string) {
    const task=await this.kernel.get(blockId);
    if(!task) throw new Error('没有找到这项任务。请选择任务所在的块。');
    const state=await this.change(s=>{
      const old=s.items[task.id];
      if(old?.manual || within(scopesOf(s),task)) return s;
      if(Object.values(s.items).filter(m=>m.manual).length>=MAX_MANUAL)
        throw new Error('单独收集已达上限，请改用文档范围。');
      return {...s,items:{...s.items,[task.id]:{...old,box:task.box,rootId:task.rootId,manual:true}}};
    });
    return {task,state};
  }
}
