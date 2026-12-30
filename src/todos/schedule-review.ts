import {scheduleShifts} from './dependencies.ts';
import type {TodoState} from './service.ts';

export type Shift=ReturnType<typeof scheduleShifts>[number]&{box:string;rootId:string;deadline?:string};
export type ScheduleReview={current():boolean;confirm(changes:Shift[]):Promise<boolean>;confirmMove?(impact:string):Promise<boolean>};
export class PendingProjectMove extends Error {
  constructor(readonly impact:string,readonly signature:string){super('请先确认移动会解除的任务关系。');}
}
export type ScheduleCheck={review:ScheduleReview;approved?:string;approvedMove?:string};
// A prompt must never wait on the journal lock. Stop the uncommitted write,
// then recompute the same decision under a fresh lock after confirmation.
export class PendingSchedule extends Error{
  constructor(readonly shifts:Shift[],readonly signature:string){super('请先核对顺延日期。');}
}
export function checkSchedule(next:TodoState,check:ScheduleCheck){
  const changed=()=>Error('任务排期已变化，请重新核对。');
  if(!check.review.current())throw changed();
  const shifts=scheduleShifts(next).map(row=>{
    const {box,rootId,deadline}=next.items[row.id];
    return {...row,box,rootId,deadline};
  });
  if(!shifts.length&&!check.approved)return;
  const signature=JSON.stringify(shifts.map(row=>{
    const {workId,endDay,endTime,dependsOn}=next.items[row.id];
    return [row,workId,endDay,endTime,dependsOn];
  }));
  if(!check.approved)throw new PendingSchedule(shifts,signature);
  if(check.approved!==signature)throw changed();
}
