import type {Scheduled} from './calendar-schedule.ts';
import type {AgendaDay} from './home-agenda-data.ts';

// Home retains only the first two rows of each day. The full calendar also
// contains neighbouring months. Count verified tasks, never the visible cards.
export function monthOverview(day:string,days:ReadonlyMap<string,AgendaDay|Scheduled[]>):string {
  const month=day.slice(0,7);
  let total=0,done=0;
  for(const [date,rows] of days){
    if(date.slice(0,7)!==month)continue;
    if(Array.isArray(rows)){
      for(const row of rows){
        if(row.slot.day!==date&&!date.endsWith('-01'))continue;
        total++;
        if(row.task.done)done++;
      }
    }else{
      total+=rows.total-(rows.continued??0);
      done+=rows.done-(rows.continuedDone??0);
    }
  }
  const label=Number(day.slice(5,7))+' 月';
  if(!total)return label+'暂无安排';
  return `<span>${label}共 ${total} 项</span>`+
    `<i aria-hidden="true" style="--completion:${100*done/total}%"></i>`+
    `<span>已完成 ${done} 项 · 剩余 ${total-done} 项</span>`;
}

export const overviewStyles=(root:string)=>`
${root} [data-month-overview]{display:flex;align-items:center;gap:9px;flex-wrap:wrap;
  font-size:12px;color:var(--hwb-label);font-variant-numeric:tabular-nums;line-height:1.5}
${root} [data-month-overview] span:first-child{color:var(--hwb-ink);font-weight:550}
${root} [data-month-overview] i{width:56px;height:5px;border-radius:5px;background:var(--hwb-wash)}
${root} [data-month-overview] i::before{display:block;content:"";height:100%;width:var(--completion);background:var(--hwb-accent);border-radius:inherit}
`;
