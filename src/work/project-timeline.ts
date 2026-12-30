import {taskStyle} from './task-tint.ts';
import {bindDates} from './date-menu.ts';
import {inPlan,planEndDay,planLabel} from '../todos/timing.ts';
import {dayOffset} from '../todos/date.ts';
import {checkDay,dayKeys} from './calendar-schedule.ts';
import {periodBounds} from './calendar-trends.ts';
import {safe} from './calendar-plan-view.ts';
import {projectStyle} from './project-color.ts';
import {pageIcon} from './page-icons.ts';
import {workStatusLabels} from './status-ui.ts';
import type {WorkRecord} from './service.ts';
import {periodLabel,type WorkPeriod} from './work-period.ts';
import {TimelineDrag,type DragItem} from './project-timeline-drag.ts';
import {timelineProjectLimit,timelineTasks,type TaskRange,type TimelineSource,type TimelineTask} from './project-timeline-data.ts';

export function timelineState(){
  return {day:'',page:0,expanded:new Map<string,number>()};
}
type State=ReturnType<typeof timelineState>;
export type TimelineWriteResult=void|{message:string;undo?:()=>Promise<void>};
interface Options {
  source:TimelineSource;
  single:boolean;
  editable:boolean;
  today:string;
  current():boolean;
  edit(workId:string,id:string,day:string):void;
  open(workId:string):void;
  movePeriod?(work:WorkRecord,next:WorkPeriod,trigger:HTMLElement):Promise<TimelineWriteResult>;
  moveTask?(workId:string,task:TimelineTask,part:'plan'|'deadline',day:string,trigger:HTMLElement,through?:string):Promise<TimelineWriteResult>;
}
const dateLabel=(v:string)=>Number(v.slice(5,7))+'月'+Number(v.slice(8,10))+'日';
const rangeLabel=(a:string,b:string,year:string)=>
  (a.startsWith(year)?'':a.slice(0,4)+'年')+dateLabel(a)+' – '+
  (a.slice(0,4)===b.slice(0,4)?'':b.slice(0,4)+'年')+dateLabel(b);
const short=(v:string)=>Number(v.slice(5,7))+'/'+Number(v.slice(8,10));
const handle=(kind:'start'|'end')=>'<span aria-hidden="true" data-time-grip="'+kind+'" title="拖动调整'+(kind==='start'?'开始':'结束')+'日期"></span>';
const draw=(kind:'period'|'plan')=>' data-time-draw="'+kind+'" title="横向拖动设置'+(kind==='period'?'项目周期':'任务计划')+'"';
const control=(key:string,label:string,title:string,attrs='')=>
  '<button type="button" data-line="'+key+'" title="'+safe(title)+'" aria-label="'+safe(title)+'" '+attrs+'>'+label+'</button>';
const pages=(key:string,index:number,more:boolean,name:string)=>
  !index&&!more?'':'<div class="sac-time-pager">'+control(key+'-prev',pageIcon('back'),'上一页'+name,index?'':'disabled')+
  '<span>第 '+(index+1)+' 页</span>'+control(key+'-next',pageIcon('next'),'下一页'+name,more?'':'disabled')+'</div>';

