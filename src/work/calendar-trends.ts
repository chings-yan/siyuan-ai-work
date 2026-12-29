import type {WorkGroupScope} from '../todos/types.ts';
import {dayOffset, todayKey} from '../todos/date.ts';
import type {CalendarHistory} from './calendar-history.ts';

export type Period='week'|'month'|'year';
export type Metric='readingMs'|'documentMs'|'inputChars';
export type DayTotals={
  readingMs:number; documentMs:number; inputChars:number;
  reading:boolean; document:boolean; due:boolean;
};
export type Trend={
  start:string; end:string;
  days:Map<string,DayTotals>;
  totals:DayTotals;
  failedMonths:string[];
  dueFailed:boolean;
};
export interface TrendPort {
  history:Pick<CalendarHistory,'month'>&Partial<Pick<CalendarHistory,'visitCounts'>>;
  dueDays?:(start:string,end:string,current:()=>boolean,group?:WorkGroupScope,category?:string)=>Promise<Iterable<string>>;
}

function localDate(day:string){
  const date=new Date(day+'T12:00');
  if(day.length!==10||todayKey(date)!==day)throw new RangeError('无效的日历日期');
  return date;
}

// Use local calendar dates, including both endpoints. A week spanning a clock
// change need not be 168 hours long.
export function periodBounds(period:Period|'day',day:string):{start:string;end:string}{
  const date=localDate(day);
  if(period==='day')return {start:day,end:day};
  if(period==='week'){
    const offset=(date.getDay()+6)%7;
    return {start:dayOffset(-offset,day),end:dayOffset(6-offset,day)};
  }
  if(period==='month'){
    date.setMonth(date.getMonth()+1,0);
    return {start:day.slice(0,8)+'01',end:todayKey(date)};
  }
  const year=day.slice(0,4);
  return {start:year+'-01-01',end:year+'-12-31'};
}

export function shiftPeriod(period:Period|'day',day:string,by:number):string {
  const date=localDate(day);
  if(!Number.isSafeInteger(by))throw new RangeError('无效的翻页步数');
  if(period==='day')date.setDate(date.getDate()+by);
  else if(period==='week')date.setDate(date.getDate()+7*by);
  else{
    const wanted=date.getDate();
    date.setMonth(date.getMonth()+by*(period==='year'?12:1)+1,0);
    date.setDate(Math.min(wanted,date.getDate()));
  }
  return date.getFullYear()>=0&&date.getFullYear()<=9999?todayKey(date):day;
}

const empty=():DayTotals=>({readingMs:0,documentMs:0,inputChars:0,reading:false,document:false,due:false});

// Handle both synchronous errors and rejected promises immediately, even when
// navigation cancels the active history read before this request settles.
async function dueDates(port:TrendPort,start:string,end:string,current:()=>boolean){
  try{
    const result=await port.dueDays!(start,end,current);
    if(!current())return;
    const dates=new Set<string>();
    for(const key of result){
      if(key>=start&&key<=end&&key.length===10&&todayKey(new Date(key+'T12:00'))===key)dates.add(key);
    }
    return dates;
  }catch{return undefined;}
}

// Changing the schedule never invalidates recorded time or characters.
export async function refreshDue(trend:Trend,port:TrendPort,current:()=>boolean){
  if(!port.dueDays||!current())return;
  const due=await dueDates(port,trend.start,trend.end,current);
  if(!current())return;
  trend.dueFailed=!due;
  trend.totals.due=!!due?.size;
  for(const row of trend.days.values())row.due=false;
  if(due)for(const key of due){
    const row=trend.days.get(key)??empty();
    row.due=true;trend.days.set(key,row);
  }
}

export async function loadTrend(port:TrendPort,period:Period,day:string,current:()=>boolean):Promise<Trend|undefined>{
  if(!current())return;
  const {start,end}=periodBounds(period,day);
  const days=new Map<string,DayTotals>();
  const totals=empty(),failedMonths:string[]=[];
  const forDay=(key:string)=>{
    let value=days.get(key);
    if(!value){value=empty();days.set(key,value);}
    return value;
  };

  // Start alongside the first month so the home task preview can share its read.
  const pendingDue=port.dueDays&&dueDates(port,start,end,current);

  // Consume one page at a time. A year retains at most 366 small summaries.
  // Distinguish unreadable months from days without activity.
  const cursor=localDate(start),last=localDate(end);
  for(cursor.setDate(1);cursor<=last;cursor.setMonth(cursor.getMonth()+1)){
    if(!current())return;
    const month=todayKey(cursor).slice(0,7);
    const add=(kind:'reading'|'document',day:string,ms:number,chars:number)=>{
      if(day<start||day>end||!day.startsWith(month))return;
      const value=forDay(day);
      value[kind]=true;
      value[kind==='reading'?'readingMs':'documentMs']+=ms;
      value.inputChars+=chars;
    };
    try{
      if(port.history.visitCounts)await port.history.visitCounts(month,add);
      else{
        const entries=await port.history.month(month);
        if(!current())return;
        for(const row of entries)add(row.kind,row.day,row.activeMs??0,row.inputChars??0);
      }
    }catch{failedMonths.push(month);}
  }

  if(!current())return;
  let dueFailed=false;
  if(pendingDue){
    const due=await pendingDue;
    if(!current())return;
    if(due)for(const key of due)forDay(key).due=true;
    else dueFailed=true;
  }
  for(const value of days.values()){
    totals.readingMs+=value.readingMs;
    totals.documentMs+=value.documentMs;
    totals.inputChars+=value.inputChars;
    totals.reading||=value.reading;
    totals.document||=value.document;
    totals.due||=value.due;
  }
  return {start,end,days,totals,failedMonths,dueFailed};
}
