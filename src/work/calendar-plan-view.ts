import {scheduleRules,taskLabels} from '../todos/labels.ts';
import {monthBars,barAttrs,barStyle,edges,gap} from './calendar-bars.ts';
import {deadlineOf,planLabel} from '../todos/timing.ts';
import {projectStyle} from './project-color.ts';
import {pageIcon} from './page-icons.ts';
import {calendarViewNames as viewNames,clockRange,slotLabel,visibleSlot,dayKeys,placeRows,rangeFor,timeString,type ScheduleRow,type Scheduled,type PlanView} from './calendar-schedule.ts';

export const safe=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);
const dayText=(s:string)=>Number(s.slice(5,7))+'月'+Number(s.slice(-2))+'日';
const weekdays='一二三四五六日';
const weekday=(s:string)=>weekdays[(new Date(s+'T12:00').getDay()+6)%7];
export const action=(key:string,body:string,title='')=>'<button type="button" data-plan="'+key+'"'+(title?' aria-label="'+title+'" title="'+title+'"':'')+'>'+body+'</button>';
const flag=(v:boolean)=>v?'true':'false';
const line=(n:number)=>'<span style="top:'+n*64+'px">'+timeString(n*60)+'</span>';
const scale=Array.from({length:24},(_,i)=>line(i)).join('');

export function planTools(view:PlanView,day:string,tray:boolean){
  const {start,end}=rangeFor(view,day);
  const title=view==='month'?day.slice(0,4)+'年'+Number(day.slice(5,7))+'月':
    start.slice(0,4)+'年'+dayText(start)+(view==='week'?' – '+(end.slice(0,4)!==start.slice(0,4)?end.slice(0,4)+'年':'')+dayText(end):'');
  const choices=Object.entries(viewNames).map(([v,label])=>'<button type="button" data-plan-view="'+v+'" title="切换到'+label+'视图" aria-pressed="'+flag(view===v)+'">'+label+'</button>').join('');
  return '<div class="plan-nav">'+action('prev',pageIcon('back'),'上一'+viewNames[view])+'<strong>'+title+'</strong>'+
    action('next',pageIcon('next'),'下一'+viewNames[view])+action('today','今天')+'</div>'+
    '<div class="cal-segment" role="group" aria-label="日历视图">'+choices+'</div>'+
    '<select data-plan-category aria-label="筛选日程分类" hidden></select>'+
    '<button type="button" data-plan="backlog" title="查看未安排时间的任务，拖到日历上安排时间" aria-pressed="'+flag(tray)+'">'+pageIcon('todos')+taskLabels.unscheduled+'</button>'+
    action('new',pageIcon('create')+taskLabels.create,taskLabels.create);
}
// Keep the date readable in tooltips and the editor. In compact cells omit
// the redundant second date when a legacy task has a single time.
export function eventDetails({task,meta,projectName}:ScheduleRow){
  const deadline=deadlineOf(meta);
  const status=task.done?'已完成':task.marker==='/'?'进行中':'';
  const rules=task.done?'':scheduleRules(meta);
  const limit=deadline?'截止 '+safe(deadline.replace('T',' ')):'';
  return {
    label:(projectName?' · 项目「'+safe(projectName)+'」':'')+(meta?.important?' · 重要':'')+(status?' · '+status:'')+(limit?' · '+limit:'')+(rules?' · '+safe(rules):''),
    progress:status==='进行中'?'进行中 · ':'',
    limit:deadline!==meta?.due?limit:'',
  };
}
interface EventOptions {style?:string;body?:string;resize?:boolean;endResize?:boolean;span?:number}
function event(row:ScheduleRow,when='',{style='',body='',resize,endResize,span=1}:EventOptions={}){
  const {task,meta}=row;
  const category=meta?.category?' · '+safe(meta.category):'';
  const {label:detail,progress,limit}=eventDetails(row);
  if(meta?.endDay)when=planLabel(meta);
  const label=safe((when?'计划 '+when+' · ':'')+task.title)+category+detail;
  const extra=(limit?' · '+limit:'')+category;
  return '<button type="button" data-event="'+safe(task.id)+'"'+projectStyle(meta?.workId,style||barStyle(span))+barAttrs(span)+
    (task.done?' data-finished':'')+(meta?.important?' data-important':'')+' title="'+label+'" aria-label="'+label+'">'+
    (resize?'<i data-resize-start title="拖动调整开始时间"></i>':'')+body+'<b>'+progress+safe(task.title)+(extra?'<small>'+extra+'</small>':'')+'</b>'+
    (endResize?'<i data-resize title="拖动调整结束时间"></i>':'')+'</button>';
}
export function trayView(rows:ScheduleRow[],next?:string,back=false){
  return '<span>'+(rows.length?'拖到日历安排时间':taskLabels.unscheduled)+'</span>'+ (back?action('first','回到首批'):'')+
    rows.map(r=>event(r)).join('')+(!rows.length?'<small>'+(next?'还有任务未检查':back?'已查到最后，没有更多待安排任务':'没有待安排的任务')+'</small>':'')+
    (next?action('more',rows.length?'下一批':'继续查找'):'');
}
export function listView(rows:Scheduled[]){
  return rows.map(row=>{
    const label=slotLabel(row.slot);
    return event(row,label,{body:'<time>'+safe(label)+'</time>'});
  }).join('');
}

