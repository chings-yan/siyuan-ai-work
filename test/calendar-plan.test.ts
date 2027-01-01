import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {assertTaskCreation} from './task-create-contract.ts';
import {CalendarPanel} from '../src/work/calendar-panel.ts';
import type {PlanIntent} from '../src/work/calendar-schedule.ts';
import {TodoService,type TodoState} from '../src/todos/service.ts';
import {UnconfirmedAppend} from '../src/todos/inbox-id.ts';
import type {NativeTodo,TodoKernel,TodoQuery} from '../src/todos/types.ts';

const tick=()=>new Promise<void>(r=>setImmediate(r));
const day='2028-02-29',tomorrow='2028-03-01';
const key=(n:number)=>'20280229080000-'+String(n).padStart(7,'0');
const box=key(20),rootId=key(21),id=key(1),workId=key(22);
type Options=ConstructorParameters<typeof CalendarPanel>[0];
function fixture(t:TestContext,plan=true,first=false,intent?:PlanIntent,initialDay?:string,works?:Options['works'],
    {setup,...focus}:Pick<Options,'taskFocus'|'verifyGroupWork'|'dailyNotes'>&{setup?:(doc:Document)=>void}={},initialState?:TodoState){
  const dom=new JSDOM('<!doctype html><button id="home">日历</button>',{pretendToBeVisual:true});
  const doc=dom.window.document;
  setup?.(doc);
  const get=<T extends HTMLElement=HTMLElement>(s:string)=>doc.querySelector<T>(s)!;
  get('#home').focus();
  const stats={reads:0,writes:0,creates:0,refresh:0,history:0,closed:0,opened:'',source:''};
  const queries:TodoQuery[]=[];
  const disk:{state:TodoState}={state:{schema:1,items:{[id]:{box,rootId,due:day+'T10:00',endTime:'11:00',workId,important:true}},
    scopes:[],inbox:{id:rootId,title:'待办收集箱',box}}};
  if(initialState)disk.state=initialState;
  if(first)disk.state={schema:1,items:{},scopes:[]};
  const rows:NativeTodo[]=[id,key(2)].map((id,i)=>({id,title:i?'没有日期':'读书 <img> & 对照',box,rootId,done:false,updated:'v1'}));
  const kernel:TodoKernel={
    async list(q){
      queries.push(q);
      return rows.filter(r=>q.ids?.includes(r.id)||q.scopes?.some(s=>s.id===rootId)).slice(0,q.limit);
    },
    async get(id){return rows.find(r=>r.id===id)??null;},
    async toggle(row,done){const next={...row,done};rows[rows.findIndex(r=>r.id===row.id)]=next;return next;},
    async notebooks(){return [{id:box,title:'笔记本 <img>'}];},
    async createInbox(book){assert.equal(book,box);return {id:rootId,title:'收集箱',box};},
    async create(parent,title){
      assert.equal(parent,rootId);stats.creates++;
      const row={...rows[0],title,id:key(rows.length+1)};rows.push(row);return row;
    },
    async document(){return null;}
  };
  const api=new TodoService({
    loadData(){stats.reads++;return structuredClone(disk.state);},
    saveData(_,v){stats.writes++;disk.state=structuredClone(v) as TodoState;}
  },kernel,()=>rootId);
  const panel=new CalendarPanel({name:'test',doc,plan,intent,initialDay,works,...focus,now:()=>new Date(day+'T08:00'),todos:api,
    history:{async month(){stats.history++;return [];},async clearMonth(){}},
    usage:{enabled:true,setEnabled(){},stop(){}},addTask(){},async open(){},
    async openTask(id){stats.opened=id;},async openSource(id){stats.source=id;},tasksChanged(){stats.refresh++;},closed(){stats.closed++;}});
  t.after(()=>{panel.dispose();dom.window.close();});
  const click=async(s:string)=>{const b=get(s);assert.ok(b,s);b.click();await tick();};
  const act=(v:string)=>click('[data-plan="'+v+'"]');
  const input=(v:string)=>get<HTMLInputElement>('.plan-editor [name="'+v+'"]');
  const change=(name:string,value:string)=>{
    const el=input(name);el.value=value;
    el.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
  };
  const escape=()=>get('dialog').dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  return {dom,doc,stats,get,click,act,change,input,escape,api,kernel,rows,queries,panel,disk};
}

test('项目编辑与日历新建避开思源标题栏，随缩放和工具栏显隐更新，关闭后释放监听',async t=>{
  for(const intent of [{kind:'edit',id,timelineWorkId:workId},{kind:'new'}] as const){
    let bottom=47.5,reads=0;
    const f=fixture(t,true,false,intent,day,undefined,{setup(doc){
      const bar=doc.createElement('div');
      bar.id='toolbar';
      bar.getBoundingClientRect=()=>{
        reads++;
        return new doc.defaultView!.DOMRect(0,0,800,bottom);
      };
      doc.body.prepend(bar);
    }});
    await tick();
    const dialog=f.get('dialog[open][data-quick-plan]');
    assert.equal(dialog.hasAttribute('data-project-edit'),intent.kind==='edit');
    const top=()=>dialog.style.getPropertyValue('--cal-safe-top');
    const resize=()=>f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));
    assert.equal(top(),'48px');
    bottom=62;resize();assert.equal(top(),'62px');
    f.get('#toolbar').style.visibility='hidden';resize();assert.equal(top(),'0px');
    f.get('#toolbar').style.visibility='visible';resize();assert.equal(top(),'62px');
    const wheel=new f.dom.window.WheelEvent('wheel',{clientX:-1,clientY:-1,bubbles:true,cancelable:true});
    dialog.dispatchEvent(wheel);
    assert.ok(wheel.defaultPrevented);
    f.escape();
    assert.equal(f.stats.closed,1);assert.equal(f.doc.activeElement?.id,'home');
    const last=reads;resize();assert.equal(reads,last);
  }
});

test('直接进入周视图不读活动，切回记录同步日期和时间段，关闭合并通知并恢复焦点',async t=>{
  const f=fixture(t,true,false,{kind:'browse',view:'week'});await tick();
  assert.equal(f.stats.history,0);assert.equal(f.doc.querySelectorAll('[data-slot]').length,7);
  assert.equal(f.get('.cal-body').hidden,true);
  assert.equal(f.queries.length,1);assert.deepEqual(f.queries[0].ids,[id]);
  assert.equal(f.get('img'),null);
  await f.click('[data-event]');f.change('date',tomorrow);f.change('start','13:25');
  assert.equal(f.input('end').value,'14:25');
  await f.act('save');
  assert.equal(f.stats.writes,1);assert.equal(f.disk.state.items[id].due,tomorrow+'T13:25');
  assert.equal(f.disk.state.items[id].workId,workId);
  assert.equal(f.stats.refresh,0);
  await f.click('[data-cal=activity]');
  assert.equal(f.stats.history,1);assert.equal(f.get('[aria-pressed=true][data-date]').dataset.date,tomorrow);
  assert.match(f.get('[data-items]').textContent!,/13:25–14:25/);
  await f.click('[data-cal=activity]');await f.click('[data-event]');await f.act('unschedule');
  assert.equal(f.disk.state.items[id].due,undefined);
  await f.act('undo');assert.equal(f.disk.state.items[id].endTime,'14:25');
  await f.click('[data-cal=close]');assert.equal(f.stats.refresh,1);
  assert.equal(f.doc.activeElement?.id,'home');assert.equal(f.get('dialog'),null);
});

test('首次收集箱选择、全天与 24:00 校验、未知写入不可重发',async t=>{
  const f=fixture(t,true,true);await tick();
  await f.click('[data-plan-view=month]');await f.click('[data-month-day="'+day+'"]');
  assert.equal(f.input('allDay').checked,true);assert.equal(f.get('img'),null);
  f.input('title').value='整理笔记';await f.act('save');
  assert.equal(f.stats.creates,0);assert.match(f.get('.plan-error').textContent!,/笔记本/);
  f.change('notebook',box);await f.click('[name=allDay]');
  f.change('start','21:30');f.change('end','21:20');await f.act('save');
  assert.equal(f.stats.creates,0);assert.match(f.get('.plan-error').textContent!,/晚于/);
  f.change('end','00:00');await f.act('save');
  assert.equal(f.stats.creates,1);assert.equal(f.disk.state.items[key(3)].endTime,'24:00');
  await f.act('new');f.input('title').value='核对原文';
  f.kernel.create=async()=>{f.stats.creates++;throw new UnconfirmedAppend();};
  await f.act('save');await f.act('save');
  assert.equal(f.stats.creates,2);assert.match(f.get('.plan-error').textContent!,/未确认/);
  assert.ok(f.get<HTMLButtonElement>('[data-plan=save]').disabled);
  f.escape();assert.ok(!f.get('.plan-editor'));assert.ok(f.get('dialog'));
});

test('待安排仅按需读取，取消安排保留原生块，撤销不覆盖其他窗口的修改',async t=>{
  const f=fixture(t);await tick();assert.ok(!f.queries.some(q=>q.scopes));
  await f.act('backlog');assert.equal(f.queries.filter(q=>q.scopes).length,1);
  await f.click('.plan-tray [data-event]');assert.ok(f.input('allDay').checked);
  await f.act('save');assert.equal(f.disk.state.items[key(2)].due,day);
  f.disk.state.items[key(2)].due=tomorrow;
  await f.act('undo');assert.equal(f.disk.state.items[key(2)].due,tomorrow);
  assert.match(f.get('.plan-bottom').textContent!,/其他位置/);
  await f.click('[data-event="'+key(2)+'"]');await f.act('unschedule');
  assert.equal(f.rows.length,2);assert.equal(f.disk.state.items[key(2)],undefined);
  await f.act('undo');assert.equal(f.disk.state.items[key(2)].due,tomorrow);
  assert.equal(f.stats.creates,0);
});

