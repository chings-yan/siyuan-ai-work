import {dayOffset} from '../todos/date.ts';
import {checkDay} from './calendar-schedule.ts';
import {periodLabel,type WorkPeriod} from './work-period.ts';

export type DragItem=
  | {kind:'period';period?:WorkPeriod;drop(next:WorkPeriod):void}
  | {kind:'plan'|'deadline';day?:string;endDay?:string;time?:string;endTime?:string;drop(day:string,through?:string):void};
type Grip='start'|'end'|undefined;
interface Gesture {
  pointer:number;x:number;button:HTMLElement;draw:boolean;track:HTMLElement;viewport:HTMLElement;
  item:DragItem;grip:Grip;anchor:number;dates:string[];controller:AbortController;
  ghost?:HTMLElement;label?:HTMLElement;highlight?:HTMLElement;last?:number;
}
const column=(x:number,b:DOMRect)=>Math.floor((x-b.left)*14/b.width);

// Moving a clipped bar uses the day under the pointer as its anchor. Its real
// endpoints may be outside the viewport, and one-sided dates stay one-sided.
export function movePeriod(period:WorkPeriod|undefined,grip:Grip,day:string,delta:number):WorkPeriod|undefined {
  const {start,end}=period??{};
  if(!start&&!end)return {start:day};
  if(!start)return {end:day};
  if(!end)return {start:day};
  const a=grip==='start'?day:grip==='end'?start:dayOffset(delta,start);
  const b=grip==='end'?day:grip==='start'?end:dayOffset(delta,end);
  if(a<=b&&checkDay(a)&&checkDay(b))return {start:a,end:b};
}

function target(a:Gesture,i:number){
  const item=a.item,day=a.dates[i];
  if(!day)return;
  // Draw only after crossing a day boundary. A tap in an empty cell
  // must not replace an existing schedule or create an empty task.
  const anchor=a.dates[a.anchor];
  if(a.draw&&(!anchor||day===anchor))return;
  const drawn=a.draw?{start:day<anchor?day:anchor,end:day>anchor?day:anchor}:undefined;
  if(item.kind==='period'){
    const value=drawn??movePeriod(item.period,a.grip,day,i-a.anchor);
    if(!value||value.start===item.period?.start&&value.end===item.period?.end)return;
    const from=value.start??value.end!,to=value.end??from;
    if(from>a.dates.at(-1)!||to<a.dates[0])return;
    return {label:periodLabel(value),drop:()=>item.drop(value),
      first:Math.max(0,a.dates.indexOf(from)),last:to>a.dates.at(-1)!?a.dates.length-1:a.dates.indexOf(to)};
  }
  if(item.kind==='plan'&&(drawn||item.day&&(a.grip||item.endDay))){
    const value=drawn??movePeriod({start:item.day,end:item.endDay??item.day},a.grip,day,i-a.anchor);
    if(!value?.start||!value.end)return;
    const {start,end}=value;
    if(start===item.day&&end===(item.endDay??item.day))return;
    const stamp=(d:string,clock?:string)=>d.slice(5).replace('-','/')+(clock?' '+clock:'');
    const label='计划 '+stamp(start,item.time)+(end!==start?' – '+stamp(end,item.endTime):item.endTime?'–'+item.endTime:'');
    return {label,first:Math.max(0,a.dates.indexOf(start)),last:end>a.dates.at(-1)!?a.dates.length-1:a.dates.indexOf(end),
      drop:()=>item.drop(start,end)};
  }
  if(day===item.day)return;
  const date=item.day&&day.slice(0,4)!==item.day.slice(0,4)?day:day.slice(5).replace('-','/');
  const label=(item.kind==='plan'?'计划 ':'截止 ')+date+(item.time?' '+item.time+(item.endTime?'–'+item.endTime:''):'');
  return {label,first:i,last:i,drop:()=>item.drop(day)};
}