export const moreLabel=(n:number)=>'另 '+n+' 项';
const more=(day:string,n:number)=>n>0?'<button type="button" data-list="'+day+'" aria-haspopup="dialog" aria-label="'+moreLabel(n)+'，查看'+day+'全部日程">'+moreLabel(n)+'</button>':'';
function monthView(days:string[],groups:Map<string,Scheduled[]>,selected:string,today:string){
  const header=[...weekdays].map(w=>'<span>周'+w+'</span>').join('');
  const bars=monthBars(days,d=>groups.get(d));
  const cells=days.map((day,index)=>{
    const rows=groups.get(day)??[];
    const label=day.endsWith('-01')&&day.slice(0,7)!==selected.slice(0,7)?dayText(day):Number(day.slice(-2));
    const lanes=bars[index];
    const cards=(lanes.length&&!lanes[0]?gap:'')+lanes.map(({row,span})=>event(row,clockRange(row.slot),{span,
      body:edges(row,day)+(row.slot.start===undefined||row.slot.day!==day?'':'<time>'+timeString(row.slot.start)+'</time>')})).join('');
    const attrs=(day===today?' data-today':'')+(day===selected?' data-selected':'')+(day.slice(0,7)!==selected.slice(0,7)?' data-other':'');
    return '<div data-month-day="'+day+'"'+attrs+'><button type="button" data-jump="'+day+'" aria-label="查看'+day+'的日程'+(day===selected?'，当前所选':'')+'" title="查看当天日程">'+label+'</button>'+
      '<button type="button" data-quick="'+day+'" title="'+taskLabels.create+'" aria-label="'+day+' '+taskLabels.create+'（全天）">+</button>'+cards+more(day,rows.length-2)+'</div>';
  }).join('');
  return '<div class="plan-month">'+header+cells+'</div>';
}

export function planGrid(view:PlanView,day:string,today:string,groups:Map<string,Scheduled[]>){
  const {start,end}=rangeFor(view,day);
  const days=dayKeys(start,end);
  if(view==='month')return monthView(days,groups,day,today);
  const head:string[]=[],body:string[]=[],fullDays=new Map<string,Scheduled[]>();
  for(const date of days){
    const rows=groups.get(date)??[],full:Scheduled[]=[],hours:Scheduled[]=[];
    let ending=false;
    for(const row of rows){
      const slot=visibleSlot(row.slot,date);
      if(slot.start===undefined)full.push(row);
      else{
        if(row.slot.endDay===date)ending=true;
        hours.push(slot===row.slot?row:{...row,slot});
      }
    }
    fullDays.set(date,full);
    // A task ending today can begin at midnight on this page even though
    // its original slot began late yesterday.
    if(ending)hours.sort((a,b)=>a.slot.start!-b.slot.start!);
    const current=date===today?' data-today':'';
    const limit=view==='day'?8:3;
    const timed=placeRows(hours);
    const blocks:string[]=[];
    let hidden=0;
    for(const p of timed){
      if(p.lane>=limit||blocks.length>=120){hidden++;continue;}
      const n=Math.min(p.lanes,limit);
      const style='top:'+p.start/14.4+'%;height:'+((p.end-p.start)/14.4)+'%;left:'+100*p.lane/n+'%;width:calc('+100/n+'% - 2px)';
      const range=clockRange(p.row.slot);
      const meta=p.row.meta;
      const first=!meta?.endDay||meta.due?.slice(0,10)===date;
      const last=!meta?.endDay||meta.endDay===date;
      blocks.push(event(p.row,range,{style,body:p.end-p.start>=40?'<time>'+range+'</time>':'',resize:first&&p.row.slot.end!==undefined,endResize:last}));
    }
    head.push('<div'+current+'><button type="button" data-jump="'+date+'" title="查看当天日程">周'+weekday(date)+' <b>'+Number(date.slice(-2))+'</b></button>'+
      (hidden?more(date,hidden):'')+'</div>');
    body.push('<div data-slot="'+date+'"'+current+'>'+blocks.join('')+'</div>');
  }
  const all=monthBars(days,d=>fullDays.get(d)).map((lanes,i)=>{
    const date=days[i];
    return '<div data-allday="'+date+'"><button type="button" data-quick="'+date+'" aria-label="'+date+' '+taskLabels.create+'（全天）">+</button>'+
      (lanes.length&&!lanes[0]?gap:'')+lanes.map(({row,span})=>event(row,'全天',{span})).join('')+more(date,fullDays.get(date)!.length-2)+'</div>';
  });
  return '<div class="plan-clock" style="--days:'+days.length+'"><div class="plan-sticky">'+
    '<div class="plan-line"><span></span>'+head.join('')+'</div><div class="plan-line"><span>全天</span>'+all.join('')+'</div></div>'+
    '<div class="plan-line plan-hours"><div class="plan-axis">'+scale+'</div>'+body.join('')+'</div></div>';
}
