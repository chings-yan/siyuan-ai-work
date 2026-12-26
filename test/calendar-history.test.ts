import test from 'node:test';
import assert from 'node:assert/strict';
import {CalendarHistory, type CalendarActivity, type CalendarEntry} from '../src/work/calendar-history.ts';
import type {StoragePort} from '../src/work/store.ts';

const id=(i:number)=>'20261214120000-'+i.toString(36).padStart(7,'0');
const book:CalendarActivity={kind:'reading',sourceId:id(1),workspaceId:id(2),workId:id(3),title:'测试用书',material:'document'};
const doc:CalendarActivity={kind:'document',sourceId:id(1),title:'测试文档'};
const stamp=(day:number,hour=12)=>new Date(2026,11,day,hour).getTime();
const day='2026-12-14';
function fixture(){
  const files=new Map<string,unknown>(),reads:string[]=[],writes:string[]=[];
  const store:StoragePort={
    loadData:key=>{reads.push(key);return structuredClone(files.get(key));},
    saveData:(key,value)=>{writes.push(key);files.set(key,structuredClone(value));},
  };
  return {files,reads,writes,store};
}

test('日历按月延迟合并，记录时只复制标题和允许的导航元数据，读取不持有整月缓存',async()=>{
  const f=fixture();let now=stamp(14);
  const history=new CalendarHistory(f.store,()=>now);
  const route={...book,body:'不应写入的正文',selection:'当前选区',token:'不可存储',at:0,day:'2000-01-01',inputChars:500};
  Object.defineProperty(route,'text',{get(){throw Error('不应访问编辑器');}});
  for(let i=0;i<2000;i++){now++;history.record(route);}
  route.title='随后修改了传入对象';
  assert.deepEqual(f.reads,[]);assert.deepEqual(f.writes,[]);
  const items=await history.month('2026-12');
  assert.deepEqual(items,[{...book,at:now,day}]);
  assert.equal(f.reads.length,1);assert.equal(f.writes.length,1);
  assert.match(f.writes[0],/^[a-z0-9_-]+-2026-12$/);
  assert.deepEqual((f.files.get(f.writes[0]) as {items:CalendarEntry[]}).items,items);
  items[0].title='调用方修改了输出';
  assert.equal((await history.month('2026-12'))[0].title,book.title);
  assert.deepEqual(await history.month('2026-11'),[]);
  assert.equal(f.reads.length,3);assert.equal(f.writes.length,1);
  await history.dispose();
});

test('日历按本地日期、阅读工作区和来源去重，更新打开方式并累加输入及活动时间',async()=>{
  const f=fixture();let now=stamp(14);
  const history=new CalendarHistory(f.store,()=>now);
  const other={...book,workspaceId:id(9)};
  history.record(book);
  history.record(book,{day,inputChars:3,activeMs:900});
  history.record(other,{day,inputChars:4,activeMs:1500});
  now++;history.record(doc,{day,inputChars:5,activeMs:200});
  await history.flush();
  now++;history.record(book,{day,inputChars:6,activeMs:100.4});
  const updated={...book,title:'最新书名',material:'pdf' as const};
  now++;history.record(updated);
  const end=now;
  now=stamp(15,0);history.record(book);
  assert.deepEqual(await history.month('2026-12'),[
    {...book,day:'2026-12-15',at:now},
    {...updated,day,at:end,inputChars:9,activeMs:1000},
    {...doc,day,at:end-2,inputChars:5,activeMs:200},
    {...other,day,at:end-3,inputChars:4,activeMs:1500},
  ]);
  await history.dispose();
});

test('跨月统计落到指定本地日期，清空一个月不会扫描或改写另一个月',async()=>{
  const f=fixture(),midnight=new Date(2027,0,1).getTime();
  const h=new CalendarHistory(f.store,()=>midnight+600);
  h.record(doc,{day:'2026-12-31',inputChars:4,activeMs:1000});
  h.record(doc,{day:'2027-01-01',inputChars:0,activeMs:600});
  assert.deepEqual(await h.month('2026-12'),[{...doc,day:'2026-12-31',at:midnight-1,inputChars:4,activeMs:1000}]);
  assert.equal(f.reads.length,1);assert.equal(f.writes.length,1);
  await h.clearMonth('2026-12');
  assert.deepEqual(await h.month('2026-12'),[]);
  assert.deepEqual(await h.month('2027-01'),[{...doc,day:'2027-01-01',at:midnight+600,activeMs:600}]);
  await h.dispose();
});

