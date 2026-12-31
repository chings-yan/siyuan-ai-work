import {createActions,taskCreateFields} from '../todos/task-create.ts';
import {quickChild} from '../todos/quick-child.ts';
import type {ScheduleReview} from '../todos/schedule-review.ts';
import {confirmProjectMove} from '../todos/project-move-warning.ts';
import type {TaskColors} from './task-color.ts';
import {taskNameField} from '../todos/task-name.ts';
import {dismissIcon} from '../todos/task-window.ts';
import {DocumentPicker,documentField} from '../todos/document-picker.ts';
import {bindDependencies,dependencyChanges} from '../todos/dependency-picker.ts';
import {taskDestination,taskLabels} from '../todos/labels.ts';
import {bindTimeFields,focusTimeError,timeFields,timeFieldValues} from '../todos/time-fields.ts';
import {endDayInput,readEndDay} from '../todos/schedule-inputs.ts';
import {timingError} from '../todos/timing.ts';
import {categoryInput,categoryName,categoryNames,bindCategory} from '../category.ts';
import {isValidDocumentRootId as validId} from '../core.ts';
import type {WorkGroupScope} from '../todos/types.ts';
import {action,safe} from './calendar-plan-view.ts';
import {taskFocusButton,updateTaskFocusButton,type TaskFocusPort} from './task-focus-controls.ts';
import {checkDay,fieldsFor,minutes,timeString,type ScheduleRow,type ScheduleService,type Slot} from './calendar-schedule.ts';

function workspace(group:WorkGroupScope,row?:ScheduleRow){
  const works=group.choices??group.works,name=safe(group.name||'未分组');
  if(row)return '<small class="plan-owner">'+name+' · '+safe(group.works.get(row.meta?.workId??'')||'项目暂不可用')+'</small>';
  const options=Array.from(works,([id,title])=>'<option value="'+safe(id)+'">'+safe(title)+'</option>').join('');
  return '<label>所属项目<select name="work" aria-label="所属项目"><option value="">'+taskLabels.unassigned+'</option>'+options+'</select></label>';
}

