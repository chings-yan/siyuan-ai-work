import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {eventCaption,eventDetails} from '../src/work/calendar-plan-view.ts';
import {CalendarPanel} from '../src/work/calendar-panel.ts';
import type {PlanIntent} from '../src/work/calendar-schedule.ts';
import {TodoService,type TodoState} from '../src/todos/service.ts';
import type {NativeTodo,TodoKernel,TodoQuery} from '../src/todos/types.ts';

const key=(n:number)=>'20280403000000-'+String(n).padStart(7,'0');
const day='2028-04-03',other='2028-04-04',workId=key(90),id=key(1);
const origin={box:key(80),rootId:key(70)};
const category='研读 <img> & "原文"';
const tick=()=>new Promise<void>(r=>setImmediate(r));

async function create(t:TestContext,intent?:PlanIntent,plan?:boolean){
  const dom=new JSDOM('<!doctype html>',{pretendToBeVisual:true});
  const doc=dom.window.document;
  const state:TodoState={schema:1,scopes:[],inbox:{id:origin.rootId,box:origin.box,title:'收集箱'},items:{
    [id]:{...origin,due:day+'T09:13',endTime:'10:25',category,workId,important:true},
    [key(2)]:{...origin,due:day},
    [key(3)]:{...origin,category},
    [key(4)]:{...origin,category:'采购'},
    [key(5)]:{...origin,due:other,category:'采购'},
  }};
  const stats={state,reads:0,writes:0,history:0,tasksDirty:undefined as boolean|undefined,closedCategory:undefined as string|undefined};
  const queries:TodoQuery[]=[];
  const tasks:NativeTodo[]=Array.from({length:6},(_,idx)=>({...origin,id:key(idx+1),title:'任务 '+(idx+1),updated:'1',done:false}));
  const kernel:TodoKernel={
    async list(q){
      queries.push(q);
      return tasks.filter(row=>q.ids?.includes(row.id)||q.scopes?.some(scope=>scope.id===origin.rootId)).slice(0,q.limit);
    },
    async get(id){return tasks.find(row=>row.id===id)??null;},
    async create(_,title){const row={...tasks[0],title,id:key(tasks.length+1)};tasks.push(row);return row;},
    async toggle(){throw Error();},async document(){throw Error();},async notebooks(){throw Error();},async createInbox(){throw Error();}
  };
  const api=new TodoService({
    loadData(){stats.reads++;return structuredClone(stats.state);},
    saveData(_,v){stats.writes++;stats.state=structuredClone(v) as TodoState;}
  },kernel);
  const panel=new CalendarPanel({name:'test',doc,plan,initialDay:day,intent,now:()=>new Date(day+'T12:00'),todos:api,
    history:{async month(){stats.history++;return [];},async clearMonth(){}},
    usage:{enabled:true,setEnabled(){},stop(){}},addTask(){},async open(){},async openTask(){},closed(_day,_changed,category,dirty){stats.closedCategory=category;stats.tasksDirty=dirty;}});
  t.after(()=>{panel.dispose();dom.window.close();});
  const get=(selector:string)=>doc.querySelector<HTMLElement>(selector)!;
  const input=(name:string)=>doc.querySelector<HTMLInputElement>('[name="'+name+'"]')!;
  const click=async(selector:string)=>{get(selector).click();await tick();};
  const select=()=>doc.querySelector<HTMLSelectElement>('[data-plan-category]')!;
  async function filter(value:string){
    const el=select();
    el.value=value;assert.equal(el.value,value);
    el.dispatchEvent(new dom.window.Event('change',{bubbles:true}));await tick();
  }
  const ids=(container='.plan-board')=>Array.from(doc.querySelectorAll<HTMLElement>(container+' [data-event]'),el=>el.dataset.event).sort();
  await tick();
  return {get,input,click,stats,queries,tasks,select,filter,ids};
}

test('排期过滤在读取前完成，切换视图与记录后保留，待安排含无附加信息的未分类任务',async t=>{
  const f=await create(t,{kind:'browse',category});
  assert.equal(f.get('[data-quick-plan]'),null);
  assert.equal(f.select().value,category);
  assert.deepEqual(f.queries.map(q=>q.ids),[[id]]);
  assert.deepEqual(f.ids(),[id]);
  assert.ok(f.get('[data-event]').textContent?.includes(category));
  assert.equal(f.get('img'),null);
  await f.click('[data-plan=backlog]');
  assert.deepEqual(f.ids('.plan-tray'),[key(3)]);
  assert.equal(f.stats.reads,2);
  await f.filter('');
  assert.deepEqual(f.ids(),[key(2)]);
  assert.deepEqual(f.ids('.plan-tray'),[key(6)]);
  await f.click('[data-plan-view=month]');
  assert.equal(f.select().value,'');
  assert.deepEqual(f.ids(),[key(2)]);
  await f.filter('采购');
  assert.deepEqual(f.ids(),[key(5)]);
  assert.deepEqual(f.ids('.plan-tray'),[key(4)]);
  assert.equal(f.stats.history,0);
  await f.click('[data-cal=activity]');
  assert.ok(f.get('[data-items]').textContent?.includes(category));
  assert.equal(f.get('img'),null);
  await f.click('[data-cal=activity]');
  assert.equal(f.select().value,'采购');
  await f.filter('*');
  assert.deepEqual(f.ids(),[id,key(2),key(5)]);
  assert.equal(f.stats.writes,0);
});

