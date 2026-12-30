import {byDayTime,type Scheduled} from './calendar-schedule.ts';

// Use the last line for a task when the day fits, or for access to all hidden tasks.
export const monthTaskLimit=(total:number,lines:number)=>total>lines?lines-1:lines;
interface Card {row:Scheduled;span:number}
// A bar keeps its lane until the next Monday. A task hidden by
// overflow starts a fresh bar the next time it becomes visible.
export function monthBars(dates:string[],rows:(date:string)=>Scheduled[]|undefined,
    limit?:(index:number)=>number){
  const offset=(new Date(dates[0]+'T12:00').getDay()+6)%7;
  let heads=new Map<string,{lane:number;head:Card}>();
  return dates.map((date,index)=>{
    if((index+offset)%7===0)heads.clear();
    const all=rows(date)??[],max=limit?.(index)??Infinity;
    const visible=all.length>max?all.slice(0,max):all;
    const cards:Card[]=[],starts:Scheduled[]=[];
    const next=new Map<string,{lane:number;head:Card}>();
    for(const row of visible){
      const previous=heads.get(row.task.id);
      if(!previous||previous.lane>=max){starts.push(row);continue;}
      cards[previous.lane]={row,span:0};
      previous.head.span++;
      next.set(row.task.id,previous);
    }
    // Choose the visible set by priority, then order the day's new cards
    // chronologically. Never shift a continuing bar or sort the source rows.
    if(starts.length>1&&starts.some(r=>r.task.done)&&starts.some(r=>r.slot.start!==undefined))
      starts.sort((a,b)=>byDayTime(a,b,date));
    let lane=0;
    for(const row of starts){
      while(cards[lane])lane++;
      const head={row,span:1};
      cards[lane]=head;
      if(row.slot.endDay)next.set(row.task.id,{lane,head});
    }
    heads=next;
    return cards;
  });
}

// Sparse lanes are intentional. A continuing bar can have several gaps above it.
export function renderBars(cards:Card[],render:(card:Card)=>string){
  return Array.from(cards,card=>card?render(card):gap).join('');
}
export const barAttrs=(span:number)=>span>1?' data-span':span===0?' data-tail':'';
export const barStyle=(span:number)=>span>1?'--span:'+span:'';
export const edges=(row:Scheduled,date:string)=>!row.slot.endDay?'':date===row.slot.day?
  '<i data-trim-start title="拖动调整开始日期"></i>':date===row.slot.endDay?
  '<i data-trim-end title="拖动调整结束日期"></i>':'';
const gap='<span class="plan-gap" aria-hidden="true"></span>';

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

// Keep the editing hit area over the title, below the check and resize handles.
export const eventStyles=(root:string)=>`
${root} [data-event]{position:relative;box-sizing:border-box;border-radius:5px}
${root} [data-event]:has([data-event-check]){padding-inline-start:23px!important}
${root} [data-event]:has([data-trim-start]){padding-inline-start:30px!important}
${root} [data-event] button:is([data-event-edit],[data-event-check]){
  display:grid;place-items:center;position:absolute;inset:0;min-width:0;min-height:0;width:100%;height:100%;
  margin:0;padding:0;border:0;background:transparent!important;box-shadow:none;cursor:inherit;touch-action:none;color:inherit}
${root} [data-event] button[data-event-check]{z-index:2;cursor:pointer;width:20px;left:2px;max-height:32px;margin-block:auto}
${root} [data-event]:has([data-trim-start]) button[data-event-check]{left:9px}
${root} [data-event] button[data-event-check]::before{content:'';box-sizing:border-box;width:13px;height:13px;
  display:grid;place-items:center;border-radius:50%;border:1.5px solid var(--marker,var(--event-color,currentColor));background:var(--hwb-paper)}
${root} [data-event] button[data-event-check][aria-checked=true]::before{content:'✓';font:bold 10px/1 sans-serif;color:var(--hwb-paper);background:var(--hwb-label);border-color:var(--hwb-label)}
${root} [data-event] button[data-event-check]:hover::before{outline:2px solid var(--hwb-link);outline-offset:1px}
${root} [data-event] button:focus-visible{outline:2px solid var(--hwb-link);outline-offset:-2px}
${root} [data-event] i{z-index:1}
${root} [data-event] b[data-caption]{
  display:flex;flex-wrap:wrap;align-items:center;align-content:start;column-gap:8px;
  min-width:0;max-width:100%;height:1.4em;overflow:hidden;line-height:1.4;text-decoration:none}
${root} [data-event] b[data-caption]>span{
  min-width:0;max-width:100%;flex:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
${root} [data-event] b[data-caption]>span:not(:first-child){font-size:11px;font-weight:400}
${root} [data-event] [data-event-project]::before{content:'';display:inline-block;width:.94em;height:.72em;
  vertical-align:-.02em;background:currentColor;opacity:.8;margin-inline-end:4px;
  clip-path:polygon(0 0,38% 0,52% 19%,100% 19%,100% 100%,0 100%)}
${root} [data-event][data-finished] b[data-caption]>span:first-child{text-decoration:line-through}
${root} [data-event][data-important] b[data-caption]::before{content:none}
${root} [data-event][data-important] b[data-caption]>span:first-child::before{content:'★ ';font-size:.85em}
`;
