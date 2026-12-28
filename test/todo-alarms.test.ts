import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {TodoAlarms,alarmTime} from '../src/todos/alarms.ts';
import type {TodoState,TodoMeta} from '../src/todos/service.ts';
import type {NativeTodo,TodoQuery} from '../src/todos/types.ts';

const id='20261226000000-abc1234',box='20261225000000-abc1234',rootId='20261224000000-abc1234';
const sample:TodoMeta={rootId,box,due:'2026-12-27T08:45',deadline:'2026-12-27T17:00',reminder:'plan-15',manual:true};
function fixture(){
  const now=new Date('2026-12-27T08:20');
  const dom=new JSDOM('<body/>',{url:'https://app.test/',pretendToBeVisual:true});
  const win=dom.window as unknown as Window & typeof globalThis;
  const storage=win.localStorage;
  const items:TodoState['items']={[id]:{...sample}};
  const rows:Record<string,NativeTodo>={[id]:{id,box,rootId,done:false,title:'核对 <iframe>报价</iframe>',updated:'20261226000000'}};
  const calls:TodoQuery[]=[];
  const opened:string[]=[];
  const api={
    async read():Promise<TodoState>{return {schema:1,scopes:[],items:structuredClone(items)};},
    kernel:{async list(q:TodoQuery){
      calls.push(q);
      assert.ok(q.ids?.length&&!q.scopes);
      assert.ok(q.limit<=16);
      return q.ids.map(key=>rows[key]).filter(row=>row && !row.done);
    }}
  };
  const alarms:TodoAlarms[]=[];
  const make=(listen?:(fn:(event:CustomEvent)=>void)=>()=>void)=>{
    const a=new TodoAlarms({key:'test',storage,api,listen,now:()=>new Date(now),openBlock:async id=>{opened.push(id);}});
    alarms.push(a);
    a.start(win);
    return a;
  };
  return {now,win,storage,items,rows,api,make,calls,opened,
    dispose:()=>{alarms.forEach(a=>a.dispose());dom.window.close();},
    shown:()=>win.document.querySelectorAll('[data-todo-alarm]'),
    click:(attr:string)=>win.document.querySelector<HTMLButtonElement>('[data-alarm-'+attr+']')!.click()};
}
const settle=()=>new Promise(resolve=>setTimeout(resolve,0));

test('单项提醒按本地计划或截止计算，全天 9 点、跨午夜、无绑定就不触发',()=>{
  assert.equal(alarmTime(sample),Date.parse('2026-12-27T08:30'));
  assert.equal(alarmTime({...sample,due:'2026-12-27'}),Date.parse('2026-12-27T08:45'));
  assert.equal(alarmTime({...sample,reminder:'deadline'}),Date.parse('2026-12-27T17:00'));
  assert.equal(alarmTime({...sample,due:undefined,reminder:'deadline-15'}),Date.parse('2026-12-27T16:45'));
  assert.equal(alarmTime({...sample,deadline:'',reminder:'deadline'}),undefined);
  assert.equal(alarmTime({...sample,due:'2026-12-27T00:05'}),Date.parse('2026-12-26T23:50'));
  assert.equal(alarmTime({...sample,reminder:undefined}),undefined);
});

test('同一时刻多个窗口只提醒一次，文本安全，稍后提醒能在新实例恢复',async t=>{
  const f=fixture();t.after(f.dispose);
  const a=f.make(),b=f.make();
  await a.check();assert.equal(f.calls.length,0);
  f.now.setHours(8,30);
  await Promise.all([a.check(),b.check()]);
  assert.equal(f.shown().length,1);
  assert.equal(f.win.document.querySelector('iframe'),null);
  assert.match(f.shown()[0].textContent!,/<iframe>报价/);
  f.click('snooze');await settle();
  assert.equal(f.shown().length,0);
  assert.doesNotMatch(JSON.stringify(f.storage),/abc1234|报价|iframe/);
  a.dispose();b.dispose();
  const c=f.make();
  f.now.setMinutes(39);await c.check();assert.equal(f.shown().length,0);
  f.now.setMinutes(40);await c.check();assert.equal(f.shown().length,1);
  f.click('open');await settle();assert.deepEqual(f.opened,[id]);
  assert.equal(f.shown().length,0);
  await c.check();assert.equal(f.shown().length,0);
});