test('同一存储并行刷盘不会用旧标题覆盖较新导航，也不会遗漏迟到的计数',async()=>{
  const f=fixture();
  const first=new CalendarHistory(f.store,()=>stamp(14,8));
  const later=new CalendarHistory(f.store,()=>stamp(14,12));
  const newest={...book,title:'新书名',material:'pdf' as const};
  later.record(newest,{day,inputChars:4,activeMs:9});
  first.record(book,{day,inputChars:5,activeMs:7});
  first.record(doc);
  await Promise.all([later.flush(),first.flush(),first.flush()]);
  assert.deepEqual(await later.month('2026-12'),[
    {...newest,at:stamp(14,12),day,inputChars:9,activeMs:16},
    {...doc,at:stamp(14,8),day},
  ]);
});

test('不同窗口在同一月份锁内读改写，慢写期间卸载等到所有已排队的增量完成',async t=>{
  const f=fixture(),locks:string[]=[];
  let unlock!:()=>void;
  const gate=new Promise<void>(resolve=>{unlock=resolve;});
  const navigatorBefore=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  let tail:Promise<unknown>=Promise.resolve();
  const request=(key:string,run:()=>Promise<unknown>)=>{locks.push(key);tail=tail.then(run);return tail;};
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{locks:{request}}});
  t.after(()=>{if(navigatorBefore)Object.defineProperty(globalThis,'navigator',navigatorBefore);else Reflect.deleteProperty(globalThis,'navigator');});
  const slow=new CalendarHistory({...f.store,async saveData(key,value){await gate;await f.store.saveData(key,value);}},()=>stamp(14));
  const other=new CalendarHistory({...f.store},()=>stamp(14,16));
  slow.record(book,{day,inputChars:4,activeMs:2});
  const write=slow.flush();
  await new Promise(resolve=>setImmediate(resolve));
  other.record(doc);
  const previous=other.flush();
  slow.record(book,{day,inputChars:1,activeMs:3});
  let done=false;
  const disposing=slow.dispose().then(()=>{done=true;});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(done,false);assert.equal(f.reads.length,1);
  unlock();await Promise.all([write,previous,disposing]);
  slow.record(doc);
  await slow.dispose();
  assert.equal(f.writes.length,3);
  assert.deepEqual(await other.month('2026-12'),[
    {...doc,at:stamp(14,16),day},
    {...book,at:stamp(14),day,inputChars:5,activeMs:5},
  ]);
  assert.equal(locks.length,4);assert.equal(new Set(locks).size,1);
});

test('清空移除待写数据并拦截其他窗口的过期批次，清空后的访问可以重新累计',async()=>{
  const f=fixture();let now=stamp(14);
  const first=new CalendarHistory(f.store,()=>now),other=new CalendarHistory(f.store,()=>now);
  first.record(book,{day,inputChars:50,activeMs:2});
  other.record(doc,{day,inputChars:30,activeMs:10});
  other.record(book);
  now++;
  await first.clearMonth('2026-12');
  assert.equal(f.writes.length,1);assert.doesNotMatch(JSON.stringify([...f.files.values()]),/测试用书|测试文档/);
  first.record(book);
  now++;
  other.record(doc,{day,inputChars:4,activeMs:1});
  await Promise.all([first.dispose(),other.dispose()]);
  const fresh=new CalendarHistory(f.store,()=>now);
  assert.deepEqual(await fresh.month('2026-12'),[
    {...doc,day,at:now,inputChars:4,activeMs:1},
    {...book,day,at:now-1},
  ]);
});

