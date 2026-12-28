import test from 'node:test';
import assert from 'node:assert/strict';
import {dayOffset,todayKey} from '../src/todos/date.ts';
import {isTodoPeriod,periodDate,periodLabels,periodWindow,type TodoPeriod} from '../src/todos/period.ts';
import {projectTodos,type TodoRequest} from '../src/todos/projection.ts';
import type {TodoMeta,TodoState} from '../src/todos/service.ts';
import {SiyuanTodoKernel} from '../src/todos/siyuan.ts';
import type {TodoQuery} from '../src/todos/types.ts';

test('日期筛选按本地周一到周日跨年，未来 7 天含今天和第 7 天',()=>{
  const lastWeek={start:'2026-12-28',end:'2027-01-03'};
  for(const today of ['2026-12-28','2026-12-31','2027-01-03']){
    assert.deepEqual(periodWindow('week',today),lastWeek);
    assert.deepEqual(periodWindow('nextWeek',today),{start:'2027-01-04',end:'2027-01-10'});
  }
  assert.deepEqual(periodWindow('week','2027-01-04'),{start:'2027-01-04',end:'2027-01-10'});
  assert.deepEqual(periodWindow('next7','2028-02-25'),{start:'2028-02-25',end:'2028-03-02'});
  const range=periodWindow('week',lastWeek.start);
  assert.equal(periodDate({due:'2026-12-28',deadline:'2027-01-03T23:59'},'week',range),'2026-12-28');
  assert.equal(periodDate({due:'2027-01-03T15:30',deadline:'2027-01-03T14:30'},'week',range),'2027-01-03T14:30');
  assert.equal(periodDate({due:'2026-12-27T23:59',deadline:'2027-01-03T23:59'},'week',range),'2027-01-03T23:59');
  assert.equal(periodDate({due:'2026-12-27T23:59',deadline:'2027-01-04T00:00'},'week',range),undefined);
  assert.equal(periodDate({deadline:'2027-01-01'},'week',range),'2027-01-01');
});

test('日期范围跨夏令时使用本地日期，不按每 24 小时推进',()=>{
  const before=process.env.TZ;
  try{
    process.env.TZ='America/New_York';
    assert.deepEqual(periodWindow('week','2027-03-14'),{start:'2027-03-08',end:'2027-03-14'});
    assert.deepEqual(periodWindow('nextWeek','2027-03-14'),{start:'2027-03-15',end:'2027-03-21'});
    assert.deepEqual(periodWindow('next7','2027-11-06'),{start:'2027-11-06',end:'2027-11-12'});
  }finally{
    if(before===undefined)delete process.env.TZ;else process.env.TZ=before;
  }
});

test('已逾期和计划已过互斥，区分旧记录共用截止与新记录仅设计划',()=>{
  const today='2027-01-01',past='2026-12-31T23:59';
  const overdue=periodWindow('overdue',today),missed=periodWindow('missed',today);
  assert.equal(periodDate({due:past},'overdue',overdue),past);
  assert.equal(periodDate({due:past},'missed',missed),undefined);
  for(const deadline of ['',today,today+'T00:00','2027-01-02']){
    assert.equal(periodDate({due:past,deadline},'overdue',overdue),undefined);
    assert.equal(periodDate({due:past,deadline},'missed',missed),past);
  }
  for(const due of [undefined,today,'2026-12-29']){
    assert.equal(periodDate({due,deadline:past},'overdue',overdue),past);
    assert.equal(periodDate({due,deadline:past},'missed',missed),undefined);
  }
  assert.equal(periodDate({due:today,deadline:''},'missed',missed),undefined);
});

const id=(n:number)=>'20270104120000-'+String(n).padStart(7,'0');
const box=id(20000),rootId=id(20001),workId=id(20002);
function fixture(){
  const state:TodoState={schema:1,inbox:{id:rootId,box,title:'收集箱'},scopes:[],items:{}};
  const queries:TodoQuery[]=[];
  const kernel=new SiyuanTodoKernel(async()=>{throw Error('不应扫描笔记本或读取正文');});
  const done=new Set<string>();
  kernel.list=async query=>{
    queries.push(query);
    assert.equal(query.scopes,undefined);
    assert.equal(query.done,false);
    assert.equal(query.limit,query.ids?.length);
    assert.ok(query.limit<=48);
    return query.ids!.filter(key=>!done.has(key)).reverse().map(key=>({
      id:key,rootId:state.items[key].rootId,box,title:'阅读',done:false,updated:''
    }));
  };
  const add=(n:number,meta:Partial<TodoMeta>)=>{state.items[id(n)]={rootId,box,...meta};};
  const read=(opts:Partial<TodoRequest>={},current?:()=>boolean)=>projectTodos(kernel,state,{view:'all',period:'next7',...opts},current);
  return {add,read,queries,done,state};
}

