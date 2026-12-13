import type {CanvasPoint,CanvasMode} from './map-canvas-state.ts';
import {mapLayout,type LayoutCard} from './map-layout.ts';

/** A folded view has its own automatic spacing. Only a user's movement delta
 * can enter the full layout. Never persist the temporary reflow coordinates. */
export function projectionOffsets(cards:LayoutCard[],visible:LayoutCard[],root:string,mode:CanvasMode){
  const offsets=new Map<string,CanvasPoint>();
  if(mode==='free'||visible.length===cards.length)return offsets;
  const all=mapLayout(cards,root,mode);
  for(const [id,p] of mapLayout(visible,root,mode)){
    const full=all.get(id)!;
    offsets.set(id,{x:p.x-full.x,y:p.y-full.y});
  }
  return offsets;
}
