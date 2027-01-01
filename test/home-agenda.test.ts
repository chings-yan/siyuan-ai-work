import {test,type TestContext} from 'node:test';
import {strict as assert} from 'node:assert';
import {JSDOM} from 'jsdom';
import {WorkPage} from '../src/work/page.ts';
import {dueDays,homeTodoSource} from '../src/work/calendar-due.ts';
import type {PlanIntent} from '../src/work/calendar-schedule.ts';
import type {TodoState,TodoSchedule,TodoMeta} from '../src/todos/service.ts';
import type {NativeTodo,TodoKernel,TodoQuery} from '../src/todos/types.ts';

const today='2028-03-01',next='2028-03-02',leap='2028-02-29';
const [taskA,taskB,taskC,taskD]=Array.from('dcba',key=>'20280301000000-000000'+key);
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const noop=async()=>{};
function fixture(t:TestContext,withScenes=false,dailyNotes?:import('../src/work/daily-notes.ts').DailyNoteLinks){
  t.mock.timers.enable({apis:['Date'],now:new Date(2028,2,1,12)});
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true});
  const doc=dom.window.document;
  const root=doc.querySelector('main')!;
  const normal={rootId:'doc',box:'box'};
  const data:TodoState={schema:1,scopes:[{kind:'document',id:'doc',title:'待办'}],items:{
    [taskA]:{...normal,due:today+'T09:17',endTime:'10:59',important:true},
    [taskB]:{...normal,due:leap},[taskD]:{...normal,due:'2028-03-08'}
  }};
  const tasks:NativeTodo[]=[taskA,taskB,taskC,taskD].map(id=>({...normal,id,title:'<b>任务</b> '+id,done:false,updated:'v1'}));
  const opens:[string|undefined,boolean|undefined,PlanIntent|undefined][]=[];
  const counts={history:0,journal:0,queries:[] as TodoQuery[],catalog:0};
  const writes:TodoSchedule[]=[];
  let failRead=false,failWrite=false,wait:Promise<void>|undefined;
  const kernel={list:async(q:TodoQuery)=>{
    counts.queries.push(q);
    if(failRead&&q.ids?.length)throw Error('private-data');
    return tasks.filter(r=>(!q.ids?.length||q.ids.includes(r.id))&&(q.done===undefined||r.done===q.done)).slice(0,q.limit);
  }} as TodoKernel;
  const api=homeTodoSource({read:async()=>{counts.journal++;return data;},kernel,
    toggle:async task=>{const row=tasks.find(x=>x.id===task.id)!;row.done=!row.done;return row;}});
  const agenda={...api,dailyNotes,reschedule:async(task:NativeTodo,base:TodoMeta|undefined,slot:TodoSchedule)=>{
    writes.push(slot);if(wait)await wait;
    if(failWrite)throw Error('private-data');
    assert.deepEqual(base,data.items[task.id]);
    data.items[task.id]={...normal,...base,...slot};
    if(!slot.due)delete data.items[task.id];
    return data;
  }};
  const page=new WorkPage(root,{taskIntegration:false,context:null,
    scenes:withScenes?{
      tasks:(_host,seed)=>({snapshot:()=>({view:seed.view??'all'}),canLeave:()=>true,dispose(){}}),
      calendar:(_host,state)=>({snapshot:()=>state,canLeave:()=>true,dispose(){}}),
    }:undefined,
    homeCalendar:{agenda,history:{month:async()=>{counts.history++;return [];}},
      now:()=>new Date(today+'T13:00'),dueDays:(a,b,current)=>dueDays(api,a,b,current)},
    homeTodos:{service:api,open:noop,openBlock:noop},
    actions:{calendar:(day,plan,intent)=>{opens.push([day,plan,intent]);},
      enter:noop,resume:noop,openDocument:noop,create:noop,linkDocument:noop},
    catalog:{load:async()=>{counts.catalog++;return {works:[],continueWorks:[],recentTasks:{kind:'found',value:[]}};}}});
  const el=(s:string)=>{const item=root.querySelector<HTMLElement>(s);assert.ok(item,s);return item;};
  const click=async(s:string)=>{el(s).click();await tick();};
  const column=(day:string)=>'[data-month-day="'+day+'"]';
  async function drag(selector:string,day:string,cancel=false){
    const start=el(selector),end=el(column(day));
    doc.elementFromPoint=()=>end;
    function send(what:string,x:number){
      const e=new dom.window.MouseEvent('pointer'+what,{clientX:x,clientY:5,bubbles:true,button:0});
      Object.defineProperty(e,'pointerId',{value:3});start.dispatchEvent(e);
    }
    send('down',0);send('move',25);
    assert.ok(end.hasAttribute('data-drop'));
    if(cancel)start.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    send('up',25);await tick();
    assert.equal(root.querySelector('.plan-ghost,[data-drop],[data-dragging]'),null);
  }
  t.after(()=>{page.dispose();dom.window.close();});
  return {page,root,doc,dom,counts,data,opens,el,click,column,writes,drag,kernel,api,agenda,tasks,
    pause(pending:Promise<void>){wait=pending;},failRead:()=>{failRead=true;},failWrite:()=>{failWrite=true;},async show(){await page.refresh();await tick();}};
}
test('日历标签不计已移走的原文，读取失败保留选择并把旧数字改为待核对',async t=>{
  const f=fixture(t);
  f.data.items[taskA].category='阅读';f.data.items[taskD].category='阅读';
  f.tasks.find(t=>t.id===taskD)!.rootId='other';
  await f.show();
  const field=f.el('[data-agenda-category]') as HTMLSelectElement;
  assert.match(field.textContent!,/#阅读 · 1 项任务/);
  field.value='阅读';field.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));await tick();
  f.failRead();f.page.refreshHomeCalendar();await tick();
  assert.equal(field.value,'阅读');assert.match(field.selectedOptions[0].textContent!,/待核对/);
  assert.doesNotMatch(field.textContent!,/\d+ 项/);
});

