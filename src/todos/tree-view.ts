import {treePageSize,type ProjectTree} from './project-tree.ts';
import type { NativeTodo } from './types.ts';

export type BranchPage={start:number;more:boolean;levels:Map<string,number>};

// The index contains ids and counts. Never create a second tree of task bodies,
// or render an entire expanded project just to navigate to its next page.
export function branchPage(tree:ProjectTree,expanded:Set<string>,offset=0,reveal?:string):BranchPage{
  const {nodes,roots}=tree;
  if(reveal){
    let parent=nodes.get(reveal)?.parentId;
    while(parent){expanded.add(parent);parent=nodes.get(parent)?.parentId;}
  }
  // Keep one frame per open ancestor. Pagination counts only expanded, open tasks.
  const stack=[{ids:roots,i:0}];
  let index=0;
  const levels=new Map<string,number>();
  let start=0,found=false;
  while(stack.length){
    const frame=stack[stack.length-1];
    if(frame.i>=frame.ids.length){stack.pop();continue;}
    const id=frame.ids[frame.i++],node=nodes.get(id)!;
    if(node.done)continue;
    if(levels.size===treePageSize){
      if(found||(!reveal&&start>=offset))return {levels,start,more:true};
      start=index;
      levels.clear();
    }
    levels.set(id,stack.length-1);
    if(reveal===id)found=true;
    index++;
    if(node.children.length>node.completed&&expanded.has(id))stack.push({ids:node.children,i:0});
  }
  if(reveal&&!found)return branchPage(tree,expanded,offset);
  return {levels,start,more:false};
}

// Alt + left promotes one level. Alt + right uses the preceding open sibling.
export function branchTarget(tree:ProjectTree,id:string,promote:boolean):string|null|undefined{
  const node=tree.nodes.get(id);
  if(!node)return;
  if(promote)return node.parentId?tree.nodes.get(node.parentId)?.parentId??null:undefined;
  const siblings=node.parentId?tree.nodes.get(node.parentId)?.children:tree.roots;
  if(!siblings)return;
  for(let i=siblings.indexOf(id)-1;i>=0;i--){
    if(!tree.nodes.get(siblings[i])?.done)return siblings[i];
  }
}

// A drag is local to this instance. Ignore incoming text, files, and block ids.
// The service independently verifies ancestry and ownership against the kernel.
export function bindBranchMoves(container:HTMLElement,signal:AbortSignal,
    lookup:(row:HTMLElement)=>NativeTodo|undefined,
    move:(row:NativeTodo,target:NativeTodo|null|'left'|'right')=>void,
    warn:(message:string)=>void){
  let source:NativeTodo|undefined,highlight:HTMLElement|undefined;
  const paint=(next?:HTMLElement)=>{
    if(next===highlight)return;
    highlight?.removeAttribute('data-drop-on');
    highlight=next;
    highlight?.setAttribute('data-drop-on','');
  };
  const form=container.querySelector<HTMLElement>('[data-add]')!;
  const clear=()=>{
    form.removeAttribute('data-tree-root');
    paint();source=undefined;container.removeAttribute('data-moving');
  };
  container.addEventListener('dragstart',event=>{
    const title=(event.target as Element).closest<HTMLElement>('.to-task[draggable=true]');
    if(!title)return;
    source=lookup(title);
    if(!source){event.preventDefault();return;}
    if(event.dataTransfer){
      event.dataTransfer.effectAllowed='move';
      event.dataTransfer.setData('application/x-hwb-branch','move');
    }
    form.setAttribute('data-tree-root','');
    container.setAttribute('data-moving','');
  },{signal});
  container.addEventListener('dragend',clear,{signal});
  container.addEventListener('dragleave',event=>{
    if(source&&!(event.relatedTarget && 'nodeType' in event.relatedTarget && container.contains(event.relatedTarget as Node)))paint();
  },{signal});
  const accept=(event:DragEvent)=>{
    if(!source)return;
    event.preventDefault();
    const row=(event.target as Element).closest<HTMLElement>('[data-tree-root],article[data-level]');
    const target=row?.hasAttribute('data-tree-root')?null:row?lookup(row):undefined;
    const reason=target===undefined||target?.id===source.id||target?.id===source.parentId?'不需要移动到这里。':
      target&&target.rootId!==source.rootId?'只支持在同一篇思源文档内调整层级。':'';
    if(event.type==='dragover'){
      paint(reason?undefined:row??undefined);
      if(event.dataTransfer)event.dataTransfer.dropEffect=reason?'none':'move';
      return;
    }
    const task=source;
    clear();
    if(reason||target===undefined){if(row)warn(reason);return;}
    move(task,target);
  };
  container.addEventListener('dragover',accept,{signal});
  container.addEventListener('drop',accept,{signal});
  container.addEventListener('keydown',event=>{
    if(!event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||event.isComposing||event.repeat||
      !['ArrowLeft','ArrowRight'].includes(event.key))return;
    const title=(event.target as Element).closest<HTMLElement>('.to-task[draggable=true]');
    if(!title)return;
    event.preventDefault();event.stopPropagation();
    const task=lookup(title);
    if(task)move(task,event.key==='ArrowLeft'?'left':'right');
  },{signal});
  signal.addEventListener('abort',clear,{once:true});
  return clear;
}
