import type {Scheduled} from './calendar-schedule.ts';

interface Card {row:Scheduled;span:number}
// At most two visible lanes. Preserve a continuing task's lane, leaving a
// gap if its neighbour ends first. A new week (or overflow) starts a new bar.
export function monthBars(dates:string[],rows:(date:string)=>Scheduled[]|undefined) {
  const offset=(new Date(dates[0]+'T12:00').getDay()+6)%7;
  let heads:Card[]=[];
  return dates.map((date,index)=>{
    if((index+offset)%7===0)heads=[];
    const cards:Card[]=[],next:Card[]=[];
    const visible=rows(date)?.slice(0,2)??[];
    for(const row of visible){
      const lane=heads.findIndex(head=>head?.row.task.id===row.task.id);
      if(lane<0)continue;
      cards[lane]={row,span:0};
      next[lane]=heads[lane];
      next[lane].span++;
    }
    for(const row of visible){
      if(cards.some(c=>c.row===row))continue;
      const lane=cards[0]?1:0;
      cards[lane]={row,span:1};
      if(row.slot.endDay)next[lane]=cards[lane];
    }
    heads=next;
    return cards;
  });
}
export const barAttrs=(span:number)=>span>1?' data-span':span===0?' data-tail':'';
export const barStyle=(span:number)=>span>1?'--span:'+span:'';
export const edges=(row:Scheduled,date:string)=>!row.slot.endDay?'':date===row.slot.day?
  '<i data-trim-start title="拖动调整开始日期"></i>':date===row.slot.endDay?
  '<i data-trim-end title="拖动调整结束日期"></i>':'';
export const gap='<span class="plan-gap" aria-hidden="true"></span>';

// The lead button paints the whole bar. Transparent continuations receive
// pointer input on their own dates, so dragging by the middle has no jump.
// On compact Home the selected day's card is shown on its own instead.
export const barStyles=(root:string,gutter:string)=>`
${root} :is([data-span],[data-tail]){z-index:1;position:relative}
${root} [data-span]{width:calc((100% + ${gutter}) * var(--span) - ${gutter});max-width:none}
${root} [data-tail]{overflow:visible}
${root} [data-tail]::after{content:"";position:absolute;inset:0 calc(${gutter} * -.5);z-index:-1}
${root} [data-tail]:not(:focus-visible){background:transparent!important;border-color:transparent}
${root} [data-tail]:not(:focus-visible):before,${root} [data-tail]:not(:focus-visible)>:not(i){visibility:hidden}
${root} [data-event]:has(i){position:relative}
${root} [data-event] :is([data-trim-start],[data-trim-end]){position:absolute;inset:0 auto 0 0;width:9px;height:auto;cursor:ew-resize;opacity:0}
${root} [data-event] [data-trim-end]{left:auto;right:0}
${root} [data-event]:hover :is([data-trim-start],[data-trim-end]){opacity:1}
${root} [data-event]:hover :is([data-trim-start],[data-trim-end]):after{content:"";display:block;width:3px;height:60%;border-radius:3px;margin:5px auto;background:currentColor;opacity:.7}
`;
