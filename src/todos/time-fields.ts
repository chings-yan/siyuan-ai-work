import {bindDates} from '../work/date-menu.ts';
import type {TodoPlan} from './service.ts';
import {todayKey} from './date.ts';
import {alarmTime,deadlineOf,nextRepeatDay,reminderNames,repeatLabel,repeatNames,shiftEndDay,timingError,validDate} from './timing.ts';

type Timing=Pick<TodoPlan,'deadline'|'repeat'|'reminder'>;
const repeatChoices={
  daily:repeatNames.daily,weekly:repeatNames.weekly,'week-12345':'周一至周五','week-custom':'指定星期…',
  monthly:repeatNames.monthly,'after-1':repeatNames['after-1'],'after-7':repeatNames['after-7'],'after-custom':'完成后间隔…',
};
function options(labels:Record<string,string>,current?:string){
  return Object.entries(labels).map(([key,label])=>'<option value="'+key+'"'+(key===current?' selected':'')+'>'+label+'</option>').join('');
}
function timeLabel(date:string,reminder?:TodoPlan['reminder'],repeat?:TodoPlan['repeat']){
  return [date&&'截止 '+date.replace('T',' '),reminder&&reminderNames[reminder],repeat&&repeatLabel(repeat)].filter(Boolean).join(' · ')||'截止、提醒与重复';
}

export function timeFields(m?:TodoPlan & {repeatDay?:number}){
  const deadline=deadlineOf(m);
  const date=validDate(deadline)?deadline:'';
  const label=timeLabel(date,m?.reminder,m?.repeat);
  const rule=m?.repeat;
  const choice=!rule||Object.hasOwn(repeatChoices,rule)?rule:rule.startsWith('week-')?'week-custom':'after-custom';
  const anchor=(m?.due||date)?.slice(0,10);
  // The 31st may have landed on the 28th. Keep this anchor in the preview
  // only while editing the same monthly schedule.
  const month=rule==='monthly'&&validDate(anchor)&&m?.repeatDay?' data-repeat-anchor="'+anchor+'" data-repeat-day="'+Number(m.repeatDay)+'"':'';
  const initial=rule&&/^(week|after)-\d+$/.test(rule)?' data-rule="'+rule+'"':'';
  return '<details class="to-time-options"'+month+initial+'><summary><span>'+label+'</span></summary>'+
    '<div class="to-time-grid">'+
    '<label>截止日期<input type="date" name="deadlineDay" value="'+date.slice(0,10)+'"></label>'+
    '<label>截止时间<input type="time" name="deadlineClock" value="'+date.slice(11)+'"></label>'+
    '<label>本机提醒<select name="reminder"><option value="">不提醒</option>'+options(reminderNames,m?.reminder)+'</select></label>'+
    '<label>重复<select name="repeat"><option value="">不重复</option>'+options(repeatChoices,choice)+'</select></label></div>'+
    '<small data-time-preview aria-live="polite"></small></details>';
}

