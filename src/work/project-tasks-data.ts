import {isValidDocumentRootId as validId} from '../core.ts';
import {compareProjectDates,projectOrder,readProjectTree,readTreeRows,treePageSize} from '../todos/project-tree.ts';
import {scopesOf,within} from '../todos/projection.ts';
import {branchPage,branchTarget} from '../todos/tree-view.ts';
import type {TodoMeta,TodoService} from '../todos/service.ts';
import type {NativeTodo,TodoLink} from '../todos/types.ts';

type Source=Pick<TodoService,'kernel'|'read'>;
export type TaskRow={task:NativeTodo;meta:TodoMeta;children:boolean;level:number};
export type TaskPage={rows:TaskRow[];done:number;open:number;more:boolean;offset:number};
const empty=():TaskPage=>({rows:[],done:0,open:0,more:false,offset:0});

// On the list page, compute only the three best candidates per project.
// Fetch native titles for the winners in one batch, never once per card.
export async function taskCards(service:Source,keys:ReadonlySet<string>,current:()=>boolean,reveal?:string,
  previews:ReadonlySet<string>=keys){
  const pages=new Map<string,TaskPage>();
  if(!keys.size||!current())return pages;
  const state=await service.read();
  if(!current())return pages;
  const {items}=state,{kernel}=service,scopes=scopesOf(state);
  const picks=new Map<string,TodoLink[]>(),names=new Map<string,NativeTodo>(),parents=new Set<string>();
  for(const k of keys)if(validId(k)){
    pages.set(k,empty());
    if(previews.has(k))picks.set(k,[]);
  }
  const compare=(a:TodoLink,b:TodoLink)=>
    Number(b.id===reveal)-Number(a.id===reveal)||
    projectOrder(state,a.id,a.parentId)-projectOrder(state,b.id,b.parentId)||
    compareProjectDates(state,a.id,b.id);
  // Link batches contain no completion timestamp. SiYuan block IDs start with
  // the creation date and give a stable newest-first fallback for done rows.
  const newest=(a:TodoLink,b:TodoLink)=>Number(b.id===reveal)-Number(a.id===reveal)||(a.id===b.id?0:a.id>b.id?-1:1);
  const read=async(ids:string[])=>{
    const batch=new Set(ids);
    const rows=kernel.links&&(ids.length>48||!picks.size)?await kernel.links(ids):await kernel.list({ids,limit:ids.length});
    if(!current())return;
    for(const t of rows){
      if(!batch.delete(t.id))continue;
      const m=items[t.id];
      if(!m?.workId||!m.manual&&!within(scopes,m))continue;
      const key=m.workId,page=pages.get(key);
      if(!page||m.rootId!==t.rootId||m.box!==t.box)continue;
      const list=picks.get(key);
      if(!list){
        // Folded rows only need totals. Never queue their titles for a second read.
        if(t.done)page.done++;else page.open++;
        continue;
      }
      if(t.done){
        page.done++;
        if(page.open&&t.id!==reveal)continue;
      }else{
        // Keep a just-moved completed task visible in the receiving card.
        if(!page.open&&list.length){
          for(const old of list)if(old.id!==reveal)names.delete(old.id);
          list.length=list[0].id===reveal?1:0;
        }
        page.open++;
        if(t.parentId&&items[t.parentId]?.workId===key)parents.add(t.parentId);
      }
      list.push(t);list.sort(page.open?compare:newest);
      if('title' in t)names.set(t.id,t as NativeTodo);
      if(list.length>3)names.delete(list.pop()!.id);
    }
  };
  let ids:string[]=[];
  for(const id in items){
    const m=items[id];
    if(!m.workId||!pages.has(m.workId)||!validId(id)||!m.manual&&!within(scopes,m))continue;
    ids.push(id);
    if(ids.length===128){await read(ids);if(!current())return pages;ids=[];}
  }
  if(ids.length)await read(ids);
  if(!current())return pages;
  ids=[];
  for(const list of picks.values())for(const t of list)if(!names.has(t.id))ids.push(t.id);
  for(let i=0;i<ids.length;i+=128){
    const keys=ids.slice(i,i+128);
    const rows=await kernel.list({ids:keys,limit:keys.length});
    if(!current())return pages;
    for(const row of rows)if(keys.includes(row.id))names.set(row.id,row);
  }
  for(const [key,list] of picks){
    const page=pages.get(key)!;
    for(const link of list){
      const task=names.get(link.id),meta=items[link.id];
      if(!meta||!task||task.done!==link.done||task.parentId!==link.parentId||meta.workId!==key||
         task.box!==meta.box||task.rootId!==meta.rootId||!meta.manual&&!within(scopes,meta))continue;
      page.rows.push({task,meta,children:parents.has(task.id),level:0});
    }
    page.more=page.rows.length<page.open+page.done;
  }
  return pages;
}

// Keep the full tree only during a read. The panel retains at most 48 rows,
// including any completed tasks on their own tab.
export async function taskTree(service:Source,key:string,current:()=>boolean,closed:Set<string>,
  completed:boolean|undefined,offset:number,reveal?:string):Promise<TaskPage>{
  if(!current())return empty();
  const state=await service.read();
  if(!current())return empty();
  const tree=await readProjectTree(service.kernel,state,key,current);
  if(!current())return empty();
  const {nodes,unfinished:open}=tree,done=nodes.size-open;
  const page={...empty(),open,done};
  let levels=new Map<string,number>();
  if(completed??(!open&&done>0)){
    page.offset=Math.min(offset,Math.max(0,Math.floor((done-1)/treePageSize))*treePageSize);
    let count=0;
    for(const [id,row] of nodes)if(row.done&&count++>=page.offset){
      if(levels.size===treePageSize){page.more=true;break;}
      levels.set(id,0);
    }
  }else{
    const expanded=new Set<string>();
    for(const [id,node] of nodes)if(node.children.length&&!closed.has(id))expanded.add(id);
    const result=branchPage(tree,expanded,offset,reveal);
    levels=result.levels;page.offset=result.start;page.more=result.more;
    if(reveal&&current())for(const id of closed)if(expanded.has(id))closed.delete(id);
  }
  const tasks=await readTreeRows(service.kernel,state,key,tree,[...levels.keys()],current);
  for(const task of tasks){
    const node=nodes.get(task.id)!;
    page.rows.push({task,meta:state.items[task.id],children:node.children.length>node.completed,level:levels.get(task.id)!});
  }
  return page;
}

// Keyboard promotion follows the same one-level rule as the full task panel,
// including a parent outside the current page. Do not retain the project tree.
export async function taskParent(service:Source,key:string,id:string,promote:boolean,current:()=>boolean):Promise<TaskRow|undefined>{
  const state=await service.read();
  if(!current())return;
  const tree=await readProjectTree(service.kernel,state,key,current);
  if(!current())return;
  const target=branchTarget(tree,id,promote);
  if(target===undefined)throw Error(promote?'已在顶层。':'上方没有可作为父任务的同级任务。');
  if(!target)return;
  const [task]=await readTreeRows(service.kernel,state,key,tree,[target],current);
  if(task)return {task,meta:state.items[target],children:false,level:0};
}