export type PlanWorks=(id?:string)=>Promise<{id:string;title:string;unavailable?:boolean;completed?:boolean}[]>;
export class PlanEditor {
  readonly documents?:DocumentPicker;
  get renamed(){
    const input=this.form.querySelector<HTMLInputElement>('[name=taskName]');
    return !!input&&input.value.trim()!==this.row?.task.title;
  }
  get workId(){
    const select=this.field('work');
    return select?select.value||undefined:this.row?.meta?.workId;
  }
  get reassigned(){return !!this.row&&this.workId!==this.row.meta?.workId;}
  get edited(){return this.reassigned||this.renamed||this.form.hasAttribute('data-edited')||!!this.documents?.dirty;}
  readonly form:HTMLFormElement;
  private releaseChild?:()=>void;
  private movePrompt?:AbortController;
  private ready:boolean;
  private loadingWorks=false;
  private unwatchFocus?:()=>void;
  private previousStart?:number;
  constructor(host:HTMLElement,api:ScheduleService,slot:Slot,readonly row?:ScheduleRow,
      category?:string,names:readonly string[]=[],private readonly group?:WorkGroupScope,private readonly works?:PlanWorks,canOpenSource=false,
      focus?:TaskFocusPort,canOpenTimeline=false,private readonly optionalPlan=false,colors?:TaskColors,changed?:(removed?:string)=>void,verifyParent?:()=>Promise<void>,viewChild?:(id:string)=>Promise<void>){
    const editing=!!row;
    this.ready=editing;
    this.previousStart=slot.start??540;
    const form=this.form=host.ownerDocument.createElement('form');
    form.className='plan-editor';
    if(!editing)form.dataset.taskCreate='';
    form.setAttribute('aria-label',editing?taskLabels.edit:taskLabels.create);
    form.noValidate=true;
    const start=timeString(this.previousStart);
    const end=slot.start===undefined?'10:00':slot.end!==undefined&&slot.end<1440?timeString(slot.end):'';
    const owner=row?.meta?.workId;
    const current=owner?group?.works.get(owner)||row?.projectName||'项目':taskLabels.unassigned;
    const assign='<label data-plan-owner>所属项目'+action('assign','<span>'+safe(current)+'</span>',editing?'更改项目':'选择项目')+'</label>';
    const title='<strong>'+(editing?taskLabels.edit:taskLabels.create)+'</strong>';
    const ownerField=group&&(!row||!works)?workspace(group,row):works?assign:
      '<small class="plan-owner">所属项目 · '+safe(current)+'</small>';
    const schedule=
      '<div class="plan-pair plan-dates"><label>'+(editing?'开始日期':'计划日期')+'<input type="date" name="date" value="'+(optionalPlan?'':slot.day)+'"'+(optionalPlan?'':' required')+'></label>'+
      endDayInput(slot.day,slot.endDay)+
      '<label class="plan-check"><input name="allDay" type="checkbox" '+(slot.start===undefined?'checked':'')+'>全天</label></div>'+
      '<div class="plan-times"><div class="plan-pair"><label>开始时间<input name="start" type="time" value="'+start+'"></label>'+
      '<label>结束时间（可选）<input name="end" type="time" value="'+end+'"></label></div>'+
      '<label class="plan-check"><input name="midnight" type="checkbox" '+(slot.end===1440?'checked':'')+'>至结束日 24:00</label></div>'+
      timeFields(row?.meta);
    form.innerHTML='<div class="plan-heading">'+title+
      (focus&&row&&!row.task.done?taskFocusButton(focus.getState(row.task.id),false)+
      '<small role="status" data-plan-focus-status></small>':'')+action('dismiss',dismissIcon,'关闭')+'</div>'+
      (row?'<div class="plan-pair">'+taskNameField(api.kernel,row.task,safe(row.task.title))+
        '<label class="plan-check plan-star"><input name="important" type="checkbox" '+(row.meta?.important?'checked':'')+'>重要</label></div>'+
        schedule+'<div class="plan-pair">'+ownerField+'<label>任务标签'+categoryInput('category',row.meta?.category)+'</label></div>'+
        (api.documents?documentField:'')+
        '<label>备注<textarea name="note" maxlength="500" rows="2" placeholder="选填，仅显示在工作台">'+safe(row.meta?.note||'')+'</textarea></label>':
        taskCreateFields(ownerField,{schedule}))+
      (editing?'':'<div class="plan-book">正在读取收集箱…</div>')+
      (row?'<div class="plan-extras">'+(!row.task.done?action('quick-child','＋ 子任务'):'')+(canOpenTimeline?action('timeline','查看项目时间线'):'')+
        action('original','查看任务原文')+
        (row.meta?.source&&canOpenSource?action('source','查看来源'):'')+
        action('toggle',row.task.done?taskLabels.reopen:row.meta?.repeat?taskLabels.completeOnce:taskLabels.complete)+
        (row.meta?.repeat&&!row.task.done?action('skip-repeat',taskLabels.skipOnce):'')+
        (row.meta?.due?action('unschedule','移出日历'):'')+'</div>':'')+
      '<div class="plan-submit"><div class="plan-error" role="alert"></div>'+
      (editing?action('cancel','取消')+'<button type="submit" data-plan="save">保存</button>':
        createActions('data-plan="cancel"','data-plan="save"'))+'</div>';
    host.append(form);
    if(row&&api.documents)this.documents=new DocumentPicker(form,api.documents,row.task);
    const tag=this.field('category');
    const removed=(name:string)=>{
      if(tag.value===name)tag.value='';
      if(row?.meta?.category===name)row.meta={...row.meta,category:undefined};
      names=names.filter(n=>n!==name);
      updateSuggestions(names);
      changed?.(name);
    };
    const updateSuggestions=bindCategory(tag,names,colors,removed);
    const child=form.querySelector<HTMLButtonElement>('[data-plan=quick-child]');
    if(row&&child)child.onclick=e=>{
      e.preventDefault();e.stopPropagation();
      if(this.reassigned){this.error('请先保存项目归属，再添加子任务。');return;}
      this.releaseChild=quickChild(child,api,row.task,row.meta,{
        host,colors,group:this.group,project:form.querySelector('[data-plan=assign] span')?.textContent||current,filter:category,current:()=>form.isConnected,
        removed,verify:verifyParent,view:viewChild,changed:(_,dirty)=>{this.releaseChild=undefined;if(dirty)changed?.();}
      });
    };
    bindTimeFields(form);
    if(row)bindDependencies(form,api,row.task,row.meta);
    // Watch only the open editor, never each event on the board. Keep the
    // same button and input nodes when the toolbar or a peer changes state.
    if(focus&&row&&!row.task.done){
      const button=form.querySelector<HTMLButtonElement>('[data-task-focus]')!;
      this.unwatchFocus=focus.subscribe(()=>{
        if(form.isConnected&&updateTaskFocusButton(button,focus.getState(row.task.id)))this.focusResult('');
      });
    }
    if(row)form.oninput=e=>{
      const key=(e.target as HTMLInputElement).name;
      if(key!=='taskName'&&key!=='work')form.dataset.edited='';
    };
    form.onchange=e=>{
      const key=(e.target as HTMLInputElement).name;
      if(key==='taskName')return;
      if(key==='work'){
        const timeline=form.querySelector<HTMLElement>('[data-plan=timeline]');
        if(timeline)timeline.hidden=this.reassigned;
        form.querySelector('.plan-error')!.textContent='';
        return;
      }
      if(row)form.dataset.edited='';
      if(key==='end'&&this.field('end').value==='00:00'){
        this.field('midnight').checked=true;this.field('end').value='';
      }
      if(key==='start'&&this.field('start').value){
        const begin=minutes(this.field('start').value),finish=this.end();
        const spansDays=this.field('endDay').value>this.field('date').value;
        if(!spansDays&&finish!==undefined&&this.previousStart!==undefined&&finish>this.previousStart){
          const next=Math.min(1440,begin+finish-this.previousStart);
          this.field('midnight').checked=next===1440;
          this.field('end').value=next===1440?'':timeString(next);
        }
        this.previousStart=begin;
      }
      this.sync();
    };
    this.sync();
    this.field(row?'date':'title').focus();
    if(!editing)void this.destination(api,names.length?undefined:updateSuggestions);
    else if(!group && row?.meta?.workId && works)void this.showOwner(row.meta.workId,works);
  }
  focusResult(message:string){
    this.form.querySelector<HTMLElement>('[data-plan-focus-status]')!.textContent=message;
  }
  dispose(){this.releaseChild?.();this.movePrompt?.abort();this.documents?.dispose();this.unwatchFocus?.();this.unwatchFocus=undefined;}
  private async showOwner(id:string,works:PlanWorks){
    const label=this.form.querySelector<HTMLElement>('[data-plan=assign] span')!;
    // Only resolve the selected task's owner. Keep editing available if it is offline.
    let title='';
    try {
      if(validId(id))title=(await works(id)).find(w=>w.id===id&&!w.unavailable)?.title??'';
    }catch{ /* Keep the existing assignment. */ }
    if(label.isConnected){
      label.textContent=title||'项目暂不可用';
      label.parentElement!.title='更改项目 · '+label.textContent;
      if(!title)this.form.querySelector('[data-plan=timeline]')?.remove();
    }
  }
  private field(name:string){return this.form.elements.namedItem(name) as HTMLInputElement;}
  private end(){
    const val=this.field('end').value;
    return this.field('midnight').checked?1440:val?minutes(val):undefined;
  }
  private sync(){
    const unscheduled=this.optionalPlan&&!this.field('date').value;
    this.field('endDay').min=this.field('date').value;
    this.field('endDay').disabled=unscheduled;
    this.field('allDay').disabled=unscheduled;
    this.form.querySelector<HTMLElement>('.plan-times')!.hidden=unscheduled||this.field('allDay').checked;
    this.field('end').disabled=this.field('midnight').checked;
    this.setSaving(false);
  }
  setSaving(locked:boolean){
    this.form.querySelector<HTMLButtonElement>('[data-plan=save]')!.disabled=locked||!this.ready||this.loadingWorks;
    this.form.inert=locked;
  }
  async chooseWork(){
    const button=this.form.querySelector<HTMLButtonElement>('[data-plan=assign]');
    if(!button||!this.works||this.loadingWorks)return;
    this.loadingWorks=true;
    button.disabled=true;
    this.setSaving(false);
    try{
      const rows=await this.works();
      if(!this.form.isConnected)return;
      const current=this.row?.meta?.workId;
      const options=rows.filter(w=>!w.unavailable&&validId(w.id)&&(!w.completed||w.id===current));
      if(!options.length&&!current){
        this.error(this.row?'没有可用项目，请先新建项目。':'没有可用项目，可直接添加到收集箱。');return;
      }
      const select=this.form.ownerDocument.createElement('select');
      select.name='work';
      select.setAttribute('aria-label','归属');
      // An offline or archived original is still the selected value until
      // the user explicitly chooses another project or the inbox.
      select.innerHTML='<option value="">'+taskLabels.unassigned+'</option>'+
        (current&&!options.some(w=>w.id===current)?'<option value="'+safe(current)+'">原项目（暂不可用）</option>':'')+
        options.map(w=>'<option value="'+w.id+'">'+safe(w.title)+'</option>').join('');
      select.value=current??'';
      button.replaceWith(select);
      this.form.querySelector('.plan-error')!.textContent='';
      select.focus();
      try{select.showPicker?.();}catch{/* User activation can expire during lookup. */}
    }catch{
      if(this.form.isConnected)this.error(this.row?'暂时无法读取项目，请重试。原归属已保留。':'暂时无法读取项目，可重试或直接添加到收集箱。');
    }finally{
      this.loadingWorks=false;
      button.disabled=false;
      if(this.form.isConnected)this.setSaving(false);
    }
  }
  async prepareMove(review:ScheduleReview){
    const target=this.workId;
    const verify=async()=>{
      if(target&&!(await this.works?.(target))?.some(w=>w.id===target&&!w.unavailable))
        throw Error('项目暂不可用，请重新选择归属。');
      if(!review.current()||!this.form.isConnected)throw Error('已关闭任务编辑。');
    };
    await verify();
    review.confirmMove=async impact=>{
      const host=this.form.parentElement;
      if(!host||!review.current())return false;
      const destination=target?'「'+this.form.querySelector<HTMLSelectElement>('[name=work]')!.selectedOptions[0].textContent+'」':'收集箱';
      this.movePrompt=new AbortController();
      if(!await confirmProjectMove(host,this.movePrompt.signal,destination,impact))return false;
      await verify();
      return true;
    };
  }
  private async destination(api:ScheduleService,updateSuggestions?:(names:readonly string[])=>void){
    const book=this.form.querySelector<HTMLElement>('.plan-book')!;
    try{
      const state=await api.read();
      if(!this.form.isConnected)return;
      // Quick add has no schedule board. Reuse the inbox read without
      // replacing the input or discarding text typed while it was loading.
      updateSuggestions?.(categoryNames(state.items,this.group));
      if(state.inbox||state.pendingInbox)book.textContent=taskDestination((state.inbox||state.pendingInbox!).title);
      else{
        const books=await api.kernel.notebooks();
        if(!this.form.isConnected)return;
        if(!books.length){book.textContent='请先打开一个可写的思源笔记本。';return;}
        book.innerHTML='<label>首次创建收集箱，选择笔记本<select name="notebook"><option value="">选择笔记本</option>'+
          books.map(b=>'<option value="'+safe(b.id)+'">'+safe(b.title)+'</option>').join('')+'</select></label>';
      }
      this.ready=true;this.sync();
    }catch{book.textContent='收集箱暂时无法读取，请关闭后重试。';}
  }
  error(text:string,uncertain=false){
    if(uncertain)this.ready=false;
    this.setSaving(false);
    this.form.querySelector<HTMLElement>('.plan-error')!.textContent=text;
  }
  value(){
    if(!this.ready||this.loadingWorks)return;
    const title=this.field('title')?.value.trim(),notebook=this.field('notebook')?.value;
    if(!this.row&&!title){this.error('请填写任务名称。');this.field('title').focus();return;}
    const workId=this.workId;
    if(this.group&&!this.row&&workId&&!(this.group.choices??this.group.works).has(workId)){
      this.error('请选择本组内的项目。');this.field('work')?.focus();return;
    }
    if(notebook===''){this.error('请选择存放收集箱的笔记本。');return;}
    const day=this.field('date').value;
    // A tray date is a suggestion, never part of a project-only move.
    const unscheduled=this.optionalPlan&&!day&&!this.field('date').validity.badInput||
      this.reassigned&&!this.row?.meta?.due&&!this.optionalPlan&&day===this.field('date').defaultValue&&
      !this.field('endDay').value&&this.field('allDay').checked;
    if(!unscheduled&&!checkDay(day)){this.error('请填写有效日期。');return;}
    const slot:Slot={day};
    if(!unscheduled){
      try{slot.endDay=readEndDay(this.form,day);}
      catch(err){
        this.error(err instanceof Error?err.message:'请检查结束日期。');
        this.field('endDay').focus();
        return;
      }
    }
    if(!unscheduled&&!this.field('allDay').checked){
      const value=this.field('start').value;
      if(!value){this.error('请选择开始时间，或改为全天。');return;}
      slot.start=minutes(value);slot.end=this.end();
      if(!this.field('midnight').checked&&this.field('end').validity.badInput){this.error('请检查结束时间。');return;}
      if(!slot.endDay&&slot.end!==undefined&&slot.end<=slot.start){this.error('结束时间应晚于开始时间。跨天请选结束日期。');return;}
    }
    let timing:ReturnType<typeof timeFieldValues>;
    try{
      timing=timeFieldValues(this.form);
      const error=timingError({...fieldsFor(unscheduled?undefined:slot),...timing});
      if(error)throw Error(error);
    }catch(err){
      this.form.querySelector('details')!.open=true;
      this.error(err instanceof Error?err.message:'请检查截止和提醒时间。');
      focusTimeError(this.form);
      return;
    }
    try{
      const category=categoryName(this.field('category').value)||undefined;
      const important=this.field('important').checked||undefined;
      const note=this.field('note').value.trim()||undefined;
      return {title,notebook,slot,unscheduled,category,important,note,workId,...timing,...dependencyChanges(this.form,this.row?.meta)};
    }catch(err){
      this.error(err instanceof Error?err.message:'请检查标签。');
      this.field('category').focus();
    }
  }
}
