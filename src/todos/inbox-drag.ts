// An inbox row is only movable within its own live workbench. Do not
// deserialize task IDs from drops coming from SiYuan or other windows.
export function bindInboxDrag(panel:HTMLElement,desk:HTMLElement,signal:AbortSignal,
    ready:()=>boolean,assign:(source:HTMLElement,workId:string)=>void){
  let source:HTMLElement|undefined,over:HTMLElement|undefined;
  const highlight=(target?:HTMLElement)=>{
    if(target===over)return;
    over?.removeAttribute('data-inbox-over');
    over=target;
    target?.setAttribute('data-inbox-over','');
  };
  const clear=()=>{
    if(!source)return;
    highlight();
    source.removeAttribute('data-dragging');
    source=undefined;
    desk.removeAttribute('data-drag-inbox');
  };
  const targetOf=(e:DragEvent)=>{
    if(!source||!panel.contains(source)||!ready())return;
    const target=(e.target as HTMLElement).closest<HTMLElement>('[data-inbox-projects] [data-inbox-project]');
    if(target&&desk.contains(target)&&!target.matches(':disabled'))return target;
  };
  panel.addEventListener('dragstart',e=>{
    const row=(e.target as HTMLElement).closest<HTMLElement>('[data-inbox-drag]');
    if(!row)return;
    if(!ready()||!e.dataTransfer){e.preventDefault();return;}
    e.stopPropagation();
    clear();
    source=row;
    e.dataTransfer.effectAllowed='move';
    e.dataTransfer.setData('application/x-siyuan-inbox-task','move');
    const title=row.querySelector<HTMLElement>('span');
    if(title)e.dataTransfer.setDragImage?.(title,12,10);
    row.setAttribute('data-dragging','');
    desk.setAttribute('data-drag-inbox','');
  },{signal});
  desk.addEventListener('dragover',e=>{
    if(!source)return;
    const target=targetOf(e);
    highlight(target);
    if(!target)return;
    e.preventDefault();e.stopPropagation();
    if(e.dataTransfer)e.dataTransfer.dropEffect='move';
  },{signal});
  desk.addEventListener('dragleave',e=>{
    if(over&&over.contains(e.target as Node)&&!over.contains(e.relatedTarget as Node|null))highlight();
  },{signal});
  desk.addEventListener('drop',e=>{
    const row=source,target=targetOf(e);
    clear();
    if(!row||!target?.dataset.workId)return;
    e.preventDefault();e.stopPropagation();
    assign(row,target.dataset.workId);
  },{signal});
  desk.addEventListener('dragend',clear,{signal});
  desk.addEventListener('keydown',e=>{if(e.key==='Escape')clear();},{signal});
  signal.addEventListener('abort',clear,{once:true});
  return clear;
}
