import {isValidDocumentRootId as validId} from '../core.ts';
import {scopesOf,within} from './projection.ts';
import type {TodoState} from './service.ts';
import type {NativeTodo,TodoKernel,TodoLink} from './types.ts';

type Reader=Pick<TodoKernel,'list'|'links'>;
export interface ProjectTreeNode {
  parentId?:string;
  children:string[];
  done:boolean;
  completed:number;
}
export interface ProjectTree {
  readonly unfinished:number;
  roots:string[];
  nodes:Map<string,ProjectTreeNode>;
}

const BATCH=256; // SiyuanTodoKernel.list limit. No scope queries or per-row reads.
export const treePageSize=48;
const changed=()=>Error('项目任务已变化，请刷新后再试。');
interface Snapshot {
  workId:string;
  // A promoted root can still have a native parent. Keep its ID for validation,
  // without exposing links to other projects through the visible tree.
  detached:Map<string,string>;
  first?:{kernel:Reader;rows:Map<string,NativeTodo>};
}
const snapshots=new WeakMap<ProjectTree,Snapshot>();

function membership(state:TodoState,workId:string){
  const scopes=scopesOf(state);
  return (id:string,task?:TodoLink)=>{
    const meta=state.items[id];
    return meta?.workId===workId && Object.hasOwn(state.items,id) && (meta.manual || within(scopes,meta)) &&
      (!task || task.id===id && task.rootId===meta.rootId && task.box===meta.box);
  };
}

// A manual position belongs only to its native sibling list. Dates, the
// calendar and the underlying SiYuan document keep their original order.
export function projectOrder(state:TodoState,id:string,parentId?:string){
  const order=state.items[id]?.projectOrder;
  return order&&order.parentId===parentId?order.index:Number.MAX_SAFE_INTEGER;
}
export function compareProjectDates(state:TodoState,a:string,b:string){
  const x=state.items[a],y=state.items[b],left=x.due||x.deadline||'~',right=y.due||y.deadline||'~';
  if(left!==right)return left<right?-1:1;
  return Number(!!y.important)-Number(!!x.important)||(a===b?0:a<b?1:-1);
}

function link(tree:ProjectTree,state:TodoState,snapshot:Snapshot){
  const {roots,nodes}=tree,{items}=state;
  const detach=(id:string,node:ProjectTreeNode)=>{
    const parent=node.parentId!;
    snapshot.detached.set(id,parent);
    delete node.parentId;
    return parent;
  };
  // An incomplete task must not disappear below a finished task. Never infer
  // an edge through a missing parent, another document or a different project.
  for(const [id,node] of nodes){
    const parent=node.parentId;
    if(!parent)continue;
    const above=nodes.get(parent);
    if(!above || above.done&&!node.done || items[parent].rootId!==items[id].rootId || items[parent].box!==items[id].box)
      detach(id,node);
  }

  // Iterative parent walks visit each node once, even in a very deep outline.
  // A cycle is unreliable in its entirety; present those members as roots.
  const seen=new Map<string,string>();
  for(const [start,node] of nodes){
    if(!node.parentId||seen.has(start))continue;
    let id:string|undefined=start;
    while(id && !seen.has(id)){
      seen.set(id,start);
      id=nodes.get(id)!.parentId;
    }
    if(id&&seen.get(id)===start){
      const first=id;
      do{id=detach(id,nodes.get(id)!);}while(id!==first);
    }
  }

  for(const [id,node] of nodes){
    if(!node.parentId){roots.push(id);continue;}
    const parent=nodes.get(node.parentId)!;
    parent.children.push(id);
    if(node.done)parent.completed++;
  }
  // Match the project list's plan/deadline, importance and descending block ID.
  const compare=(a:string,b:string)=>{
    const done=Number(nodes.get(a)!.done)-Number(nodes.get(b)!.done);
    if(done)return done;
    return projectOrder(state,a,nodes.get(a)!.parentId)-projectOrder(state,b,nodes.get(b)!.parentId)||
      compareProjectDates(state,a,b);
  };
  roots.sort(compare);
  for(const node of nodes.values())if(node.children.length>1)node.children.sort(compare);
}