// Build just the chosen control on demand. Keep it within the details so
// switching between presets does not lose a draft or create global state.
function customFields(details:HTMLElement,choice:string){
  if(!choice.endsWith('-custom')&&!details.hasAttribute('data-custom'))return;
  const initial=details.dataset.rule;
  const days=choice==='week-custom',interval=choice==='after-custom';
  const week=details.querySelector<HTMLElement>('.to-repeat-week');
  const gap=details.querySelector<HTMLElement>('.to-repeat-gap');
  const preview=details.querySelector('[data-time-preview]')!;
  if(week&&week.hidden===days)week.hidden=!days;
  if(!week&&days){
    details.dataset.custom='';
    const checked=initial?.startsWith('week-')?initial.slice(5):'';
    preview.insertAdjacentHTML('beforebegin','<div class="to-repeat-week" role="group" aria-label="每周重复日">'+
      Array.from('一二三四五六日',(day,i)=>'<label><input type="checkbox" name="repeatWeekday" value="'+(i+1)+
        '" aria-label="周'+day+'"'+(checked.includes(String(i+1))?' checked':'')+'><span>'+day+'</span></label>').join('')+'</div>');
  }
  if(gap&&gap.hidden===interval)gap.hidden=!interval;
  if(!gap&&interval){
    details.dataset.custom='';
    const n=initial?.startsWith('after-')?Number(initial.slice(6)):'';
    preview.insertAdjacentHTML('beforebegin','<label class="to-repeat-gap">完成后<input name="repeatInterval" inputmode="numeric" size="5" autocomplete="off" aria-label="间隔天数" placeholder="1–365" value="'+n+'">天重复</label>');
  }
}
const input=(form:HTMLFormElement,key:string)=>form.elements.namedItem(key) as HTMLInputElement|null;
function repeatValue(form:HTMLFormElement):TodoPlan['repeat']{
  const choice=input(form,'repeat')!.value;
  if(choice==='week-custom'){
    const days=Array.from(form.querySelectorAll<HTMLInputElement>('[name=repeatWeekday]:checked'),el=>el.value).join('');
    if(!days)throw Error('请至少选择一个重复日。');
    return ('week-'+days) as TodoPlan['repeat'];
  }
  if(choice==='after-custom'){
    const n=input(form,'repeatInterval')?.value.trim();
    if(!n||!/^\d{1,3}$/.test(n)||Number(n)<1||Number(n)>365)throw Error('请填写 1 至 365 之间的整数天数。');
    return `after-${Number(n)}`;
  }
  return (choice||undefined) as TodoPlan['repeat'];
}
export function timeFieldValues(form:HTMLFormElement):Timing{
  const day=input(form,'deadlineDay')!,clock=input(form,'deadlineClock')!;
  if(day.validity.badInput||clock.validity.badInput)throw Error('请填写完整的截止日期和时间。');
  if(!day.value&&clock.value)throw Error('请为截止时间选择日期，或清空截止时间。');
  return {deadline:day.value+(clock.value?'T'+clock.value:''),reminder:(input(form,'reminder')!.value||undefined) as TodoPlan['reminder'],repeat:repeatValue(form)};
}

export function focusTimeError(form:HTMLFormElement){
  const details=form.querySelector<HTMLDetailsElement>('.to-time-options');
  if(!details)return;
  details.open=true;
  const day=input(form,'deadlineDay')!,clock=input(form,'deadlineClock')!;
  if(clock.validity.badInput)return clock.focus();
  if(day.validity.badInput||(!day.value&&clock.value))return day.focus();
  try{repeatValue(form);}
  catch{return details.querySelector<HTMLInputElement>('.to-repeat-week:not([hidden]) input,.to-repeat-gap:not([hidden]) input')?.focus();}
  const plan=input(form,'day')||input(form,'date');
  const reminder=input(form,'reminder')!.value;
  if(!plan?.value&&(reminder.startsWith('plan')||(!day.value&&!reminder)))return plan?.focus();
  day.focus();
}

function currentDue(form:HTMLFormElement){
  const day=input(form,'day')||input(form,'date');
  const clock=input(form,'clock')||input(form,'start');
  const allDay=input(form,'allDay');
  const timed=!allDay?.checked;
  if(day?.validity.badInput||timed&&clock?.validity.badInput)throw Error('请填写完整的计划日期和时间。');
  if(day?.value&&allDay&&timed&&!clock?.value)throw Error('请选择开始时间，或改为全天。');
  return day?.value?day.value+(timed&&clock?.value?'T'+clock.value:''):undefined;
}
function previewLabel(plan:TodoPlan,details:HTMLElement){
  if(!plan.repeat&&!plan.reminder)return '';
  const issue=timingError(plan);
  if(issue)return issue;
  const parts:string[]=[];
  const now=todayKey();
  const date=(day:string)=>day.slice(0,4)===now.slice(0,4)?day.slice(5):day;
  const at=alarmTime(plan);
  if(at!==undefined){
    const when=new Date(at);
    parts.push('思源内提醒 '+date(todayKey(when))+' '+when.toTimeString().slice(0,5));
  }
  if(plan.repeat){
    const anchor=(plan.due||plan.deadline)?.slice(0,10);
    const repeatDay=anchor===details.dataset.repeatAnchor?Number(details.dataset.repeatDay):undefined;
    const next=nextRepeatDay({...plan,repeatDay},false,now);
    if(next){
      const end=shiftEndDay(plan,next);
      const label=(day:string)=>date(day)+' 周'+'日一二三四五六'[new Date(day+'T12:00').getDay()];
      parts.push((plan.repeat.startsWith('after-')?'若今天完成，下次 ':'下次 ')+label(next)+(end?'–'+label(end):''));
    }
  }
  return parts.join(' · ');
}

