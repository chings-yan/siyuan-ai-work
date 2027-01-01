import {projectLabel} from '../work/destinations.ts';
import type {TodoPlan} from './service.ts';
import {reminderNames,repeatLabel} from './timing.ts';

// The home preview, full page, dialog and calendar operate on the same task.
// Keep labels independent of stored IDs and of titles supplied by the user.
export const taskLabels = {
  tasks:'任务', inbox:'收集箱', work:projectLabel+'任务',
  name:'任务名称', unassigned:'收集箱（未分配）',
  create:'新建任务', edit:'编辑任务', complete:'标记完成', reopen:'标记为未完成',
  completeOnce:'完成本次', skipOnce:'跳过本次',
  today:'今天', later:'未来', open:'未完成', done:'已完成', todayTasks:'今天的任务', laterTasks:'未来任务',
  unscheduled:'待安排', todayHint:'今天计划、今天截止及已逾期', laterHint:'明天及以后的计划和截止事项',
  emptyToday:'今天没有计划、到期或逾期的任务',
  fromSelection:'从选中文字新建任务',
} as const;

// Document titles are user data. Render the result as text, never as HTML.
export const taskDestination=(title:string)=>'写入思源文档「'+title+'」';

// Only after the assignment metadata was saved. Never infer it from a filter.
export const taskReceipt=(project:string|undefined,category?:string)=>
  '已添加到「'+(project||taskLabels.unassigned)+'」 · '+(category?'#'+category:'无标签');

export function scheduleRules(meta?:TodoPlan){
  if(!meta?.reminder&&!meta?.repeat)return '';
  const repeat=meta.repeat?repeatLabel(meta.repeat):'';
  const alert=meta.reminder?reminderNames[meta.reminder]+'提醒':'';
  return repeat&&alert?repeat+' · '+alert:repeat||alert;
}
export const repeatReceipt=(date:string,skip:boolean)=>
  (skip?'已跳过本次':'本次已完成')+'，下次 '+date.replace('T',' ');
