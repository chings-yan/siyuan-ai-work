import {test, type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {HomeTodos} from '../src/work/home-todos.ts';
import {WorkPage} from '../src/work/page.ts';
import type {CatalogWork} from '../src/work/catalog.ts';
import {todayKey} from '../src/todos/date.ts';
import type {TodoState} from '../src/todos/service.ts';
import type {NativeTodo, TodoKernel, TodoSeed, TodoQuery} from '../src/todos/types.ts';

const id=(n:number)=>'20270102000000-'+String(n).padStart(7,'0');
const tick=()=>new Promise(r=>setTimeout(r,0));
const noop=async()=>{};
function fixture(t:TestContext,taskFocus?:import('../src/work/task-focus-controls.ts').TaskFocusPort){
  t.mock.timers.enable({apis:['Date'],now:new Date(2027,0,2,0,5)});
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true});
  const root=dom.window.document.querySelector('main')!;
  const works:CatalogWork[]=[1,2].map(n=>({id:id(n),record:{value:{id:id(n),title:'工作区 '+n,goal:'',status:'active'}},
    documents:{value:[]},tasks:{value:[]},rooms:{value:[]},chats:{value:[]},resume:{value:null}}));
  const opened:TodoSeed[]=[],edited:string[]=[],blocks:string[]=[],requests:TodoQuery[]=[];
  const counters={catalog:0,journal:0,writes:0};
  const tasks:NativeTodo[]=[8,7,6,5,4].map(n=>({id:id(n),title:'<b>任务</b> '+n,rootId:id(9),box:id(10),done:false,updated:'1'}));
  const state:TodoState={schema:1,inbox:{id:id(9),title:'收集箱',box:id(10)},scopes:[],items:{
    [id(8)]:{workId:id(1),rootId:id(9),box:id(10),due:todayKey()+'T15:00',endTime:'16:45'},
  }};
  const kernel={list:async(q:TodoQuery)=>{
    requests.push(q);return tasks.filter(task=>!task.done && (!q.cursor||task.id<q.cursor) && (!q.ids?.length||q.ids.includes(task.id))).slice(0,q.limit);
  }} as TodoKernel;
  const service={kernel,read:async()=>{counters.journal++;return state;},toggle:async(task:NativeTodo)=>{
    counters.writes++;const i=tasks.findIndex(r=>r.id===task.id);return tasks[i]={...task,done:!task.done};
  }};
  const page=new WorkPage(root,{taskIntegration:false,context:null,
    homeTodos:{service,taskFocus,editTask:id=>edited.push(id),open:seed=>opened.push(seed),openBlock:async id=>{blocks.push(id);}},
    actions:{enter:noop,resume:noop,openDocument:noop,create:noop,linkDocument:noop},
    catalog:{load:async()=>{counters.catalog++;return {works,continueWorks:[],recentTasks:{kind:'found',value:[]}};}}});
  const click=(selector:string)=>{const b=root.querySelector<HTMLButtonElement>(selector);assert.ok(b,selector);b.click();};
  const act=(name:string)=>click('[data-page-action="'+name+'"]');
  const rows=()=>[...root.querySelectorAll<HTMLElement>('[data-home-todo]')].map(el=>el.dataset.homeTodo);
  t.after(()=>{page.dispose();dom.window.close();});
  return {dom,root,opened,edited,blocks,requests,counters,state,page,works,service,click,act,rows,tasks};
}
test('首页近 7 天按本地创建日期跨年，排除旧任务、明天和已完成项，今天仍看计划和截止',async t=>{
  const f=fixture(t);
  const tomorrow='20270103000000-0000000',start='20261227000000-0000000',old='20261226235959-zzzzzzz';
  const task=f.tasks[0];
  f.tasks.splice(0,f.tasks.length,{...task,id:tomorrow},task,{...task,id:id(7),done:true},
    {...task,id:start,marker:'/'},{...task,id:old,updated:'20270102000100'});
  f.state.items[old]={rootId:id(9),box:id(10),manual:true,deadline:'2027-01-02T08:00'};
  await f.page.refresh();await tick();
  assert.deepEqual(f.rows(),[id(8),start]);
  assert.equal(f.requests.length,1);
  assert.deepEqual(f.requests[0].idRange,{from:start,before:tomorrow});
  assert.deepEqual(f.requests[0].ids,[]);
  assert.equal(f.root.querySelector('[data-page-action=todo-expand]'),null);
  const tab=f.root.querySelector<HTMLButtonElement>('[data-todo-view=all]')!;
  assert.equal(tab.textContent,'近 7 天新增');
  assert.match(tab.title,/今天.*前 6 天.*未完成/);
  f.click('[data-todo-view=today]');await tick();
  assert.deepEqual(f.rows(),[old,id(8)]);
  assert.equal(f.requests.at(-1)?.idRange,undefined);
  f.click('[data-todo-view=all]');await tick();
  t.mock.timers.setTime(new Date(2027,0,3,0,5).getTime());
  f.page.refreshHomeTodos();await tick();
  assert.deepEqual(f.rows(),[tomorrow,id(8)]);
  assert.deepEqual(f.requests.at(-1)?.idRange,{from:'20261228000000-0000000',before:'20270104000000-0000000'});
});
test('首页仅有更早的任务时说明近 7 天范围，任务列表仍能查看全部',async t=>{
  const f=fixture(t);
  for(const task of f.tasks)task.id=task.id.replace('20270102','20261220');
  await f.page.refresh();await tick();
  assert.deepEqual(f.rows(),[]);
  assert.equal(f.requests.length,1);
  assert.match(f.root.querySelector('.sac-todo-empty')!.textContent!,/近 7 天.*未完成/);
  assert.equal(f.root.querySelector('[data-page-action=todo-expand]'),null);
  f.act('todos');assert.equal(f.opened[0].view,'all');
});
test('按分组和标签筛选时先排除创建时间超出范围的项，再按新到旧取一页',async t=>{
  const f=fixture(t);
  const meta={rootId:id(9),box:id(10),workId:id(1),category:'阅读'};
  for(let i=0;i<20;i++)f.state.items['20270103000000-'+String(i).padStart(7,'0')]=meta;
  f.state.items['20261226235959-zzzzzzz']=meta;
  f.state.items[id(7)]={...meta,due:'2027-01-01',important:true};
  f.state.items[id(8)]=meta;
  const preview=new HomeTodos(f.root,{service:f.service,open:noop,openBlock:noop},()=>true,()=>undefined,()=>new Map());
  t.after(()=>preview.dispose());
  preview.setGroup({name:'项目',works:new Map([[id(1),'工作区 1']])});
  f.root.innerHTML=preview.markup(true);
  preview.setCategory('阅读');await tick();
  assert.deepEqual(f.requests.map(q=>q.ids),[[id(8),id(7)]]);
  assert.deepEqual(f.rows(),[id(8),id(7)]);
});
test('home previews scoped native todos once, keeps workspace filters separate and opens the matching destination',async t=>{
  const f=fixture(t);await f.page.refresh();await tick();
  assert.deepEqual(f.rows(),[id(8),id(7),id(6)]);assert.equal(f.requests.length,1);
  assert.equal(f.requests[0].limit,4);assert.deepEqual(f.requests[0].scopes?.map(s=>s.id),[id(9)]);
  assert.equal(f.root.querySelector('[data-home-todo] b'),null);
  assert.match(f.root.querySelector('time')!.textContent!,/15:00–16:45/);
  f.act('todo-source');assert.deepEqual(f.blocks,[]);assert.deepEqual(f.edited,[id(8)]);
  f.act('work-todos');assert.equal(f.opened[0].workId,id(1));
  f.click('[data-home-status=completed]');assert.equal(f.root.querySelectorAll('[data-work-card]').length,0);
  assert.equal(f.rows().length,3);assert.equal(f.counters.journal,1);
  f.click('[data-todo-view=today]');await tick();assert.deepEqual(f.rows(),[id(8)]);
  f.act('todos');f.act('todo-add');
  assert.equal(f.opened[1].view,'today');assert.equal(f.opened[1].compose,false);
  assert.equal(f.opened[2].compose,true);assert.equal(f.opened[2].workId,undefined);
  assert.equal(f.opened[2].workNames?.get(id(2)),'工作区 2');
  f.click('[data-todo-view=inbox]');await tick();assert.ok(!f.rows().includes(id(8)));
  f.page.refreshHomeTodos(true);await tick();
  assert.ok(!f.rows().includes(id(8)));assert.equal(f.counters.catalog,1);
  assert.ok(f.root.querySelector('[data-todo-view=inbox][aria-pressed=true]'));
  assert.ok(f.root.querySelector('[data-home-status=completed][aria-pressed=true]'));
  f.page.createdWork(id(2));await f.page.refresh();assert.equal(f.root.querySelector<HTMLElement>('[data-work-card]')?.dataset.workCard,id(2));
});
test('marking a native todo done and undoing changes only the task, repeated clicks never issue duplicate writes',async t=>{
  const f=fixture(t);await f.page.refresh();await tick();
  f.act('todo-toggle');f.act('todo-toggle');await tick();
  assert.equal(f.counters.writes,1);assert.ok(!f.rows().includes(id(8)));
  f.act('todo-undo');await tick();assert.equal(f.rows()[0],id(8));
  assert.equal(f.works[0].record.value?.status,'active');assert.equal(f.counters.catalog,1);
});
test('普通刷新保留有效的完成撤销，其他入口恢复后撤下旧提示，不额外读取任务',async t=>{
  const f=fixture(t);await f.page.refresh();await tick();
  f.act('todo-toggle');await tick();
  f.page.refreshHomeTodos();await tick();
  assert.ok(f.root.querySelector('[data-page-action=todo-undo]'));
  await f.service.toggle(f.tasks[0]);
  const count=f.requests.length;
  f.page.refreshHomeTodos();await tick();
  assert.equal(f.requests.length,count+1);
  assert.equal(f.rows()[0],id(8));
  assert.equal(f.root.querySelector('.sac-todo-status,[data-page-action=todo-undo]'),null);
});
test('no background reads, empty scope never queries SiYuan, latest request wins and a detached page stays silent',async t=>{
  const f=fixture(t);f.root.hidden=true;await f.page.refresh();assert.equal(f.counters.journal,0);
  f.root.hidden=false;f.state.inbox=undefined;f.page.refreshReadingProgress();await tick();
  assert.equal(f.requests.length,0);assert.equal(f.rows().length,0);
  f.state.inbox={id:id(9),title:'收集箱',box:id(10)};
  const read=f.service.read;
  let finish!:(s:TodoState)=>void;
  f.service.read=()=>new Promise(r=>finish=r);
  f.page.refreshHomeTodos();f.click('[data-todo-view=today]');f.click('[data-todo-view=inbox]');
  f.service.read=read;finish(f.state);await tick();assert.ok(!f.rows().includes(id(8)));assert.equal(f.rows().length,3);
  f.service.read=()=>new Promise(r=>finish=r);
  f.page.refreshHomeTodos();const count=f.requests.length;
  f.page.dispose();finish(f.state);await tick();assert.equal(f.requests.length,count);
});
test('unreadable todos do not hide workspace navigation or invite duplicate creation',async t=>{
  const f=fixture(t);const read=f.service.read;f.service.read=async()=>{throw Error('private text');};
  await f.page.refresh();await tick();assert.equal(f.root.querySelectorAll('[data-work-card]').length,2);
  assert.doesNotMatch(f.root.textContent!,/private text/);
  f.service.read=read;f.act('todo-retry');await tick();assert.equal(f.rows().length,3);
});
test('native changes made in work detail refresh the home preview on back without a new catalog scan',async t=>{
  const f=fixture(t);await f.page.refresh();await tick();
  f.act('detail');f.state.items[id(8)].workId=id(2);
  f.page.refreshHomeTodos();assert.equal(f.counters.journal,1);
  f.act('back');await tick();
  assert.equal(f.root.querySelector<HTMLButtonElement>('[data-home-todo] [data-page-action="work-todos"]')?.dataset.workId,id(2));
  assert.equal(f.counters.catalog,1);
});

