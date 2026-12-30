import {scheduleRules,taskLabels} from '../todos/labels.ts';
import {monthBars,monthTaskLimit,barAttrs,barStyle,edges,renderBars} from './calendar-bars.ts';
import {deadlineOf,planLabel} from '../todos/timing.ts';
import {taskStyle} from './task-tint.ts';
import {pageIcon} from './page-icons.ts';
import {calendarViewNames as viewNames,clockRange,visibleSlot,dayKeys,placeRows,rangeFor,timeString,type ScheduleRow,type Scheduled,type PlanView} from './calendar-schedule.ts';

export const safe=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);
const dayText=(s:string)=>Number(s.slice(5,7))+'月'+Number(s.slice(-2))+'日';
const weekdays='一二三四五六日';
const weekday=(s:string)=>weekdays[(new Date(s+'T12:00').getDay()+6)%7];
export const action=(key:string,body:string,title='')=>'<button type="button" data-plan="'+key+'"'+(title?' aria-label="'+title+'" title="'+title+'"':'')+'>'+body+'</button>';
const flag=(v:boolean)=>v?'true':'false';
const line=(n:number)=>'<span style="top:'+n*64+'px">'+timeString(n*60)+'</span>';
const scale=Array.from({length:24},(_,i)=>line(i)).join('');

export function planTools(view:PlanView,day:string,tray:boolean,colors=''){
  const {start,end}=rangeFor(view,day);
  const title=view==='month'?day.slice(0,4)+'年'+Number(day.slice(5,7))+'月':
    start.slice(0,4)+'年'+dayText(start)+(view==='week'?' – '+(end.slice(0,4)!==start.slice(0,4)?end.slice(0,4)+'年':'')+dayText(end):'');
  const choices=Object.entries(viewNames).map(([v,label])=>'<button type="button" data-plan-view="'+v+'" title="切换到'+label+'视图" aria-pressed="'+flag(view===v)+'">'+label+'</button>').join('');
  return '<div class="plan-nav">'+action('prev',pageIcon('back'),'上一'+viewNames[view])+'<strong>'+title+'</strong>'+
    action('next',pageIcon('next'),'下一'+viewNames[view])+action('today','今天')+'</div>'+
    '<div class="cal-segment" role="group" aria-label="日历视图">'+choices+'</div>'+
    '<select data-plan-category aria-label="筛选日程标签" hidden></select>'+colors+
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
    label:(projectName?' · 项目「'+safe(projectName)+'」':'')+(meta?.category?' · 标签「'+safe(meta.category)+'」':'')+(meta?.important?' · 重要':'')+(status?' · '+status:'')+(limit?' · '+limit:'')+(rules?' · '+safe(rules):''),
    progress:status==='进行中'?'进行中 · ':'',
    limit:deadline!==meta?.due?limit:'',
  };
}
// The hit areas are siblings. Checking off an event must not open its editor
// or start dragging the date, even when the calendar owns pointer capture.
export function eventActions(row:ScheduleRow,label:string,check=true){
  const {task,meta}=row;
  const action=task.done?taskLabels.reopen:meta?.repeat?taskLabels.completeOnce:taskLabels.complete;
  return (check?'<button type="button" data-event-check role="checkbox" aria-checked="'+task.done+
    '" aria-label="'+action+' · '+safe(task.title)+'" title="'+action+'"></button>':'')+
    '<button type="button" data-event-edit aria-haspopup="dialog" aria-label="'+taskLabels.edit+' · '+label+'"></button>';
}
// Let complete labels wrap below a clipped first line. The browser fits each
// bar without a resize observer or a text measurement per task.
export function eventCaption(row:ScheduleRow,progress:string,limit:string,implicit=false){
  const {task,meta,projectName}=row;
  const owner=implicit||projectName===task.title?'':projectName;
  const tag=meta?.category;
  return '<b data-caption><span>'+progress+safe(task.title)+'</span>'+
    (owner?'<span data-event-project>'+safe(owner)+'</span>':'')+
    (tag&&tag!==projectName&&tag!==task.title?'<span data-event-tag>#'+safe(tag)+'</span>':'')+
    (limit?'<span data-event-limit>'+limit+'</span>':'')+'</b>';
}
interface EventOptions {style?:string;body?:string;resize?:boolean;endResize?:boolean;span?:number}
function event(row:ScheduleRow,when='',{style='',body='',resize,endResize,span=1}:EventOptions={}){
  const {task,meta}=row;
  const {label:detail,progress,limit}=eventDetails(row);
  if(meta?.endDay)when=planLabel(meta);
  const label=safe((when?'计划 '+when+' · ':'')+task.title)+detail;
  return '<div role="group" data-event="'+safe(task.id)+'"'+taskStyle(meta,style||barStyle(span))+barAttrs(span)+
    (task.done?' data-finished':'')+(meta?.important?' data-important':'')+' title="'+label+'" aria-label="'+label+'">'+eventActions(row,label,span!==0)+
    (resize?'<i data-resize-start title="拖动调整开始时间"></i>':'')+body+eventCaption(row,progress,limit,row.implicitProject)+
    (endResize?'<i data-resize title="拖动调整结束时间"></i>':'')+'</div>';
}
export function trayView(rows:ScheduleRow[],next?:string,back=false){
  return '<span>'+(rows.length?'拖到日历安排时间':taskLabels.unscheduled)+'</span>'+ (back?action('first','回到首批'):'')+
    rows.map(r=>event(r)).join('')+(!rows.length?'<small>'+(next?'还有任务未检查':back?'已查到最后，没有更多待安排任务':'没有待安排的任务')+'</small>':'')+
    (next?action('more',rows.length?'下一批':'继续查找'):'');
}
export function listView(rows:Scheduled[],day:string){
  return rows.map(row=>{
    const part=visibleSlot(row.slot,day);
    const label=clockRange(part);
    return event(row,label,{body:'<time'+(part.start===undefined?'':' data-timed')+'>'+safe(label)+'</time>'});
  }).join('');
}