// The host owns one delegated listener. Other listeners and the optional edge
// scroll timer live only between pointerdown and cancellation / release.
export class TimelineDrag {
  private active?:Gesture;
  private moved=false;
  private timer?:number;
  private edge=0;
  private pointerX=0;
  private pointerY=0;
  constructor(private root:HTMLElement,private dates:()=>string[],private pick:(button:HTMLElement)=>DragItem|undefined){
    root.addEventListener('pointerdown',this.down);
  }
  ignore(e:MouseEvent){return this.moved&&e.detail>0;}
  private down=(event:PointerEvent)=>{
    if(event.button!==0||this.active)return;
    this.moved=false;
    const el=event.target as Element;
    const button=el.closest<HTMLElement>('button,[data-time-draw]');
    if(!button||!button.matches('[data-time-drag]:enabled,[data-time-draw]'))return;
    const draw=button.hasAttribute('data-time-draw');
    const item=this.pick(button),track=button.closest<HTMLElement>('.sac-time-track'),viewport=button.closest<HTMLElement>('.sac-time-window');
    if(!item||!track||!viewport)return;
    // In narrow layouts a swipe in an empty lane scrolls to the next days.
    // Handles and the task/date controls remain available for touch input.
    if(draw&&event.pointerType==='touch'&&viewport.scrollWidth>viewport.clientWidth)return;
    const box=track.getBoundingClientRect();
    if(!box.width)return;
    const doc=this.root.ownerDocument,win=doc.defaultView!;
    const controller=new win.AbortController(),opt={signal:controller.signal,capture:true};
    const grip=el.getAttribute('data-time-grip');
    this.active={controller,pointer:event.pointerId,x:event.clientX,button,draw,track,viewport,item,
      dates:this.dates(),grip:grip==='start'||grip==='end'?grip:undefined,anchor:column(event.clientX,box)};
    doc.addEventListener('pointermove',this.move,opt);
    doc.addEventListener('pointerup',this.up,opt);
    doc.addEventListener('pointercancel',this.lost,opt);
    button.addEventListener('lostpointercapture',this.lost,opt);
    doc.addEventListener('keydown',this.key,opt);
    win.addEventListener('blur',this.cancel,{signal:controller.signal});
    // Synthetic events and pointers released during pointerdown have no capture.
    try{button.setPointerCapture?.(event.pointerId);}catch{}
  };
  private key=(event:KeyboardEvent)=>{
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();this.cancel();}
  };
  private lost=(event:PointerEvent)=>{if(event.pointerId===this.active?.pointer)this.cancel();};
  private move=(event:PointerEvent)=>{
    const a=this.active;
    if(!a||event.pointerId!==a.pointer)return;
    if(!this.moved){
      if(Math.abs(event.clientX-a.x)<5)return;
      this.moved=true;
      a.button.setAttribute('data-dragging','');
      a.ghost=this.root.ownerDocument.createElement('div');a.ghost.className='sac-time-ghost';
      a.label=this.root.ownerDocument.createElement('div');a.label.className='sac-time-preview';
    }
    event.preventDefault();
    this.pointerX=event.clientX;this.pointerY=event.clientY;
    this.preview(a);
  };
  private position(a:Gesture,x:number,y?:number){
    const {viewport,track}=a;
    const board=viewport.getBoundingClientRect(),box=track.getBoundingClientRect();
    const left=box.left+viewport.scrollLeft,right=board.left+viewport.clientWidth;
    const outside=y!==undefined&&(y<board.top||y>board.bottom);
    return {box,left,right,index:outside||x<left||x>=right?-1:column(x,box)};
  }
  private preview(a:Gesture){
    if(!a.button.isConnected){this.cancel();return;}
    const x=this.pointerX,{box,index,left,right}=this.position(a,x,this.pointerY);
    this.scroll(a,index<0?0:x>right-16?1:x<left+16?-1:0);
    if(index===a.last)return;
    a.last=index;
    const value=target(a,index),ghost=a.ghost!,label=a.label!;
    a.highlight?.removeAttribute('data-time-hover');
    if(!value){ghost.remove();label.remove();return;}
    a.highlight=a.viewport.querySelector<HTMLElement>('.sac-time-axis .sac-time-track')?.children[index] as HTMLElement|undefined;
    a.highlight?.setAttribute('data-time-hover','');
    ghost.style.gridColumn=(value.first+1)+'/'+(value.last+2);
    label.textContent=value.label;
    // Offset the label away from the sticky names and right edge, using only
    // the visible width. No text measurement or second layout pass.
    const center=Math.min(right,Math.max(left,box.left+(index+.5)*box.width/14));
    label.style.maxWidth=(right-left)+'px';
    label.style.left=(center-box.left)+'px';
    label.style.transform='translateX('+(-100*(center-left)/(right-left))+'%)';
    if(!ghost.isConnected)a.track.append(ghost,label);
  }
  private scroll(a:Gesture,edge:number){
    if(edge===this.edge)return;
    this.stop();
    if(!edge)return;
    this.edge=edge;
    const win=this.root.ownerDocument.defaultView!;
    const step=()=>{
      if(a!==this.active)return;
      const x=a.viewport.scrollLeft;
      a.viewport.scrollLeft+=edge*8;
      if(a.viewport.scrollLeft===x){this.stop();return;}
      this.preview(a);
      if(this.edge===edge)this.timer=win.setTimeout(step,32);
    };
    this.timer=win.setTimeout(step,350);
  }
  private stop(){
    if(this.timer!==undefined)this.root.ownerDocument.defaultView?.clearTimeout(this.timer);
    this.timer=undefined;this.edge=0;
  }
  private up=(event:PointerEvent)=>{
    const a=this.active;
    if(!a||event.pointerId!==a.pointer)return;
    const result=this.moved&&a.button.isConnected?target(a,this.position(a,event.clientX,event.clientY).index):undefined;
    this.cancel();
    result?.drop();
  };
  cancel=()=>{
    const a=this.active;
    if(!a)return;
    this.active=undefined;
    this.stop();
    a.controller.abort();
    a.ghost?.remove();a.label?.remove();a.highlight?.removeAttribute('data-time-hover');
    a.button.removeAttribute('data-dragging');
    if(a.button.hasPointerCapture?.(a.pointer))a.button.releasePointerCapture(a.pointer);
  };
  dispose(){this.cancel();this.root.removeEventListener('pointerdown',this.down);}
}