test('首页默认展示当月，和任务共用一次设置读取。空白、新增、编辑及完整日历均带上所选日期',async t=>{
  const f=fixture(t);await f.show();
  assert.equal(f.counts.history,0);assert.equal(f.counts.journal,1);
  assert.deepEqual(f.counts.queries.find(q=>!q.scopes)?.ids,[taskA,taskD]);
  assert.ok(f.el('[data-agenda-view=month][aria-pressed=true]'));
  assert.equal(f.el('.hc-date b').textContent,'2028年3月');
  const mode=f.el('.hc-views + [data-calendar-mode=heat][aria-pressed=false]');
  assert.equal(mode.textContent!.trim(),'热力图');
  assert.ok(mode.querySelector('svg[aria-hidden=true]'));
  assert.equal(f.root.querySelectorAll('[data-calendar-mode=heat]').length,1);
  assert.equal(f.root.querySelector('.hc-actions [data-calendar-mode]'),null);
  assert.equal(f.root.querySelector('[data-page-action=calendar],[data-calendar-mode=plan],[data-trend-action=plan]'),null);
  assert.doesNotMatch(f.el('.hc-head').textContent!,/排期|完整日历/);
  assert.equal(f.root.querySelectorAll('[data-trend-action=expand]').length,1);
  assert.equal(f.root.querySelectorAll('[data-month-day]').length,31);
  assert.equal(f.root.querySelector('[data-trend-day],[data-metric]'),null);
  assert.match(f.el('[data-event="'+taskA+'"]').textContent!,/09:17–10:59.*<b>任务/);
  assert.equal(f.root.querySelector('[data-event="'+taskA+'"] b b'),null);
  await f.click('[data-agenda-action=new]');
  await f.click('[data-event="'+taskD+'"]');
  await f.click('[data-trend-action=expand]');
  await f.click(f.column(next)+' .ha-slots');
  assert.deepEqual(f.opens,[[today,true,{kind:'new'}],['2028-03-08',true,{kind:'edit',id:taskD}],
    ['2028-03-08',true,{kind:'browse',view:'month'}],[next,true,{kind:'new'}]]);
  assert.equal(f.counts.journal,1);
  f.page.refreshHomeTodos(false,true,'2028-03-08');await tick();
  assert.ok(f.el('[data-selected] [data-event="'+taskD+'"]'));
  await f.click('[data-trend-action=today]');
  assert.ok(f.el('[data-selected][data-today]'));
  assert.equal(f.counts.history,0);
});

