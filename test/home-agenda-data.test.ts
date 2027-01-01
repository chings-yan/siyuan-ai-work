import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readAgenda} from '../src/work/home-agenda-data.ts';
import type {TodoState} from '../src/todos/service.ts';
import type {NativeTodo,TodoKernel,TodoQuery} from '../src/todos/types.ts';

const start='2028-02-28',end='2028-03-05',current=()=>true;
function fixture(){
  const state:TodoState={schema:1,scopes:[{kind:'document',id:'doc',title:'项目'}],items:{}};
  const tasks=new Map<string,NativeTodo>();
  const queries:TodoQuery[]=[];
  function add(id:string,due?:string,done=false,rootId='doc'){
    state.items[id]={rootId,box:'box',due};
    tasks.set(id,{id,title:id,box:'box',rootId,done,updated:'1'});
  }
  const kernel={list:async(q:TodoQuery)=>{
    queries.push(q);return q.ids!.map(id=>tasks.get(id)!).filter(Boolean);
  }} as TodoKernel;
  const service={kernel,read:async()=>state};
  return {service,state,tasks,queries,add};
}

test('主页日程只读取本周范围内的有效待办，保留手动收集项和原排期',async()=>{
  const f=fixture();
  f.add('早','2028-02-27');f.add('晚','2028-03-06');f.add('未排期');
  f.add('未收集',start,false,'other');
  assert.equal((await readAgenda(f.service,start,end,current)).size,0);
  assert.equal(f.queries.length,0);
  f.add('起始日',start);f.add('已移走',start);f.tasks.get('已移走')!.rootId='other';
  f.add('已删除',end);f.tasks.delete('已删除');
  f.add('已收集',end+'T23:10',true,'other');
  Object.assign(f.state.items['已收集'],{manual:true,endTime:'24:00',workId:'project'});
  const days=await readAgenda(f.service,start,end,current);
  assert.deepEqual(f.queries,[{ids:['起始日','已移走','已删除','已收集'],limit:4}]);
  assert.deepEqual([...days.keys()],[start,end]);
  assert.equal(days.get(start)!.total,1);
  const {rows,total,done}=days.get(end)!;
  assert.deepEqual([total,done],[1,1]);
  assert.deepEqual(rows[0].slot,{day:end,start:1390,end:1440});
  assert.equal(rows[0].meta?.workId,'project');
});

test('每天最多保留三项，优先未完成、全天、较早和同时间的重要待办，跨批次完整计数',async()=>{
  const f=fixture();
  for(let i=0;i<260;i++)f.add('已完成'+i,start,true);
  f.add('下午',start+'T14:00');f.add('上午',start+'T09:30');
  f.add('全天',start);f.add('中午',start+'T12:00');f.add('重要',start+'T09:30');
  f.state.items['重要'].important=true;
  f.add('结束日晚',end+'T19:00',true);f.add('结束日早',end+'T08:00',true);f.add('结束日',end+'T20:00');
  const days=await readAgenda(f.service,start,end,current);
  assert.deepEqual(f.queries.map(q=>q.limit),[128,128,12]);
  const {rows,total,done}=days.get(start)!;
  assert.deepEqual([total,done],[265,260]);
  assert.deepEqual(rows.map(r=>r.task.id),['全天','重要','上午']);
  assert.deepEqual(days.get(end)!.rows.map(r=>r.task.id),['结束日','结束日早','结束日晚']);
});

test('离开主页后停止读取并丢弃部分结果，读取失败不伪装成空日程',async()=>{
  const f=fixture();
  for(let i=0;i<300;i++)f.add('待办'+i,start);
  const days=await readAgenda(f.service,start,end,()=>f.queries.length<2);
  assert.equal(days.size,0);assert.equal(f.queries.length,2);
  f.service.kernel.list=async()=>{throw Error('内核暂不可用');};
  await assert.rejects(readAgenda(f.service,start,end,current),/内核暂不可用/);
  f.service.read=async()=>{throw Error('设置暂不可用');};
  assert.equal((await readAgenda(f.service,start,end,()=>false)).size,0);
  await assert.rejects(readAgenda(f.service,start,end,current),/设置暂不可用/);
});

