import type {GraphEdge} from './project-graph-data.ts';

type Point={x:number;y:number;side:number};
type Drag={id:number;pin:HTMLElement;from:string;x:number;y:number;moving:boolean;target?:HTMLElement};
const pinId=(el:Element)=>el.closest<HTMLElement>('[data-graph-node]')?.dataset.graphNode;

// End at the edge of the pin. All curves stay within the gap between cards
// (or the right gutter when the layout collapses to a single column).
function curve(a:Point,b:Point,dependency:boolean,lane:number){
  const x=a.x+a.side*8,end=b.x+b.side*9;
  const reach=a.side===b.side?24+(lane%4)*8:Math.abs(end-x)*.48;
  const bend=a.side===b.side?Math.min(22,Math.abs(b.y-a.y)*.12):0;
  const dy=bend*Math.sign(b.y-a.y);
  const d='M'+x+' '+a.y+' C'+(x+a.side*reach)+' '+(a.y+dy)+' '+(end+b.side*reach)+' '+(b.y-dy)+' '+end+' '+b.y;
  const tip='M'+(end+b.side*7)+' '+(b.y-4)+' L'+end+' '+b.y+' l'+(b.side*7)+' 4';
  return '<path class="'+(dependency?'sac-graph-arrow':'sac-graph-link')+'" d="'+d+(dependency?tip:'')+'"/>';
}

export class GraphWires{
  private observer?:ResizeObserver;
  private drag?:Drag;
  private ignoreClick=false;
  private points=new Map<string,Point>();
  private svg:SVGSVGElement;
  constructor(private board:HTMLElement,edges:GraphEdge[],private connect:(from:string,to:string)=>void){
    this.svg=board.querySelector('svg')!;
    const paint=()=>{
      const frame=board.getBoundingClientRect(),paths:string[]=[];
      for(const pin of board.querySelectorAll<HTMLElement>('[data-graph-pin]')){
        const box=pin.getBoundingClientRect(),card=pin.parentElement!.getBoundingClientRect();
        this.points.set(pinId(pin)!,{x:box.left+box.width/2-frame.left,y:box.top+box.height/2-frame.top,side:box.left<card.left?-1:1});
      }
      for(const edge of edges){
        const a=this.points.get(edge.from),b=this.points.get(edge.to);
        if(a&&b)paths.push(curve(a,b,edge.kind==='dependency',paths.length));
      }
      this.svg.innerHTML=paths.join('')+'<path class="sac-graph-guide"/>';
    };
    const Observer=board.ownerDocument.defaultView?.ResizeObserver;
    if(Observer){
      this.observer=new Observer(paint);
      this.observer.observe(board);
    }
    paint();
    board.onpointerdown=e=>{
      this.ignoreClick=false;
      const pin=(e.target as Element).closest<HTMLElement>('[data-graph-pin]');
      if(!pin||this.drag||e.button!==0||!e.isPrimary)return;
      pin.setPointerCapture(e.pointerId);
      this.drag={id:e.pointerId,pin,from:pinId(pin)!,x:e.clientX,y:e.clientY,moving:false};
    };
    board.onpointermove=e=>{
      const d=this.drag;
      if(!d||e.pointerId!==d.id||!d.moving&&Math.hypot(d.x-e.clientX,d.y-e.clientY)<5)return;
      d.moving=true;
      const at=this.at(e);
      if(at!==d.target){
        d.target?.removeAttribute('data-drop');
        d.target=at;
        at?.setAttribute('data-drop','');
      }
      const p=this.points.get(d.from)!,r=board.getBoundingClientRect();
      this.svg.querySelector('.sac-graph-guide')?.setAttribute('d','M'+p.x+' '+p.y+' L'+(e.clientX-r.left)+' '+(e.clientY-r.top));
    };
    board.onpointerup=e=>{
      const d=this.drag;
      if(!d||d.id!==e.pointerId)return;
      const to=this.at(e)?.dataset.graphNode;
      this.cancel();
      if(d.moving&&to)this.connect(d.from,to);
    };
    board.onlostpointercapture=board.onpointercancel=e=>{
      if(this.drag?.id===e.pointerId)this.cancel();
    };
    board.onclick=e=>{
      if(this.ignoreClick&&e.detail){e.preventDefault();e.stopPropagation();}
      this.ignoreClick=false;
    };
  }
  private at(e:PointerEvent){
    const el=this.board.ownerDocument.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>('[data-graph-node]');
    if(el&&this.board.contains(el)&&el.dataset.graphNode!==this.drag?.from)return el;
  }
  cancel(){
    const d=this.drag;
    if(!d)return;
    this.drag=undefined;
    this.ignoreClick=d.moving;
    if(d.pin.hasPointerCapture(d.id))d.pin.releasePointerCapture(d.id);
    d.target?.removeAttribute('data-drop');
    this.svg.querySelector('.sac-graph-guide')?.removeAttribute('d');
  }
  dispose(){
    this.cancel();
    this.observer?.disconnect();
    const board=this.board;
    board.onpointerdown=board.onpointermove=board.onpointerup=board.onpointercancel=board.onlostpointercapture=board.onclick=null;
  }
}
