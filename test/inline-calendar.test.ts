import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {CalendarPanel} from '../src/work/calendar-panel.ts';
import type {TodoState} from '../src/todos/service.ts';
import type {NativeTodo,TodoQuery,TodoKernel} from '../src/todos/types.ts';

const settle=()=>new Promise<void>(done=>setImmediate(done));
const day='2028-02-29',next='2028-03-01',box='20280101000000-box0001',rootId='20280101000000-doc0001';
function setup(t:TestContext,openProjectTimeline?:(id:string,day:string)=>void){
  const dom=new JSDOM('<!doctype html><button id="other">首页</button><main data-scene-host></main>',{pretendToBeVisual:true});
  const doc=dom.window.document;
  const host=doc.querySelector('main')!;
  const other=doc.querySelector('button')!;other.focus();
  const rows:NativeTodo[]=['读第一章','整理笔记'].map((title,i)=>({id:'20280101000000-task00'+i,title,box,rootId,done:false,updated:''}));
  const state:TodoState={schema:1,inbox:{box,id:rootId,title:'收集箱'},scopes:[],items:{[rows[0].id]:{box,rootId,due:day,category:'学习'}}};
  const stats={reads:0,history:0,closed:0,written:0,opened:0};
  const queries:TodoQuery[]=[];
  const kernel={async list(q){queries.push(q);return rows.filter(r=>q.scopes||q.ids?.includes(r.id));}} as TodoKernel;
  let hold=Promise.resolve();
  const panel=new CalendarPanel({
    name:'test',doc,host,openProjectTimeline,initialDay:day,now:()=>new Date(day+'T11:00'),intent:{kind:'browse',view:'month'},
    history:{async month(){stats.history++;return [];},async clearMonth(){await hold;}},
    usage:{enabled:true,setEnabled(){},stop(){}},
    todos:{kernel,async read(){stats.reads++;return state;},
      async reschedule(task,meta,fields){stats.written++;await hold;state.items[task.id]={box,rootId,...meta,...fields};return state;},
      async add(){throw Error('unexpected write');},async toggle(){throw Error('unexpected write');}},
    closed(){stats.closed++;},async open(){},async openTask(){stats.opened++;},addTask(){assert.fail('不应同时打开第二个面板');}
  });
  t.after(()=>{panel.dispose();dom.window.close();});
  const get=(s:string)=>{const el=host.querySelector<HTMLElement>(s);assert.ok(el,s);return el;};
  const click=async(s:string)=>{get(s).click();await settle();};
  const escape=()=>get('.hwb-calendar').dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  const delay=()=>{let release!:()=>void;hold=new Promise<void>(done=>{release=done;});return release;};
  return {panel,host,doc,dom,other,get,click,escape,stats,rows,state,queries,kernel,delay};
}

test('工作台日历嵌入主区，不自动抢焦点；记录和日程共用日期，视图和分类可恢复',async t=>{
  const f=setup(t);await settle();
  assert.equal(f.doc.querySelector('dialog,[data-cal=close]'),null);
  assert.equal(f.doc.activeElement,f.other);
  assert.equal(f.get('.hwb-calendar').parentElement,f.host);
  assert.equal(f.stats.reads,1);assert.equal(f.stats.history,0);
  assert.equal(f.queries.some(q=>q.scopes),false);
  const filter=f.get('[data-plan-category]') as HTMLSelectElement;
  filter.value='学习';filter.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));await settle();
  await f.click('[data-plan-view=week]');
  assert.deepEqual(f.panel.snapshot(),{day,view:'week',category:'学习',planning:true});
  await f.click('[data-cal=activity]');assert.equal(f.stats.history,1);
  assert.deepEqual(f.panel.snapshot(),{day,view:'week',category:'学习',planning:false});
  await f.click('[data-item]');assert.equal(f.stats.opened,1);assert.equal(f.stats.closed,0);
  await f.click('[data-cal=next]');await f.click('[data-date="'+next+'"]');
  await f.click('[data-cal=add]');
  assert.equal((f.get('[name=date]') as HTMLInputElement).value,next);
  assert.equal(f.stats.closed,0);
  f.escape();f.escape();
  assert.deepEqual(f.panel.snapshot(),{day:next,view:'week',category:'学习',planning:true});
  assert.equal(f.host.querySelector('.plan-overlay'),null);
  f.other.focus();f.panel.dispose();f.panel.dispose();
  assert.equal(f.doc.activeElement,f.other);
  assert.equal(f.host.childElementCount,0);assert.equal(f.stats.closed,1);
});

