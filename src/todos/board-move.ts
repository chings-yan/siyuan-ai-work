import {dayOffset,todayKey} from './date.ts';
import {deadlineOf,planLabel,sameOccurrence,shiftEndDay} from './timing.ts';
import {getScheduleUndo,scheduleNotice,type ScheduleUndo} from './dependencies.ts';
import {LANES,taskLane,type Lane} from './lanes.ts';
import {taskLabels} from './labels.ts';
import type {TodoMeta,TodoService} from './service.ts';
import type {NativeTodo,WorkGroupScope} from './types.ts';
import {bindDates} from '../work/date-menu.ts';
import {checkDay,moveDeadline} from '../work/calendar-schedule.ts';
import {trapDialogKey} from '../work/dialog-focus.ts';
import {reviewSchedule} from '../work/schedule-review.ts';

type Choice={to:Lane;day?:string};
export interface BoardUndo {
  task:NativeTodo;before?:TodoMeta;after?:TodoMeta;reopened:boolean;receipt?:ScheduleUndo;
}

// Use the same picker as the task editor. A cancelled date or dismissal makes no writes.
export async function chooseMove(host:HTMLElement,signal:AbortSignal,task:NativeTodo,meta?:TodoMeta,target?:Lane):Promise<Choice|undefined>{
  const today=todayKey(),from=taskLane(task,meta,today);
  if(signal.aborted||target===from)return;
  const doc=host.ownerDocument;
  const prompt=(content:string,confirm?:string)=>new Promise<string|undefined>(resolve=>{
    if(signal.aborted||!host.isConnected){resolve(undefined);return;}
    const dialog=doc.createElement('dialog');
    const previous=doc.activeElement as HTMLElement|null;
    dialog.dataset.boardDialog='';
    dialog.setAttribute('aria-label','移动任务');
    dialog.innerHTML='<strong></strong>'+content+'<div data-move-actions><button type="button" data-choice="cancel">取消</button>'+
      (confirm?'<button type="button" class="to-primary" data-choice="save">'+confirm+'</button>':'')+'</div>';
    dialog.querySelector('strong')!.textContent=task.title;
    const input=dialog.querySelector<HTMLInputElement>('input');
    const cancel=()=>finish();
    function finish(value?:string){
      signal.removeEventListener('abort',cancel);
      dialog.remove();
      if(!signal.aborted&&previous?.isConnected)previous.focus({preventScroll:true});
      resolve(value);
    }
    const submit=()=>{
      if(input&&(!input.reportValidity()||!checkDay(input.value)||input.value<=todayKey()))return;
      finish(input?.value??'ok');
    };
    dialog.oncancel=e=>{e.preventDefault();cancel();};
    dialog.onkeydown=e=>{
      e.stopPropagation();
      if(e.key==='Enter'&&e.target===input&&!e.isComposing){e.preventDefault();submit();return;}
      trapDialogKey(e,dialog,false,cancel);
    };
    dialog.onclick=e=>{
      e.stopPropagation();
      const action=(e.target as Element).closest<HTMLElement>('[data-choice]')?.dataset.choice;
      if(action==='cancel')cancel();
      else if(action==='save')submit();
      else if(action)finish(action);
    };
    signal.addEventListener('abort',cancel,{once:true});
    host.append(dialog);
    bindDates(dialog);
    if(dialog.showModal)dialog.showModal();else dialog.open=true;
    (input??dialog.querySelector('button'))?.focus();
  });
  let to=target;
  if(!to){
    const value=await prompt('<p>移到分区</p><div data-move-options>'+LANES.filter(k=>k!==from).map(k=>
      '<button type="button" data-choice="'+k+'">'+taskLabels[k]+'</button>').join('')+'</div>');
    to=LANES.find(k=>k===value);
  }
  if(!to||signal.aborted)return;
  if(to==='later'){
    const min=dayOffset(1,today),original=meta?.due?.slice(0,10);
    const day=await prompt('<label>计划日期<input type="date" required min="'+min+'" value="'+
      (original&&original>=min?original:min)+'"></label>','确定');
    return day?{to,day}:undefined;
  }
  if(to==='unscheduled'){
    const removed=[meta?.reminder?.startsWith('plan')&&'计划提醒',meta?.repeat&&!deadlineOf(meta)&&'重复规则'].filter(Boolean);
    if(removed.length&&!await prompt('<p>移到「待安排」将同时取消这项任务的'+removed.join('和')+'。</p>','移到待安排'))return;
  }
  return {to,day:to==='today'?todayKey():undefined};
}

// Reopening a completed item changes the native checkbox as well as its plan.
// Restore that checkbox if the date write is rejected or the review is cancelled.
// undoReopen suppresses completion hooks and repeat advancement during restoration.
export async function movePlan(api:TodoService,host:HTMLElement,current:()=>boolean,task:NativeTodo,
    meta:TodoMeta|undefined,group:WorkGroupScope|undefined,day?:string){
  if(day!==undefined&&!checkDay(day))throw Error('请重新选择计划日期。');
  const due=day?day+(meta?.due?.slice(10)??''):undefined;
  if(task.done){
    // Unusual native markers cannot be put back via an ordinary completion.
    if(task.marker&&!/^[Xx]$/.test(task.marker))throw Error('这项任务使用自定义标记。请先点勾选框重新打开，再安排日期。');
    const latest=(await api.read()).items[task.id];
    if(!current()||!sameOccurrence(meta,latest)||meta?.workId!==latest?.workId)
      throw Error('任务已变化，请刷新后核对。');
  }
  const plan={due,endTime:due?meta?.endTime:undefined,...meta?.endDay&&{endDay:day?shiftEndDay(meta,day):undefined},...moveDeadline(meta)};
  const row=task.done?await api.toggle(task,group,meta??null):task;
  const review=reviewSchedule(host,api.kernel,current);
  try{
    if(!review.current())throw Error('已取消改期。');
    const result=meta?.due===due?undefined:await api.reschedule(row,meta,plan,group,undefined,undefined,review);
    const after=result?result.items[row.id]:meta;
    const undo:BoardUndo={task:row,before:meta,after,reopened:task.done,receipt:result&&getScheduleUndo(result)};
    const message=(task.done?'已重新打开，':'')+(after?.due?'计划 '+planLabel(after):'已移到待安排')+
      (result?scheduleNotice(result):'');
    return {message,undo};
  }catch(error){
    if(task.done){
      try{await api.toggle({...row,undoReopen:true},group,meta??null);}
      catch{throw Error('改期未完成，请刷新并核对任务的完成状态。');}
    }
    throw error;
  }
}

export async function undoPlan(api:TodoService,undo:BoardUndo,group:WorkGroupScope|undefined,current:()=>boolean){
  const {task,before,after,reopened,receipt}=undo;
  const state=await api.read(),latest=state.items[task.id];
  if(!current()||!sameOccurrence(latest,after)||latest?.workId!==after?.workId)throw Error('任务已变化，请刷新后核对。');
  if(!sameOccurrence(before,after)){
    const plan={due:before?.due,endDay:before?.endDay,endTime:before?.endTime,deadline:before?.deadline,reminder:before?.reminder,repeat:before?.repeat};
    // A newly added successor must not be moved by undoing an older edit.
    await api.reschedule(task,after,plan,group,before??null,receipt,{
      current,confirm:async()=>{throw Error('任务依赖已变化，无法直接撤销。请刷新后核对。');}
    });
  }
  if(reopened)await api.toggle({...task,undoReopen:true},group,before??null);
}