export const moreLabel=(n:number)=>'另 '+n+' 项';
const more=(day:string,n:number)=>n>0?'<button type="button" data-list="'+day+'" aria-haspopup="dialog" aria-label="'+moreLabel(n)+'，查看'+day+'全部日程">'+moreLabel(n)+'</button>':'';
// Match the calendar's 30px weekday strip, 62px minimum week and 2px card gap.
// Reserve one overflow line only on weeks with hidden tasks. Give spare lines
// to busy weeks in turn without using the growing grid as its own size limit.
export function monthSlots(peak:number[],height:number,width:number){
  const line=width<=510?37:25; // narrow titles may wrap onto a second line
  const header=width<=750?29:33;
  const used=(n:number,max:number)=>Math.max(62,header+line*monthTaskLimit(max,n)+(max>n?20:0));
  const slots=peak.map(n=>Math.min(n,3));
  let room=height-30;
  slots.forEach((n,i)=>{room-=used(n,peak[i]);});
  while(room>0){
    let grew=false;
    for(let i=0;i<slots.length;i++){
      const n=slots[i],max=peak[i];
      if(n>=max)continue;
      const cost=used(n+1,max)-used(n,max);
      if(cost>room)continue;
      slots[i]++;room-=cost;grew=true;
    }
    if(!grew)break;
  }
  return slots;
}