const empty=()=>({unfinished:0,roots:[] as string[],nodes:new Map<string,ProjectTreeNode>()});

export async function readProjectTree(kernel:Reader,state:TodoState,workId:string,current:()=>boolean,
  document?:Pick<NativeTodo,'box'|'rootId'>):Promise<ProjectTree>{
  if(!current()||!validId(workId))return empty();
  const tree=empty();
  let allowed=membership(state,workId);
  const snapshot:Snapshot={workId,detached:new Map()};
  let batches=0;
  const read=async(ids:string[])=>{
    if(!current())return false;
    batches++;
    const small=batches===1&&ids.length<=treePageSize;
    const tasks=small||!kernel.links?await kernel.list({ids,limit:ids.length}):undefined;
    const rows=tasks??await kernel.links!(ids);
    if(!current())return false;
    allowed=membership(state,workId);
    const pending=new Set(ids);
    if(small&&tasks)snapshot.first={kernel,rows:new Map(tasks.map(row=>[row.id,row]))};
    for(const row of rows){
      if(!pending.delete(row.id)||!allowed(row.id,row))continue;
      if(!row.done)tree.unfinished++;
      tree.nodes.set(row.id,{parentId:row.parentId,children:[],done:row.done,completed:0});
    }
    return true;
  };
  let batch:string[]=[];
  for(const id in state.items){
    // Native descendants cannot cross a document boundary. A cross-project
    // drag only needs the originating document, even in a large project.
    if(document&&(state.items[id].rootId!==document.rootId||state.items[id].box!==document.box))continue;
    if(!allowed(id)||!validId(id))continue;
    batch.push(id);
    if(batch.length===BATCH){
      if(!await read(batch))return empty();
      batch=[];
    }
  }
  if(batch.length&&!await read(batch))return empty();
  if(!current())return empty();
  // Permissions for the earlier batches may have changed while reading later ones.
  if(batches>1)for(const id of tree.nodes.keys())if(!allowed(id))throw changed();
  link(tree,state,snapshot);
  snapshots.set(tree,snapshot);
  // The awaiting view can consume a small result in its next continuation.
  // Also release it if the view closes or has no visible (open) rows.
  if(snapshot.first)queueMicrotask(()=>queueMicrotask(()=>{delete snapshot.first;}));
  return tree;
}

export async function readTreeRows(kernel:Reader,state:TodoState,workId:string,tree:ProjectTree,
  ids:readonly string[],current:()=>boolean):Promise<NativeTodo[]>{
  const snapshot=snapshots.get(tree);
  const first=snapshot?.first?.kernel===kernel?snapshot.first.rows:undefined;
  if(snapshot)delete snapshot.first;
  if(!current()||!ids.length)return [];
  let allowed=membership(state,workId);
  if(!snapshot||snapshot.workId!==workId||ids.some(id=>!tree.nodes.has(id)||!allowed(id)))throw changed();
  const rows:NativeTodo[]=[];
  for(let start=0;start<ids.length;start+=BATCH){
    const batch=ids.slice(start,start+BATCH);
    const found=first??new Map((await kernel.list({ids:batch,limit:batch.length})).map(row=>[row.id,row]));
    if(!current())return [];
    allowed=membership(state,workId);
    for(const id of batch){
      const row=found.get(id),node=tree.nodes.get(id)!;
      if(!row||!allowed(id,row)||row.done!==node.done||row.parentId!==(node.parentId??snapshot.detached.get(id)))throw changed();
      rows.push(row);
    }
  }
  if(ids.length>BATCH&&rows.some(row=>!allowed(row.id,row)))throw changed();
  return rows;
}
