import {isValidDocumentRootId as validId} from '../core.ts';
import {readProjectTree,readTreeRows,type ProjectTree} from '../todos/project-tree.ts';
import {scopesOf,within} from '../todos/projection.ts';
import type {TodoMeta,TodoService,TodoState} from '../todos/service.ts';
import type {NativeTodo} from '../todos/types.ts';

type Source=Pick<TodoService,'read'|'kernel'>;
export const graphPageSize=24;
export type GraphEdge={from:string;to:string;kind:'link'|'dependency'};
export type GraphPage={
  tasks:NativeTodo[];
  edges:GraphEdge[];
  total:number;
  offset:number;
  dates:Map<string,string>;
  meta:Map<string,TodoMeta>;
};
const empty=():GraphPage=>({tasks:[],edges:[],total:0,offset:0,dates:new Map(),meta:new Map()});

function projectMembers(state:TodoState,workId:string){
  const scopes=scopesOf(state);
  return (id:string)=>{
    const m=state.items[id];
    return m?.workId===workId && Object.hasOwn(state.items,id) && (m.manual||within(scopes,m)) ? m : undefined;
  };
}

// Read extra labels only for a small selection (e.g. the next related
// tasks). References alone never grant permission to read a block.
export async function readGraphTitles(service:Source,workId:string,ids:readonly string[],
  current:()=>boolean):Promise<Map<string,string>>{
  const titles=new Map<string,string>();
  if(!current()||!validId(workId)||!ids.length)return titles;
  if(ids.length>16)throw Error('一次最多查看 16 项任务。');
  const state=await service.read();
  if(!current())return titles;
  const member=projectMembers(state,workId);
  const wanted=new Set(ids.filter(id=>validId(id)&&member(id)));
  if(!wanted.size)return titles;
  const rows=await service.kernel.list({ids:[...wanted],limit:wanted.size});
  if(!current())return titles;
  const latest=projectMembers(state,workId);
  for(const row of rows){
    if(!wanted.has(row.id))continue;
    const m=latest(row.id);
    if(m&&m.rootId===row.rootId&&m.box===row.box)titles.set(row.id,row.title);
  }
  return titles;
}

// Follow the project tree's sibling order, including completed branches.
// Keep only one page of IDs and one cursor per open ancestor, even when
// jumping to an endpoint thousands of tasks away.
function pageIds(tree:ProjectTree,offset:number,focusId?:string){
  const target=Number.isSafeInteger(offset)?Math.max(0,Math.min(offset,tree.nodes.size-1)):0;
  const seek=focusId&&tree.nodes.has(focusId)?focusId:undefined;
  const stack=[{ids:tree.roots,next:0}];
  const ids:string[]=[];
  let start=0,found=false;
  while(stack.length){
    const frame=stack[stack.length-1];
    if(frame.next===frame.ids.length){stack.pop();continue;}
    if(ids.length===graphPageSize){
      if(found)break;
      start+=graphPageSize;
      ids.length=0;
    }
    const id=frame.ids[frame.next++];
    if(seek?seek===id:start+ids.length===target)found=true;
    ids.push(id);
    const children=tree.nodes.get(id)!.children;
    if(children.length)stack.push({ids:children,next:0});
  }
  return {ids,start};
}

function pageEdges(state:TodoState,workId:string,tree:ProjectTree,visible:Map<string,TodoMeta>){
  const edges:GraphEdge[]=[],links=new Set<string>();
  const member=projectMembers(state,workId);
  // Scan references in both directions, but never use an edge to discover
  // or load a task. Both endpoints must already belong to the verified tree.
  for(const id of tree.nodes.keys()){
    const meta=member(id),shown=visible.has(id);
    if(!meta)throw Error('项目任务已变化，请刷新后再试。');
    for(const from of meta.dependsOn??[]){
      if(id!==from&&(shown||visible.has(from))&&tree.nodes.has(from))edges.push({from,to:id,kind:'dependency'});
    }
    for(const other of meta.related??[]){
      if(id===other||!shown&&!visible.has(other)||!tree.nodes.has(other))continue;
      const from=id<other?id:other,to=id<other?other:id,key=from+':'+to;
      if(links.has(key))continue;
      links.add(key);
      edges.push({from,to,kind:'link'});
    }
  }
  return edges;
}

export async function readGraphPage(service:Source,workId:string,offset:number,
  current:()=>boolean,focusId?:string):Promise<GraphPage>{
  if(!current()||!validId(workId))return empty();
  const state=await service.read();
  if(!current())return empty();
  const tree=await readProjectTree(service.kernel,state,workId,current);
  if(!current()||!tree.nodes.size)return empty();
  const {ids,start}=pageIds(tree,offset,focusId);
  const tasks=await readTreeRows(service.kernel,state,workId,tree,ids,current);
  if(!current())return empty();
  const dates=new Map<string,string>(),meta=new Map<string,TodoMeta>();
  for(const id of ids){
    const item=state.items[id],date=item.due||item.deadline;
    meta.set(id,item);
    if(date)dates.set(id,date.slice(0,10));
  }
  return {tasks,dates,meta,offset:start,total:tree.nodes.size,edges:pageEdges(state,workId,tree,meta)};
}
