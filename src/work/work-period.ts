import {checkDay} from './calendar-schedule.ts';

// An inclusive range of local calendar dates. Neither end implies task times.
export type WorkPeriod={start?:string;end?:string};
export const periodAttribute='custom-ai-work-period';

function day(value:unknown,label:string):string|undefined{
  if(value===undefined||value==='')return;
  if(typeof value!=='string'||!checkDay(value))throw Error('请填写有效的'+label+'日期。');
  return value;
}

export function normalizePeriod(raw:unknown):WorkPeriod|undefined{
  if(raw===undefined)return;
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).some(key=>key!=='start'&&key!=='end'))
    throw Error('请检查工作区的计划周期。');
  const input=raw as Record<string,unknown>;
  const start=day(input.start,'开始'),end=day(input.end,'截止');
  if(start&&end&&end<start)throw Error('截止日期不能早于开始日期。');
  if(!start&&!end)return;
  return {...start&&{start},...end&&{end}};
}

export function periodLabel(period?:WorkPeriod):string{
  const format=(day:string)=>day.replace(/-0?/g,'/');
  const {start,end}=period??{};
  if(start&&end)return start===end?format(start):format(start)+' – '+format(end);
  return start?'开始 '+format(start):end?'截止 '+format(end):'';
}

// One attribute avoids combining the start/end of different writes.
export function encodePeriod(period?:WorkPeriod):string{
  const value=normalizePeriod(period);
  return value?'v1:'+(value.start??'')+'/'+(value.end??''):'';
}

export function readPeriod(attrs:Record<string,string>):WorkPeriod|undefined{
  const raw=attrs[periodAttribute];
  if(!raw?.startsWith('v1:')||raw.length>24)return;
  const parts=raw.slice(3).split('/');
  if(parts.length!==2)return;
  // Unknown or damaged periods must not make the workspace unavailable.
  // The write guard compares the raw value and will preserve such attributes.
  try{return normalizePeriod({start:parts[0],end:parts[1]});}catch{return;}
}
