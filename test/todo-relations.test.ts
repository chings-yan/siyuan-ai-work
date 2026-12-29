import test from 'node:test';
import assert from 'node:assert/strict';
import {TodoService,TODO_KEY,type TodoState,type TodoMeta,type RelationOp} from '../src/todos/service.ts';
import {scheduleNotice} from '../src/todos/dependencies.ts';
import type {NativeTodo,TodoKernel} from '../src/todos/types.ts';

const id=(n:number)=>'20261219120000-'+String(n).padStart(7,'0');
const rootId=id(80001),box=id(80002),workId=id(80003),other=id(80004);
const link:RelationOp={from:id(0),to:id(1),workId,kind:'link',remove:false};
const dependency:RelationOp={...link,kind:'dependency'};
function setup(...rows:Partial<TodoMeta>[]){
  const data:TodoState={schema:1,items:{},scopes:[{kind:'document',id:rootId,title:'项目'}]};
  const native=new Map<string,NativeTodo>();
  rows.forEach((row,i)=>{
    data.items[id(i)]={rootId,box,workId,...row};
    native.set(id(i),{id:id(i),box,rootId:data.items[id(i)].rootId,title:'任务'+i,updated:'one',done:false});
  });
  const queries:string[][]=[];
  const kernel={
    get:async (key:string)=>native.get(key)??null,
    links:async (ids:readonly string[])=>{
      assert.ok(ids.length<=128);
      queries.push([...ids]);
      return ids.flatMap(key=>native.get(key)??[]);
    },
    list:async ({ids}:{ids:string[]})=>ids.flatMap(key=>native.get(key)??[])
  } as unknown as TodoKernel;
  let writes=0,notices=0;
  const api=new TodoService({
    loadData:()=>structuredClone(data),
    saveData:(key,value)=>{assert.equal(key,TODO_KEY);writes++;Object.assign(data,structuredClone(value));}
  },kernel);
  api.onChanged=()=>notices++;
  const apply=async(op:RelationOp)=>api.applyRelation(await api.previewRelation(op));
  return {api,apply,queries,native,data,item:(n:number)=>data.items[id(n)],task:(n:number)=>native.get(id(n))!,
    get writes(){return writes;},get notices(){return notices;}};
}

test('普通关联双向可用，只记一次，不触碰任务文本、日期、重复和完成状态',async()=>{
  const f=setup({due:'2026-12-30',repeat:'daily'},{due:'2026-12-29',note:'原备注'},{});
  f.task(1).done=true;
  const original=structuredClone(f.data);
  const preview=await f.api.previewRelation({...link,from:id(1),to:id(0)});
  assert.deepEqual(preview.changes,[]);assert.equal(preview.late,0);
  assert.equal(f.writes,0);assert.equal(f.notices,0);assert.deepEqual(f.data,original);
  const result=await f.api.applyRelation(preview);
  assert.ok(result.undo);
  assert.deepEqual(f.item(0),{...original.items[id(0)],related:[id(1)]});
  assert.deepEqual(f.item(1),original.items[id(1)]);
  assert.equal(f.writes,1);assert.equal(f.notices,1);
  await assert.rejects(f.api.previewRelation(link),/已有/);
  await assert.rejects(f.api.previewRelation(dependency),/已有/);
  await assert.rejects(f.api.saveDraft(f.task(1),f.item(1),{...f.item(1),dependsOn:[id(0)]}),/先解除/);
  assert.equal(f.writes,1);
  await f.api.applyRelation(result.undo);
  assert.deepEqual(f.data,original);assert.equal(f.task(1).done,true);
  assert.ok(f.queries.every(ids=>ids.length===2&&!ids.includes(id(2))));
});

test('普通编辑和同批迁移保留关联，任意端移出项目清理关联',async()=>{
  const f=setup({},{},{});
  await f.apply(link);
  await f.apply({...link,to:id(2)});
  await f.api.update(f.task(0),{workId,important:true});
  await f.api.saveDraft(f.task(0),f.item(0),{workId,note:'备注'});
  assert.deepEqual(f.item(0).related,[id(1),id(2)]);
  await f.api.batch([f.task(0),f.task(1)],f.data,{kind:'work',workId:other});
  assert.deepEqual(f.item(0).related,[id(1)]);
  const state=await f.api.batch([f.task(1)],f.data,{kind:'work'});
  assert.equal(f.item(0).related,undefined);assert.match(scheduleNotice(state),/解除 1 条跨项目关联/);
  const g=setup({related:[id(1)]},{});
  await g.api.update(g.task(0),{});
  assert.equal(g.item(0),undefined);assert.equal(g.item(1).related,undefined);
});

test('前置任务预览与实际多级顺延一致，整体撤销保留其他窗口的新备注',async()=>{
  const f=setup({due:'2026-12-31'},{due:'2026-12-29T10:00',endTime:'11:00',reminder:'plan-15'},
    {due:'2026-12-30',deadline:'',dependsOn:[id(1)]},{due:'2027-01-03'});
  const original=structuredClone(f.data);
  const preview=await f.api.previewRelation(dependency);
  assert.deepEqual(preview.changes,[
    {id:id(1),before:'2026-12-29T10:00',after:'2027-01-01T10:00',late:true},
    {id:id(2),before:'2026-12-30',after:'2027-01-02',late:false}
  ]);
  assert.equal(preview.late,1);assert.equal(f.writes,0);assert.deepEqual(f.data,original);
  const {undo}=await f.api.applyRelation(preview);
  assert.ok(undo);
  assert.deepEqual(f.item(1).dependsOn,[id(0)]);assert.equal(f.item(1).due,'2027-01-01T10:00');
  assert.equal(f.item(1).endTime,'11:00');assert.equal(f.item(2).due,'2027-01-02');
  assert.equal(f.writes,1);assert.equal(f.notices,1);
  await assert.rejects(f.api.previewRelation({...link,from:id(1),to:id(0)}),/已有/);
  await assert.rejects(f.api.previewRelation({...dependency,from:id(2),to:id(0)}),/循环/);
  await assert.rejects(f.api.previewRelation({...dependency,from:id(1),to:id(0),remove:true}),/变化/);
  f.item(2).note=original.items[id(2)].note='新备注';
  await f.api.applyRelation(undo);
  assert.deepEqual(f.data,original);assert.equal(f.writes,2);
  assert.ok(!f.queries.flat().includes(id(3)));
});

