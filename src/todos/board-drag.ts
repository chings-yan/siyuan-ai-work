const lanes='section[data-lane]',cards='article[data-id][draggable=true]';
const transferType='application/x-hwb-board';
type Source={card:HTMLElement;id:string;lane:HTMLElement;from:string};

// One binding per results pane. The drag payload never carries a task id or text.
export function bindBoardDrag(root:HTMLElement,allowed:()=>boolean,move:(id:string,to:string)=>void):()=>void{
  const doc=root.ownerDocument,win=doc.defaultView!;
  const scope=new win.AbortController(),{signal}=scope;
  let active:Source|undefined,gesture:AbortController|undefined,highlight:HTMLElement|undefined;
  let frame=0,x=0,y=0,pointer:number|undefined,token='';
  const local=(el:HTMLElement)=>el.isConnected&&root.contains(el)&&
    el.closest('[data-results]')===root&&!el.closest('[hidden],[inert]');
  const laneOf=(el:Element|null)=>{
    const lane=el?.closest<HTMLElement>(lanes);
    return lane?.dataset.lane&&local(lane)?lane:undefined;
  };
  const source=(el:Element):Source|undefined=>{
    const card=el.closest<HTMLElement>(cards),lane=laneOf(card??null);
    if(card?.dataset.id&&local(card)&&lane&&allowed())return {card,id:card.dataset.id,lane,from:lane.dataset.lane!};
  };
  const paint=(next?:HTMLElement)=>{
    if(next===highlight)return;
    highlight?.removeAttribute('data-drop');
    highlight=next;
    highlight?.setAttribute('data-drop','');
  };
  const stopScroll=()=>{
    if(frame)win.cancelAnimationFrame(frame);
    frame=0;
  };
  const clear=()=>{
    gesture?.abort();gesture=undefined;
    if(pointer!==undefined&&root.hasPointerCapture?.(pointer))root.releasePointerCapture(pointer);
    pointer=undefined;token='';
    paint();stopScroll();
    active?.card.removeAttribute('data-dragging');
    active=undefined;
  };
  const valid=()=>{
    if(!active)return false;
    const now=source(active.card);
    if(now?.card===active.card&&now.id===active.id&&now.lane===active.lane&&now.from===active.from)return true;
    clear();return false;
  };
  const start=(item:Source)=>{
    clear();
    active=item;
    gesture=new win.AbortController();
    const {signal}=gesture;
    doc.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.stopPropagation();clear();}
    },{capture:true,signal});
    win.addEventListener('blur',clear,{signal});
    // A filter or live refresh can replace the cards before dragend arrives.
    const observer=new win.MutationObserver(valid);
    observer.observe(root,{childList:true,subtree:true});
    signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
    return signal;
  };
  const destination=(el:Element|null)=>{
    const lane=laneOf(el);
    return lane?.dataset.lane===active?.from?undefined:lane;
  };
  const finish=(el:Element|null)=>{
    const to=valid()?destination(el)?.dataset.lane:undefined;
    const id=active?.id;
    clear();
    if(id&&to)move(id,to);
  };

  // Narrow boards stack their lanes. Scroll the board in either direction
  // only while a dragged card is near a scrollable edge.
  const edge=()=>{
    if(root.scrollWidth<=root.clientWidth&&root.scrollHeight<=root.clientHeight)return;
    const {left,right,top,bottom}=root.getBoundingClientRect();
    if(y<top||y>bottom||x<left||x>right)return;
    if(y-top<32&&root.scrollTop>0)return {axis:'scrollTop',delta:-8} as const;
    if(bottom-y<32&&root.scrollTop+root.clientHeight<root.scrollHeight)return {axis:'scrollTop',delta:8} as const;
    if(x-left<32&&root.scrollLeft>0)return {axis:'scrollLeft',delta:-8} as const;
    if(right-x<32&&root.scrollLeft+root.clientWidth<root.scrollWidth)return {axis:'scrollLeft',delta:8} as const;
  };
  const scroll=()=>{
    frame=0;
    if(!valid())return;
    const step=edge();
    if(!step)return;
    const before=root[step.axis];
    root[step.axis]+=step.delta;
    if(root[step.axis]===before)return;
    paint(destination(doc.elementFromPoint(x,y)));
    frame=win.requestAnimationFrame(scroll);
  };
  const hover=(event:MouseEvent,el:Element|null)=>{
    paint(destination(el));
    x=event.clientX;y=event.clientY;
    if(!frame&&edge())frame=win.requestAnimationFrame(scroll);
  };

  root.addEventListener('dragstart',event=>{
    if(pointer!==undefined){event.preventDefault();return;}
    const item=source(event.target as Element);
    if(!item||item.card!==event.target)return;
    const signal=start(item);
    item.card.addEventListener('dragend',clear,{signal});
    item.card.setAttribute('data-dragging','');
    if(event.dataTransfer){
      token=Math.random().toString(36);
      event.dataTransfer.setData(transferType,token);
      event.dataTransfer.effectAllowed='move';
    }
  },{signal});
  root.addEventListener('dragover',event=>{
    if(pointer!==undefined||!valid())return;
    event.preventDefault();event.stopPropagation();
    hover(event,event.target as Element);
    if(event.dataTransfer)event.dataTransfer.dropEffect=highlight?'move':'none';
  },{signal});
  root.addEventListener('dragleave',event=>{
    if(!active||pointer!==undefined)return;
    if(event.relatedTarget instanceof win.Node&&root.contains(event.relatedTarget))return;
    paint();stopScroll();
  },{signal});
  root.addEventListener('drop',event=>{
    if(!active||pointer!==undefined)return;
    if(token&&event.dataTransfer?.getData(transferType)!==token){clear();return;}
    event.preventDefault();event.stopPropagation();
    finish(event.target as Element);
  },{signal});

  // Capture only the dedicated touch handle. Swiping other card content scrolls normally.
  root.addEventListener('pointerdown',event=>{
    if(active||!event.isPrimary||event.button!==0||!['touch','pen'].includes(event.pointerType))return;
    const grip=(event.target as Element).closest('[data-grip]');
    const item=grip&&source(grip);
    if(!item)return;
    event.preventDefault();
    const signal=start(item);
    pointer=event.pointerId;
    const {clientX,clientY}=event;
    // A tap should be a single native button click. Capturing at pointerdown
    // retargets it to the whole board. Transfer capture only for a real drag.
    root.addEventListener('pointermove',e=>{
      if(e.pointerId!==pointer||!valid())return;
      if(!item.card.hasAttribute('data-dragging')){
        if(Math.hypot(e.clientX-clientX,e.clientY-clientY)<6)return;
        root.setPointerCapture(pointer);
        item.card.setAttribute('data-dragging','');
      }
      hover(e,doc.elementFromPoint(e.clientX,e.clientY));
    },{signal});
    root.addEventListener('pointerup',e=>{
      if(e.pointerId!==pointer)return;
      const dragged=item.card.hasAttribute('data-dragging');
      finish(dragged?doc.elementFromPoint(e.clientX,e.clientY):null);
    },{signal});
    const cancel=(e:PointerEvent)=>{if(e.pointerId===pointer)clear();};
    root.addEventListener('pointercancel',cancel,{signal});
    root.addEventListener('lostpointercapture',e=>{if(e.target===root)cancel(e);},{signal});
  },{signal});

  root.addEventListener('keydown',event=>{
    if(!event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||event.isComposing||
        !['ArrowLeft','ArrowRight'].includes(event.key))return;
    const target=event.target as HTMLElement;
    if(target.closest('input,textarea,select,[contenteditable=true]'))return;
    const item=source(target);
    if(!item)return;
    event.preventDefault();event.stopPropagation();
    if(active||event.repeat)return;
    const list=Array.from(root.querySelectorAll<HTMLElement>(lanes)).filter(local);
    const to=list[list.indexOf(item.lane)+(event.key==='ArrowLeft'?-1:1)]?.dataset.lane;
    if(to&&to!==item.from)move(item.id,to);
  },{signal});
  return ()=>{scope.abort();clear();};
}