test('待办完成与恢复复用思源内核，原文跳转直接回到同一块',async t=>{
  const f=fixture(t);await tick();
  await f.click('[data-event]');await f.act('toggle');assert.ok(f.get('[data-finished]'));
  await f.click('[data-event]');await f.act('toggle');assert.equal(f.get('[data-finished]'),null);
  await f.click('[data-event]');await f.act('original');assert.equal(f.stats.opened,id);
  assert.equal(f.get('dialog'),null);assert.equal(f.stats.refresh,1);
});

test('排期拖动预览不写数据，Esc 与越界取消，松手只改一次',async t=>{
  const f=fixture(t,true,false,{kind:'browse',view:'week'});await tick();
  const source=f.get('[data-event]');
  const a=f.get('[data-slot="'+day+'"]'),b=f.get('[data-slot="'+tomorrow+'"]');
  for(const el of [a,b])el.getBoundingClientRect=()=>({top:0,height:1440} as DOMRect);
  let hit:Element|null=b;
  f.doc.elementFromPoint=()=>hit;
  function send(kind:string,y:number){
    const e=new f.dom.window.MouseEvent('pointer'+kind,{button:0,clientY:y,bubbles:true,cancelable:true});
    Object.defineProperty(e,'pointerId',{value:1});source.dispatchEvent(e);
  }
  send('down',615);send('move',690);
  assert.equal(f.stats.writes,0);assert.match(f.get('.plan-ghost').textContent!,/11:15–12:15/);
  const lift=f.get('.plan-lift');
  assert.ok(lift.querySelector('strong')!.textContent);
  assert.match(lift.textContent!,/11:15–12:15/);
  assert.equal(lift.style.getPropertyValue('--lift-y'),'702px');
  assert.equal(lift.getAttribute('aria-hidden'),'true');
  hit=null;send('move',705);assert.equal(lift,f.get('.plan-lift'));
  assert.match(lift.textContent!,/松开取消/);
  assert.equal(lift.style.getPropertyValue('--lift-y'),'717px');
  assert.equal(f.get('.plan-ghost'),null);
  hit=b;send('move',690);assert.equal(lift,f.get('.plan-lift'));
  assert.match(lift.textContent!,/11:15–12:15/);
  f.escape();send('up',690);assert.equal(f.get('.plan-ghost'),null);
  assert.equal(f.get('.plan-lift'),null);
  send('down',615);send('move',690);
  f.dom.window.dispatchEvent(new f.dom.window.Event('blur'));
  send('up',690);assert.equal(f.stats.writes,0);
  assert.equal(f.get('.plan-lift,[data-dragging],[data-drop]'),null);
  send('down',615);send('move',690);hit=null;send('up',690);await tick();assert.equal(f.stats.writes,0);
  hit=b;send('down',615);send('move',690);send('move',705);send('up',705);await tick();
  assert.equal(f.stats.writes,1);assert.equal(f.disk.state.items[id].due,tomorrow+'T11:30');
  assert.equal(f.disk.state.items[id].endTime,'12:30');
});

test('只读记录与排期切换时丢弃迟到响应，不把旧任务画在新一周',async t=>{
  const f=fixture(t,false,false,{kind:'browse',view:'week'});await tick();
  let done!:(v:NativeTodo[])=>void;
  f.kernel.list=()=>new Promise(resolve=>{done=resolve;});
  await f.click('[data-cal=activity]');await f.act('next');
  assert.equal(f.doc.querySelectorAll('[data-slot]').length,7);
  done(f.rows);await tick();assert.equal(f.get('[data-event]'),null);
  f.panel.dispose();assert.equal(f.stats.closed,1);
});

test('主页快速新增沿用所选日期，不读取排期或活动，取消或保存一次回到主页',async t=>{
  const f=fixture(t,true,false,{kind:'new'},tomorrow);
  assert.equal(f.doc.activeElement,f.input('title'));
  assert.equal(f.input('date').value,tomorrow);
  assert.equal(f.get('.plan-board'),null);
  await tick();
  f.input('title').value='确认议程';
  assert.equal(f.input('allDay').checked,true);
  await f.click('[name=allDay]');
  f.change('start','15:15');
  await f.act('save');
  assert.equal(f.stats.history,0);assert.equal(f.queries.length,0);
  assert.equal(f.stats.creates,1);
  assert.equal(f.disk.state.items[key(3)].due,tomorrow+'T15:15');
  assert.equal(f.disk.state.items[key(3)].endTime,'16:15');
  assert.equal(f.stats.closed,1);assert.equal(f.stats.refresh,1);
  assert.equal(f.get('dialog'),null);assert.equal(f.doc.activeElement?.id,'home');
  assert.match(f.get('[data-create-receipt]').textContent!,/收集箱.*无标签/);
  assert.equal(f.get('[data-create-receipt] [data-view-task]').dataset.viewTask,key(3));
  await f.click('[data-view-task]');assert.equal(f.stats.opened,key(3));
  assert.equal(f.get('[data-create-receipt]'),null);
  const cancelled=fixture(t,true,false,{kind:'new'},day);
  await cancelled.act('cancel');
  assert.equal(cancelled.stats.closed,1);assert.equal(cancelled.stats.refresh,0);
  assert.equal(cancelled.stats.creates,0);assert.equal(cancelled.get('dialog'),null);
});

test('主页快速编辑仅读当日目标待办，保持原生待办关联，Esc 不会留下日历',async t=>{
  const f=fixture(t,true,false,{kind:'edit',id},day);
  f.disk.state.items[key(2)]={box,rootId,due:day};
  await tick();
  assert.equal(f.stats.history,0);assert.deepEqual(f.queries.map(q=>q.ids),[[id]]);
  assert.equal(f.get('.plan-board'),null);
  assert.equal(f.get('img'),null);assert.match(f.get('.plan-title').textContent!,/<img>/);
  assert.equal(f.input('start').value,'10:00');assert.equal(f.input('end').value,'11:00');
  f.change('date',tomorrow);f.change('start','12:45');await f.act('save');
  assert.deepEqual(f.disk.state.items[id],{box,rootId,due:tomorrow+'T12:45',endTime:'13:45',deadline:day+'T10:00',workId,important:true});
  assert.equal(f.stats.writes,1);assert.equal(f.stats.closed,1);assert.equal(f.stats.refresh,1);
  const cancelled=fixture(t,true,false,{kind:'edit',id},day);
  await tick();cancelled.escape();
  assert.equal(cancelled.stats.writes,0);assert.equal(cancelled.stats.closed,1);
  assert.equal(cancelled.get('dialog'),null);
});

test('主页编辑过期任务只提示刷新，读取失败不冒充任务缺失，已关闭的响应不弹窗',async t=>{
  const moved=fixture(t,true,false,{kind:'edit',id},tomorrow);await tick();
  assert.equal(moved.get('.plan-editor'),null);assert.equal(moved.stats.writes,0);
  assert.match(moved.get('[data-schedule]').textContent!,/已改期|不在当天/);
  await moved.act('cancel');assert.equal(moved.stats.refresh,1);
  const failed=fixture(t,true,false,{kind:'edit',id},day);
  failed.kernel.list=async()=>{throw Error('private');};
  await tick();
  assert.match(failed.get('[data-schedule]').textContent!,/无法读取/);
  assert.doesNotMatch(failed.doc.body.textContent!,/private/);
  assert.equal(failed.get('.plan-editor'),null);failed.escape();
  const pending=fixture(t,true,false,{kind:'edit',id},day);
  let resolve!:(tasks:NativeTodo[])=>void;
  pending.kernel.list=async()=>new Promise(r=>resolve=r);
  await tick();pending.escape();resolve(pending.rows);await tick();
  assert.equal(pending.stats.closed,1);assert.equal(pending.get('dialog'),null);
  assert.equal(pending.stats.refresh,0);
});

test('主页新增原生块成功但日期未保存时保留警告，阻止重复写入',async t=>{
  const f=fixture(t,true,false,{kind:'new'},day);await tick();
  f.api.update=async()=>{throw Error('private');};
  f.input('title').value='不会重复创建';await f.act('save');
  assert.match(f.get('.plan-error').textContent!,/已写入.*未保存/);
  assert.ok(f.get<HTMLButtonElement>('[data-plan=save]').disabled);
  await f.act('save');assert.equal(f.stats.creates,1);
  f.escape();assert.equal(f.stats.refresh,1);
});

test('主页快速保存时忽略重复提交和退出，成功只刷新一次',async t=>{
  const f=fixture(t,true,false,{kind:'new'},day);await tick();
  let release!:()=>void;
  const ready=new Promise<void>(resolve=>{release=resolve;});
  const create=f.kernel.create;
  f.kernel.create=async(...args)=>{await ready;return create(...args);};
  f.input('title').value='会议';
  const editor=f.get<HTMLFormElement>('.plan-editor');
  editor.requestSubmit();editor.requestSubmit();f.escape();await tick();
  assert.equal(f.stats.closed,0);assert.equal(f.stats.creates,0);
  release();await tick();
  assert.equal(f.stats.creates,1);assert.equal(f.stats.closed,1);assert.equal(f.stats.refresh,1);
});

test('主页查看某天直接显示当日日程，切换记录后回排期不重放入口动作',async t=>{
  const f=fixture(t,true,false,{kind:'day'},tomorrow);await tick();
  assert.equal(f.get('[data-cal=activity]').textContent,'使用记录');
  assert.equal(f.doc.querySelectorAll('[data-slot]').length,1);
  assert.equal(f.get('[data-slot]').dataset.slot,tomorrow);
  await f.click('[data-cal=activity]');
  assert.equal(f.get('[aria-pressed=true][data-date]').dataset.date,tomorrow);
  await f.click('[data-date="2028-03-02"]');await f.click('[data-cal=activity]');
  assert.equal(f.get('[data-plan-view][aria-pressed=true]').dataset.planView,'month');
  assert.equal(f.get('[data-month-day][data-selected]').dataset.monthDay,'2028-03-02');
  assert.equal(f.get('.plan-editor'),null);
  await f.click('[data-cal=activity]');
  assert.equal(f.get('[aria-pressed=true][data-date]').dataset.date,'2028-03-02');
});