test('拒绝越界月份、恶意标识及不合法的日期和增量，限制标题和每月数量',async()=>{
  const f=fixture();let now=stamp(14);
  const h=new CalendarHistory(f.store,()=>now);
  for(const key of ['../2026-03','2026-1','2026-00','2026-13','2026-12/..','2026-12\n']){
    await assert.rejects(h.month(key));await assert.rejects(h.clearMonth(key));
  }
  for(const bad of [{sourceId:'../doc'},{workId:'not-a-work'},{workspaceId:'__proto__'},{kind:'other'},{material:'asset/path'}])
    h.record({...book,...bad} as CalendarActivity);
  for(const bad of [{day:'2026-02-29'},{day:'2026-12-15'},{inputChars:-1},{activeMs:Infinity},{activeMs:-3},{inputChars:0.5}])
    h.record(doc,{day,inputChars:1,activeMs:1,...bad});
  await h.flush();assert.deepEqual(f.reads,[]);assert.deepEqual(f.writes,[]);
  for(let i=0;i<520;i++){now++;h.record({...doc,sourceId:id(i),title:'标题'.repeat(200)+'\n正文'});}
  const rows=await h.month('2026-12');
  assert.equal(rows.length,512);
  assert.equal(rows[0].sourceId,id(519));assert.equal(rows[511].sourceId,id(8));
  assert.ok(rows.every(row=>row.title.length<=256&&!row.title.includes('正文')));
  assert.equal(f.writes.length,1);
});

test('坏月份或失败的写入不影响下一页，绝不覆盖未能核对的数据',async()=>{
  const f=fixture();let now=stamp(14);
  const h=new CalendarHistory(f.store,()=>now);
  h.record(book);await h.flush();
  const key=f.writes[0],original=f.files.get(key) as {items:CalendarEntry[]};
  for(const bad of [{...original,schema:2},{...original,other:true},...[
    {sourceId:'../x'},{day:'2026-12-11'},{workspaceId:'..'},{inputChars:-1},{text:'不应存储的正文'},
  ].map(patch=>({...original,items:[{...original.items[0],...patch}]}))]){
    f.files.set(key,bad);
    h.record(doc);
    await assert.rejects(h.month('2026-12'));
    assert.deepEqual(f.files.get(key),bad);
  }
  h.record(book);
  now=stamp(0);h.record(doc);
  await assert.rejects(h.flush());
  assert.deepEqual(await h.month('2026-11'),[{...doc,day:'2026-11-30',at:now}]);
  assert.equal(f.writes.length,2);
  const faulty=new CalendarHistory({...f.store,saveData:()=>{throw Error('offline');}},()=>now);
  faulty.record(book);
  await faulty.dispose();
  assert.deepEqual(await h.month('2026-11'),[{...doc,day:'2026-11-30',at:now}]);
});

test('自动保存只安排短暂的一次写入，随后无轮询，关闭会取消仍在等待的定时器',async t=>{
  const f=fixture();
  const history=new CalendarHistory(f.store,()=>stamp(14));
  const timers=new Set<()=>void>();
  const later=t.mock.method(globalThis,'setTimeout',(fn:()=>void)=>{timers.add(fn);return fn;});
  const cancel=t.mock.method(globalThis,'clearTimeout',(fn:()=>void)=>{timers.delete(fn);});
  try{
    history.record(doc);history.record(book);
    assert.equal(timers.size,1);
    for(const fn of timers){timers.delete(fn);fn();}
    await history.flush();
    assert.equal(f.writes.length,1);assert.equal(timers.size,0);
    history.record(book,{day,activeMs:100,inputChars:1});
    assert.equal(timers.size,1);
    await history.dispose();
    assert.equal(timers.size,0);assert.equal(f.writes.length,2);
  }finally{later.mock.restore();cancel.mock.restore();}
});

test('清除覆盖另一台设备写入的超前日期，仅保留等待锁时新增的活动',async()=>{
  const f=fixture();let now=stamp(14,10);
  const h=new CalendarHistory(f.store,()=>now);
  h.record(book,{day,inputChars:623,activeMs:60000});
  await h.flush();
  now=stamp(14,4);
  const clear=h.clearMonth('2026-12');
  // A different window completes its own visit before we get the storage lock.
  const key=f.writes[0];
  (f.files.get(key) as {items:CalendarEntry[]}).items.push({...doc,at:++now,day,inputChars:8});
  await clear;
  assert.deepEqual(await h.month('2026-12'),[{...doc,day,at:now,inputChars:8}]);
  await h.dispose();
});
