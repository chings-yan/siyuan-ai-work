import type {ReaderHeading} from './contracts.ts';
import type {ReaderScrollAnchor} from './ui-state.ts';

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