test('日历仅用一个使用记录按钮往返，回到日程释放记录节点并恢复焦点',async t=>{
  const f=fixture(t);await tick();
  const toggle=f.get('[data-cal=activity]');
  assert.equal(f.get('header strong').textContent,'日历');
  assert.equal(f.get('header .cal-segment, [data-cal=plan]'),null);
  assert.equal(f.doc.querySelectorAll('[data-cal=activity]').length,1);
  for(let i=0;i<2;i++){
    assert.equal(f.doc.activeElement,toggle);
    assert.equal(toggle.textContent,'使用记录');
    assert.equal(toggle.getAttribute('aria-pressed'),'false');
    assert.equal(f.get('[data-date]'),null);
    assert.equal(f.stats.history,i);
    await f.click('[data-cal=activity]');
    assert.equal(f.get('.plan-board'),null);
    assert.equal(f.doc.activeElement,f.get('[data-date][aria-pressed=true]'));
    assert.equal(toggle.textContent,'返回日程');
    assert.equal(toggle.getAttribute('aria-pressed'),'true');
    await f.click('[data-cal=activity]');
  }
  assert.equal(f.doc.activeElement,toggle);
  assert.equal(f.doc.querySelectorAll('style[data-plan-css]').length,1);
});

test('日历新增与快录共享任务详情，归属按需读取并复核，不选择时不查询工作区',async t=>{
  const calls:(string|undefined)[]=[];
  const works=async(id?:string)=>{
    calls.push(id);
    return [{id:workId,title:'读书 <img>'},{id:key(23),title:'已撤销',unavailable:true},{id:'无效',title:'错误'}];
  };
  const f=fixture(t,true,false,{kind:'new'},day,works);await tick();
  assert.deepEqual(calls,[]);
  assert.equal(f.get('.plan-editor strong').textContent,'新建任务');
  assert.equal(f.get('.plan-editor').getAttribute('aria-label'),'新建任务');
  assert.match(f.input('title').closest('label')!.textContent!,/任务名称/);
  f.input('title').value='阅读';
  f.input('important').checked=true;
  f.input('note').value='归纳\n两个框架';
  await f.act('assign');
  assert.deepEqual(calls,[undefined]);
  assert.equal(f.get('img'),null);
  assert.deepEqual([...f.get<HTMLSelectElement>('[name=work]').options].map(o=>o.value),['',workId]);
  f.change('work',workId);
  await f.act('save');
  assert.deepEqual(calls,[undefined,workId]);
  assert.equal(f.rows[2].title,'阅读');
  assert.deepEqual(f.disk.state.items[key(3)],{rootId,box,workId,due:day,deadline:'',important:true,note:'归纳\n两个框架'});
  const inbox=fixture(t,true,false,{kind:'new'},day,works);await tick();
  inbox.input('title').value='直接添加';
  await inbox.act('save');
  assert.deepEqual(calls,[undefined,workId]);
  assert.equal(inbox.disk.state.items[key(3)].workId,undefined);
});

test('未分组新建中工作区失效保留草稿，可改回收集箱，查找期间不误写',async t=>{
  let release!:(v:{id:string;title:string}[])=>void;
  const f=fixture(t,true,false,{kind:'new'},day,id=>id?Promise.resolve([]):new Promise(resolve=>{release=resolve;}));
  await tick();
  f.input('title').value='保留草稿';
  await f.act('assign');
  await f.act('save');
  assert.equal(f.stats.creates,0);
  release([{id:workId,title:'将移除'}]);await tick();
  f.change('work',workId);
  await f.act('save');
  assert.match(f.get('.plan-error').textContent!,/项目/);
  assert.equal(f.stats.creates,0);
  assert.equal(f.input('title').value,'保留草稿');
  f.change('work','');
  await f.act('save');
  assert.equal(f.stats.creates,1);
});

test('仅撤销自己改动的备注、星标和时间，兼容另一个窗口的改动，保留原生任务名称',async t=>{
  const f=fixture(t);
  const original='思路</textarea><img>\n第二条';
  f.disk.state.items[id].note=original;
  await tick();
  await f.click('[data-event]');
  assert.equal(f.input('title'),null);
  assert.equal(f.input('important').checked,true);
  assert.equal(f.input('note').value,original);
  assert.equal(f.get('img'),null);
  f.input('important').checked=false;f.input('note').value='  ';
  f.disk.state.items[id].category='新分类';
  f.disk.state.items[id].due=tomorrow+'T10:00';
  await f.act('save');
  assert.deepEqual(f.disk.state.items[id],{rootId,box,workId,category:'新分类',due:tomorrow+'T10:00',endTime:'11:00'});
  f.disk.state.items[id].category='又改了';
  await f.act('undo');
  assert.deepEqual(f.disk.state.items[id],{rootId,box,workId,category:'又改了',due:tomorrow+'T10:00',endTime:'11:00',important:true,note:original});
  await f.click('[data-event]');
  f.input('note').value='阅读感受';f.change('date',day);
  await f.act('save');
  f.disk.state.items[id].note='另一个窗口的感受';
  await f.act('undo');
  assert.equal(f.disk.state.items[id].note,'另一个窗口的感受');
  assert.equal(f.disk.state.items[id].due,day+'T10:00');
  assert.match(f.get('.plan-bottom').textContent!,/其他位置/);
});

test('日历点开已有任务只查询本条所属工作区，标题以文本显示，保存保留归属',async t=>{
  const calls:(string|undefined)[]=[];
  const f=fixture(t,true,false,undefined,day,async key=>{calls.push(key);return [{id:workId,title:'读书 <img>'}];});
  await tick();assert.deepEqual(calls,[]);
  await f.click('[data-event]');await tick();
  assert.equal(f.get('[data-plan-owner] [data-plan=assign]').textContent,'读书 <img>');
  assert.equal(f.get('[data-plan-owner] img'),null);
  assert.deepEqual(calls,[workId]);
  f.input('note').value='改好';await f.act('save');
  assert.equal(f.disk.state.items[id].workId,workId);
});

test('日历改期固定旧截止，撤销保持旧日期含义；单独改截止、提醒及重复也可撤销',async t=>{
  const f=fixture(t);await tick();
  const old=structuredClone(f.disk.state.items[id]);
  await f.click('[data-event]');
  assert.equal(f.input('deadlineDay').value,day);
  assert.equal(f.input('deadlineClock').value,'10:00');
  f.change('date',tomorrow);await f.act('save');
  assert.equal(f.disk.state.items[id].deadline,day+'T10:00');
  assert.match(f.get('[data-event]').title,/截止 2028-02-29 10:00/);
  await f.act('undo');
  assert.deepEqual(f.disk.state.items[id],old);
  await f.click('[data-event]');
  f.change('deadlineDay',tomorrow);f.change('deadlineClock','18:00');
  f.change('reminder','deadline-15');f.change('repeat','weekly');
  await f.act('save');
  assert.deepEqual(f.disk.state.items[id],{...old,deadline:tomorrow+'T18:00',reminder:'deadline-15',repeat:'weekly'});
  f.disk.state.items[id].note='保留我的笔记';
  await f.act('undo');
  assert.deepEqual(f.disk.state.items[id],{...old,note:'保留我的笔记'});
});

test('移出日历保留截止与来源，移除依赖计划的提醒，撤销可恢复',async t=>{
  const f=fixture(t);
  const source=key(29);
  const old={...f.disk.state.items[id],deadline:tomorrow,reminder:'plan-15' as const,source,repeat:'weekly' as const};
  f.disk.state.items[id]=old;
  f.rows[0].marker='/';await tick();
  assert.match(f.get('[data-event]').title,/进行中/);
  await f.click('[data-event]');
  assert.match(f.get('.plan-title').textContent!,/进行中/);
  assert.equal(f.get('[data-plan=original]').textContent,'查看任务原文');
  assert.equal(f.get('[data-plan=source]').textContent,'查看来源');
  await f.act('unschedule');
  const {due,endTime,reminder,...withoutPlan}=old;
  assert.deepEqual(f.disk.state.items[id],withoutPlan);
  await f.act('undo');
  assert.deepEqual(f.disk.state.items[id],old);
  await f.click('[data-event]');await f.act('source');
  assert.equal(f.stats.source,source);assert.equal(f.stats.opened,'');
});

test('使用记录中打开来源与任务分离，计划没有截止时不显示到期',async t=>{
  const f=fixture(t,false);
  const source=key(25);
  Object.assign(f.disk.state.items[id],{source,deadline:''});
  await tick();
  assert.match(f.get('[data-item]').textContent!,/计划/);
  assert.doesNotMatch(f.get('[data-item]').textContent!,/到期|截止/);
  await f.click('[data-source]');
  assert.equal(f.stats.source,source);assert.equal(f.stats.opened,'');
});

test('从日历和首页完成本次都保留原任务，撤销只退回本次日期',async t=>{
  for(const quick of [false,true]){
    const f=fixture(t,true,false,quick?{kind:'edit',id}:undefined,day);
    const base={...f.disk.state.items[id],deadline:tomorrow,repeat:'daily' as const};
    f.disk.state.items[id]=base;
    await tick();
    if(!quick)await f.click('[data-event]');
    assert.equal(f.get('[data-plan=toggle]').textContent,'完成本次');
    await f.act('toggle');
    assert.equal(f.disk.state.items[id].due,tomorrow+'T10:00');
    assert.equal(f.disk.state.items[id].deadline,'2028-03-02');
    assert.equal(f.rows[0].done,false);assert.equal(f.stats.creates,0);
    assert.match(f.get('.plan-bottom').textContent!,/下次 2028-03-01/);
    await f.act('undo');
    assert.deepEqual(f.disk.state.items[id],base);
    if(quick)assert.equal(f.stats.closed,1);
  }
});

