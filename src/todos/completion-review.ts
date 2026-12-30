import {showTaskWindow} from './task-window.ts';
import {completeSelection,plan,stale,type Source,type Subject,type ReviewResult,type Check} from './completion-plan.ts';
import type {TodoMeta} from './service.ts';
import type {NativeTodo,WorkGroupScope} from './types.ts';

const pageSize=10;
const style=`
  dialog.sac-task-review{position:fixed;inset:var(--sac-safe-top,0px) 0 0;margin:auto;box-sizing:border-box;
    max-height:calc(100dvh - var(--sac-safe-top,0px) - 28px);height:fit-content;width:min(480px,calc(100vw - 28px));
    padding:18px 20px;overflow:auto;overscroll-behavior:contain;background:var(--hwb-paper,var(--b3-theme-background,#fff));
    color:var(--hwb-ink,var(--b3-theme-on-background,#333));border:1px solid var(--b3-border-color,#8883);
    border-radius:15px;box-shadow:0 10px 42px #0002;font-size:14px;line-height:1.6;text-align:start;-webkit-app-region:no-drag}
  .sac-task-review::backdrop{background:var(--b3-mask-background,#0002)}
  .sac-task-review strong{display:block;overflow-wrap:anywhere;font-size:16px}
  .sac-task-review p{overflow-wrap:anywhere;margin:6px 0;font-size:13px;color:var(--hwb-label,inherit)}
  .sac-task-review ol{padding:3px 0;margin:0;max-height:min(40vh,340px);overflow:auto;list-style:none;
    border-block:1px solid var(--hwb-line,#8883);overscroll-behavior:contain}
  .sac-task-review li{padding-inline-start:calc(min(5,var(--depth))*14px);white-space:normal;overflow-wrap:anywhere;font-size:14px}
  .sac-task-review label{display:flex;align-items:center;gap:8px;cursor:pointer;font:inherit;color:inherit;padding:5px 3px;min-width:0}
  .sac-task-review label:hover{background:var(--hwb-wash,#8881);border-radius:6px}
  .sac-task-review label:has(:disabled){cursor:default;color:var(--hwb-label)}
  .sac-task-review label small{flex:none;margin-inline-start:auto;font-size:12px}
  .sac-task-review input[type=checkbox]{width:16px;height:16px;flex:none;padding:0;margin:0;accent-color:var(--hwb-accent,var(--b3-theme-primary));cursor:inherit}
  .sac-task-review [data-controls],.sac-task-review [data-bar]{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
  .sac-task-review [data-controls]{justify-content:flex-end;margin-top:12px}
  .sac-task-review [data-bar]{justify-content:space-between;font-size:13px}
  .sac-task-review [data-pages]{font-size:12px;white-space:nowrap}
  .sac-task-review [hidden]{display:none!important}
  .sac-task-review button{border:0;background:transparent;color:inherit;font:inherit;padding:6px 10px;border-radius:7px;cursor:pointer}
  .sac-task-review button:hover{background:var(--hwb-wash,#8882)}
  .sac-task-review button:disabled{opacity:.5;cursor:default}
  .sac-task-review [data-controls] [data-pt=confirm]{color:var(--hwb-link,var(--b3-theme-primary));background:color-mix(in srgb,currentColor 10%,transparent);font-weight:600}
  .sac-task-review [data-pages] button{padding-inline:4px}
`;