test('首页一批记录都已完成时，提示指向实际可用的「进入任务列表」，不要求寻找旧入口',async t=>{
  const f=fixture(t);
  // Even the bounded follow-up can be exhausted by completed rows.
  for(let i=0;i<25;i++)f.state.items[id(100+i)]={rootId:id(9),box:id(10),due:todayKey()};
  f.service.kernel.list=async()=>[];
  for(const compact of [true,false]){
    const host=f.dom.window.document.createElement('main');
    const opened:TodoSeed[]=[];
    const preview=new HomeTodos(host,{service:f.service,open:seed=>opened.push(seed),openBlock:noop},()=>true,()=>undefined,()=>new Map());
    t.after(()=>preview.dispose());
    host.innerHTML=preview.markup(compact);
    preview.handle(host.querySelector<HTMLButtonElement>('[data-todo-view=today]')!);
    await tick();
    const all=host.querySelector<HTMLButtonElement>('[data-page-action=todos]')!;
    assert.equal(all.textContent,'进入任务列表');
    assert.ok(host.querySelector('.sac-todo-empty')?.textContent?.includes('「'+all.textContent+'」'));
    assert.doesNotMatch(host.textContent!,/管理待办/);
    preview.handle(all);
    assert.equal(opened[0]?.view,'today');
  }
});