test('解除最后一条依赖也校验两端，撤销保留原有前置顺序',async()=>{
  const f=setup({},{dependsOn:[id(0),id(2)]},{});
  const op={...dependency,remove:true};
  const {undo}=await f.apply(op);
  assert.ok(undo);assert.deepEqual(f.item(1).dependsOn,[id(2)]);
  await f.api.applyRelation(undo);
  assert.deepEqual(f.item(1).dependsOn,[id(0),id(2)]);
  f.item(1).dependsOn=[id(0)];
  const preview=await f.api.previewRelation(op);
  f.native.delete(id(0));
  await assert.rejects(f.api.applyRelation(preview),/已移动或删除/);
  assert.equal(f.writes,2);
});

test('拒绝错误归属、失效收集范围、已移动或删除、重复与已完成前置任务',async()=>{
  const f=setup({},{},{workId:other},{rootId:other},{repeat:'daily',due:'2026-12-29'});
  for(const op of [link,dependency]){
    await assert.rejects(f.api.previewRelation({...op,to:id(0)}),/不同/);
    await assert.rejects(f.api.previewRelation({...op,to:id(2)}),/同一项目/);
    await assert.rejects(f.api.previewRelation({...op,to:id(3)}),/变化/);
    await assert.rejects(f.api.previewRelation({...op,to:id(5)}),/同一项目/);
    await assert.rejects(f.api.previewRelation({...op,remove:true}),/变化/);
  }
  await assert.rejects(f.api.previewRelation({...dependency,to:id(4)}),/重复/);
  f.task(0).done=true;
  await assert.rejects(f.api.previewRelation(dependency),/未完成/);
  f.task(0).rootId=other;
  await assert.rejects(f.api.previewRelation(link),/移动或删除/);
  assert.equal(f.writes,0);
});

test('预览凭证单次使用，锁内核对归属、原生位置和页面状态，拒绝重复提交和伪造',async()=>{
  const f=setup({},{});
  const preview=await f.api.previewRelation(link);
  const otherApi=setup({},{}).api;
  await assert.rejects(otherApi.applyRelation(preview),/变化/);
  await assert.rejects(f.api.applyRelation({...preview}),/变化/);
  const concurrent=await f.api.previewRelation(link);
  const pair=await Promise.allSettled([f.api.applyRelation(preview),f.api.applyRelation(concurrent)]);
  assert.deepEqual(pair.map(r=>r.status),['fulfilled','rejected']);
  await f.apply({...link,remove:true,from:id(1),to:id(0)});
  await assert.rejects(f.api.applyRelation(preview),/变化/);
  const moved=await f.api.previewRelation(link);
  f.item(0).workId=other;
  await assert.rejects(f.api.applyRelation(moved),/变化/);
  f.item(0).workId=workId;
  let calls=0;
  await assert.rejects(f.api.applyRelation(await f.api.previewRelation(link),()=>++calls===1),/切换/);
  const gone=await f.api.previewRelation(link);
  f.task(0).rootId=other;
  await assert.rejects(f.api.applyRelation(gone),/移动或删除/);
  assert.equal(f.writes,2);assert.equal(f.notices,2);
});

test('前置预览后的日期或原生完成状态变化取消整次写入，撤销不覆盖新排期',async()=>{
  const f=setup({due:'2026-12-31'},{due:'2026-12-29'},{due:'2026-12-30',dependsOn:[id(1)]});
  const first=await f.api.previewRelation(dependency);
  f.task(2).done=true;
  await assert.rejects(f.api.applyRelation(first),/变化/);
  f.task(2).done=false;
  const second=await f.api.previewRelation(dependency);
  f.item(2).due='2026-12-31';
  await assert.rejects(f.api.applyRelation(second),/变化/);
  assert.equal(f.writes,0);
  const {undo}=await f.apply(dependency);
  assert.ok(undo);
  f.item(2).due='2027-01-03';
  await assert.rejects(f.api.applyRelation(undo),/变化/);
  assert.equal(f.writes,1);assert.equal(f.item(2).due,'2027-01-03');
  assert.deepEqual(f.item(1).dependsOn,[id(0)]);
});

test('离开关系图中断长链预览和提交，首批返回后停止核对下一批',async()=>{
  const f=setup(...Array.from({length:302},(_,i)=>i<2?{}:{dependsOn:[id(i-1)]}));
  const stillHere=()=>!f.queries.length;
  await assert.rejects(f.api.previewRelation(dependency,stillHere),/切换/);
  assert.equal(f.queries.length,1);
  const preview=await f.api.previewRelation(dependency);
  f.queries.length=0;
  await assert.rejects(f.api.applyRelation(preview,stillHere),/切换/);
  assert.equal(f.queries.length,1);assert.equal(f.writes,0);
});
