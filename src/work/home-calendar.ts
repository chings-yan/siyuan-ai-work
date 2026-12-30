import {bindColorButton,colorButton,manageFilter} from './task-color-dialog.ts';
import type {TaskColors} from './task-color.ts';
import {taskLabels} from '../todos/labels.ts';
import type {WorkGroupScope} from '../todos/types.ts';
import {categoryOptions,categoryFilter} from '../category.ts';
import {HomeAgenda,type AgendaService,type AgendaHost} from './home-agenda.ts';
import {calendarViewNames,checkDay,defaultCalendarView,type PlanIntent,type PlanView} from './calendar-schedule.ts';
import {dayOffset,todayKey} from '../todos/date.ts';
import {refreshDue,loadTrend,periodBounds,shiftPeriod,type DayTotals,type Metric,type Period,type Trend,type TrendPort} from './calendar-trends.ts';
import {pageIcon} from './page-icons.ts';

export type OpenCalendar=(day?:string,plan?:boolean,intent?:PlanIntent)=>void;
export interface HomeCalendarPort extends TrendPort {
  taskColors?:TaskColors;
  agenda?:AgendaService;
  now?:()=>Date;
  enabled?:()=>boolean;
}
const periods:Record<Period,string>={week:'周',month:'月',year:'年'};
const metrics:Record<Metric,string>={readingMs:'阅读时长',documentMs:'文档时长',inputChars:'输入字数'};
const weekdays='一二三四五六日';
// A static heatmap glyph makes the view discoverable without loading statistics.
const heatIcon=`<svg aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 17 17" fill="currentColor">
  <path opacity=".32" d="M0 0h5v5H0zM12 0h5v5h-5zM6 12h5v5H6z"/>
  <path opacity=".62" d="M6 0h5v5H6zM0 6h5v5H0zM12 12h5v5h-5z"/>
  <path d="M6 6h5v5H6zM12 6h5v5h-5zM0 12h5v5H0z"/>
</svg>`;
const num=new Intl.NumberFormat('zh-CN');
const local=(day:string)=>new Date(day+'T12:00');
const weekday=(day:string)=>(local(day).getDay()+6)%7;
function text(metric:Metric,value:number){
  if(metric==='inputChars')return num.format(value)+' 字';
  const mins=Math.floor(value/60000);
  if(value&&!mins)return Math.max(1,Math.floor(value/1000))+' 秒';
  return mins<60?mins+' 分钟':Math.floor(mins/60)+' 小时'+(mins%60?' '+mins%60+' 分钟':'');
}
// A fixed scale keeps the same amount of work the same shade across periods.
export function heatLevel(metric:Metric,value:number){
  if(!value)return 0;
  const unit=metric==='inputChars'?value:value/60000;
  if(metric==='inputChars')return unit<100?1:unit<500?2:unit<1000?3:unit<2000?4:5;
  return unit<15?1:unit<30?2:unit<60?3:unit<120?4:5;
}
const monthDay=(day:string)=>Number(day.slice(5,7))+'月'+Number(day.slice(8))+'日';
function periodTitle(period:Period|'day',start:string,end:string,today:string){
  const year=start.slice(0,4)+'年';
  if(period==='year')return year;
  if(period==='day')return (start.slice(0,4)===today.slice(0,4)?'':year)+monthDay(start)+' 周'+weekdays[weekday(start)];
  if(period==='month')return year+Number(start.slice(5,7))+'月';
  const suffix=start.slice(0,7)===end.slice(0,7)?Number(end.slice(8))+'日':monthDay(end);
  const cross=start.slice(0,4)!==end.slice(0,4);
  return (cross||start.slice(0,4)!==today.slice(0,4)?year:'')+monthDay(start)+' – '+(cross?end.slice(0,4)+'年':'')+suffix;
}
function summary(d:DayTotals|undefined){
  return '阅读 '+text('readingMs',d?.readingMs??0)+' · 文档 '+text('documentMs',d?.documentMs??0)+' · 输入 '+text('inputChars',d?.inputChars??0);
}
const control=(command:string,label:string,content:string)=>
  '<button type="button" data-trend-action="'+command+'" aria-label="'+label+'" title="'+label+'">'+content+'</button>';