test('日历新建可分别填写计划和截止日期，错误组合保留输入',async t=>{
  const f=fixture(t,true,false,{kind:'new'},day);await tick();
  f.input('title').value='读书会';
  f.change('reminder','deadline');await f.act('save');
  assert.match(f.get('.plan-error').textContent!,/截止/);assert.equal(f.stats.creates,0);
  assert.equal(f.input('title').value,'读书会');
  assert.equal(f.get<HTMLDetailsElement>('.to-time-options').open,true);
  f.change('deadlineDay',tomorrow);f.change('deadlineClock','17:00');f.change('repeat','monthly');
  await f.act('save');
  assert.deepEqual(f.disk.state.items[key(3)],{box,rootId,due:day,deadline:tomorrow+'T17:00',reminder:'deadline',repeat:'monthly'});
});

test('无截止的计划移出并撤销后仍无截止，同时恢复提醒和重复设置',async t=>{
  const f=fixture(t);
  const base={box,rootId,due:day+'T10:00',deadline:'',reminder:'plan' as const,repeat:'weekly' as const};
  f.disk.state.items[id]=base;
  await tick();
  await f.click('[data-event]');await f.act('unschedule');
  assert.equal(f.disk.state.items[id],undefined);
  await f.act('undo');
  assert.deepEqual(f.disk.state.items[id],base);
});

test('月末重复任务撤销移除计划或改期后保留上次完成记录与原始日期',async t=>{
  const f=fixture(t);
  const base={box,rootId,due:day,deadline:'',repeat:'monthly' as const,repeatDay:31,
    lastDay:'2028-01-31',lastAction:'complete' as const,occurrence:1};
  f.disk.state.items[id]=base;
  await tick();
  await f.click('[data-event]');f.change('date',tomorrow);await f.act('save');
  assert.equal(f.disk.state.items[id].due,tomorrow);
  await f.act('undo');
  assert.deepEqual(f.disk.state.items[id],base);
  await f.click('[data-event]');await f.act('unschedule');await f.act('undo');
  assert.deepEqual(f.disk.state.items[id],base);
  await f.click('[data-event]');await f.act('toggle');
  assert.equal(f.disk.state.items[id].due,'2028-03-31');
});

test('只撤销备注时保留另一窗口在保存前已经完成的重复次数',async t=>{
  const f=fixture(t);
  const base={box,rootId,due:day,deadline:'',repeat:'daily' as const,occurrence:1};
  f.disk.state.items[id]=base;await tick();
  await f.click('[data-event]');
  f.input('note').value='临时备注';
  const advanced={...base,due:tomorrow,lastDay:day,lastAction:'complete' as const,occurrence:2};
  f.disk.state.items[id]=advanced;
  await f.act('save');
  assert.deepEqual(f.disk.state.items[id],{...advanced,note:'临时备注'});
  await f.act('undo');
  assert.deepEqual(f.disk.state.items[id],advanced);
});

test('主页仅更新提醒时保存即返回，移出日历可撤销，原截止不变',async t=>{
  const edit=fixture(t,true,false,{kind:'edit',id},day);await tick();
  edit.change('reminder','deadline');await edit.act('save');
  assert.equal(edit.disk.state.items[id].reminder,'deadline');
  assert.equal(edit.stats.closed,1);
  const move=fixture(t,true,false,{kind:'edit',id},day);await tick();
  const base=structuredClone(move.disk.state.items[id]);
  await move.act('unschedule');
  assert.equal(move.disk.state.items[id].due,undefined);
  assert.equal(move.disk.state.items[id].deadline,base.due);
  await move.act('undo');
  assert.deepEqual(move.disk.state.items[id],base);
  assert.equal(move.stats.closed,1);
});

test('撤销取消完成时，另一窗口新加的重复规则不会意外推进',async t=>{
  const f=fixture(t);
  f.rows[0].done=true;
  await tick();await f.click('[data-event]');await f.act('toggle');
  assert.equal(f.rows[0].done,false);
  f.disk.state.items[id].repeat='daily';
  await f.act('undo');
  assert.equal(f.disk.state.items[id].due,day+'T10:00');
  assert.match(f.get('.plan-bottom').textContent!,/变化/);
});

function dummyFocus(){
  const listeners=new Set<()=>void>();
  const calls:[string,string|undefined][]=[];
  let state:'running'|'paused'|undefined;
  const set=(next:typeof state)=>{state=next;for(const listener of listeners)listener();};
  const taskFocus:NonNullable<Options['taskFocus']>={
    subscribe(listener){listeners.add(listener);return ()=>listeners.delete(listener);},
    getState(){return state;},
    async press(task,work){
      calls.push([task.id,work]);
      set(state==='running'?'paused':'running');
      return state==='running'?'已开始专注':'已暂停专注';
    },
    async finish(){throw Error('unexpected');}
  };
  return {taskFocus,set,calls,listeners};
}

test('日历与首页快编在原任务上开始和暂停专注，不重建表单、不保存草稿，关闭即解除订阅',async t=>{
  for(const quick of [false,true]){
    const focus=dummyFocus();
    const f=fixture(t,true,false,quick?{kind:'edit',id}:undefined,day,undefined,focus);
    await tick();
    if(!quick){
      assert.equal(focus.listeners.size,0);
      await f.click('[data-event]');
    }
    assert.equal(focus.listeners.size,1);
    const button=f.get<HTMLButtonElement>('[data-task-focus]');
    const note=f.input('note');
    assert.equal(button.type,'button');
    assert.equal(button.getAttribute('aria-label'),'开始专注');
    f.change('date',tomorrow);f.change('note','草稿');
    const reads=f.stats.reads;
    button.focus();button.click();await tick();
    assert.equal(f.doc.activeElement,button);
    assert.equal(button.textContent,'暂停专注');
    assert.equal(f.get('[data-plan-focus-status]').textContent,'');
    button.dispatchEvent(new f.dom.window.MouseEvent('click',{bubbles:true,detail:2}));
    assert.deepEqual(focus.calls,[[id,workId]]);
    await f.click('[data-task-focus]');
    assert.equal(button.textContent,'继续专注');
    focus.set(undefined);
    assert.equal(button.textContent,'开始专注');
    assert.equal(f.get('[data-plan-focus-status]').textContent,'');
    assert.equal(f.input('note'),note);
    assert.equal(note.value,'草稿');assert.equal(f.input('date').value,tomorrow);
    assert.equal(f.stats.writes,0);assert.equal(f.stats.reads,reads);
    assert.equal(f.rows[0].done,false);
    f.escape();assert.equal(focus.listeners.size,0);
    f.panel.dispose();assert.equal(f.stats.refresh,0);
  }
});

test('待安排任务可直接专注且保留无计划，新增和已完成任务不显示专注',async t=>{
  const focus=dummyFocus();
  const f=fixture(t,true,false,undefined,day,undefined,focus);
  f.rows[0].done=true;await tick();
  await f.click('[data-event]');
  assert.equal(f.get('[data-task-focus]'),null);assert.equal(focus.listeners.size,0);
  await f.act('cancel');await f.act('new');
  assert.equal(f.get('[data-task-focus]'),null);assert.equal(focus.listeners.size,0);
  await f.act('cancel');await f.act('backlog');
  await f.click('.plan-tray [data-event]');await f.click('[data-task-focus]');
  assert.deepEqual(focus.calls,[[key(2),undefined]]);
  assert.equal(f.disk.state.items[key(2)],undefined);
  assert.equal(f.stats.writes,0);
  f.panel.dispose();assert.equal(focus.listeners.size,0);
});

test('重新核对分组后再专注，过期任务、迟到响应和多次按键不触发排期',async t=>{
  const focus=dummyFocus();
  let available=false;
  const f=fixture(t,true,false,{kind:'edit',id,group:{name:'读书',works:new Map([[workId,'读书会']])}},day,undefined,
    {taskFocus:focus.taskFocus,verifyGroupWork:async work=>work===workId&&available});
  await tick();f.change('note','还没保存');
  await f.click('[data-task-focus]');
  assert.equal(focus.calls.length,0);
  assert.match(f.get('[data-plan-focus-status]').textContent!,/项目已移组/);
  available=true;
  focus.taskFocus.press=async()=>{throw Error('任务或归属已变化，请刷新后重试。');};
  await f.click('[data-task-focus]');
  assert.match(f.get('[data-plan-focus-status]').textContent!,/任务或归属已变化/);
  assert.equal(f.input('note').value,'还没保存');
  let resolve!:(msg:string)=>void;
  let presses=0;
  focus.taskFocus.press=()=>{presses++;return new Promise(r=>{resolve=r;});};
  await f.click('[data-task-focus]');await f.click('[data-task-focus]');await f.act('save');
  assert.equal(presses,1);assert.equal(f.stats.writes,0);
  f.panel.dispose();
  resolve('已开始专注');await tick();
  assert.equal(f.stats.refresh,0);assert.equal(focus.listeners.size,0);
  assert.equal(f.get('[data-plan-focus-status]'),null);
});

test('日历切换专注提示原计时已暂停，完成后进入撤销提示时同步释放编辑器订阅',async t=>{
  const focus=dummyFocus();
  const f=fixture(t,true,false,{kind:'edit',id},day,undefined,focus);
  focus.taskFocus.press=async()=>{
    focus.set('running');
    return '已暂停上一轮计时，已开始专注，可在顶部番茄钟查看。';
  };
  await tick();await f.click('[data-task-focus]');
  assert.match(f.get('[data-plan-focus-status]').textContent!,/已暂停上一轮/);
  await f.act('toggle');
  assert.ok(f.get('[data-plan=undo]'));
  assert.equal(focus.listeners.size,0);
  await f.act('undo');
  assert.equal(f.stats.closed,1);
});

