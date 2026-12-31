import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {WorkPage} from '../src/work/page.ts';
import type {CatalogWork} from '../src/work/catalog.ts';
import {groupScope} from '../src/work/work-group.ts';
import {dueDays,homeTodoSource} from '../src/work/calendar-due.ts';
import type {PlanIntent} from '../src/work/calendar-schedule.ts';
import type {TodoState} from '../src/todos/service.ts';
import type {TodoKernel,TodoSeed,TodoQuery,NativeTodo} from '../src/todos/types.ts';

const [taskA,taskB,taskC,taskD,taskE,taskF,taskG]=Array.from('abcdefg',key=>'20280301000000-000000'+key);
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const noop=async()=>{};
const day='2028-03-01',next='2028-03-02';
const id=(n:number)=>'20280201000000-'+String(n).padStart(7,'0');
function work(n:number,group?:string):CatalogWork{
  return {id:id(n),record:{value:{id:id(n),title:'书目 '+n,goal:'',status:n===2?'completed':'active',group}},
    tasks:{value:[]},rooms:{value:[]},chats:{value:[]},documents:{value:[]},resume:{value:null}};
}
const picker='[data-work-group-filter]',category='[data-agenda-category]';
async function mount(t:TestContext){
  t.mock.timers.enable({apis:['Date'],now:new Date(2028,2,1,12)});
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true});
  const root=dom.window.document.querySelector('main')!;
  const works=[work(1,'阅读'),work(2,'阅读'),work(3,'项目'),work(4),work(5,'空组')];
  const counters={catalog:0,journal:0,history:0,writes:0};
  const queries:TodoQuery[]=[],opened:TodoSeed[]=[],plans:(PlanIntent|undefined)[]=[];
  const normal={box:'box',rootId:'doc'};
  const state:TodoState={schema:1,inbox:{id:'doc',title:'待办',box:'box'},scopes:[],items:{
    [taskA]:{...normal,workId:id(1),category:'会议',due:day+'T08:00'},
    [taskB]:{...normal,workId:id(2),due:day+'T10:00'},
    [taskC]:{...normal,workId:id(3),category:'阅读',due:next},
    [taskD]:{...normal,workId:id(4),category:'会议',due:day+'T11:00'},
    [taskE]:{...normal,category:'会议',due:day+'T12:00'},
    [taskF]:{...normal,workId:id(1),category:'笔记'},
    [taskG]:{...normal,workId:id(2),category:'会议',due:day+'T11:30'}
  }};
  const tasks:NativeTodo[]=Object.keys(state.items).reverse().map(key=>({...normal,id:key,title:'任务 '+key,updated:'1',done:key===taskG}));
  const hooks={query:async(_q:TodoQuery)=>{},verify:async(_owner:string)=>true};
  const kernel={list:async(q:TodoQuery)=>{
    queries.push(q);await hooks.query(q);
    return tasks.filter(task=>(q.done===undefined||task.done===q.done)&&(!q.cursor||task.id<q.cursor)&&
      (q.scopes||q.ids?.includes(task.id))).slice(0,q.limit);
  }} as TodoKernel;
  const service=homeTodoSource({kernel,read:async()=>{counters.journal++;return state;},toggle:async task=>{
    counters.writes++;task.done=!task.done;return task;
  }});
  const page=new WorkPage(root,{taskIntegration:false,context:null,
    homeCalendar:{agenda:{...service,reschedule:async()=>state},history:{month:async()=>{counters.history++;return [];}},
      dueDays:(a,b,current,group,category)=>dueDays(service,a,b,current,group,category),now:()=>new Date(day+'T12:00')},
    homeTodos:{service,open:seed=>opened.push(seed),openBlock:noop,verifyGroupWork:key=>hooks.verify(key)},
    actions:{calendar:(_d,_plan,intent)=>{plans.push(intent);},enter:noop,resume:noop,openDocument:noop,create:noop,linkDocument:noop,setGroup:noop},
    catalog:{load:async()=>{counters.catalog++;return {works,continueWorks:[],recentTasks:{kind:'found',value:[]}};}}});
  const find=(sel:string)=>{const n=root.querySelector<HTMLSelectElement>(sel);assert.ok(n,sel);return n;};
  const change=async(sel:string,value:string,type='change')=>{
    const n=find(sel);n.value=value;assert.equal(n.value,value);
    n.dispatchEvent(new dom.window.Event(type,{bubbles:true}));await tick();
  };
  const click=async(sel:string)=>{find(sel).click();await tick();};
  const ids=(key:string)=>Array.from(root.querySelectorAll('['+key+']'),n=>n.getAttribute(key));
  t.after(()=>{page.dispose();dom.window.close();});
  await page.refresh();await tick();
  return {page,root,find,works,state,hooks,counters,queries,plans,opened,change,click,select:(value:string)=>change(picker,value),
    cards:()=>ids('data-work-card'),events:()=>ids('data-event'),rows:()=>ids('data-home-todo')};
}

