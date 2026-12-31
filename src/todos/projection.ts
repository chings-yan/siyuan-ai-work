import {isTodoPeriod,periodDate,periodWindow} from './period.ts';
import {inPlan,laterTime,todayTime} from './timing.ts';
import {todayKey} from './date.ts';
import type {TodoState} from './service.ts';
import {inTodoIdRange,inWorkGroup,type WorkGroupScope,type NativeTodo,type TodoFilters,type TodoIdRange,type TodoKernel,type TodoScope} from './types.ts';

export type TodoView = 'inbox' | 'today' | 'later' | 'unscheduled' | 'all' | 'done';
// Missing filter includes all categories. The empty string includes native
// tasks with no local metadata at all, so it must also query selected scopes.
export interface TodoFilter extends TodoFilters {group?:WorkGroupScope; category?:string}
export interface TodoPage {rows:NativeTodo[]; next?:string}
export interface TodoRequest extends TodoFilter {
  view:TodoView;
  idRange?:TodoIdRange;
  // Board columns partition by plan date only, with one local day across all queries.
  planAsOf?:string;
  limit?:number;
  workId?:string;
  cursor?:string;
  search?:string;
}

export const plannedLane=(due:string|undefined,today:string)=>
  !due?'unscheduled':due.slice(0,10)<=today?'today':'later';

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
export async function projectTodos(kernel:TodoKernel,state:TodoState,request:TodoRequest,current?:()=>boolean):Promise<TodoPage>{
  const {view,workId,cursor,search,source,important,day,category,group,hasReminder,repeating,period,idRange}=request;
  const size=request.limit??PAGE;
  if(!Number.isSafeInteger(size)||size<1||size>PAGE)throw Error("无效的任务页大小");
  if(current&&!current())return {rows:[]};
  if(period!==undefined && (!isTodoPeriod(period) || (view!=='all'&&view!=='inbox') || day!==undefined))return {rows:[]};
  const manual=!source || source==='manual';
  const scopes=scopesOf(state).filter(s=>!source || sourceKey(s)===source);
  const {items}=state;
  const rows:NativeTodo[]=[];
  const done=view==='done';
  if(!manual && !scopes.length)return {rows};
  const accepts=(task:NativeTodo)=>{
    const meta=items[task.id];
    // Match the calendar even for manually collected blocks and moves within one notebook.
    if(meta && (meta.rootId!==task.rootId || meta.box!==task.box))return false;
    return manual && meta?.manual || within(scopes,task);
  };
  const pending=view==='unscheduled';
  const byDue=workId || important || hasReminder || repeating || day || period || view==='today' || view==='later';
  if(byDue || category || group){
    const today=request.planAsOf??todayKey();
    const span=period&&periodWindow(period,today);
    const when=(id:string)=>{
      const m=items[id];
      if(period&&span)return periodDate(m,period,span);
      if(request.planAsOf && (view==='today'||view==='later'))return plannedLane(m.due,today)===view?m.due:undefined;
      if(view==='today')return todayTime(m,today);
      if(view==='later')return laterTime(m,today,day);
      return m.due||m.deadline;
    };
    // Keep sort keys only for the bounded page. Comparing strings here
    // avoids re-parsing two dates on every comparison of the same task.
    type Candidate={id:string;date:string;star:number};
    const key=(id:string,date?:string):Candidate=>({id,date:date||'~',star:Number(!!items[id].important)});
    const candidates:Candidate[]=[];
    // Valid block IDs are ASCII. Match SQLite ORDER BY id DESC without starting a locale collator.
    const compare=(a:Candidate,b:Candidate)=>byDue && a.date!==b.date ? (a.date<b.date?-1:1)
      : (byDue && b.star-a.star) || (a.id===b.id?0:a.id<b.id?1:-1);
    const after=cursor && Object.hasOwn(items,cursor) ? key(cursor,when(cursor)) : undefined;
    const cap=size*BATCHES+1;
    const trim=()=>{candidates.sort(compare);if(candidates.length>cap)candidates.length=cap;};
    let worst:Candidate|undefined;
    for(const id in items){
      if(!inTodoIdRange(id,idRange))continue;
      const m=items[id];
      if(!inWorkGroup(group,m.workId) || (workId && m.workId!==workId) || (view==='inbox' && m.workId) ||
          (category!==undefined && (m.category??'')!==category) ||
          (important && !m.important) || (hasReminder && !m.reminder) || (repeating && !m.repeat) || (pending && m.due) ||
          (day && view!=='later' && !inPlan(m,day)) ||
          (!(manual && m.manual) && !within(scopes,m)))continue;
      const date=when(id);
      if((period||view==='today'||view==='later') && !date)continue;
      const entry=key(id,date);
      if((after&&compare(entry,after)<=0)||(worst&&compare(entry,worst)>=0))continue;
      candidates.push(entry);
      if(candidates.length>=2*cap){trim();worst=candidates[cap-1];}
    }
    trim();
    const ids=candidates.map(c=>c.id);
    let end=0;
    for(let i=0;i<BATCHES && end<ids.length && rows.length<size;i++){
      const batch=ids.slice(end,end+size-rows.length);
      const found=await kernel.list({ids:batch,limit:batch.length,done,search});
      if(current&&!current())return {rows:[]};
      const byId=new Map(found.map(t=>[t.id,t]));
      for(const id of batch){
        const task=byId.get(id);
        if(task && task.done===done && accepts(task))rows.push(task);
      }
      end+=batch.length;
    }
    return {rows,next:end<ids.length?ids[end-1]:undefined};
  }

  const ids:string[]=[];
  if(manual)for(const id in items)if(items[id].manual&&inTodoIdRange(id,idRange))ids.push(id);
  if(!scopes.length && !ids.length)return {rows};
  let next=cursor;
  for(let i=0;i<BATCHES && rows.length<size;i++){
    const limit=size-rows.length;
    const batch=await kernel.list({ids,scopes,cursor:next,limit,done,search,...idRange&&{idRange}});
    if(current&&!current())return {rows:[]};
    for(const t of batch)if(t.done===done && inTodoIdRange(t.id,idRange) && accepts(t) && (!pending||!items[t.id]?.due) && (view!=='inbox' || !items[t.id]?.workId)
      && (category===undefined || !items[t.id]?.category))rows.push(t);
    next=batch.length===limit ? batch.at(-1)?.id : undefined;
    if(next&&idRange&&next<=idRange.from)next=undefined;
    if(!next)break;
  }
  return {rows,next};
}
