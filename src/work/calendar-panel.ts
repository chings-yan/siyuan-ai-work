import {showTaskReceipt} from '../todos/task-create.ts';
import type {TaskColors} from './task-color.ts';
import {canDismiss} from './dismissible-menu.ts';
import {trapDialogKey} from './dialog-focus.ts';
import {taskLabels} from '../todos/labels.ts';
import {markPluginRoot,scopePluginStyles} from '../plugin-identity.ts';
import {todayKey} from '../todos/date.ts';
import {minutes,planLabel} from '../todos/timing.ts';
import {dueItems,visibleDays,type Due} from './calendar-due.ts';
import {shiftPeriod} from './calendar-trends.ts';
import type {WorkGroupScope} from '../todos/types.ts';
import type {TodoService} from '../todos/service.ts';
import type {CalendarEntry,CalendarHistory} from './calendar-history.ts';
import type {CalendarUsage} from './calendar-usage.ts';
import {taskStyle} from './task-tint.ts';
import {pageIcon} from './page-icons.ts';
import type {DailyNoteLinks} from './daily-notes.ts';
import {CalendarPlan} from './calendar-plan.ts';
import type {TaskFocusPort} from './task-focus-controls.ts';
import {visibleStart,type OpenProjectTimeline,type PlanIntent,type PlanView,type ScheduleService} from './calendar-schedule.ts';
import {planStyles} from './calendar-plan-styles.ts';
import {calendarStyles} from './calendar-styles.ts';
import {watchDialog} from './viewport.ts';

type Item=CalendarEntry|Due;
interface CalendarPort {
  doc:Document; name:string; now?:()=>Date; initialDay?:string; host?:HTMLElement;
  history:Pick<CalendarHistory,'month'|'clearMonth'>;
  usage:Pick<CalendarUsage,'enabled'|'setEnabled'|'stop'>;
  todos:Pick<TodoService,'read'|'kernel'>&Partial<ScheduleService>;
  taskColors?:TaskColors;
  taskFocus?:TaskFocusPort;
  dailyNotes?:DailyNoteLinks;
  openProjectTimeline?:OpenProjectTimeline;
  plan?:boolean; intent?:PlanIntent; tasksChanged?(activityChanged:boolean):void;
  projectNames?():ReadonlyMap<string,string>|undefined;
  works?(id?:string):Promise<{id:string;title:string;unavailable?:boolean}[]>;
  verifyGroupWork?(id:string,group:WorkGroupScope):Promise<boolean>;
  open(item:CalendarEntry,current:()=>boolean):Promise<void>;
  openTask(id:string,current:()=>boolean):Promise<void>;
  editTask?(id:string,group:WorkGroupScope|undefined,changed:()=>void):void;
  openSource?(id:string,current:()=>boolean):Promise<void>;
  addTask(day:string,category?:string):void;
  closed(day:string,changed:boolean,category?:string,tasksDirty?:boolean):void;
}
const labels={reading:'阅读',document:'文档',task:taskLabels.tasks};
const kinds=['reading','document','task'] as const;
const weekdays='一二三四五六日';
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);
const dateOf=(day:string)=>new Date(day+'T12:00:00');
const shortTime=(ms:number)=>{
  if(!ms)return '0 分钟';
  const m=Math.floor(ms/60000);
  if(!m)return Math.max(1,Math.floor(ms/1000))+' 秒';
  return m<60?m+' 分钟':Math.floor(m/60)+' 小时'+(m%60?' '+(m%60)+' 分钟':'');
};
const total=(items:Iterable<Item>)=>{
  let ms=0,chars=0;
  for(const item of items)if(item.kind!=='task'){ms+=item.activeMs??0;chars+=item.inputChars??0;}
  return shortTime(ms)+' · 输入 '+chars.toLocaleString('zh-CN')+' 字';
};
const badge=(type:Item['kind'])=>'<i aria-hidden="true" data-dot="'+type+'"></i>';
const button=(action:string,body:string,label:string)=>`<button type="button" data-cal="${action}" title="${label}" aria-label="${label}">${body}</button>`;

export const shiftMonth=(day:string,by:number)=>shiftPeriod('month',day,by);