test('改期取消旧的稍后提醒，完成、删除、移出收集范围均不再提示',async t=>{
  const f=fixture();t.after(f.dispose);
  const a=f.make();
  f.now.setHours(9);await a.check();assert.equal(f.shown().length,1);
  f.click('snooze');await settle();
  f.items[id].due='2026-12-27T11:00';a.changed();
  f.now.setHours(9,10);await a.check();assert.equal(f.shown().length,0);
  f.now.setHours(10,45);await a.check();assert.equal(f.shown().length,1);
  f.rows[id].done=true;a.changed();await a.check();assert.equal(f.shown().length,0);
  f.items[id].due='2026-12-27T11:30';f.now.setHours(11,15);await a.check();assert.equal(f.shown().length,0);
  f.items[id].due='2026-12-27T11:40';delete f.rows[id];f.now.setHours(11,30);await a.check();assert.equal(f.shown().length,0);
  const n=f.calls.length;
  f.items[id].due='2026-12-27T11:41';delete f.items[id].manual;await a.check();
  assert.equal(f.calls.length,n);
});

test('本次提醒执行中改期、卸载和损坏的本地记录均不会继续弹出',async t=>{
  const f=fixture();t.after(f.dispose);
  const a=f.make();f.now.setHours(9);
  const list=f.api.kernel.list;
  f.api.kernel.list=async q=>{f.items[id].due='2026-12-27T17:00';return list(q);};
  await a.check();assert.equal(f.shown().length,0);
  f.now.setHours(18);
  f.api.kernel.list=async q=>{a.dispose();return list(q);};
  await a.check();assert.equal(f.shown().length,0);
  f.storage.setItem('test','{bad data');f.api.kernel.list=list;
  await f.make().check();assert.equal(f.shown().length,0);
  assert.equal(f.storage.getItem('test'),'{bad data');
});

test('无提醒时无轮询，休眠恢复补当天的提醒，关闭释放节点和监听',async t=>{
  const f=fixture();t.after(f.dispose);
  const a=f.make();
  f.items[id].reminder=undefined;
  let reads=0;const original=f.api.read;
  f.api.read=()=>{reads++;return original();};
  await a.check();assert.equal(reads,1);assert.equal(f.calls.length,0);
  a.changed({schema:1,scopes:[],items:f.items});
  assert.equal(f.storage.length,0);
  f.win.dispatchEvent(new f.win.Event('focus'));await settle();assert.equal(reads,1);
  f.items[id].reminder='plan-15';a.changed();await a.check();
  f.now.setHours(12);
  f.win.dispatchEvent(new f.win.Event('focus'));await settle();
  assert.equal(f.shown().length,1);
  a.dispose();assert.equal(f.shown().length,0);
  const before=reads;
  f.win.dispatchEvent(new f.win.Event('focus'));a.changed();await a.check();assert.equal(reads,before);
  f.now.setDate(28);await f.make().check();assert.equal(f.shown().length,0);
});

test('同一时刻多项只查到点的块，限制显示条目和请求大小',async t=>{
  const f=fixture();t.after(f.dispose);
  for(let i=1;i<60;i++){
    const k='20261226000000-'+String(i).padStart(7,'0');
    f.items[k]={...sample};f.rows[k]={...f.rows[id],id:k};
  }
  const a=f.make();f.now.setHours(12);
  await a.check();const n=f.shown().length;
  assert.ok(n>0&&n<=8);
  assert.equal(f.calls.length,1);
  f.click('dismiss');await a.check();assert.equal(f.shown().length,n);
  a.dispose();assert.equal(f.shown().length,0);
});

test('隐藏窗口不抢提醒，恢复后即使先于计划时间也会重新安排唤醒',async t=>{
  const f=fixture();t.after(f.dispose);
  const a=f.make();
  Object.defineProperty(f.win.document,'hidden',{value:true,configurable:true});
  f.now.setHours(9);
  await a.check();
  assert.equal(f.calls.length,0);
  f.items[id].due='2026-12-27T09:20';
  a.changed();
  Object.defineProperty(f.win.document,'hidden',{value:false,configurable:true});
  f.win.document.dispatchEvent(new f.win.Event('visibilitychange'));
  await new Promise(resolve=>setTimeout(resolve,170));
  f.now.setMinutes(5);
  f.win.dispatchEvent(new f.win.Event('pageshow'));
  await settle();
  assert.equal(f.shown().length,1);
});

