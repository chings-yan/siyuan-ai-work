import {answerNext} from './helpers/decision.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { WorkGoalForm } from '../src/work/goal-form.ts';
import type { WorkCreator } from '../src/work/create.ts';

const workId='20260930190000-abcdef0';
const tick=()=>new Promise(resolve=>setTimeout(resolve,10));

test('management adds an optional Goal only after showing its exact target and confirmation',async()=>{
  const dom=new JSDOM('<body></body>');Object.assign(globalThis,{document:dom.window.document,window:dom.window});
  let calls=0,refreshed=0;
  const creator={goalPending:async()=>null,addGoal:async(id:string,goal:string,confirmed:boolean)=>{assert.equal(id,workId);assert.equal(goal,'后补目标');assert.equal(confirmed,true);calls++;return {kind:'complete',operationId:`work-goal:${id}`,work:{id},message:'目标已读回'};}} as unknown as WorkCreator;
  const form=new WorkGoalForm(creator,async()=>{refreshed++;});await form.open(workId,'我的 Work');await tick();
  const input=dom.window.document.querySelector<HTMLTextAreaElement>('[name="goal"]');assert.ok(input);input.value='后补目标';input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  const submit=dom.window.document.querySelector<HTMLButtonElement>('[data-goal-action="submit"]')!;
  const cancel=answerNext(dom.window.document,false);submit.click();
  const message=await cancel;assert.match(message,/我的 Work.*后补目标/s);assert.equal(message.includes(workId),false);await tick();assert.equal(calls,0);
  const confirm=answerNext(dom.window.document);submit.click();submit.click();await confirm;await tick();
  assert.equal(calls,1);assert.equal(refreshed,1);assert.match(dom.window.document.body.textContent||'',/目标已读回/);
  form.dispose();dom.window.close();
});

test('工作目标显示所属工作区，主文档 ID 可展开，已有目标只读且说明修改位置',async t=>{
  const dom=new JSDOM('<body></body>'),doc=dom.window.document;
  Object.assign(globalThis,{document:doc,window:dom.window});
  const form=new WorkGoalForm({goalPending:async()=>null,addGoal:async()=>assert.fail('已有目标不能写入')},async()=>{});
  t.after(()=>{form.dispose();dom.window.close();});
  await form.open(workId,'阅读计划','读完《思考，快与慢》');
  const dialog=doc.querySelector<HTMLElement>('[role="dialog"][aria-label="工作目标"]')!;
  assert.match(dialog.textContent!,/阅读计划/);
  assert.match(dialog.textContent!,/工作区主文档.*编辑/);
  assert.match(dialog.textContent!,/读完《思考，快与慢》/);
  assert.equal(dialog.querySelector('textarea,[data-goal-action="submit"]'),null);
  const details=dialog.querySelector('details')!;
  assert.equal(details.open,false);
  assert.equal(details.querySelector('code')?.textContent,workId);
  assert.equal(dialog.querySelector('p')?.textContent,'阅读计划');
  details.querySelector('summary')!.click();
  assert.equal(details.open,true);
});

test('unknown previous Goal write is shown as read-only reconciliation',async()=>{
  const dom=new JSDOM('<body></body>');Object.assign(globalThis,{document:dom.window.document,window:dom.window});
  const pending={id:`work-goal:${workId}`,workId,kind:'work',state:'unknown',details:JSON.stringify({version:1,goal:'旧目标',attempted:true}),updatedAt:'2026-09-30'};
  let calls=0;const creator={goalPending:async()=>pending,addGoal:async(_id:string,goal:string)=>{assert.equal(goal,'旧目标');calls++;return {kind:'pending',operationId:pending.id,work:null,message:'仍待核对，不再次写入'};}} as unknown as WorkCreator;
  const form=new WorkGoalForm(creator,async()=>{});await form.open(workId,'旧 Work');await tick();
  assert.equal(dom.window.document.querySelector<HTMLTextAreaElement>('[name="goal"]')?.readOnly,true);
  assert.match(dom.window.document.querySelector('[role="status"]')!.textContent!,/只读取主文档.*不会重复添加/);
  const button=dom.window.document.querySelector<HTMLButtonElement>('[data-goal-action="submit"]');assert.match(button?.textContent||'',/核对/);
  button!.click();await tick();assert.equal(calls,1);assert.match(dom.window.document.body.textContent||'',/不再次写入/);
  form.dispose();dom.window.close();
});