test('主页与日历的重复任务同样可以跳过、撤销，不会勾选原文或生成下一条任务',async t=>{
  for(const quick of [false,true]){
    const f=fixture(t,true,false,quick?{kind:'edit',id}:undefined,day);
    const base={...f.disk.state.items[id],deadline:'2028-03-01T17:30',repeat:'week-135' as const,reminder:'deadline-60' as const};
    f.disk.state.items[id]=base;
    await tick();
    if(!quick){
      assert.match(f.get('[data-event]').title,/每周一、三、五 · 截止前 1 小时提醒/);
      await f.click('[data-event]');
    }
    assert.equal(f.input('repeat').value,'week-custom');
    assert.equal(f.doc.querySelectorAll('[name=repeatWeekday]:checked').length,3);
    assert.match(f.get('[data-time-preview]').textContent!,/03-01 16:30.*03-01 周三/);
    assert.equal(f.get('[data-plan=skip-repeat]').textContent,'跳过本次');
    await f.act('skip-repeat');
    const next=f.disk.state.items[id];
    assert.equal(next.due,tomorrow+'T10:00');assert.equal(next.endTime,'11:00');
    assert.equal(next.lastAction,'skip');assert.equal(next.occurrence,1);assert.equal(next.deadline,'2028-03-02T17:30');
    assert.equal(f.stats.creates,0);assert.equal(f.stats.writes,1);assert.equal(f.rows[0].done,false);
    assert.match(f.get('.plan-bottom').textContent!,/已跳过本次，下次 2028-03-01 10:00/);
    await f.act('undo');assert.deepEqual(f.disk.state.items[id],base);
  }
});
test('日历中编辑草稿后操作本期不会丢失输入，改成自定义间隔时按需呈现并校验',async t=>{
  const f=fixture(t,true,false,{kind:'edit',id},day);
  const meta=f.disk.state.items[id];meta.repeat='weekly';meta.deadline='';
  await tick();f.change('note','讨论后再整理');
  for(const key of ['skip-repeat','toggle','unschedule']){
    await f.act(key);
    assert.match(f.get('.plan-error').textContent!,/请先保存/);assert.equal(f.input('note').value,'讨论后再整理');assert.equal(f.stats.writes,0);
  }
  f.change('repeat','after-custom');f.change('repeatInterval','366');await f.act('save');
  assert.equal(f.stats.writes,0);assert.equal(f.doc.activeElement,f.input('repeatInterval'));
  f.change('repeatInterval','12');f.change('reminder','plan-1440');
  assert.match(f.get('[data-time-preview]').textContent!,/02-28 10:00/);
  await f.act('save');assert.equal(f.disk.state.items[id].repeat,'after-12');
  assert.equal(f.disk.state.items[id].note,'讨论后再整理');assert.equal(f.disk.state.items[id].reminder,'plan-1440');
});

test('完整日历的标签只统计可查看的原文，跨月一次，筛选与读取失败不丢选项，恢复后重新核对',async t=>{
  const f=fixture(t);await tick();
  const field=()=>f.get<HTMLSelectElement>('[data-plan-category]');
  const label=(tag:string)=>field().querySelector('option[value="'+tag+'"]')!.textContent!;
  f.disk.state.items[id]={box,rootId,due:'2028-01-31',endDay:day,category:'阅读'};
  f.disk.state.items[key(2)]={box,rootId,due:day,category:'阅读'};
  f.rows[1].rootId=key(24);
  f.disk.state.items[key(3)]={box,rootId,due:day,category:'学习'};
  await f.act('refresh');
  assert.match(label('阅读'),/1 项任务/);assert.match(label('学习'),/0 项任务/);
  field().value='阅读';field().dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));await tick();
  assert.match(label('学习'),/待核对/);
  assert.deepEqual(f.queries.at(-1)?.ids,[id,key(2)]);
  const list=f.kernel.list;f.kernel.list=async()=>{throw Error('不可用');};
  await f.act('refresh');
  assert.equal(field().value,'阅读');assert.match(label('阅读'),/待核对/);
  f.kernel.list=list;f.rows[1].rootId=rootId;
  await f.act('refresh');
  assert.equal(field().value,'阅读');assert.match(label('阅读'),/2 项任务/);
  assert.equal(f.stats.writes,0);
});

test('月概览只计当月和当前分类，全天含已完成排在定时之前，翻月及读取失败不会残留旧数字',async t=>{
  const f=fixture(t);await tick();
  const overview=()=>f.get('[data-month-overview]');
  assert.match(overview().textContent!,/2 月共 1 项/);
  for(const n of [2,3,4,5]){
    const row={...f.rows[0],id:key(n),done:n===2||n===4};
    if(n===2)f.rows[1]=row;else f.rows.push(row);
    f.disk.state.items[row.id]={box,rootId,due:n===5?tomorrow:n===4?'2028-01-31':day,category:'读书'};
  }
  await f.act('refresh');
  assert.equal(f.queries.length,2);
  assert.equal(f.get('[data-list="'+day+'"]'),null);
  assert.deepEqual(Array.from(f.doc.querySelectorAll<HTMLElement>('[data-month-day="'+day+'"] [data-event]'),b=>b.dataset.event),[key(3),key(2),id]);
  assert.match(overview().textContent!,/2 月共 3 项.*已完成 1 项.*剩余 2 项/);
  const category=f.get<HTMLSelectElement>('[data-plan-category]');
  category.value='读书';
  category.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));await tick();
  assert.match(overview().textContent!,/2 月共 2 项.*已完成 1 项.*剩余 1 项/);
  await f.act('next');
  assert.match(overview().textContent!,/3 月共 1 项.*已完成 0 项/);
  await f.act('next');
  assert.match(overview().textContent!,/4 月暂无安排/);
  await f.act('prev');
  f.kernel.list=async()=>{throw Error('offline');};
  await f.act('refresh');
  assert.equal(overview().textContent,'');
  assert.match(f.get('.plan-board').textContent!,/暂时无法读取/);
});

test('首页项目任务可查看时间线，未保存编辑会阻止跳转，取消后重新进入只跳转一次',async t=>{
  const visits:string[][]=[];
  const f=fixture(t,true,false,{kind:'edit',id,openProjectTimeline:(...args)=>visits.push(args)},day);
  await tick();
  f.change('date',tomorrow);
  await f.act('timeline');
  assert.equal(visits.length,0);assert.match(f.get('.plan-error').textContent!,/保存/);
  assert.equal(f.stats.closed,0);
  await f.act('cancel');assert.equal(f.stats.writes,0);
  const next=fixture(t,true,false,{kind:'edit',id,openProjectTimeline:(...args)=>visits.push(args)},day);
  await tick();await next.act('timeline');
  assert.deepEqual(visits,[[workId,day]]);assert.equal(next.stats.closed,1);
  assert.equal(next.stats.writes,0);assert.equal(next.stats.refresh,0);
});

test('时间线不加载日历网格，只读所选项目任务，未安排时允许仅设置截止日期',async t=>{
  const f=fixture(t,true,false,{kind:'edit',id,timelineWorkId:workId},tomorrow);
  await tick();
  assert.equal(f.input('date').value,day); // always use the current value, not the click anchor
  assert.equal(f.queries.length,0);assert.equal(f.stats.reads,1);
  assert.equal(f.get('.plan-board,[data-plan=timeline]'),null);
  await f.act('unschedule');
  assert.equal(f.disk.state.items[id].due,undefined);
  assert.equal(f.disk.state.items[id].deadline,day+'T10:00');
  await f.act('cancel');
  const kept=structuredClone(f.disk.state);
  const edit=fixture(t,true,false,{kind:'edit',id,timelineWorkId:workId},tomorrow,undefined,{},kept);
  await tick();
  assert.equal(edit.input('date').value,'');
  assert.equal(edit.input('deadlineDay').value,day);
  assert.ok(edit.input('allDay').disabled);
  edit.change('deadlineDay',tomorrow);
  await edit.act('save');
  assert.equal(edit.stats.writes,1);
  assert.equal(edit.disk.state.items[id].deadline,tomorrow+'T10:00');
  assert.equal(edit.disk.state.items[id].due,undefined);
  assert.equal(edit.disk.state.items[id].workId,workId);
});

test('时间线项目已变化时，不能越过项目边界打开或保存任务',async t=>{
  const f=fixture(t,true,false,{kind:'edit',id,timelineWorkId:key(91)},day);
  await tick();
  assert.equal(f.get('.plan-editor'),null);
  assert.match(f.get('.plan-bottom').textContent!,/已变更/);
  const old=fixture(t,true,false,{kind:'edit',id,timelineWorkId:workId},day);
  await tick();
  old.disk.state.items[id].workId=key(91);
  old.change('date',tomorrow);
  await old.act('save');
  assert.equal(old.stats.writes,0);assert.match(old.get('.plan-error').textContent!,/原任务已变化/);
});

test('时间线快编按需读取本项目可选任务，保存后一次撤销同时恢复依赖、日期和后续任务',async t=>{
  const f=fixture(t,true,false,{kind:'edit',id,timelineWorkId:workId},day);
  const items=f.disk.state.items;
  items[id].deadline='';
  items[key(2)]={box,rootId,workId,due:tomorrow,deadline:''};
  for(const n of [3,4,5,6,7]){
    f.rows.push({...f.rows[0],id:key(n),done:n===5});
    items[key(n)]={box,rootId,workId:n===4?key(102):workId,due:tomorrow,deadline:''};
  }
  items[key(3)].dependsOn=[id];
  items[key(6)].repeat='weekly';
  items[key(7)].rootId=key(88);
  const before=structuredClone(items);
  await tick();
  const picker=f.get<HTMLDetailsElement>('.to-dependencies');
  assert.equal(picker.open,false);
  const n=f.queries.length;
  picker.open=true;
  await new Promise(r=>setTimeout(r,10));
  assert.equal(f.queries.length,n+1);
  assert.ok(f.queries[n].ids?.every(k=>k!==key(4)&&k!==key(7))); // scoped IDs only
  assert.equal(f.doc.querySelectorAll('[data-predecessor]').length,1);
  await f.click('[data-predecessor="'+key(2)+'"]');
  assert.match(picker.querySelector('summary')!.textContent!,/1 项/);
  await f.act('save');
  assert.equal(f.stats.writes,0);
  assert.equal(f.doc.querySelectorAll('[data-changes] > div').length,2);
  await f.click('[data-review=cancel]');
  assert.equal(f.stats.writes,0);
  assert.deepEqual(f.disk.state.items,before);
  assert.ok(f.get<HTMLInputElement>('[data-predecessor="'+key(2)+'"]').checked);
  await f.act('save');
  await f.click('[data-review=save]');
  assert.equal(f.stats.writes,1);
  const updated=f.disk.state.items;
  assert.deepEqual(updated[id].dependsOn,[key(2)]);
  assert.equal(updated[id].due,'2028-03-02T10:00');
  assert.equal(updated[key(3)].due,'2028-03-03');
  assert.match(f.get('.plan-bottom').textContent!,/顺延 2 项/);
  await f.act('undo');
  assert.deepEqual(f.disk.state.items,before);
  assert.equal(f.stats.writes,2);
});

