/** A moving ruler keeps both native editors at rest until the user commits.
 * Listen on the window too: some hosts release capture over an embedded PDF. */
export interface DividerTarget {
  value:number;min:number;max:number;step:number;unit:'px'|'%';
  pixelsPerUnit:number;
  commit:(value:number)=>void;
}
export function bindReadingDivider(el:HTMLElement,target:()=>DividerTarget|undefined){
  const win=el.ownerDocument.defaultView;
  let cancel:(()=>void)|undefined;
  const clamp=(t:DividerTarget,x:number)=>Math.min(t.max,Math.max(t.min,x));
  el.onkeydown=e=>{
    if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight'||e.isComposing)return;
    const t=target();if(!t)return;
    e.preventDefault();
    t.commit(clamp(t,t.value+(e.key==='ArrowRight'?1:-1)*Math.sign(t.pixelsPerUnit)*t.step));
  };
  el.onpointerdown=e=>{
    if(e.button!==0||!win)return;
    cancel?.();
    const t=target();if(!t)return;
    e.preventDefault();
    const id=e.pointerId,origin=e.clientX;
    if(el.hasPointerCapture?.(id)===false)try{el.setPointerCapture(id);}catch{/* embedded view has no active pointer */}
    let value=t.value,frame:number|undefined,painted='';
    const at=(x:number)=>clamp(t,t.value+(x-origin)/t.pixelsPerUnit);
    const paint=()=>{
      frame=undefined;
      const label=Math.round(value)+t.unit;
      if(label!==painted)el.dataset.readerSizing=painted=label;
      el.style.transform='translateX('+((value-t.value)*t.pixelsPerUnit)+'px)';
    };
    const move=(event:PointerEvent)=>{
      if(event.pointerId!==id)return;
      value=at(event.clientX);
      if(frame===undefined)frame=win.requestAnimationFrame?.(paint);
    };
    const up=(event:PointerEvent)=>{
      if(event.pointerId!==id)return;
      const final=at(event.clientX);
      end();
      if(final!==t.value)t.commit(final);
    };
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();end();}};
    const end=()=>{
      if(frame!==undefined)win.cancelAnimationFrame(frame);
      win.removeEventListener('pointermove',move);win.removeEventListener('pointerup',up);
      win.removeEventListener('pointercancel',end);win.removeEventListener('blur',end);
      win.removeEventListener('keydown',escape,true);
      el.removeEventListener('lostpointercapture',end);
      cancel=undefined;delete el.dataset.readerSizing;el.style.removeProperty('transform');
      if(el.hasPointerCapture?.(id))el.releasePointerCapture(id);
    };
    cancel=end;
    win.addEventListener('pointermove',move);win.addEventListener('pointerup',up);
    win.addEventListener('pointercancel',end);win.addEventListener('blur',end);
    win.addEventListener('keydown',escape,true);el.addEventListener('lostpointercapture',end);
  };
  return ()=>{cancel?.();el.onpointerdown=null;el.onkeydown=null;};
}
