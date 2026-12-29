import test from 'node:test';
import assert from 'node:assert/strict';
import {todayKey,dayOffset} from '../src/todos/date.ts';
import {LANES,readLanes,taskLane,type Lane} from '../src/todos/lanes.ts';
import {projectTodos,within,type TodoFilter,type TodoPage} from '../src/todos/projection.ts';
import {SiyuanTodoKernel} from '../src/todos/siyuan.ts';
import type {TodoMeta,TodoState} from '../src/todos/service.ts';
import type {NativeTodo,TodoQuery} from '../src/todos/types.ts';

const id=(n:number)=>'20270104120000-'+String(n).padStart(7,'0');
const rootId=id(10001),box=id(10002),workId=id(10003);
const today=todayKey(),future=dayOffset(1,today),past=dayOffset(-2,today);
function fixture(){
  const state:TodoState={schema:1,inbox:{id:rootId,title:'收集箱',box},scopes:[],items:{}};
  const rows:NativeTodo[]=[];
  const calls:TodoQuery[]=[];
  const kernel=new SiyuanTodoKernel(async()=>{throw Error('分区只能按收集范围分页读取任务');});
  kernel.list=async q=>{
    calls.push(q);
    const {ids,scopes,cursor,limit,done,search}=q;
    assert.ok(ids?.length||scopes?.length);
    return rows.filter(t=>(ids?.includes(t.id)||within(scopes??[],t))&&
      (!cursor||t.id<cursor)&&t.done===done&&(!search||t.title.includes(search)))
      .sort((a,b)=>a.id<b.id?1:-1).slice(0,limit);
  };
  function add(n:number,meta?:Partial<TodoMeta>,done=false,title='阅读'){
    if(meta)state.items[id(n)]={rootId,box,...meta};
    const task={id:id(n),rootId:meta?.rootId??rootId,box,title,done,updated:''};
    rows.push(task);
    return task;
  }
  const read=(filter:TodoFilter & {search?:string}={},cursors:Partial<Record<Lane,string>>={},current=()=>true)=>
    readLanes(kernel,state,filter,cursors,current);
  return {state,kernel,calls,add,read};
}
const keys=(page:TodoPage)=>page.rows.map(row=>row.id);

test('按计划日互斥分区，保留已过计划，无计划即使有截止日期也归待安排，列表仍按原规则匹配',async()=>{
  const {state,kernel,add,read}=fixture();
  add(1);
  add(2,{deadline:past});
  add(3,{due:past,deadline:''});
  add(4,{due:today+'T23:59',deadline:future});
  add(5,{due:future,deadline:today});
  add(6,{due:today},true);
  add(7,undefined,true);
  const pages=await read();
  assert.deepEqual(LANES.map(l=>keys(pages[l])),[[2,1],[3,4],[5],[7,6]].map(ns=>ns.map(id)));
  for(const lane of LANES)for(const task of pages[lane].rows)
    assert.equal(taskLane(task,state.items[task.id],today),lane);
  assert.deepEqual(keys(await projectTodos(kernel,state,{view:'today'})),[2,5,4].map(id));
  assert.deepEqual(keys(await projectTodos(kernel,state,{view:'later'})),[5,4].map(id));
});

test('分区同时遵守收集来源、项目分组、提醒、重复、星标、分类和检索，未分类可包含原生任务',async()=>{
  const {state,add,read,calls}=fixture();
  const meta:Partial<TodoMeta>={workId,reminder:'plan',repeat:'daily',due:today,important:true,category:'工作'};
  add(1,meta);
  add(2,{...meta,due:future});
  add(3,{...meta,reminder:'deadline',due:undefined,deadline:today});
  add(4,meta,true);
  add(5,{...meta,workId:undefined});
  add(6,{...meta,reminder:undefined});
  add(7,{...meta,repeat:undefined});
  add(8,{...meta,category:'生活'});
  add(9,{...meta,important:false});
  add(10,meta,false,'休息');
  add(11,{...meta,manual:true,rootId:id(10011)});
  add(12);
  add(13,meta).rootId=id(10011);
  state.scopes.push({kind:'document',id:id(10011),title:'阅读资料',box});
  const group={name:'学习',works:new Map([[workId,'项目']])};
  const filter={group,category:'工作',important:true,hasReminder:true,repeating:true,search:'阅读'};
  const pages=await read({...filter,source:'document:'+rootId});
  assert.deepEqual(LANES.map(l=>keys(pages[l])),[3,1,2,4].map(n=>[id(n)]));
  assert.ok(calls.every(q=>!!q.ids?.length&&!q.scopes&&q.search==='阅读'));
  assert.deepEqual(keys((await read({...filter,source:'manual'})).today),[id(11)]);
  assert.deepEqual(keys((await read({category:''})).unscheduled),[id(12)]);
  calls.length=0;
  for(const bad of [{source:'document:'+id(999)},{group:{name:'已删除',works:new Map()}},{day:today},{period:'week' as const}]){
    const page=await read(bad);
    assert.ok(LANES.every(l=>!page[l].rows.length&&!page[l].next));
  }
  assert.equal(calls.length,0);
});

test('各分区独立翻页，每次最多 48 张卡，候选已完成或无计划的空页也能继续翻页',async()=>{
  const {calls,add,read}=fixture();
  for(let n=1;n<=192;n++)add(n,n<=48?undefined:{due:n<=96?today:future},n>144);
  const first=await read();
  assert.equal(first.unscheduled.rows.length,0);
  assert.ok(first.unscheduled.next);
  assert.ok(first.today.next);
  const second=await read({},{today:first.today.next});
  assert.deepEqual(keys(second.today),Array.from({length:12},(_,i)=>id(84-i)));
  for(const lane of ['unscheduled','later','done'] as const)assert.deepEqual(first[lane],second[lane]);
  for(const lane of LANES){
    let page=first[lane];
    const seen:string[]=[];
    for(let step=0;step<15;step++){
      assert.ok(page.rows.length<=12);
      seen.push(...keys(page));
      if(!page.next)break;
      calls.length=0;
      page=(await read({},{[lane]:page.next}))[lane];
      assert.ok(calls.length<=12);
      assert.ok(calls.every(q=>q.limit<=12));
    }
    assert.deepEqual(seen,Array.from({length:48},(_,i)=>id((LANES.indexOf(lane)+1)*48-i)));
  }
});

test('跨窗口勾选后同一任务仅展示一次，关闭面板丢弃未完成的读请求',async()=>{
  const {kernel,add,read,calls}=fixture();
  const task=add(1,{due:today});
  const list=kernel.list;
  kernel.list=async q=>q.done?[{...task,done:true}]:list(q);
  const pages=await read();
  assert.deepEqual(keys(pages.today),[]);
  assert.deepEqual(keys(pages.done),[task.id]);
  calls.length=0;
  let active=true;
  kernel.list=async q=>{active=false;return list(q);};
  const stale=await read({},{},()=>active);
  assert.ok(LANES.every(l=>!stale[l].rows.length&&!stale[l].next));
  assert.equal(calls.length,1);
});
