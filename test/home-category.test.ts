import {test,type TestContext} from 'node:test';
import {strict as assert} from 'node:assert';
import {JSDOM} from 'jsdom';
import {WorkPage} from '../src/work/page.ts';
import {homeTodoSource} from '../src/work/calendar-due.ts';
import type {TodoState} from '../src/todos/service.ts';
import type {TodoKernel,TodoSeed,TodoQuery,NativeTodo} from '../src/todos/types.ts';
import type {PlanIntent} from '../src/work/calendar-schedule.ts';

const [taskA,taskB,taskC,taskD,taskE,task0]=Array.from('abcde0',key=>'20280301000000-000000'+key);
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const noop=async()=>{};
const day='2028-03-01',id='20261226000000-aaaaaaa';
async function setup(t:TestContext){
  t.mock.timers.enable({apis:['Date'],now:new Date(2028,2,1,12)});
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true});
  const root=dom.window.document.querySelector('main')!;
  const opened:TodoSeed[]=[],requests:TodoQuery[]=[],plans:(PlanIntent|undefined)[]=[];
  const counters={catalog:0,journal:0,history:0};
  const normal={box:'box',rootId:'doc'};
  const state:TodoState={schema:1,inbox:{id:'doc',title:'待办',box:'box'},scopes:[],items:{
    [taskA]:{...normal,workId:id,category:'阅读',due:day+'T08:00'},
    [taskB]:{...normal,category:'个人',due:day+'T09:15'},
    [taskC]:{...normal,category:'<em>工作</em>',due:day+'T09:30'},
    [taskD]:{...normal,due:day+'T13:00'},
    [taskE]:{...normal,category:'阅读'}
  }};
  const tasks:NativeTodo[]=[taskE,taskD,taskC,taskB,taskA,task0].map(key=>({...normal,id:key,title:'任务 '+key,updated:'1',done:false}));
  const kernel={list:async(q:TodoQuery)=>{
    requests.push(q);
    return tasks.filter(task=>(q.done===undefined||task.done===q.done)&&(!q.cursor||task.id<q.cursor)&&
      (q.scopes||q.ids?.includes(task.id))).slice(0,q.limit);
  }} as TodoKernel;
  let done!:()=>void;
  const deferred=new Promise<void>(resolve=>{done=resolve;});
  const service=homeTodoSource({kernel,read:async()=>{counters.journal++;return state;},toggle:async task=>{
    await deferred;task.done=!task.done;return task;
  }});
  const page=new WorkPage(root,{taskIntegration:false,context:null,
    homeCalendar:{agenda:{...service,reschedule:async()=>state},history:{month:async()=>{counters.history++;return [];}},
      now:()=>new Date(day+'T12:00')},
    homeTodos:{service,open:seed=>opened.push(seed),openBlock:noop},
    actions:{calendar:(_d,_plan,intent)=>{plans.push(intent);},enter:noop,resume:noop,openDocument:noop,create:noop,linkDocument:noop},
    catalog:{load:async()=>{counters.catalog++;return {works:[{id,record:{value:{id,title:'工作',group:'项目',goal:'',status:'active'}},
      resume:{value:null},documents:{value:[]},chats:{value:[]},rooms:{value:[]},tasks:{value:[]}}],
      continueWorks:[],recentTasks:{kind:'found',value:[]}};}}});
  const find=(sel:string)=>{const n=root.querySelector<HTMLSelectElement>(sel);assert.ok(n,sel);return n;};
  const click=async(sel:string)=>{find(sel).click();await tick();};
  const filter=async(value:string)=>{
    const field=find('[data-agenda-category]');
    field.value=value;assert.equal(field.value,value);
    field.dispatchEvent(new dom.window.Event('change',{bubbles:true}));await tick();
  };
  t.after(()=>{page.dispose();dom.window.close();});
  await page.refresh();await tick();
  return {page,state,root,find,filter,click,counters,requests,plans,opened,done,
    events:()=>Array.from(root.querySelectorAll<HTMLElement>('[data-event]'),n=>n.dataset.event),
    rows:()=>Array.from(root.querySelectorAll<HTMLElement>('[data-home-todo]'),n=>n.dataset.homeTodo)};
}
test('日历和待办只有一个筛选入口，共用一次日志读取，未分类含无附加数据的原生任务',async t=>{
  const f=await setup(t);
  assert.equal(f.root.querySelector('em'),null);
  assert.deepEqual(f.events(),[taskA,taskB,taskC,taskD]);
  assert.equal(f.root.querySelector('[data-agenda-action=day]'),null);
  assert.deepEqual(f.counters,{catalog:1,journal:1,history:0});
  f.requests.length=0;await f.filter('阅读');
  assert.deepEqual(f.events(),[taskA]);assert.deepEqual(f.rows(),[taskE,taskA]);
  assert.deepEqual(f.counters,{catalog:1,journal:2,history:0});
  assert.ok(f.requests.every(q=>!q.scopes&&q.ids?.every(key=>key===taskA||key===taskE)));
  await f.filter('');assert.deepEqual(f.events(),[taskD]);assert.deepEqual(f.rows(),[taskD,task0]);
  await f.filter('<em>工作</em>');assert.deepEqual(f.events(),[taskC]);
  assert.equal(f.root.querySelector('em'),null);
  await f.click('[data-page-action=clear-todo-category]');
  assert.equal(f.find('[data-agenda-category]').value,'*');
  assert.deepEqual(f.events(),[taskA,taskB,taskC,taskD]);
  await f.click('[data-agenda-view=week]');
  assert.deepEqual(f.events(),[taskA,taskB,taskC]);
});
test('全局新建不预填标签，放大日历、管理待办及预览沿用分类，独立项目仍可看全部',async t=>{
  const f=await setup(t);await f.filter('阅读');
  await f.click('[data-agenda-action=new]');await f.click('[data-event="'+taskA+'"]');
  await f.click('[data-trend-action=expand]');assert.equal(f.root.querySelector('[data-page-action=calendar]'),null);
  assert.deepEqual(f.plans,[{kind:'new',category:'阅读'},{kind:'edit',id:taskA,category:'阅读'},
    {kind:'browse',view:'month',category:'阅读'}]);
  await f.click('[data-page-action=todo-add]');await f.click('[data-home-todos] [data-page-action=todos]');
  await f.click('[data-home-todo="'+taskA+'"] [data-page-action=work-todos]');await f.click('[data-work-card] [data-page-action=work-todos]');
  assert.deepEqual(f.opened.map(s=>s.category),[undefined,'阅读','阅读',undefined]);assert.ok(f.opened[0].compose);
  assert.equal(f.opened[2].workId,id);assert.equal(f.opened[3].workId,id);
});
test('异步完成期间切换分类，旧回执不会出现在新列表里，收起日历仍能清除筛选',async t=>{
  const f=await setup(t);await f.filter('阅读');
  await f.click('[data-home-todo="'+taskA+'"] [data-page-action=todo-toggle]');await f.filter('个人');
  f.done();await tick();await tick();
  assert.deepEqual(f.rows(),[taskB]);assert.equal(f.root.querySelector('[data-page-action=todo-undo]'),null);
  await f.click('[data-trend-action=fold]');await f.click('[data-page-action=clear-todo-category]');
  await f.click('[data-trend-action=fold]');
  assert.equal(f.find('[data-agenda-category]').value,'*');assert.equal(f.counters.history,0);
});
test('最后一项改类后可清除空结果，选中分类不会静默扩大到全部日程',async t=>{
  const f=await setup(t);await f.filter('个人');
  delete f.state.items[taskB].category;
  await f.click('[data-trend-action=next]');
  assert.equal(f.find('[data-agenda-category]').value,'个人');
  assert.deepEqual(f.events(),[]);
  await f.click('[data-trend-action=prev]');assert.deepEqual(f.events(),[]);
  await f.filter('*');assert.ok(f.events().includes(taskB));
});

