import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
import {JSDOM} from 'jsdom';
import {WorkFocusTimer,projectFocus,UNASSIGNED_CLOCK} from '../src/work/focus-timer.ts';
import {focusNativeTask} from '../src/work/focus-task.ts';
import {WorkFocusShortcut} from '../src/work/focus-shortcut.ts';
import type {NativeTodo} from '../src/todos/types.ts';
import type {TodoService} from '../src/todos/service.ts';

const a='20261203000000-alpha01', b='20261203000000-bravo02', taskId='20261203000000-task001';
const item:NativeTodo={id:taskId,rootId:a,box:b,done:false,updated:'20261203000000',title:'整理笔记 <i>标签</i>'};
function setup(t:TestContext){
 let now=10_000,data:unknown,writes=0;
 const make=()=>{
   const timer=new WorkFocusTimer({pluginName:'test-task-focus',hasWork:async id=>id===a||id===b,now:()=>now,
     storage:{loadData:async()=>structuredClone(data),saveData:async(_k,v)=>{writes++;data=structuredClone(v);}}});
   t.after(()=>timer.dispose());return timer;
 };
 let workId:string|undefined=a, live:NativeTodo|null=item, manual=true;
 const todos={
  read:async()=>({schema:1,scopes:[],items:{[taskId]:{rootId:a,box:b,workId,manual}}}),
  kernel:{get:async()=>live},
 } as unknown as TodoService;
 const timer=make();
 return {timer, make, get writes(){return writes;},get data(){return data;},get now(){return now;},advance:(n:number)=>{now+=n;},
  setWork:(id?:string)=>{workId=id;},setLive:(task:NativeTodo|null)=>{live=task;},remove:()=>{manual=false;},
  start:(id?:string,clock=timer)=>focusNativeTask(clock,todos,item,id),corrupt:(raw:unknown)=>{data=raw;}};
}

test('a native task shares the Work timer, caps elapsed time and credits only active segments once',async t=>{
 const h=setup(t);
 assert.match(await h.start(a),/开始/);
 h.advance(5432);
 assert.match(await h.start(a),/专注中/);
 assert.equal(h.writes,1);
 const peer=h.make();let state=await peer.read();
 assert.equal(projectFocus(state,h.now,a).task?.title,item.title);
 assert.equal(projectFocus(state,h.now,a).task?.totalMs,5432);
 assert.equal(projectFocus(state,h.now).totalMs,5432);
 state=await peer.act(b,'start',state.revision);h.advance(4321);
 assert.equal(await h.timer.taskFocusMs(taskId),5432);
 assert.match(await h.start(a),/继续/);
 h.advance(24*60*60_000);
 state=await peer.read();
 assert.equal(projectFocus(state,h.now,a).workMs,1_500_000);
 assert.equal(projectFocus(state,h.now).totalMs,1_504_321);
 assert.equal(await peer.taskFocusMs(taskId),1_500_000);
 state=await peer.act(a,'rest',state.revision);h.advance(714);
 assert.equal(await peer.taskFocusMs(taskId),1_500_000);
 await peer.act(a,'finish',state.revision);
 assert.ok(!JSON.stringify(h.data).includes(item.title));
 h.setWork(b);
 await assert.rejects(h.start(b),/结束/);
 state=await peer.read();await peer.act(b,'finish',state.revision);
 await h.start(b);h.advance(654);
 state=await peer.read();await peer.act(b,'finish',state.revision);
 assert.equal(await peer.taskFocusMs(taskId),1_500_654);
 assert.equal(projectFocus(await peer.read(),h.now,b).workMs,4975);
 assert.equal(projectFocus(await peer.read(),h.now).totalMs,1_504_975);
});

test('stale task scope, completion or ownership cannot start, and competing task clicks share one write',async t=>{
 const h=setup(t);
 await assert.rejects(h.start(b));
 h.setLive(null);await assert.rejects(h.start(a));
 h.setLive({...item,done:true});await assert.rejects(h.start(a));
 h.setLive({...item,rootId:b});await assert.rejects(h.start(a));
 h.setLive(item);assert.equal(h.writes,0);
 await Promise.all([h.start(a),h.start(a,h.make())]);assert.equal(h.writes,1);
 h.remove();await assert.rejects(h.start(a));assert.equal(h.writes,1);
});

