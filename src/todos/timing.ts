import type {TodoMeta,TodoPlan} from './service.ts';
import {dayOffset,todayKey} from './date.ts';

// Local wall-clock arithmetic shared by the calendar and bulk scheduling.
export const timeString=(minutes:number)=>String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
export const minutes=(s:string)=>Number(s.slice(0,2))*60+Number(s.slice(3,5));

// "due" remains the calendar slot on disk. Old records used it as a deadline
// too. '' explicitly separates a plan with no deadline without a bulk migration.
export const deadlineOf=(m?:TodoPlan)=>m?.deadline===undefined&&!m?.endDay?m?.due:m?.deadline||undefined;

// End dates are inclusive local calendar dates. Never expand a long range
// into occurrences. A task with only a deadline has no planned interval.
export const planEndDay=(m?:TodoPlan)=>m?.endDay??m?.due?.slice(0,10);
export const inPlan=(m:TodoPlan|undefined,day:string)=>!!m?.due&&m.due.slice(0,10)<=day&&day<=planEndDay(m)!;
export const daysBetween=(from:string,to:string)=>(Date.parse(to.slice(0,10))-Date.parse(from.slice(0,10)))/86400000;
export function shiftEndDay(m:TodoPlan|undefined,newStart:string){
  if(!m?.endDay||!m.due)return;
  const end=dayOffset(daysBetween(m.due,m.endDay),newStart.slice(0,10));
  if(!validDate(end))throw Error('结束日期超出范围，请重新选择日期。');
  return end;
}
export function planLabel(m:TodoPlan){
  if(!m.due)return '';
  const end=m.endDay?m.endDay+(m.endTime?' '+m.endTime:''):m.endTime;
  return m.due.replace('T',' ')+(end?'–'+end:'');
}
export const reminderNames={
  plan:'计划开始时','plan-15':'计划前 15 分钟','plan-60':'计划前 1 小时','plan-1440':'计划前 1 天',
  deadline:'截止时','deadline-15':'截止前 15 分钟','deadline-60':'截止前 1 小时','deadline-1440':'截止前 1 天',
};
export const reminderTarget=(m:TodoPlan)=>m.reminder?.startsWith('plan')?m.due:deadlineOf(m);
export function alarmTime(m:TodoPlan):number|undefined {
  const {reminder}=m;
  if(!reminder)return;
  const target=reminderTarget(m);
  if(!target)return;
  const date=new Date(target.length===10?target+'T09:00':target);
  // A day means the same local clock time yesterday, including across DST.
  if(reminder.endsWith('-1440'))date.setDate(date.getDate()-1);
  const offset=reminder.endsWith('-60')?60:reminder.endsWith('-15')?15:0;
  if(Number.isFinite(date.getTime()))return date.getTime()-offset*60_000;
}

