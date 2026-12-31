import {strict as assert} from 'node:assert';
import test from 'node:test';
import {TaskColors} from '../src/work/task-color.ts';
import {TodoService} from '../src/todos/service.ts';
import {categoryDefault} from '../src/work/task-tint.ts';
import type {TodoKernel} from '../src/todos/types.ts';

const id=(n:number)=>'20261230120000-'+String(n).padStart(7,'0');
const yes=()=>true;
function fixture(failure?:string){
  const disk=new Map<string,any>(),calls:string[]=[];
  const storage={loadData:(key:string)=>structuredClone(disk.get(key)),saveData(key:string,v:unknown){
    if(failure===key)throw Error('模拟磁盘写入失败');
    calls.push(key);disk.set(key,structuredClone(v));
  }};
  disk.set('task-colors-v1',{schema:1,mode:'smart',colors:[['星图','#ad0f1f']],hidden:['健康']});
  const entries={rootId:id(2),box:id(3),note:'笔记',category:'星图',due:'2026-12-30',workId:id(1)};
  disk.set('native-todos-v1',{schema:1,scopes:[],items:{[id(4)]:entries,[id(5)]:{...entries,category:'单独'}}});
  const rows=new Map([[id(1),['星图','书展','健康']],[id(2),['星图']]]);
  let fail='';
  const projects={
    read:async()=>structuredClone(rows),
    write:async(key:string,next:readonly string[],before:readonly string[]|undefined,current:()=>boolean)=>{
      assert.ok(current());assert.deepEqual(rows.get(key),before);
      if(key===fail)throw Error('模拟写失败');
      calls.push(key);rows.set(key,[...next]);
    }
  };
  const todos=new TodoService(storage,{} as TodoKernel);
  const open=()=>new TaskColors(storage,'test',()=>todos,projects);
  const colors=open();
  todos.checkTag=name=>colors.checkTag(name);
  todos.rememberTags=names=>colors.remember(names);
  return {disk,calls,rows,colors,todos,open,fail:(value:string)=>fail=value};
}
test('只读共享目录保留隐藏引用，不自动合并同名历史；取消预览不写入',async()=>{
  const {colors,rows,calls}=fixture();
  const directory=await colors.directory();
  assert.ok(directory.includes('书展')&&directory.includes('单独')&&!directory.includes('健康'));
  assert.equal(directory.filter(x=>x==='星图').length,1);
  const refs=await colors.members('星图');
  assert.equal(refs.projects.size,2);assert.equal(refs.size,1);
  assert.deepEqual(calls,[]);assert.ok(rows.get(id(1))!.includes('健康'));
  await assert.rejects(colors.assign(id(2),['星图','健康'],['星图'],yes));
  await colors.assign(id(1),['健康','书展','星图','新标签'],['星图','书展','健康'],yes);
  assert.ok((await colors.directory()).includes('新标签'));
  await colors.assign(id(1),['书展','健康'],['健康','书展','星图','新标签'],yes);
  assert.ok((await colors.directory()).includes('新标签'));
  assert.ok(!(await colors.read()).colors.has('健康'));
});
test('跨项目与任务改名、配色、全局删除、旧窗口防复活，保留无关字段和单选/多选',async()=>{
  const {colors,rows,disk,open,todos}=fixture(),other=open();
  const original=await other.read(), initial=await colors.read(),refs=await colors.members('星图');
  await assert.rejects(colors.replace(initial,'星图','书展',refs,yes));
  await assert.rejects(colors.replace(initial,'星图','单独',refs,yes));
  await colors.replace(initial,'星图','观察',refs,yes);
  assert.equal((await colors.read()).colors.get('观察'),'#ad0f1f');
  assert.deepEqual(rows.get(id(1)),['观察','书展','健康']);
  assert.equal((await todos.read()).items[id(4)].category,'观察');
  assert.ok(disk.has('tag-change-backup-v1'));
  await assert.rejects(other.save(original,'smart',new Map([['星图','#444444']]),yes));
  await assert.rejects(other.checkTag('星图'));
  const latest=await colors.read();
  await colors.replace(latest,'观察',undefined,await colors.members('观察'),yes);
  assert.deepEqual(rows.get(id(1)),['书展','健康']);assert.deepEqual(rows.get(id(2)),[]);
  assert.deepEqual((await todos.read()).items[id(4)],{rootId:id(2),box:id(3),note:'笔记',due:'2026-12-30',workId:id(1)});
  await assert.rejects(other.checkTag('观察'));
  await assert.rejects(other.assign(id(2),['观察'],[],yes));
  await assert.rejects(todos.add({title:'旧草稿',fields:{category:'观察'}}),/标签/);
  assert.ok(!(await other.directory()).includes('观察'));
});
test('失效的确认、项目半途失败与并发变化均不覆盖已有数据',async()=>{
  const {colors,rows,fail,disk,calls}=fixture(),original=await colors.read(),refs=await colors.members('星图');
  rows.set(id(6),['星图']);
  await assert.rejects(colors.replace(original,'星图',undefined,refs,yes));
  assert.deepEqual(calls,[]);rows.delete(id(6));
  const copy=structuredClone(rows),initial=structuredClone(disk);
  fail(id(2));await assert.rejects(colors.replace(original,'星图',undefined,refs,yes));
  assert.deepEqual(rows,copy);
  for(const [key,value] of initial)assert.deepEqual(disk.get(key),value);
  fail('');
  await colors.replace(original,'单独','落日',await colors.members('单独'),yes);
  assert.equal((await colors.read()).colors.get('落日'),categoryDefault('单独'));
});