test('首页的来源和任务块是两个独立目标，旧计划不标红，进行中仍可完成',async t=>{
  const f=fixture(t);
  const m=f.state.items[id(8)];
  m.source=id(25);m.due='2020-01-01T08:00';m.deadline='';
  f.tasks[0].marker='/';
  await f.page.refresh();await tick();
  const first=f.root.querySelector('[data-home-todo]')!;
  assert.equal(first.querySelector('[data-overdue]'),null);
  assert.match(first.textContent!,/进行中/);
  f.act('todo-origin');f.act('todo-source');assert.deepEqual(f.blocks,[id(25)]);assert.deepEqual(f.edited,[id(8)]);
});

test('首页重复点击专注只提交一次，保留焦点与撤销，下次更新不重查列表',async t=>{
  const listeners=new Set<()=>void>();
  let running=false,presses=0;
  const f=fixture(t,{
    getState:key=>running&&key===id(8)?'running':undefined,
    subscribe(cb){listeners.add(cb);return ()=>listeners.delete(cb);},
    async press(task,workId){
      assert.equal(task.id,id(8));assert.equal(workId,id(1));
      presses++;running=true;listeners.forEach(cb=>cb());return '已开始专注';
    },async finish(){return '';}
  });
  await f.page.refresh();await tick();
  f.click('[data-home-todo="'+id(7)+'"] [data-page-action=todo-toggle]');await tick();
  const undo=f.root.querySelector('[data-page-action=todo-undo]');assert.ok(undo);
  const b=f.root.querySelector<HTMLButtonElement>('[data-page-action=todo-focus]')!;
  const reads=f.requests.length;
  b.focus();b.click();b.click();await tick();
  assert.equal(presses,1);assert.equal(b.dataset.taskFocus,'running');
  assert.equal(f.requests.length,reads);
  assert.equal(f.dom.window.document.activeElement,b);
  assert.equal(undo.isConnected,true);
  running=false;listeners.forEach(cb=>cb());
  assert.equal(b.dataset.taskFocus,'idle');
  assert.equal(f.requests.length,reads);
  f.page.dispose();assert.equal(listeners.size,0);
});