test('分组按工作区归属联动，无同名误配。列表搜索、状态和已完成工作区不改变日历和待办的范围',async t=>{
  const f=await mount(t),before=structuredClone(f.state);
  assert.equal(f.root.querySelectorAll(picker).length,1);
  f.queries.length=0;await f.select('阅读');
  assert.deepEqual(f.events(),[taskA,taskB,taskG]);assert.deepEqual(f.rows(),[taskF,taskB,taskA]);
  assert.equal(f.root.querySelector('[data-agenda-action=day]'),null);
  assert.deepEqual(f.cards(),[id(1),id(2)]);
  assert.match(f.find('[data-agenda-date="'+day+'"]').getAttribute('aria-label')!,/3 项日程，已完成 1 项/);
  assert.ok(f.queries.every(q=>!q.scopes&&q.ids?.every(key=>[taskA,taskB,taskF,taskG].includes(key))));
  assert.doesNotMatch(f.find(category).textContent!,/阅读/);
  await f.click('[data-home-status=completed]');await f.change('[data-work-search]','书目 2','input');
  assert.deepEqual(f.cards(),[id(2)]);assert.deepEqual(f.events(),[taskA,taskB,taskG]);assert.deepEqual(f.rows(),[taskF,taskB,taskA]);
  assert.deepEqual(f.counters,{catalog:1,journal:2,history:0,writes:0});assert.deepEqual(f.state,before);
  await f.click('[data-agenda-view=week]');
  assert.deepEqual(f.events(),[taskA,taskB,taskG]);
});

test('组内日历和管理沿用筛选，全局新建只传候选项目，切组时保留日期和标签',async t=>{
  const f=await mount(t);await f.select('阅读');await f.change(category,'会议');
  assert.deepEqual(f.rows(),[taskA]);assert.deepEqual(f.events(),[taskA,taskG]);
  await f.click('[data-agenda-date="'+next+'"]');
  await f.click('[data-agenda-action=new]');await f.click('[data-trend-action=expand]');
  await f.click('[data-page-action=todo-add]');await f.click('[data-home-todos] [data-page-action=todos]');
  const scope=f.page.calendarSelection()!.group!;
  assert.deepEqual([...scope.works.keys()],[id(1),id(2)]);
  assert.equal(f.opened[0].compose,true);
  assert.equal(f.opened[0].group,undefined);assert.equal(f.opened[0].category,undefined);
  assert.equal(f.opened[0].workId,undefined);
  for(const request of [f.opened[1],...f.plans]){
    assert.equal(request?.group,scope);assert.equal(request?.category,'会议');
  }
  assert.equal(f.plans.length,2);assert.equal(f.opened.length,2);
  await f.click('[data-todo-view=inbox]');
  assert.equal(f.opened[2].group,undefined);assert.equal(f.opened[2].category,undefined);
  assert.equal(f.find(picker).value,'阅读');assert.deepEqual(f.rows(),[taskA]);
  await f.select('项目');assert.equal(f.find(category).value,'会议');assert.equal(f.page.calendarSelection()!.day,next);
  assert.deepEqual(f.rows(),[]);assert.deepEqual(f.events(),[]);
  assert.match(f.find(category).querySelector('option:checked')!.textContent!,/0 项任务/);
  await f.change(category,'*');assert.equal(f.find(picker).value,'项目');
  assert.deepEqual(f.rows(),[taskC]);assert.deepEqual(f.events(),[taskC]);
  await f.select('');assert.deepEqual(f.events(),[taskD]);assert.deepEqual(f.rows(),[taskD]);
  await f.select('*');assert.ok(f.rows().includes(taskE));assert.ok(f.events().includes(taskC));
});

test('移出最后一个工作区时保留空组，刷新目录后按新归属恢复，任务本身不被重写',async t=>{
  const f=await mount(t),before=structuredClone(f.state);
  await f.select('项目');await f.click('[data-work-card] [data-page-action=work-group]');
  await f.click('[data-remove]');await tick();
  assert.equal(f.find(picker).value,'项目');assert.deepEqual(f.cards(),[]);
  assert.deepEqual(f.rows(),[]);assert.deepEqual(f.events(),[]);
  assert.equal(f.find('[data-agenda-action=new]').disabled,false);assert.equal(f.find('[data-page-action=todo-add]').disabled,false);
  await f.click('[data-page-action=todo-add]');await f.click('[data-agenda-action=add]');
  assert.equal(f.opened[0].group,undefined);assert.equal(f.opened[0].workId,undefined);
  assert.equal(f.plans[0]?.kind,'new');
  assert.equal(f.find(picker).value,'项目');
  f.works[0]=work(1,'项目');f.queries.length=0;await f.page.refresh();await tick();
  assert.deepEqual(f.rows(),[taskF,taskA]);assert.deepEqual(f.events(),[taskA]);
  assert.ok(f.queries.every(q=>q.ids?.every(key=>key===taskA||key===taskF)));
  assert.equal(f.find('[data-agenda-action=new]').disabled,false);
  assert.deepEqual(f.state,before);assert.equal(f.counters.writes,0);
});

