// The home preview, full page, dialog and calendar operate on the same task.
// Keep labels independent of stored IDs and of titles supplied by the user.
export const taskLabels = {
  tasks:'任务', inbox:'收集箱', work:'工作区任务',
  name:'任务名称', unassigned:'收集箱（未分配）',
  create:'新建任务', edit:'编辑任务', complete:'标记完成', reopen:'标记为未完成',
  today:'今天', later:'未来', open:'未完成', done:'已完成', todayTasks:'今天的任务', laterTasks:'未来任务',
  fromSelection:'从选中文字新建任务',
} as const;

// Document titles are user data. Render the result as text, never as HTML.
export const taskDestination=(title:string)=>'写入思源文档「'+title+'」';
