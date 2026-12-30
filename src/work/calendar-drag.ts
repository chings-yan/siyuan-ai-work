import {dayOffset} from '../todos/date.ts';
import {deadlineOf,daysBetween,shiftEndDay,timeString} from '../todos/timing.ts';
import {clockRange,fromMeta,visibleSlot,checkDay,moveTo,selectTime,snap,stretch,type Slot,type ScheduleRow} from './calendar-schedule.ts';

export const dragLabelStyles=(root:string)=>`
${root} [data-drop]{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--hwb-link) 65%,transparent)}
${root} .plan-ghost{position:absolute;inset-inline:0;z-index:4;pointer-events:none;
  background:color-mix(in srgb,var(--hwb-accent) 6%,transparent);font-weight:550;text-align:center}
${root} [data-slot]>.plan-ghost{border-radius:4px;background:color-mix(in srgb,var(--hwb-accent) 12%,transparent);
  box-shadow:inset 3px 0 var(--hwb-link)}
${root} .plan-ghost span{position:absolute;top:0;left:0;width:max-content;max-width:180px;
  white-space:pre-line;padding:4px 6px;border-radius:5px;font-size:12px;line-height:1.4;
  background:var(--hwb-paper);color:var(--hwb-ink);box-shadow:var(--hwb-raised);border:1px solid var(--hwb-link)}
${root} .plan-ghost[data-right] span{left:auto;right:0}
${root} .plan-ghost[data-bottom] span{top:auto;bottom:0}
${root} .plan-ghost[data-moving] span{display:none}
${root} [data-dragging]:is([data-event],[data-agenda-source]){opacity:.45;cursor:grabbing}
${root} .plan-lift{
  position:fixed;inset:0 auto auto 0;margin:0;padding:7px 11px;box-sizing:border-box;z-index:20;
  width:max-content;max-width:min(270px,96vw);height:auto;border-radius:8px;
  --lift-color:var(--hwb-project,var(--hwb-link));
  color:var(--hwb-ink);background:color-mix(in srgb,var(--lift-color) 9%,var(--hwb-paper));
  border:1px solid color-mix(in srgb,var(--lift-color) 32%,transparent);border-inline-start:4px solid var(--lift-color);
  box-shadow:var(--hwb-raised),0 6px 18px var(--hwb-line);font:inherit;text-align:start;
  pointer-events:none;user-select:none;will-change:transform;
  transform:translate3d(clamp(3px,var(--lift-x),100vw - 100% - 3px),clamp(3px,var(--lift-y),100vh - 100% - 3px),0)
}
${root} .plan-lift *{display:block;pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
${root} .plan-lift strong{font-size:14px;line-height:1.5}
${root} .plan-lift span{font-size:12px;line-height:1.5;white-space:pre-line;font-variant-numeric:tabular-nums}
`;