// One decision surface across projects, cards, editors, calendars and notes.
// The caller updates the owning project/parent only after a verified, empty plan.
export async function reviewScope(host:HTMLElement,source:Source,subject:Subject,current:()=>boolean,verify?:Check):Promise<ReviewResult|undefined>{
  const live=()=>host.isConnected&&current();
  if(!live())return;
  const snapshot=await plan(source,subject,live);
  if(!live())return;
  const {entries}=snapshot,total=entries.length;
  const {task,selectionOnly}=subject,noun=task?'子任务':'任务',owner=task?'父任务':'项目';
  if(!total)return selectionOnly?{proceed:false,message:'已没有未完成的'+noun+'。'}:{proceed:true};
  const target=task&&subject.repeating?'父任务本次安排':owner;
  const doc=host.ownerDocument,dialog=doc.createElement('dialog');
  const selected=new Set<string>(),blocked=new Set<string>(),seen=new Map<string,NativeTodo>();
  const children=new Map<string,string[]>(),byId=new Map(entries.map(e=>[e.id,e]));
  const direct=entries.filter(e=>!e.depth).length;
  for(let i=total-1;i>=0;i--){
    const {id,parent,repeat}=entries[i];
    if(repeat)blocked.add(id);
    if(!parent||!byId.has(parent))continue;
    if(blocked.has(id))blocked.add(parent);
    const siblings=children.get(parent)??[];
    siblings.push(id);children.set(parent,siblings);
  }
  const available=total-blocked.size;
  dialog.className='sac-task-review';
  dialog.setAttribute('aria-label',owner+'「'+subject.title+'」的未完成'+noun);
  dialog.innerHTML=`<style>${style}</style>
    <strong></strong><p data-summary></p>
    <div data-bar><label><input type="checkbox" data-all><span></span></label>
      <span data-pages ${total>pageSize?'':'hidden'}><button type="button" data-prev>上一页</button><span></span><button type="button" data-next>下一页</button></span></div>
    <ol></ol><p data-help></p><p role="status" aria-live="polite"></p>
    <div data-controls><button type="button" data-pt="dismiss">取消</button><button type="button" data-pt="confirm" disabled>完成所选</button></div>`;
  const list=dialog.querySelector('ol')!,notice=dialog.querySelector<HTMLElement>('[role=status]')!;
  const all=dialog.querySelector<HTMLInputElement>('[data-all]')!;
  const cancel=dialog.querySelector<HTMLButtonElement>('[data-pt=dismiss]')!;
  const confirm=dialog.querySelector<HTMLButtonElement>('[data-pt=confirm]')!;
  const prev=dialog.querySelector<HTMLButtonElement>('[data-prev]')!,next=dialog.querySelector<HTMLButtonElement>('[data-next]')!;
  dialog.querySelector('strong')!.textContent=(task?'父任务':'项目')+' · '+subject.title;
  dialog.querySelector('[data-summary]')!.textContent='还有 '+total+' 项'+noun+'未完成'+(direct<total?'（含 '+(total-direct)+' 项下级任务）':'');
  dialog.querySelector('[data-help]')!.textContent=blocked.size?'重复任务会生成下次安排。请先在任务中结束重复或调整归属，再完成'+owner+'。':
    selectionOnly?'仅完成勾选的'+noun+'，'+owner+'状态不变。':'全部选中才会同时完成'+target+'。';
  host.append(dialog);
  return new Promise(resolve=>{
    let offset=0,finished=false,saving=false,ready=false;
    const observer=new doc.defaultView!.MutationObserver(()=>{if(!dialog.isConnected)finish();});
    const finish=(value?:ReviewResult)=>{
      if(finished)return;
      finished=true;observer.disconnect();release();resolve(live()?value:undefined);
    };
    const release=showTaskWindow(dialog,cancel,()=>finish(),()=>saving);
    for(let p:Node|null=host;p;p=p.parentNode)observer.observe(p,{childList:true});
    for(const event of ['click','input','change'])dialog.addEventListener(event,e=>e.stopPropagation());
    cancel.onclick=()=>{if(!saving)finish();};
    const paint=()=>{
      const n=selected.size,locked=saving||!ready;
      cancel.disabled=saving;
      prev.disabled=locked||!offset;next.disabled=locked||offset+pageSize>=total;
      all.checked=!!n&&n===available;all.indeterminate=!!n&&n<available;
      all.disabled=locked||!available;
      all.nextElementSibling!.textContent=(blocked.size?'全选可完成项':'全选')+' · 已选 '+n+' / '+total;
      for(const input of list.querySelectorAll<HTMLInputElement>('input')){
        input.checked=selected.has(input.value);
        input.disabled=locked||blocked.has(input.value);
      }
      confirm.disabled=locked||!n;
      confirm.textContent=saving?'正在完成…':!n?'完成所选':n===total&&!selectionOnly?
        '完成'+target+'及 '+n+' 项'+noun:'完成所选 '+n+' 项';
    };
    all.onchange=()=>{
      selected.clear();
      if(all.checked)for(const {id} of entries)if(!blocked.has(id))selected.add(id);
      paint();
    };
    list.onchange=e=>{
      const input=e.target as HTMLInputElement;
      if(!ready||saving||!byId.has(input.value)||input.disabled)return;
      if(input.checked){
        const stack=[input.value];
        while(stack.length){
          const id=stack.pop()!;
          selected.add(id);
          for(const child of children.get(id)??[])stack.push(child);
        }
      }else{
        let id:string|undefined=input.value;
        while(id&&byId.has(id)){selected.delete(id);id=byId.get(id)?.parent;}
      }
      paint();
    };
    const load=async(start:number)=>{
      ready=false;paint();
      notice.textContent='正在核对'+noun+'…';
      const page=entries.slice(start,start+pageSize);
      try{
        const rows=await snapshot.rows(page.map(e=>e.id));
        if(finished||!live()){finish();return;}
        offset=start;
        list.replaceChildren(...rows.map((row,i)=>{
          const entry=page[i],id=row.id;
          const prior=seen.get(id);
          if(prior&&prior.updated!==row.updated)throw stale();
          seen.set(id,row);
          const li=doc.createElement('li'),label=doc.createElement('label'),input=doc.createElement('input');
          li.style.setProperty('--depth',String(entry.depth));
          input.type='checkbox';input.value=id;
          if(entry.parent&&entry.depth){
            const parent=seen.get(entry.parent);
            if(parent){label.title='父任务 · '+parent.title;input.setAttribute('aria-label',parent.title+' 的子任务 · '+row.title);}
          }
          label.append(input,doc.createTextNode(row.title));
          const reason=entry.repeat?'重复':blocked.has(id)?'含重复任务':children.has(id)?'含子任务':'';
          if(reason){const tag=doc.createElement('small');tag.textContent=reason;label.append(tag);}
          li.append(label);return li;
        }));
        list.scrollTop=0;
        dialog.querySelector('[data-pages] span')!.textContent=(start+1)+'–'+(start+page.length)+' / '+total;
        ready=true;paint();notice.textContent='';
      }catch{notice.textContent='无法核对最新'+noun+'，请取消后重试。';}
    };
    prev.onclick=()=>void load(offset-pageSize);
    next.onclick=()=>void load(offset+pageSize);
    confirm.onclick=async()=>{
      if(!ready||saving||!selected.size)return;
      saving=true;paint();notice.textContent='正在核对最新状态…';
      try{
        const result=await completeSelection(source,subject,snapshot,selected,seen,()=>live()&&!finished,
          n=>{notice.textContent='已完成 '+n+' / '+selected.size;},verify);
        finish(result);
      }catch(e){
        if(!live()){finish();return;}
        saving=ready=false;paint();
        notice.textContent=e instanceof Error?e.message:'操作未完成，请刷新核对。';
        cancel.focus({preventScroll:true});
      }
    };
    void load(0);
  });
}

