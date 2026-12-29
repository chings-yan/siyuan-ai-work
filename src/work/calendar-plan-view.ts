import {scheduleRules,taskLabels} from '../todos/labels.ts';
import {deadlineOf} from '../todos/timing.ts';
import {projectStyle} from './project-color.ts';
import {pageIcon} from './page-icons.ts';
import {calendarViewNames as viewNames,clockRange,dayKeys,placeRows,rangeFor,timeString,type ScheduleRow,type Scheduled,type PlanView} from './calendar-schedule.ts';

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
function event(row:ScheduleRow,when='',style='',body='',resize=false){
  const {task,meta}=row;
  const category=meta?.category?' · '+safe(meta.category):'';
  const {label:detail,progress,limit}=eventDetails(row);
  const label=safe((when?when+' · ':'')+task.title)+category+detail;
  const extra=(limit?' · '+limit:'')+category;
  return '<button type="button" data-event="'+safe(task.id)+'"'+projectStyle(meta?.workId,style)+
    (task.done?' data-finished':'')+(meta?.important?' data-important':'')+' title="'+label+'" aria-label="'+label+'">'+
    (resize?'<i data-resize-start title="拖动调整开始时间"></i>':'')+body+'<b>'+progress+safe(task.title)+(extra?'<small>'+extra+'</small>':'')+'</b>'+
    (style?'<i data-resize title="拖动调整结束时间"></i>':'')+'</button>';
}
export function trayView(rows:ScheduleRow[],next?:string,back=false){
  return '<span>'+(rows.length?'拖到日历安排时间':taskLabels.unscheduled)+'</span>'+ (back?action('first','回到首批'):'')+
    rows.map(r=>event(r)).join('')+(!rows.length?'<small>'+(next?'还有任务未检查':back?'已查到最后，没有更多待安排任务':'没有待安排的任务')+'</small>':'')+
    (next?action('more',rows.length?'下一批':'继续查找'):'');
}
export function listView(rows:Scheduled[]){
  return rows.map(row=>event(row,clockRange(row.slot),'','<time>'+clockRange(row.slot)+'</time>')).join('');
}

const more=(day:string,n:number)=>n>0?'<button type="button" data-list="'+day+'" aria-label="另 '+n+' 项，查看全部">+'+n+'</button>':'';
function monthView(days:string[],groups:Map<string,Scheduled[]>,selected:string,today:string){
  const header=[...weekdays].map(w=>'<span>周'+w+'</span>').join('');
  const cells=days.map(day=>{
    const rows=groups.get(day)??[];
    const label=day.endsWith('-01')&&day.slice(0,7)!==selected.slice(0,7)?dayText(day):Number(day.slice(-2));
    const cards=rows.slice(0,2).map(r=>event(r,clockRange(r.slot),'',r.slot.start===undefined?'':'<time>'+timeString(r.slot.start)+'</time>')).join('');
    const attrs=(day===today?' data-today':'')+(day===selected?' data-selected':'')+(day.slice(0,7)!==selected.slice(0,7)?' data-other':'');
    return '<div data-month-day="'+day+'"'+attrs+'><button type="button" data-jump="'+day+'" aria-label="查看'+day+'的日程'+(day===selected?'，当前所选':'')+'" title="查看当天日程">'+label+'</button>'+
      '<button type="button" data-quick="'+day+'" aria-label="'+day+' '+taskLabels.create+'（全天）">+</button>'+cards+more(day,rows.length-2)+'</div>';
  }).join('');
  return '<div class="plan-month">'+header+cells+'</div>';
}

export function planGrid(view:PlanView,day:string,today:string,groups:Map<string,Scheduled[]>){
  const {start,end}=rangeFor(view,day);
  const days=dayKeys(start,end);
  if(view==='month')return monthView(days,groups,day,today);
  const head:string[]=[],all:string[]=[],body:string[]=[];
  for(const date of days){
    const rows=groups.get(date)??[],full=rows.filter(r=>r.slot.start===undefined);
    const current=date===today?' data-today':'';
    const limit=view==='day'?8:3;
    const timed=placeRows(rows);
    const blocks:string[]=[];
    let hidden=0;
    for(const p of timed){
      if(p.lane>=limit||blocks.length>=120){hidden++;continue;}
      const n=Math.min(p.lanes,limit);
      const style='top:'+p.start/14.4+'%;height:'+((p.end-p.start)/14.4)+'%;left:'+100*p.lane/n+'%;width:calc('+100/n+'% - 2px)';
      const range=clockRange(p.row.slot);
      blocks.push(event(p.row,range,style,(p.end-p.start>=40?'<time>'+range+'</time>':''),p.row.slot.end!==undefined));
    }
    head.push('<div'+current+'><button type="button" data-jump="'+date+'" title="查看当天日程">周'+weekday(date)+' <b>'+Number(date.slice(-2))+'</b></button>'+
      (hidden?more(date,hidden):'')+'</div>');
    all.push('<div data-allday="'+date+'"><button type="button" data-quick="'+date+'" aria-label="'+date+' '+taskLabels.create+'（全天）">+</button>'+
      full.slice(0,2).map(r=>event(r,'全天')).join('')+more(date,full.length-2)+'</div>');
    body.push('<div data-slot="'+date+'"'+current+'>'+blocks.join('')+'</div>');
  }
  return '<div class="plan-clock" style="--days:'+days.length+'"><div class="plan-sticky">'+
    '<div class="plan-line"><span></span>'+head.join('')+'</div><div class="plan-line"><span>全天</span>'+all.join('')+'</div></div>'+
    '<div class="plan-line plan-hours"><div class="plan-axis">'+scale+'</div>'+body.join('')+'</div></div>';
}