test('仅设置前置任务也可撤销，标题不当作 HTML，关闭后忽略迟到的项目列表',async t=>{
  const f=fixture(t);
  f.disk.state.items[key(2)]={box,rootId,workId};
  f.rows[1].title='<img src=x> 备课';
  await tick();await f.click('[data-event]');
  const picker=f.get<HTMLDetailsElement>('.to-dependencies');
  picker.open=true;await new Promise(r=>setTimeout(r,10));
  assert.equal(picker.querySelector('img'),null);
  assert.match(picker.textContent!,/备课/);
  await f.click('[data-predecessor]');await f.act('save');
  assert.deepEqual(f.disk.state.items[id].dependsOn,[key(2)]);
  await f.act('undo');
  assert.equal(f.disk.state.items[id].dependsOn,undefined);
  await f.click('[data-event]');
  let finish!:(value:NativeTodo[])=>void;
  f.kernel.list=()=>new Promise(resolve=>{finish=resolve;});
  const pending=f.get<HTMLDetailsElement>('.to-dependencies');
  pending.open=true;await new Promise(r=>setTimeout(r,10));await f.act('cancel');
  finish(f.rows);await tick();
  assert.equal(pending.querySelector('[data-predecessor]'),null);
});

test('失效前置任务仍可取消关联，不读取已移出收集范围的标题',async t=>{
  const f=fixture(t,true,false,{kind:'edit',id,timelineWorkId:workId},day);
  f.disk.state.items[id].dependsOn=[key(2)];
  f.disk.state.items[key(2)]={box,rootId:key(102),workId};
  await tick();
  const picker=f.get<HTMLDetailsElement>('.to-dependencies');
  picker.open=true;await new Promise(r=>setTimeout(r,10));
  assert.match(picker.textContent!,/取消勾选/);
  assert.ok(!f.queries.some(q=>q.ids?.includes(key(2))));
  await f.click('[data-predecessor]');await f.act('save');
  assert.equal(f.disk.state.items[id].dependsOn,undefined);
});

test('项目依赖按页读取，查找不写入草稿，换页和搜索保留勾选',async t=>{
  const f=fixture(t,true,false,{kind:'edit',id,timelineWorkId:workId},day);
  for(let i=3;i<72;i++){
    const task={...f.rows[0],id:key(i+100),title:'前置任务 '+i};
    f.rows.push(task);
    f.disk.state.items[task.id]={box,rootId,workId,deadline:'',due:tomorrow};
  }
  await tick();
  const original=f.kernel.list.bind(f.kernel);
  f.kernel.list=async q=>(await original(q)).filter(r=>!q.search||r.title===q.search);
  const n=f.queries.length;
  const picker=f.get<HTMLDetailsElement>('.to-dependencies');
  picker.open=true;
  await new Promise(r=>setTimeout(r,10));
  const controls=f.get('[data-dependency-controls]');
  assert.ok(!controls.hidden);
  const search=f.get<HTMLInputElement>('[data-dependency-controls] input');
  search.value='前置任务 60';
  for(const type of ['input','change'])search.dispatchEvent(new f.dom.window.Event(type,{bubbles:true}));
  await f.click('[data-dependency-search]');
  assert.ok(!f.get('.plan-editor').hasAttribute('data-edited'));
  await f.click('[data-predecessor="'+key(160)+'"]');
  search.value='';
  await f.click('[data-dependency-search]');
  await f.click('[data-dependency-next]');
  assert.ok(f.get<HTMLInputElement>('[data-predecessor="'+key(160)+'"]').checked);
  assert.ok(f.doc.querySelectorAll('[data-predecessor]').length<=25);
  assert.ok(f.queries.slice(n).every(q=>q.ids&&q.ids.length<=24&&!q.scopes));
  await f.act('cancel');
  assert.equal(f.stats.writes,0);
});

test('日历的月、周、日视图提供独立日记入口，打开后不创建任务',async t=>{
  const opened:string[]=[];
  const dailyNotes={dates:async()=>new Set([day]),openExisting:async(date:string,current:()=>boolean)=>{
    assert.ok(current());opened.push(date);return true;
  }};
  const f=fixture(t,true,false,{kind:'browse',view:'month'},day,undefined,{dailyNotes});
  await tick();assert.ok(f.get('[data-daily-note]'));
  await f.click('[data-plan-view=week]');assert.ok(f.get('[data-daily-note]'));
  await f.click('[data-plan-view=day]');await f.click('[data-daily-note]');
  assert.deepEqual(opened,[day]);assert.equal(f.stats.creates,0);assert.equal(f.stats.closed,1);
});

test('月历另三项只展开当天，保留独立的笔记和当天新建入口',async t=>{
  const f=fixture(t,true,false,undefined,day,undefined,{dailyNotes:{
    dates:async()=>new Set([tomorrow]),openExisting:async()=>true
  }});
  await tick();
  for(let n=3;n<=7;n++){
    f.rows.push({...f.rows[0],id:key(n)});
    f.disk.state.items[key(n)]={box,rootId,due:tomorrow};
  }
  await f.act('refresh');
  const cell='[data-month-day="'+tomorrow+'"] ';
  assert.equal(f.doc.querySelectorAll(cell+'[data-event]').length,2);
  assert.equal(f.get(cell+'[data-list]').textContent,'另 3 项');
  assert.ok(f.get(cell+'[data-daily-note]'));
  const reads=f.stats.reads;
  await f.click(cell+'[data-list]');
  assert.equal(f.doc.querySelectorAll('.plan-list [data-event]').length,5);
  assert.equal(f.stats.reads,reads);
  const check='.plan-list [data-event="'+key(3)+'"] [data-event-check]';
  f.get(check).focus();await f.click(check);
  assert.equal(f.get(check).getAttribute('aria-checked'),'true');
  assert.equal(f.doc.activeElement,f.get(check));
  await f.click(check);
  assert.equal(f.get(check).getAttribute('aria-checked'),'false');
  assert.equal(f.input('title'),null);
  await f.act('cancel');await f.click(cell+'[data-quick]');
  assert.equal(f.input('date').value,tomorrow);
  assert.ok(f.input('allDay').checked);
  assert.equal(f.stats.writes,0);
});

test('月末拖到次月、日视图调整开始时间，预览与保存一致，截止和提醒不随排期移动，撤销还原',async t=>{
  const f=fixture(t);
  await tick();
  const original={box,rootId,due:day+'T09:17',endTime:'10:59',deadline:tomorrow+'T19:20',reminder:'deadline-15' as const};
  f.disk.state.items[id]=original;
  await f.act('refresh');
  async function drag(start:HTMLElement,end:HTMLElement,begin:number,finish:number,expected:string){
    f.doc.elementFromPoint=()=>end;
    function send(kind:string,y:number){
      const e=new f.dom.window.MouseEvent('pointer'+kind,{button:0,clientY:y,bubbles:true,cancelable:true});
      Object.defineProperty(e,'pointerId',{value:1});start.dispatchEvent(e);
    }
    const writes=f.stats.writes;
    send('down',begin);send('move',finish);
    assert.equal(f.stats.writes,writes);
    const preview=f.get('.plan-ghost').textContent!;
    assert.ok(preview.includes(expected),preview);
    assert.match(preview,/截止 .*19:20/);
    send('up',finish);await tick();
    assert.equal(f.stats.writes,writes+1);
  }
  await drag(f.get('[data-event]'),f.get('[data-month-day="'+tomorrow+'"]'),10,30,'计划 03/01 · 09:17–10:59');
  assert.deepEqual(f.disk.state.items[id],{...original,due:tomorrow+'T09:17'});
  await f.act('undo');
  assert.deepEqual(f.disk.state.items[id],original);
  await f.click('[data-plan-view=day]');
  const slot=f.get('[data-slot]');
  slot.getBoundingClientRect=()=>({top:0,height:1440} as DOMRect);
  await drag(f.get('[data-resize-start]'),slot,557,582,'计划 02/29 · 09:45–10:59');
  assert.deepEqual(f.disk.state.items[id],{...original,due:day+'T09:45'});
  await f.act('undo');
  assert.deepEqual(f.disk.state.items[id],original);
});

test('待安排中更改仅有截止的任务备注不会擅自排到今天，主动安排与撤销保留截止提醒',async t=>{
  const f=fixture(t);
  const task=key(2),item={box,rootId,deadline:day+'T20:00',reminder:'deadline-15' as const};
  f.disk.state.items[task]=item;
  await tick();await f.act('backlog');
  const entry='.plan-tray [data-event="'+task+'"]';
  assert.match(f.get(entry).textContent!,/截止 2028-02-29 20:00/);
  await f.click(entry);
  assert.equal(f.input('date').value,'');
  f.change('note','先核对截止时间');await f.act('save');
  const edited={...item,note:'先核对截止时间'};
  assert.deepEqual(f.disk.state.items[task],edited);
  await f.click(entry);f.change('date',tomorrow);await f.act('save');
  assert.deepEqual(f.disk.state.items[task],{...edited,due:tomorrow});
  await f.act('undo');assert.deepEqual(f.disk.state.items[task],edited);
});

