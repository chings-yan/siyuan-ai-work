import {todayKey} from './date.ts';
import {plannedLane,projectTodos,type TodoFilter,type TodoPage} from './projection.ts';
import type {TodoMeta,TodoState} from './service.ts';
import type {NativeTodo,TodoKernel} from './types.ts';

export const LANES=['unscheduled','today','later','done'] as const;
export type Lane=typeof LANES[number];

export function taskLane(task:NativeTodo,meta:TodoMeta|undefined,today:string):Lane {
  return task.done?'done':plannedLane(meta?.due,today);
}

export async function readLanes(kernel:TodoKernel,state:TodoState,request:TodoFilter & {search?:string},
  cursors:Partial<Record<Lane,string>>,current:()=>boolean):Promise<Record<Lane,TodoPage>> {
  const empty=():Record<Lane,TodoPage>=>({unscheduled:{rows:[]},today:{rows:[]},later:{rows:[]},done:{rows:[]}});
  if(request.period!==undefined || request.day!==undefined || !current())return empty();
  const planAsOf=todayKey();
  const pages=await Promise.all(LANES.map(view=>projectTodos(kernel,state,{
    ...request,view,planAsOf,cursor:cursors[view],limit:12,
  },current)));
  if(!current())return empty();

  // A checkbox can change while the independent native reads are in flight.
  // Keep only one card in that case, preferring the completed snapshot.
  const [unscheduled,today,later,done]=pages;
  const completed=new Set(done.rows.map(t=>t.id));
  if(completed.size)for(const page of [unscheduled,today,later]){
    page.rows=page.rows.filter(t=>!completed.has(t.id));
  }
  return {unscheduled,today,later,done};
}