export function refreshTimeFields(form:HTMLFormElement){
  const details=form.querySelector<HTMLDetailsElement>('.to-time-options');
  if(!details)return;
  const choice=input(form,'repeat')!.value;
  customFields(details,choice);
  const status=details.querySelector('[data-time-preview]')!,summary=details.querySelector('summary span')!;
  let preview='',label='截止、提醒与重复';
  try{
    const timing=timeFieldValues(form);
    label=timeLabel(timing.deadline||'',timing.reminder,timing.repeat);
    const due=currentDue(form),end=input(form,'endDay')?.value;
    preview=previewLabel({...timing,due,endDay:due&&end&&end!==due.slice(0,10)?end:undefined},details);
  }catch(error){preview=error instanceof Error?error.message:'请检查日期和重复设置。';}
  if(summary.textContent!==label)summary.textContent=label;
  if(status.textContent!==preview)status.textContent=preview;
}
function changed(e:Event){
  const field=e.target as HTMLInputElement;
  if(field.form && /^(?:day|endDay|clock|date|allDay|start|deadlineDay|deadlineClock|reminder|repeat|repeatWeekday|repeatInterval)$/.test(field.name))
    refreshTimeFields(field.form);
}
export function bindTimeFields(form:HTMLFormElement){
  // The add form survives multiple resets. Reusing the same listener on
  // the form also covers the plan controls outside the disclosure.
  bindDates(form);
  form.addEventListener('input',changed);
  form.addEventListener('change',changed);
  refreshTimeFields(form);
}

export const timeFieldCss=(root:string)=>`
${root} .to-time-options{grid-column:1/-1;container:task-options / inline-size;min-width:0;font-size:13px;color:inherit;margin:3px 0}
${root} .to-time-options summary{cursor:pointer;color:var(--b3-theme-primary,AccentColor);padding:3px 0;overflow-wrap:anywhere}
${root} .to-time-options[open] summary span{display:none}
${root} .to-time-options[open] summary::after{content:'截止、提醒与重复'}
${root} .to-time-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding:5px 0}
@container task-options (min-width:580px){${root} .to-time-grid{grid-template-columns:repeat(4,minmax(0,1fr))}}
@container task-options (max-width:254px){${root} .to-time-grid{grid-template-columns:1fr}}
${root} .to-time-grid label{display:flex;flex-direction:column;align-items:stretch;gap:4px;min-width:0;font-size:12px;grid-column:auto!important}
${root} .to-time-grid :is(input,select){font-size:13px;min-width:0;width:100%;box-sizing:border-box;text-overflow:ellipsis}
${root} .to-time-options small{display:block;white-space:normal;text-wrap:balance;line-height:1.5;font-size:12px;opacity:.8;font-variant-numeric:tabular-nums}
${root} .to-time-options [hidden]{display:none!important}
${root} .to-repeat-week{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px;max-width:340px;margin:4px 0 6px}
${root} .to-time-options .to-repeat-week label{position:relative;display:block;grid-column:auto;color:inherit;cursor:pointer}
${root} .to-time-options .to-repeat-week input[type=checkbox]{position:absolute;inset:0;margin:0;padding:0;opacity:0;width:100%;height:100%;cursor:pointer}
${root} .to-repeat-week span{display:block;text-align:center;line-height:30px;border-radius:8px;background:color-mix(in srgb,currentColor 6%,transparent)}
${root} .to-repeat-week input:checked+span{background:var(--b3-theme-primary,AccentColor);color:var(--b3-theme-on-primary,AccentColorText);font-weight:600}
${root} .to-repeat-week input:focus-visible+span{outline:2px solid var(--b3-theme-primary,AccentColor);outline-offset:1px}
${root} .to-time-options label.to-repeat-gap{display:flex;flex-direction:row;align-items:center;gap:6px;margin:4px 0 6px}
${root} .to-time-options label.to-repeat-gap input[name=repeatInterval]{width:6em;min-width:0;text-align:center}
`;
