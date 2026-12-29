import test from 'node:test';
import assert from 'node:assert/strict';
import {readProjectTree,readTreeRows} from '../src/todos/project-tree.ts';
import type {TodoMeta,TodoState} from '../src/todos/service.ts';
import type {NativeTodo,TodoQuery} from '../src/todos/types.ts';

const id=(n:number)=>'20261230094500-'+String(n).padStart(7,'0');
const box=id(999001),rootId=id(999002),work=id(999003),other=id(999004);
const current=()=>true;
function fixture(){
  const state:TodoState={schema:1,scopes:[],items:{},inbox:{id:rootId,box,title:'收集箱'}};
  const tasks=new Map<string,NativeTodo>(),queries:TodoQuery[]=[];
  const add=(n:number,parent?:number,done=false,fields:Partial<TodoMeta>={})=>{
    const meta=state.items[id(n)]={box,rootId,workId:work,...fields};
    const task:NativeTodo={id:id(n),box:meta.box,rootId:meta.rootId,done,updated:'1',title:'原文 '+n,
      ...(parent!==undefined?{parentId:id(parent)}:{})};
    tasks.set(task.id,task);
    return task;
  };
  const kernel={async list(query:TodoQuery){
    queries.push(query);
    const {ids,limit}=query;
    assert.ok(ids?.length&&ids.length<=256);
    assert.equal(limit,ids.length);
    assert.deepEqual(Object.keys(query).sort(),['ids','limit']);
    return ids.slice().sort().reverse().flatMap(k=>tasks.has(k)?[{...tasks.get(k)!}]:[]);
  }};
  const tree=()=>readProjectTree(kernel,state,work,current);
  return {state,add,tasks,kernel,queries,tree};
}

test('按项目和授权范围读取，保留独立收集项，跳过已移动、已删除及其他项目任务',async()=>{
  const f=fixture();
  const {state,queries,add}=f;
  assert.deepEqual((await f.tree()).roots,[]);
  add(1,undefined,false,{workId:other});
  add(2,undefined,false,{workId:undefined});
  add(3,undefined,false,{rootId:id(300)});
  add(4,undefined,false,{box:id(400)});
  assert.deepEqual((await f.tree()).roots,[]);
  assert.equal(queries.length,0);
  state.scopes.push({kind:'notebook',id:id(401),title:'授权笔记本'},
    {kind:'document',id:id(302),box,title:'授权文档'});
  add(5,1);
  add(6,3,false,{rootId:id(300),manual:true});
  add(7,undefined,false,{box:id(401)});
  add(8,undefined,false,{rootId:id(302)});
  add(9,undefined,false,{box:id(401)}).rootId=id(301);
  add(10,undefined,false,{manual:true}).box=id(402);
  add(11);f.tasks.delete(id(11));
  const tree=await f.tree();
  assert.deepEqual(tree.roots,[8,7,6,5].map(id));
  assert.deepEqual(queries.flatMap(q=>q.ids!),[5,6,7,8,9,10,11].map(id));
  assert.equal(tree.nodes.get(id(5))!.parentId,undefined);
  assert.equal(tree.nodes.get(id(6))!.parentId,undefined);
  await assert.rejects(readTreeRows(f.kernel,state,work,tree,[id(1)],current),/刷新/);
  await assert.rejects(readTreeRows(f.kernel,state,other,tree,[id(5)],current),/刷新/);
  assert.equal(queries.length,1);
});

