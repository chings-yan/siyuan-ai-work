import type {ScheduleReview,Shift} from '../todos/schedule-review.ts';
import {shiftLabel} from '../todos/dependencies.ts';
import type {TodoKernel} from '../todos/types.ts';
import {trapDialogKey} from './dialog-focus.ts';

// Share the same confirmation across the calendar, timeline and diary. Do not
// read any titles until the scheduler has found an actual change to review.
export function reviewSchedule(host:HTMLElement,kernel:TodoKernel,visible:()=>boolean):ScheduleReview{
  const current=()=>host.isConnected&&visible();
  return {current,confirm:changes=>confirmChanges(host,kernel,current,changes)};
}

function confirmChanges(host:HTMLElement,kernel:TodoKernel,current:()=>boolean,changes:Shift[]){
  const doc=host.ownerDocument,dialog=doc.createElement('dialog');
  dialog.setAttribute('data-schedule-review','');
  dialog.setAttribute('aria-label','确认排期变化');
  const late=changes.filter(row=>row.late).length;
  dialog.innerHTML='<strong>确认排期变化</strong><p>前置任务会影响以下 '+changes.length+' 项安排。'+
    (late?'其中 '+late+' 项将晚于截止时间。':'')+'</p><div data-changes aria-live="polite"></div>'+
    '<div data-review-actions><button data-review="prev">上一页</button><button data-review="next">下一页</button>'+
    '<button data-review="cancel">取消</button><button data-review="save" disabled>确认改期</button></div>';
  const list=dialog.querySelector<HTMLElement>('[data-changes]')!;
  const button=(key:string)=>dialog.querySelector<HTMLButtonElement>('[data-review="'+key+'"]')!;
  const size=8;
  let start=0,closed=false;
  async function paint(){
    button('prev').hidden=start===0;button('next').hidden=start+size>=changes.length;
    button('save').disabled=button('prev').disabled=button('next').disabled=true;
    list.textContent='正在核对任务…';
    const page=changes.slice(start,start+size);
    try{
      const rows=await kernel.list({ids:page.map(r=>r.id),limit:page.length});
      if(closed||!current())return;
      const items=doc.createDocumentFragment();
      for(const r of page){
        const row=rows.find(t=>t.id===r.id&&t.rootId===r.rootId&&t.box===r.box);
        if(!row||row.done)throw Error();
        const item=doc.createElement('div'),date=doc.createElement('small');
        item.textContent=row.title;
        date.textContent=shiftLabel(r.before,r.beforeEnd)+' → '+shiftLabel(r.after,r.afterEnd)+(r.late?' · 超过截止时间':'');
        date.toggleAttribute('data-late',r.late);
        item.append(date);items.append(item);
      }
      list.replaceChildren(items);
      button('save').disabled=button('prev').disabled=button('next').disabled=false;
    }catch{if(!closed)list.textContent='无法核对任务，请取消并重新打开。';}
  }
  return new Promise<boolean>(resolve=>{
    const finish=(ok=false)=>{
      if(closed)return;
      closed=true;observer?.disconnect();dialog.remove();resolve(ok&&current());
    };
    const Observer=doc.defaultView?.MutationObserver;
    const observer=Observer?new Observer(()=>{if(!current())finish();}):undefined;
    dialog.oncancel=e=>{e.preventDefault();finish();};
    dialog.onclose=()=>finish();
    dialog.onkeydown=e=>{e.stopPropagation();trapDialogKey(e,dialog,false,()=>finish());};
    dialog.onclick=e=>{
      e.stopPropagation();
      const target=(e.target as Element).closest<HTMLButtonElement>('[data-review]');
      if(!target||target.disabled)return;
      const action=target.dataset.review;
      if(action==='save'||action==='cancel')finish(action==='save');
      else{start+=action==='prev'?-size:size;void paint();}
    };
    host.append(dialog);
    for(let p:HTMLElement|null=host;p;p=p.parentElement)observer?.observe(p,{childList:true});
    if(dialog.showModal)dialog.showModal();else dialog.open=true;
    button('cancel').focus();void paint();
  });
}

export const reviewStyles=`
dialog[data-schedule-review]{
  inset:0;margin:auto;padding:20px;width:min(460px,calc(100vw - 28px));max-height:calc(100dvh - 36px);overflow:auto;
  background:var(--hwb-paper);color:var(--hwb-ink);border:1px solid var(--hwb-line);border-radius:16px;
  box-shadow:var(--b3-dialog-shadow);font:14px/1.5 var(--hwb-font)
}
dialog[data-schedule-review]::backdrop{background:var(--b3-mask-background,color-mix(in srgb,var(--hwb-ink) 16%,transparent))}
dialog[data-schedule-review] strong{font-size:16px}
dialog[data-schedule-review] p{margin:6px 0 12px;color:var(--hwb-label)}
dialog[data-schedule-review] [data-changes]>div{padding:7px 0;border-top:1px solid var(--hwb-line);overflow-wrap:anywhere}
dialog[data-schedule-review] small{display:block;margin:1px 0;font-size:12px;color:var(--hwb-label)}
dialog[data-schedule-review] small[data-late]{color:var(--b3-theme-error)}
dialog[data-schedule-review] [data-review-actions]{display:flex;gap:6px;flex-wrap:wrap;margin-top:15px}
dialog[data-schedule-review] button[data-review]{border:0;border-radius:8px;font:inherit;font-size:13px;padding:6px 10px;background:var(--hwb-wash);color:inherit;cursor:pointer}
dialog[data-schedule-review] button[hidden]{display:none}
dialog[data-schedule-review] button[data-review=cancel]{margin-left:auto}
dialog[data-schedule-review] button[data-review=save]{background:var(--hwb-accent);color:var(--b3-theme-on-primary)}
`;