test('只在虚构副本演练历史标签预览、备份、幂等重放和回退，未知配色拒绝覆盖',async()=>{
  const {disk,rows,colors,calls,open}=fixture();
  disk.get('task-colors-v1').retired=['已撤销'];
  const independent={group:'星图',tags:'星图,健康',draft:'虚构草稿',position:79};
  const snapshot=()=>JSON.stringify({journals:[...disk],projects:[...rows],independent});
  const backup=snapshot();
  const preview=async()=>{
    const candidates=await colors.directory(true);
    const common=await colors.members('星图');
    const orphan=await colors.members('健康');
    return {candidates,ambiguous:[common.projects.size,common.size],hiddenReferences:orphan.projects.size};
  };
  const plan=await preview();
  assert.deepEqual(plan.ambiguous,[2,1]);assert.equal(plan.hiddenReferences,1);
  assert.ok(!plan.candidates.some(v=>v==='健康'||v==='已撤销'));
  assert.deepEqual(await preview(),plan);assert.equal(snapshot(),backup);assert.equal(calls.length,0);
  // Only a separate, explicit confirmation for a unique unused name may
  // change the fixture. Replaying an obsolete operation must have no effect.
  const original=await colors.read(),selected=await colors.members('星图');
  await colors.replace(original,'星图','天文',selected,yes);
  const once=snapshot();
  await assert.rejects(colors.replace(original,'星图','天文',selected,yes));
  assert.equal(snapshot(),once);
  const saved=disk.get('tag-change-backup-v1');
  assert.equal(saved.tasks.length,1);assert.equal(saved.projects.length,2);
  assert.ok(!JSON.stringify(saved).includes('笔记'));
  assert.equal(colors.tint('天文'),'#ad0f1f');
  assert.equal(independent.tags,'星图,健康');
  const restore=JSON.parse(backup);
  disk.clear();rows.clear();
  for(const [key,value] of restore.journals)disk.set(key,value);
  for(const [key,value] of restore.projects)rows.set(key,value);
  assert.equal(snapshot(),backup);
  assert.deepEqual(await open().directory(),plan.candidates);
  disk.get('task-colors-v1').colors.push(['星图','#faabcc']);
  const conflict=snapshot();
  await assert.rejects(open().directory(),/颜色记录无效/);
  assert.equal(snapshot(),conflict);
});
test('多个入口同时展开只做一次只读扫描，删除前备份写失败时保持原样',async()=>{
  const {disk,rows,colors,calls}=fixture();
  const state=structuredClone(disk),initial=structuredClone(rows);
  const batches=await Promise.all(Array.from({length:8},()=>colors.directory()));
  assert.ok(batches.every(result=>result===batches[0]));
  const store={loadData:(key:string)=>structuredClone(disk.get(key)),saveData(key:string){calls.push(key);throw Error('磁盘满');}};
  const todos=new TodoService(store,{} as TodoKernel);
  const manager=new TaskColors(store,'test',()=>todos,{read:async()=>rows,write:async()=>{throw Error('不应写入');}});
  await assert.rejects(manager.replace(await manager.read(),'星图',undefined,await manager.members('星图'),yes),/磁盘满/);
  assert.deepEqual(disk,state);assert.deepEqual(rows,initial);assert.deepEqual(calls,['tag-change-backup-v1']);
});

test('项目写入后配色或任务保存失败，核对原值后还原并保留恢复记录',async()=>{
  for(const key of ['task-colors-v1','native-todos-v1']){
    const {colors,disk,rows}=fixture(key);
    const before=structuredClone(disk),snapshot=structuredClone(rows);
    await assert.rejects(colors.replace(await colors.read(),'星图','观察',await colors.members('星图'),yes),/模拟磁盘/);
    assert.ok(disk.has('tag-change-backup-v1'));
    assert.deepEqual(rows,snapshot);
    for(const [k,v] of before)assert.deepEqual(disk.get(k),v);
  }
});
