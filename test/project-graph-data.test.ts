import {test} from 'node:test';
import assert from 'node:assert/strict';
import {graphPageSize,readGraphPage,readGraphTitles} from '../src/work/project-graph-data.ts';
import type {TodoMeta,TodoState} from '../src/todos/service.ts';
import type {NativeTodo,TodoKernel} from '../src/todos/types.ts';

const id=(n:number)=>'20261230120000-'+String(n).padStart(7,'0');
const box=id(99001),rootId=id(99002),project=id(99003),other=id(99004);
const current=()=>true;
function fixture(){
  const state:TodoState={schema:1,items:{},scopes:[],inbox:{id:rootId,box,title:'收集箱'}};
  const tasks=new Map<string,NativeTodo>();
  const calls={reads:0,titles:[] as string[][],links:[] as string[][]};
  const add=(n:number,meta:Partial<TodoMeta>={},parent?:number,done=false)=>{
    const key=id(n);
    const row=state.items[key]={box,rootId,workId:project,...meta};
    const task:NativeTodo={id:key,box:row.box,rootId:row.rootId,done,title:'任务 '+n,updated:'1',parentId:parent?id(parent):undefined};
    tasks.set(key,task);
    return task;
  };
  const actual=(keys:readonly string[])=>keys.flatMap(k=>tasks.has(k)?[{...tasks.get(k)!}]:[]).reverse();
  const kernel={
    async list(query){
      const {ids,limit}=query;
      assert.deepEqual(Object.keys(query).sort(),['ids','limit']);
      assert.ok(ids?.length&&ids.length<=256&&limit===ids.length);
      calls.titles.push(ids);
      return actual(ids);
    },
    async links(ids){
      assert.ok(ids.length&&ids.length<=256);
      calls.links.push([...ids]);
      return actual(ids).map(({title,updated,...row})=>row);
    }
  } as TodoKernel;
  const service={kernel,read:async()=>{calls.reads++;return state;}};
  const page=(offset=0,focusId?:string)=>readGraphPage(service,project,offset,current,focusId);
  return {service,add,page,calls,state,tasks};
}

test('同项目关系保留前后方向、去重普通关联，不把层级变成依赖，包括已完成的子任务',async()=>{
  const {add,page,calls,state}=fixture();
  add(1,{due:'2026-12-31T15:30',deadline:'2027-01-02',related:[id(3)],repeat:'daily',occurrence:2});
  add(2,{deadline:'2027-01-04',dependsOn:[id(1)]},1);
  add(3,{related:[id(1)]},1,true);
  add(4,{},undefined,true);
  add(5,{},4,true);
  const result=await page();
  assert.deepEqual(result.tasks.map(t=>t.id),[1,2,3,4,5].map(id));
  assert.equal(result.total,5);
  assert.equal(result.offset,0);
  assert.equal(result.edges.length,2);
  assert.deepEqual(result.edges.find(e=>e.kind==='dependency'),{from:id(1),to:id(2),kind:'dependency'});
  assert.deepEqual(result.edges.find(e=>e.kind==='link'),{from:id(1),to:id(3),kind:'link'});
  assert.deepEqual(result.dates,new Map([[id(1),'2026-12-31'],[id(2),'2027-01-04']]));
  assert.deepEqual(result.meta.get(id(1)),state.items[id(1)]);
  assert.deepEqual(calls,{reads:1,titles:[[1,2,3,4,5].map(id)],links:[]});
});

test('只按项目和收集范围核对任务，忽略移走、删除、自引和跨项目关系，不读其他项目正文',async()=>{
  const {add,page,calls,tasks}=fixture();
  add(1,{related:[1,2,3,4,5,6].map(id),dependsOn:[id(1),id(2)]});
  add(2,{workId:other,dependsOn:[id(1)]});
  add(3,{workId:undefined});
  add(4,{rootId:other});
  add(5).box=other;
  add(6);tasks.delete(id(6));
  add(7,{rootId:id(8),manual:true,dependsOn:[id(1)]});
  const result=await page(24,id(2));
  assert.equal(result.total,2);
  assert.equal(result.offset,0);
  assert.deepEqual(result.edges,[{kind:'dependency',from:id(1),to:id(7)}]);
  assert.deepEqual(calls.titles,[[1,5,6,7].map(id)]);
});