test('根和子任务按完成情况、计划日期、重要标记和 ID 排序，只统计直接子任务',async()=>{
  const {add,tree}=fixture();
  const due='2026-12-30';
  add(1);add(2,undefined,false,{due});add(3,undefined,true,{due:'2026-12-01'});
  add(4,undefined,false,{deadline:due,important:true});
  add(5,2,true);add(6,2,false,{due});add(7,2,true,{due});add(8,2,false,{due,important:true});
  add(9,6,true);add(10,6);add(11,2);add(12,2);
  add(13,3);add(14,3,true);add(15,3,false,{rootId:id(301),manual:true});
  add(16,1,false,{rootId:id(302),manual:true});
  const result=await tree();
  assert.equal(result.unfinished,11);
  assert.deepEqual(result.roots,[4,2,16,15,13,1,3].map(id));
  assert.deepEqual(result.nodes.get(id(2))!.children,[8,6,12,11,7,5].map(id));
  assert.equal(result.nodes.get(id(2))!.completed,2);
  assert.equal(result.nodes.get(id(6))!.completed,1);
  assert.equal(result.nodes.get(id(9))!.parentId,id(6));
  assert.deepEqual(result.nodes.get(id(3))!.children,[id(14)]);
  assert.equal(result.nodes.get(id(13))!.parentId,undefined);
  assert.equal(result.nodes.get(id(16))!.parentId,undefined);
});

test('跨查询批次的父子任务不遗漏，索引不含正文，只按传入顺序回读指定行',async()=>{
  const f=fixture();
  for(let n=1;n<=615;n++)f.add(n,n<615?615:undefined,n===250);
  const tree=await f.tree();
  assert.deepEqual(tree.roots,[id(615)]);
  assert.equal(tree.unfinished,614);
  assert.equal(tree.nodes.get(id(615))!.children.length,614);
  assert.equal(tree.nodes.get(id(615))!.completed,1);
  assert.doesNotMatch(JSON.stringify([...tree.nodes]),/原文|title|rootId|updated/);
  assert.deepEqual(f.queries.map(q=>q.limit),[256,256,103]);
  f.queries.length=0;
  const ids=[615,4,250,12,270].map(id);
  const rows=await readTreeRows(f.kernel,f.state,work,tree,ids,current);
  assert.deepEqual(rows.map(r=>r.id),ids);
  assert.deepEqual(f.queries.flatMap(q=>q.ids!),ids);
});

test('一次性复用小项目首屏，后续读取核对最新内容和原生关系，包括提升为根的子任务',async()=>{
  const f=fixture();
  const child=f.add(1,4);
  f.add(2);f.add(3,2);
  const tree=await f.tree();
  const rows=()=>readTreeRows(f.kernel,f.state,work,tree,[child.id],current);
  assert.equal((await rows())[0].title,'原文 1');
  assert.equal(f.queries.length,1);
  child.title='改名';
  assert.equal((await rows())[0].title,'改名');
  assert.equal(f.queries.length,2);
  child.parentId=id(5);
  await assert.rejects(rows(),/刷新/);
  child.parentId=id(4);child.done=true;
  await assert.rejects(rows(),/刷新/);
  child.done=false;child.rootId=id(203);
  await assert.rejects(rows(),/刷新/);
  f.tasks.delete(child.id);
  await assert.rejects(rows(),/刷新/);
});

test('失效或撤销授权后不再访问后续批次，不返回局部结果',async()=>{
  const f=fixture();
  for(let n=1;n<=520;n++)f.add(n);
  assert.equal((await readProjectTree(f.kernel,f.state,work,()=>false)).nodes.size,0);
  assert.equal(f.queries.length,0);
  const active=()=>f.queries.length<1;
  assert.equal((await readProjectTree(f.kernel,f.state,work,active)).nodes.size,0);
  assert.equal(f.queries.length,1);
  const tree=await f.tree();f.queries.length=0;
  assert.deepEqual(await readTreeRows(f.kernel,f.state,work,tree,tree.roots,active),[]);
  assert.equal(f.queries.length,1);
  delete f.state.inbox;
  await assert.rejects(readTreeRows(f.kernel,f.state,work,tree,[id(1)],current),/刷新/);
  assert.equal(f.queries.length,1);
});

test('自引用、循环和极深嵌套下每项仍能到达且仅出现一次',async()=>{
  const f=fixture();
  f.add(1,1);f.add(2,3);f.add(3,4);f.add(4,2);
  for(let n=5;n<=12000;n++)f.add(n,n===12000?4:n+1);
  const tree=await f.tree(),seen=new Set<string>(),stack=[...tree.roots];
  while(stack.length){
    const key=stack.pop()!;
    assert.ok(!seen.has(key));seen.add(key);
    const node=tree.nodes.get(key)!;
    for(const child of node.children){
      assert.equal(tree.nodes.get(child)!.parentId,key);
      stack.push(child);
    }
  }
  assert.equal(seen.size,12000);
});