// One visible interval, never a collection of document objects. The calendar
// node survives catalog repaints. Hidden pages drop both cells and summaries.
export class HomeCalendar {
  private period:Period=defaultCalendarView;
  private agendaView:PlanView=defaultCalendarView;
  private metric:Metric='readingMs';
  private anchor?:string;
  private shown?:Trend;
  private version=0;
  private element?:HTMLElement;
  private collapsed=false;
  private pending=false;
  private defaultMetric=true;
  private caption='';
  private focusedDay?:string;
  private planning:boolean;
  private category?:string;
  private group?:WorkGroupScope;
  private agenda?:HomeAgenda;
  constructor(private port:HomeCalendarPort,private open:OpenCalendar,private visible:()=>boolean,
      private host:AgendaHost){
    this.planning=!!port.agenda;
  }
  ignore(event:MouseEvent){return !!this.agenda?.ignore(event);}
  private get today(){return todayKey(this.port.now?.()??new Date());}

  mount(slot:HTMLElement|null){
    if(!slot){this.unmount();return;}
    if(this.element){
      slot.replaceWith(this.element);
      return;
    }
    this.element=slot;
    slot.onclick=e=>this.click(e);
    slot.onchange=e=>{
      const select=e.target as HTMLSelectElement;
      if(select.matches('[data-agenda-category]')&&this.visible()&&!manageFilter(slot,select.value,this.category))this.setCategory(categoryFilter(select.value));
    };
    slot.onkeydown=e=>this.key(e);
    slot.onpointerover=e=>this.preview(e.target);
    slot.onpointerleave=()=>this.preview(null);
    slot.addEventListener('focusin',this.onFocus);
    slot.addEventListener('focusout',this.onBlur);
    this.header();
  }
  unmount(){
    this.park();
    const el=this.element;
    if(!el)return;
    el.onchange=el.onclick=el.onkeydown=el.onpointerover=el.onpointerleave=null;
    el.removeEventListener('focusin',this.onFocus);
    el.removeEventListener('focusout',this.onBlur);
    this.element=undefined;
  }
  park(){
    this.version++;this.shown=undefined;this.pending=false;
    this.agenda?.dispose();this.agenda=undefined;
    this.element?.querySelector('[data-agenda-category]')?.replaceChildren();
    this.element?.querySelector('[data-agenda-body]')?.replaceChildren();
    this.element?.setAttribute('aria-busy','false');
    this.element?.querySelector('[data-trend-body]')?.replaceChildren();
  }
  selection(){
    if(!this.visible()||!this.element||!this.port.agenda)return;
    return this.cursor();
  }
  // Read the selection even while the overview is unmounted.
  cursor(){
    return {day:this.anchor??this.today,category:this.category,planning:this.planning||this.collapsed,
      view:this.agendaView,...this.group&&{group:this.group}};
  }
  adopt(state:{day?:string;category?:string;view?:'day'|'week'|'month'}){
    if(state.day&&checkDay(state.day))this.anchor=state.day===this.today?undefined:state.day;
    if(state.view)this.agendaView=state.view;
    this.applyCategory(state.category,true);
  }
  // Workspace membership and task categories are separate. The owner changes
  // both previews in one turn so they share the same journal read.
  setGroup(group?:WorkGroupScope){
    if(this.group===group)return;
    const reset=this.group?.name!==group?.name;
    this.group=group;
    if(reset)this.applyCategory(undefined,true);
    this.categories([]);
  }
  private applyCategory(category?:string,defer=false){
    if(this.category===category)return false;
    this.category=category;
    this.host.filterCategory?.(category,defer);
    return true;
  }
  setCategory(category?:string){
    if(this.applyCategory(category)&&(this.planning||this.group))this.refresh(true);
  }
  // A write is followed by the shared task refresh. Browsing alone only
  // repaints the parts that changed, and keeps the visible dates and filter in sync.
  restore(day:string,category:string|undefined,historyChanged:boolean,writing:boolean){
    const start=this.selection();
    if(!start||!checkDay(day))return;
    const moved=day!==start.day;
    const filtered=this.applyCategory(category,writing);
    this.anchor=day===this.today?undefined:day;
    if(moved)this.focusedDay=day;
    if(!writing&&(moved||(this.planning?filtered:historyChanged||!!this.group&&filtered)))this.refresh(!historyChanged);
  }
  private openPlan:OpenCalendar=(day,plan,intent={kind:'browse'})=>{
    // Activity and single-day drill-downs return to the chosen schedule view.
    this.open(day,plan,{
      ...(intent.kind==='browse'||intent.kind==='day')&&{view:this.agendaView},...intent,
      ...this.group&&{group:this.group},...this.category!==undefined&&{category:this.category}
    });
  };
  private categories=(names:string[])=>{
    const field=this.element?.querySelector<HTMLSelectElement>('[data-agenda-category]');
    if(!field)return;
    field.hidden=!names.length&&this.category===undefined;
    field.toggleAttribute('data-filtered',this.category!==undefined);
    field.title=this.category===undefined?'筛选日历和任务':'日历和任务 · '+(this.category||'未分类');
    if(field.hidden){field.replaceChildren();return;}
    if(field.options.length!==names.length+2+Number(!!this.port.taskColors?.canManage)||names.some((name,i)=>field.options[i+2].value!==name)){
      field.innerHTML=categoryOptions(names,this.category,this.port.taskColors?.canManage);
    }
    field.value=this.category??'*';
  };
  refresh(tasksOnly=false,scheduledDay?:string){
    const el=this.element;
    if(!el||!this.visible())return;
    if(this.collapsed){
      const pause=el.querySelector<HTMLElement>('.hc-paused');
      if(pause)pause.hidden=this.port.enabled?.()!==false;
      return;
    }
    if(this.planning&&scheduledDay&&checkDay(scheduledDay))this.anchor=scheduledDay===this.today?undefined:scheduledDay;
    const day=this.anchor??this.today;
    if(this.planning&&this.port.agenda){
      const {start,end}=periodBounds(this.agendaView,day);
      if(!el.querySelector('[data-agenda-body]')||el.dataset.interval!==this.agendaView+start){
        this.header();
      }
      const add=el.querySelector<HTMLButtonElement>('[data-agenda-action=new]');
      if(add){
        add.disabled=(this.group?.choices??this.group?.works)?.size===0;
        add.title=add.disabled?'请先新建项目或切换分组':'为选中日期'+taskLabels.create;
      }
      this.agenda??=new HomeAgenda(el,this.port.agenda,{...this.host,open:this.openPlan,visible:this.visible,
        select:selected=>{this.anchor=selected===this.today?undefined:selected;}});
      void this.agenda.refresh(this.agendaView,start,end,day,this.today,this.category,this.categories,this.group);
      return;
    }
    const period=this.period;
    const {start,end}=periodBounds(period,day);
    const changed=this.shown?.start!==start||this.shown.end!==end;
    const reuse=tasksOnly&&!changed&&!this.pending?this.shown:undefined;
    if(reuse&&period==='year'){this.scale();this.preview(null);return;}
    const ticket=++this.version;
    const current=()=>ticket===this.version&&el.isConnected&&!el.ownerDocument.hidden&&
      !el.closest('.fn__none,[hidden],[aria-hidden="true"]');
    // Reading and input statistics measure actual activity. Only task markers
    // inherit the group, including when returning from an expanded calendar.
    const group=this.group,category=this.category;
    const source:TrendPort=period==='year'?{history:this.port.history}:group&&this.port.dueDays?
      {history:this.port.history,dueDays:(a,b,current)=>this.port.dueDays!(a,b,current,group,category)}:this.port;
    this.pending=true;
    if(changed){
      this.shown=undefined;
      this.header();
      this.renderChart();
    }else el.setAttribute('aria-busy','true');
    const loading=reuse?refreshDue(reuse,source,current).then(()=>reuse):loadTrend(source,period,day,current);
    void loading.then(trend=>{
      if(!current()||!trend)return;
      this.pending=false;
      if(this.defaultMetric&&!trend.failedMonths.length){
        const {readingMs,documentMs,inputChars}=trend.totals;
        if(readingMs||documentMs||inputChars){
          this.metric=readingMs?'readingMs':documentMs?'documentMs':'inputChars';
          this.defaultMetric=false;
        }
      }
      this.shown=trend;
      this.updateMetrics();
      this.renderChart();
    });
  }
  private header(){
    const el=this.element!;
    const planning=this.planning;
    const today=this.today,period=planning?this.agendaView:this.period;
    const {start,end}=periodBounds(period,this.anchor??today);
    const tabs=Object.entries(planning?calendarViewNames:periods).map(([key,name])=>
      `<button type="button" ${planning?'data-agenda-view':'data-period'}="${key}" aria-pressed="${key===period}"${planning?' title="切换到'+name+'视图"':''}>${name}</button>`).join('');
    const reset=planning||today<start||today>end?control('today','回到今天','今天'):'';
    const pause=planning?'':'<span class="hc-paused"'+(this.port.enabled?.()===false?'':' hidden')+'>记录已暂停</span>';
    const fold=control('fold',this.collapsed?'展开日历':'收起日历',pageIcon('down'));
    const heat=this.port.agenda&&!this.collapsed?`<button type="button" data-calendar-mode="heat" aria-pressed="${!planning}"
      title="${planning?'查看阅读、文档与输入统计':'返回日程'}">${planning?heatIcon:pageIcon('back')}${planning?'热力图':'返回日程'}</button>`:'';
    const expand=control('expand',planning||this.collapsed||!this.port.agenda?'放大日历，查看日、周或月':'查看当日使用记录',pageIcon('expand'));
    const unit=period==='month'?'个月':period==='day'?'天':periods[period];
    const date=`<div class="hc-date">${control('prev','上一'+unit,pageIcon('back'))}<b>${periodTitle(period,start,end,today)}</b>${control('next','下一'+unit,pageIcon('next'))}${reset}</div>`;
    const periodTabs=`<div class="hc-tabs ${planning?'hc-views':'hc-periods'}" role="group" aria-label="${planning?'日历视图':'统计周期'}">${tabs}</div>`;
    const create=planning&&!this.collapsed?`<button type="button" data-agenda-action="new" aria-label="${taskLabels.create}" aria-haspopup="dialog" title="为选中日期${taskLabels.create}">${pageIcon('create')}${taskLabels.create}</button>`:'';
    el.dataset.view=planning?'plan':period;
    if(planning)el.dataset.interval=this.agendaView+start;else delete el.dataset.interval;
    el.dataset.selectedMetric=this.metric;
    el.toggleAttribute('data-folded',this.collapsed);
    el.innerHTML=`<div class="hc-head">
      <h2>${!planning&&!this.collapsed&&this.port.agenda?'热力图':'日历'}</h2>
      ${this.collapsed?'':`<div class="hc-switcher">${periodTabs}${heat}</div>`}${pause}
      ${planning&&!this.collapsed?'<select data-agenda-category aria-label="筛选日历和任务分类" hidden></select>'+(this.port.taskColors?colorButton:''):''}
      ${this.collapsed?'':date}
      <div class="hc-actions">${create}${expand}${fold}</div></div>
      ${planning&&!this.collapsed?'<div data-agenda-body></div>':''}
      ${this.collapsed||planning?'':`<div class="hc-main">
        <div class="hc-metrics" role="group" aria-label="切换热力图指标">${Object.entries(metrics).map(([key,label])=>
          '<button type="button" data-metric="'+key+'" aria-pressed="'+(this.metric===key)+'" title="查看'+label+'变化"><span>'+label+'</span><strong></strong></button>').join('')}</div>
        <div data-trend-body></div></div>
        <div class="hc-status" role="status"></div>`}`;
    if(planning&&!this.collapsed)bindColorButton(el,this.port.taskColors,(from,to)=>{
      if(this.element!==el)return;
      if(this.category===from)this.applyCategory(to,true);
      this.host.changed();
    });
    el.querySelector('[data-trend-action=fold]')!.setAttribute('aria-expanded',String(!this.collapsed));
    if(!this.collapsed&&!planning)this.updateMetrics();
  }
  private updateMetrics(){
    const el=this.element!,trend=this.shown;
    el.querySelector<HTMLElement>('.hc-paused')!.hidden=this.port.enabled?.()!==false;
    el.setAttribute('aria-busy',String(this.pending));
    el.dataset.selectedMetric=this.metric;
    for(const b of el.querySelectorAll<HTMLElement>('[data-metric]')){
      const key=b.dataset.metric as Metric;
      b.setAttribute('aria-pressed',String(key===this.metric));
      b.querySelector('strong')!.textContent=trend&&!trend.failedMonths.length?text(key,trend.totals[key]):'—';
    }
    const error=[trend?.failedMonths.length?'部分使用记录暂时无法读取':'',trend?.dueFailed?'任务暂时无法读取':''].filter(Boolean);
    el.querySelector('.hc-status')!.innerHTML=error.length?error.join('，')+'。'+control('retry','重新读取统计','重试'):'';
  }