test('使用记录按需读取，来回切换不遗留年图、监听器，保留指标和日期，收起及退出时停止读取',async t=>{
  const f=fixture(t);await f.show();
  await f.click('[data-calendar-mode=heat]');
  assert.ok(f.el('[data-period=month][aria-pressed=true]'));
  assert.equal(f.el('.hc-head h2').textContent,'热力图');
  assert.equal(f.el('.hc-periods + [data-calendar-mode=heat]').textContent,'返回日程');
  assert.equal(f.counts.history,1);
  await f.click('[data-period=year]');await f.click('[data-metric=inputChars]');
  assert.equal(f.root.querySelectorAll('[data-trend-day]').length,366);
  await f.click('[data-trend-day="'+leap+'"]');
  assert.deepEqual(f.opens,[[leap,false,{kind:'browse',view:'month'}]]);
  await f.click('[data-calendar-mode=heat]');
  assert.ok(f.el(f.column(leap)+'[data-selected]'));
  assert.equal(f.root.querySelector('[data-trend-day]'),null);
  await f.click('[data-calendar-mode=heat]');
  assert.ok(f.el('[data-period=year][aria-pressed=true]'));
  assert.ok(f.el('[data-metric=inputChars][aria-pressed=true]'));
  await f.click('[data-calendar-mode=heat]');
  await f.click('[data-trend-action=fold]');
  const journal=f.counts.journal;
  f.page.refreshHomeCalendar();await tick();
  assert.equal(f.counts.journal,journal);
  assert.equal(f.root.querySelector('[data-month-day]'),null);
  await f.click('[data-trend-action=fold]');
  const before=f.el('[data-event="'+taskB+'"]');
  f.root.hidden=true;f.page.releaseHiddenRows();before.click();
  assert.equal(f.root.querySelector('[data-event]'),null);
  assert.equal(f.opens.length,1);
});

test('拖动带时间待办保留起止分钟，可取消和撤销。拖入无日期待办按全天安排，撤销移除日程',async t=>{
  const f=fixture(t);await f.show();
  await f.drag('[data-event="'+taskA+'"]',next,true);
  assert.equal(f.writes.length,0);
  await f.drag('[data-event="'+taskA+'"]',next);
  assert.deepEqual(f.writes[0],{due:next+'T09:17',endTime:'10:59',deadline:today+'T09:17'});
  assert.ok(f.el(f.column(next)+' [data-event="'+taskA+'"]'));
  await f.click('[data-agenda-action=undo]');
  assert.deepEqual(f.writes[1],{due:today+'T09:17',endTime:'10:59',deadline:undefined});
  await f.drag('[data-agenda-source="'+taskC+'"]',next);
  assert.equal(f.writes[2].due,next);
  await f.click('[data-agenda-action=undo]');
  assert.deepEqual(f.writes[3],{deadline:undefined});
  assert.equal(f.counts.history,0);
  assert.equal(f.counts.journal,5);
  assert.equal(f.counts.catalog,1);
});

