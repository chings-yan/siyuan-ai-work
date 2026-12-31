import type {ReaderHeading} from './contracts.ts';
import type {ReaderScrollAnchor} from './ui-state.ts';

export function sameReadingAnchor(a:ReaderScrollAnchor,b:ReaderScrollAnchor){
  return a.blockId===b.blockId&&a.offset===b.offset&&a.scrollTop===b.scrollTop;
}

// SiYuan can restore an editor while the tab is hidden or still narrow.
// Keep the paragraph and offset through reflow, but never override a newer
// scroll. Store only coordinates, never a reference to a recycled block.
export function restoreReadingAnchor(scroller:HTMLElement,anchor:ReaderScrollAnchor,reflow=false):ReaderScrollAnchor|undefined {
  if(reflow){
    if(!scroller.clientHeight||!scroller.clientWidth)return anchor;
    if(Math.abs(scroller.scrollTop-anchor.scrollTop)>1)return;
  }
  const block=anchor.blockId?scroller.querySelector<HTMLElement>(`[data-node-id="${anchor.blockId}"]`):null;
  if(!block){
    if(!reflow)scroller.scrollTop=anchor.scrollTop;
    return;
  }
  const delta=block.getBoundingClientRect().top-scroller.getBoundingClientRect().top-anchor.offset;
  if(Math.abs(delta)>0.5)scroller.scrollTop+=delta;
  return anchor.scrollTop===scroller.scrollTop?anchor:{...anchor,scrollTop:scroller.scrollTop};
}

// Search the normal vertical flow only. A list, quote or superblock belongs to
// its outer block for restoration. A partial load may have no visible heading.
function anchorBlock(scroller:HTMLElement,top:number){
  const body=scroller.querySelector<HTMLElement>(':scope > .protyle-wysiwyg');
  if(body&&body.childElementCount>24){
    const items=body.children;
    let lo=0,hi=items.length;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      const box=items[mid].getBoundingClientRect();
      if(!box.height)break;
      if(box.bottom<=top)lo=mid+1;else hi=mid;
    }
    const node=items[lo] as HTMLElement|undefined;
    if(lo===hi&&node?.dataset.nodeId&&node.getBoundingClientRect().bottom>top&&
      (!lo||items[lo-1].getBoundingClientRect().bottom<=top))return node;
  }
  for(const el of scroller.querySelectorAll<HTMLElement>('[data-node-id]')){
    if(el.getBoundingClientRect().bottom>top)return el;
  }
}
export function readingAnchor(scroller:HTMLElement):{anchor:ReaderScrollAnchor;node?:HTMLElement;top:number}{
  const top=scroller.getBoundingClientRect().top,node=anchorBlock(scroller,top);
  // Only the native start-of-document markers prove that scrollTop=0
  // means the beginning. A virtualized middle page can also start at zero.
  if(node&&node===node.parentElement?.firstElementChild&&node.parentElement?.classList.contains('protyle-wysiwyg')&&
     scroller.scrollTop===0&&(node.dataset.nodeIndex==='0'||node.dataset.eof==='1')){
    return {top,node,anchor:{blockId:null,offset:0,scrollTop:0}};
  }
  return {top,node,anchor:{blockId:node?.dataset.nodeId??null,offset:node?node.getBoundingClientRect().top-top:0,scrollTop:Math.max(0,scroller.scrollTop)}};
}

const selector='[data-type="NodeHeading"][data-node-id]';
export function visibleChapter(scroller:HTMLElement,point:ReturnType<typeof readingAnchor>,headings:Map<string,ReaderHeading>){
  const line=point.top+Math.min(48,scroller.clientHeight*.12);
  const body=point.node?.parentElement;
  if(body?.classList.contains('protyle-wysiwyg')&&body.parentElement===scroller){
    // Only measure the small region ahead of the anchor and the nearest
    // preceding verified heading. A preceding chapter can be off the page.
    let item:Element|null=point.node!;
    for(let i=0;i<12&&item.nextElementSibling;i++){
      const next:Element=item.nextElementSibling;
      if(next.getBoundingClientRect().top>line)break;
      item=next;
    }
    for(let i=0;item&&i<32;i++){
      if(item.matches(selector)){
        const h=headings.get(item.getAttribute('data-node-id')!);
        if(h){const rect=item.getBoundingClientRect();if(rect.height&&rect.top<=line)return h;}
      }
      if(item.getAttribute('data-type')!=='NodeParagraph'&&item.querySelector(selector))break;
      item=item.previousElementSibling;
    }
    if(!item)return;
  }
  let result:ReaderHeading|undefined;
  for(const el of scroller.querySelectorAll<HTMLElement>(selector)){
    const heading=headings.get(el.dataset.nodeId!);if(!heading)continue;
    const rect=el.getBoundingClientRect();
    if(!rect.height)continue;
    if(rect.top>line)break;
    result=heading;
  }
  return result;
}

// Session-only hint for Protyle's dynamic scroll API. Keep no text, DOM or
// ownership decisions. An absent hint uses the normal context load.
type ReadingWindow={anchor:string;startId:string;endId:string};
const windows=new WeakMap<object,Map<string,ReadingWindow>>();
const valid=(id?:string):id is string=>!!id&&/^\d{14}-[a-z0-9]{7}$/.test(id);
export function rememberReadingWindow(owner:object,root:string,node:HTMLElement){
  const body=node.parentElement,anchor=node.dataset.nodeId;
  if(!body?.classList.contains('protyle-wysiwyg')||body.childElementCount<24||!valid(anchor))return;
  let first:Element=node,last:Element=node;
  for(let i=0;i<8&&first.previousElementSibling;i++)first=first.previousElementSibling;
  for(let i=0;i<24&&last.nextElementSibling;i++)last=last.nextElementSibling;
  const startId=(first as HTMLElement).dataset.nodeId,endId=(last as HTMLElement).dataset.nodeId;
  if(!valid(startId)||!valid(endId)||startId===endId)return;
  let recent=windows.get(owner);
  if(!recent){recent=new Map();windows.set(owner,recent);}
  recent.delete(root);recent.set(root,{anchor,startId,endId});
  if(recent.size>24)recent.delete(recent.keys().next().value!);
}
export function takeReadingWindow(owner:object,root:string,anchor:string){
  const recent=windows.get(owner),hint=recent?.get(root);
  if(!recent||hint?.anchor!==anchor)return;
  recent.delete(root);
  return {rootId:root,startId:hint.startId,endId:hint.endId,scrollTop:0};
}
