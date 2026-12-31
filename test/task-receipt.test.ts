import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {showTaskReceipt,clearTaskReceipt} from '../src/todos/task-create.ts';
import * as labels from '../src/todos/labels.ts';

const id='20261231000000-0000001',name='siyuan-ai-collab';
function setup(t:TestContext,open=async (_:string)=>{}){
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000});
  const {window:win}=new JSDOM('<main></main>'),doc=win.document;
  t.after(()=>{clearTaskReceipt(doc,name);win.close();});
  const show=()=>showTaskReceipt(doc,name,'已添加到「B」 · #Y',id,open);
  show();
  const host=doc.querySelector<HTMLElement>('[data-create-receipt]')!;
  const button=host.querySelector<HTMLButtonElement>('[data-view-task]')!;
  const tick=(ms:number)=>t.mock.timers.tick(ms);
  return {win,doc,host,button,tick,show};
}

test('创建回执的有效显示时间为十秒，鼠标和焦点的暂停可重叠',t=>{
  const {win,host,button,tick}=setup(t);
  tick(3700);
  host.dispatchEvent(new win.MouseEvent('mouseenter'));
  tick(12000);assert.ok(host.isConnected);
  button.focus();
  host.dispatchEvent(new win.MouseEvent('mouseleave'));
  tick(13000);assert.ok(host.isConnected);
  host.querySelectorAll('button')[1].focus();tick(12000);
  host.querySelectorAll('button')[1].blur();
  tick(6299);assert.ok(host.isConnected);
  tick(1);assert.equal(host.isConnected,false);
});
test('查看任务慢响应时保留回执，失败可重试且不会重复提交',async t=>{
  let fail!:(e:Error)=>void;
  const gate=new Promise<void>((_,reject)=>{fail=reject;}),opened:string[]=[];
  const {host,button,tick}=setup(t,async key=>{opened.push(key);if(opened.length===1)await gate;});
  tick(9000);button.focus();button.click();button.click();
  assert.equal(button.ownerDocument.activeElement,button);
  button.blur();tick(20000);assert.ok(host.isConnected);assert.deepEqual(opened,[id]);
  fail(Error('模拟离线'));await new Promise(resolve=>setImmediate(resolve));
  tick(20000);assert.ok(host.isConnected);assert.match(button.textContent!,/无法查看.*重试/);
  button.click();await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(opened,[id,id]);assert.equal(host.isConnected,false);
});
test('新回执替代旧回执，Esc 关闭聚焦的提示，不触发上一层取消或查看',t=>{
  let escaped=0,opens=0;
  const {win,doc,show,host,tick}=setup(t,async()=>{opens++;});
  doc.addEventListener('keydown',()=>escaped++);
  tick(8000);show();tick(2000);assert.equal(host.isConnected,false);
  const next=doc.querySelector<HTMLButtonElement>('[data-view-task]')!;
  next.focus();
  next.dispatchEvent(new win.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  assert.equal(next.isConnected,false);assert.equal(escaped,0);assert.equal(opens,0);
  show();tick(9999);assert.ok(doc.querySelector('[data-create-receipt]'));
  tick(1);assert.equal(doc.querySelector('[data-create-receipt]'),null);
});
test('统一展示项目和标签，未分配和无标签不猜测筛选',()=>{
  assert.equal(labels.taskReceipt('沟通','电话'),'已添加到「沟通」 · #电话');
  assert.equal(labels.taskReceipt(undefined),'已添加到「收集箱（未分配）」 · 无标签');
});
