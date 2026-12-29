import {trapDialogKey} from '../work/dialog-focus.ts';
import type {TodoState} from './service.ts';
import type {NativeTodo} from './types.ts';

// Only run at the point of reassignment. The receiving endpoint can be off
// the current page, and a plain link is stored on just one of its endpoints.
export function projectMoveImpact({items}:TodoState,rows:readonly Pick<NativeTodo,'id'>[],target?:string){
  const moving=new Set<string>();
  for(const {id} of rows)if(items[id]?.workId&&items[id].workId!==target)moving.add(id);
  if(!moving.size)return;
  const lost=(a:string,b:string)=>{
    const left=moving.has(a),right=moving.has(b);
    if(!left&&!right)return false;
    // The inbox has no project. Even moving both ends there breaks the link.
    return !target||(!left&&items[a]?.workId!==target)||(!right&&items[b]?.workId!==target);
  };
  let dependencies=0,links=0;
  for(const id in items){
    const m=items[id];
    if(m.dependsOn)for(const before of m.dependsOn)if(lost(id,before))dependencies++;
    if(m.related)for(const peer of m.related)if(lost(id,peer))links++;
  }
  if(!dependencies&&!links)return;
  return [dependencies&&dependencies+' 条任务依赖',links&&links+' 条普通关联'].filter(Boolean).join('和');
}

export const moveWarningCss=`
.hwb-inbox [data-move-warning]{background:var(--paper);color:var(--ink);font:inherit;text-align:start;
  border:1px solid var(--line);border-radius:16px;padding:20px;width:min(390px,92vw);overflow-wrap:anywhere;
  box-shadow:var(--b3-dialog-shadow,0 12px 36px var(--line))}
.hwb-inbox [data-move-warning]::backdrop{background:var(--b3-mask-background)}
.hwb-inbox [data-move-warning] p{margin:10px 0 16px;color:var(--ink)}
.hwb-inbox [data-move-warning] .to-line{justify-content:flex-end}
`;

// Keep the existing write guard while the dialog waits for an explicit
// choice. Panel disposal aborts the wait before it joins the write job.
export function confirmProjectMove(host:HTMLElement,signal:AbortSignal,destination:string,impact:string){
  if(signal.aborted||!host.isConnected)return false;
  const dialog=host.ownerDocument.createElement('dialog');
  const question='移至'+destination+'？';
  dialog.setAttribute('data-move-warning','');
  dialog.setAttribute('aria-label',question);
  dialog.innerHTML='<strong></strong><p></p><div class="to-line"><button type="button" data-move-cancel>取消</button>'+
    '<button type="button" data-move-accept class="to-primary">解除并移动</button></div>';
  dialog.querySelector('strong')!.textContent=question;
  dialog.querySelector('p')!.textContent='移动后会解除 '+impact+'。相关任务都会保留。';
  host.append(dialog);
  try{
    if(dialog.showModal)dialog.showModal();else dialog.setAttribute('open','');
  }catch(e){dialog.remove();throw e;}
  host.removeAttribute('aria-busy');
  return new Promise<boolean>(resolve=>{
    const cancel=()=>finish(false);
    const finish=(accepted:boolean)=>{
      signal.removeEventListener('abort',cancel);
      const active=!signal.aborted&&dialog.isConnected;
      if(active)host.setAttribute('aria-busy','true');
      dialog.close?.();dialog.remove();
      resolve(active&&accepted);
    };
    signal.addEventListener('abort',cancel,{once:true});
    dialog.oncancel=e=>{e.preventDefault();cancel();};
    dialog.onkeydown=e=>{e.stopPropagation();if(!e.isComposing)trapDialogKey(e,dialog,false,cancel);};
    const button=dialog.querySelector<HTMLButtonElement>('[data-move-cancel]')!;
    button.onclick=cancel;
    dialog.querySelector<HTMLButtonElement>('[data-move-accept]')!.onclick=()=>finish(true);
    button.focus();
  });
}
