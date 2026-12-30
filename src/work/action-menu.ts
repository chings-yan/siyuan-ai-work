import {positionMenu} from './choice-input.ts';
import {bindDismissibleMenu} from './dismissible-menu.ts';

// Keep the native summary and its keyboard handling. Only the actions need
// the top layer, so opening a menu never resizes the conversation toolbar.
export function bindActionMenu(details:HTMLDetailsElement){
  const trigger=details.querySelector('summary')!;
  const menu=details.querySelector('div')!;
  let release:(()=>void)|undefined;
  const close=()=>{
    details.open=false;
    release?.();
    release=undefined;
  };
  const toggle=()=>{
    if(!details.open||!details.isConnected||details.hidden){close();return;}
    if(release)return;
    const dismiss=bindDismissibleMenu(details,menu,trigger,close);
    let unplace:(()=>void)|undefined;
    if(typeof menu.showPopover==='function'){
      menu.setAttribute('popover','manual');
      try{menu.showPopover();}catch{menu.removeAttribute('popover');}
      if(menu.hasAttribute('popover'))unplace=positionMenu(trigger,menu,close,150,200);
    }
    if(details.ownerDocument.activeElement===trigger)
      menu.querySelector<HTMLElement>('button:enabled:not([hidden])')?.focus({preventScroll:true});
    release=()=>{
      dismiss();
      unplace?.();
      menu.removeAttribute('popover');
    };
  };
  details.addEventListener('toggle',toggle);
  return ()=>{details.removeEventListener('toggle',toggle);close();};
}