export const repeatNames={
  daily:'每天',weekly:'每周',monthly:'每月','after-1':'完成后 1 天','after-7':'完成后 7 天',
};
// One canonical token per rule. Avoid a table of all intervals or day sets.
export type RepeatRule=keyof typeof repeatNames | `week-${number}` | `after-${number}`;
function validRepeat(rule:unknown):rule is RepeatRule {
  if(typeof rule!=='string')return false;
  if(Object.hasOwn(repeatNames,rule))return true;
  if(/^after-[1-9]\d{0,2}$/.test(rule))return Number(rule.slice(6))<=365;
  if(!/^week-[1-7]{1,7}$/.test(rule))return false;
  for(let i=6;i<rule.length;i++)if(rule[i]<=rule[i-1])return false;
  return true;
}
export function repeatLabel(rule:RepeatRule){
  if(rule==='week-12345')return '周一至周五';
  if(rule==='week-1234567')return repeatNames.daily;
  if(Object.hasOwn(repeatNames,rule))return repeatNames[rule as keyof typeof repeatNames];
  if(!validRepeat(rule))return '';
  if(rule.startsWith('after-'))return '完成后 '+rule.slice(6)+' 天';
  return '每周'+[...rule.slice(5)].map(d=>' 一二三四五六日'[Number(d)]).join('、');
}
export function validDate(value:unknown):value is string {
  return typeof value==='string' && /^[1-9]\d{3}-\d\d-\d\d(?:T(?:[01]\d|2[0-3]):[0-5]\d)?$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value.slice(0,10)).toISOString().slice(0,10)===value.slice(0,10);
}
export function timingError(plan:TodoPlan){
  const {due,endDay,deadline,repeat,reminder}=plan;
  if((due!==undefined&&!validDate(due))||(deadline!==undefined&&deadline!==''&&!validDate(deadline)))return '请检查计划和截止日期。';
  if(endDay!==undefined){
    if(!due)return '请先选择开始日期。';
    if(!validDate(endDay)||endDay.length!==10)return '请检查结束日期。';
    if(endDay<due.slice(0,10))return '结束日期不能早于开始日期。';
  }
  if(reminder!==undefined){
    if(typeof reminder!=='string'||!Object.hasOwn(reminderNames,reminder))return '请选择提醒时间。';
    if(reminder.startsWith('plan')?!due:!deadlineOf(plan))return reminder.startsWith('plan')?'请先设置计划日期或关闭计划提醒。':'请先设置截止日期或关闭截止提醒。';
  }
  if(repeat!==undefined){
    if(!validRepeat(repeat))return '请选择重复方式。';
    if(!due&&!deadline)return '请先设置计划日期或截止日期，再选择重复。';
  }
}
// Choose one reason for the row, even when both dates match. An overdue
// deadline always wins. Missing yesterday's plan does not make it overdue.
export function todayTime(m:TodoPlan,today:string){
  const limit=deadlineOf(m);
  if(limit && limit.slice(0,10)<=today)return limit;
  if(inPlan(m,today))return m.due!.slice(0,10)===today?m.due:today;
}
export function laterTime(m:TodoPlan,today:string,day?:string){
  const due=m.due,deadline=deadlineOf(m);
  const match=(v?:string)=>v && v.slice(0,10)>today && (!day||day===v.slice(0,10));
  if(match(due)&&(!match(deadline)||due!<=deadline!))return due;
  if(match(deadline))return deadline;
  if(day&&day>today&&inPlan(m,day))return day;
}
export const sameOccurrence=(a?:TodoMeta|null,b?:TodoMeta|null)=>a?.due===b?.due && a?.endDay===b?.endDay && a?.endTime===b?.endTime &&
  a?.deadline===b?.deadline && a?.reminder===b?.reminder && a?.repeat===b?.repeat && a?.repeatDay===b?.repeatDay && a?.occurrence===b?.occurrence &&
  a?.lastAction===b?.lastAction && a?.lastDay===b?.lastDay;

