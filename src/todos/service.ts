import { isValidDocumentRootId as validId } from '../core.ts';
import { changeLocal, readLocal } from '../work/local-journal.ts';
import type { StoragePort } from '../work/store.ts';
import { inboxId } from './inbox-id.ts';
import { projectTodos, scopesOf, within, type TodoFilter, type TodoPage, type TodoView } from './projection.ts';
import type { NativeTodo, TodoKernel, TodoRef, TodoScope } from './types.ts';

export const TODO_KEY = 'native-todos-v1';
export type { TodoView, TodoPage, TodoFilter } from './projection.ts';
export interface TodoFields { workId?:string; due?:string; important?:boolean }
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
const invalid = () => new Error('待办设置无法核实，已保留原数据。');
const ref = (v:unknown):v is TodoRef => !!v && typeof v==='object' && 'id' in v && validId(v.id)
  && 'title' in v && typeof v.title==='string' && (!('box' in v) || validId(v.box));
function validFields(value:TodoFields) {
  return (value.workId===undefined || validId(value.workId))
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
    if(!validId(id) || !m || !validId(m.rootId) || !validId(m.box) || !validFields(m)
      || (m.source!==undefined && !validId(m.source)) || (m.manual!==undefined && typeof m.manual!=='boolean')
      || (m.manual && ++manual>MAX_MANUAL)) throw invalid();
  }
  return state;
}
function assertCollected(state:TodoState, task:NativeTodo) {
  if(!state.items[task.id]?.manual && !within(scopesOf(state),task))
    throw Error('该待办已移出收集范围，请刷新。');
}
function fields(input:TodoFields):TodoFields {
  if (!validFields(input)) throw new Error('请检查日期和工作区。');
  return {...input.due && {due:input.due},...input.workId && {workId:input.workId},...input.important && {important:true}};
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
  page(state:TodoState,view:TodoView,workId?:string,cursor?:string,search?:string,filter?:TodoFilter):Promise<TodoPage> {
    return projectTodos(this.kernel,state,{...filter,view,workId,cursor,search});
  }
  async inbox(notebook?:string) {
    const ensure=async()=>{
      const state=await this.read();
      if(state.inbox) return state.inbox;
      if(!state.pendingInbox && !validId(notebook)) throw new Error('请先选择存放收集箱的笔记本。');
      const reserved=state.pendingInbox ? state : await this.change(s=>s.inbox || s.pendingInbox ? s : {
        ...s,pendingInbox:{id:this.reserveId(),title:'待办收集箱',box:notebook!},
      });
      if(reserved.inbox) return reserved.inbox;
      const target=reserved.pendingInbox!;
      if(notebook && target.box!==notebook) throw Error('首次创建尚未完成，请刷新后继续使用原笔记本。');
      const created=await this.kernel.createInbox(target.box!,target.id);
      if(!ref(created) || created.id!==target.id || created.box!==target.box) throw invalid();
      const next=await this.change(s=>{
        if(s.inbox?.id===target.id) return s;
        if(s.pendingInbox?.id!==target.id) throw invalid();
        const {pendingInbox,...rest}=s;
        return {...rest,inbox:target};
      });
      return next.inbox!;
    };
    // Serialize first-use document creation across SiYuan windows as well as
    // serializing the journal itself. Never recreate a missing/closed inbox.
    return globalThis.navigator?.locks ? navigator.locks.request('hermes-todo-inbox-create',ensure) : ensure();
  }
  async toggle(task:NativeTodo) {
    assertCollected(await this.read(),task);
    return this.kernel.toggle(task,!task.done,true);
  }
  // Keep the edit baseline in the dialog, never in the persisted document.
  async saveDraft(task:NativeTodo,base:TodoMeta|undefined,input:TodoFields,source?:string) {
    const current=await this.kernel.get(task.id);
    if(!current || current.id!==task.id || current.title!==task.title || current.done!==task.done ||
       current.rootId!==task.rootId || current.box!==task.box || current.parentId!==task.parentId)
      throw Error('原待办已变化，请刷新后再编辑。');
    if(source && source!==base?.source && (!validId(source) || !(await this.kernel.document(source))))
      throw Error('无法找到关联笔记，请核对文档链接或块 ID。');
    const edited={...fields(input),source};
    return this.change(state=>{
      assertCollected(state,current);
      const latest=state.items[task.id];
      const merged:TodoMeta={...latest,box:current.box,rootId:current.rootId};
      const apply=<K extends keyof typeof edited>(key:K)=>{
        const prev=base?.[key],want=edited[key],now=latest?.[key];
        if(prev===want)return;
        if(now!==prev && now!==want)throw Error('该字段已在其他位置修改。请保留你的修改内容，取消后刷新再编辑。');
        if(want===undefined)delete merged[key];
        else Object.assign(merged,{[key]:want});
      };
      apply('due');apply('important');apply('workId');apply('source');
      const items={...state.items};
      if(!merged.source && !merged.manual && !merged.due && !merged.important && !merged.workId)delete items[task.id];
      else items[task.id]=merged;
      return {...state,items};
    });
  }
  async add(input:{title:string;notebook?:string;source?:string;parent?:NativeTodo;fields:TodoFields}) {
    const title=input.title.replace(/\u200b/g,'').trim();
    if(!title || title.length>500 || /[\x00-\x1f\x7f\u2028\u2029]/.test(title)) throw new Error('请填写不超过 500 字的待办。');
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
      if(!manual && !source && !Object.keys(extra).length) delete items[task.id];
      else items[task.id]={rootId:task.rootId,box:task.box,...extra,...source && {source},...manual && {manual:true}};
      return {...s,items};
    });
  }
  async bind(blockId:string) {
    const task=await this.kernel.get(blockId);
    if(!task) throw new Error('没有找到这个原生待办。请选择待办所在的块。');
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
