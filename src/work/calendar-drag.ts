import {clockRange,fromMeta,moveTo,selectTime,snap,stretch,type Slot,type ScheduleRow} from './calendar-schedule.ts';

interface Gesture {
  id:number;x:number;y:number;source:HTMLElement;row?:ScheduleRow;original?:Slot;
  offset:number;mode:'create'|'move'|'start'|'end';begin:number;dragging:boolean;
}
type Target={slot:Slot;zone:HTMLElement};
const point=(zone:HTMLElement,y:number)=>{
  const b=zone.getBoundingClientRect();
  return (y-b.top)*1440/b.height;
};
const zones='[data-slot],[data-allday],[data-month-day]';

// One pointer capture per gesture. No per-event listeners or persistence on move.
export class CalendarDrag {
  private readonly pointerEvents=['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture'] as const;
  private readonly onPointer=(e:PointerEvent)=>{
    if(e.type==='pointerdown')this.start(e);
    else if(e.type==='pointermove')this.move(e);
    else if(e.type==='pointerup')this.finish(e);
    else if(e.pointerId===this.active?.id)this.cancel();
  };
  private active?:Gesture;
  private ghost?:HTMLElement;
  private highlight?:HTMLElement;
  private ignoreClick=false;
  private scrollTimer?:number;
  private edge?:{dx:number;dy:number;event:PointerEvent};
  constructor(private root:HTMLElement,private lookup:(id:string,source:HTMLElement)=>ScheduleRow|undefined,
      private drop:(slot:Slot,row?:ScheduleRow)=>void){
    for(const event of this.pointerEvents)root.addEventListener(event,this.onPointer);
  }
  ignore(e:MouseEvent){return e.detail>0&&this.ignoreClick;}
  private start(e:PointerEvent){
    if(e.button!==0||this.active)return;
    this.ignoreClick=false;
    const target=e.target as HTMLElement;
    const source=target.closest<HTMLElement>('[data-event],[data-agenda-source],[data-slot]');
    if(!source||source.closest('.plan-overlay')||this.root.getAttribute('aria-busy')==='true')return;
    const id=source.dataset.event??source.dataset.agendaSource;
    const row=id?this.lookup(id,source):undefined;
    if(!row&&!source.dataset.slot)return;
    const original=row?.meta?.due?fromMeta(row.meta):undefined;
    const zone=source.closest<HTMLElement>('[data-slot]');
    const begin=zone?point(zone,e.clientY):0;
    const mode=!row?'create':target.hasAttribute('data-resize')?'end':target.hasAttribute('data-resize-start')?'start':'move';
    this.active={id:e.pointerId,x:e.clientX,y:e.clientY,mode,source,row,original,begin,dragging:false,
      offset:zone&&original?.start!==undefined?begin-original.start:0};
    source.setPointerCapture?.(e.pointerId);
  }
  private target(e:PointerEvent,a:Gesture):Target|undefined{
    const under=this.root.ownerDocument.elementFromPoint(e.clientX,e.clientY);
    const zone=under?.closest<HTMLElement>(zones);
    if(!zone||!this.root.contains(zone)||under?.closest('.plan-sticky')&&!zone.dataset.allday)return;
    const day=zone.dataset.slot||zone.dataset.allday||zone.dataset.monthDay!;
    const prior=a.original;
    if(a.mode==='move'){
      const slot=zone.dataset.allday?{day}:zone.dataset.monthDay?{...prior,day}:moveTo(prior,day,point(zone,e.clientY)-a.offset);
      return {slot,zone};
    }
    if(!zone.dataset.slot||!zone.contains(a.source))return;
    const minute=point(zone,e.clientY);
    if(a.mode==='create')return {slot:selectTime(day,a.begin,minute),zone};
    if(!prior)return;
    const slot=a.mode==='start'?{...prior,start:Math.max(0,Math.min(prior.end!-1,snap(minute)))}:stretch(prior,minute);
    return {slot,zone};
  }
  private move(e:PointerEvent){
    const a=this.active;
    if(!a||a.id!==e.pointerId)return;
    if(!a.dragging){
      if(Math.hypot(e.clientX-a.x,e.clientY-a.y)<5)return;
      a.dragging=true;this.ignoreClick=true;
      a.source.setAttribute('data-dragging','');
      this.ghost=this.root.ownerDocument.createElement('div');this.ghost.className='plan-ghost';
    }
    e.preventDefault();
    const dest=this.target(e,a),ghost=this.ghost!;
    if(this.highlight!==dest?.zone){
      this.highlight?.removeAttribute('data-drop');
      this.highlight=dest?.zone;this.highlight?.setAttribute('data-drop','');
    }
    this.autoscroll(e,dest?.zone);
    if(!dest){ghost.remove();return;}
    const {zone,slot}=dest;
    if(ghost.parentElement!==zone)zone.append(ghost);
    if(zone.dataset.slot){
      ghost.style.top=slot.start!/14.4+'%';
      ghost.style.height=((slot.end??Math.min(1440,slot.start!+30))-slot.start!)/14.4+'%';
    }else{ghost.style.top='0';ghost.style.height='100%';}
    const title=slot.day.slice(5).replace('-','/')+' · '+clockRange(slot);
    if(ghost.textContent!==title)ghost.textContent=title;
  }
  // Edge dwell keeps a normal drop still. One short timer lives only while
  // dragging towards time slots outside the visible part of the board.
  private autoscroll(event:PointerEvent,zone?:HTMLElement){
    const board=zone?.closest<HTMLElement>('.plan-board');
    const win=this.root.ownerDocument.defaultView!;
    if(!zone||!board){this.stopScroll();return;}
    const rect=board.getBoundingClientRect(),x=event.clientX,y=event.clientY;
    const header=board.querySelector<HTMLElement>('.plan-sticky')?.offsetHeight??30;
    const dy=zone.dataset.allday?0:y>rect.bottom-22?1:y<rect.top+header+20?-1:0;
    const dx=this.active?.mode!=='move'?0:x>rect.right-22?1:x<rect.left+64?-1:0;
    if(!dx&&!dy){this.stopScroll();return;}
    if(this.edge?.dx===dx&&this.edge.dy===dy){this.edge.event=event;return;}
    this.stopScroll();this.edge={dx,dy,event};
    const step=()=>{
      const edge=this.edge;
      if(!edge||!this.active||!board.isConnected)return;
      const {scrollTop,scrollLeft}=board;
      board.scrollTop+=dy*8;board.scrollLeft+=dx*8;
      if(scrollTop===board.scrollTop&&scrollLeft===board.scrollLeft){this.stopScroll();return;}
      this.move(edge.event);
      if(this.edge===edge)this.scrollTimer=win.setTimeout(step,32);
    };
    this.scrollTimer=win.setTimeout(step,350);
  }
  private stopScroll(){
    if(this.scrollTimer!==undefined)this.root.ownerDocument.defaultView?.clearTimeout(this.scrollTimer);
    this.scrollTimer=undefined;this.edge=undefined;
  }
  private finish(e:PointerEvent){
    const a=this.active;
    if(!a||a.id!==e.pointerId)return;
    const dest=a.dragging?this.target(e,a):undefined;
    this.cancel();
    if(dest)this.drop(dest.slot,a.row);
  }
  cancel(){
    this.stopScroll();
    const a=this.active;
    this.active=undefined;
    if(!a)return false;
    a.source.removeAttribute('data-dragging');
    this.highlight?.removeAttribute('data-drop');this.highlight=undefined;
    this.ghost?.remove();this.ghost=undefined;
    if(a.source.hasPointerCapture?.(a.id))a.source.releasePointerCapture(a.id);
    return true;
  }
  dispose(){
    this.cancel();
    for(const event of this.pointerEvents)this.root.removeEventListener(event,this.onPointer);
  }
}