// Preview and commit use the same local calendar. Advancing one occurrence
// never materializes future tasks or walks elapsed days to catch up.
export function nextRepeatDay(m:TodoPlan & {repeatDay?:number},skip:boolean,today=todayKey()):string|undefined {
  const {repeat}=m;
  const anchor=m.due||m.deadline;
  if(!validRepeat(repeat)||!validDate(anchor))return;
  const day=anchor.slice(0,10);
  let target:string;
  if(repeat==='monthly'){
    const date=new Date(day+'T12:00');
    const original=m.repeatDay??date.getDate();
    date.setMonth(date.getMonth()+2,0);
    date.setDate(Math.min(original,date.getDate()));
    target=todayKey(date);
  }else if(repeat.startsWith('week-')){
    const days=repeat.slice(5);
    const weekday=new Date(day+'T12:00').getDay()||7;
    // Strictly the next selected weekday. A moved first date stays intact.
    let delta=7+Number(days[0])-weekday;
    for(const d of days)if(Number(d)>weekday){delta=Number(d)-weekday;break;}
    target=dayOffset(delta,day);
  }else if(repeat.startsWith('after-')){
    target=dayOffset(Number(repeat.slice(6)),skip?day:today);
  }else target=dayOffset(repeat==='daily'?1:7,day);
  return validDate(target)?target:undefined;
}
export function advance(meta:TodoMeta,skip:boolean,today=todayKey()):TodoMeta {
  const {repeat,due,deadline}=meta;
  if(!repeat || (!due && !deadline))throw Error('这项任务没有可用的重复日期。');
  const day=(due||deadline)!.slice(0,10);
  const target=nextRepeatDay(meta,skip,today);
  if(!target)throw Error('下次重复日期超出范围。');
  const next={...meta};
  if(repeat==='monthly')next.repeatDay=meta.repeatDay??Number(day.slice(8));
  if(due)next.due=target+due.slice(10);
  if(meta.endDay)next.endDay=shiftEndDay(meta,target);
  if(deadline){
    // Compute the difference in *dates*, not elapsed local hours.
    const delta=daysBetween(day,target);
    next.deadline=dayOffset(delta,deadline.slice(0,10))+deadline.slice(10);
    if(!validDate(next.deadline))throw Error('下次截止日期超出范围。');
  }
  next.occurrence=(meta.occurrence??0)+1;
  next.lastAction=skip?'skip':'complete';
  next.lastDay=today;
  return next;
}

// One compact time on a list row. In Today show the reason it is in the
// list. An explicit second date remains available in the details.
export function rowTime(m:TodoPlan|undefined,view:string,today:string,day?:string,matchedDate?:string){
  if(!m)return;
  const deadline=deadlineOf(m);
  const value=matchedDate??(view==='today'?todayTime(m,today):view==='later'?laterTime(m,today,day):
    deadline && deadline.slice(0,10)<=today?deadline:m.due||deadline);
  if(!value)return;
  const limited=deadline===value;
  const late=limited&&value.slice(0,10)<today;
  const range=!limited&&m.endDay&&m.due?planLabel(m):undefined;
  return {value,late,limited,prefix:late?'逾期 ':limited?'截止 ':(m.endDay??value.slice(0,10))<today?'原计划 ':'计划 ',
    end:value===m.due && !m.endDay && m.endTime?'–'+m.endTime:'',...range&&{range}};
}

export function secondaryTime(meta:TodoPlan|undefined,primary:ReturnType<typeof rowTime>,today:string){
  if(!primary||!meta?.due||!meta.deadline)return;
  if(meta.due===meta.deadline){
    if(!meta.endDay)return;
    return rowTime({...meta,deadline:''},'all',today);
  }
  return rowTime(meta,'all',today,undefined,primary.limited?meta.due:meta.deadline);
}

// Use the same reason everywhere a task is shown. Each surface controls only
// the date format. A completed task no longer needs a missed/overdue warning.
export function rowTimeText(when:NonNullable<ReturnType<typeof rowTime>>,today:string,dayLabel:string,done=false){
  const {value,limited,prefix,end}=when;
  if(when.range)return (done?'计划 ':prefix)+when.range;
  const kind=limited?'截止':'计划';
  const day=value.slice(0,10)===today?'今天'+kind:(done?kind+' ':prefix)+dayLabel;
  return day+(value.length>10?' '+value.slice(11)+end:'');
}

// Rich labels for pickers and linked tasks. Old combined plan/deadline
// records retain their semantics but the same instant is shown only once.
export function taskScheduleText(meta?:TodoPlan,done=false,today=todayKey()){
  const primary=rowTime(meta,'all',today);
  if(!primary)return '';
  const label=(time:NonNullable<typeof primary>)=>rowTimeText(time,today,time.value.slice(0,10),done);
  const secondary=secondaryTime(meta,primary,today);
  return label(primary)+(secondary?' · '+label(secondary):'');
}