// A view, not another task store. Only small navigation state survives
// leaving the scene. In-flight native results never paint a replaced view.
export class ProjectTimeline {
  private dates:string[]=[];
  private rows=new Map<string,WorkRecord>();
  private ranges=new Map<string,TaskRange>();
  private tasks=new Map<string,TimelineTask>();
  private generation=0;
  private busy=false;
  private writing=false;
  private undo?:()=>Promise<void>;
  private drag?:TimelineDrag;
  private disposed=false;
  private get current(){return !this.disposed&&this.options.current()&&this.host.isConnected;}
  constructor(private host:HTMLElement,private projects:WorkRecord[],private state:State,private options:Options){
    state.page=Math.min(state.page,Math.max(0,Math.ceil(projects.length/timelineProjectLimit)-1));
    if(!state.day){
      const period=options.single?projects[0]?.period:undefined;
      const {start,end}=period??{},today=options.today;
      state.day=start&&start>today?start:end&&end<today?end:today;
    }
    if(options.movePeriod||options.moveTask)this.drag=new TimelineDrag(host,()=>this.dates,b=>this.pick(b));
    host.onclick=e=>this.click(e);
    host.onchange=e=>{
      const field=e.target as HTMLInputElement;
      if(field.matches('[data-time-date]')&&!this.writing&&checkDay(field.value)&&this.current)this.shift(field.value);
    };
    this.paint();
  }
  private shift(day:string){
    if(!checkDay(day))return;
    this.state.day=day;
    for(const id of this.state.expanded.keys())this.state.expanded.set(id,0);
    this.paint();
  }
  private paint(){
    this.drag?.cancel();this.undo=undefined;this.ranges.clear();
    const {state,projects,options,host}=this;
    const first=state.page*timelineProjectLimit;
    this.rows=new Map(projects.slice(first,first+timelineProjectLimit).map(w=>[w.id,w]));
    for(const id of state.expanded.keys())if(!this.rows.has(id))state.expanded.delete(id);
    if(options.single)for(const id of this.rows.keys())if(!state.expanded.has(id))state.expanded.set(id,0);
    const start=periodBounds('week',state.day).start;
    const from=checkDay(start)?start:state.day;
    const last=dayOffset(13,from);
    this.dates=dayKeys(from,checkDay(last)?last:'9999-12-31');
    const until=this.dates.at(-1)!;
    const today=options.today;
    const axis=this.dates.map(day=>'<div '+(day===today?'aria-current="date"':'')+'><span>'+
      '日一二三四五六'[new Date(day+'T12:00').getDay()]+'</span><b>'+Number(day.slice(8))+'</b></div>').join('');
    const heading='<div class="sac-time-range">'+control('prev',pageIcon('back'),'前两周')+
      '<label title="跳到日期">'+rangeLabel(from,until,today.slice(0,4))+
      '<input type="date" aria-label="时间线跳到日期" data-time-date min="1000-01-01" max="9999-12-31" value="'+state.day+'"></label>'+
      control('next',pageIcon('next'),'后两周')+control('today','今天','回到今天')+'</div>';
    const legend='<div class="sac-time-key"><span>项目周期</span><span data-range-key hidden title="按任务的最早开始日和最晚结束日自动显示">任务范围</span><span>任务计划</span><span>截止日</span></div>';
    host.innerHTML='<div class="sac-time-toolbar">'+heading+legend+
      '<div class="sac-time-feedback" role="status" aria-live="polite"></div></div>'+
      '<div class="sac-time-window" tabindex="0" role="region" aria-label="项目时间线" style="--now:'+this.dates.indexOf(today)+'">'+
      '<div class="sac-time-grid"><div class="sac-time-row sac-time-axis"><div class="sac-time-name">项目与任务</div>'+
      '<div class="sac-time-track">'+axis+'</div></div>'+
      [...this.rows.values()].map(w=>this.work(w)).join('')+'</div></div>'+
      pages('projects',state.page,first+timelineProjectLimit<projects.length,'项目');
    bindDates(host.querySelector<HTMLElement>('.sac-time-range')!);
    const viewport=host.querySelector<HTMLElement>('.sac-time-window')!;
    if(viewport.scrollWidth>viewport.clientWidth){
      const label=viewport.querySelector<HTMLElement>('.sac-time-name')!.offsetWidth;
      const selected=Math.max(0,this.dates.indexOf(state.day));
      viewport.scrollLeft=(selected+.5)*(viewport.scrollWidth-label)/14-(viewport.clientWidth-label)/2;
    }
    this.refresh();
  }
  updatePeriod(id:string,period:WorkPeriod|undefined){
    const work=this.rows.get(id);
    if(!work||this.disposed)return;
    const next={...work,period};
    this.rows.set(id,next);
    const i=this.projects.indexOf(work);
    if(i>=0)this.projects[i]=next;
    this.ranges.delete(id);
    this.syncPeriod(next);
    if(!period)this.refresh();
  }
  private syncPeriod(work:WorkRecord){
    const track=this.host.querySelector<HTMLElement>('[data-time-project="'+work.id+'"] > .sac-time-row .sac-time-track');
    const key=this.host.querySelector<HTMLElement>('[data-range-key]');
    if(key)key.hidden=!this.ranges.size;
    // The period dialog may already be open when its task range arrives.
    // Keep its trigger connected so focus and the guarded save still work.
    const button=track?.querySelector('button');
    if(!button)return;
    const template=button.ownerDocument.createElement('template');
    template.innerHTML=this.period(work);
    const next=template.content.firstElementChild!;
    for(const name of button.getAttributeNames())if(name!=='disabled'&&!next.hasAttribute(name))button.removeAttribute(name);
    for(const attr of next.attributes)button.setAttribute(attr.name,attr.value);
    button.replaceChildren(...next.childNodes);
  }
  private setRange(id:string,range?:TaskRange){
    const work=this.rows.get(id),old=this.ranges.get(id);
    if(!work||work.period||old?.start===range?.start&&old?.end===range?.end)return;
    if(range)this.ranges.set(id,range);else this.ranges.delete(id);
    this.syncPeriod(work);
  }
  // The viewport clips a range, never its stored dates. A cut edge is
  // flat, with no handle; dragging the body still moves the full range.
  private bar(first:string,last:string,draggable:boolean){
    const dates=this.dates;
    if(first>dates.at(-1)!||last<dates[0])return;
    const before=first<dates[0],after=last>dates.at(-1)!;
    const a=before?0:dates.indexOf(first),b=after?dates.length-1:dates.indexOf(last);
    const text=b-a>=3?short(first)+' – '+short(last):'';
    const inner=(draggable&&!before?handle('start'):'')+text+(draggable&&!after?handle('end'):'');
    const attrs='class="sac-time-bar" style="grid-column:'+(a+1)+'/'+(b+2)+'" '+
      (before?'data-before ':'')+(after?'data-after ':'');
    return {inner,attrs};
  }
  private period(w:WorkRecord){
    const range=w.period??this.ranges.get(w.id),automatic=!w.period&&!!range;
    const {start,end}=range??{},dates=this.dates;
    const visible=dates.includes(start||end||'');
    const canMove=!automatic&&this.options.editable&&!!this.options.movePeriod;
    const bar=start&&end&&this.bar(start,end,canMove);
    const draggable=canMove&&(bar||visible||!start&&!end);
    const hint=automatic?(this.options.editable?' · 点击设置项目周期':''):draggable?(bar?' · 拖动调整周期，拖动两端调整起止日期':' · 拖动调整日期'):'';
    const title=(automatic?'任务范围 · ':'')+(periodLabel(range)||'待安排');
    const edit=(inner:string,attrs:string)=>'<button type="button" data-work-id="'+w.id+'" data-page-action="edit-period" '+
      'title="'+safe(w.title+' · '+title+hint)+'" aria-label="'+safe('调整项目周期 '+w.title+' · '+title)+'" aria-haspopup="dialog" '+
      (this.options.editable?'':'disabled ')+(automatic?'data-inferred ':'')+(draggable?'data-time-drag="period" ':'')+attrs+'>'+inner+'</button>';
    if(bar)return edit(bar.inner,bar.attrs);
    if(visible)return edit('','class="sac-time-point" '+(end?'data-deadline':'')+' style="grid-column:'+(dates.indexOf(start||end||'')+1)+'"');
    return edit(safe(title),'class="sac-time-out"');
  }
  private work(w:WorkRecord){
    const track=this.period(w),lane=this.options.editable&&this.options.movePeriod?draw('period'):'';
    const open=this.state.expanded.has(w.id);
    const toggle=this.options.single?'':control('toggle',pageIcon(open?'down':'next'),(open?'收起':'展开')+w.title+'的任务','aria-expanded="'+open+'"');
    const label='<span>'+safe(w.title)+'</span>';
    const name=this.options.single?'<strong>'+label+'</strong>':control('open',label,w.title+' · '+workStatusLabels[w.status]);
    return '<section data-time-project="'+w.id+'"'+projectStyle(w.id)+'>'+
      '<div class="sac-time-row"><div class="sac-time-name">'+toggle+name+'</div><div class="sac-time-track"'+lane+'>'+track+'</div></div>'+
      '<div data-time-children'+(open?'':' hidden')+'></div></section>';
  }
  private task(t:TimelineTask){
    const {title,done,plan,deadline}=t;
    const label=done?'已完成':t.started?'进行中':'未完成';
    const hint=[plan?'计划 '+planLabel(t.meta):'',deadline?'截止 '+deadline.replace('T',' '):''].filter(Boolean).join(' · ')||'待安排';
    const edges=t.meta.dependsOn;
    const linked=edges?.length?' · 前置任务 '+edges.length+' 项':'';
    const drag=(type:'plan'|'deadline')=>!done&&this.options.moveTask?'data-time-drag="'+type+'" ':'';
    const edit=(inner:string,attrs='',kind?:'plan'|'deadline')=>{
      const action=kind&&drag(kind)?(kind==='plan'?' · 拖动平移，拉动两端调整起止日期':' · 拖动调整截止日'):'';
      return control('edit',inner,label+' · '+title+' · '+hint+linked+action,'aria-haspopup="dialog" '+(kind?drag(kind):'')+attrs);
    };
    const dates=this.dates,first=plan?.slice(0,10),last=t.meta.endDay;
    const a=dates.indexOf(first??''),b=dates.indexOf(deadline?.slice(0,10)??'');
    const paired=b>=0&&inPlan(t.meta,dates[b])?'data-paired':'';
    const bar=first&&last&&this.bar(first,last,!!drag('plan'));
    let marks='';
    if(bar)marks=edit(bar.inner,bar.attrs+paired,'plan');
    else if(a>=0){
      const grips=drag('plan')?handle('start')+handle('end'):'';
      marks=edit(grips,'class="sac-time-point" style="grid-column:'+(a+1)+'" '+paired,'plan');
    }
    if(b>=0)marks+=edit('','class="sac-time-point" style="grid-column:'+(b+1)+'" data-deadline '+paired,'deadline');
    const lane=drag('plan')?draw('plan'):'';
    const status='<i aria-hidden="true">'+(done?'✓':t.started?'–':'')+'</i>';
    const arrow=linked?'<svg aria-hidden="true" class="sac-time-dep" viewBox="0 0 16 16"><path d="M2 2v5q0 3 3 3h8m-4-4 4 4-4 4"/></svg>':'';
    return '<div class="sac-time-row" data-time-id="'+t.id+'"'+taskStyle(t.meta)+' '+(done?'data-done':'')+'>'+
      '<div class="sac-time-name">'+edit(status+arrow+'<span>'+safe(title)+'</span>')+'</div>'+
      '<div class="sac-time-track"'+lane+'>'+(marks||edit(safe(hint),'class="sac-time-out"',!plan&&!deadline?'plan':undefined))+'</div></div>';
  }
  // Only visible endpoints participate. A single SVG path per project keeps
  // links aligned on resize without geometry observers or per-edge listeners.
  private taskRows(rows:TimelineTask[]){
    if(!rows.length)return '<small>暂无可显示的任务</small>';
    const html=rows.map(t=>this.task(t)).join('');
    if(!rows.some(t=>t.meta.dependsOn?.length))return html;
    const coords=new Map<string,{start:number;end:number;y:number}>();
    rows.forEach((r,i)=>{
      if(!r.plan)return;
      const start=this.dates.indexOf(r.plan.slice(0,10)),end=this.dates.indexOf(planEndDay(r.meta)!);
      if(start<0&&end<0)return;
      const day=r.deadline?.slice(0,10),paired=day&&this.dates.includes(day)&&inPlan(r.meta,day);
      const pad=r.meta.endDay?0:10;
      coords.set(r.id,{start:start<0?-1:start*40+pad,end:end<0?-1:(end+1)*40-pad,y:i*40+(paired?12:20)});
    });
    let path='';
    for(const task of rows){
      const to=coords.get(task.id);if(!to||to.start<0)continue;
      for(const id of task.meta.dependsOn??[]){
        const from=coords.get(id);if(!from||from.end<0)continue;
        const x=from.end,y=from.y,end=to.start,dir=x<=end?1:-1;
        const bend=x===end?x-12:x+dir*10;
        path+='M'+x+' '+y+' Q'+bend+' '+y+' '+bend+' '+((y+to.y)/2)+' T'+end+' '+to.y+
          'm'+(-dir*4)+' -3l'+(dir*4)+' 3 '+(-dir*4)+' 3';
      }
    }
    if(!path)return html;
    return '<div class="sac-time-linked">'+html+'<svg aria-hidden="true" focusable="false" viewBox="0 0 560 '+rows.length*40+
      '" preserveAspectRatio="none"><path vector-effect="non-scaling-stroke" d="'+path+'"/></svg></div>';
  }
  refresh(){
    this.drag?.cancel();
    this.generation++;
    if(this.busy||!this.current)return;
    this.tasks.clear();
    const {expanded}=this.state;
    const automatic=new Set<string>();
    for(const work of this.rows.values())if(!work.period)automatic.add(work.id);
    if(!expanded.size&&!automatic.size)return;
    this.busy=true;
    const version=this.generation,live=()=>this.current&&version===this.generation;
    const children=this.host.querySelectorAll<HTMLElement>('[data-time-children]:not([hidden])');
    for(const el of children){
      el.setAttribute('aria-busy','true');
      if(!el.childElementCount)el.innerHTML='<small>正在读取任务…</small>';
    }
    const pending=timelineTasks(this.options.source,new Map(expanded),this.dates[0],this.dates.at(-1)!,live,automatic);
    void pending.then(data=>{
      if(!live())return;
      for(const id of automatic)this.setRange(id,data.get(id)?.range);
      for(const el of children){
        const id=el.parentElement!.dataset.timeProject!;
        const page=expanded.get(id),result=data.get(id);
        if(page===undefined||!result)continue;
        for(const task of result.rows)this.tasks.set(task.id,task);
        el.innerHTML=this.taskRows(result.rows)+pages('tasks',page,result.hasNext,'任务');
      }
    }).catch(()=>{
      if(!live())return;
      for(const id of automatic)this.setRange(id);
      for(const el of children)el.innerHTML='<small>暂时无法读取任务。'+control('retry','重试','重新读取任务')+'</small>';
    }).finally(()=>{
      this.busy=false;
      if(!live()){if(this.current&&version!==this.generation)this.refresh();return;}
      for(const el of children)el.removeAttribute('aria-busy');
    });
  }
  owns(trigger:HTMLElement,id:string){
    return this.current&&this.host.contains(trigger)&&this.rows.has(id)&&trigger.closest<HTMLElement>('[data-time-project]')?.dataset.timeProject===id;
  }
  private feedback(message='',undo?:()=>Promise<void>){
    this.undo=undo;
    const field=this.host.querySelector<HTMLElement>('.sac-time-feedback')!;
    field.textContent=message;
    if(undo)field.insertAdjacentHTML('beforeend',control('undo','撤销','撤销上次拖动'));
  }
  private async save(operation:()=>Promise<TimelineWriteResult>){
    if(!this.current||this.writing)return;
    this.writing=true;this.host.setAttribute('aria-busy','true');
    this.feedback('正在保存…');
    try{
      const result=await operation();
      if(this.current)this.feedback(result?.message||'已调整排期',result?.undo);
    }catch(error){
      if(this.current)this.feedback(error instanceof Error?error.message:'排期未保存，请刷新后重试。');
    }finally{
      this.writing=false;
      if(!this.disposed)this.host.removeAttribute('aria-busy');
    }
  }
  private pick(button:HTMLElement):DragItem|undefined{
    if(this.writing)return;
    const id=button.closest<HTMLElement>('[data-time-project]')?.dataset.timeProject;
    if(!id||!this.owns(button,id))return;
    const kind=button.dataset.timeDrag??button.dataset.timeDraw;
    const {movePeriod,moveTask}=this.options;
    if(kind==='period'){
      const work=this.rows.get(id);
      if(work&&this.options.editable&&movePeriod)return {kind,period:work.period,
        drop:next=>void this.save(()=>movePeriod(work,next,button))};
    }else if((kind==='plan'||kind==='deadline')&&moveTask&&!this.busy){
      const key=button.closest<HTMLElement>('[data-time-id]')?.dataset.timeId;
      const task=key&&this.tasks.get(key);
      if(task&&!task.done&&task.meta.workId===id){
        const value=kind==='plan'?task.plan:task.deadline;
        return {kind,day:value?.slice(0,10),time:value?.slice(11),
          endDay:kind==='plan'?task.meta.endDay:undefined,endTime:kind==='plan'?task.meta.endTime:undefined,
          drop:(day,through)=>void this.save(()=>moveTask(id,task,kind,day,button,through))};
      }
    }
  }
  private click(e:MouseEvent){
    if(this.drag?.ignore(e)||this.writing){e.preventDefault();e.stopPropagation();return;}
    const button=(e.target as Element).closest<HTMLButtonElement>('button[data-line],[data-page-action=edit-period]');
    if(!button||button.disabled||!this.current)return;
    if(button.dataset.line==='undo'){
      const undo=this.undo;
      if(undo)void this.save(async()=>{await undo();return {message:'已撤销排期调整'};});
      return;
    }
    this.feedback();
    const key=button.dataset.line;
    if(!key)return;
    const {state,options}=this,project=button.closest<HTMLElement>('[data-time-project]');
    const id=project?.dataset.timeProject;
    if(key==='retry'){this.refresh();return;}
    if(key==='prev'||key==='next'||key==='today'){
      this.shift(key==='today'?options.today:dayOffset(key==='prev'?-14:14,state.day));
    }else if(key==='projects-prev'||key==='projects-next'){
      state.page+=key==='projects-prev'?-1:1;
      this.paint();
      this.host.scrollIntoView?.({block:'nearest'});
    }else if(project&&id&&this.owns(button,id)){
      const prev=state.expanded.get(id);
      if(key==='open'){options.open(id);return;}
      if(key==='edit'){
        const taskId=button.closest<HTMLElement>('[data-time-id]')?.dataset.timeId;
        const row=taskId&&this.tasks.get(taskId);
        if(row&&!this.busy)options.edit(id,row.id,(row.plan||row.deadline||state.day).slice(0,10));
        return;
      }
      if(key==='toggle'){
        const open=prev===undefined;
        if(open)state.expanded.set(id,0);else state.expanded.delete(id);
        button.setAttribute('aria-expanded',String(open));
        button.innerHTML=pageIcon(open?'down':'next');
        const label=(open?'收起':'展开')+this.rows.get(id)!.title+'的任务';
        button.title=label;button.setAttribute('aria-label',label);
        const slot=project.querySelector<HTMLElement>('[data-time-children]')!;
        slot.hidden=!open;
        slot.replaceChildren();
        this.refresh();
      }else if(prev!==undefined&&(key==='tasks-prev'||key==='tasks-next')){
        state.expanded.set(id,prev+(key==='tasks-prev'?-1:1));this.refresh();
      }
      return;
    }
    this.host.querySelector<HTMLButtonElement>('[data-line="'+key+'"]')?.focus({preventScroll:true});
  }
  dispose(){
    this.disposed=true;this.drag?.dispose();this.undo=undefined;this.host.removeAttribute('aria-busy');
    this.host.onclick=this.host.onchange=null;
    this.tasks.clear();this.rows.clear();this.ranges.clear();this.projects=[];
  }
}