test('拖长日程时预览跟随结束手柄，取消不改变原排期',async t=>{
  const f=fixture(t,true,false,{kind:'browse',view:'day'});
  await tick();
  const slot=f.get('[data-slot]'),handle=f.get('[data-resize]');
  slot.getBoundingClientRect=()=>({top:0,height:1440} as DOMRect);
  f.doc.elementFromPoint=()=>slot;
  const send=(type:string,y:number)=>{
    const e=new f.dom.window.MouseEvent('pointer'+type,{button:0,clientY:y,bubbles:true,cancelable:true});
    Object.defineProperty(e,'pointerId',{value:4});handle.dispatchEvent(e);
  };
  send('down',660);send('move',1390);
  assert.match(f.get('.plan-ghost').textContent!,/10:00–23:15/);
  assert.ok(f.get('.plan-ghost[data-bottom]'));
  f.escape();send('up',1390);await tick();
  assert.equal(f.stats.writes,0);
  assert.equal(f.get('.plan-ghost'),null);
});

test('任务侧栏忽略输入法和下拉已处理的 Esc，关闭后回入口',async t=>{
  const f=fixture(t,true,false,{kind:'edit',id,timelineWorkId:workId});await tick();
  const input=f.input('note');input.focus();
  const key=(composing=false)=>new f.dom.window.KeyboardEvent('keydown',{key:'Escape',isComposing:composing,bubbles:true,cancelable:true});
  input.dispatchEvent(key(true));assert.ok(f.get('.plan-editor'));
  const handled=key();handled.preventDefault();input.dispatchEvent(handled);assert.ok(f.get('.plan-editor'));
  const picker=f.get('select');const matches=picker.matches.bind(picker);
  picker.matches=s=>s===':open'||matches(s);
  picker.dispatchEvent(key());assert.ok(f.get('.plan-editor'));
  input.dispatchEvent(key());assert.equal(f.get('.plan-editor'),null);assert.equal(f.doc.activeElement?.id,'home');
});

test('月视图跨年色条从中段拖动及首尾拉伸，缩回一天和撤销都只改计划',async t=>{
  const f=fixture(t,true,false,undefined,'2027-12-31');await tick();
  const original={box,rootId,due:'2027-12-30',endDay:'2028-01-02',deadline:'2028-01-10',workId};
  f.disk.state.items[id]=original;
  await f.act('refresh');
  const cell=(date:string)=>'[data-month-day="'+date+'"]';
  const bar=f.get(cell(original.due)+' [data-span]');
  assert.equal(bar.style.getPropertyValue('--span'),'4');
  assert.equal(bar.dataset.projectColor,workId);
  assert.equal(f.get('[data-month-overview] span').textContent,'12 月共 1 项');
  const drag=async(selector:string,date:string)=>{
    const start=f.get(selector),end=f.get(cell(date));
    f.doc.elementFromPoint=()=>end;
    for(const [kind,x] of [['down',0],['move',30],['up',30]] as const){
      const e=new f.dom.window.MouseEvent('pointer'+kind,{button:0,clientX:x,bubbles:true,cancelable:true});
      Object.defineProperty(e,'pointerId',{value:1});start.dispatchEvent(e);
    }
    await tick();
  };
  await drag(cell('2027-12-31')+' [data-tail]','2028-01-01');
  assert.deepEqual(f.disk.state.items[id],{...original,due:'2027-12-31',endDay:'2028-01-03'});
  await f.act('undo');
  assert.deepEqual(f.disk.state.items[id],original);
  await drag('[data-trim-start]','2027-12-31');
  assert.deepEqual(f.disk.state.items[id],{...original,due:'2027-12-31'});
  await drag('[data-trim-end]','2027-12-31');
  assert.deepEqual(f.disk.state.items[id],{box,rootId,due:'2027-12-31',workId,deadline:original.deadline});
  await f.act('undo');
  assert.deepEqual(f.disk.state.items[id],{...original,due:'2027-12-31'});
});

test('周视图仅真实起止处允许拉伸，从中间全天条进入编辑可清除结束日期',async t=>{
  const f=fixture(t,true,false,{kind:'browse',view:'week'});await tick();
  const original={box,rootId,due:day+'T23:10',endDay:'2028-03-02',endTime:'04:00',deadline:'2028-03-08'};
  f.disk.state.items[id]=original;
  await f.act('refresh');
  assert.ok(f.get('[data-slot="'+day+'"] [data-resize-start]'));
  assert.ok(f.get('[data-slot="'+original.endDay+'"] [data-resize]'));
  assert.equal(f.doc.querySelectorAll('[data-resize-start],[data-resize]').length,2);
  await f.click('[data-allday="'+tomorrow+'"] [data-event]');
  assert.equal(f.input('date').value,day);
  assert.equal(f.input('endDay').value,original.endDay);
  f.change('start','01:00');f.change('endDay','');
  await f.act('save');
  assert.equal(f.disk.state.items[id].endDay,undefined);
  assert.equal(f.disk.state.items[id].deadline,original.deadline);
  await f.act('undo');
  assert.deepEqual(f.disk.state.items[id],original);
});

test('周视图拉伸至午夜保存为上一日 24:00，再打开编辑器与撤销均不多一天',async t=>{
  const f=fixture(t,true,false,{kind:'browse',view:'week'});await tick();
  const original={box,rootId,due:day+'T23:00',endDay:tomorrow,endTime:'01:00',deadline:'2028-03-08'};
  f.disk.state.items[id]=original;
  await f.act('refresh');
  const end=f.get('[data-slot="'+tomorrow+'"]'),start=f.get('[data-resize]');
  end.getBoundingClientRect=()=>({top:0,height:1440} as DOMRect);
  f.doc.elementFromPoint=()=>end;
  for(const [kind,y] of [['down',60],['move',0],['up',0]] as const){
    const e=new f.dom.window.MouseEvent('pointer'+kind,{button:0,clientY:y,bubbles:true,cancelable:true});
    Object.defineProperty(e,'pointerId',{value:1});start.dispatchEvent(e);
  }
  await tick();
  assert.deepEqual(f.disk.state.items[id],{box,rootId,due:day+'T23:00',endTime:'24:00',deadline:original.deadline});
  await f.click('[data-event]');
  assert.equal(f.input('date').value,day);
  assert.equal(f.input('endDay').value,'');
  await f.act('cancel');await f.act('undo');
  assert.deepEqual(f.disk.state.items[id],original);
});

test('首页和提醒编辑未排期任务不会带入今天，修改名称仅更新所选任务',async t=>{
  const key2=key(2);
  const f=fixture(t,true,false,{kind:'edit',id:key2,fromTask:true});
  const applied:string[]=[];
  f.kernel.prepareRename=async (row,title)=>async()=>{
    assert.equal(row.id,key2);
    applied.push(title);
    f.rows[1].title=title;
  };
  await tick();
  assert.equal(f.input('date').value,'');
  assert.equal(f.queries.length,0);
  assert.equal(f.get('.plan-board'),null);
  assert.equal(f.input('taskName').value,'没有日期');
  f.change('taskName','核对申请');
  await f.act('original');
  assert.equal(f.stats.opened,'');
  await f.act('save');
  assert.deepEqual(applied,['核对申请']);
  assert.equal(f.disk.state.items[key2]?.due,undefined);
  assert.equal(f.stats.creates,0);
  assert.equal(f.stats.refresh,1);
});

test('直接编辑不允许打开当前收集范围外的任务，标题中的字符不能生成标签',async t=>{
  const f=fixture(t,true,false,{kind:'edit',id,fromTask:true});
  f.kernel.prepareRename=async()=>async()=>{};
  f.rows[0].title='读书 "时间" <img> & 对照';
  await tick();
  assert.equal(f.input('taskName').value,f.rows[0].title);
  assert.equal(f.get('img'),null);
  await f.act('dismiss');
  assert.equal(f.stats.closed,1);
  assert.equal(f.stats.opened,'');
  const other=fixture(t,true,true,{kind:'edit',id,fromTask:true});
  await tick();
  assert.equal(other.get('.plan-editor'),null);
  assert.equal(other.stats.opened,'');
  assert.equal(other.stats.writes,0);
});

test('月历拉高复用已读取日程，不丢笔记或焦点，窄化后聚焦全部入口，切到周时释放观察器',async t=>{
  let height=280,resize=()=>{},stops=0;
  const f=fixture(t,true,false,undefined,day,undefined,{
    setup(doc){
      const win=doc.defaultView!;
      Object.defineProperty(win,'ResizeObserver',{value:class {
        constructor(fn:()=>void){resize=fn;}
        observe(board:HTMLElement){
          assert.ok(board.matches('.plan-board'));
          Object.defineProperty(board,'clientHeight',{configurable:true,get:()=>height});
          Object.defineProperty(board,'clientWidth',{configurable:true,value:1000});
        }
        disconnect(){stops++;}
      }});
    },
    dailyNotes:{dates:async()=>new Set([tomorrow]),openExisting:async()=>true}
  });
  await tick();
  for(let n=3;n<=7;n++){
    f.rows.push({...f.rows[0],id:key(n)});
    f.disk.state.items[key(n)]={box,rootId,due:tomorrow};
  }
  await f.act('refresh');
  const selector='[data-month-day="'+tomorrow+'"] ';
  const note=f.get(selector+'[data-daily-note]');
  assert.ok(note);
  const reads=f.stats.reads,queries=f.queries.length;
  f.get(selector+'[data-list]').focus();
  height=850;resize();
  const events=f.doc.querySelectorAll(selector+'[data-event]');
  assert.equal(events.length,5);
  assert.equal(f.get(selector+'[data-list]'),null);
  assert.equal(f.doc.activeElement,events[4].querySelector('[data-event-edit]'));
  height=860;resize();
  assert.equal(f.get(selector+'[data-event]'),events[0]);
  height=280;resize();
  assert.equal(f.doc.activeElement,f.get(selector+'[data-list]'));
  assert.equal(f.get(selector+'[data-daily-note]'),note);
  assert.equal(f.stats.reads,reads);assert.equal(f.queries.length,queries);
  await f.click('[data-plan-view=week]');
  assert.equal(stops,1);
  height=900;resize();
  assert.equal(f.get('.plan-month'),null);
  assert.equal(f.stats.writes,0);
});