export class CalendarPanel {
  private el:HTMLElement;
  private releaseDialog?:()=>void;
  private day:string;
  private plan?:CalendarPlan;
  private planView?:PlanView;
  private category?:string;
  private previous:HTMLElement|null;
  private days=new Map<string,Item[]>();
  private limit=40;
  private enabled=new Set<Item['kind']>(kinds);
  private generation=0;
  private changed=false;
  private tasksDirty=false;
  private opening=false;
  private disposed=false;
  private loading=false;
  private error='';
  private get today(){return todayKey(this.port.now?.()??new Date());}
  constructor(private port:CalendarPort){
    port.usage.stop();
    this.day=port.initialDay||this.today;
    this.planView=port.intent?.view;
    this.category=port.intent?.category;
    const doc=port.doc;
    this.previous=port.host?null:doc.activeElement as HTMLElement|null;
    const el=this.el=doc.createElement(port.host?'section':'dialog');
    markPluginRoot(el,port.name);
    el.className='hwb-calendar';
    el.toggleAttribute('data-inline',!!port.host);
    el.setAttribute('aria-label','日历');
    const group=port.intent?.group;
    const title=group?'<div class="cal-title"><strong>日历</strong><small data-cal-group hidden></small></div>':'<strong>日历</strong>';
    const canPlan=port.todos.reschedule&&port.todos.add&&port.todos.toggle;
    el.innerHTML=`<style>${scopePluginStyles(calendarStyles,port.name)}</style>
      <header>${title}<small data-month-overview aria-live="polite"></small>${canPlan?'<button type="button" data-cal="activity" aria-pressed="true">返回日程</button>':''}
        <small data-summary></small>
        ${button('settings',pageIcon('settings'),'记录设置')}${port.host?'':button('close','×','关闭日历')}</header>
      <div data-options hidden>
        <label><input type="checkbox" data-record>记录阅读和文档使用情况</label>
        <p>只记标题、标识、时间和输入字数，不保存正文。失焦或 90 秒无操作后暂停。按上屏文字计数，粘贴和删除不计。</p>
        ${button('clear','清除本月记录','清除当前显示月份的使用记录')}
        <span data-check hidden>仅清除本月记录，保留笔记和任务。${button('cancel','取消','取消清除')}${button('confirm','确认清除','确认清除')}</span>
      </div>
      <div data-schedule hidden></div>
      <div class="cal-body">
        <section class="cal-month" aria-label="月历">
          <div class="cal-head"><strong data-month></strong>
            ${button('prev',pageIcon('back'),'上个月')}${button('today','今天','回到今天')}${button('next',pageIcon('next'),'下个月')}</div>
          <div class="cal-week" aria-hidden="true">${[...weekdays].map(w=>'<span>'+w+'</span>').join('')}</div>
          <div class="cal-grid" role="group" aria-label="选择日期"></div>
          <div class="cal-legend" role="group" aria-label="显示记录类型">${kinds.map(k=>`<button data-filter="${k}" type="button" aria-pressed="true">${badge(k)}${labels[k]}</button>`).join('')}</div>
        </section>
        <section class="cal-agenda" aria-label="当日活动">
          <div class="cal-head"><strong data-day></strong>${button('add',pageIcon('create')+taskLabels.create,'为选中日期'+taskLabels.create)}</div>
          <div data-stats></div>${group?'<div data-task-group></div>':''}<div data-items></div>
        </section>
      </div><footer><span role="status"></span>${button('retry','重试','重新读取日历')}</footer>`;
    if(group){
      const label=this.get('[data-cal-group]');
      label.textContent=group.works.get(group.workId??'')||group.name||'未分组';
      label.title='项目范围 · '+label.textContent;
    }
    this.get('[data-cal=settings]').setAttribute('aria-expanded','false');
    this.get<HTMLInputElement>('[data-record]').checked=port.usage.enabled;
    this.get<HTMLInputElement>('[data-record]').onchange=()=>{
      const c=this.get<HTMLInputElement>('[data-record]');
      try{port.usage.setEnabled(c.checked);this.changed=true;this.render();}catch{c.checked=port.usage.enabled;this.status('无法保存设置，请检查本机存储。');}
    };
    el.onclick=e=>{
      if(!port.host)e.stopPropagation();
      if(e.target===el){
        if(port.host)return;
        const b=el.getBoundingClientRect();
        if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom){if(!this.plan?.blocked)this.dispose();}
      }else{
        const target=(e.target as Element)?.closest?.('button');
        if(target&&!target.disabled)void this.handle(target);
      }
    };
    el.onkeydown=e=>this.key(e);
    if(port.host)port.host.append(el);
    else {
      const dialog=el as HTMLDialogElement;
      this.releaseDialog=watchDialog(dialog,'--cal-safe-top');
      dialog.oncancel=e=>{e.preventDefault();this.escape();};
      dialog.onclose=()=>this.dispose();
      doc.body.append(dialog);
      if(dialog.showModal)dialog.showModal();else dialog.open=true;
    }
    if(port.plan!==false&&canPlan)this.showPlan(true,port.intent);else{void this.load();if(!port.host)this.focus();}
  }
  private get<T extends HTMLElement=HTMLElement>(key:string){return this.el.querySelector<T>(key)!;}
  snapshot(){
    return {day:this.plan?.day??this.day,view:this.plan?.currentView??this.planView,
      category:this.plan?this.plan.category:this.category,planning:!!this.plan};
  }
  canLeave(silent=false){
    if(this.disposed)return true;
    if(this.opening){
      if(!silent)this.status('当前操作尚未完成，请稍后再切换。');
      return false;
    }
    return this.plan?.canLeave(silent)??true;
  }
  focus(){
    if(this.el.hasAttribute('data-quick-plan')){
      const root=this.get('[data-schedule]');
      if(!root.contains(this.port.doc.activeElement))
        root.querySelector<HTMLElement>('input,button')?.focus({preventScroll:true});
      return;
    }
    this.get(this.plan?'[data-cal=activity]':'[data-date][tabindex="0"]')?.focus({preventScroll:true});
  }
  private showPlan(active:boolean,intent?:PlanIntent,add=false){
    if(active===!!this.plan||this.plan?.blocked)return;
    const root=this.get('[data-schedule]');
    const activity=this.get('[data-cal=activity]');
    activity.setAttribute('aria-pressed',String(!active));
    activity.textContent=active?'使用记录':'返回日程';
    for(const key of ['.cal-body','[data-summary]','[data-cal=settings]','footer'])this.get(key).hidden=active;
    this.get('[data-options]').hidden=true;this.get('[data-cal=settings]').setAttribute('aria-expanded','false');
    this.confirm(false);root.hidden=!active;
    this.el.toggleAttribute('data-planning',active);
    const overview=this.get('[data-month-overview]');
    overview.replaceChildren();
    const group=this.port.intent?.group;
    if(group)this.get('[data-cal-group]').hidden=!active;
    if(active){
      this.generation++;this.days.clear();
      this.get('[data-items]').replaceChildren();this.get('.cal-grid').replaceChildren();
      if(intent?.kind==='new'||intent?.kind==='edit'){
        this.el.setAttribute('data-quick-plan','');
        this.el.toggleAttribute('data-project-edit',intent.kind==='edit'&&!!intent.timelineWorkId&&!this.port.host);
        this.el.setAttribute('aria-label',intent.kind==='new'?taskLabels.create:taskLabels.edit);
        this.get('header').hidden=true;
      }
      if(!this.el.querySelector('style[data-plan-css]')){
        const sheet=this.port.doc.createElement('style');
        sheet.setAttribute('data-plan-css','');sheet.textContent=scopePluginStyles(planStyles,this.port.name);
        this.el.append(sheet);
      }
      this.plan=new CalendarPlan(root,this.day,{
        dailyNotes:this.port.dailyNotes,afterNote:()=>{if(!this.port.host)this.dispose(false);},
        api:this.port.todos as ScheduleService,taskColors:this.port.taskColors,today:()=>this.today,taskFocus:this.port.taskFocus,overview,projectNames:this.port.projectNames,
        verifyGroupWork:this.port.verifyGroupWork,works:this.port.works,
        openProjectTimeline:intent?.kind==='edit'?intent.openProjectTimeline:this.port.openProjectTimeline,
        // Opening a single day's overflow is a one-off action. Remember only
        // the view chosen on Home or explicitly selected inside this dialog.
        selectView:view=>{this.planView=view;},
        close:()=>this.dispose(),
        quickReceipt:(message,id)=>{
          const {name,doc,openTask}=this.port;
          showTaskReceipt(doc,name,message,id,key=>openTask(key,()=>true));
        },
        changed:()=>{if(this.disposed)this.port.tasksChanged?.(false);else this.tasksDirty=true;},
        open:async id=>{await this.port.openTask(id,()=>!this.disposed);if(!this.port.host)this.dispose(false);},
        openSource:this.port.openSource?async id=>{await this.port.openSource!(id,()=>!this.disposed);if(!this.port.host)this.dispose(false);}:undefined,
      },intent??{kind:'browse',view:this.planView,category:this.category,group});
      if(add)this.plan.addOnDay();
    }else{
      this.day=this.plan!.day;this.category=this.plan!.category;
      if(this.port.host)this.planView=this.plan!.currentView;
      this.plan!.dispose();this.plan=undefined;this.limit=40;
      void this.load();
    }
    if(!this.port.host)this.focus();
  }
  private status(text=''){
    this.get('footer [role=status]').textContent=text||this.error||(!this.port.usage.enabled?'记录已暂停，历史与任务仍可查看。':'');
    this.get('[data-cal=retry]').hidden=!this.error;
  }
  private async load(){
    const month=this.day.slice(0,7),version=++this.generation;
    const current=()=>!this.disposed&&version===this.generation;
    this.days.clear();this.error='';this.loading=true;this.render();
    // The activity ledger is global. Scope only dated tasks, and retain the
    // historical all-tasks view when no workspace group is selected.
    const group=this.port.intent?.group;
    const [activity,tasks]=await Promise.allSettled([this.port.history.month(month),
      dueItems(this.port.todos,month,current,group,group?this.category:undefined)]);
    if(!current())return;
    const failed:string[]=[],each=visibleDays(month+'-01',month+'-31');
    for(const [index,res] of [activity,tasks].entries()){
      if(res.status==='rejected'){failed.push(index===0?'使用记录':'任务');continue;}
      for(const row of res.value){
        each(row.day,row.kind==='task'?row.endDay:undefined,date=>{
          const items=this.days.get(date)??[];
          items.push(row);this.days.set(date,items);
        });
      }
    }
    if(failed.length)this.error=failed.join('和')+'暂时无法读取。';
    this.loading=false;this.render();
  }
  private select(day:string,focus=false){
    const d=dateOf(day);
    if(d.getFullYear()<1000||d.getFullYear()>9999||!Number.isFinite(d.valueOf()))return;
    const moved=this.day.slice(0,7)!==day.slice(0,7);
    this.day=day;this.limit=40;this.confirm(false);
    if(moved)void this.load();else this.render();
    if(focus)this.focus();
  }
  private render(){
    const active=this.get('.cal-grid').contains(this.port.doc.activeElement);
    const date=dateOf(this.day),year=date.getFullYear(),m=date.getMonth();
    this.get('[data-month]').textContent=year+' 年 '+(m+1)+' 月';
    this.get('[data-day]').textContent=(m+1)+' 月 '+date.getDate()+' 日 · 周'+weekdays[(date.getDay()+6)%7];
    const today=this.today;
    const offset=(new Date(year,m,1,12).getDay()+6)%7;
    const count=new Date(year,m+1,0,12).getDate();
    const html:string[]=[];
    const visible:Item[]=[];
    let activeDays=0;
    for(let n=1;n<=count;n++){
      const day=this.day.slice(0,8)+String(n).padStart(2,'0');
      const items=(this.days.get(day)??[]).filter(item=>this.enabled.has(item.kind));
      const dots=kinds.filter(k=>items.some(row=>row.kind===k));
      const hint=dots.map(k=>labels[k]+items.filter(row=>row.kind===k).length+'项').join('，');
      if(items.some(item=>item.kind!=='task'))activeDays++;
      for(const item of items)if(n===1||item.day===day)visible.push(item);
      html.push(`<button type="button" data-date="${day}" aria-label="${day}${hint?'，'+hint:''}" ${day===today?'aria-current="date"':''} aria-pressed="${day===this.day}" tabindex="${day===this.day?0:-1}" ${n===1?'style="grid-column-start:'+(offset+1)+'"':''}><span>${n}</span><small>${dots.map(badge).join('')}</small></button>`);
    }
    this.get('.cal-grid').innerHTML=html.join('');
    if(active)this.focus();
    const summary=this.enabled.size===1&&this.enabled.has('task')
      ?'本月 '+visible.length+' 项任务 · 已完成 '+visible.filter(i=>i.kind==='task'&&i.done).length+' 项'
      :'本月 '+activeDays+' 天 · '+total(visible);
    this.get('[data-summary]').textContent=this.loading?'读取中…':summary;
    const items=this.days.get(this.day)??[];
    const selected=items.filter(item=>this.enabled.has(item.kind));
    this.get('[data-stats]').textContent=selected.some(i=>i.kind!=='task')?total(selected):'';
    const scope=this.port.intent?.group;
    if(scope){
      const label=this.get('[data-task-group]');
      label.hidden=!this.enabled.has('task');
      label.textContent='任务 · '+(scope.works.get(scope.workId??'')||scope.name||'未分组')+(this.category===undefined?'':' / '+(this.category||'无标签'));
      label.title=label.textContent;
    }
    const list=this.get('[data-items]');
    const output:string[]=[];
    const indices=new Map(items.map((row,index)=>[row,index]));
    let more=false;
    for(const kind of kinds){
      const group=items.filter(i=>i.kind===kind);
      if(!this.enabled.has(kind)||!group.length)continue;
      if(kind==='task'){
        // Order just the selected day before pagination. Keep data-item
        // pointing at the unmodified source index for edit and jump actions.
        const start=(row:Due)=>visibleStart({day:row.day,endDay:row.endDay,
          start:row.time?minutes(row.time):undefined,end:row.endTime?minutes(row.endTime):undefined},this.day)??-1;
        (group as Due[]).sort((a,b)=>start(a)-start(b)||Number(a.done)-Number(b.done));
      }
      output.push(`<h3>${badge(kind)}${labels[kind]} <small>${group.length}</small></h3>`);
      if(group.length>this.limit)more=true;
      for(const item of group.slice(0,this.limit)){
        const task=item.kind==='task';
        const icon=task?'checklist':item.kind==='reading'?'book':'document';
        const info=task?(item.done?'已完成':item.inProgress?'进行中':'计划')+
          (item.endDay?' · '+escape(planLabel({due:item.day+(item.time?'T'+item.time:''),endDay:item.endDay,endTime:item.endTime})):item.time?' · '+item.time+(item.endTime?'–'+item.endTime:''):'')+
          (item.deadline?' · 截止 '+escape(item.deadline.replace('T',' ')):'')+
          (item.category?' · '+escape(item.category):''):total([item]);
        const index=indices.get(item);
        const main=`<button type="button" data-item="${index}"${task?taskStyle(item):''} ${task?'title="编辑任务" aria-haspopup="dialog"':''} ${task&&item.done?'data-done':''}>
          ${pageIcon(icon)}<span><b>${escape(item.title)}</b><small>${info}</small></span>${pageIcon('next')}</button>`;
        output.push(task&&item.source&&this.port.openSource?
          `<div class="cal-linked">${main}<button type="button" data-source="${index}">查看来源</button></div>`:main);
      }
    }
    if(more)output.push(button('more','显示更多','显示更多当日记录'));
    list.innerHTML=output.join('')||`<div class="cal-empty">${this.loading?'正在读取…':this.error?'暂无可显示的记录':items.length?'所选类型没有记录':this.day>today?'这天还没有安排':this.port.usage.enabled?'这天还没有记录':'记录已暂停'}${!this.loading&&!items.length&&!this.error&&this.day<=today&&this.port.usage.enabled?'<small>在阅读页读书或打开思源文档后，这里会留下记录。</small>':''}</div>`;
    this.status();
  }
  private confirm(on:boolean){
    this.get('[data-check]').hidden=!on;this.get('[data-cal=clear]').hidden=on;
    if(on)this.get('[data-cal=cancel]').focus();
  }
  private async handle(b:HTMLButtonElement){
    const {cal,date,filter,item,source}=b.dataset;
    if(this.plan?.blocked)return;
    if(cal==='close'){this.dispose();return;}
    if(this.opening)return;
    if(cal==='activity'){this.showPlan(!this.plan);return;}
    if(this.plan)return;
    if(date){this.select(date,true);return;}
    if(filter){
      const k=filter as Item['kind'];
      if(this.enabled.has(k)){
        if(this.enabled.size===1){this.status('至少保留一种记录。');return;}
        this.enabled.delete(k);
      }else this.enabled.add(k);
      b.setAttribute('aria-pressed',String(this.enabled.has(k)));this.render();return;
    }
    switch(cal){
      case 'prev':case 'next':this.select(shiftMonth(this.day,cal==='prev'?-1:1));return;
      case 'today':this.select(this.today,true);return;
      case 'retry':void this.load();return;
      case 'more':{
        const shown=new Set([...this.el.querySelectorAll<HTMLElement>('[data-item]')].map(row=>row.dataset.item));
        this.limit+=40;this.render();
        [...this.el.querySelectorAll<HTMLElement>('[data-item]')].find(row=>!shown.has(row.dataset.item))?.focus();
        return;
      }
      case 'add':
        if(this.port.host&&this.get('[data-cal=activity]'))this.showPlan(true,undefined,true);
        else{if(!this.port.host)this.dispose();this.port.addTask(this.day,this.category);}
        return;
      case 'settings':{
        const box=this.get('[data-options]');box.hidden=!box.hidden;this.confirm(false);
        b.setAttribute('aria-expanded',String(!box.hidden));return;
      }
      case 'clear':case 'cancel':this.confirm(cal==='clear');return;
      case 'confirm':
        this.opening=true;
        // Closing while the write is pending still refreshes Home. Its
        // read queues behind the clear on the same calendar-history key.
        this.changed=true;
        try{await this.port.history.clearMonth(this.day.slice(0,7));if(!this.disposed){this.confirm(false);await this.load();this.focus();}}
        catch{if(!this.disposed)this.status('记录未清除，请重试。');}finally{this.opening=false;}
        return;
    }
    if(item===undefined&&source===undefined)return;
    const row=this.days.get(this.day)?.[Number(item??source)];if(!row)return;
    this.opening=true;this.status('正在打开…');
    const current=()=>!this.disposed;
    try{
      if(source!==undefined){
        if(row.kind!=='task'||!row.source||!this.port.openSource)throw Error();
        await this.port.openSource(row.source,current);
      }else if(row.kind==='task'&&this.port.editTask){
        this.port.editTask(row.id,this.port.intent?.group,()=>{
          if(!current())return;
          this.tasksDirty=true;
          void this.load();
        });
        this.status();return;
      }else if(row.kind==='task')await this.port.openTask(row.id,current);
      else await this.port.open(row,current);
      if(!this.port.host)this.dispose(false);
      else if(current())this.status();
    }catch{if(current())this.status('无法打开这条记录。请检查原文或项目关联是否仍然可用。');}
    finally{this.opening=false;}
  }
  private escape(){
    if(this.plan?.escape())return true;
    if(!this.get('[data-check]').hidden){
      this.confirm(false);this.get('[data-cal=clear]').focus({preventScroll:true});
    }else if(!this.get('[data-options]').hidden){
      this.get('[data-options]').hidden=true;
      const button=this.get('[data-cal=settings]');
      button.setAttribute('aria-expanded','false');button.focus({preventScroll:true});
    }else if(!this.port.host)this.dispose();
    else return false;
    return true;
  }
  private key(e:KeyboardEvent){
    if(e.key==='Escape'){
      if(canDismiss(e)&&this.escape()){e.preventDefault();e.stopPropagation();}
      return;
    }
    if(e.key==='Tab'){
      const layer=this.el.querySelector<HTMLElement>('.plan-overlay');
      if(layer||!this.port.host)trapDialogKey(e,layer??this.el,false,()=>{});
      return;
    }
    if(this.opening||!(e.target as HTMLElement)?.hasAttribute('data-date'))return;
    const steps:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
    if(!(e.key in steps)&&!['PageUp','PageDown'].includes(e.key))return;
    e.preventDefault();e.stopPropagation();
    if(e.key in steps){
      const d=dateOf(this.day);d.setDate(d.getDate()+steps[e.key]);this.select(todayKey(d),true);
    }else this.select(shiftMonth(this.day,e.key==='PageUp'?-1:1),true);
  }
  dispose(restore=true){
    if(this.disposed)return;
    this.disposed=true;this.generation++;this.days.clear();
    if(this.plan){this.day=this.plan.day;this.category=this.plan.category;this.plan.dispose();this.plan=undefined;}
    this.el.onclick=this.el.onkeydown=null;
    this.get('[data-record]').onchange=null;
    if(!this.port.host){
      const dialog=this.el as HTMLDialogElement;
      this.releaseDialog?.();this.releaseDialog=undefined;
      dialog.oncancel=dialog.onclose=null;
      if(dialog.open)dialog.close?.();
    }
    this.el.remove();this.el.replaceChildren();
    this.port.closed(this.day,this.changed&&!this.tasksDirty,this.category,this.tasksDirty);
    if(this.tasksDirty)this.port.tasksChanged?.(this.changed);
    if(restore&&this.previous?.isConnected)this.previous.focus({preventScroll:true});
    this.previous=null;
  }
}
