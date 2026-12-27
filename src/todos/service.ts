import { isValidDocumentRootId as validId } from '../core.ts';
import { categoryName } from '../category.ts';
import { changeLocal, readLocal } from '../work/local-journal.ts';
import type { StoragePort } from '../work/store.ts';
import { inboxId } from './inbox-id.ts';
import { projectTodos, scopesOf, within, type TodoFilter, type TodoPage, type TodoView } from './projection.ts';
import { inWorkGroup, inboxDocumentTitle, isInboxReservationTitle, type WorkGroupScope, type NativeTodo, type TodoKernel, type TodoRef, type TodoScope } from './types.ts';

export const TODO_KEY = 'native-todos-v1';
export type { TodoView, TodoPage, TodoFilter } from './projection.ts';
// Local wall-clock time. A date-only due is all day. An optional end belongs
// to the same date and can reach the exclusive day boundary at 24:00.
export interface TodoSchedule { due?:string; endTime?:string }
export interface TodoPlan extends TodoSchedule { category?:string; important?:boolean; note?:string }
export interface TodoFields extends TodoPlan { workId?:string }
export interface TodoMeta extends TodoFields {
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
function validEnd({due,endTime}:TodoSchedule) {
  return endTime===undefined || (typeof due==='string' && due.length===16 && typeof endTime==='string'
    && /^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/.test(endTime) && endTime>due.slice(11));
}
function sameSchedule(a:TodoSchedule|undefined,b:TodoSchedule|undefined){
  return a?.due===b?.due && a?.endTime===b?.endTime;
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
    && validEnd(value)
    && (value.important===undefined || typeof value.important==='boolean')
    && (value.due===undefined || (typeof value.due==='string' && /^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d)?$/.test(value.due)
      && Number.isFinite(Date.parse(value.due)) && new Date(value.due.slice(0,10)).toISOString().slice(0,10)===value.due.slice(0,10)));
}
function decode(raw:unknown):TodoState {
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
    if(!validId(id) || !m || !validId(m.rootId) || !validId(m.box) || !validFields(m) || !validNote(m.note) || !validCategory(m.category)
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
  if (!validFields(input)) throw new Error(validEnd(input)?'请检查日期和工作区。':'请选择开始时间，结束时间须晚于开始时间且不超过当天 24:00。');
  if(!validNote(input.note))throw Error('请填写不超过 500 字的有效备注。');
  const note=input.note?.trim();
  const category=categoryName(input.category);
  return {...note && {note},...category && {category},...input.due && {due:input.due},...input.endTime && {endTime:input.endTime},
    ...input.workId && {workId:input.workId},...input.important && {important:true}};
}

// No index of document text, no cached completion status, no background sync.
// The settings journal is opened only while the user is interacting with tasks.
export class TodoService {
  constructor(private readonly store:StoragePort, readonly kernel:TodoKernel,private readonly reserveId:()=>string=inboxId) {}
  async read() { return decode(await readLocal(this.store,TODO_KEY)); }
  private change(mutator:(s:TodoState)=>TodoState) {
    return changeLocal(this.store,TODO_KEY,raw=>decode(mutator(decode(raw))));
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
  async toggle(task:NativeTodo,group?:WorkGroupScope) {
    const state=await this.read();
    assertCollected(state,task);
    const meta=state.items[task.id];
    if(group && (!inWorkGroup(group,meta?.workId) || meta.rootId!==task.rootId || meta.box!==task.box))
      throw Error('任务归属已变化，请刷新后重试。');
    return this.kernel.toggle(task,!task.done,true);
  }
  async reschedule(task:NativeTodo,base:TodoMeta|undefined,next:TodoPlan,group?:WorkGroupScope):Promise<TodoState>{
    // Date-only drags and old clients omit optional fields. An explicit
    // undefined from the editor clears one field without replacing the others.
    const category=Object.hasOwn(next,'category')?next.category:base?.category;
    const important=Object.hasOwn(next,'important')?next.important:base?.important;
    const note=Object.hasOwn(next,'note')?next.note:base?.note;
    return this.edit(task,base,fields({due:next.due,endTime:next.endTime,category,important,note}),undefined,group);
  }
  async saveDraft(task:NativeTodo,base:TodoMeta|undefined,input:TodoFields,source?:string,group?:WorkGroupScope) {
    // Older callers may only know the start. Keep the end on a date-only move
    // of the same time slot. An explicit undefined always removes it.
    const keep=base?.endTime && !Object.hasOwn(input,'endTime') && base.due?.slice(11)===input.due?.slice(11);
    const category=Object.hasOwn(input,'category')?input.category:base?.category;
    const note=Object.hasOwn(input,'note')?input.note:base?.note;
    const data=fields({...input,category,note,endTime:keep?base.endTime:input.endTime});
    return this.edit(task,base,data,{workId:data.workId,source},group);
  }
  // Keep the edit baseline in the dialog, never in the persisted document.
  private async edit(task:NativeTodo,base:TodoMeta|undefined,next:TodoPlan,
      details?:Pick<TodoMeta,'workId'|'source'>,group?:WorkGroupScope) {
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
      // A changed note, star or category can merge with a concurrent
      // move. A same-field conflict rejects the entire edit before saving.
      let scheduleOnly=!details;
      const desired={...next,...details};
      for(const key of ['note','important','category','workId','source'] as const){
        if(!details && (key==='workId'||key==='source'))continue;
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
        if(next.endTime)merged.endTime=next.endTime;else delete merged.endTime;
      }
      const items={...state.items};
      if(!merged.note && !merged.source && !merged.manual && !merged.due && !merged.important && !merged.workId && !merged.category)delete items[task.id];
      else items[task.id]=merged;
      return {...state,items};
    });
  }
  async add(input:{title:string;notebook?:string;source?:string;parent?:NativeTodo;fields:TodoFields}) {
    const title=input.title.replace(/\u200b/g,'').trim();
    if(!title || title.length>500 || /[\x00-\x1f\x7f\u2028\u2029]/.test(title)) throw new Error('请填写不超过 500 字的任务名称。');
    const extra=fields(input.fields);
    if(input.source!==undefined && !validId(input.source)) throw invalid();
    if(input.parent) assertCollected(await this.read(),input.parent);
    const target=input.parent || await this.inbox(input.notebook);
    const task=await this.kernel.create(target.id,title,target.box,input.parent?.rootId ?? target.id);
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
      else items[task.id]={rootId:task.rootId,box:task.box,...extra,...note && {note},...category && {category},...source && {source},...manual && {manual:true}};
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