test('编辑已有的收集箱任务可选项目，同时改时间和分类，只在保存时写入一次',async t=>{
  const calls:(string|undefined)[]=[];
  const f=fixture(t,true,false,undefined,day,async only=>{
    calls.push(only);
    return [{id:workId,title:'项目 <img>'},{id:key(23),title:'失效',unavailable:true}];
  });
  const meta=f.disk.state.items[id];
  delete meta.workId;meta.source=key(55);meta.note='原备注';
  await tick();await f.click('[data-event]');
  assert.deepEqual(calls,[]);
  await f.act('assign');
  assert.deepEqual(calls,[undefined]);
  assert.equal(f.input('work').value,'');
  assert.equal(f.get('img'),null);
  f.change('work',workId);await f.act('cancel');
  assert.equal(f.stats.writes,0);
  await f.click('[data-event]');await f.act('assign');
  f.change('work',workId);f.change('category','工作');f.change('start','11:00');
  await f.act('save');
  assert.equal(f.stats.writes,1);
  assert.deepEqual(f.disk.state.items[id],{...meta,workId,category:'工作',due:day+'T11:00',endTime:'12:00',deadline:day+'T10:00'});
  assert.deepEqual(calls,[undefined,undefined,workId]);
  assert.equal(f.stats.creates,0);
});

test('项目任务编辑切换归属后再移回收集箱，不覆盖未编辑字段或丢失任务来源',async t=>{
  const other=key(48);
  const f=fixture(t,true,false,undefined,day,async()=>[{id:workId,title:'项目甲'},{id:other,title:'项目乙'}]);
  const initial={...f.disk.state.items[id],category:'生活',source:key(44),note:'保留',projectOrder:{index:2}};
  f.disk.state.items[id]=structuredClone(initial);
  await tick();await f.click('[data-event]');await f.act('assign');
  assert.equal(f.input('work').value,workId);
  f.change('work',other);assert.ok(f.get('.to-dependencies').hidden);
  f.disk.state.items[id].note='另一窗口';
  await f.act('save');
  const {projectOrder,workId:prior,...rest}=initial;
  assert.deepEqual(f.disk.state.items[id],{...rest,workId:other,note:'另一窗口'});
  await f.click('[data-event]');await f.act('assign');
  assert.equal(f.input('work').value,other);f.change('work','');
  await f.act('save');
  assert.deepEqual(f.disk.state.items[id],{...rest,note:'另一窗口'});
  assert.equal(f.stats.writes,2);
});

test('归属变更和项目不可用都不能覆盖原任务或丢失输入',async t=>{
  const other=key(48);
  let removed=true;
  const f=fixture(t,true,false,undefined,day,async only=>only===other&&removed?[]:
    [{id:workId,title:'甲'},{id:other,title:'乙'}]);
  await tick();await f.click('[data-event]');await f.act('assign');
  f.change('work',other);f.change('note','未提交');
  await f.act('save');
  assert.match(f.get('.plan-error').textContent!,/项目/);
  assert.equal(f.input('note').value,'未提交');assert.equal(f.stats.writes,0);
  removed=false;f.disk.state.items[id].workId=key(49);
  await f.act('save');
  assert.equal(f.stats.writes,0);assert.equal(f.input('note').value,'未提交');
  assert.equal(f.disk.state.items[id].workId,key(49));
});

test('移回收集箱前确认双向依赖与关联，取消保留草稿，其他窗口改动后要求重新确认',async t=>{
  const f=fixture(t,true,false,undefined,day,async()=>[{id:workId,title:'项目甲'}]);
  f.disk.state.items[key(2)]={rootId,box,workId,related:[id],dependsOn:[id]};
  await tick();await f.click('[data-event]');await f.act('assign');
  f.change('work','');f.change('note','草稿');await f.act('save');
  assert.match(f.get('[data-move-warning]').textContent!,/1 条任务依赖和1 条普通关联/);
  await f.click('[data-move-cancel]');
  assert.equal(f.stats.writes,0);assert.equal(f.input('note').value,'草稿');
  await f.act('save');
  delete f.disk.state.items[key(2)].related;
  await f.click('[data-move-accept]');
  assert.equal(f.stats.writes,0);
  await f.act('save');await f.click('[data-move-accept]');
  assert.equal(f.disk.state.items[id].workId,undefined);
  assert.equal(f.disk.state.items[id].note,'草稿');
  assert.equal(f.disk.state.items[key(2)].dependsOn,undefined);
  assert.equal(f.stats.writes,1);
});

test('从项目时间线和分组任务直接转移时验证原归属，目标允许其他分组',async t=>{
  const other=key(23);
  const group={name:'工作',works:new Map([[workId,'甲']])};
  for(const intent of [{kind:'edit',id,timelineWorkId:workId},{kind:'edit',id,fromTask:true,group}] as const){
    const checks:string[]=[];
    const f=fixture(t,true,false,intent,day,async()=>[{id:workId,title:'甲'},{id:other,title:'乙'}],
      {verifyGroupWork:async owner=>{checks.push(owner);return owner===workId;}});
    await tick();await f.act('assign');
    assert.equal(f.input('work').value,workId);
    f.change('work',other);await f.act('save');
    assert.equal(f.stats.writes,1);
    assert.equal(f.disk.state.items[id].workId,other);
    assert.deepEqual(checks,'group' in intent?[workId]:[]);
    assert.equal(f.stats.closed,1);
  }
});

test('待安排任务只改归属时不写入建议日期',async t=>{
  const f=fixture(t,true,false,undefined,day,async()=>[{id:workId,title:'甲'}]);
  await tick();await f.act('backlog');await f.click('.plan-tray [data-event]');
  await f.act('assign');f.change('work',workId);await f.act('save');
  assert.deepEqual(f.disk.state.items[key(2)],{box,rootId,workId});
  assert.equal(f.stats.writes,1);
});

test('原项目暂不可用，查看归属并修改备注不会静默清除项目，仍可明确移回收集箱',async t=>{
  const f=fixture(t,true,false,undefined,day,async()=>[]);
  await tick();await f.click('[data-event]');await f.act('assign');
  assert.equal(f.input('work').value,workId);
  f.change('note','备注');await f.act('save');
  assert.equal(f.disk.state.items[id].workId,workId);
  await f.click('[data-event]');await f.act('assign');
  f.change('work','');await f.act('save');
  assert.equal(f.disk.state.items[id].workId,undefined);
  assert.equal(f.disk.state.items[id].note,'备注');
});

test('日历快速完成不启动拖动或编辑，可以撤销并从标题编辑',async t=>{
  const f=fixture(t);await tick();
  const check='[data-event-check]';
  const button=f.get(check);
  button.dispatchEvent(new f.dom.window.MouseEvent('pointerdown',{bubbles:true,button:0}));
  button.dispatchEvent(new f.dom.window.MouseEvent('pointermove',{bubbles:true,clientX:60}));
  assert.equal(f.get('[data-dragging]'),null);
  button.focus();await f.click(check);
  assert.equal(f.doc.activeElement,f.get(check));
  assert.equal(f.rows[0].done,true);
  assert.equal(f.get('.plan-editor'),null);
  assert.equal(f.get(check).getAttribute('aria-checked'),'true');
  await f.act('undo');assert.equal(f.rows[0].done,false);
  await f.click('[data-event-edit]');assert.ok(f.get('.plan-editor'));
});

test('日历完成父任务前列出子任务，取消不写入，明确全选后两级一起完成和撤销',async t=>{
  const f=fixture(t,true,false,{kind:'browse',view:'day'});await tick();
  f.rows[1].parentId=id;
  f.disk.state.items[key(2)]={box,rootId,workId};
  f.kernel.openChildren=async task=>task.id===id&&!f.rows[1].done?[key(2)]:[];
  const check='[data-event-check]';
  await f.click(check);
  assert.equal(f.get('.sac-task-review li').textContent,'没有日期');
  await f.click('.sac-task-review [data-pt=dismiss]');
  assert.equal(f.rows[0].done,false);assert.equal(f.stats.refresh,0);
  await f.click(check);
  assert.equal(f.get<HTMLButtonElement>('.sac-task-review [data-pt=confirm]').disabled,true);
  await f.click('.sac-task-review [data-all]');await f.click('.sac-task-review [data-pt=confirm]');
  assert.equal(f.rows[0].done,true);assert.equal(f.rows[1].done,true);
  await f.act('undo');
  assert.equal(f.rows[0].done,false);assert.equal(f.rows[1].done,false);
});

test('日历时段只预填计划时间，独立设置截止和标签后保留原日历条件及查看入口',async t=>{
  const f=fixture(t,true,false,{kind:'day',category:'筛选标签'},day);
  await tick();
  const before=f.panel.snapshot();
  const slot=f.get('[data-slot="'+day+'"]');
  slot.getBoundingClientRect=()=>new f.dom.window.DOMRect(0,0,150,1440);
  slot.dispatchEvent(new f.dom.window.MouseEvent('click',{bubbles:true,clientY:706}));await tick();
  const form=assertTaskCreation(f.doc);
  assert.equal(f.input('date').value,day);
  assert.equal(f.input('start').value,'11:45');
  assert.equal(f.input('end').value,'12:45');
  assert.equal(f.input('category').value,'');
  assert.equal(f.input('deadlineDay').value,'');
  f.change('deadlineDay',tomorrow);f.change('deadlineClock','17:25');
  f.input('title').value='讨论提纲';f.input('category').value='新标签';
  form.requestSubmit();form.requestSubmit();await tick();
  assert.equal(f.stats.creates,1);
  assert.deepEqual(f.disk.state.items[key(3)],{box,rootId,due:day+'T11:45',endTime:'12:45',
    deadline:tomorrow+'T17:25',category:'新标签'});
  assert.deepEqual(f.panel.snapshot(),before);
  assert.match(f.get('.plan-bottom').textContent!,/收集箱.*#新标签.*当前筛选未显示/);
  assert.equal(f.get('[data-view-task]').dataset.viewTask,key(3));
  await f.click('[data-view-task]');
  assert.equal(f.stats.opened,key(3));
  assert.equal(f.stats.creates,1);
});
