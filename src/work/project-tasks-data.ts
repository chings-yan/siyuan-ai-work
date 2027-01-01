import {isValidDocumentRootId as validId} from '../core.ts';
import {compareProjectDates,projectOrder,readProjectTree,readTreeRows,treePageSize} from '../todos/project-tree.ts';
import {scopesOf,within} from '../todos/projection.ts';
import {branchPage,branchTarget} from '../todos/tree-view.ts';
import type {TodoMeta,TodoService} from '../todos/service.ts';
import type {NativeTodo,TodoLink} from '../todos/types.ts';

type Source=Pick<TodoService,'kernel'|'read'>;
export type TaskRow={task:NativeTodo;meta:TodoMeta;children:boolean;childCount?:number;level:number};
export type CardFilter={category?:string;scope:ReadonlySet<string>;counts:Map<string,number|null>;parent?:string};
export type TaskPage={matched?:{open:number;done:number};rows:TaskRow[];done:number;open:number;more:boolean;offset:number};
const empty=():TaskPage=>({rows:[],done:0,open:0,more:false,offset:0});

// Absent offsets mean a three-row preview for open tasks and no completed rows.
export type CardWindow={open?:number;done?:number};
export const previewSize=3,cardPageSize=previewSize+20;
export function cardOffset(offset:number,count:number){
  return Math.min(offset,Math.floor(Math.max(0,count-1)/cardPageSize)*cardPageSize);
}
type Picks={open:TodoLink[];done:TodoLink[]};

