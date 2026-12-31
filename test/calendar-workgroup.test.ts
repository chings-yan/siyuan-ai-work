import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {CalendarPanel} from '../src/work/calendar-panel.ts';
import type {PlanIntent} from '../src/work/calendar-schedule.ts';
import {TodoService,type TodoState} from '../src/todos/service.ts';
import type {TodoKernel,TodoQuery,WorkGroupScope} from '../src/todos/types.ts';

const date='2028-04-03';
const key=(n:number)=>'20280403000000-'+String(n).padStart(7,'0');
const a=key(91),b=key(92),other=key(93);
const reading:WorkGroupScope={name:'读书 <img> & 讨论',works:new Map([[a,'读 <img>'],[b,'周末共读']])};
const solo:WorkGroupScope={name:'',works:new Map([[a,'单项']])};
const tick=()=>new Promise<void>(r=>setImmediate(r));
async function mount(t:TestContext,intent:PlanIntent,verify?:(id:string)=>Promise<boolean>){
  const dom=new JSDOM('<!doctype html>',{pretendToBeVisual:true});
  const doc=dom.window.document;
  const origin={box:key(80),rootId:key(70)},dated={...origin,due:date};
  const state:TodoState={schema:1,scopes:[],inbox:{id:origin.rootId,box:origin.box,title:'收集箱'},items:{
    [key(1)]:{...dated,workId:a,category:'整理'},
    [key(2)]:{...dated,workId:b},
    [key(3)]:{...dated,workId:other,category:'整理'},
    [key(4)]:{...dated,category:'整理'},
    [key(5)]:{...origin,workId:a,category:'整理'},
    [key(6)]:{...origin,workId:other,category:'外组专用'},
    [key(7)]:{...origin,workId:b,category:'讨论'},
  }};
  const stats={state,reads:0,writes:0,history:0,creates:0,verified:[] as string[],savedCategory:undefined as string|undefined};
  const queries:TodoQuery[]=[];
  const tasks=Array.from({length:8},(_,i)=>({...origin,id:key(i+1),title:'任务'+(i+1),updated:'1',done:false}));
  const kernel:TodoKernel={
    async list(q){
      queries.push(q);
      return tasks.filter(task=>q.ids?.includes(task.id)||q.scopes?.some(s=>s.id===origin.rootId)).slice(0,q.limit);
    },
    async get(id){return tasks.find(row=>row.id===id)??null;},
    async create(_,title){stats.creates++;const item={...tasks[0],title,id:key(tasks.length+1)};tasks.push(item);return item;},
    async toggle(task,done){return {...task,done};},
    async document(){throw Error();},async notebooks(){throw Error();},async createInbox(){throw Error();}
  };
  const todos=new TodoService({
    loadData(){stats.reads++;return structuredClone(stats.state);},
    saveData(_,v){stats.writes++;stats.state=structuredClone(v) as TodoState;}
  },kernel);
  const panel=new CalendarPanel({name:'test',doc,initialDay:date,intent,todos,
    async verifyGroupWork(id,group){stats.verified.push(id);assert.equal(group,intent.group);return verify?verify(id):true;},
    history:{async month(){stats.history++;return [{kind:'document',workId:other,sourceId:key(88),title:'组外文档',at:1,day:date}];},async clearMonth(){}},
    usage:{enabled:true,setEnabled(){},stop(){}},addTask(){},async open(){},async openTask(){},
    closed(_day,_changed,category){stats.savedCategory=category;}});
  t.after(()=>{panel.dispose();dom.window.close();});
  const get=(selector:string)=>doc.querySelector<HTMLElement>(selector)!;
  const input=(name:string)=>doc.querySelector<HTMLInputElement>('[name="'+name+'"]')!;
  const click=async(selector:string)=>{get(selector).click();await tick();};
  const filter=async(value:string)=>{
    const el=doc.querySelector<HTMLSelectElement>('[data-plan-category]')!;
    el.value=value;assert.equal(el.value,value);
    el.dispatchEvent(new dom.window.Event('change',{bubbles:true}));await tick();
  };
  const ids=(area='.plan-board')=>Array.from(doc.querySelectorAll<HTMLElement>(area+' [data-event]'),el=>el.dataset.event).sort();
  await tick();
  return {get,input,click,stats,queries,filter,ids,panel,doc};
}

