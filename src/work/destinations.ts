/** Keep visible destinations independent of stored tab names and command IDs. */
export const globalSettingsLabel = '全局设置';
export const workPlanLabel = '目标与计划';
export const workListLabel = '工作区列表';
export const hermesConnectionLabel = 'Hermes 连接';
export const hermesGroupLabel = 'Hermes 群聊';
export const manageHermesGroupsLabel = '管理 '+hermesGroupLabel;
export const linkHermesSessionLabel = '关联 Hermes 对话或群聊';
export const openGroupLabel = '打开群聊';
export const focusLabel = '番茄钟';
export const readingWorkLabel = '选择阅读工作区';
export const shelfRoute = {kind:'home',area:'shelf'} as const;
export const workListRoute = {kind:'home',area:'works'} as const;
export const workPlanRoute = (workId:string) => ({kind:'detail',workId,section:'settings'} as const);
export const shelfActionLabel=(onShelf:boolean)=>onShelf?'移出书架':'加入书架';
export const shelfResultLabel=(onShelf:boolean)=>onShelf?'已加入书架':'已移出书架，原文、笔记和阅读进度已保留';
