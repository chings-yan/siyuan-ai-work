/** Keep visible destinations independent of stored tab names and command IDs. */
export const workPlanLabel = '目标与计划';
export const workListLabel = '管理工作区';
export const workListRoute = {kind:'home',area:'works'} as const;
export const workPlanRoute = (workId:string) => ({kind:'detail',workId,section:'settings'} as const);