test('a written Goal with a pending record can still be reconciled from management',async()=>{
  const dom=new JSDOM('<body></body>');Object.assign(globalThis,{document:dom.window.document,window:dom.window});
  const pending={id:`work-goal:${workId}`,workId,kind:'work',state:'unknown',details:JSON.stringify({version:1,goal:'已经写入的目标',attempted:true}),updatedAt:'2026-09-30'};
  let checked=0;const creator={goalPending:async()=>pending,addGoal:async(_id:string,goal:string)=>{assert.equal(goal,'已经写入的目标');checked++;return {kind:'complete',operationId:pending.id,work:{id:workId},message:'目标记录已核对'};}} as unknown as WorkCreator;
  const form=new WorkGoalForm(creator,async()=>{},undefined,async()=>assert.fail('核对时不能编辑'));await form.open(workId,'已有目标 Work','已经写入的目标');await tick();
  assert.equal(dom.window.document.querySelector('[data-goal-action="edit"]'),null);
  assert.match(dom.window.document.querySelector('[data-goal-action="submit"]')?.textContent||'',/核对/);
  dom.window.document.querySelector<HTMLButtonElement>('[data-goal-action="submit"]')!.click();await tick();assert.equal(checked,1);
  form.dispose();dom.window.close();
});


test('closing a Work goal form invalidates its outstanding decision',async t=>{
  const dom=new JSDOM('<body></body>'),doc=dom.window.document;
  Object.assign(globalThis,{document:doc,window:dom.window});
  let calls=0;
  const form=new WorkGoalForm({goalPending:async()=>null,addGoal:async()=>{calls++;throw Error();}},async()=>{});
  t.after(()=>{form.dispose();dom.window.close();});
  await form.open(workId,'原工作区');
  const goal=doc.querySelector<HTMLTextAreaElement>('[name="goal"]')!;
  goal.value='不再写入的目标';goal.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  doc.querySelector<HTMLButtonElement>('[data-goal-action="submit"]')!.click();
  const confirm=doc.querySelector<HTMLButtonElement>('[data-decision-accept]')!;
  form.dispose();confirm.click();await tick();
  assert.equal(calls,0);assert.equal(doc.querySelector('[data-decision]'),null);
});

test('已有工作目标可打开对应主文档，失败可重试，在途只打开一次',async t=>{
  const dom=new JSDOM('<body></body>'),doc=dom.window.document;
  Object.assign(globalThis,{document:doc,window:dom.window});
  const calls:string[]=[];
  let finish!:()=>void;
  const form=new WorkGoalForm({goalPending:async()=>null,addGoal:async()=>assert.fail('不能改写目标')},
    async()=>{},undefined,async id=>{
      calls.push(id);
      if(calls.length===1)throw Error('文档暂时无法读取');
      await new Promise<void>(resolve=>{finish=resolve;});
    });
  t.after(()=>{form.dispose();dom.window.close();});
  await form.open(workId,'阅读计划','每周读一本书');
  const edit=()=>doc.querySelector<HTMLButtonElement>('[data-goal-action="edit"]')!;
  assert.equal(edit()?.textContent,'在主文档中编辑');
  edit().click();await tick();
  assert.match(doc.querySelector('[role="alert"]')!.textContent!,/主文档.*无法读取/);
  assert.match(doc.body.textContent!,/每周读一本书/);
  assert.equal(edit().disabled,false);
  edit().click();assert.equal(edit().disabled,true);edit().click();
  assert.deepEqual(calls,[workId,workId]);
  finish();await tick();
  assert.equal(doc.querySelector('[data-goal-action]'),null);
});

for(const outcome of ['success','error'] as const)test('打开目标主文档后旧回调不能影响新窗口 · '+outcome,async t=>{
  const dom=new JSDOM('<body></body>'),doc=dom.window.document;
  Object.assign(globalThis,{document:doc,window:dom.window});
  let finish!:()=>void;
  const calls:string[]=[];
  const form=new WorkGoalForm({goalPending:async()=>null,addGoal:async()=>assert.fail('不能改写目标')},
    async()=>{},undefined,async id=>{
      calls.push(id);
      await new Promise<void>(resolve=>{finish=resolve;});
      if(outcome==='error')throw Error('过期错误');
    });
  t.after(()=>{form.dispose();dom.window.close();});
  await form.open(workId,'工作区甲','原目标');
  const old=doc.querySelector<HTMLButtonElement>('[data-goal-action="edit"]')!;
  old.click();form.dispose();
  await form.open('20260930190000-abcdef1','工作区乙','新目标');
  old.click();finish();await tick();
  assert.deepEqual(calls,[workId]);
  assert.match(doc.body.textContent!,/工作区乙.*新目标/s);
  assert.equal(doc.querySelector('[role="alert"]'),null);
  assert.equal(doc.querySelector<HTMLButtonElement>('[data-goal-action="edit"]')!.disabled,false);
});