  private renderChart(){
    const el=this.element!,trend=this.shown;
    const body=el.querySelector<HTMLElement>('[data-trend-body]')!;
    if(!trend){body.innerHTML='<div class="hc-loading">正在读取日历…</div>';return;}
    const year=this.period==='year',week=this.period==='week';
    const today=this.today;
    const {start,end}=trend,first=weekday(start);
    const labels:string[]=[],cells:string[]=[];
    const focusDay=this.focusedDay&&this.focusedDay>=start&&this.focusedDay<=end?this.focusedDay:
      today>=start&&today<=end?today:start;
    const hadFocus=body.contains(el.ownerDocument.activeElement);
    let n=0,split=0;
    for(let day=start;day<=end;day=dayOffset(1,day)){
      const d=trend.days.get(day),i=n+first;
      const failed=trend.failedMonths.includes(day.slice(0,7));
      const numDay=Number(day.slice(8)),month=Number(day.slice(5,7));
      if(year&&day.endsWith('-07-01'))split=n;
      if(year&&numDay===1)labels.push('<span style="grid-column:'+ (Math.floor(i/7)+1)+'">'+month+'月</span>');
      const title=monthDay(day)+' 周'+weekdays[i%7]+' · '+(failed?'使用记录暂不可读':summary(d))+(d?.due?' · 有任务':'');
      const offset=n===0?' style="grid-'+(year?'row':'column')+'-start:'+(first+1)+'"':'';
      const dots=year?'':'<i aria-hidden="true">'+(d?.reading?'<i data-activity="reading"></i>':'')+(d?.document?'<i data-activity="document"></i>':'')+(d?.due?'<i data-activity="task"></i>':'')+'</i>';
      const level=failed?'missing':heatLevel(this.metric,d?.[this.metric]??0);
      const label=year?'':(week?'<span>周'+weekdays[i%7]+'</span> ':'')+numDay+dots;
      cells.push(`<button type="button" data-trend-day="${day}" data-level="${level}"${offset} aria-label="${title}" tabindex="${day===focusDay?0:-1}"${day===today?' aria-current="date"':''}${day>today?' data-future':''} aria-haspopup="dialog">${label}</button>`);
      n++;
      if(day===end)break;
    }
    const axis=year?'<div class="hc-months">'+labels.join('')+'</div>':week?'':'<div class="hc-weekdays">'+Array.from(weekdays,s=>'<span>'+s+'</span>').join('')+'</div>';
    const count=Math.ceil((first+n)/7);
    // Reflow the same buttons into half-years on narrow tabs. Both halves
    // share one continuous seven-row grid at desktop widths.
    const half=(lo:number,hi:number,month:number)=>{
      const offset=(first+lo)%7;
      const weeks=Math.ceil((hi-lo+offset)/7);
      const names=Array.from({length:6},(_,i)=>'<span>'+(month+i)+'月</span>').join('');
      return `<div class="hc-half" style="--columns:${weeks};--row:${offset+1}">
        <div class="hc-half-labels">${names}</div><div class="hc-slice">${cells.slice(lo,hi).join('')}</div></div>`;
    };
    const grid=year?half(0,split,1)+half(split,n,7):cells.join('');
    body.innerHTML=`<div class="hc-matrix" style="--weeks:${count}">
      ${axis}<div class="hc-days" role="group" aria-label="${metrics[this.metric]}热力图">${grid}</div>
      </div><div class="hc-legend"><span data-preview></span>
      <span class="hc-scale" aria-hidden="true">少${[0,1,2,3,4,5].map(n=>'<i data-level="'+n+'"></i>').join('')}多</span></div>`;
    this.scale();
    this.preview(null);
    if(hadFocus)body.querySelector<HTMLElement>('[tabindex="0"]')?.focus({preventScroll:true});
  }
  private scale(){
    const el=this.element!;
    const trend=this.shown!;
    let count=0;
    for(const row of trend.days.values())if(row[this.metric])count++;
    this.caption=trend.failedMonths.length?'斜线标记的日期暂缺数据':
      count?({readingMs:'阅读',documentMs:'使用文档',inputChars:'输入文字'}[this.metric]+' '+count+' 天'):'暂无'+metrics[this.metric]+'记录';
    if(this.group)this.caption='全部活动 · '+this.caption;
    const scale=el.querySelector<HTMLElement>('.hc-scale');
    if(scale)scale.title=this.metric==='inputChars'?'输入字数分档 · 0 / 1 / 100 / 500 / 1,000 / 2,000 字':'每日时长分档 · 0 / 有记录 / 15 / 30 / 60 / 120 分钟';
  }
  private choose(metric:Metric){
    this.defaultMetric=false;
    if(this.metric===metric)return;
    this.metric=metric;
    this.updateMetrics();
    const el=this.element!,trend=this.shown;
    if(!trend)return;
    el.querySelector('.hc-days')?.setAttribute('aria-label',metrics[metric]+'热力图');
    for(const cell of el.querySelectorAll<HTMLElement>('[data-trend-day]')){
      if(cell.dataset.level==='missing')continue;
      const day=cell.dataset.trendDay!;
      const level=String(heatLevel(metric,trend.days.get(day)?.[metric]??0));
      if(cell.dataset.level!==level)cell.dataset.level=level;
    }
    this.scale();this.preview(null);
  }
  private onFocus=(event:Event)=>this.preview(event.target);
  private onBlur=()=>this.preview(null);
  private preview(target:EventTarget|null){
    const el=this.element,trend=this.shown;
    if(!el||!trend)return;
    const label=el.querySelector<HTMLElement>('[data-preview]');
    if(!label)return;
    const cell=(target as Element|null)?.closest<HTMLElement>('[data-trend-day]');
    label.toggleAttribute('data-detail',!!cell);
    const value=cell?.getAttribute('aria-label')??this.caption;
    if(label.textContent!==value)label.textContent=value;
  }
  private click(event:MouseEvent){
    const button=(event.target as Element).closest<HTMLButtonElement>('button');
    if(!this.element||!this.visible())return;
    const mode=button?.dataset.calendarMode;
    if(this.port.agenda&&mode==='heat'){
      this.park();this.planning=!this.planning;this.refresh();
      this.element.querySelector<HTMLElement>('[data-calendar-mode="'+mode+'"]')?.focus({preventScroll:true});
      return;
    }
    const view=button?.dataset.agendaView;
    if(this.planning&&(view==='week'||view==='month'||view==='day')){
      this.host.selectAgendaView?.();
      if(this.agendaView===view)return;
      this.agendaView=view;
      this.refresh();
      this.element.querySelector<HTMLElement>('[data-agenda-view="'+view+'"]')?.focus({preventScroll:true});
      return;
    }
    if(this.planning&&!button?.dataset.trendAction){this.agenda?.click(event);return;}
    if(!button)return;
    const {period,metric,trendAction:cmd,trendDay:day}=button.dataset;
    if(day){
      if(this.shown&&day>=this.shown.start&&day<=this.shown.end&&todayKey(local(day))===day){
        this.focusedDay=day;this.anchor=day===this.today?undefined:day;this.openPlan(day,false);
      }
      return;
    }
    if(metric&&Object.hasOwn(metrics,metric)){this.choose(metric as Metric);return;}
    if(cmd==='expand'){
      const plan=this.planning||this.collapsed||!this.port.agenda;
      this.openPlan(this.anchor??this.today,plan);
      return;
    }
    if(cmd==='fold'){
      this.collapsed=!this.collapsed;
      if(this.collapsed){this.park();this.header();}else this.refresh();
    }else{
      if(period&&Object.hasOwn(periods,period)){
        if(this.period===period)return;
        this.period=period as Period;
      }else if(cmd==='today')this.anchor=undefined;
      else if(cmd==='prev'||cmd==='next'){
        const next=shiftPeriod(this.planning?this.agendaView:this.period,this.anchor??this.today,cmd==='prev'?-1:1);
        if(next<'1001-01-01'||next>'9998-12-31')return;
        this.anchor=next;
      }else if(cmd!=='retry')return;
      this.focusedDay=undefined;this.refresh();
    }
    const selector=period?'[data-period="'+this.period+'"]':'[data-trend-action="'+cmd+'"]';
    (this.element.querySelector<HTMLElement>(selector)??this.element.querySelector<HTMLElement>('[data-period][aria-pressed=true]'))?.focus({preventScroll:true});
  }
  private key(e:KeyboardEvent){
    if(this.planning){
      const date=(e.target as HTMLElement).closest<HTMLElement>('[data-agenda-date]')?.dataset.agendaDate;
      if(!date||e.ctrlKey||e.metaKey||e.altKey)return;
      const steps:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
      if(!Object.hasOwn(steps,e.key))return;
      e.preventDefault();e.stopPropagation();
      const next=dayOffset(steps[e.key],date);
      if(next<'1001-01-01'||next>'9998-12-31')return;
      const selector='[data-agenda-date="'+next+'"]';
      if(!this.element?.querySelector(selector)){
        this.anchor=next;this.refresh();
      }
      const button=this.element?.querySelector<HTMLButtonElement>(selector);
      button?.click();button?.focus();return;
    }
    const cell=(e.target as HTMLElement).closest<HTMLElement>('[data-trend-day]');
    const trend=this.shown;
    if(!cell||!trend||e.ctrlKey||e.altKey||e.metaKey)return;
    const year=this.period==='year';
    const step:Record<string,number>={ArrowLeft:year?-7:-1,ArrowRight:year?7:1,ArrowUp:year?-1:-7,ArrowDown:year?1:7};
    if(!Object.hasOwn(step,e.key)&&e.key!=='Home'&&e.key!=='End')return;
    e.preventDefault();e.stopPropagation();
    const day=e.key==='Home'?trend.start:e.key==='End'?trend.end:dayOffset(step[e.key],cell.dataset.trendDay);
    const next=this.element?.querySelector<HTMLElement>('[data-trend-day="'+day+'"]');
    if(!next)return;
    this.focusedDay=day;cell.tabIndex=-1;next.tabIndex=0;next.focus();
  }
}