test('待办完成和恢复同时更新排期，故障可恢复且不显示内部错误',async t=>{
  const f=fixture(t);await f.show();
  await f.click('[data-home-todo="'+taskA+'"] [data-page-action=todo-toggle]');
  assert.ok(f.el('[data-event="'+taskA+'"][data-finished]'));
  await f.click('[data-page-action=todo-undo]');
  assert.equal(f.root.querySelector('[data-event="'+taskA+'"][data-finished]'),null);
  f.failWrite();await f.drag('[data-event="'+taskD+'"]',next);
  assert.ok(f.el(f.column('2028-03-08')+' [data-event="'+taskD+'"]'));
  assert.match(f.el('.ha-note').textContent!,/未确认/);
  f.failRead();f.page.refreshHomeCalendar();await tick();
  assert.match(f.el('.ha-note').textContent!,/无法读取/);
  assert.doesNotMatch(f.root.innerHTML,/private-data/);
  assert.ok(f.el('[data-agenda-action=retry]'));
});

test('首页完成、任务页恢复、日历改期后返回，无旧完成提示或跨页面撤销，日历与任务仅共读一次',async t=>{
  const f=fixture(t,true);await f.show();
  await f.click('[data-home-todo="'+taskA+'"] [data-page-action=todo-toggle]');
  assert.ok(f.el('[data-page-action=todo-undo]'));
  await f.drag('[data-event="'+taskD+'"]',next);
  assert.ok(f.el('[data-agenda-action=undo]'));
  await f.click('[data-area=tasks]');
  await f.api.toggle(f.tasks[0]);
  await f.click('[data-area=calendar]');
  await f.agenda.reschedule(f.tasks[0],f.data.items[taskA],{due:next});
  const journal=f.counts.journal,queries=f.counts.queries.length;
  await f.click('[data-area=home]');
  assert.equal(f.counts.journal,journal+1);
  assert.equal(f.counts.queries.length,queries+2);
  assert.equal(f.el('[data-home-todo="'+taskA+'"] time').getAttribute('datetime'),next);
  assert.ok(f.el(f.column(next)+' [data-event="'+taskA+'"]:not([data-finished])'));
  assert.equal(f.root.querySelector('.sac-todo-status,[data-page-action=todo-undo],[data-agenda-action=undo]'),null);
  assert.equal(f.el('.ha-note').textContent,'');
});

test('离开首页后收到旧完成回执，不将撤销带回新页面',async t=>{
  const f=fixture(t,true);await f.show();
  let release!:()=>void;
  const toggle=f.api.toggle;
  f.api.toggle=async task=>{
    const saved=await toggle(task);
    await new Promise<void>(resolve=>{release=resolve;});
    return saved;
  };
  await f.click('[data-home-todo="'+taskA+'"] [data-page-action=todo-toggle]');
  await f.click('[data-area=tasks]');
  await f.click('[data-area=home]');
  release();await tick();
  assert.ok(f.el('[data-event="'+taskA+'"][data-finished]'));
  assert.equal(f.root.querySelector('.sac-todo-status,[data-page-action=todo-undo]'),null);
});

test('快速翻周后较早返回的内容不能覆盖新日期，隐藏后不继续加载',async t=>{
  const f=fixture(t);await f.show();
  await f.click('[data-agenda-view=week]');
  const list=f.kernel.list;
  let done!:(v:NativeTodo[])=>void;
  f.kernel.list=()=>new Promise(resolve=>{done=resolve;});
  f.page.refreshHomeCalendar();await tick();
  f.kernel.list=list;await f.click('[data-trend-action=next]');
  assert.ok(f.el('[data-event="'+taskD+'"]'));
  done([]);await tick();assert.ok(f.el('[data-event="'+taskD+'"]'));
  const journal=f.counts.journal;
  f.root.hidden=true;f.page.releaseHiddenRows();f.page.refreshHomeCalendar();
  assert.equal(f.counts.journal,journal);
});

