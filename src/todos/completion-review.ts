import {readProjectTree} from './project-tree.ts';
import {scopesOf,within} from './projection.ts';
import {showTaskWindow} from './task-window.ts';
import type {TodoMeta,TodoService} from './service.ts';
import type {NativeTodo} from './types.ts';

type Source=Pick<TodoService,'read'|'kernel'>;
const pageSize=10;
const changed='子任务已变化，请取消后重新核对。';

async function childIds(source:Source,task:NativeTodo,workId:string|undefined,current:()=>boolean){
  const {kernel}=source;
  const ids=await kernel.openChildren?.(task);
  if(!current()||ids?.length===0)return [];
  const state=await source.read();
  if(!current())return [];
  if(!ids){
    if(!workId)return [];
    const tree=await readProjectTree(kernel,state,workId,current);
    return tree.nodes.get(task.id)?.children.filter(id=>!tree.nodes.get(id)?.done)??[];
  }
  const collected=within(scopesOf(state),task);
  return ids.filter(id=>{
    const m=state.items[id];
    if(m&&(m.rootId!==task.rootId||m.box!==task.box))return false;
    return (collected||m?.manual)&&(!workId||m?.workId===workId);
  });
}

// Defer all title reads to the confirmation itself. The page only holds ten
// names and the dialog never changes the task tree or runs under a write lock.
export async function reviewCompletion(host:HTMLElement,source:Source,task:NativeTodo,meta?:TodoMeta|null,
    current=()=>host.isConnected,knownChildren=false){
  if(task.done||task.undoRepeat||task.undoReopen||!source.kernel.openChildren&&!knownChildren)return true;
  const live=()=>host.isConnected&&current();
  const pending=()=>childIds(source,task,meta?.workId,live);
  const ids=await pending();
  if(!live())return false;
  if(!ids.length)return true;
  const doc=host.ownerDocument,dialog=doc.createElement('dialog');
  dialog.className='sac-task-review';
  dialog.setAttribute('aria-label','仍有子任务未完成');
  dialog.innerHTML=`<style>
    dialog.sac-task-review{position:fixed;inset:var(--sac-safe-top,0px) 0 0;margin:auto;box-sizing:border-box;
      max-height:calc(100dvh - var(--sac-safe-top,0px) - 28px);height:fit-content;width:min(430px,calc(100vw - 28px));
      padding:18px 20px;overflow:auto;overscroll-behavior:contain;background:var(--hwb-paper,var(--b3-theme-background,#fff));
      color:var(--hwb-ink,var(--b3-theme-on-background,#333));border:1px solid var(--b3-border-color,#8883);
      border-radius:15px;box-shadow:0 10px 42px #0002;font-size:14px;line-height:1.6;text-align:start;-webkit-app-region:no-drag}
    .sac-task-review::backdrop{background:var(--b3-mask-background,#0002)}
    .sac-task-review strong{font-size:16px}
    .sac-task-review p{overflow-wrap:anywhere;margin:6px 0;font-size:13px}
    .sac-task-review ol{padding-inline-start:24px;max-height:min(34vh,290px);overflow:auto;list-style:decimal}
    .sac-task-review li{white-space:normal;overflow-wrap:anywhere;padding:3px 0;font-size:14px}
    .sac-task-review [data-controls]{display:flex;align-items:center;justify-content:flex-end;gap:6px;flex-wrap:wrap}
    .sac-task-review [data-controls] button{border:0;background:transparent;color:inherit;padding:6px 10px;border-radius:7px;cursor:pointer}
    .sac-task-review [data-controls] button:hover{background:var(--b3-list-hover,#8882)}
    .sac-task-review [data-controls] button:disabled{opacity:.45;cursor:default}
    .sac-task-review [data-controls] [data-pt=confirm]{color:var(--hwb-link,var(--b3-theme-primary));background:color-mix(in srgb,currentColor 9%,transparent)}
    .sac-task-review [data-pages]{margin-inline-end:auto}
    .sac-task-review [data-pages] button{padding-inline:3px}
  </style>
  <strong>还有 ${ids.length} 项直属子任务未完成</strong><p></p>
  <ol></ol><p role="status" aria-live="polite"></p>
  <div data-controls><span data-pages ${ids.length>pageSize?'':'hidden'}><button type="button" data-prev>上一页</button><button type="button" data-next>下一页</button></span>
  <button type="button" data-pt="dismiss">取消</button><button type="button" data-pt="confirm" disabled>${meta?.repeat?'只完成本次':'只完成本项'}</button></div>`;
  dialog.querySelector('p')!.textContent='只完成「'+task.title+'」'+(meta?.repeat?'的本次安排':'')+'，以下子任务保持未完成。';
  const list=dialog.querySelector('ol')!,notice=dialog.querySelector('[role=status]')!;
  const cancel=dialog.querySelector<HTMLButtonElement>('[data-pt=dismiss]')!;
  const confirm=dialog.querySelector<HTMLButtonElement>('[data-pt=confirm]')!;
  const prev=dialog.querySelector<HTMLButtonElement>('[data-prev]')!,next=dialog.querySelector<HTMLButtonElement>('[data-next]')!;
  host.append(dialog);
  return new Promise<boolean>(resolve=>{
    let offset=0,finished=false;
    const observer=new doc.defaultView!.MutationObserver(()=>{if(!dialog.isConnected)finish(false);});
    const finish=(value:boolean)=>{
      if(finished)return;
      finished=true;observer.disconnect();release();resolve(value&&live());
    };
    const release=showTaskWindow(dialog,cancel,()=>finish(false),()=>false);
    for(let p:Node|null=host;p;p=p.parentNode)observer.observe(p,{childList:true});
    dialog.addEventListener('click',e=>e.stopPropagation());
    cancel.onclick=()=>finish(false);
    const load=async(start:number)=>{
      prev.disabled=next.disabled=confirm.disabled=true;
      notice.textContent='正在核对子任务…';
      const page=ids.slice(start,start+pageSize);
      try{
        const rows=await source.kernel.list({ids:page,limit:page.length});
        if(finished||!live()){finish(false);return;}
        const titles=new Map(rows.filter(row=>row.parentId===task.id&&!row.done&&row.rootId===task.rootId&&row.box===task.box)
          .map(row=>[row.id,row.title]));
        if(page.some(id=>!titles.has(id))){notice.textContent=changed;return;}
        list.replaceChildren(...page.map(id=>{const li=doc.createElement('li');li.textContent=titles.get(id)!;return li;}));
        offset=start;list.start=start+1;list.scrollTop=0;
        notice.textContent=ids.length>pageSize?(start+1)+'–'+(start+page.length)+' / '+ids.length:'';
        prev.disabled=!offset;next.disabled=start+pageSize>=ids.length;confirm.disabled=false;
      }catch{notice.textContent='子任务暂时无法读取，请取消后重试。';}
    };
    prev.onclick=()=>void load(offset-pageSize);
    next.onclick=()=>void load(offset+pageSize);
    confirm.onclick=async()=>{
      prev.disabled=next.disabled=confirm.disabled=true;
      try{
        const fresh=await pending();
        if(fresh.length===ids.length&&fresh.every((id,i)=>id===ids[i]))finish(true);
        else notice.textContent=changed;
      }catch{notice.textContent='无法核对最新子任务，请取消后重试。';}
    };
    void load(0);
  });
}
