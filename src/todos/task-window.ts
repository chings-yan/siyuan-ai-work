import {trapDialogKey} from '../work/dialog-focus.ts';
import {watchDialog} from '../work/viewport.ts';

// Only the foreground task form owns Escape and Tab. The surrounding workbench
// (or another dialog beneath it) must keep its route, scroll and keyboard focus.
export function showTaskWindow(dialog:HTMLDialogElement,focus:HTMLElement,dismiss:()=>void,locked:()=>boolean,
    back=dialog.ownerDocument.activeElement as HTMLElement|null){
  const release=watchDialog(dialog);
  dialog.oncancel=e=>{e.preventDefault();if(!locked())dismiss();};
  dialog.onkeydown=e=>{
    e.stopPropagation();
    if((e.isComposing||e.keyCode===229)&&(e.key==='Enter'||e.key==='Escape')){e.preventDefault();return;}
    trapDialogKey(e,dialog,locked(),dismiss);
  };
  // Set focus before the browser can scroll down to an arbitrary control.
  focus.autofocus=true;
  if(dialog.showModal)dialog.showModal();else dialog.open=true;
  focus.focus({preventScroll:true});
  return ()=>{
    release();
    dialog.onkeydown=dialog.oncancel=null;
    focus.removeAttribute('autofocus');
    dialog.close?.();
    dialog.remove();
    if(back?.isConnected)back.focus({preventScroll:true});
  };
}

export const dismissIcon='<svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="m5 5 10 10M5 15 15 5"/></svg>';
