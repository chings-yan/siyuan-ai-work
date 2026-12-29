import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import Module,{createRequire} from 'node:module';
import {loadDesktopModule} from './helpers/desktop-entry.ts';
import {JSDOM} from 'jsdom';
import {CalendarPanel} from '../src/work/calendar-panel.ts';
import type {PlanIntent} from '../src/work/calendar-schedule.ts';
import type {TodoKernel} from '../src/todos/types.ts';

const tick=()=>new Promise<void>(done=>setImmediate(done));
const day='2028-02-29',group={name:'阅读',works:new Map([['w','共读']])};
const monthly:PlanIntent={kind:'browse',view:'month',group,category:'分享'};
function setup(t:TestContext,width:number){
  const dom=new JSDOM('<!doctype html><button id="home">首页</button>',{pretendToBeVisual:true});
  const doc=dom.window.document;
  Object.defineProperty(dom.window,'innerWidth',{value:width});
  const stats={history:0,reads:0};
  const api={
    name:'test',doc,initialDay:day,now:()=>new Date('2028-02-05T12:00'),
    todos:{kernel:{list:async()=>[]} as unknown as TodoKernel,
      async read(){stats.reads++;return {schema:1 as const,scopes:[],items:{}};},
      async reschedule(){throw Error();},async add(){throw Error();},async toggle(){throw Error();}},
    usage:{enabled:true,setEnabled(){},stop(){}},
    history:{async month(){stats.history++;return [];},async clearMonth(){}},
    addTask(){},async open(){},async openTask(){},closed(){}
  };
  const open=async(intent?:PlanIntent,plan=true)=>{
    const panel=new CalendarPanel({...api,intent,plan});
    t.after(()=>panel.dispose());await tick();
  };
  const get=(selector:string)=>{const node=doc.querySelector<HTMLElement>(selector);assert.ok(node,selector);return node;};
  const click=async(selector:string)=>{get(selector).click();await tick();};
  const view=()=>get('[data-plan-view][aria-pressed=true]').dataset.planView;
  return {api,stats,get,click,view,open,dom};
}

test('首页从月历放大直接进入选中月，无额外周查询，保留筛选和使用记录前最后选中的视图',async t=>{
  const f=setup(t,1100);
  try{
    await f.open(monthly);
    assert.equal(f.view(),'month');
    assert.equal(f.get('[data-month-day][data-selected]').dataset.monthDay,day);
    assert.equal(f.get('[data-month-day][data-today]').dataset.monthDay,'2028-02-05');
    assert.deepEqual(f.stats,{history:0,reads:1});
    await f.click('[data-cal=activity]');
    await f.click('[data-date="2028-02-13"]');
    await f.click('[data-cal=activity]');
    assert.equal(f.get('[data-month-day][data-selected]').dataset.monthDay,'2028-02-13');
    assert.equal(f.get('[data-cal-group]').textContent,'阅读');
    assert.equal((f.get('[data-plan-category]') as HTMLSelectElement).value,'分享');
    await f.click('[data-plan-view=week]');
    await f.click('[data-cal=activity]');await f.click('[data-cal=activity]');
    assert.equal(f.view(),'week');
  }finally{f.dom.window.close();}
});

test('首次打开日历默认显示当月，窄屏不切换到单日，明确指定的视图优先',async t=>{
  for(const width of [360,1100]){
    const f=setup(t,width);
    try{
      const panel=new CalendarPanel({...f.api,initialDay:undefined});
      await tick();
      assert.equal(f.view(),'month');
      assert.equal(f.get('[data-month-day][data-selected][data-today]').dataset.monthDay,'2028-02-05');
      assert.deepEqual(f.stats,{history:0,reads:1});
      panel.dispose();
      await f.open({kind:'browse',view:'week'});
      assert.equal(f.view(),'week');
      await f.click('[data-cal=close]');
    }finally{f.dom.window.close();}
  }
});

test('窄屏从使用记录返回时尊重明确的月视图，单日入口仍直达当天',async t=>{
  const f=setup(t,360);
  try{
    await f.open(monthly,false);
    assert.equal(f.stats.history,1);
    await f.click('[data-cal=activity]');
    assert.equal(f.view(),'month');
    await f.click('[data-cal=close]');
    await f.open(monthly);assert.equal(f.view(),'month');
    await f.click('[data-cal=close]');
    await f.open({kind:'day',view:'month'});assert.equal(f.view(),'day');
    await f.click('[data-cal=close]');
    await f.open({kind:'day',view:'week'});assert.equal(f.view(),'day');
    await f.click('[data-cal=activity]');await f.click('[data-cal=activity]');
    assert.equal(f.view(),'week');
    await f.click('[data-cal=close]');
    await f.open();assert.equal(f.view(),'month');
  }finally{f.dom.window.close();}
});

test('快捷操作的「日历」使用首页月份和分组，关闭后只回传日期和分类',async t=>{
  const f=setup(t,1024);
  const original=(Module as any)._load;
  const globals={document:globalThis.document,window:globalThis.window,MutationObserver:globalThis.MutationObserver};
  let plugin:any;
  try{
    Object.assign(globalThis,{document:f.api.doc,window:f.dom.window,MutationObserver:f.dom.window.MutationObserver});
    (Module as any)._load=function(req:string,...args:any[]){
      return req==='siyuan'?{Plugin:class{},getAllEditor:()=>[]}:original.call(this,req,...args);
    };
    try{
      const entry=new URL('../dist/index.js',import.meta.url);
      const module=loadDesktopModule(entry,()=>createRequire(import.meta.url)('../dist/index.js'));
      plugin=new module.default();
    }finally{(Module as any)._load=original;}
    const results:unknown[][]=[];
    plugin.name='test';plugin.calendarUsage=f.api.usage;plugin.calendarHistory=f.api.history;plugin.todoService=f.api.todos;
    plugin.workTab={calendarSelection:()=>({...monthly,day,planning:true}),restoreCalendar:(...args:unknown[])=>results.push(args)};
    plugin.showActions();
    const input=f.get('dialog input') as HTMLInputElement;
    input.value='日历';input.dispatchEvent(new f.dom.window.Event('input'));
    input.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
    await tick();
    assert.equal(f.view(),'month');
    assert.equal(f.get('[data-cal-group]').textContent,'阅读');
    assert.equal(f.get('[data-month-day][data-selected]').dataset.monthDay,day);
    await f.click('[data-jump="2028-02-01"]');
    assert.equal(f.view(),'day');await f.click('[data-cal=close]');
    assert.deepEqual(results,[['2028-02-01','分享',false,false]]);
  }finally{
    plugin?.actionCenter?.dispose();plugin?.calendarPanel?.dispose();
    f.dom.window.close();Object.assign(globalThis,globals);
  }
});