test('首页今天按计划和截止分别显示原因，双日期不重复显示',async t=>{
  const f=fixture(t);
  f.state.items[id(8)].deadline='';
  f.state.items[id(7)]={rootId:id(9),box:id(10),deadline:todayKey()+'T21:00'};
  await f.page.refresh();await tick();
  f.click('[data-todo-view=today]');await tick();
  assert.deepEqual(f.rows(),[id(8),id(7)]);
  assert.deepEqual([...f.root.querySelectorAll('[data-home-todo] time')].map(el=>el.textContent),['今天计划 15:00–16:45','今天截止 21:00']);
});

test('首页任务按需展开，收起不再读取也不切换工作台',async t=>{
  const f=fixture(t);
  for(let i=10;i<40;i++)f.tasks.unshift({...f.tasks[0],id:id(i)});
  await f.page.refresh();await tick();
  f.act('todo-expand');await tick();
  assert.equal(f.rows().length,23);
  assert.deepEqual(f.requests.map(q=>q.limit),[4,24]);
  const queries=f.requests.length;
  f.act('todo-expand');await tick();
  assert.equal(f.rows().length,3);assert.equal(f.requests.length,queries);assert.equal(f.opened.length,0);
});

function todayRows(f:ReturnType<typeof fixture>,count:number,open=count){
  const row=f.tasks[0];
  f.tasks.length=0;f.state.items={};
  for(let i=count;i>0;i--){
    const key=id(100+i);
    f.tasks.push({...row,id:key,done:i>open});
    f.state.items[key]={box:id(10),rootId:id(9),due:todayKey(),deadline:''};
  }
}
test('首页今天前十二条完成时沿游标补足，不漏掉最后一条且不额外读日记',async t=>{
  const f=fixture(t);todayRows(f,13,1);
  await f.page.refresh();await tick();
  f.requests.length=0;const reads=f.counters.journal;
  f.click('[data-todo-view=today]');await tick();
  assert.deepEqual(f.rows(),[id(101)]);
  assert.deepEqual(f.requests.map(q=>q.limit),[4,4,4,1]);
  assert.equal(f.counters.journal,reads+1);
  assert.equal(f.root.querySelector('[data-page-action=todo-expand]'),null);
});
test('首页补查有限，无法确定有无待办时仍可继续查找，展开不受第一次上限影响',async t=>{
  const f=fixture(t);todayRows(f,60,1);
  await f.page.refresh();await tick();
  f.requests.length=0;
  f.click('[data-todo-view=today]');await tick();
  assert.ok(f.requests.length<=6);
  assert.equal(f.rows().length,0);
  assert.match(f.root.querySelector('[data-page-action=todo-expand]')!.textContent!,/继续查找/);
  f.act('todo-expand');await tick();
  assert.deepEqual(f.rows(),[id(101)]);
});
test('展开后区分恰好 23 项、确有更多和未读完，收起后不残留',async t=>{
  const f=fixture(t);todayRows(f,30);
  await f.page.refresh();await tick();
  f.act('todo-expand');await tick();
  assert.equal(f.rows().length,23);
  assert.match(f.root.textContent!,/已显示 23 条，还有更多/);
  f.act('todo-expand');await tick();
  assert.doesNotMatch(f.root.textContent!,/已显示 23 条/);
  todayRows(f,23);f.act('todo-expand');await tick();
  assert.equal(f.rows().length,23);
  assert.doesNotMatch(f.root.textContent!,/还有更多|尚未查完/);
});
test('首页补查过程中切换到近七天，迟到的结果不能覆盖',async t=>{
  const f=fixture(t);todayRows(f,13,1);
  await f.page.refresh();await tick();
  const list=f.service.kernel.list;let resume!:()=>void;
  f.service.kernel.list=async q=>{
    if(q.ids?.includes(id(101)))await new Promise<void>(r=>resume=r);
    return list(q);
  };
  f.click('[data-todo-view=today]');await tick();
  assert.ok(resume);
  f.tasks.unshift({...f.tasks.at(-1)!,id:id(500)});
  f.click('[data-todo-view=all]');await tick();
  resume();await tick();
  assert.deepEqual(f.rows(),[id(500),id(101)]);
});
