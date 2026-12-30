import {dayOffset,todayKey} from './date.ts';
import type {TodoPlan} from './service.ts';
import {deadlineOf} from './timing.ts';

export const periodLabels={week:'本周',nextWeek:'下周',next7:'未来 7 天',overdue:'已逾期',missed:'计划已过'} as const;
export type TodoPeriod=keyof typeof periodLabels;
export function isTodoPeriod(value:unknown):value is TodoPeriod {
  return typeof value==='string' && Object.hasOwn(periodLabels,value);
}

// Compute once per query, in local calendar days. A saved filter keeps the
// relative name, so reopening it after midnight uses the new day.
export function periodWindow(period:TodoPeriod,today=todayKey()):{start:string;end:string} {
  if(period==='overdue'||period==='missed')return {start:'',end:dayOffset(-1,today)};
  if(period==='next7')return {start:today,end:dayOffset(6,today)};
  const weekday=(new Date(today+'T12:00').getDay()+6)%7;
  const start=dayOffset((period==='nextWeek'?7:0)-weekday,today);
  return {start,end:dayOffset(6,start)};
}

type Window=ReturnType<typeof periodWindow>;
function matches(value:string|undefined,span:Window):value is string {
  return !!value && value>=span.start && value.slice(0,10)<=span.end;
}

// Use the same date for inclusion, sorting and the primary time on the row.
// A missed plan never also appears under "已逾期".
export function periodDate(m:TodoPlan,period:TodoPeriod,span:Window):string|undefined {
  const {due}=m,deadline=deadlineOf(m);
  const limit=matches(deadline,span)?deadline:undefined;
  if(period==='overdue')return limit;
  if(period==='missed'&&(limit||m.endDay&&m.endDay>span.end))return;
  if(due&&m.endDay&&due.slice(0,10)<span.start&&m.endDay>=span.start)return span.start;
  if(matches(due,span)&&(!limit||due<limit))return due;
  return limit;
}