test('放大与缩回共用日期和分类，无改动不重读，切换分类只刷新一次，清空分类可回到全部',async t=>{
  const f=await setup(t);
  assert.deepEqual(f.page.calendarSelection(),{day,view:'month',category:undefined,planning:true});
  await f.filter('阅读');
  await f.click('[data-agenda-date="2028-03-02"]');
  const before=f.counters.journal;
  f.page.restoreCalendar('2028-03-02','阅读',false,false);
  await tick();assert.equal(f.counters.journal,before);
  f.page.restoreCalendar(day,'个人',false,false);
  await tick();assert.equal(f.counters.journal,before+1);
  assert.deepEqual(f.rows(),[taskB]);assert.deepEqual(f.events(),[taskB]);
  assert.equal(f.find('[data-selected]').dataset.monthDay,day);
  assert.equal(f.find('[data-agenda-category]').value,'个人');
  f.page.restoreCalendar('2028-03-11',undefined,false,true);
  f.page.refreshHomeTodos(false,true,'2028-03-11');await tick();
  assert.equal(f.counters.journal,before+2);
  assert.deepEqual(f.page.calendarSelection(),{day:'2028-03-11',view:'month',category:undefined,planning:true});
  assert.equal(f.find('[data-agenda-category]').value,'*');assert.deepEqual(f.events(),[taskA,taskB,taskC,taskD]);
  assert.equal(f.find('[data-selected]').dataset.monthDay,'2028-03-11');
  assert.equal(f.counters.history,0);
});
test('热力图放大保留日期和任务分类，返回时显示选中的那一周',async t=>{
  const f=await setup(t);
  await f.click('[data-agenda-view=week]');
  await f.filter('阅读');
  await f.click('[data-calendar-mode=heat]');
  assert.equal(f.page.calendarSelection()?.planning,false);
  await f.click('[data-trend-action=expand]');
  assert.deepEqual(f.plans,[{kind:'browse',view:'week',category:'阅读'}]);
  f.page.restoreCalendar('2028-03-15','个人',false,false);await tick();
  await f.click('[data-calendar-mode=heat]');
  assert.equal(f.find('[data-selected]').dataset.monthDay,'2028-03-15');
  assert.equal(f.page.calendarSelection()?.view,'week');
  assert.equal(f.find('[data-agenda-category]').value,'个人');
  assert.deepEqual(f.rows(),[taskB]);
});
