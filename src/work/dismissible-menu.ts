const modal='dialog[open],[aria-modal="true"],.b3-dialog';

export function inOtherModal(event:Event,menu:HTMLElement):boolean{
  const layer=(event.target as Element|null)?.closest?.(modal);
  return !!layer&&!layer.contains(menu);
}

// A native picker, composition or an already handled key has priority.
export function canDismiss(event:KeyboardEvent):boolean{
  if(event.key!=='Escape'||event.defaultPrevented||event.isComposing||event.keyCode===229)return false;
  const node=event.target as Node|null;
  const target=node?.nodeType===9?(node as Document).activeElement:node as Element|null;
  const select=target?.closest?.('select');
  try{return !select?.matches(':open');}catch{return true;}
}

// Consume only the gesture that dismisses a popup. Cancelling pointerdown
// alone still lets Chromium dispatch click to the button under the pointer.
function dismissOutside(event:Event,doc:Document){
  event.preventDefault();
  event.stopImmediatePropagation();
  const win=doc.defaultView;
  if(!win||event.type!=='pointerdown')return;
  const target=event.target;
  const lifetime=new win.AbortController();
  const options={capture:true,signal:lifetime.signal};
  const release=()=>{win.clearTimeout(timer);lifetime.abort();};
  const timer=win.setTimeout(release,1000);
  doc.addEventListener('pointercancel',release,options);
  doc.addEventListener('pointerdown',release,options);
  doc.addEventListener('click',click=>{
    release();
    if(click.target===target){click.preventDefault();click.stopImmediatePropagation();}
  },options);
}

// Mounted only while the popup is visible. Wheel inside it stays native,
// including nested pickers. Other modal windows and zoom keep precedence.
export function guardPopup(trigger:HTMLElement,popup:HTMLElement,close:()=>void){
  const doc=trigger.ownerDocument;
  const outside=(e:Event)=>{
    const target=e.target as Node;
    if(popup.contains(target)||inOtherModal(e,popup))return;
    if(e.type==='wheel'){
      if(!(e as WheelEvent).ctrlKey){e.preventDefault();e.stopPropagation();}
      return;
    }
    if(trigger.contains(target))return;
    dismissOutside(e,doc);close();
    if(trigger.isConnected)trigger.focus({preventScroll:true});
  };
  doc.addEventListener('wheel',outside,{capture:true,passive:false});
  doc.addEventListener('pointerdown',outside,true);
  return ()=>{
    doc.removeEventListener('wheel',outside,true);
    doc.removeEventListener('pointerdown',outside,true);
  };
}

// Capture runs before the child can handle Escape. Give its dialog, picker
// or nested menu first refusal, even if the parent listener was bound first.
export function menuEscape(event:KeyboardEvent,menu:HTMLElement):boolean{
  if(!canDismiss(event)||event.cancelBubble)return false;
  const target=event.target===menu.ownerDocument?menu.ownerDocument.activeElement:event.target as Element|null;
  const layer=target?.closest?.(modal+',[role="dialog"],[role="alertdialog"],[popover],[data-dismissible-menu],[role="combobox"][aria-expanded="true"]');
  if(layer&&!layer.contains(menu))return false;
  event.preventDefault();
  event.stopPropagation();
  return true;
}

/** Capture editor events before its own handlers can stop propagation. */
export function bindDismissibleMenu(anchor: HTMLElement | null, menu: HTMLElement | null, button: HTMLElement | null, close: () => void): () => void {
  if(!anchor||!menu)return ()=>{};
  const doc=anchor.ownerDocument;
  menu.dataset.dismissibleMenu='';
  const outside=(event:Event)=>{if(!menu.hidden&&!anchor.contains(event.target as Node)&&!inOtherModal(event,menu)){
    if(event.type==='pointerdown')dismissOutside(event,doc);
    close();
    if(event.type==='pointerdown')button?.focus({preventScroll:true});
  }};
  const keydown=(event:KeyboardEvent)=>{if(!menu.hidden&&menuEscape(event,menu)){close();button?.focus({preventScroll:true});}};
  doc.addEventListener('pointerdown',outside,true);doc.addEventListener('click',outside,true);doc.addEventListener('keydown',keydown,true);
  return ()=>{delete menu.dataset.dismissibleMenu;doc.removeEventListener('pointerdown',outside,true);doc.removeEventListener('click',outside,true);doc.removeEventListener('keydown',keydown,true);};
}
