import {billingFixture} from './helpers/todo-billing.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {TodoDaily,type DailyPlan} from '../src/todos/daily.ts';
import {ReminderNotSent} from '../src/todos/hermes.ts';
import type {TodoService,TodoState} from '../src/todos/service.ts';
import type {NativeTodo} from '../src/todos/types.ts';
const key='a'.repeat(64);
const plan:DailyPlan={time:'08:30',channel:'both',target:{key,label:'测试房间',kind:'room'},model:{kind:'api',key,label:'测试模型',billing:'plan'}};
function fixture(deadline?:string,brief?:ConstructorParameters<typeof TodoDaily>[0]['brief']){
  const now=new Date(2026,11,27,8,20);
  const db=new Map<string,string>(),called:string[]=[],seen:string[]=[];
  const storage={getItem:(k:string)=>db.get(k)??null,setItem:(k:string,v:string)=>{db.set(k,v);},removeItem:(k:string)=>{db.delete(k);}};
  const id='20261226000000-abc1234';
  const row:NativeTodo={id,rootId:id,box:id,done:false,title:'复核合同里的待办',updated:'abc'};
  let enabled=true,failure:Error|undefined;
  const api={
    async read():Promise<TodoState>{called.push('read');return {schema:1,scopes:[],items:{[id]:{rootId:id,box:id,due:'2026-12-27',deadline,manual:true}}};},
    async page(){return {rows:enabled?[row]:[]};},
  } as unknown as TodoService;
  const make=()=>new TodoDaily({storage,key:'fixture',api,now:()=>new Date(now),
    local:text=>{called.push('local');seen.push(text);},
    brief:brief??(async(_root,_model,tasks)=>{called.push('ai');assert.deepEqual(Object.keys(tasks[0]).sort(),['due','title']);return '先复核合同。';}),
    send:async(_target,text)=>{called.push('send');seen.push(text);if(failure)throw failure;}});
  return {make,db,called,seen,now,off:()=>{enabled=false;},lost:(error=Error('lost receipt'))=>{failure=error;}};
}

test('未启用时不读取任务，跨窗口恢复同一天只调用一次，配置不留任务正文',async()=>{
  const f=fixture(),daily=f.make();
  await daily.check();assert.equal(f.called.length,0);
  daily.save(plan);
  assert.match(await daily.preview(),/^任务提醒 · 2026-12-27\n.*复核合同里的待办/);
  assert.deepEqual(f.called,['read']);f.called.length=0;
  f.now.setHours(9);
  await Promise.all([daily.check(),f.make().check()]);
  await f.make().check();
  for(const name of ['ai','local','send'])assert.equal(f.called.filter(t=>t===name).length,1);
  assert.ok(f.seen.every(s=>s.includes('任务提醒 · 2026-12-27\n')&&s.includes('复核合同里的待办')));
  assert.doesNotMatch(JSON.stringify([...f.db.values()]),/合同|abc1234/);
  daily.save(undefined);f.now.setDate(28);await daily.check();assert.equal(f.db.size,0);
});
test('历史提醒只转换固定状态文字，不改存储、不重新发送',async()=>{
  const f=fixture(),daily=f.make();
  f.now.setHours(9);
  for(const [status,expected] of [
    ['2026-12-27 · 没有到期或逾期的待办。','2026-12-27 · 没有到期或逾期的任务。'],
    ['2026-12-27 · 待办已变化，未转发。','2026-12-27 · 任务已变化，未转发。'],
    ['未识别的记录 · 待办已变化，未转发。','未识别的记录 · 待办已变化，未转发。'],
  ]){
    const raw=JSON.stringify({schema:1,plan,day:'2026-12-27',status});
    f.db.set('fixture',raw);
    assert.equal(daily.current().status,expected);
    await daily.check();
    assert.deepEqual(f.called,[]);
    assert.equal(f.db.get('fixture'),raw);
  }
});
test('已过设定时间次日起生效，丢失回执不重发，失效范围不再外送',async()=>{
  const f=fixture(),daily=f.make();
  f.now.setHours(10);daily.save({...plan,channel:'hermes'});await daily.check();
  assert.equal(f.called.length,0);
  f.lost();f.now.setDate(28);await daily.check();await f.make().check();
  assert.equal(f.called.filter(t=>t==='send').length,1);assert.ok(f.called.includes('local'));
  f.off();f.now.setDate(29);await daily.check();
  assert.equal(await daily.preview(),'今天没有计划、到期或逾期的任务。');
  assert.equal(daily.current().status,'2026-12-29 · 今天没有计划、到期或逾期的任务。');
  assert.equal(f.called.filter(t=>t==='send').length,1);
  assert.equal(f.called.filter(t=>t==='ai').length,1);
});
test('本地提醒不调用模型或 Hermes，损坏设置与缺少目标时禁止外发',async()=>{
  const f=fixture(),daily=f.make();
  assert.throws(()=>daily.save({...plan,target:undefined}));
  daily.save({time:'08:30',channel:'local'});f.now.setHours(9);await daily.check();
  assert.deepEqual(f.called,['read','local']);
  f.db.set('fixture','{"plan":{}}');await daily.check();
  assert.ok(!f.called.includes('send'));
});

test('当天先存已过时间再改为未来时间，只在新时间执行一次',async()=>{
  const f=fixture(),daily=f.make();
  f.now.setHours(12,0);
  daily.save({...plan,time:'09:00'});
  await daily.check();
  assert.deepEqual(f.called,[]);
  f.make().save({...plan,time:'13:00'});
  assert.match(daily.current().status!,/设定时间/);
  await daily.check();assert.deepEqual(f.called,[]);
  f.now.setHours(13,0);
  await Promise.all([daily.check(),f.make().check()]);
  assert.equal(f.called.filter(x=>x==='send').length,1);
  daily.save({...plan,time:'14:00'});
  f.now.setHours(14,0);await daily.check();
  assert.equal(f.called.filter(x=>x==='send').length,1);
});