test('快速新增带入当前分类，复用收集箱读取提供建议，保留自定义分类并拦截保留名',async t=>{
  const f=await create(t,{kind:'new',category:'采购'});
  assert.equal(f.stats.reads,1);
  assert.equal(f.queries.length,0);
  assert.equal(f.input('category').value,'采购');
  f.input('category').click();
  const list=f.get('[role=listbox]');
  assert.ok(Array.from(list.querySelectorAll('[role=option]')).some(o=>o.textContent===category));
  f.input('category').click();
  assert.equal(list.isConnected,false);
  assert.equal(f.get('img'),null);
  f.input('title').value='查看展览';
  f.input('category').value='*';
  await f.click('[data-plan=save]');
  assert.match(f.get('.plan-error').textContent!,/标签/);
  assert.equal(f.tasks.length,6);
  f.input('category').value='  工作   交流  ';
  await f.click('[data-plan=save]');
  assert.equal(f.stats.state.items[key(7)].category,'工作 交流');
  assert.equal(f.stats.tasksDirty,true);
  assert.equal(f.get('dialog'),null);
});

test('快速编辑仅读目标一次，可单独清空分类，保留分钟、工作区和重要状态',async t=>{
  const f=await create(t,{kind:'edit',id,category});
  assert.equal(f.stats.reads,1);assert.deepEqual(f.queries[0].ids,[id]);
  assert.equal(f.input('category').value,category);
  f.input('category').value='';
  await f.click('[data-plan=save]');
  assert.equal(f.stats.writes,1);
  assert.deepEqual(f.stats.state.items[id],{...origin,due:day+'T09:13',endTime:'10:25',workId,important:true});
});

test('更改时间及分类后一次撤销，筛选下新建带入分类，取消排期与撤销均保留其他窗口的新分类',async t=>{
  const f=await create(t,{kind:'day',category});
  await f.click('[data-event]');
  f.input('date').value=other;f.input('category').value='开会';
  await f.click('[data-plan=save]');
  assert.equal(f.stats.state.items[id].category,'开会');
  assert.equal(f.stats.state.items[id].due,other+'T09:13');
  assert.equal(f.select().value,category);assert.deepEqual(f.ids(),[]);
  await f.click('[data-plan=undo]');
  assert.equal(f.stats.state.items[id].category,category);
  assert.equal(f.stats.state.items[id].due,day+'T09:13');
  await f.click('[data-plan=new]');
  assert.equal(f.input('category').value,category);
  await f.click('[data-plan=cancel]');
  await f.click('[data-event]');
  await f.click('[data-plan=unschedule]');
  assert.equal(f.stats.state.items[id].category,category);
  f.stats.state.items[id].category='改进';
  await f.click('[data-plan=undo]');
  assert.equal(f.stats.state.items[id].category,'改进');
  assert.equal(f.stats.state.items[id].due,day+'T09:13');
});

test('只改分类和撤销均不会覆盖另一个窗口的改期，分类冲突时不写时间',async t=>{
  const f=await create(t,{kind:'day'});
  await f.click('[data-event="'+id+'"]');
  f.input('category').value='出行';
  f.stats.state.items[id].due=other+'T08:47';
  await f.click('[data-plan=save]');
  assert.equal(f.stats.state.items[id].due,other+'T08:47');
  assert.equal(f.stats.state.items[id].category,'出行');
  await f.click('[data-plan=undo]');
  assert.equal(f.stats.state.items[id].due,other+'T08:47');
  assert.equal(f.stats.state.items[id].category,category);
  await f.click('[data-plan=next]');
  await f.click('[data-event="'+id+'"]');
  f.input('category').value='计划';f.input('date').value=day;
  f.stats.state.items[id].category='学习';
  await f.click('[data-plan=save]');
  assert.match(f.get('.plan-error').textContent!,/其他位置/);
  assert.equal(f.stats.state.items[id].category,'学习');
  assert.equal(f.stats.state.items[id].due,other+'T08:47');
  assert.equal(f.stats.writes,2);
});

test('从使用记录进入日历带入分类，离开日历时回传最后选中的分类或未分类',async t=>{
  for(const last of ['采购','']){
    const f=await create(t,{kind:'browse',category},false);
    assert.equal(f.get('[data-cal=activity]').textContent,'返回日程');
    assert.equal(f.get('.plan-board'),null);
    await f.click('[data-cal=activity]');
    assert.equal(f.select().value,category);assert.deepEqual(f.ids(),[id]);
    await f.filter(last);
    if(last)await f.click('[data-cal=activity]');
    await f.click('[data-cal=close]');
    assert.equal(f.stats.closedCategory,last);
    assert.equal(f.stats.tasksDirty,false);
  }
});

test('日历摘要先项目后标签，项目内省略归属，同名去重且完整提示保留两种含义',()=>{
  const task={...origin,id,title:'确认面试',updated:'1',done:false};
  const row={task,meta:{...origin,workId,category:'工作'},projectName:'招聘'};
  const labels=(projectName?:string,implicit=false)=>{
    const html=eventCaption({...row,projectName},'','',implicit);
    return Array.from(JSDOM.fragment(html).querySelectorAll('span'),s=>s.textContent);
  };
  assert.deepEqual(labels('招聘'),['确认面试','招聘','#工作']);
  assert.deepEqual(labels('招聘',true),['确认面试','#工作']);
  assert.deepEqual(labels(),['确认面试','#工作']);
  assert.deepEqual(labels('工作'),['确认面试','工作']);
  assert.match(eventDetails({...row,projectName:'工作'}).label,/项目「工作」.*标签「工作」/);
  assert.doesNotMatch(eventCaption({task},'',''),/data-event-(tag|project)/);
});

test('日历无匹配可原地清除任务标签，不写入任务或更改日历视图',async t=>{
  const f=await create(t,{kind:'browse',category:'学习'});
  assert.deepEqual(f.ids(),[]);
  await f.click('[data-plan=clear-tag]');
  assert.equal(f.select().value,'*');
  assert.ok(f.ids().includes(id));
  assert.equal(f.stats.writes,0);
});
