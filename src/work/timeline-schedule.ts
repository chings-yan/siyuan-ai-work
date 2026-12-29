import type {ScheduleReview} from '../todos/schedule-review.ts';
import {checkDay,moveDeadline} from './calendar-schedule.ts';
import {getScheduleUndo,scheduleNotice} from '../todos/dependencies.ts';
import type {AgendaService} from './home-agenda.ts';
import type {WorkGroupScope} from '../todos/types.ts';
import type {TimelineTask} from './project-timeline-data.ts';
import type {WorkRecord} from './service.ts';

// Both calendars and the timeline edit the same time fields. A diamond
// changes the deadline alone. A dot moves the slot without changing its time.
export async function moveTimelineTask(api:AgendaService,work:WorkRecord,task:TimelineTask,
    part:'plan'|'deadline',day:string,current:()=>boolean,refresh:()=>void,review?:ScheduleReview){
  const {native,meta}=task;
  const stale=()=>Error('任务或项目已变化，请刷新后重试。');
  if(!checkDay(day)||native.done||native.id!==task.id||meta.workId!==work.id||
     (part==='deadline'&&!task.deadline))throw stale();
  const scope:WorkGroupScope={name:work.group??'',works:new Map([[work.id,work.title]])};
  async function verify(){
    if(!current()||api.verifyGroupWork&&!(await api.verifyGroupWork(work.id,scope))||!current())throw stale();
  }
  await verify();
  const fields=part==='deadline'
    ?{due:meta.due,endTime:meta.endTime,deadline:day+task.deadline!.slice(10)}
    :{due:day+(meta.due?.slice(10)??''),endTime:meta.endTime,...moveDeadline(meta)};
  const result=await api.reschedule(native,meta,fields,scope,undefined,undefined,review);
  const saved=result.items[task.id],receipt=getScheduleUndo(result);
  const when=(part==='deadline'?saved.deadline:saved.due)?.slice(0,10);
  if(current())refresh();
  const undo=async()=>{
    await verify();
    const before={due:meta.due,endTime:meta.endTime,deadline:meta.deadline};
    await api.reschedule(native,saved,before,scope,meta,receipt);
    if(current())refresh();
  };
  return {message:(part==='deadline'?'截止日已改为 ':'计划日已改为 ')+when+scheduleNotice(result),undo};
}
