import {isValidDocumentRootId as validId} from '../core.ts';
import {readProjectTree,readTreeRows} from '../todos/project-tree.ts';
import {branchPage} from '../todos/tree-view.ts';
import {scopesOf,within} from '../todos/projection.ts';
import {rowTime} from '../todos/timing.ts';
import {taskLabels} from '../todos/labels.ts';
import type {TodoService} from '../todos/service.ts';
import type {NativeTodo} from '../todos/types.ts';
import {safe} from './calendar-plan-view.ts';

type Source=Pick<TodoService,'read'|'kernel'>;
type Summary={open:number;total:number;next?:string;title?:string};

// Query only tasks belonging to displayed projects. One journal read and
// bounded native batches, even when there are many cards in the list.
export async function projectSummaries(source:Source,projects:ReadonlySet<string>,current:()=>boolean){
  const result=new Map<string,Summary>();
  if(!projects.size||!current())return result;
  const state=await source.read();
  if(!current())return result;
  const {items}=state,{kernel}=source,scopes=scopesOf(state);
  for(const id of projects)result.set(id,{open:0,total:0});
  const earlier=(a:string,b:string)=>{
    const first=items[a],second=items[b];
    const left=first.due||first.deadline||'~',right=second.due||second.deadline||'~';
    if(left!==right)return left<right;
    return !!first.important===!!second.important?a>b:first.important;
  };
  const ids:string[]=[];
  const batch=async()=>{
    const keys=ids.splice(0),allowed=new Set(keys);
    const rows=kernel.links&&keys.length>48?await kernel.links(keys):await kernel.list({ids:keys,limit:keys.length});
    if(!current())return;
    for(const task of rows){
      if(!allowed.delete(task.id))continue;
      const meta=items[task.id],entry=meta.workId&&result.get(meta.workId);
      if(!entry||task.rootId!==meta.rootId||task.box!==meta.box)continue;
      entry.total++;
      if(task.done)continue;
      entry.open++;
      if(!entry.next||earlier(task.id,entry.next)){
        entry.next=task.id;
        entry.title='title' in task?String(task.title):undefined;
      }
    }
  };
  for(const id in items){
    const m=items[id];
    if(!m.workId||!projects.has(m.workId)||!validId(id)||!m.manual&&!within(scopes,m))continue;
    ids.push(id);
    if(ids.length===128){await batch();if(!current())return new Map<string,Summary>();}
  }
  if(ids.length)await batch();
  if(!current())return new Map<string,Summary>();
  // For large projects the light query above omitted all titles.
  for(const row of result.values())if(row.next&&row.title===undefined)ids.push(row.next);
  while(ids.length&&current()){
    const keys=ids.splice(0,128);
    for(const task of await kernel.list({ids:keys,limit:keys.length})){
      const m=items[task.id],row=m?.workId&&result.get(m.workId);
      if(row&&row.next===task.id&&!task.done&&m.rootId===task.rootId&&m.box===task.box)row.title=task.title;
    }
  }
  return result;
}

type Edit=(id:string,day:string)=>void;

// Only retain the few displayed task IDs. Use the same native tree, ordering,
// and editor as the full task list and timeline, never a second task store.
export async function projectDetail(host:HTMLElement,source:Source,project:string,today:string,current:()=>boolean,edit:Edit){
  const state=await source.read();
  if(!current())return;
  const tree=await readProjectTree(source.kernel,state,project,current);
  if(!current())return;
  const {nodes,unfinished}=tree;
  if(!nodes.size){
    host.textContent='还没有任务。点击「新建任务」，安排第一件事。';
    return;
  }
  const expanded=new Set<string>();
  for(const [key,node] of nodes)if(node.children.length)expanded.add(key);
  const {levels}=branchPage(tree,expanded);
  const ids=(unfinished?[...levels.keys()]:tree.roots).slice(0,12);
  const rows=await readTreeRows(source.kernel,state,project,tree,ids,current);
  if(!current())return;
  const days=new Map<string,string>();
  const item=(task:NativeTodo)=>{
    const m=state.items[task.id],when=task.done?undefined:rowTime(m,'all',today);
    days.set(task.id,when?.value.slice(0,10)??today);
    const date=when?'<time'+(when.late?' data-late':'')+'>'+safe(when.prefix+(when.range??when.value.replace('T',' ')+when.end))+'</time>':'';
    const depth=levels.get(task.id)??0;
    const status=task.done?taskLabels.done:task.marker==='/'?'进行中':taskLabels.open;
    return '<button type="button" data-open-todo="'+task.id+'" title="'+safe(task.title)+'" aria-haspopup="dialog" style="--level:'+Math.min(depth,6)+'">'+
      '<i aria-label="'+status+'">'+(task.done?'✓':task.marker==='/'?'–':'')+'</i><span>'+(m.important?'★ ':'')+safe(task.title)+'</span>'+date+'</button>';
  };
  host.innerHTML='<div class="sac-overview-count">'+taskLabels.open+' '+unfinished+' · '+taskLabels.done+' '+(nodes.size-unfinished)+'</div>'+
    rows.map(item).join('')+((unfinished||nodes.size)>rows.length?'<small>显示前 '+rows.length+' 项，点击「项目任务」查看全部。</small>':'');
  bindEdits(host,days,current,edit);
}
function bindEdits(host:HTMLElement,days:Map<string,string>,current:()=>boolean,edit:Edit){
  host.onclick=event=>{
    const id=(event.target as Element).closest<HTMLElement>('[data-open-todo]')?.dataset.openTodo;
    if(id&&days.has(id)&&current())edit(id,days.get(id)!);
  };
}