test('固定截止提醒不随计划移动重复弹出，新的截止日期会重新触发',async t=>{
  const f=fixture();t.after(f.dispose);
  const a=f.make();
  f.items[id].reminder='deadline';f.now.setHours(17,0);await a.check();
  assert.equal(f.shown().length,1);
  f.click('dismiss');
  f.items[id].due='2026-12-27T14:00';await a.check();
  assert.equal(f.shown().length,0);
  f.items[id].deadline='2026-12-27T18:00';await a.check();
  f.now.setHours(18,0);await a.check();assert.equal(f.shown().length,1);
  f.items[id].reminder=undefined;
  a.changed({schema:1,scopes:[],items:f.items});await a.check();
  assert.equal(f.shown().length,0);
});

test('提前提醒跨午夜后补发，已有回执覆盖目标当天，随后写入其他任务时不重复弹出',async t=>{
  const f=fixture();t.after(f.dispose);
  f.items[id].due='2026-12-27T00:05';
  f.now.setHours(0,2);
  const a=f.make();
  await a.check();
  assert.equal(f.shown().length,1);
  assert.match(f.shown()[0].textContent!,/计划 12\/27 00:05/);
  f.click('dismiss');
  f.items[id].reminder='deadline-1440';
  f.items[id].deadline='2026-12-28T07:30';
  f.now.setHours(7,30);await a.check();
  assert.match(f.shown()[0].textContent!,/截止 12\/28 07:30/);
  f.click('dismiss');
  const other='20261225000000-abc1235';
  f.items[other]={...sample,due:'2026-12-28T09:00'};
  f.rows[other]={...f.rows[id],id:other,title:'第二项'};
  f.now.setDate(28);f.now.setHours(9,0);
  await a.check();
  assert.equal(f.shown().length,1);
  assert.match(f.shown()[0].textContent!,/第二项/);
  f.click('dismiss');
  a.dispose();await f.make().check();
  assert.equal(f.shown().length,0);
});

test('展开其他时间可选 30 分钟和 1 小时，跨午夜重启后只按选择提醒一次',async t=>{
  const f=fixture();t.after(f.dispose);
  f.items[id].due='2026-12-27T23:45';
  f.now.setHours(23,30);
  const a=f.make();await a.check();
  const card=f.shown()[0];
  const details=card.querySelector('details')!;
  assert.equal(details.open,false);
  f.click('more');assert.equal(details.open,true);
  const later=(n:number)=>f.shown()[0].querySelector<HTMLButtonElement>('[data-alarm-delay="'+n+'"]')!.click();
  later(30);await settle();
  assert.equal(f.shown().length,0);
  a.dispose();const b=f.make();f.now.setMinutes(59);
  await b.check();assert.equal(f.shown().length,0);
  f.now.setMinutes(60);await b.check();
  assert.equal(f.shown().length,1);
  f.click('more');later(60);await settle();
  f.now.setMinutes(59);await b.check();assert.equal(f.shown().length,0);
  f.now.setMinutes(60);await b.check();assert.equal(f.shown().length,1);
  f.click('dismiss');await b.check();assert.equal(f.shown().length,0);
  assert.doesNotMatch(JSON.stringify(f.storage),/abc1234|报价|iframe/);
});

test('完成或跳过后撤销不恢复过期的稍后提醒，未送达的未来提醒可正常触发',async t=>{
  const f=fixture();t.after(f.dispose);const a=f.make();
  f.now.setHours(8,30);await a.check();
  f.click('snooze');await settle();
  const original={...f.items[id]};
  f.items[id]={...sample,due:'2027-01-03T08:45',occurrence:1};
  a.changed({schema:1,items:f.items,scopes:[]});a.completed(id,original);
  f.items[id]=original;a.changed();
  f.now.setMinutes(40);await a.check();assert.equal(f.shown().length,0);
  f.items[id].due='2026-12-27T10:00';
  a.completed(id,f.items[id]);
  f.now.setHours(9,45);await a.check();
  assert.equal(f.shown().length,1);
  a.completed(id,f.items[id]);
  assert.equal(f.shown().length,0);
});