test('放大日历的日周月、待安排、使用记录的待办随组和分类联动，文档使用记录仍保留',async t=>{
  const f=await mount(t,{kind:'browse',group:reading});
  assert.deepEqual(f.ids(),[key(1),key(2)]);
  assert.ok(f.get('[data-cal-group]').textContent!.includes(reading.name));
  assert.equal(f.get('img'),null);
  assert.doesNotMatch(f.get('[data-plan-category]').textContent!,/外组专用/);
  assert.equal(f.stats.reads,1);
  await f.click('[data-plan=backlog]');
  assert.equal(f.stats.reads,2);
  assert.deepEqual(f.ids('.plan-tray'),[key(5),key(7)]);
  await f.filter('整理');
  for(const view of ['day','week','month']){
    await f.click('[data-plan-view='+view+']');
    assert.deepEqual(f.ids(),[key(1)]);
    assert.deepEqual(f.ids('.plan-tray'),[key(5)]);
  }
  assert.equal(f.stats.history,0);
  await f.click('[data-cal=activity]');
  assert.match(f.get('[data-items]').textContent!,/组外文档/);
  assert.match(f.get('[data-items]').textContent!,/任务1/);
  assert.doesNotMatch(f.get('[data-items]').textContent!,/任务[234]/);
  await f.click('[data-cal=activity]');
  assert.deepEqual(f.ids(),[key(1)]);
  await f.filter('');
  assert.deepEqual(f.ids(),[key(2)]);
  await f.filter('*');assert.deepEqual(f.ids(),[key(1),key(2)]);
  assert.ok(f.queries.every(q=>!q.scopes&&q.ids?.every(id=>[1,2,5,7].map(key).includes(id))));
  assert.equal(f.stats.writes,0);
  assert.deepEqual(f.stats.verified,[]);
});