test('翻页和跨页定位只读当前页标题，双向保留跨页关系，不返回两个端点都在别页的边',async()=>{
  const {add,state,calls,page}=fixture();
  assert.equal(graphPageSize,24);
  for(let n=1;n<=512;n++)add(n);
  state.items[id(1)].related=[id(512)];
  state.items[id(2)].dependsOn=[id(510)];
  state.items[id(400)].dependsOn=[id(402)];
  const first=await page(-1);
  assert.equal(first.offset,0);
  assert.equal(first.total,512);
  assert.equal(first.tasks.length,24);
  assert.deepEqual([...first.meta.keys()],first.tasks.map(t=>t.id));
  assert.equal(first.tasks[0].id,id(512));
  assert.deepEqual(new Set(first.edges),new Set([
    {kind:'link',from:id(1),to:id(512)},
    {kind:'dependency',from:id(510),to:id(2)}
  ]));
  assert.deepEqual(calls.links.map(a=>a.length),[256,256]);
  assert.deepEqual(calls.titles,[first.tasks.map(t=>t.id)]);
  const last=await page(0,id(2));
  assert.equal(last.offset,504);
  assert.deepEqual(last.tasks.map(t=>t.id),[8,7,6,5,4,3,2,1].map(id));
  assert.deepEqual(last.edges,first.edges);
  assert.deepEqual(calls.titles[1],last.tasks.map(t=>t.id));
  const clamped=await page(2400);
  assert.deepEqual(clamped,last);
  const missing=await page(24,id(900));
  assert.equal(missing.offset,24);
  assert.deepEqual(missing.edges,[]);
  assert.equal((await page(24,id(400))).offset,96);
});

test('深层任务定位不递归，已完成分支没有遗漏',async()=>{
  const {add,calls,page}=fixture();
  for(let i=1;i<=8100;i++)add(i,{},i-1,true);
  const result=await page(0,id(8100));
  assert.equal(result.total,8100);
  assert.equal(result.offset,8088);
  assert.equal(result.tasks.at(-1)?.id,id(8100));
  assert.equal(calls.titles.length,1);
  assert.equal(calls.titles[0].length,12);
});

test('离开视图不读取后续批次或返回旧任务，标题查询期间任务变化要求刷新',async()=>{
  const {service,add,calls,tasks,page}=fixture();
  const empty={offset:0,total:0,tasks:[],edges:[],dates:new Map(),meta:new Map()};
  for(let i=1;i<=550;i++)add(i);
  assert.deepEqual(await readGraphPage(service,'',0,current),empty);
  assert.deepEqual(await readGraphPage(service,project,0,()=>false),empty);
  assert.equal(calls.reads,0);
  assert.deepEqual(await readGraphPage(service,project,0,()=>!calls.links.length),empty);
  assert.equal(calls.links.length,1);
  assert.equal(calls.titles.length,0);
  assert.deepEqual(await readGraphPage(service,project,0,()=>!calls.titles.length),empty);
  const previous=service.kernel.list;
  service.kernel.list=async q=>{tasks.get(id(550))!.done=true;return previous(q);};
  await assert.rejects(page(),/刷新/);
});

test('跨页端点移出项目后不展示过期关系',async()=>{
  const {add,page,state,service}=fixture();
  for(let i=1;i<=100;i++)add(i);
  state.items[id(1)].related=[id(100)];
  const previous=service.kernel.list;
  service.kernel.list=async query=>{state.items[id(1)].workId=other;return previous(query);};
  await assert.rejects(page(),/刷新/);
});

test('按需批量获取标题，仅接收核实过项目、来源和原生身份的任务，忽略额外结果',async()=>{
  const {service,add,calls,tasks,state}=fixture();
  add(1);
  add(2,{workId:other});
  add(3,{rootId:other});
  add(4,{manual:true,rootId:other},undefined,true);
  add(5).box=other;
  add(6).rootId=other;
  add(7);tasks.delete(id(7));
  const extra=add(8);
  add(9);
  const previous=service.kernel.list;
  service.kernel.list=async query=>{
    state.items[id(9)].workId=other;
    return [...await previous(query),extra];
  };
  const result=await readGraphTitles(service,project,[1,1,2,3,4,5,6,7,9].map(id),current);
  assert.deepEqual(result,new Map([[id(1),'任务 1'],[id(4),'任务 4']]));
  assert.deepEqual(calls,{reads:1,titles:[[1,4,5,6,7,9].map(id)],links:[]});
});

test('标题查询只按需读取至多 16 项，取消后不返回结果',async()=>{
  const {service,add,calls}=fixture();
  const keys=Array.from({length:16},(_,i)=>add(i+1).id);
  const titles=(ids:string[],active=current)=>readGraphTitles(service,project,ids,active);
  assert.equal((await titles([])).size,0);
  assert.equal((await titles(keys,()=>false)).size,0);
  assert.equal((await readGraphTitles(service,'',keys,current)).size,0);
  await assert.rejects(titles([...keys,id(17)]),/16/);
  assert.equal(calls.reads,0);
  assert.equal((await titles(['',id(17)])).size,0);
  assert.equal((await titles(keys,()=>calls.reads<2)).size,0);
  assert.equal(calls.titles.length,0);
  assert.equal((await titles(keys,()=>!calls.titles.length)).size,0);
  assert.equal((await titles(keys)).size,16);
});
