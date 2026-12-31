import type {TodoSchedule} from './service.ts';
import {timingError} from './timing.ts';

export function endDayInput(day='',endDay=''){
  return `<label>结束日期（可选）<input type="date" name="endDay" min="${day}" value="${endDay}" title="留空表示单日任务"></label>`;
}

// The end is inclusive. An explicit same-day choice uses the same storage
// as a task with no end date, including its original time validation.
export function readEndDay(form:HTMLFormElement,day:string){
  const input=form.elements.namedItem('endDay') as HTMLInputElement;
  if(input.validity.badInput)throw Error('请检查结束日期。');
  if(!input.value||input.value===day)return;
  const error=timingError({due:day||undefined,endDay:input.value});
  if(error)throw Error(error);
  return input.value;
}

export function scheduleInputs({due,endDay,endTime}:TodoSchedule,creating=false){
  // A native time input cannot display 24:00. Map the end's midnight to
  // the exclusive day boundary and label it when present.
  const end=endTime==='24:00'?'00:00':endTime;
  return `<label>${creating?'计划日期':'开始日期'} <input type="date" name="day" value="${due?.slice(0,10) || ''}"></label>
    ${endDayInput(due?.slice(0,10),endDay)}
    <label>开始时间 <input type="time" name="clock" value="${due?.slice(11) || ''}"></label>
    <label>${creating?'结束时间（可选）':'结束时间'} <input type="time" name="endTime" title="可选，00:00 表示结束日的 24:00" value="${end || ''}"></label>
    <small data-midnight ${end==='00:00'?'':'hidden'}>至结束日 24:00</small>`;
}

export function readSchedule(form:HTMLFormElement):TodoSchedule{
  const field=(name:string)=>form.elements.namedItem(name) as HTMLInputElement;
  if(field('day').validity.badInput)throw Error('请检查开始日期。');
  if(field('clock').validity.badInput||field('endTime').validity.badInput)throw Error('请检查开始和结束时间。');
  const day=field('day').value,clock=field('clock').value,end=field('endTime').value;
  if((clock || end) && !day)throw Error('设置时间前，请先选择日期。');
  return {due:day ? day+(clock?'T'+clock:'') : undefined,endDay:readEndDay(form,day),endTime:end==='00:00'?'24:00':end || undefined};
}

// The parsed date follows the title until the user overrides a field, even by clearing it.
export function syncScheduleInputs(root:HTMLElement,due=''){
  let changed=false;
  for(const input of root.querySelectorAll<HTMLInputElement>('[name=day],[name=clock]')){
    if(input.hasAttribute('data-touched') || input.value!==input.defaultValue)continue;
    const value=input.name==='day'?due.slice(0,10):due.slice(11);
    if(input.value!==value){
      input.value=input.defaultValue=value;
      if(input.name==='day')root.querySelector<HTMLInputElement>('[name=endDay]')!.min=value;
      changed=true;
    }
  }
  return changed;
}

export function touchScheduleInput(input:HTMLInputElement){
  if(!input.form || !['day','endDay','clock','endTime'].includes(input.name))return;
  input.dataset.touched='';
  if(input.name==='day')input.form.querySelector<HTMLInputElement>('[name=endDay]')!.min=input.value;
  if(input.name==='endTime'){
    const hint=input.form.querySelector<HTMLElement>('[data-midnight]');
    if(hint)hint.hidden=input.value!=='00:00';
  }
}