test('同周再次编辑后不提供旧撤销，慢速改期回执不会带到另一周',async t=>{
  const f=fixture(t);await f.show();
  await f.click('[data-agenda-view=week]');
  await f.drag('[data-event="'+taskA+'"]',next);
  assert.ok(f.el('[data-agenda-action=undo]'));
  f.data.items[taskA]={...f.data.items[taskA],due:today+'T08:20'};
  f.page.refreshHomeTodos(false,true,today);
  assert.equal(f.root.querySelector('[data-agenda-action=undo]'),null);
  assert.equal(f.el('.ha-note').textContent,'');
  await tick();
  assert.equal(f.root.querySelector('[data-agenda-action=undo]'),null);
  assert.equal(f.el('.ha-note').textContent,'');
  let release!:()=>void;
  f.pause(new Promise<void>(resolve=>{release=resolve;}));
  await f.drag('[data-event="'+taskA+'"]',next);
  await f.click('[data-trend-action=next]');
  release();await tick();
  assert.ok(f.el('[data-event="'+taskD+'"]'));
  assert.equal(f.root.querySelector('[data-agenda-action=undo]'),null);
  assert.equal(f.el('.ha-note').textContent,'');
});

test('首页周月直达，同一选中日翻月与放大，不打开热力图或载入整本日历',async t=>{
  const f=fixture(t);await f.show();
  const month='[data-agenda-view=month]',week='[data-agenda-view=week]';
  await f.click(week);
  assert.ok(f.el(week+'[aria-pressed=true]'));
  await f.click('[data-agenda-date="'+leap+'"]');
  await f.click(month);
  assert.equal(f.root.querySelectorAll('[data-month-day]').length,29);
  assert.equal(f.el('[data-selected]').dataset.monthDay,leap);
  assert.equal(f.el('.hc-date b').textContent,'2028年2月');
  assert.match(f.el('[data-agenda-date="'+leap+'"]').getAttribute('aria-label')!,/周二/);
  assert.equal(f.el('[data-trend-action=prev]').title,'上一个月');
  assert.equal(f.el('[data-trend-action=next]').title,'下一个月');
  assert.equal(f.doc.activeElement,f.el(month));
  assert.deepEqual(f.counts.queries.at(-1)?.ids,[taskB]);
  assert.equal(f.opens.length,0);
  const reads=f.counts.journal;
  await f.click(month);
  assert.equal(f.counts.journal,reads);
  await f.click('[data-trend-action=expand]');
  assert.deepEqual(f.opens,[[leap,true,{kind:'browse',view:'month'}]]);
  await f.click('[data-trend-action=next]');
  assert.equal(f.root.querySelectorAll('[data-month-day]').length,31);
  assert.ok(f.el('[data-agenda-date="2028-03-29"][aria-pressed=true]'));
  await f.click('[data-agenda-date="2028-03-31"]');
  await f.click('[data-trend-action=next]');
  assert.ok(f.el('[data-agenda-date="2028-04-30"][aria-pressed=true]'));
  await f.click(week);
  assert.equal(f.el('[data-selected]').dataset.monthDay,'2028-04-30');
  assert.equal(f.root.querySelectorAll('[data-month-day]').length,7);
  assert.equal(f.page.calendarSelection()?.view,'week');
  await f.click('[data-trend-action=expand]');
  assert.deepEqual(f.opens.at(-1),['2028-04-30',true,{kind:'browse',view:'week'}]);
  assert.equal(f.counts.history,0);
  assert.equal(f.counts.catalog,1);
});

