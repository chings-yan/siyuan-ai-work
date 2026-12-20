import {CanvasFrame} from './map-canvas-frame.ts';
import type {CanvasPoint} from './map-canvas-state.ts';

type View=CanvasPoint&{scale:number};
interface Box extends CanvasPoint {id:string;height:number;personal:boolean;selected:boolean}
interface Projection {x:number;y:number;scale:number}
const W=180,H=112,CARD=296;
/** A local navigator. Its gestures change only the viewport, never map content. */
export class CanvasNavigator {
  readonly element:SVGSVGElement;
  private view:View={x:0,y:0,scale:1};private width=1;private height=1;private readonly boxes=new Map<string,Box>();
  private readonly markers=new Map<string,SVGRectElement>();
  private readonly layer:SVGGElement;
  private readonly frame:SVGRectElement;
  private readonly motion:CanvasFrame;
  private projection:Projection={x:0,y:0,scale:1};
  private drag?:{id:number;view:View;projection:Projection};
  private bounds?:{left:number;top:number;right:number;bottom:number};
  clear(){
    this.layer.replaceChildren();this.markers.clear();this.boxes.clear();this.bounds=undefined;
  }
  private open=false;private disposed=false;
  constructor(host:HTMLElement,private readonly move:(view:View)=>void,private readonly commit:()=>void){
    this.motion=new CanvasFrame(host.ownerDocument.defaultView);
    const svg=host.ownerDocument.createElementNS('http://www.w3.org/2000/svg','svg');this.element=svg;
    this.layer=host.ownerDocument.createElementNS('http://www.w3.org/2000/svg','g');
    this.frame=host.ownerDocument.createElementNS('http://www.w3.org/2000/svg','rect');
    this.frame.setAttribute('rx','1');this.frame.classList.add('reader-canvas-nav-view');
    svg.append(this.layer,this.frame);
    svg.classList.add('reader-canvas-navigator');svg.setAttribute('viewBox',`0 0 ${W} ${H}`);svg.setAttribute('tabindex','0');
    svg.setAttribute('role','group');svg.setAttribute('aria-label','画布小地图，点击或拖动定位，方向键移动视野');svg.style.display='none';host.append(svg);
    svg.addEventListener('pointerdown',e=>{if(this.disposed||e.button!==0||this.drag)return;e.stopPropagation();e.preventDefault();svg.focus();
      this.drag={id:e.pointerId,view:{...this.view},projection:{...this.projection}};svg.setPointerCapture?.(e.pointerId);this.jump(e);
    });
    svg.addEventListener('pointermove',e=>{if(this.drag?.id!==e.pointerId)return;e.stopPropagation();this.motion.schedule(()=>this.jump(e));});
    svg.addEventListener('pointerup',e=>{if(this.drag?.id!==e.pointerId)return;e.stopPropagation();this.motion.flush();this.finish();this.commit();});
    svg.addEventListener('pointercancel',()=>this.cancel());svg.addEventListener('lostpointercapture',()=>this.cancel());
    svg.addEventListener('keydown',e=>{if(this.disposed)return;e.stopPropagation();if(e.key==='Escape'){this.cancel();return;}
      if(e.isComposing||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();
      const next={...this.view};next.x+=(e.key==='ArrowLeft'?80:e.key==='ArrowRight'?-80:0);next.y+=(e.key==='ArrowUp'?80:e.key==='ArrowDown'?-80:0);this.move(next);this.commit();
    });
    for(const name of ['click','dblclick','wheel'])svg.addEventListener(name,e=>{e.stopPropagation();if(name==='wheel')e.preventDefault();},{passive:false});
  }
  get visible(){return this.open&&!this.disposed;}
  toggle(){
    if(this.disposed)return false;
    this.open=!this.open;this.element.style.display=this.open?'block':'none';
    if(!this.open){this.cancel();this.clear();}
    return this.open;
  }
  /** The host sends the full graph on open, then only changed cards.
   * Project the group once rather than rewriting every rectangle on pan. */
  update(boxes:Box[],view:View,width:number,height:number,dragging=false){
    if(!this.visible)return;
    // Compare with the last painted marker, so even slow motion accumulates.
    // Pointer up or cancellation always commits the exact position.
    if(dragging&&boxes.every(box=>{
      const last=this.boxes.get(box.id);
      return last&&Math.max(Math.abs(box.x-last.x),Math.abs(box.y-last.y))*this.projection.scale<.5;
    }))return;
    this.view={...view};this.width=width;this.height=height;
    for(const box of boxes){
      const old=this.boxes.get(box.id);
      if(!old||old.x!==box.x||old.y!==box.y||old.height!==box.height)this.bounds=undefined;
      let marker=this.markers.get(box.id);
      if(!marker){
        marker=this.element.ownerDocument.createElementNS('http://www.w3.org/2000/svg','rect');
        marker.classList.add('reader-canvas-nav-card');marker.setAttribute('width',String(CARD));
        marker.setAttribute('vector-effect','non-scaling-stroke');
        this.layer.append(marker);this.markers.set(box.id,marker);
      }
      if(old?.x!==box.x)marker.setAttribute('x',String(box.x));
      if(old?.y!==box.y)marker.setAttribute('y',String(box.y));
      if(old?.height!==box.height)marker.setAttribute('height',String(box.height));
      if(old?.personal!==box.personal)marker.classList.toggle('reader-canvas-nav-note',box.personal);
      if(old?.selected!==box.selected)marker.classList.toggle('reader-canvas-nav-selected',box.selected);
      this.boxes.set(box.id,box);
    }
    this.paint();
  }
  private paint(){
    const view=this.view;
    let left=-view.x/view.scale,top=-view.y/view.scale,right=(this.width-view.x)/view.scale,bottom=(this.height-view.y)/view.scale;
    if(!this.bounds){
      const bounds={left:Infinity,top:Infinity,right:-Infinity,bottom:-Infinity};
      for(const c of this.boxes.values()){
        bounds.left=Math.min(bounds.left,c.x-40);bounds.top=Math.min(bounds.top,c.y-40);
        bounds.right=Math.max(bounds.right,c.x+CARD+40);bounds.bottom=Math.max(bounds.bottom,c.y+c.height+40);
      }
      this.bounds=bounds;
    }
    left=Math.min(left,this.bounds.left);top=Math.min(top,this.bounds.top);
    right=Math.max(right,this.bounds.right);bottom=Math.max(bottom,this.bounds.bottom);
    const scale=Math.min((W-16)/Math.max(1,right-left),(H-16)/Math.max(1,bottom-top));
    const p=this.drag?.projection??{scale,x:(W-(right-left)*scale)/2-left*scale,y:(H-(bottom-top)*scale)/2-top*scale};
    if(!this.layer.hasAttribute('transform')||this.projection.x!==p.x||this.projection.y!==p.y||this.projection.scale!==p.scale)
      this.layer.setAttribute('transform',`translate(${p.x} ${p.y}) scale(${p.scale})`);
    this.projection=p;
    this.setFrame('x',p.x-view.x*p.scale/view.scale);
    this.setFrame('y',p.y-view.y*p.scale/view.scale);
    this.setFrame('width',Math.max(1,this.width*p.scale/view.scale));
    this.setFrame('height',Math.max(1,this.height*p.scale/view.scale));
  }
  private setFrame(key:string,value:number){
    const text=String(value);
    if(this.frame.getAttribute(key)!==text)this.frame.setAttribute(key,text);
  }
  private jump(e:PointerEvent){const rect=this.element.getBoundingClientRect(),p=this.drag!.projection;if(!rect.width||!rect.height)return;
    const x=((e.clientX-rect.left)*W/rect.width-p.x)/p.scale,y=((e.clientY-rect.top)*H/rect.height-p.y)/p.scale;
    this.move({x:this.width/2-x*this.view.scale,y:this.height/2-y*this.view.scale,scale:this.view.scale});
  }
  private finish(){this.motion.cancel();const id=this.drag?.id;this.drag=undefined;if(id!==undefined&&this.element.hasPointerCapture?.(id))this.element.releasePointerCapture(id);if(this.open)this.paint();}
  cancel(){if(!this.drag)return;const view=this.drag.view;this.finish();this.move(view);}
  dispose(){this.cancel();this.disposed=true;this.clear();this.element.remove();}
}