test('unassigned tasks are actionable through the same toolbar with no workspaces or duplicate totals',async t=>{
 const h=setup(t);h.setWork();await h.start();h.advance(6000);
 const state=await h.timer.read();assert.equal(projectFocus(state,h.now).totalMs,0);
 assert.equal(await h.timer.taskFocusMs(taskId),6000);
 const dom=new JSDOM('<button></button>',{pretendToBeVisual:true});
 const doc=dom.window.document, launcher=doc.querySelector('button')!;
 const ui=new WorkFocusShortcut(launcher,h.timer,{pluginName:'test-task-focus',listWorks:async()=>[],contextWork:()=>null});
 t.mock.method(Date,'now',()=>h.now);
 t.after(()=>{ui.dispose();dom.window.close();});
 const waitFor=async(ready:()=>boolean)=>{
   for(let i=0;i<100&&!ready();i++)await new Promise<void>(resolve=>setTimeout(resolve,5));
   assert.ok(ready());
 };
 ui.toggle();await waitFor(()=>!!doc.querySelector('[data-focus-action=finish]'));
 assert.equal(doc.querySelector('select')!.value,UNASSIGNED_CLOCK);
 const title=doc.querySelector('[data-focus-task]')!;
 assert.ok(title.textContent?.includes(item.title));assert.match(title.textContent!,/6 秒/);
 assert.equal(title.querySelector('i'),null);
 doc.querySelector<HTMLButtonElement>('[data-focus-action=finish]')!.click();await waitFor(()=>!doc.querySelector('[data-focus-action=finish]'));
 assert.equal(projectFocus(await h.timer.read(),h.now).runningWorkId,null);
 assert.equal(await h.timer.taskFocusMs(taskId),6000);
 assert.equal(doc.querySelector('[data-focus-action=start]'),null);
 ui.dispose();assert.equal(doc.querySelector('[data-focus-popover]'),null);
});

test('task focus records with invalid cumulative data are never overwritten',async t=>{
 const h=setup(t);await h.start(a);h.advance(5000);await h.timer.act(a,'pause',1);
 const raw=h.data as {taskTotals:Record<string,number>};
 for(const invalid of [-1,null,'5000',Number.MAX_SAFE_INTEGER]){
  h.corrupt({...raw,taskTotals:{[taskId]:invalid}});
  await assert.rejects(h.start(a));assert.equal(h.writes,2);
 }
});

test('parallel views share one in-flight read and retain no inactive task counters',async t=>{
 let reads=0;
 const taskTotals=Object.fromEntries(Array.from({length:3000},(_,i)=>['20261203000000-'+String(i).padStart(7,'0'),1000*i]));
 const timer=new WorkFocusTimer({pluginName:'compact-focus-test',hasWork:async()=>true,storage:{
   loadData:async()=>{reads++;return {schema:3,revision:1,works:[],taskTotals};},
   saveData:async()=>assert.fail('viewing timers never writes data')
 }});
 t.after(()=>timer.dispose());
 const snapshots=await Promise.all(Array.from({length:12},()=>timer.read()));
 assert.equal(reads,1);
 assert.equal(new Set(snapshots).size,1);
 const [snapshot]=snapshots;
 const [key]=Object.getOwnPropertySymbols(snapshot);
 assert.deepEqual(Reflect.get(snapshot,key).taskTotals,{});
 const latest=await timer.read();
 assert.notEqual(latest,snapshot);
 assert.equal(reads,2);
 assert.equal(await timer.taskFocusMs('20261203000000-0002999'),2_999_000);
});

test('switching an active task to a different Work requires ending the previous interval first',async t=>{
 const h=setup(t);
 await h.start(a);
 h.advance(2000);
 h.setWork(b);
 await assert.rejects(h.start(b),/结束/);
 assert.equal(h.writes,1);
 assert.equal(projectFocus(await h.timer.read(),h.now,a).task?.totalMs,2000);
 h.advance(1_500_000);
 await h.start(b);
 h.advance(4000);
 assert.equal(await h.timer.taskFocusMs(taskId),1_504_000);
 const snapshot=await h.timer.read();
 assert.equal(projectFocus(snapshot,h.now,a).workMs,1_500_000);
 assert.equal(projectFocus(snapshot,h.now,b).workMs,4_000);
});