test('已执行或回执不明后关闭再开启，清除用户设置，保留同日防重复记录',async()=>{
  for(const lost of [false,true]){
    const f=fixture(),daily=f.make();
    daily.save(plan);
    if(lost)f.lost();
    f.now.setHours(9);await daily.check();
    assert.equal(f.called.filter(x=>x==='send').length,1);
    daily.save();
    assert.deepEqual(f.make().current(),{});
    assert.doesNotMatch(JSON.stringify([...f.db.values()]),/合同|测试房间|测试模型|target|model|plan/);
    const next=f.make();
    next.save({...plan,time:'11:00'});
    f.now.setHours(12);await next.check();
    for(const part of ['ai','send'])assert.equal(f.called.filter(x=>x===part).length,1);
    f.now.setDate(28);await next.check();
    assert.equal(f.called.filter(x=>x==='send').length,2);
  }
});

test('旧版已有日期的记录保守视为已执行，旧版未执行的计划照常运行',async()=>{
  const f=fixture(),daily=f.make();
  f.db.set('fixture',JSON.stringify({schema:1,plan,day:'2026-12-27',status:'已保存，从明天开始提醒。'}));
  assert.deepEqual(daily.current().plan,plan);
  daily.save({...plan,time:'10:00'});
  f.now.setHours(12);await daily.check();
  assert.deepEqual(f.called,[]);
  f.db.set('fixture',JSON.stringify({schema:1,plan}));
  await daily.check();
  assert.equal(f.called.filter(x=>x==='send').length,1);
});

test('拒发显示可操作原因，未知回执不泄露错误内容，二者均不自动重发',async()=>{
  for(const [error,hint] of [[new ReminderNotSent('busy'),/正在处理其他请求/],[new ReminderNotSent('target'),/重新选择会话/],[Error('private'),/未确认/]] as const){
    const f=fixture(),daily=f.make();
    daily.save({...plan,channel:'hermes'});
    f.lost(error);
    f.now.setHours(10);
    await daily.check();
    await f.make().check();
    assert.equal(f.called.filter(x=>x==='send').length,1);
    assert.equal(f.called.filter(x=>x==='local').length,1);
    for(const notice of [f.seen.at(-1)!,daily.current().status!]){
      assert.match(notice,hint);
      assert.match(notice,/不会自动重发/);
      assert.doesNotMatch(notice,/private/);
    }
    assert.doesNotMatch(daily.current().status!,/复核合同/);
  }
});

test('今天的计划和截止合并一条，后天截止的事项今天只报计划，漏做的计划不报逾期',async()=>{
  const f=fixture('2026-12-29T12:00'),daily=f.make();
  assert.match(await daily.preview(),/今天计划/);
  f.now.setDate(28);
  assert.equal(await daily.preview(),'今天没有计划、到期或逾期的任务。');
  f.now.setDate(29);
  assert.match(await daily.preview(),/今天截止 12:00/);
  const sameDay=await fixture('2026-12-27T15:00').make().preview();
  assert.match(sameDay,/今天截止 15:00/);
  assert.equal(sameDay.split('复核合同').length,2);
});

test('每日提醒保留已确认的额度，不向旧版未确认的模型或 Hermes 发送，仍提供本地清单',async()=>{
  const f=fixture();
  const confirmed={...plan,model:{...plan.model!,billing:'plan' as const}};
  f.make().save(confirmed);
  assert.deepEqual(f.make().current().plan,confirmed);
  for(const legacy of [{kind:'api',key,label:'测试模型'},{kind:'api',key,label:'测试模型',billing:'corrupt'}]){
    f.db.set('fixture',JSON.stringify({schema:1,plan:{...plan,model:legacy}}));
    f.now.setHours(9);f.called.length=0;f.seen.length=0;
    await f.make().check();await f.make().check();
    assert.equal(f.called.filter(x=>x==='local').length,1);
    assert.ok(!f.called.includes('ai')&&!f.called.includes('send'));
    assert.match(f.seen[0],/重新选择/);assert.match(f.seen[0],/复核合同/);
    assert.equal(f.make().current().plan?.model?.label,'测试模型');
    f.now.setDate(28);await f.make().check();
    assert.equal(f.seen.filter(text=>text.includes('重新选择')).length,1);
  }
});

test('简报跨日恢复发现同一连接变按量，只提示重选一次，保留本机清单和防重记录',async t=>{
  const {state,assistant}=billingFixture(t,'20261226000000-abc1234');
  const f=fixture(undefined,(_root,choice,items,day,signal)=>assistant().brief(choice,items,day,signal));
  const [model]=await assistant().catalog('api',new AbortController().signal);
  f.make().save({...plan,model});state.billing='metered';
  for(const day of [27,28]){
    f.now.setDate(day);f.now.setHours(9);
    await f.make().check();await f.make().check();
  }
  assert.equal(state.catalogs,2);assert.deepEqual(state.requests,[]);
  assert.equal(f.seen.length,2);assert.ok(f.seen.every(s=>s.includes('复核合同')));
  assert.equal(f.seen.filter(s=>s.includes('重新选择')).length,1);
  assert.ok(!f.called.includes('send'));
  const [updated]=await assistant().catalog('api',new AbortController().signal);
  f.make().save({...plan,model:updated});await f.make().check();assert.deepEqual(state.requests,[]);
  f.now.setDate(29);await f.make().check();
  assert.deepEqual(state.requests,['/model-chat/turn']);assert.equal(f.called.filter(s=>s==='send').length,1);
});