test('无效规则、过期来源、无匹配日期均不扩大查询范围',async()=>{
  const {add,read,queries}=fixture();
  add(1,{due:todayKey()});
  for(const key in periodLabels)assert.ok(isTodoPeriod(key));
  for(const bad of ['','later','toString','__proto__',null,[],false]){
    assert.equal(isTodoPeriod(bad),false);
    assert.deepEqual(await read({period:bad as TodoPeriod}),{rows:[]});
  }
  for(const view of ['today','unscheduled','done','later'] as const)assert.deepEqual(await read({view}),{rows:[]});
  for(const filter of [{day:todayKey()},{period:'nextWeek' as const},{source:'document:'+id(30000)},{source:'manual'}]){
    const page=await read(filter);
    assert.deepEqual(page.rows,[]);
    assert.equal(page.next,undefined);
  }
  assert.equal(queries.length,0);
});

test('相对日期与来源、分类、工作区分组、提醒、重复、搜索取交集，收集箱只看未分配任务',async()=>{
  const {add,read,queries}=fixture();
  const today=todayKey();
  const base:Partial<TodoMeta>={due:today,category:'阅读',workId,important:true,reminder:'plan',repeat:'daily'};
  add(1,base);
  add(2,{...base,workId:id(20003)});
  add(3,{...base,workId:undefined});
  add(4,{...base,important:false});
  add(5,{...base,reminder:undefined});
  add(6,{...base,repeat:undefined});
  add(7,{...base,category:'运动'});
  add(8,{...base,rootId:id(20004),manual:true});
  add(9,{...base,due:dayOffset(7,today)});
  const filter={category:'阅读',important:true,hasReminder:true,repeating:true,search:'阅读',source:'document:'+rootId};
  const group={name:'项目',works:new Map([[workId,'读书会']])};
  await read({...filter,group});
  await read({...filter,workId});
  await read({...filter,view:'inbox'});
  await read({...filter,group,source:'manual'});
  assert.deepEqual(queries.map(q=>q.ids),[[id(1)],[id(1)],[id(3)],[id(8)]]);
  assert.ok(queries.every(q=>q.search==='阅读'));
});

test('计划或截止先命中的时间决定顺序，同时命中仅展示一次，翻页不重不漏',async()=>{
  const {add,read,queries}=fixture();
  const today=todayKey();
  add(1,{due:dayOffset(-1,today),deadline:dayOffset(1,today)});
  add(2,{due:dayOffset(2,today),deadline:today+'T18:00'});
  add(3,{due:today+'T18:00',deadline:dayOffset(5,today),important:true});
  add(4,{deadline:today});
  add(5,{due:dayOffset(6,today)+'T23:59',deadline:''});
  add(6,{due:dayOffset(7,today),deadline:''});
  const results:string[]=[];
  let cursor:string|undefined;
  do{
    const page=await read({limit:2,cursor});
    results.push(...page.rows.map(t=>t.id));
    cursor=page.next;
  }while(cursor);
  assert.deepEqual(results,[4,3,2,1,5].map(id));
  assert.deepEqual(queries.flatMap(q=>q.ids),results);
});

test('同一日期与重要度的任务按思源块 ID 倒序，数字与字母跨页边界一致',async()=>{
  const {state,read}=fixture();
  const keys=['0000001','a000002','9000003','z000004'].map(s=>'20270104120000-'+s);
  for(const key of keys)state.items[key]={rootId,box,due:todayKey()};
  const first=await read({limit:2});
  const second=await read({limit:2,cursor:first.next});
  assert.deepEqual([...first.rows,...second.rows].map(t=>t.id),keys.sort().reverse());
  assert.equal(second.next,undefined);
});

test('一万项附加记录只按匹配 ID 分页，内核每次最多核对三批，切走后停止',async()=>{
  const {add,read,queries,done}=fixture();
  const today=todayKey(),outside=dayOffset(7,today);
  for(let i=1;i<=10000;i++)add(i,{due:i%2?outside:today,deadline:''});
  for(let n=10000;n>10000-2*48*3;n-=2)done.add(id(n));
  const first=await read();
  assert.deepEqual(first,{rows:[],next:id(10000-2*(48*3-1))});
  assert.equal(queries.length,3);
  assert.ok(queries.every(q=>q.limit===48&&q.ids!.every(k=>Number(k.slice(-1))%2===0)));
  const second=await read({cursor:first.next});
  assert.equal(second.rows.length,48);
  assert.equal(second.rows[0].id,id(10000-2*48*3));
  assert.equal(queries.length,4);
  assert.deepEqual(await read({},()=>false),{rows:[]});
  assert.equal(queries.length,4);
  assert.deepEqual(await read({},()=>queries.length===4),{rows:[]});
  assert.equal(queries.length,5);
});