test('快速新增仅列组内工作区，归属和标签留空，保留明确选择的日期和标签，保存前核对一次',async t=>{
  const f=await mount(t,{kind:'new',group:reading,category:'整理'});
  assert.equal(f.stats.reads,1);assert.equal(f.queries.length,0);
  assert.equal(f.get('img'),null);
  f.input('category').click();
  assert.match(f.get('[role=listbox]').textContent!,/讨论/);
  assert.doesNotMatch(f.get('[role=listbox]').textContent!,/外组专用/);
  f.input('category').click();
  const work=f.doc.querySelector<HTMLSelectElement>('[name=work]')!;
  assert.deepEqual([...work.options].map(o=>o.value),['',a,b]);
  assert.equal(work.value,'');
  assert.equal(f.input('category').value,'');
  f.input('title').value='整理第二章';f.input('category').value='整理';
  work.append(new f.doc.defaultView!.Option('外部',other));work.value=other;
  await f.click('[data-plan=save]');
  assert.equal(f.stats.creates,0);assert.deepEqual(f.stats.verified,[]);
  work.value=b;
  await f.click('[data-plan=save]');
  assert.equal(f.stats.creates,1);assert.deepEqual(f.stats.verified,[b]);
  const saved=f.stats.state.items[key(9)];
  assert.equal(saved.workId,b);assert.equal(saved.category,'整理');
  assert.match(f.get('[data-create-receipt]').textContent!,/周末共读.*#整理.*查看任务/);
  assert.equal(saved.due,date);assert.equal(saved.endTime,undefined);assert.equal(saved.deadline,'');
  assert.equal(f.get('dialog'),null);
});

test('唯一项目和空组都不自动分配，回执可查看任务且日历保持分组筛选',async t=>{
  const f=await mount(t,{kind:'day',group:solo});
  await f.click('[data-plan=new]');
  assert.equal(f.input('work').value,'');
  f.input('title').value='新安排';
  await f.click('[data-plan=save]');
  assert.deepEqual(f.ids(),[key(1)]);
  assert.equal(f.stats.state.items[key(9)].workId,undefined);
  assert.deepEqual(f.stats.verified,[]);
  assert.match(f.get('.plan-bottom').textContent!,/当前筛选未显示.*查看任务/);
  assert.equal(f.get('[data-view-task]').dataset.viewTask,key(9));
  const empty=await mount(t,{kind:'new',group:{name:'空组',works:new Map()}});
  assert.match(empty.get('.plan-editor').textContent!,/收集箱（未分配）/);
  assert.equal((empty.get('[data-plan=save]') as HTMLButtonElement).disabled,false);
  assert.equal(empty.stats.creates,0);assert.equal(empty.stats.reads,1);
  empty.input('title').value='空组日程';
  await empty.click('[data-plan=save]');
  assert.equal(empty.stats.creates,1);
  assert.equal(empty.stats.state.items[key(9)].workId,undefined);
});

test('组外和已移组的工作区不写入，异步核对期间关闭页面不会新建日程',async t=>{
  const stale=await mount(t,{kind:'edit',id:key(3),group:reading});
  assert.equal(stale.queries.length,0);
  assert.equal(stale.get('.plan-editor'),null);
  const moved=await mount(t,{kind:'new',group:solo},async()=>false);
  moved.input('work').value=a;moved.input('title').value='保留输入';
  await moved.click('[data-plan=save]');
  assert.equal(moved.stats.creates,0);assert.equal(moved.input('title').value,'保留输入');
  assert.match(moved.get('.plan-error').textContent!,/项目/);
  let release!:(value:boolean)=>void;
  const waiting=await mount(t,{kind:'new',group:solo},()=>new Promise(resolve=>{release=resolve;}));
  waiting.input('work').value=a;waiting.input('title').value='不应添加';
  await waiting.click('[data-plan=save]');
  waiting.panel.dispose();release(true);await tick();
  assert.equal(waiting.stats.creates,0);
});

test('组内编辑、改期、撤销沿用当前归属，其他窗口已将待办移到组外时拒绝旧保存和勾选',async t=>{
  const f=await mount(t,{kind:'day',group:reading});
  await f.click('[data-event="'+key(1)+'"]');
  assert.ok(f.get('.plan-owner').textContent?.includes('读 <img>'));
  assert.equal(f.get('img'),null);
  assert.equal(f.input('work'),null);
  f.input('date').value='2028-04-04';
  await f.click('[data-plan=save]');
  assert.equal(f.stats.state.items[key(1)].due,'2028-04-04');
  assert.equal(f.stats.state.items[key(1)].workId,a);
  await f.click('[data-plan=undo]');
  assert.equal(f.stats.state.items[key(1)].due,date);
  assert.deepEqual(f.stats.verified,[a,a]);
  await f.click('[data-event="'+key(1)+'"]');
  f.stats.state.items[key(1)].workId=other;
  f.input('category').value='新分类';
  await f.click('[data-plan=save]');
  assert.match(f.get('.plan-error').textContent!,/已变化/);
  assert.equal(f.stats.state.items[key(1)].category,'整理');
  await f.click('[data-plan=toggle]');
  assert.match(f.get('.plan-error').textContent!,/归属已变化/);
  assert.equal(f.stats.state.items[key(1)].workId,other);
});

test('项目色跨月周日、待安排和当日记录保持一致，全天项目任务不出现时间拖柄',async t=>{
  const f=await mount(t,{kind:'browse',group:reading});
  const event=(n:number)=>f.get('[data-event="'+key(n)+'"]');
  const color=(n:number)=>event(n).style.getPropertyValue('--hwb-project');
  const first=color(1),second=color(2);
  assert.ok(first&&second&&first!==second);
  assert.match(event(1).title,/项目「读 <img>」/);
  assert.equal(f.get('img'),null);
  assert.equal(event(1).querySelector('[data-resize]'),null);
  await f.click('[data-plan=backlog]');
  assert.equal(color(5),first);assert.equal(color(7),second);
  f.stats.state.items[key(1)].due=date+'T11:00';
  f.stats.state.items[key(1)].important=true;
  for(const view of ['week','day']){
    await f.click('[data-plan-view='+view+']');
    assert.equal(color(1),first);assert.equal(color(2),second);
    assert.ok(event(1).style.top);assert.ok(event(1).querySelector('[data-resize]'));
    assert.equal(event(2).querySelector('[data-resize]'),null);
    assert.match(event(1).getAttribute('aria-label')!,/重要/);
  }
  await f.filter('整理');assert.equal(color(1),first);
  await f.click('[data-cal=activity]');
  assert.equal(f.get('[data-items] [data-project-color]').style.getPropertyValue('--hwb-project'),first);
});