test('月视图复用新增、改期、撤销和日程溢出入口，切换热力图与收起不改变月选择',async t=>{
  const f=fixture(t);
  f.data.items[taskB]={...f.data.items[taskB],due:today};
  f.data.items[taskC]={...f.data.items[taskA],due:today+'T11:00',endTime:undefined};
  for(let n=0;n<6;n++){
    const id='late'+n;f.data.items[id]={...f.data.items[taskC],due:today+'T19:00'};
    f.tasks.push({...f.tasks[0],id});
  }
  await f.show();await f.click('[data-agenda-view=month]');
  const first=f.column(today);
  assert.equal(f.root.querySelectorAll(first+' [data-event]').length,7);
  assert.equal(f.el(first+' [data-agenda-action=day]').textContent,'另 2 项');
  await f.click(first+' [data-agenda-action=day]');
  assert.deepEqual(f.opens.pop(),[today,true,{kind:'day',view:'month'}]);
  await f.click(f.column(next)+' .ha-slots');
  assert.deepEqual(f.opens.pop(),[next,true,{kind:'new'}]);
  await f.drag('[data-event="'+taskA+'"]',next);
  assert.deepEqual(f.writes[0],{due:next+'T09:17',endTime:'10:59',deadline:today+'T09:17'});
  await f.click('[data-agenda-action=undo]');
  assert.deepEqual(f.writes[1],{due:today+'T09:17',endTime:'10:59',deadline:undefined});
  await f.click('[data-trend-action=fold]');
  assert.equal(f.root.querySelector('[data-month-day]'),null);
  await f.click('[data-trend-action=fold]');
  assert.equal(f.counts.history,0);
  await f.click('[data-calendar-mode=heat]');
  await f.click('[data-period=year]');
  await f.click('[data-calendar-mode=heat]');
  assert.equal(f.root.querySelectorAll('[data-month-day]').length,31);
  assert.ok(f.el('[data-agenda-view=month][aria-pressed=true]'));
  assert.equal(f.root.querySelector('[data-trend-day]'),null);
});

test('首日同为周一时切换仍清空过期视图，快速切回周不会显示迟到的月日程',async t=>{
  const f=fixture(t);await f.show();
  await f.click('[data-agenda-view=week]');
  f.data.items[taskB]={...f.data.items[taskB],due:'2028-05-01'};
  f.data.items[taskD]={...f.data.items[taskD],due:'2028-05-24'};
  f.page.refreshHomeTodos(false,true,'2028-05-01');await tick();
  const list=f.kernel.list;
  let done!:(tasks:NativeTodo[])=>void;
  f.kernel.list=()=>new Promise(resolve=>{done=resolve;});
  await f.click('[data-agenda-view=month]');
  assert.equal(f.root.querySelectorAll('[data-month-day]').length,31);
  assert.equal(f.root.querySelector('[data-event]'),null);
  f.kernel.list=list;await f.click('[data-agenda-view=week]');
  done([]);await tick();
  assert.equal(f.root.querySelectorAll('[data-month-day]').length,7);
  assert.ok(f.el('[data-event="'+taskB+'"]'));
  assert.equal(f.root.querySelector('[data-event="'+taskD+'"]'),null);
});

test('月视图键盘逐周跨月，今天和周月切换都保持焦点可达',async t=>{
  const f=fixture(t);await f.show();await f.click('[data-agenda-view=month]');
  const start=f.el('[data-agenda-date="'+today+'"]');
  start.focus();start.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true}));await tick();
  assert.equal(f.doc.activeElement,f.el('[data-agenda-date="2028-02-23"]'));
  assert.ok(f.el('[data-agenda-date="2028-02-23"][aria-pressed=true]'));
  await f.click('[data-trend-action=today]');
  assert.ok(f.el('[data-today][data-selected]'));
  assert.equal(f.doc.activeElement,f.el('[data-trend-action=today]'));
});

test('首页日历显示进行中与独立截止，拖动及撤销不改已有截止',async t=>{
  const f=fixture(t);
  f.tasks[0].marker='/';
  const deadline=next+'T17:00';
  f.data.items[taskA].deadline=deadline;
  await f.show();
  await f.click('[data-agenda-view=week]');
  assert.match(f.el('[data-event="'+taskA+'"]').textContent!,/进行中.*截止 2028-03-02 17:00/);
  await f.drag('[data-event="'+taskA+'"]',leap);
  assert.equal(f.data.items[taskA].deadline,deadline);
  await f.click('[data-agenda-action=undo]');
  assert.equal(f.data.items[taskA].due,today+'T09:17');
  assert.equal(f.data.items[taskA].deadline,deadline);
});

