import {todayKey} from './date.ts';
import type {TodoState} from './service.ts';
import type {NativeTodo, TodoKernel, TodoScope} from './types.ts';

export type TodoView = 'inbox' | 'today' | 'later' | 'all' | 'done';
export interface TodoFilter {source?:string; important?:boolean; day?:string}
export interface TodoPage {rows:NativeTodo[]; next?:string}
export interface TodoRequest extends TodoFilter {
  view:TodoView;
  limit?:number;
  workId?:string;
  cursor?:string;
  search?:string;
}

const PAGE=48;
const BATCHES=3;
export function scopesOf(state:TodoState):TodoScope[] {
  return state.inbox ? [{...state.inbox,kind:'document'},...state.scopes] : state.scopes;
}
export function within(scopes:TodoScope[], item:{rootId:string;box:string}){
  return scopes.some(s=>s.kind==='document' ? s.id===item.rootId && (!s.box || s.box===item.box) : s.id===item.box);
}
export const sourceKey=(scope:TodoScope)=>scope.kind+':'+scope.id;

// This is a view over the latest explicitly collected sources. Never turn a
// stale filter into a broader query and never let it grant a new scope.
export async function projectTodos(kernel:TodoKernel,state:TodoState,request:TodoRequest):Promise<TodoPage>{
  const {view,workId,cursor,search,source,important,day}=request;
  const size=request.limit??PAGE;
  if(!Number.isSafeInteger(size)||size<1||size>PAGE)throw Error("无效的待办页大小");
  const manual=!source || source==='manual';
  const scopes=scopesOf(state).filter(s=>!source || sourceKey(s)===source);
  const {items}=state;
  const rows:NativeTodo[]=[];
  const done=view==='done';
  if(!manual && !scopes.length)return {rows};
  const accepts=(task:NativeTodo)=>manual && items[task.id]?.manual || within(scopes,task);
  if(workId || important || day || view==='today' || view==='later'){
    const today=todayKey();
    const ids:string[]=[];
    const compare=(a:string,b:string)=>(items[a].due||'~').localeCompare(items[b].due||'~')
      || Number(!!items[b].important)-Number(!!items[a].important) || b.localeCompare(a);
    const after=cursor && Object.hasOwn(items,cursor) ? cursor : undefined;
    // Keep only the next three batches plus one lookahead. Even a large
    // journal doesn't require a sorted copy of all eligible IDs per page.
    const cap=size*BATCHES+1;
    const trim=()=>{ids.sort(compare);if(ids.length>cap)ids.length=cap;};
    for(const id in items){
      const m=items[id],date=m.due?.slice(0,10);
      if((workId && m.workId!==workId) || (view==='inbox' && m.workId) ||
          (important && !m.important) || (day && date!==day) ||
          (view==='today' && (!date || date>today)) || (view==='later' && (!date || date<=today)) ||
          (!(manual && m.manual) && !within(scopes,m)) || (after && compare(id,after)<=0)) continue;
      ids.push(id);
      if(ids.length>=2*cap)trim();
    }
    trim();
    let end=0;
    for(let i=0;i<BATCHES && end<ids.length && rows.length<size;i++){
      const batch=ids.slice(end,end+size-rows.length);
      const found=await kernel.list({ids:batch,limit:batch.length,done,search});
      const byId=new Map(found.map(t=>[t.id,t]));
      for(const id of batch){
        const task=byId.get(id);
        if(task && accepts(task))rows.push(task);
      }
      end+=batch.length;
    }
    return {rows,next:end<ids.length?ids[end-1]:undefined};
  }

  const ids:string[]=[];
  if(manual)for(const id in items)if(items[id].manual)ids.push(id);
  if(!scopes.length && !ids.length)return {rows};
  let next=cursor;
  for(let i=0;i<BATCHES && rows.length<size;i++){
    const limit=size-rows.length;
    const batch=await kernel.list({ids,scopes,cursor:next,limit,done,search});
    for(const t of batch)if(accepts(t) && (view!=='inbox' || !items[t.id]?.workId))rows.push(t);
    next=batch.length===limit ? batch.at(-1)?.id : undefined;
    if(!next)break;
  }
  return {rows,next};
}