export async function reviewCompletion(host:HTMLElement,source:Source,task:NativeTodo,meta?:TodoMeta|null,
    current=()=>host.isConnected,knownChildren=false,verify?:Check,childrenOnly=false):Promise<ReviewResult|undefined>{
  if(task.done||task.undoRepeat||task.undoReopen||!source.kernel.openChildren&&!knownChildren)return {proceed:true};
  return reviewScope(host,source,{task,title:task.title,workId:meta?.workId,selectionOnly:childrenOnly,repeating:!!meta?.repeat},current,verify);
}

// Review before calling the normal task writer so reminders, repeat receipts,
// in-progress markers and the caller's group guards remain in effect.
export async function toggleReviewed(host:HTMLElement,source:Source,task:NativeTodo,meta:TodoMeta|null|undefined,
    current:()=>boolean,group?:WorkGroupScope,verify?:Check,knownChildren=false,childrenOnly=false){
  const review=await reviewCompletion(host,source,task,meta,current,knownChildren,verify,childrenOnly);
  if(!review||!current())return;
  if(!review.proceed)return {message:review.message!};
  try{
    await verify?.();
    if(!current())return;
    const saved=await source.toggle(review.parent??task,group,meta);
    return {saved:review.changed?{...saved,undoChildren:{items:review.changed,workId:meta?.workId}}:saved};
  }catch(error){
    if(!review.changed)throw error;
    return {message:'已完成 '+review.changed.length+' 项子任务，父任务状态未确认，请刷新核对。'};
  }
}