test('首页月概览复用日程的全部计数，周视图、热力图和错误状态不展示过期统计',async t=>{
  const f=fixture(t);
  f.data.items[taskC]={...f.data.items[taskA]};f.data.items[taskD]={...f.data.items[taskA]};
  f.tasks[2].done=true;
  await f.show();
  assert.equal(f.counts.journal,1);assert.equal(f.counts.queries.filter(q=>q.ids&&!q.scopes).length,1);
  assert.equal(f.root.querySelectorAll('[data-event]').length,3);
  assert.match(f.el('[data-month-overview]').textContent!,/3 月共 3 项.*已完成 1 项.*剩余 2 项/);
  await f.click('[data-agenda-view=week]');
  assert.equal(f.root.querySelector('[data-month-overview]'),null);
  await f.click('[data-agenda-view=month]');
  await f.click('[data-calendar-mode=heat]');
  assert.equal(f.root.querySelector('[data-month-overview]'),null);
  f.failRead();
  await f.click('[data-calendar-mode=heat]');
  assert.equal(f.root.querySelector('[data-month-overview]'),null);
  assert.ok(f.el('[data-agenda-action=retry]'));
});

test('首页按月、周、日查看同一日期，日视图只请求当天，跨闰日后展开沿用日期',async t=>{
  const f=fixture(t);
  await f.show();
  assert.deepEqual([...f.root.querySelectorAll<HTMLElement>('[data-agenda-view]')].map(b=>b.dataset.agendaView),['month','week','day']);
  await f.click('[data-agenda-view=week]');
  await f.click('[data-agenda-date="'+leap+'"]');
  const {history,journal}=f.counts;
  await f.click('[data-agenda-view=day]');
  assert.equal(f.counts.journal,journal+1);assert.equal(f.counts.history,history);
  assert.deepEqual(f.counts.queries.at(-1)?.ids,[taskB]);
  assert.equal(f.el('.hc-date b').textContent,'2月29日 周二');
  assert.equal(f.root.querySelectorAll('[data-month-day]').length,1);
  assert.equal(f.el('[data-month-day]').dataset.monthDay,leap);
  assert.equal(f.el('[data-agenda-date]').textContent!.trim(),'当天任务 · 已完成 0 / 1');
  assert.equal(f.page.calendarSelection()?.view,'day');
  await f.click('[data-agenda-view=day]');assert.equal(f.counts.journal,journal+1);
  await f.click('[data-trend-action=next]');
  assert.deepEqual(f.counts.queries.at(-1)?.ids,[taskA]);
  assert.equal(f.el('.hc-date b').textContent,'3月1日 周三');
  await f.click('[data-event="'+taskA+'"]');
  assert.deepEqual(f.opens.pop(),[today,true,{kind:'edit',id:taskA}]);
  await f.click('[data-trend-action=prev]');
  await f.click('[data-trend-action=expand]');
  assert.deepEqual(f.opens.pop(),[leap,true,{kind:'browse',view:'day'}]);
  await f.click('[data-agenda-view=month]');
  assert.equal(f.el('[data-selected]').dataset.monthDay,leap);
});

test('首页日视图限制渲染行数，显示实际总数，空白日新增沿用日期',async t=>{
  const f=fixture(t);
  for(let i=0;i<12;i++){
    const id='more'+i;f.data.items[id]={...f.data.items[taskA]};
    f.tasks.push({...f.tasks[0],id,done:i%2===0});
  }
  await f.show();await f.click('[data-agenda-view=day]');
  assert.equal(f.root.querySelectorAll('.ha-day [data-event]').length,8);
  assert.match(f.el('[data-agenda-date]').textContent!,/6 \/ 13/);
  await f.click('[data-agenda-action=day]');
  assert.deepEqual(f.opens.pop(),[today,true,{kind:'day',view:'day'}]);
  await f.click('[data-trend-action=next]');
  assert.equal(f.root.querySelectorAll('.ha-day [data-event]').length,0);
  await f.click('[data-agenda-action=add]');
  assert.deepEqual(f.opens.pop(),[next,true,{kind:'new'}]);
});