export function mountMonth(board:HTMLElement,selected:string,today:string,groups:Map<string,Scheduled[]>,beforeResize:()=>void){
  const {start,end}=rangeFor('month',selected);
  const days=dayKeys(start,end);
  const header=[...weekdays].map(w=>'<span>周'+w+'</span>').join('');
  const peak:number[]=[];
  const markup=days.map((day,i)=>{
    const week=Math.floor(i/7);
    peak[week]=Math.max(peak[week]??0,groups.get(day)?.length??0);
    const label=day.endsWith('-01')&&day.slice(0,7)!==selected.slice(0,7)?dayText(day):Number(day.slice(-2));
    const attrs=(day===today?' data-today':'')+(day===selected?' data-selected':'')+(day.slice(0,7)!==selected.slice(0,7)?' data-other':'');
    return '<div data-month-day="'+day+'"'+attrs+'><button type="button" data-jump="'+day+'" aria-label="查看'+day+'的日程'+(day===selected?'，当前所选':'')+'" title="查看当天日程">'+label+'</button>'+
      '<button type="button" data-quick="'+day+'" title="'+taskLabels.create+'" aria-label="'+day+' '+taskLabels.create+'（全天）">+</button></div>';
  });
  board.innerHTML='<div class="plan-month">'+header+markup.join('')+'</div>';
  const grid=board.firstElementChild!;
  const cells=grid.querySelectorAll<HTMLElement>('[data-month-day]');
  const panel=board.closest<HTMLElement>('.hwb-calendar');
  let previous:number[]=[];
  const layout=()=>{
    if(board.firstElementChild!==grid)return;
    const slots=monthSlots(peak,board.clientHeight,panel?.clientWidth??board.clientWidth);
    if(slots.every((n,i)=>previous[i]===n))return;
    if(previous.length)beforeResize();
    const limits=days.map((day,i)=>monthTaskLimit(groups.get(day)?.length??0,slots[Math.floor(i/7)]));
    const bars=monthBars(days,d=>groups.get(d),i=>limits[i]);
    const active=board.ownerDocument.activeElement as HTMLElement|null;
    for(let i=0;i<days.length;i++){
      const week=Math.floor(i/7),day=days[i],count=groups.get(day)?.length??0;
      if(!count||slots[week]===previous[week])continue;
      const cell=cells[i];
      const restore=active&&cell.contains(active)&&active.matches('[data-event-edit],[data-event-check],[data-list]');
      if(previous.length)cell.querySelectorAll('[data-event],[data-list],.plan-gap').forEach(button=>button.remove());
      const cards=renderBars(bars[i],({row,span})=>event(row,clockRange(row.slot),{span,
        body:edges(row,day)+(row.slot.start===undefined||row.slot.day!==day?'':'<time>'+timeString(row.slot.start)+'</time>')}));
      cell.insertAdjacentHTML('beforeend',cards+more(day,count-limits[i]));
      if(restore){
        const events=cell.querySelectorAll<HTMLElement>('[data-event]');
        const id=active.closest<HTMLElement>('[data-event]')?.dataset.event;
        const target=Array.from(events).find(el=>el.dataset.event===id)?.querySelector<HTMLElement>(
          active.hasAttribute('data-event-check')?'[data-event-check]':'[data-event-edit]');
        (target??cell.querySelector<HTMLElement>('[data-list]')??events[events.length-1]?.querySelector<HTMLElement>('[data-event-edit]'))?.focus({preventScroll:true});
      }
    }
    previous=slots;
  };
  layout();
  const Observer=board.ownerDocument.defaultView?.ResizeObserver;
  if(!Observer||peak.every(n=>n<=3))return;
  const observer=new Observer(layout);
  observer.observe(board);
  return ()=>observer.disconnect();
}

export function planGrid(view:'week'|'day',day:string,today:string,groups:Map<string,Scheduled[]>){
  const {start,end}=rangeFor(view,day);
  const days=dayKeys(start,end);
  const head:string[]=[],body:string[]=[],fullDays=new Map<string,Scheduled[]>();
  for(const date of days){
    const rows=groups.get(date)??[],full:Scheduled[]=[],hours:Scheduled[]=[];
    for(const row of rows){
      const slot=visibleSlot(row.slot,date);
      if(slot.start===undefined)full.push(row);
      else hours.push(slot===row.slot?row:{...row,slot});
    }
    fullDays.set(date,full);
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
  const all=monthBars(days,d=>fullDays.get(d),()=>2).map((lanes,i)=>{
    const date=days[i];
    return '<div data-allday="'+date+'"><button type="button" data-quick="'+date+'" aria-label="'+date+' '+taskLabels.create+'（全天）">+</button>'+
      renderBars(lanes,({row,span})=>event(row,'全天',{span}))+more(date,fullDays.get(date)!.length-2)+'</div>';
  });
  return '<div class="plan-clock" style="--days:'+days.length+'"><div class="plan-sticky">'+
    '<div class="plan-line"><span></span>'+head.join('')+'</div><div class="plan-line"><span>全天</span>'+all.join('')+'</div></div>'+
    '<div class="plan-line plan-hours"><div class="plan-axis">'+scale+'</div>'+body.join('')+'</div></div>';
}
