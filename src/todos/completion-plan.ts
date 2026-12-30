import {readProjectTree,readTreeRows} from './project-tree.ts';
import {scopesOf,within} from './projection.ts';
import type {TodoMeta,TodoService} from './service.ts';
import {sameNative,type NativeTodo,type WorkGroupScope} from './types.ts';

export type Source=Pick<TodoService,'read'|'kernel'|'toggle'>;
export type Subject={title:string;selectionOnly?:boolean}&(
  {workId:string;task?:never}|{task:NativeTodo;workId?:string;repeating?:boolean}
);
export type Entry={id:string;parent?:string;depth:number;box:string;rootId:string;repeat:boolean};
export type Plan={
  entries:Entry[];
  rows:(ids:string[])=>Promise<NativeTodo[]>;
};
export const stale=()=>Error('任务或子任务已变化，请取消后重新核对。');

// The project snapshot contains links only. Keep the tree for this review,
// never the underlying task text of a whole project or notebook.
export async function plan(source:Source,subject:Subject,current:()=>boolean):Promise<Plan>{
  const {task,workId}=subject,{kernel}=source;
  const empty={entries:[],rows:async()=>[]};
  const direct=task?await kernel.openChildren?.(task):undefined;
  if(!current()||direct?.length===0)return empty;
  const state=await source.read();
  if(!current())return empty;
  const entries:Entry[]=[];
  if(workId){
    const tree=await readProjectTree(kernel,state,workId,current,task);
    if(!current())return empty;
    const parent=task&&tree.nodes.get(task.id);
    if(task&&(!parent||parent.done))throw stale();
    const stack=(parent?parent.children:tree.roots).map(id=>({id,depth:0})).reverse();
    const children=new Set(direct);
    while(stack.length){
      const {id,depth}=stack.pop()!,node=tree.nodes.get(id)!;
      if(node.done||task&&direct&&!depth&&!children.has(id))continue;
      const {rootId,box,repeat}=state.items[id];
      entries.push({id,depth,parent:node.parentId,box,rootId,repeat:!!repeat});
      for(let i=node.children.length-1;i>=0;i--)stack.push({id:node.children[i],depth:depth+1});
    }
    return {entries,rows:ids=>readTreeRows(kernel,state,workId,tree,ids,current)};
  }
  // Loose tasks need not have any journal entry. Only follow collected,
  // same-document edges and never cross into a different project.
  if(!task||!direct)return empty;
  const {box,rootId}=task,collected=within(scopesOf(state),task),owner=state.items[task.id];
  if(owner?.workId||owner&&(owner.box!==box||owner.rootId!==rootId)||!collected&&!owner?.manual)throw stale();
  const seen=new Set([task.id]);
  const add=(id:string,parent:string,depth:number)=>{
    const meta=state.items[id];
    if(meta&&(meta.workId||meta.rootId!==rootId||meta.box!==box)||!collected&&!meta?.manual)return;
    if(seen.has(id))throw stale();
    seen.add(id);
    entries.push({id,depth,parent,box,rootId,repeat:!!meta?.repeat});
  };
  for(const id of direct)add(id,task.id,0);
  if(kernel.openBranches){
    // One query per level (chunked), not per sibling.
    for(let start=0;start<entries.length;){
      const end=entries.length,depth=entries[start].depth+1;
      while(start<end){
        const parents=entries.slice(start,Math.min(end,start+128)).map(r=>r.id);
        const links=await kernel.openBranches(task,parents);
        if(!current())return empty;
        for(const link of links)add(link.id,link.parentId,depth);
        start+=parents.length;
      }
    }
  }
  const byId=new Map(entries.map(e=>[e.id,e]));
  // Keep siblings with their parent even though the native query is breadth-first.
  const branches=new Map<string,Entry[]>();
  for(const entry of entries){
    const siblings=branches.get(entry.parent!)??[];
    siblings.push(entry);branches.set(entry.parent!,siblings);
  }
  const stack=(branches.get(task.id)??[]).reverse();
  entries.length=0;
  while(stack.length){
    const entry=stack.pop()!;
    entries.push(entry);
    const nested=branches.get(entry.id);
    if(nested)for(let i=nested.length-1;i>=0;i--)stack.push(nested[i]);
  }
  return {entries,rows:async ids=>{
    const rows=await kernel.list({ids,limit:ids.length}),found=new Map(rows.map(t=>[t.id,t]));
    return ids.map(id=>{
      const row=found.get(id);
      if(!row||row.done||row.parentId!==byId.get(id)?.parent||row.box!==box||row.rootId!==rootId)throw stale();
      return row;
    });
  }};
}