test('首页日历日记标记与每日任务和日期跳转互不干扰',async t=>{
  const opened:string[]=[];
  const f=fixture(t,true,{dates:async()=>new Set([today]),openExisting:async(day,current)=>{
    assert.ok(current());opened.push(day);return true;
  }});
  await f.show();assert.equal(f.root.querySelectorAll('[data-daily-note]').length,1);
  await f.click('[data-daily-note]');
  assert.deepEqual(opened,[today]);assert.deepEqual(f.opens,[]);assert.deepEqual(f.writes,[]);
  await f.click('[data-agenda-view=week]');await f.click('[data-daily-note]');
  assert.deepEqual(opened,[today,today]);
});

test('首页月格五项全部可见，日记和新增入口可同时使用',async t=>{
  const f=fixture(t,false,{dates:async()=>new Set([next]),openExisting:async()=>true});
  for(let n=0;n<5;n++){
    const id='busy'+n;f.data.items[id]={...f.data.items[taskB],due:next};
    f.tasks.push({...f.tasks[0],id});
  }
  await f.show();
  const cell=f.column(next);
  assert.equal(f.root.querySelectorAll(cell+' [data-event]').length,5);
  assert.equal(f.root.querySelector(cell+' [data-agenda-action=day]'),null);
  assert.ok(f.el(cell+' [data-daily-note]'));
  await f.click(cell+' [data-agenda-action=add]');
  assert.deepEqual(f.opens,[[next,true,{kind:'new'}]]);
  assert.equal(f.writes.length,0);
  assert.equal(f.counts.journal,1);
});

test('首页跨月色条延续到当月，拖动中间日期保持偏移，按日期可打开原任务，月度统计去重',async t=>{
  const f=fixture(t);
  const deadline='2028-03-12';
  Object.assign(f.data.items[taskB],{endDay:'2028-03-06',deadline});
  await f.show();
  const span=f.el(f.column(today)+' [data-event="'+taskB+'"][data-span]');
  assert.equal(span.style.getPropertyValue('--span'),'5');
  assert.match(f.el('[data-month-overview]').textContent!,/3 月共 3 项/);
  await f.click(f.column(next)+' [data-tail]');
  assert.deepEqual(f.opens,[[next,true,{kind:'edit',id:taskB}]]);
  await f.drag(f.column(next)+' [data-event="'+taskB+'"]',today);
  assert.deepEqual(f.writes[0],{due:'2028-02-28',endDay:'2028-03-05',endTime:undefined});
  assert.equal(f.data.items[taskB].deadline,deadline);
  await f.click('[data-agenda-action=undo]');
  assert.equal(f.data.items[taskB].due,leap);
  assert.equal(f.data.items[taskB].endDay,'2028-03-06');
  await f.drag('[data-trim-end]',next);
  assert.equal(f.data.items[taskB].endDay,next);
  assert.equal(f.data.items[taskB].deadline,deadline);
});

test('首页日历一键完成和撤销不打开编辑、不改期，点标题仍编辑',async t=>{
  const f=fixture(t);await f.show();
  const key='[data-event="'+taskA+'"]';
  const check=key+' [data-event-check]';
  f.el(check).focus();
  await f.click(check);
  assert.equal(f.tasks[0].done,true);
  assert.equal(f.el(check).getAttribute('aria-checked'),'true');
  assert.equal(f.doc.activeElement,f.el(check));
  await f.click('[data-agenda-action=undo]');
  assert.equal(f.tasks[0].done,false);
  assert.equal(f.writes.length,0);assert.equal(f.opens.length,0);
  await f.click(key+' [data-event-edit]');
  assert.equal(f.opens[0][2]?.kind,'edit');
});
