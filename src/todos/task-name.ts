import type {NativeTodo,TodoKernel} from './types.ts';

// Keep rich original titles available to read even on hosts without rename support.
export function taskNameField(kernel:TodoKernel,task:NativeTodo,escaped:string){
  const label='任务名称'+(task.marker==='/'?' · 进行中':'');
  if(!kernel.prepareRename||task.title.length>500||/[\r\n]/.test(task.title))
    return '<div class="plan-title"><small>'+label+'</small>'+escaped+'</div>';
  return '<label class="to-name">'+label+'<input name="taskName" maxlength="500" autocomplete="off" required value="'+escaped+'"></label>';
}
export function prepareNameChange(form:HTMLFormElement,kernel:TodoKernel,task:NativeTodo){
  const name=form.querySelector<HTMLInputElement>('[name=taskName]');
  if(name&&name.value.trim()!==task.title){
    if(!name.value.trim())throw Error('请填写任务名称。');
    return kernel.prepareRename?.(task,name.value,form.ownerDocument);
  }
}

// The task details and the original paragraph have independent write receipts.
// Never retry a native write after losing its response.
export const nameWarning='其他修改已保存，任务名称未确认，请刷新后核对。';
