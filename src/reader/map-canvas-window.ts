import type {CanvasPoint} from './map-canvas-state.ts';

export const CARD_WIDTH=296;
// Even a chapter map with a few dozen nodes can span many screen heights.
export const VIRTUAL_THRESHOLD=32;
type Box=CanvasPoint&{height:number};
type Rect={left:number;right:number;top:number;bottom:number};

/** Positions stay in world coordinates even when no element is mounted.
 * Use a guard inside the overscan area so a wheel tick is normally just a transform. */
export class CanvasWindow {
  private bounds?:Rect;
  private lastScale=1;
  invalidate(){this.bounds=undefined;}
  update(view:CanvasPoint&{scale:number},size:{width:number;height:number}){
    const {scale}=view, left=-view.x/scale,top=-view.y/scale;
    const right=left+size.width/scale,bottom=top+size.height/scale;
    const guard=48/scale,previous=this.bounds;
    // Shrink the mounted set again when leaving overview at the same center.
    if(previous&&scale<this.lastScale*1.5&&left>=previous.left+guard&&top>=previous.top+guard&&
       right<=previous.right-guard&&bottom<=previous.bottom-guard)return false;
    this.lastScale=scale;
    const margin=176/scale;
    this.bounds={left:left-margin,right:right+margin,top:top-margin,bottom:bottom+margin};
    return true;
  }
  // A connector can cross the viewport with both endpoints outside. All
  // control points lie inside the two cards' bounds plus the minimum bend.
  crosses(a:Box,b:Box,structure=false){
    const area=this.bounds;
    if(!area)return true;
    // In horizontal layout the user can drag a child behind the parent:
    // the Bézier handles then protrude beyond both cards.
    const bleed=structure?Math.max(44,(a.x+CARD_WIDTH-b.x)/2):44;
    return Math.min(a.x,b.x)-bleed<=area.right&&Math.max(a.x,b.x)+CARD_WIDTH+bleed>=area.left&&
      Math.min(a.y,b.y)-32<=area.bottom&&Math.max(a.y+a.height,b.y+b.height)+32>=area.top;
  }
  includes(box:Box){
    const b=this.bounds;
    return !b||box.x+CARD_WIDTH>=b.left&&box.x<=b.right&&box.y+box.height>=b.top&&box.y<=b.bottom;
  }
}

/** Measure wrapped text using the real card CSS, without building a button,
 * header, SVG and port for every off-screen card. A real card of each kind
 * supplies the non-text height. Do all reads before removing the probe. */
export function measureCardBodies<T extends {height:number}>(world:HTMLElement,groups:Map<HTMLElement,Map<T,string>>){
  if(!groups.size)return;
  const doc=world.ownerDocument,probe=doc.createElement('article');
  probe.className='reader-canvas-card';probe.style.visibility='hidden';
  const bodies=new Map<T,HTMLElement>();
  for(const group of groups.values())for(const [card,text] of group){
    const body=doc.createElement('div');
    body.className='reader-canvas-card-text';body.textContent=text;
    bodies.set(card,body);probe.append(body);
  }
  world.append(probe);
  try{
    for(const [sample,group] of groups){
      const extra=sample.getBoundingClientRect().height-sample.querySelector('.reader-canvas-card-text')!.getBoundingClientRect().height;
      for(const card of group.keys()){
        const h=Math.round(extra+bodies.get(card)!.getBoundingClientRect().height);
        if(h>0)card.height=h;
      }
    }
  }finally{probe.remove();}
}