test('先返回的新组不等待旧组，过期的查询和勾选不能重绘或写入新组',async t=>{
  const f=await mount(t);
  let release!:()=>void;
  const pending=new Promise<void>(r=>{release=r;});
  f.hooks.query=async q=>{if(q.ids?.includes(taskA))await pending;};
  await f.select('阅读');await f.select('项目');
  assert.deepEqual(f.rows(),[taskC]);assert.deepEqual(f.events(),[taskC]);
  release();await tick();assert.deepEqual(f.rows(),[taskC]);assert.deepEqual(f.events(),[taskC]);
  assert.equal(f.counters.journal,3);
  let allow!:(ok:boolean)=>void;
  f.hooks.verify=()=>new Promise(resolve=>{allow=resolve;});
  await f.click('[data-page-action=todo-toggle]');await f.select('阅读');
  allow(true);await tick();assert.equal(f.counters.writes,0);
  assert.equal(f.root.querySelector('[data-page-action=todo-undo]'),null);
  f.hooks.verify=async()=>false;await f.click('[data-page-action=todo-toggle]');
  assert.equal(f.counters.writes,0);assert.deepEqual(f.rows(),[taskF,taskB,taskA]);
});

test('热力图中仅待办标记随分组切换，保持原活动合计且不重读历史',async t=>{
  const f=await mount(t);await f.select('阅读');await f.click('[data-calendar-mode=heat]');
  const dot=(date:string)=>!!f.root.querySelector('[data-trend-day="'+date+'"] [data-activity=task]');
  const reads=f.counters.history;assert.ok(reads>0);
  assert.equal(dot(day),true);assert.equal(dot(next),false);
  await f.select('项目');assert.equal(dot(day),false);assert.equal(dot(next),true);
  assert.equal(f.counters.history,reads);
  await f.click('[data-calendar-mode=heat]');assert.deepEqual(f.events(),[taskC]);
});

test('组成员来自完整目录，无效和不可读记录不参与。仅当归属或名称发生变化才替换快照',()=>{
  const rows=Array.from({length:120},(_,i)=>work(i+1,'阅读'));
  const bad=work(121);bad.record={error:'不可读'};rows.push(bad);
  const invalid=work(122);invalid.id='bad';invalid.record.value!.id=invalid.id;rows.push(invalid);
  const first=groupScope(rows,'阅读')!;
  assert.equal(first.works.size,120);assert.equal(groupScope(rows,'阅读',first),first);
  assert.equal(groupScope(rows,'')!.works.size,0);assert.equal(groupScope(rows,undefined,first),undefined);
  rows[0].record.value!.title='新标题';assert.notEqual(groupScope(rows,'阅读',first),first);
});

test('首页导航先项目再任务，直达项目搜索和组内任务，不清空筛选、不重复读取项目',async t=>{
  const f=await mount(t);
  assert.deepEqual(Array.from(f.root.querySelectorAll('.sac-rail-links button'),b=>b.textContent?.trim()),['项目','任务']);
  const main=f.root.querySelector('.sac-home-main')!;
  assert.ok(main.querySelector('[data-home-work-results] ~ [data-home-todos]'));
  await f.select('阅读');await f.change(category,'会议');
  await f.click('[data-agenda-view=month]');
  assert.deepEqual(f.events(),[taskA,taskG]);
  assert.equal(f.page.calendarSelection()?.view,'month');
  await f.click('[data-trend-action=expand]');
  assert.equal(f.plans[0]?.view,'month');
  assert.equal(f.plans[0]?.category,'会议');
  assert.equal(f.plans[0]?.group?.name,'阅读');
  const before={...f.counters};
  await f.click('.sac-home-rail [data-page-action=jump-works]');
  assert.equal(f.root.ownerDocument.activeElement,f.find('[data-work-search]'));
  await f.click('.sac-home-rail [data-page-action=quick-todos]');
  assert.equal(f.opened[0]?.view,'all');
  assert.equal(f.opened[0]?.group?.name,'阅读');
  assert.equal(f.opened[0]?.category,'会议');
  assert.equal(f.find(picker).value,'阅读');
  assert.deepEqual(f.counters,before);
  await f.select('项目');assert.deepEqual(f.events(),[]);
  assert.equal(f.find(category).value,'会议');
  await f.change(category,'*');assert.deepEqual(f.events(),[taskC]);
  assert.equal(f.page.calendarSelection()?.view,'month');
  assert.equal(f.find(category).value,'*');
});

test('项目图标、首页任务归属、已完成与未完成日程同色，不依赖分类或列表位置',async t=>{
  const f=await mount(t);await f.select('阅读');
  const color=(s:string)=>f.find(s).style.getPropertyValue('--hwb-project');
  const a=color('[data-work-card="'+id(1)+'"]'),b=color('[data-work-card="'+id(2)+'"]');
  assert.ok(a&&b&&a!==b);
  assert.equal(color('[data-event="'+taskA+'"]'),a);
  assert.equal(color('[data-event="'+taskB+'"]'),b);
  assert.equal(color('[data-home-todo="'+taskF+'"] [data-page-action=work-todos]'),a);
  await f.change(category,'会议');
  assert.equal(color('[data-event="'+taskG+'"][data-finished]'),b);
  assert.equal(f.counters.catalog,1);
  assert.equal(f.counters.writes,0);
});