export function samePlan(a:Plan,b:Plan){
  return a.entries.length===b.entries.length&&a.entries.every((entry,i)=>{
    const row=b.entries[i];
    return entry.id===row.id&&entry.parent===row.parent&&entry.depth===row.depth&&
      entry.box===row.box&&entry.rootId===row.rootId&&entry.repeat===row.repeat;
  });
}

export type Check=()=>Promise<void>;
export type ReviewResult={proceed:boolean;message?:string;changed?:NativeTodo[];parent?:NativeTodo};
export const scopeFor=(id?:string):WorkGroupScope|undefined=>id?{name:'',works:new Map([[id,'']])}:undefined;

export async function completeSelection(source:Source,subject:Subject,snapshot:Plan,selected:Set<string>,
    seen:Map<string,NativeTodo>,current:()=>boolean,progress:(done:number)=>void,verify?:Check):Promise<ReviewResult>{
  const {task,workId}=subject;
  const check=()=>{if(!current())throw stale();};
  await verify?.();check();
  const fresh=await plan(source,subject,current);
  check();
  if(!samePlan(snapshot,fresh))throw stale();
  if(task&&!sameNative(task,await source.kernel.get(task.id)))throw stale();
  const parents=new Set<string>(),ids:string[]=[];
  for(const row of fresh.entries){
    if(row.parent)parents.add(row.parent);
    if(selected.has(row.id)){
      if(row.repeat)throw stale();
      ids.push(row.id);
    }else if(row.parent&&selected.has(row.parent))throw stale();
  }
  if(!ids.length||ids.length!==selected.size)throw stale();
  // Read the selected titles in bounded batches before the first write.
  // Reject edits to a visible item; an unseen page is only included by an
  // explicit "select all" with the full count.
  const queue:NativeTodo[]=[];
  for(let i=0;i<ids.length;i+=128){
    const rows=await fresh.rows(ids.slice(i,i+128));
    check();
    for(const row of rows){
      const prior=seen.get(row.id);
      if(prior&&!sameNative(prior,row))throw stale();
      queue.push(row);
    }
  }
  const changed:NativeTodo[]=[],scope=scopeFor(workId);
  const name=task?'父任务':'项目';
  try{
    // Never close a parent until its selected children have been confirmed.
    for(let i=queue.length-1;i>=0;i--){
      check();
      let row=queue[i];
      if(parents.has(row.id)){
        // SiYuan can bump the containing block's timestamp on a child edit.
        const actual=await source.kernel.get(row.id);
        if(!actual||!sameNative({...row,updated:actual.updated},actual))throw stale();
        row=actual;
        if(source.kernel.openChildren){
          const pending=await source.kernel.openChildren(row);
          if(pending.length){
            const state=await source.read(),scopes=scopesOf(state);
            if(pending.some(id=>{
              const meta=state.items[id];
              return meta?.workId===workId&&(meta?.manual||within(scopes,row));
            }))throw stale();
          }
        }
      }
      check();
      const expected:TodoMeta={box:row.box,rootId:row.rootId,workId};
      const saved=await source.toggle(row,scope,expected);
      if(!saved.done||saved.id!==row.id)throw stale();
      changed.push(saved);
      progress(changed.length);
    }
    check();
    const result=await plan(source,subject,current);
    check();
    const left=fresh.entries.length-changed.length;
    if(result.entries.length!==left||result.entries.some(e=>selected.has(e.id)))throw stale();
    if(left||subject.selectionOnly)return {changed,proceed:false,message:'已完成 '+changed.length+' 项'+(task?'子任务':'任务')+'，'+name+'状态未变。'};
    if(task){
      const parent=await source.kernel.get(task.id);
      if(!parent||!sameNative({...task,updated:parent.updated},parent))throw stale();
      return {changed,parent,proceed:true};
    }
    return {changed,proceed:true};
  }catch(error){
    if(!changed.length)throw error;
    return {changed,proceed:false,message:'已确认完成 '+changed.length+' 项，'+name+'未完成。其余任务已停止处理，请核对最新状态。'};
  }
}

// Receipts are short-lived UI data. Reopen only tasks completed by this
// action and check identity, owner and marker again before each write.
export async function reopenSelection(source:Source,workId:string|undefined,changed:NativeTodo[],current:()=>boolean){
  const scope=scopeFor(workId);
  for(let i=changed.length-1;i>=0;i--){
    if(!current())throw stale();
    const saved=changed[i];
    const expected={rootId:saved.rootId,box:saved.box,workId};
    await source.toggle(saved,scope,expected);
  }
}
