import assert from 'node:assert/strict';
import test,{type TestContext} from 'node:test';
import {WorkFocusTimer,projectFocus} from '../src/work/focus-timer.ts';
import {TaskFocusController} from '../src/work/focus-task.ts';
import type {NativeTodo} from '../src/todos/types.ts';
import type {TodoService} from '../src/todos/service.ts';

const work='20261203000000-work001', other='20261203000000-work002';
const task:NativeTodo={id:'20261203000000-task001',rootId:work,box:other,done:false,updated:'20261203000000',title:'核对读书会提纲'};
const inbox={...task,id:'20261203000000-task002',title:'摘录'};
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
function fixture(t:TestContext,doc?:Document){
  let now=5000,data:unknown,writes=0,reads=0,live=true;
  const timer=new WorkFocusTimer({pluginName:'task-controller-'+t.name,hasWork:async()=>true,now:()=>now,
    storage:{loadData:()=>{reads++;return structuredClone(data);},saveData:(_key,val)=>{writes++;data=structuredClone(val);}}});
  const service={
    read:async()=>({schema:1,scopes:[],items:{
      [task.id]:{workId:work,box:task.box,rootId:task.rootId,manual:true},
      [inbox.id]:{box:inbox.box,rootId:inbox.rootId,manual:true}
    }}),
    kernel:{get:async(id:string)=>!live?null:id===task.id?task:inbox,toggle:()=>assert.fail('计时不修改任务')},
  } as unknown as TodoService;
  const ui=new TaskFocusController(timer,service,doc);
  t.after(()=>{ui.dispose();timer.dispose();});
  return {timer,ui,advance:(ms:number)=>now+=ms,get now(){return now;},get writes(){return writes;},get reads(){return reads;},
    withdraw:()=>{live=false;},replace:(next:unknown)=>{data=next;}};
}

test('任务、首页和日历共用一次订阅，重复点击只写一次，结束后仍由用户自己勾选完成',async t=>{
  const f=fixture(t), {ui,timer}=f;
  const subscribe=t.mock.method(timer,'subscribe');
  const off=Array.from({length:3},()=>ui.subscribe(()=>{}));
  await flush();assert.equal(f.reads,1);assert.equal(subscribe.mock.callCount(),1);
  const results=await Promise.all([ui.press(task,work),ui.press(task,work)]);
  assert.equal(results[0],results[1]);
  assert.equal(f.writes,1);assert.equal(ui.getState(task.id),'running');
  f.advance(1250);
  assert.match(await ui.press(task,work),/暂停/);
  assert.equal(ui.getState(task.id),'paused');
  f.advance(8000);
  assert.match(await ui.press(task,work),/继续/);
  f.advance(2500);
  await ui.press(inbox);
  assert.equal(ui.getState(task.id),'paused');assert.equal(ui.getState(inbox.id),'running');
  f.advance(500);
  await ui.finish(task,work);
  assert.equal(ui.getState(task.id),undefined);
  assert.equal(ui.getState(inbox.id),'running');
  await ui.finish(inbox);
  assert.equal(await timer.taskFocusMs(task.id),3750);
  assert.equal(await timer.taskFocusMs(inbox.id),500);
  assert.equal(projectFocus(await timer.read(),f.now).totalMs,3750);
  off.forEach(x=>x());
  const before=f.reads;
  await timer.act(other,'start',6);await flush();
  assert.equal(f.reads,before+1);
});

test('过时的暂停、结束、开始按钮不操作其他窗口的计时，失败后刷新原有按钮',async t=>{
  const f=fixture(t),{ui}=f;
  ui.subscribe(()=>{});await flush();
  await ui.press(task,work);
  const otherTask=(revision:number)=>({schema:1,revision,works:[{workId:work,totalMs:0,phase:'focus',remainingMs:1500000,startedAtMs:f.now}]});
  f.replace(otherTask(1)); // Even an externally replaced record with the same revision isn't ours.
  await assert.rejects(ui.finish(task,work),/变化/);
  assert.equal(ui.getState(task.id),undefined);
  f.replace({schema:1,revision:2,works:[]});
  await assert.rejects(ui.press(task,work),/变化/);
  await ui.press(task,work);
  f.replace(otherTask(4));
  await assert.rejects(ui.press(task,work),/变化/);
  assert.equal(f.writes,2);assert.equal(ui.getState(task.id),undefined);
});

