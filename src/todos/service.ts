import { isValidDocumentRootId as validId } from '../core.ts';
import { changeLocal, readLocal } from '../work/local-journal.ts';
import type { StoragePort } from '../work/store.ts';
import { inboxId } from './inbox-id.ts';
import { todayKey } from './date.ts';
import type { NativeTodo, TodoKernel, TodoRef, TodoScope } from './types.ts';

export const TODO_KEY = 'native-todos-v1';
export type TodoView = 'inbox' | 'today' | 'later' | 'all' | 'done';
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
export interface TodoPage { rows:NativeTodo[]; next?:string }
const PAGE = 48;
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
function scopesOf(state:TodoState):TodoScope[] {
  return state.inbox ? [{...state.inbox,kind:'document'},...state.scopes] : state.scopes;
}
function within(scopes:TodoScope[], item:{rootId:string;box:string}){
  return scopes.some(s=>s.kind==='document' ? s.id===item.rootId && (!s.box || s.box===item.box) : s.id===item.box);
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
  async page(state:TodoState,view:TodoView,workId?:string,cursor?:string,search?:string):Promise<TodoPage> {
    const scopes=scopesOf(state);
    const items=state.items;
    // Dated and Work views need only the explicitly enriched IDs. Stopping
    // collection of a notebook must also stop reads of its enriched blocks.
    if(workId || view==='today' || view==='later'){
      const today=todayKey();
      const ids=Object.keys(items).filter(id=>{
        const m=items[id];
        return (!workId || m.workId===workId) && (m.manual || within(scopes,m))
          && (view==='today' ? m.due && m.due.slice(0,10)<=today
            : view==='later' ? m.due && m.due.slice(0,10)>today : true);
      });
      ids.sort((a,b)=>Number(!items[a].due)-Number(!items[b].due) || (items[a].due || '~').localeCompare(items[b].due || '~')
        || Number(!!items[b].important)-Number(!!items[a].important) || b.localeCompare(a));
      const start=cursor ? ids.indexOf(cursor)+1 : 0;
      const rows:NativeTodo[]=[];
      let end=start;
      // Bound one click even with thousands of already checked or deleted tasks.
      for(let i=0;i<3 && end<ids.length && rows.length<PAGE;i++){
        const batch=ids.slice(end,end+PAGE-rows.length);
        const found=await this.kernel.list({ids:batch,limit:batch.length,done:view==='done',search});
        const byId=new Map(found.map(t=>[t.id,t]));
        for(const id of batch){
          const t=byId.get(id);
          if(t && (items[id].manual || within(scopes,t))) rows.push(t);
        }
        end+=batch.length;
      }
      return {rows,next:end<ids.length?ids[end-1]:undefined};
    }
    const ids=Object.keys(items).filter(id=>items[id].manual);
    if(!scopes.length && !ids.length) return {rows:[]};
    const rows:NativeTodo[]=[];
    let next=cursor;
    for(let i=0;i<3 && rows.length<PAGE;i++){
      const limit=PAGE-rows.length;
      const batch=await this.kernel.list({ids,scopes,cursor:next,limit,done:view==='done',search});
      for(const t of batch){
        if(view!=='inbox' || !items[t.id]?.workId) rows.push(t);
      }
      next=batch.length===limit ? batch.at(-1)?.id : undefined;
      if(!next) break;
    }
    return {rows,next};
  }
  private async inbox(notebook?:string) {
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
    return this.kernel.toggle(task,!task.done);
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
