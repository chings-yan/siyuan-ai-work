// Task list, calendar and Home share a single timer. Repaint only the action
// that changed, so the host's editor, keyboard focus and scroll stay untouched.
export type {TaskFocusPort} from './focus-task.ts';

type State='running'|'paused'|undefined;
const labels={idle:'开始专注',running:'暂停专注',paused:'继续专注'};
const titles={idle:'开始专注',running:'专注中，点击暂停',paused:'已暂停，点击继续'};
const path={
  idle:'M8 2h4m-2 0v3m0 3v4m6-6 1.5-1.5M10 5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13Z',
  running:'M7 5v10m6-10v10',paused:'M7 4.5 15 10l-8 5.5Z'
};
export function taskFocusButton(state?:State,compact=false,owner?:'task'|'home'){
  const k=state??'idle';
  const hook=owner==='home'?' data-page-action="todo-focus"':owner==='task'?' data-to="focus-task"':'';
  const icon=compact?'<svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path[k]+'"/></svg>':'';
  return '<button type="button" data-task-focus="'+k+'"'+hook+(compact?' class="to-quick-focus"':'')+
    ' title="'+titles[k]+'" aria-label="'+labels[k]+'">'+(icon||labels[k])+'</button>';
}

export function updateTaskFocusButton(button:HTMLButtonElement,state?:State){
  const k=state??'idle';
  if(button.dataset.taskFocus===k)return false;
  button.dataset.taskFocus=k;
  button.title=titles[k];
  button.setAttribute('aria-label',labels[k]);
  const icon=button.querySelector('path');
  if(icon)icon.setAttribute('d',path[k]);
  else button.textContent=labels[k];
  return true;
}
export function taskFocusError(error:unknown){
  return error instanceof Error && /^(?:专注计时|专注状态已变化|工作区已移组|工作区暂不可用|任务或归属|任务归属|已有计时|此工作区|正在更新专注|请先保存|请先在顶部)/.test(error.message)
    ?error.message:'无法更新专注，请在顶部番茄钟核对。';
}