test('日周日程先集中全天，定时按当日开始时刻排列，已完成和跨日不打断两个分区',async()=>{
  const f=fixture();
  f.add('全天已完成',start,true);
  f.add('下午',start+'T14:00');
  f.add('全天未完成',start);
  f.add('午夜',start+'T00:00');
  f.add('上午已完成',start+'T08:00',true);
  f.add('跨夜',start+'T21:00');
  Object.assign(f.state.items['跨夜'],{endDay:'2028-03-01',endTime:'06:00'});
  f.add('次日早','2028-02-29T08:00');
  f.add('末日早','2028-03-01T07:00');
  for(const view of ['day','week'] as const){
    const days=await readAgenda(f.service,start,end,current,undefined,undefined,undefined,8,view);
    const ids=(date:string)=>days.get(date)!.rows.map(r=>r.task.id);
    assert.deepEqual(ids(start),['全天未完成','全天已完成','午夜','上午已完成','下午','跨夜']);
    assert.deepEqual(ids('2028-02-29'),['跨夜','次日早']);
    assert.deepEqual(ids('2028-03-01'),['跨夜','末日早']);
  }
});

test('周预览保留两组的入口，全天任务再多也能看到第一场定时安排',async()=>{
  const f=fixture();
  for(let n=0;n<80;n++)f.add('全天'+n,start);
  f.add('早',start+'T10:20');
  const day=(await readAgenda(f.service,start,end,current,undefined,undefined,undefined,3,'week')).get(start)!;
  assert.equal(day.total,81);
  assert.equal(day.rows.length,3);
  assert.equal(day.rows.at(-1)!.task.id,'早');
});

test('日程标签在项目和日期交集内计数，跨周区间只计一次，筛选前计数不增加正文查询',async()=>{
  const f=fixture();
  f.add('跨周','2028-02-27');f.add('另一标签',end);f.add('外组',start);f.add('下周','2028-03-06');
  for(const [id,m] of Object.entries(f.state.items)){
    m.workId=id==='外组'?'b':'a';m.category=id==='另一标签'?'学习':'工作';
  }
  f.state.items['跨周'].endDay='2028-03-06';
  let counts:ReadonlyMap<string,number|null>|null|undefined;
  const group={name:'项目',workId:'a',works:new Map([['a','甲']])};
  await readAgenda(f.service,start,end,current,undefined,(_,n)=>counts=n,group);
  assert.equal(counts?.get('工作'),1);assert.equal(counts?.get('学习'),1);
  f.queries.length=0;
  const days=await readAgenda(f.service,start,end,current,'工作',(_,n)=>counts=n,group);
  assert.equal(days.size,7);assert.equal(counts?.get('工作'),1);assert.equal(counts?.get('学习'),null);
  assert.deepEqual(f.queries.map(q=>q.ids),[['跨周']]);
  assert.equal(days.get(start)?.rows[0].implicitProject,true);
});

test('日历标签只计同文档同笔记本的原任务，跨日和返回重复行也只算一次',async()=>{
  const f=fixture();
  for(const id of ['跨月','已删','移走','换本','完成','无标签'])f.add(id,start,id==='完成');
  for(const [id,m] of Object.entries(f.state.items))if(id!=='无标签')m.category='阅读';
  f.state.items['跨月'].endDay=end;
  f.tasks.delete('已删');f.tasks.get('移走')!.rootId='other';f.tasks.get('换本')!.box='other';
  const snapshot=structuredClone(f.state),list=f.service.kernel.list;
  f.service.kernel.list=async q=>[...await list(q),f.tasks.get('跨月')!];
  let counts:ReadonlyMap<string,number|null>|null|undefined;
  const days=await readAgenda(f.service,start,end,current,undefined,(_,n)=>counts=n);
  assert.equal(counts?.get('阅读'),2);assert.equal(counts?.get(''),1);
  assert.equal(days.get(start)?.total,3);assert.equal(days.get(end)?.total,1);
  assert.deepEqual(f.queries.map(q=>q.limit),[6]);assert.deepEqual(f.state,snapshot);
});
