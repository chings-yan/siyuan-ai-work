import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {CalendarPanel} from '../src/work/calendar-panel.ts';
import type {PlanIntent} from '../src/work/calendar-schedule.ts';
import {TodoService,type TodoState} from '../src/todos/service.ts';
import {UnconfirmedAppend} from '../src/todos/inbox-id.ts';
import type {NativeTodo,TodoKernel,TodoQuery} from '../src/todos/types.ts';

const tick=()=>new Promise<void>(r=>setImmediate(r));
const day='2028-02-29',tomorrow='2028-03-01';
const key=(n:number)=>'20280229080000-'+String(n).padStart(7,'0');
const box=key(20),rootId=key(21),id=key(1),workId=key(22);
function fixture(t:TestContext,plan=true,first=false,intent?:PlanIntent,initialDay?:string,works?:ConstructorParameters<typeof CalendarPanel>[0]['works']){
  const dom=new JSDOM('<!doctype html><button id="home">日历</button>',{pretendToBeVisual:true});
  const doc=dom.window.document;
  const get=<T extends HTMLElement=HTMLElement>(s:string)=>doc.querySelector<T>(s)!;
  get('#home').focus();
  const stats={reads:0,writes:0,creates:0,refresh:0,history:0,closed:0,opened:''};
  const queries:TodoQuery[]=[];
  const disk:{state:TodoState}={state:{schema:1,items:{[id]:{box,rootId,due:day+'T10:00',endTime:'11:00',workId,important:true}},
    scopes:[],inbox:{id:rootId,title:'待办收集箱',box}}};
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
  const panel=new CalendarPanel({name:'test',doc,plan,intent,initialDay,works,now:()=>new Date(day+'T08:00'),todos:api,
    history:{async month(){stats.history++;return [];},async clearMonth(){}},
    usage:{enabled:true,setEnabled(){},stop(){}},addTask(){},async open(){},
    async openTask(id){stats.opened=id;},tasksChanged(){stats.refresh++;},closed(){stats.closed++;}});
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

test('直接排期不读活动，切回记录同步日期和时间段，关闭合并通知并恢复焦点',async t=>{
  const f=fixture(t);await tick();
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
  const f=fixture(t);await tick();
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
  f.escape();send('up',690);assert.equal(f.get('.plan-ghost'),null);
  send('down',615);send('move',690);hit=null;send('up',690);await tick();assert.equal(f.stats.writes,0);
  hit=b;send('down',615);send('move',690);send('move',705);send('up',705);await tick();
  assert.equal(f.stats.writes,1);assert.equal(f.disk.state.items[id].due,tomorrow+'T11:30');
  assert.equal(f.disk.state.items[id].endTime,'12:30');
});

test('只读记录与排期切换时丢弃迟到响应，不把旧任务画在新一周',async t=>{
  const f=fixture(t,false);await tick();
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
  f.change('start','15:15');
  await f.act('save');
  assert.equal(f.stats.history,0);assert.equal(f.queries.length,0);
  assert.equal(f.stats.creates,1);
  assert.equal(f.disk.state.items[key(3)].due,tomorrow+'T15:15');
  assert.equal(f.disk.state.items[key(3)].endTime,'16:15');
  assert.equal(f.stats.closed,1);assert.equal(f.stats.refresh,1);
  assert.equal(f.get('dialog'),null);assert.equal(f.doc.activeElement?.id,'home');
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
  assert.deepEqual(f.disk.state.items[id],{box,rootId,due:tomorrow+'T12:45',endTime:'13:45',workId,important:true});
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
  assert.equal(f.doc.querySelectorAll('[data-slot]').length,7);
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
  assert.deepEqual(f.disk.state.items[key(3)],{rootId,box,workId,due:day+'T09:00',endTime:'10:00',important:true,note:'归纳\n两个框架'});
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
  assert.match(f.get('.plan-error').textContent!,/工作区/);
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
  assert.equal(f.get('[data-plan-owner]').textContent,'归属 · 读书 <img>');
  assert.equal(f.get('[data-plan-owner] img'),null);
  assert.deepEqual(calls,[workId]);
  f.input('note').value='改好';await f.act('save');
  assert.equal(f.disk.state.items[id].workId,workId);
});