test('暂停后任务被移除不能继续，仍可主动结束原计时，不能中断无关的工作区',async t=>{
  const f=fixture(t),{timer,ui}=f;
  ui.subscribe(()=>{});await flush();
  await timer.act(other,'start',0);
  await assert.rejects(ui.finish(task,work));
  assert.equal(f.writes,1);
  await ui.press(task,work);await ui.press(task,work);
  f.withdraw();
  await assert.rejects(ui.press(task,work));
  assert.equal(ui.getState(task.id),'paused');
  await ui.finish(task,work);
  assert.equal(ui.getState(task.id),undefined);
  assert.equal(f.writes,4);
});

test('任务到点只刷新一次，隐藏时不读取，最后一个视图离开时释放监听和计时',async t=>{
  const doc=Object.assign(new EventTarget(),{hidden:false,defaultView:new EventTarget()}) as unknown as Document;
  const f=fixture(t,doc),{ui}=f;
  t.mock.timers.enable({apis:['setTimeout']});
  let calls=0;
  const off=ui.subscribe(()=>{calls++;});
  await flush();
  await ui.press(task,work);
  const reads=f.reads,updates=calls;
  f.advance(1_499_999);t.mock.timers.tick(1_499_999);await flush();
  assert.equal(f.reads,reads);assert.equal(calls,updates);
  f.advance(1);t.mock.timers.tick(1);await flush();
  assert.equal(ui.getState(task.id),undefined);assert.equal(calls,updates+1);
  await ui.press(inbox);
  Object.assign(doc,{hidden:true});doc.dispatchEvent(new Event('visibilitychange'));
  const hidden=f.reads;
  f.advance(1_500_000);t.mock.timers.tick(1_500_000);doc.defaultView!.dispatchEvent(new Event('focus'));await flush();
  assert.equal(f.reads,hidden);
  Object.assign(doc,{hidden:false});doc.dispatchEvent(new Event('visibilitychange'));await flush();
  assert.equal(ui.getState(inbox.id),undefined);
  await ui.press(task,work);
  off();off();
  const released=f.reads;
  doc.defaultView!.dispatchEvent(new Event('focus'));doc.dispatchEvent(new Event('visibilitychange'));
  t.mock.timers.tick(2_000_000);await flush();
  assert.equal(f.reads,released);assert.equal(ui.getState(task.id),undefined);
  ui.dispose();
  await assert.rejects(ui.press(task,work));
});

test('先捕获完成前的本轮，不能结束同一任务后来启动的新一轮，未启动的任务无额外读取',async t=>{
  const f=fixture(t),{ui}=f;
  ui.subscribe(()=>{});await flush();
  await ui.press(task,work);
  const reads=f.reads;
  assert.equal(ui.captureCompletion(inbox.id),undefined);
  const stale=ui.captureCompletion(task.id)!;
  assert.equal(f.reads,reads);
  f.advance(5000);
  await ui.finish(task,work);
  await ui.press(task,work);
  await assert.rejects(stale(),/变化/);
  await flush();
  assert.equal(ui.getState(task.id),'running');
  await ui.press(task,work);
  const captured=ui.captureCompletion(task.id)!;
  f.withdraw();await captured();
  assert.equal(ui.getState(task.id),undefined);
  assert.equal(await f.timer.taskFocusMs(task.id),5000);
});

test('初次显示时按钮还不是暂停，先点开始也不会打断已经在运行的同一任务',async t=>{
  const f=fixture(t),{ui}=f;
  await ui.press(task,work);assert.equal(f.writes,1);
  ui.subscribe(()=>{});
  assert.equal(ui.getState(task.id),undefined);
  await assert.rejects(ui.press(task,work),/变化/);
  assert.equal(ui.getState(task.id),'running');
  assert.equal(f.writes,1);
});

test('初次挂载时勾选，只沿用启动中的读取，不能把同一条任务的新一轮结束',async t=>{
  const f=fixture(t),{ui}=f;
  await ui.press(task,work);
  const before=f.reads;
  const off=ui.subscribe(()=>{});
  const original=ui.captureCompletion(task.id);
  assert.ok(original);
  await flush();assert.equal(f.reads,before+1);
  await original();
  assert.equal(ui.getState(task.id),undefined);
  off();
  await ui.press(task,work);
  ui.subscribe(()=>{});
  const stale=ui.captureCompletion(task.id);
  assert.ok(stale);
  await flush();
  await ui.finish(task,work);await ui.press(task,work);
  await assert.rejects(stale(),/变化/);
  await flush();
  assert.equal(ui.getState(task.id),'running');
});