test('未显示首屏时立即释放快照，迟到的读取和更换内核后均重新核实',async()=>{
  const f=fixture();
  const item=f.add(1);
  const tree=await f.tree();
  item.done=true;
  await new Promise<void>(resolve=>setImmediate(resolve));
  await assert.rejects(readTreeRows(f.kernel,f.state,work,tree,[item.id],current),/刷新/);
  assert.equal(f.queries.length,2);
  const two=await f.tree();
  const replacement={async list(){return [];}};
  await assert.rejects(readTreeRows(replacement,f.state,work,two,[item.id],current),/刷新/);
});

test('收集范围在查询中变化、内核夹带额外行时不泄露无权任务',async()=>{
  const f=fixture();
  const item=f.add(1),foreign=f.add(2,1,false,{workId:other});
  const kernel={async list(q:TodoQuery){return [foreign,...await f.kernel.list(q)];}};
  const tree=await readProjectTree(kernel,f.state,work,current);
  assert.deepEqual(tree.roots,[item.id]);
  assert.equal(tree.nodes.size,1);
  const revoked={async list(q:TodoQuery){
    const rows=await f.kernel.list(q);
    delete f.state.inbox;
    return rows;
  }};
  await assert.rejects(readTreeRows(revoked,f.state,work,tree,[item.id],current),/刷新/);
  assert.equal(f.queries.length,2);
});

test('跨批次撤销授权不会留下上一批的任务或总数',async()=>{
  const f=fixture();
  for(let i=1;i<=257;i++)f.add(i);
  const tree=await f.tree();
  const revokeLater={async list(q:TodoQuery){
    const rows=await f.kernel.list(q);
    if(f.queries.length===2)delete f.state.inbox;
    return rows;
  }};
  f.queries.length=0;
  await assert.rejects(readProjectTree(revokeLater,f.state,work,current),/刷新/);
  f.state.inbox={id:rootId,box,title:'收集箱'};
  f.queries.length=0;
  const second=f.state.items[id(1)];
  second.manual=true;
  await assert.rejects(readTreeRows(revokeLater,f.state,work,tree,tree.roots,current),/刷新/);
});

test('大项目仅读取当前页的标题，跨页进度和新增定位按完整关系计算',async()=>{
  const {branchPage}=await import('../src/todos/tree-view.ts');
  const f=fixture();
  const parent=f.add(1);
  for(let n=2;n<=602;n++)f.add(n,1,n%10===0);
  const calls:number[]=[];
  const kernel={...f.kernel,async links(ids:readonly string[]){
    calls.push(ids.length);
    return ids.map(id=>f.tasks.get(id)!);
  }};
  const tree=await readProjectTree(kernel,f.state,work,current);
  assert.deepEqual(calls,[256,256,90]);
  assert.equal(f.queries.length,0);
  const expanded=new Set<string>();
  const first=branchPage(tree,expanded);
  assert.equal(first.levels.size,1);
  assert.equal(tree.nodes.get(parent.id)!.completed,60);
  assert.equal(tree.nodes.get(parent.id)!.children.length,601);
  const visible=branchPage(tree,expanded,0,id(2));
  assert.ok(visible.start>480);
  assert.equal(visible.levels.get(id(2)),1);
  assert.ok(expanded.has(parent.id));
  assert.equal(visible.more,false);
  await readTreeRows(kernel,f.state,work,tree,[...visible.levels.keys()],current);
  assert.deepEqual(f.queries.map(q=>q.limit),[visible.levels.size]);
  const back=branchPage(tree,expanded,visible.start-48);
  assert.equal(back.levels.size,48);
  assert.ok([...back.levels.keys()].every(id=>!visible.levels.has(id)));
  expanded.clear();
  assert.equal(branchPage(tree,expanded,visible.start).start,0);
});