interface Gesture {
  id:number;x:number;y:number;source:HTMLElement;row?:ScheduleRow;original?:Slot;
  origin?:string;offset:number;mode:'create'|'move'|'start'|'end'|'first'|'last';begin:number;dragging:boolean;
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
  private lift?:HTMLElement;
  private segments?:HTMLElement[];
  private readonly blur=()=>this.cancel();
  private highlight?:HTMLElement;
  private ignoreClick=false;
  private scrollTimer?:number;
  private edge?:{dx:number;dy:number;event:PointerEvent};
  constructor(private root:HTMLElement,private lookup:(id:string,source:HTMLElement)=>ScheduleRow|undefined,
      private drop:(slot:Slot,row:ScheduleRow|undefined,date:string)=>void){
    for(const event of this.pointerEvents)root.addEventListener(event,this.onPointer);
  }
  ignore(e:MouseEvent){return e.detail>0&&this.ignoreClick;}
  private start(e:PointerEvent){
    if(e.button!==0||this.active)return;
    this.ignoreClick=false;
    const target=e.target as HTMLElement;
    if(target.closest('[data-event-check]'))return;
    const source=target.closest<HTMLElement>('[data-event],[data-agenda-source],[data-slot]');
    if(!source||source.closest('.plan-overlay')||this.root.getAttribute('aria-busy')==='true')return;
    const id=source.dataset.event??source.dataset.agendaSource;
    const row=id?this.lookup(id,source):undefined;
    if(!row&&!source.dataset.slot)return;
    const original=row?.meta?.due?fromMeta(row.meta):undefined;
    const zone=source.closest<HTMLElement>('[data-slot]');
    const begin=zone?point(zone,e.clientY):0;
    const cell=source.closest<HTMLElement>(zones)?.dataset;
    const origin=cell?.slot??cell?.allday??cell?.monthDay;
    const mode=!row?'create':target.hasAttribute('data-trim-start')?'first':target.hasAttribute('data-trim-end')?'last':
      target.hasAttribute('data-resize')?'end':target.hasAttribute('data-resize-start')?'start':'move';
    this.active={id:e.pointerId,x:e.clientX,y:e.clientY,mode,source,row,original,begin,origin,dragging:false,
      offset:zone&&original?.start!==undefined?begin-original.start:0};
    source.setPointerCapture?.(e.pointerId);
    this.root.ownerDocument.defaultView?.addEventListener('blur',this.blur);
  }
  private target(e:PointerEvent,a:Gesture):Target|undefined{
    const under=this.root.ownerDocument.elementFromPoint(e.clientX,e.clientY);
    const zone=under?.closest<HTMLElement>(zones);
    if(!zone||!this.root.contains(zone)||under?.closest('.plan-sticky')&&!zone.dataset.allday)return;
    const day=zone.dataset.slot||zone.dataset.allday||zone.dataset.monthDay!;
    const prior=a.original;
    if(a.mode==='first'||a.mode==='last'){
      if(!prior?.endDay||!zone.dataset.monthDay)return;
      const first=a.mode==='first'?day:prior.day,last=a.mode==='last'?day:prior.endDay;
      if(first>last||(first===last&&prior.start!==undefined&&prior.end!==undefined&&prior.start>=prior.end))return;
      return {slot:{...prior,day:first,endDay:first===last?undefined:last},zone};
    }
    if(a.mode==='move'){
      if(prior?.endDay){
        // Dragging a continuation moves the entire interval relative to
        // the grabbed date, even when the original start lies off screen.
        const first=dayOffset(daysBetween(a.origin??prior.day,day),prior.day);
        if(!checkDay(first))return;
        try{
          if(zone.dataset.slot)return {slot:moveTo(prior,first,point(zone,e.clientY)-a.offset),zone};
          const endDay=shiftEndDay(a.row?.meta,first);
          const slot=zone.dataset.allday&&(!a.origin||visibleSlot(prior,a.origin).start!==undefined)?
            {day:first,endDay}:{...prior,day:first,endDay};
          return {slot,zone};
        }catch{return;} // out of bounds at the edge of the supported years
      }
      const slot=zone.dataset.allday?{day}:zone.dataset.monthDay?{...prior,day}:moveTo(prior,day,point(zone,e.clientY)-a.offset);
      return {slot,zone};
    }
    if(!zone.dataset.slot||!zone.contains(a.source))return;
    const minute=point(zone,e.clientY);
    if(a.mode==='create')return {slot:selectTime(day,a.begin,minute),zone};
    if(!prior)return;
    const slot=a.mode==='start'?{...prior,start:Math.max(0,Math.min(prior.endDay?1439:prior.end!-1,snap(minute)))}:stretch(prior,minute);
    return {slot,zone};
  }
  // Keep the task under the pointer even between cells or outside a valid
  // drop zone. A single inert card avoids cloning event controls and IDs.
  private liftTask(a:Gesture){
    const card=this.root.ownerDocument.createElement('div');
    card.className='plan-lift';
    card.setAttribute('aria-hidden','true');
    const title=card.ownerDocument.createElement('strong');
    title.textContent=a.row!.task.title||'未命名任务';
    card.append(title,card.ownerDocument.createElement('span'));
    const style=card.ownerDocument.defaultView?.getComputedStyle(a.source);
    const color=style?.getPropertyValue('--hwb-task')||style?.getPropertyValue('--hwb-project');
    if(color)card.style.setProperty('--hwb-project',color);
    const host=this.root.closest('.hwb-calendar')?this.root:this.root.querySelector('[data-home-calendar]')??this.root;
    host.append(card);
    // The top layer escapes the scrolling month's clipping and host transforms.
    if(card.showPopover){
      card.setAttribute('popover','manual');
      try{card.showPopover();}catch{card.removeAttribute('popover');}
    }
    this.lift=card;
  }
  private move(e:PointerEvent){
    const a=this.active;
    if(!a||a.id!==e.pointerId)return;
    if(!a.dragging){
      if(Math.hypot(e.clientX-a.x,e.clientY-a.y)<5)return;
      a.dragging=true;this.ignoreClick=true;
      a.source.setAttribute('data-dragging','');
      this.ghost=this.root.ownerDocument.createElement('div');this.ghost.className='plan-ghost';
      this.ghost.setAttribute('aria-hidden','true');
      if(a.mode==='move'){
        // A multi-day bar receives pointer input on transparent continuation
        // buttons. Dim its visible heads too, once per gesture.
        const id=a.source.dataset.event;
        if(a.original?.endDay&&id&&/^[\w-]+$/.test(id)){
          this.segments=Array.from(this.root.querySelectorAll<HTMLElement>('[data-event="'+id+'"]:not([data-tail])'));
          for(const part of this.segments)part.setAttribute('data-dragging','');
        }
        this.liftTask(a);
        this.ghost.setAttribute('data-moving','');
      }
    }
    e.preventDefault();
    const dest=this.target(e,a),ghost=this.ghost!;
    if(this.highlight!==dest?.zone){
      this.highlight?.removeAttribute('data-drop');
      this.highlight=dest?.zone;this.highlight?.setAttribute('data-drop','');
    }
    this.autoscroll(e,dest?.zone);
    const lift=this.lift;
    if(lift){
      lift.style.setProperty('--lift-x',e.clientX+12+'px');
      lift.style.setProperty('--lift-y',e.clientY+12+'px');
    }
    if(!dest){
      ghost.remove();
      if(lift)lift.lastElementChild!.textContent='松开取消移动';
      return;
    }
    const {zone,slot}=dest;
    if(ghost.parentElement!==zone){
      // Keep the label inside the visible board even for short or narrow slots.
      const area=zone.closest('.plan-board,.ha-days');
      const rect=area?.getBoundingClientRect();
      const cell=zone.getBoundingClientRect();
      zone.append(ghost);
      ghost.toggleAttribute('data-right',!!rect&&cell.left+cell.right>rect.left+rect.right);
      ghost.toggleAttribute('data-bottom',!!rect&&cell.bottom>rect.bottom-50&&!zone.dataset.slot);
    }
    if(zone.dataset.slot){
      // Long ranges may span several screens. Follow the moving edge.
      const after=zone.dataset.slot>(slot.endDay??slot.day);
      const edge=!after&&(a.mode==='end'||(a.mode==='create'&&slot.end!>a.begin+15));
      const part=after?{start:0,end:0}:visibleSlot(slot,zone.dataset.slot);
      const start=part.start??0,end=part.end??(part.start===undefined?1440:Math.min(1440,start+30));
      ghost.toggleAttribute('data-bottom',edge||start>1370);
      ghost.style.top=start/14.4+'%';
      ghost.style.height=(end-start)/14.4+'%';
    }else{ghost.style.top='0';ghost.style.height='100%';}
    const limit=deadlineOf(a.row?.meta);
    const date=(day:string)=>day.slice(day.slice(0,4)===slot.day.slice(0,4)?5:0).replaceAll('-','/').replace('T',' ');
    const range=slot.endDay?date(slot.day)+(slot.start===undefined?'':' '+timeString(slot.start))+
      ' – '+date(slot.endDay)+(slot.end===undefined?'':' '+timeString(slot.end)):date(slot.day)+' · '+clockRange(slot);
    const title='计划 '+range+(limit?'\n截止 '+date(limit):'');
    if(lift&&lift.lastElementChild!.textContent!==title)lift.lastElementChild!.textContent=title;
    if(ghost.textContent!==title){
      const label=ghost.firstElementChild??ghost.appendChild(ghost.ownerDocument.createElement('span'));
      label.textContent=title;
    }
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
    if(dest){
      const {slot,allday,monthDay}=dest.zone.dataset;
      this.drop(dest.slot,a.row,slot??allday??monthDay!);
    }
  }
  cancel(){
    this.stopScroll();
    const a=this.active;
    this.active=undefined;
    if(!a)return false;
    this.root.ownerDocument.defaultView?.removeEventListener('blur',this.blur);
    a.source.removeAttribute('data-dragging');
    if(this.segments)for(const part of this.segments)part.removeAttribute('data-dragging');
    this.segments=undefined;
    this.highlight?.removeAttribute('data-drop');this.highlight=undefined;
    this.ghost?.remove();this.ghost=undefined;
    this.lift?.remove();this.lift=undefined;
    if(a.source.hasPointerCapture?.(a.id))a.source.releasePointerCapture(a.id);
    return true;
  }
  dispose(){
    this.cancel();
    for(const event of this.pointerEvents)this.root.removeEventListener(event,this.onPointer);
  }
}
