// Electron's draggable title bar and native buttons win hit testing even
// over top-layer DOM. Measure the host window in its own CSS pixels.
function chromeElements(doc:Document){
  return [doc.getElementById('toolbar')??doc.querySelector<HTMLElement>('body > .toolbar'),
    doc.getElementById('windowControls')].filter((bar):bar is HTMLElement=>!!bar);
}

export function toolbarBottom(doc:Document){
  const win=doc.defaultView;
  if(!win)return 0;
  let top=0;
  for(const bar of chromeElements(doc)){
    const box=bar.getBoundingClientRect();
    if(box.width&&box.height&&box.bottom<win.innerHeight&&win.getComputedStyle(bar).visibility==='visible')
      top=Math.max(top,Math.ceil(box.bottom));
  }
  return top;
}

// Bind only for the lifetime of an open popup. A window resize matters
// even without a toolbar, since the larger side of the field can change.
export function watchToolbar(doc:Document,update:(top:number)=>void){
  const win=doc.defaultView;
  const measure=()=>update(toolbarBottom(doc));
  measure();
  if(!win)return ()=>{};
  const bars=chromeElements(doc);
  const observer=bars.length&&win.ResizeObserver?new win.ResizeObserver(measure):undefined;
  for(const bar of bars)observer?.observe(bar);
  win.addEventListener('resize',measure);
  return ()=>{observer?.disconnect();win.removeEventListener('resize',measure);};
}

// A dialog backdrop is retargeted to the dialog itself. Let the form scroll
// normally but never send backdrop wheel motion to the underlying host.
export function watchDialog(dialog:HTMLDialogElement,property='--sac-safe-top'){
  const unwatch=watchToolbar(dialog.ownerDocument,top=>dialog.style.setProperty(property,top+'px'));
  const wheel=(e:WheelEvent)=>{
    if(e.ctrlKey)return;
    e.stopPropagation();
    if(e.target!==dialog)return;
    const b=dialog.getBoundingClientRect();
    if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)e.preventDefault();
  };
  dialog.addEventListener('wheel',wheel,{passive:false});
  return ()=>{unwatch();dialog.removeEventListener('wheel',wheel);};
}

// Project dialogs live inside a replaceable page. A parent refresh can
// remove the entire subtree without firing a native dialog close event.
export function showProjectDialog(dialog:HTMLDialogElement){
  const release=watchDialog(dialog);
  const win=dialog.ownerDocument.defaultView!;
  const observer=new win.MutationObserver(()=>{
    if(!dialog.isConnected||!dialog.open){observer.disconnect();release();}
  });
  observer.observe(dialog,{attributes:true,attributeFilter:['open']});
  for(let node=dialog.parentElement;node;node=node.parentElement)observer.observe(node,{childList:true});
  if(dialog.showModal)dialog.showModal();else dialog.open=true;
}