// Group only rows already on this page. Don't fetch off-page parents or
// replace an urgent child with its parent when choosing the preview.
function nestVisible(rows:TaskRow[]){
  if(!rows.some(r=>r.children))return rows;
  const byId=new Map(rows.map(r=>[r.task.id,r]));
  const children=new Map<string,TaskRow[]>(),roots:TaskRow[]=[];
  for(const row of rows){
    const t=row.task,parent=t.parentId&&byId.get(t.parentId)?.task;
    if(!parent||parent.done||t.done||parent.box!==t.box||parent.rootId!==t.rootId){roots.push(row);continue;}
    const siblings=children.get(parent.id)??[];
    siblings.push(row);children.set(parent.id,siblings);
  }
  const ordered:TaskRow[]=[];
  const append=(row:TaskRow,level:number)=>{
    row.level=level;ordered.push(row);
    for(const child of children.get(row.task.id)??[])append(child,level+1);
  };
  for(const root of roots)append(root,0);
  // Invalid cycles can't be reached from a root. Keep them visible.
  if(ordered.length<rows.length)for(const row of rows)if(!ordered.includes(row))ordered.push(row);
  return ordered;
}
// Fetch native titles for the winners in one batch, never once per card.
export async function taskCards(service:Source,keys:ReadonlySet<string>,current:()=>boolean,reveal?:string,
  previews:ReadonlySet<string>=keys,windows?:ReadonlyMap<string,CardWindow>,filter?:CardFilter){
  const pages=new Map<string,TaskPage>();
  if(!keys.size||!current())return pages;
  const state=await service.read();
  if(!current())return pages;
  const {items}=state,{kernel}=service,scopes=scopesOf(state);
  const picks=new Map<string,Picks>(),names=new Map<string,NativeTodo>(),parents=new Map<string,number>();
  for(const k of keys)if(validId(k)){
    const page=empty();
    if(filter?.category!==undefined)page.matched={open:0,done:0};
    pages.set(k,page);
    if(previews.has(k))picks.set(k,{open:[],done:[]});
  }
  const compare=(a:TodoLink,b:TodoLink)=>
    Number(b.id===reveal)-Number(a.id===reveal)||
    Number(b.id===filter?.parent)-Number(a.id===filter?.parent)||
    projectOrder(state,a.id,a.parentId)-projectOrder(state,b.id,b.parentId)||
    compareProjectDates(state,a.id,b.id);
  // Link batches contain no completion timestamp. SiYuan block IDs start with
  // the creation date and give a stable newest-first fallback for done rows.
  const newest=(a:TodoLink,b:TodoLink)=>Number(b.id===reveal)-Number(a.id===reveal)||(a.id===b.id?0:a.id>b.id?-1:1);
  const useLinks=(length:number)=>length>48||!picks.size||filter?.category!==undefined;
  const read=async(ids:string[])=>{
    const batch=new Set(ids);
    const rows=kernel.links&&useLinks(ids.length)?await kernel.links(ids):await kernel.list({ids,limit:ids.length});
    if(!current())return;
    for(const t of rows){
      if(!batch.delete(t.id))continue;
      const m=items[t.id];
      if(!m?.workId||!m.manual&&!within(scopes,m))continue;
      const key=m.workId,page=pages.get(key);
      if(m.rootId!==t.rootId||m.box!==t.box)continue;
      if(filter?.scope.has(key)){
        const tag=m.category??'',count=filter.counts.get(tag);
        if(count!==null)filter.counts.set(tag,(count??0)+1);
      }
      if(!page)continue;
      const group=t.done?'done':'open';
      page[group]++;
      if(!t.done&&t.parentId&&picks.has(key)&&items[t.parentId]?.workId===key&&items[t.parentId].rootId===t.rootId&&items[t.parentId].box===t.box)
        parents.set(t.parentId,(parents.get(t.parentId)??0)+1);
      if(page.matched){
        if((m.category??'')!==filter?.category)continue;
        page.matched[group]++;
      }
      const list=picks.get(key)?.[group];
      if(!list)continue;
      const offset=windows?.get(key)?.[group];
      if(offset===undefined&&t.done)continue;
      const limit=offset===undefined?previewSize:cardPageSize;
      // Bound the common first page and skip sorting discarded candidates.
      const order=t.done?newest:compare;
      if(!offset&&list.length===limit&&order(t,list[limit-1])>=0)continue;
      list.push(t);
      if(!offset&&list.length>=limit){
        list.sort(order);
        list.length=limit;
      }
    }
  };
  // The tag menu covers projects beyond the current cards. Use only spare
  // space in an existing links batch for them, never extra title queries.
  const offPage:string[]=[];
  let ids:string[]=[];
  for(const id in items){
    const m=items[id];
    if(!m.workId||!validId(id)||!m.manual&&!within(scopes,m))continue;
    if(filter?.scope.has(m.workId)){
      const tag=m.category??'';
      if(!filter.counts.has(tag))filter.counts.set(tag,0);
      if(!pages.has(m.workId)){
        if(kernel.links&&offPage.length<128)offPage.push(id);
        else filter.counts.set(tag,null);
        continue;
      }
    }
    if(!pages.has(m.workId))continue;
    ids.push(id);
    if(ids.length===128){await read(ids);if(!current())return pages;ids=[];}
  }
  if(ids.length&&useLinks(ids.length))ids.push(...offPage.splice(0,128-ids.length));
  for(const id of offPage)filter!.counts.set(items[id].category??'',null);
  if(ids.length)await read(ids);
  if(!current())return pages;
  ids=[];
  for(const [key,groups] of picks)for(const group of ['open','done'] as const){
    const list=groups[group];
    list.sort(group==='open'?compare:newest);
    const start=cardOffset(windows?.get(key)?.[group]??0,list.length);
    groups[group]=list.slice(start,start+cardPageSize);
    for(const t of groups[group]){
      if('title' in t)names.set(t.id,t as NativeTodo);
      else ids.push(t.id);
    }
  }
  for(let i=0;i<ids.length;i+=128){
    const keys=ids.slice(i,i+128);
    const rows=await kernel.list({ids:keys,limit:keys.length});
    if(!current())return pages;
    for(const row of rows)if(keys.includes(row.id))names.set(row.id,row);
  }
  for(const [key,groups] of picks){
    const page=pages.get(key)!;
    for(const link of [...groups.open,...groups.done]){
      const task=names.get(link.id),meta=items[link.id];
      if(!meta||!task||task.done!==link.done||task.parentId!==link.parentId||meta.workId!==key||
         task.box!==meta.box||task.rootId!==meta.rootId||!meta.manual&&!within(scopes,meta)){
        if(filter?.scope.has(key))filter.counts.set(meta?.category??'',null);
        continue;
      }
      page.rows.push({task,meta,children:parents.has(task.id),childCount:parents.get(task.id),level:0});
    }
    page.rows=nestVisible(page.rows);
    page.more=page.rows.length<(page.matched??page).open+(page.matched??page).done;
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
    page.rows.push({task,meta:state.items[task.id],children:node.children.length>node.completed,childCount:node.children.length-node.completed,level:levels.get(task.id)!});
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
