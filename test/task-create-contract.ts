import assert from 'node:assert/strict';

// Use the same user-visible fields and actions for all creation surfaces,
// including those that defer schedule controls until the dialog opens.
export function assertTaskCreation(root:ParentNode){
  const form=root.querySelector<HTMLFormElement>('form[data-task-create]');
  assert.ok(form);
  assert.match(form.textContent!,/任务名称[\s\S]*所属项目[\s\S]*任务标签[\s\S]*计划日期[\s\S]*截止日期[\s\S]*备注/);
  const fields=['[name=title]','[data-assignment]','[name=category]','[name=day],[name=date]',
    '[name=clock],[name=start]','[name=deadlineDay]','[name=deadlineClock]','[name=note]',
    '[data-task-cancel]','[data-task-submit]'];
  let previous:Element|undefined;
  for(const selector of fields){
    const current=form.querySelector(selector);
    assert.ok(current,selector);
    if(previous)assert.ok(previous.compareDocumentPosition(current)&4,selector);
    previous=current;
  }
  assert.equal(form.querySelector('[data-task-cancel]')!.textContent,'取消');
  assert.equal(form.querySelector('[data-task-submit]')!.textContent,'添加');
  return form;
}