test('日程编辑保护未提交内容，后台可静默检测，跳转原文后不移除内联视图',async t=>{
  const f=setup(t);await settle();
  await f.click('[data-plan=new]');
  const title=f.get('[name=title]') as HTMLInputElement;
  title.value='草稿';f.other.focus();
  assert.equal(f.panel.canLeave(true),false);assert.equal(f.get('.plan-error').textContent,'');
  assert.equal(f.panel.canLeave(),false);assert.match(f.get('.plan-error').textContent!,/取消/);
  assert.equal(f.doc.activeElement,f.other);assert.equal(title.value,'草稿');
  await f.click('[data-plan=cancel]');assert.equal(f.panel.canLeave(),true);
  await f.click('[data-event]');await f.click('[data-plan=original]');
  assert.equal(f.stats.opened,1);assert.equal(f.stats.closed,0);assert.equal(f.panel.canLeave(),true);
  assert.equal(f.host.querySelector('.plan-overlay'),null);
  await f.click('[data-cal=activity]');await f.click('[data-cal=settings]');await f.click('[data-cal=clear]');
  const release=f.delay();
  await f.click('[data-cal=confirm]');assert.equal(f.panel.canLeave(),false);
  release();await settle();assert.equal(f.panel.canLeave(),true);
});

test('待安排按需读取，与日程共用一次元数据读取，拖入日期写一次，写入期间保护视图',async t=>{
  const f=setup(t);await settle();await f.click('[data-plan=backlog]');
  assert.equal(f.queries.filter(q=>q.scopes).length,1);assert.equal(f.stats.reads,2);
  const task=f.get('.plan-tray [data-event]'),date=f.get('[data-month-day="'+next+'"]');
  f.doc.elementFromPoint=()=>date;
  const send=(kind:string,x:number)=>{
    const event=new f.dom.window.MouseEvent('pointer'+kind,{button:0,clientX:x,bubbles:true,cancelable:true});
    Object.defineProperty(event,'pointerId',{value:1});task.dispatchEvent(event);
  };
  const release=f.delay();
  send('down',0);send('move',90);assert.equal(f.stats.written,0);
  send('up',90);assert.equal(f.panel.canLeave(),false);
  release();await settle();
  assert.equal(f.stats.written,1);assert.equal(f.state.items[f.rows[1].id].due,next);
  assert.equal(f.panel.snapshot().day,next);assert.equal(f.panel.canLeave(),true);
  const old=f.get('[data-plan=backlog]');
  f.panel.dispose();old.click();await settle();
  assert.equal(f.stats.closed,1);assert.equal(f.stats.reads,3);
});

test('内联日历关闭后，迟到的待办请求不会重新渲染或触发额外读取',async t=>{
  const f=setup(t);
  let release!:(rows:NativeTodo[])=>void;
  f.kernel.list=()=>new Promise(r=>{release=r;});
  await settle();assert.equal(f.panel.canLeave(true),true);
  const view=f.get('.hwb-calendar');
  f.panel.dispose();release(f.rows);await settle();
  assert.equal(f.host.childElementCount,0);assert.equal(view.querySelector('[data-event]'),null);
  assert.equal(f.stats.reads,1);assert.equal(f.stats.closed,1);
});

test('嵌入日历仅在已分配任务上提供项目时间线，释放编辑器后保留原日期和视图',async t=>{
  const project='20280101000000-proj001',visits:string[][]=[];
  const f=setup(t,(...args)=>visits.push(args));
  await settle();
  assert.deepEqual([...f.host.querySelectorAll<HTMLElement>('[data-plan-view]')].map(b=>b.dataset.planView),['month','week','day']);
  await f.click('[data-event]');
  assert.equal(f.host.querySelector('[data-plan=timeline]'),null);
  await f.click('[data-plan=cancel]');
  const item=f.state.items[f.rows[0].id];
  item.workId=project;item.due=next;
  const button=f.get('[data-plan-view=week]');button.focus();
  await f.click('[data-plan-view=week]');
  assert.equal(f.doc.activeElement,f.get('[data-plan-view=week]'));
  await f.click('[data-event]');
  assert.equal(f.panel.canLeave(true),false);
  await f.click('[data-plan=timeline]');
  assert.deepEqual(visits,[[project,next]]);
  assert.equal(f.panel.canLeave(true),true);
  assert.deepEqual(f.panel.snapshot(),{day,view:'week',category:undefined,planning:true});
  assert.equal(f.stats.written,0);assert.equal(f.stats.closed,0);
});

test('高密度日期按需展示最多 48 行，翻页不重新查库，可从后续页编辑并退出',async t=>{
  const f=setup(t);
  await settle();
  for(let i=0;i<98;i++){
    const id='20280101000000-'+String(i+1).padStart(7,'0');
    f.rows.push({...f.rows[0],id,title:'任务 '+i});
    f.state.items[id]={box,rootId,due:day};
  }
  await f.click('[data-plan=refresh]');
  const reads=f.stats.reads,queries=f.queries.length;
  await f.click('[data-list]');
  const size=()=>f.host.querySelectorAll('.plan-list [data-event]').length;
  assert.equal(size(),48);
  await f.click('[data-plan=next-list]');assert.equal(size(),48);
  await f.click('[data-plan=next-list]');assert.equal(size(),3);
  assert.equal(f.host.querySelector('[data-plan=next-list]'),null);
  assert.equal(f.stats.reads,reads);assert.equal(f.queries.length,queries);
  await f.click('.plan-list [data-event]');
  assert.equal(f.host.querySelectorAll('.plan-overlay').length,1);
  assert.ok(f.get('form.plan-editor'));f.escape();
  assert.equal(f.host.querySelector('.plan-overlay'),null);
});