test('原生文档监听仅随提醒卡存在，忽略无关修改，同一轮变更合并，改期立即移除',async t=>{
  const f=fixture();t.after(f.dispose);
  const hooks=new Set<(event:CustomEvent)=>void>();
  const emit=(ids:string[],roots:string[]=[])=>{
    const detail={cmd:'transactions',data:[{doOperations:ids.map(id=>({id}))}],context:{rootIDs:roots}};
    for(const h of hooks)h(new f.win.CustomEvent('ws-main',{detail}));
  };
  const a=f.make(h=>{hooks.add(h);return ()=>hooks.delete(h);});
  await a.check();assert.equal(hooks.size,0);
  f.now.setHours(8,30);await a.check();assert.equal(hooks.size,1);
  emit(['其他块'],['其他文档']);
  await new Promise(resolve=>setTimeout(resolve,390));
  assert.equal(f.calls.length,1);
  f.rows[id].title='修改后的标题';
  for(let i=0;i<30;i++)emit([],[rootId]);
  await new Promise(resolve=>setTimeout(resolve,390));
  assert.equal(f.calls.length,2);assert.match(f.shown()[0].textContent!,/修改后的标题/);
  f.rows[id].done=true;emit([id]);
  await new Promise(resolve=>setTimeout(resolve,390));
  assert.equal(f.shown().length,0);assert.equal(hooks.size,0);
  f.rows[id].done=false;f.items[id].reminder='plan';
  f.now.setHours(8,45);await a.check();assert.equal(hooks.size,1);
  f.items[id].due='2026-12-27T10:00';a.changed({schema:1,items:f.items,scopes:[]});
  assert.equal(f.shown().length,0);assert.equal(hooks.size,0);
  f.now.setHours(10,0);await a.check();assert.equal(hooks.size,1);
  a.dispose();assert.equal(hooks.size,0);
});

test('并发唤醒共用查询，切换到后台使未完成的请求失效，不抢其他窗口的提醒',async t=>{
  const f=fixture();t.after(f.dispose);
  const a=f.make();
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>release=resolve);
  const list=f.api.kernel.list;
  f.api.kernel.list=async query=>{const rows=await list(query);await gate;return rows;};
  f.now.setHours(9);
  const work=Promise.all(Array.from({length:25},()=>a.check()));
  await settle();assert.equal(f.calls.length,1);
  Object.defineProperty(f.win.document,'hidden',{value:true,configurable:true});
  f.win.document.dispatchEvent(new f.win.Event('visibilitychange'));
  release();await work;assert.equal(f.shown().length,0);assert.equal(f.storage.length,0);
  Object.defineProperty(f.win.document,'hidden',{value:false,configurable:true});
  f.win.document.dispatchEvent(new f.win.Event('visibilitychange'));
  await settle();assert.equal(f.shown().length,1);
  assert.equal(f.calls.length,2);
});

test('后台释放原生监听，返回时重新核对卡片，双击任务只打开一次',async t=>{
  const f=fixture();t.after(f.dispose);
  const hooks=new Set<(event:CustomEvent)=>void>();
  const a=f.make(h=>{hooks.add(h);return ()=>hooks.delete(h);});
  const hide=(hidden:boolean)=>{
    Object.defineProperty(f.win.document,'hidden',{value:hidden,configurable:true});
    f.win.document.dispatchEvent(new f.win.Event('visibilitychange'));
  };
  f.now.setHours(8,30);await a.check();
  assert.equal(hooks.size,1);
  hide(true);assert.equal(hooks.size,0);
  f.rows[id].title='修改标题';hide(false);await settle();
  assert.equal(hooks.size,1);assert.match(f.shown()[0].textContent!,/修改标题/);
  f.click('open');f.click('open');await settle();
  assert.deepEqual(f.opened,[id]);assert.equal(hooks.size,0);
});

test('一万条本地任务中，同一窗口并发唤醒只核对到点的任务，常规历史不进入内核查询',async t=>{
  const f=fixture();t.after(f.dispose);
  for(let n=1;n<10000;n++){
    const key='20261226000000-'+String(n).padStart(7,'0');
    f.items[key]={box,rootId,manual:true,due:n%2?'2025-01-01':'2027-01-01',reminder:n%3?'plan-60':undefined};
  }
  const a=f.make();f.now.setHours(8,30);
  let reads=0;
  const read=f.api.read;
  f.api.read=async()=>{reads++;return read();};
  await Promise.all(Array.from({length:20},()=>a.check()));
  assert.equal(reads,2);assert.equal(f.calls.length,1);assert.deepEqual(f.calls[0].ids,[id]);
  assert.equal(f.shown().length,1);assert.equal(Object.keys(JSON.parse(f.storage.getItem('test')!).receipts).length,1);
});
