import {trapDialogKey} from '../work/dialog-focus.ts';
export {projectMoveImpact} from './project-move.ts';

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
  if(host.closest('.hwb-calendar,.sac-daily-dialog')){
    dialog.setAttribute('data-schedule-review','');
    dialog.querySelector('.to-line')!.setAttribute('data-review-actions','');
    dialog.querySelector('[data-move-cancel]')!.setAttribute('data-review','cancel');
    dialog.querySelector('[data-move-accept]')!.setAttribute('data-review','save');
  }
  host.append(dialog);
  try{
    if(dialog.showModal)dialog.showModal();else dialog.setAttribute('open','');
  }catch(e){dialog.remove();throw e;}
  const busy=host.getAttribute('aria-busy');
  host.removeAttribute('aria-busy');
  return new Promise<boolean>(resolve=>{
    const cancel=()=>finish(false);
    const finish=(accepted:boolean)=>{
      signal.removeEventListener('abort',cancel);
      const active=!signal.aborted&&dialog.isConnected;
      if(active&&busy!==null)host.setAttribute('aria-busy',busy);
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
