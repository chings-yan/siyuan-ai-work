import test from 'node:test';
import assert from 'node:assert/strict';
import { TODO_KEY, TodoService, type TodoState } from '../src/todos/service.ts';
import type { NativeTodo, TodoKernel, TodoQuery, TodoScope } from '../src/todos/types.ts';

const id = (n:number) => '20261219120000-' + String(n).padStart(7, '0');
const box = id(500), rootId = id(501), workId = id(502);
const scope:TodoScope = { kind:'document', id:rootId, title:'项目笔记' };
const notebook:TodoScope = { kind:'notebook', id:box, title:'工作笔记本' };
const task = (n:number, extra:Partial<NativeTodo> = {}):NativeTodo => ({
  id:id(n), rootId, box, title:'原生任务' + n, done:false, updated:'20261219120000', ...extra,
});

function fixture(rows:NativeTodo[] = [], raw:unknown = '') {
  const disk = { raw, saves:0, failAt:0 };
  const calls:string[] = [];
  const queries:TodoQuery[] = [];
  const kernel:TodoKernel = {
    async notebooks() { throw Error('不应枚举笔记本'); },
    async document() { throw Error('不应读取其他文档'); },
    async toggle() { throw Error('不应更改完成状态'); },
    async createInbox(book, reserved, title) {
      calls.push('inbox');
      assert.equal(book, box);
      assert.equal(reserved,rootId);
      assert.ok(title);
      return { id:rootId, title, box };
    },
    async create(parent, title, book) {
      calls.push('create');
      assert.equal(parent, rootId);
      assert.equal(book, box);
      const row = task(rows.length + 1, { title });
      rows.push(row);
      return row;
    },
    async get(block) {
      calls.push('get');
      return rows.find(r => r.id === block) ?? null;
    },
    async list(query) {
      calls.push('list');
      queries.push(query);
      const { scopes, ids, done, cursor, limit } = query;
      assert.ok(ids?.length || scopes?.length);
      return rows.filter(r => (!cursor || r.id < cursor) && (done === undefined || r.done === done)
        && (!query.search || r.title.includes(query.search))
        && (ids?.includes(r.id) || scopes?.some(s => s.kind === 'document'
          ? s.id === r.rootId && (!s.box || s.box === r.box) : s.id === r.box)))
        .sort((a,b) => b.id.localeCompare(a.id)).slice(0, limit);
    },
  };
  const storage = {
    loadData(key:string) { assert.equal(key, TODO_KEY); return structuredClone(disk.raw); },
    saveData(key:string, value:unknown) {
      assert.equal(key, TODO_KEY);
      if (++disk.saves === disk.failAt) throw Error('磁盘写入失败');
      disk.raw = structuredClone(value);
    },
  };
  const service=new TodoService(storage,kernel,()=>rootId);
  return { service, storage, calls, queries, disk };
}

test('尚未选择来源时，所有列表均为空，不访问内核或写入默认配置', async () => {
  const { service, calls, disk } = fixture([task(1)]);
  const state = await service.read();
  for (const view of ['inbox', 'all', 'today', 'later', 'done'] as const) {
    assert.deepEqual((await service.page(state, view)).rows, []);
    assert.deepEqual((await service.page(state, view, workId)).rows, []);
  }
  await assert.rejects(service.add({ title:'待办', fields:{} }), /选择.*笔记本/);
  assert.deepEqual(calls, []);
  assert.equal(disk.saves, 0);
});

test('首次添加创建收集箱，来源块不会自动关联 Work，附加信息不缓存任务正文或状态', async () => {
  const { service, calls, queries } = fixture();
  const a = await service.add({ notebook:box, title:'私密原文', source:workId, fields:{} });
  const b = await service.add({ title:'另一条', fields:{ workId } });
  assert.deepEqual(calls, ['inbox', 'create', 'create']);
  const state = await service.read();
  assert.deepEqual(state.items[a.task.id], { rootId, box, source:workId });
  assert.deepEqual((await service.page(state, 'inbox')).rows, [a.task]);
  assert.deepEqual(queries[0].scopes, [{ kind:'document', id:rootId, box, title:'收集箱' }]);
  assert.deepEqual((await service.page(state, 'all', workId)).rows, [b.task]);
  assert.deepEqual(queries[1].ids, [b.task.id]);
  const cleared = await service.update(b.task, {});
  assert.deepEqual((await service.page(cleared, 'inbox')).rows, [b.task, a.task]);
});

test('移除文档或笔记本后，日期和 Work 视图均停止读取其任务，保留已有附加信息', async () => {
  for (const selected of [scope, notebook]) {
    const a = task(1), b = task(2);
    const { service, queries } = fixture([a, b]);
    await service.setScope(selected, true);
    await service.bind(a.id);
    await service.update(a, { workId, due:'2000-01-01' });
    const state = await service.update(b, { workId, due:'2999-01-01' });
    assert.deepEqual((await service.page(state, 'all', workId)).rows, [a, b]);
    assert.equal(queries.length, 1);
    const revoked = await service.setScope(selected, false);
    assert.deepEqual(revoked.items, state.items);
    for (const view of ['all', 'today', 'later'] as const) {
      assert.deepEqual((await service.page(revoked, view)).rows, []);
      assert.deepEqual((await service.page(revoked, view, workId)).rows, []);
    }
    assert.equal(queries.length, 1);
  }
});

test('单独收集只授权选定的块，解除后不再查询旁边或已移除的块', async () => {
  const a = task(1), b = task(2);
  const { service, queries } = fixture([a, b]);
  await service.bind(a.id);
  const state = await service.update(a, { due:'2000-01-01', workId });
  assert.deepEqual((await service.page(state, 'all')).rows, [a]);
  assert.deepEqual((await service.page(state, 'today', workId)).rows, [a]);
  for (const query of queries) {
    assert.deepEqual(query.ids, [a.id]);
    assert.ok(!query.scopes?.length);
  }
  const removed = await service.update(a, { workId }, { manual:false });
  assert.deepEqual((await service.page(removed, 'all', workId)).rows, []);
  assert.equal(queries.length, 2);
});

test('已选文档移入其他笔记本后，文档、日期和 Work 视图均不展示该任务', async () => {
  const a = task(1);
  const { service } = fixture([a]);
  await service.setScope({ ...scope, box }, true);
  const state = await service.update(a, { due:'2000-01-01', workId });
  assert.deepEqual((await service.page(state, 'today', workId)).rows, [a]);
  a.box = id(600);
  assert.deepEqual((await service.page(state, 'all')).rows, []);
  assert.deepEqual((await service.page(state, 'today')).rows, []);
  assert.deepEqual((await service.page(state, 'all', workId)).rows, []);
});

test('手动收集和同笔记本跨文档移动的块不沿用原日期、分类或工作区，未移动的任务仍可见',async()=>{
  for(const manual of [false,true]){
    const moved=task(1),kept=task(2),plain=task(3);
    const {service,disk}=fixture([moved,kept,plain]);
    if(manual){
      for(const row of [moved,kept,plain])await service.bind(row.id);
    }else await service.setScope(notebook,true);
    const fields={workId,due:'2000-01-01',category:'阅读'};
    for(const row of [moved,kept])await service.update(row,fields);
    const state=await service.read(),writes=disk.saves;
    const source=manual?'manual':'notebook:'+box;
    assert.deepEqual((await service.page(state,'today')).rows,[kept,moved]);
    for(const position of [{rootId:id(600),box},{rootId,box:id(601)}]){
      Object.assign(moved,position);
      assert.deepEqual((await service.page(state,'all')).rows,[plain,kept]);
      assert.deepEqual((await service.page(state,'today')).rows,[kept]);
      assert.deepEqual((await service.page(state,'all',workId)).rows,[kept]);
      assert.deepEqual((await service.page(state,'all',undefined,undefined,undefined,{source,category:'阅读'})).rows,[kept]);
      assert.deepEqual((await service.page(state,'inbox',undefined,undefined,undefined,{source,category:''})).rows,[plain]);
    }
    assert.equal(disk.saves,writes);
    Object.assign(moved,{rootId,box});
    assert.deepEqual((await service.page(state,'today')).rows,[kept,moved]);
  }
});

test('今天包含逾期，优先显示同一截止时间的重要事项，完成状态和实际位置以原生块为准', async t => {
  t.mock.timers.enable({ apis:['Date'], now:new Date(2027, 0, 1, 23, 59) });
  const rows = Array.from({ length:6 }, (_, i) => task(i + 1));
  const { service } = fixture(rows);
  await service.setScope(scope, true);
  const dates = ['2026-12-31', '2027-01-01T23:59', '2027-01-01T23:59', '2027-01-02', '2027-01-01', '2027-01-01'];
  await Promise.all(rows.map((row,i) => service.update(row, { due:dates[i], important:i === 1, workId })));
  const state = await service.read();
  rows[4].done = true;
  rows[5].rootId = id(600);
  assert.deepEqual((await service.page(state, 'today')).rows, rows.slice(0,3));
  assert.deepEqual((await service.page(state, 'later')).rows, [rows[3]]);
  assert.deepEqual((await service.page(state, 'done', workId)).rows, [rows[4]]);
});

test('大量过滤结果每次至多读取三批，空页后可从游标继续并取回剩余任务', async () => {
  for (const view of ['inbox', 'today'] as const) {
    const rows = Array.from({ length:150 }, (_, i) => task(i + 1, { done:view === 'today' && i >= 6 }));
    const state:TodoState = { schema:1, scopes:[scope], items:{} };
    for (const [i,row] of rows.entries()) {
      state.items[row.id] = { rootId, box, due:'2000-01-01', workId:i >= 6 ? workId : undefined };
    }
    const { service, queries } = fixture(rows, state);
    const first = await service.page(await service.read(), view);
    assert.deepEqual(first.rows, []);
    assert.equal(first.next, id(7));
    assert.deepEqual(queries.map(q => q.limit), [48, 48, 48]);
    const last = await service.page(state, view, undefined, first.next);
    assert.deepEqual(last.rows, rows.slice(0,6).reverse());
    assert.equal(last.next, undefined);
    assert.equal(queries.length, 4);
  }
});

test('损坏的配置拒绝读取和覆盖，无效截止日期不会先写入原生块', async () => {
  for (const raw of [
    '{broken', { schema:2, scopes:[], items:{} },
    { schema:1, scopes:[{ ...scope, id:'错误' }], items:{} },
    { schema:1, scopes:[], items:{ [id(1)]:{ rootId, box, due:'2027-02-29' } } },
  ]) {
    const { service, disk, calls } = fixture([], raw);
    await assert.rejects(service.read(), /保留原数据/);
    await assert.rejects(service.setScope(scope, true), /保留原数据/);
    await assert.rejects(service.add({ notebook:box, title:'新任务', fields:{} }), /保留原数据/);
    await assert.rejects(service.add({ parent:task(1), title:'子任务', fields:{} }), /保留原数据/);
    assert.equal(disk.saves, 0);
    assert.deepEqual(calls, []);
  }
  const { service, calls } = fixture();
  for (const due of ['2027-02-29', '2027-01-01T24:00', '2027-01-01T03:60']) {
    await assert.rejects(service.add({ notebook:box, title:'新任务', fields:{ due } }), /日期/);
  }
  assert.deepEqual(calls, []);
});

test('已创建的任务在附加信息写入失败后返回原块及警告，不重试原生写入', async () => {
  const { service, disk, calls } = fixture();
  disk.failAt = 3;
  const result = await service.add({ title:'核对账单', notebook:box, fields:{ workId, important:true } });
  assert.deepEqual(result.task, task(1, { title:'核对账单' }));
  assert.match(result.warning ?? '', /已写入思源.*勿重复/);
  assert.deepEqual(calls, ['inbox', 'create']);
  const saved = await service.read();
  assert.deepEqual(saved.items, {});
  assert.deepEqual((await service.page(saved, 'all')).rows, [result.task]);
});

test('已撤回的任务不允许沿用旧面板继续勾选、分配或新建子任务', async () => {
  const parent=task(1);
  const {service,calls}=fixture([parent]);
  await service.setScope(scope,true);
  await service.setScope(scope,false);
  await assert.rejects(service.add({parent,title:'补充',fields:{}}),/移出收集范围/);
  await assert.rejects(service.toggle(parent),/移出收集范围/);
  await assert.rejects(service.update(parent,{workId}),/移出收集范围/);
  assert.deepEqual(calls,[]);
});

test('保留首次创建的文档身份，设置写入失败不会再次新建收集箱',async()=>{
  const {service,disk,calls,storage}=fixture();
  disk.failAt=1;
  await assert.rejects(service.add({title:'新增',notebook:box,fields:{}}));
  assert.deepEqual(calls,[]);
  disk.failAt=3;
  const reserved:string[]=[];
  const create=service.kernel.createInbox;
  service.kernel.createInbox=async(book,target,title)=>{
    assert.ok(target);
    assert.equal(title,'收集箱');
    if(reserved.includes(target))return {id:target,box:book,title:'收集箱'};
    reserved.push(target);
    return create(book,target,title);
  };
  await assert.rejects(service.add({title:'新增',notebook:box,fields:{}}));
  assert.equal((await service.read()).pendingInbox?.id,rootId);
  const again=new TodoService(storage,service.kernel,()=>id(606));
  await again.add({title:'新增',fields:{}});
  assert.deepEqual(reserved,[rootId]);
  assert.deepEqual(calls,['inbox','create']);
  assert.equal((await service.read()).pendingInbox,undefined);
});

test('已有收集箱或用户自定义名称原样沿用，旧版未完成的创建保留原 ID、标题和用户任务内容',async()=>{
  for(const title of ['待办收集箱','我的待办笔记']){
    const inbox={id:rootId,box,title};
    const state={schema:1,inbox,scopes:[],items:{}};
    const f=fixture([],state);
    assert.deepEqual(await f.service.inbox(),inbox);
    const row=await f.service.add({title:'原文里的待办',fields:{}});
    assert.equal(row.task.title,'原文里的待办');
    assert.deepEqual(f.calls,['create']);
    assert.equal(f.disk.saves,0);
  }
  const pendingInbox={id:rootId,box,title:'待办收集箱'};
  const f=fixture([],{schema:1,pendingInbox,scopes:[],items:{}});
  assert.deepEqual(await f.service.inbox(),pendingInbox);
  assert.deepEqual(await f.service.inbox(),pendingInbox);
  assert.deepEqual(f.calls,['inbox']);
  assert.deepEqual(f.disk.raw,{schema:1,inbox:pendingInbox,scopes:[],items:{}});
});

test('收集箱预留名称异常、回执不符或创建期间预留改变时，不写任务、不覆盖原记录',async()=>{
  const pendingInbox={id:rootId,box,title:'待办收集箱'};
  for(const problem of ['invalid','mismatch','changed']){
    const state={schema:1,pendingInbox:problem==='invalid'?{...pendingInbox,title:'我的文档'}:pendingInbox,scopes:[],items:{}};
    const f=fixture([],state);
    const changed={...pendingInbox,title:'收集箱'};
    let dispatched=false;
    f.service.kernel.createInbox=async()=>{
      dispatched=true;
      if(problem==='changed')f.disk.raw={...state,pendingInbox:changed};
      return problem==='mismatch'?changed:pendingInbox;
    };
    await assert.rejects(f.service.add({title:'任务内容',fields:{}}));
    assert.equal(dispatched,problem!=='invalid');
    assert.deepEqual(f.calls,[]);
    assert.equal(f.disk.saves,0);
    assert.deepEqual(f.disk.raw,problem==='changed'?{...state,pendingInbox:changed}:state);
  }
});


test('搜索跨页但限定当前标签、工作区和收集范围，不创建索引或保存查询词',async()=>{
  const rows=Array.from({length:160},(_,i)=>task(i+1,{title:i<3?'合同复核':'回信'}));
  const state:TodoState={schema:1,scopes:[scope],items:{}};
  for(const row of rows) state.items[row.id]={rootId,box,workId,due:'2000-01-01'};
  state.items[rows[1].id].workId=id(307);
  rows[2].done=true;
  const {service,disk,queries}=fixture(rows,state);
  assert.deepEqual((await service.page(state,'all',undefined,undefined,'合同')).rows,[rows[1],rows[0]]);
  const dated=await service.page(state,'today',workId,undefined,'合同');
  assert.deepEqual(dated.rows,[]);
  assert.ok(dated.next);
  assert.equal(queries.length,4);
  const next=await service.page(state,'today',workId,dated.next,'合同');
  assert.deepEqual(next.rows,[rows[0]]);
  const done=await service.page(state,'done',workId,undefined,'合同');
  assert.ok(done.next);
  assert.deepEqual((await service.page(state,'done',workId,done.next,'合同')).rows,[rows[2]]);
  assert.ok(queries.every(q=>q.search==='合同'));
  const count=queries.length;
  assert.deepEqual((await service.page({...state,scopes:[]},'all',workId,undefined,'合同')).rows,[]);
  assert.equal(queries.length,count);
  assert.equal(disk.saves,0);
});

test('来源、日期、重要和工作区条件先取交集，不查询其他来源或已撤回的 ID',async()=>{
  const outside=id(903),far='2099-12-25';
  const rows=[task(1),task(2),task(3,{rootId:outside}),task(4),task(5),task(6)];
  const state:TodoState={schema:1,scopes:[scope,notebook],items:{}};
  for(const row of rows) state.items[row.id]={rootId:row.rootId,box,due:far+'T12:00',important:true,workId};
  state.items[id(2)].due='2099-12-26';
  state.items[id(3)].manual=true;
  state.items[id(4)].important=false;
  delete state.items[id(5)].workId;
  state.items[id(6)].rootId=outside;
  const {service,queries}=fixture(rows,state);
  const filter={source:'document:'+rootId,day:far,important:true};
  assert.deepEqual((await service.page(state,'later',workId,undefined,undefined,filter)).rows,[rows[0]]);
  assert.deepEqual(queries[0].ids,[id(1)]);
  assert.deepEqual((await service.page(state,'all',undefined,undefined,undefined,{source:'manual'})).rows,[rows[2]]);
  assert.deepEqual(queries[1].ids,[id(3)]);
  state.scopes=[notebook];
  assert.deepEqual((await service.page(state,'later',workId,undefined,undefined,filter)).rows,[]);
  assert.deepEqual((await service.page(state,'all',undefined,undefined,undefined,{source:filter.source})).rows,[]);
  assert.equal(queries.length,2);
});

test('按来源浏览不混入单独收集，按重要筛选跨页无重复、无漏项',async()=>{
  const rows=Array.from({length:550},(_,i)=>task(i));
  const state:TodoState={schema:1,scopes:[scope],items:{}};
  for(let i=0;i<rows.length;i++) state.items[rows[i].id]={rootId,box,manual:i===2,important:i%2===0,due:'2098-04-'+String(i%27+1).padStart(2,'0')};
  const {service,queries}=fixture(rows,state);
  await service.page(state,'all',undefined,undefined,undefined,{source:'document:'+rootId});
  assert.deepEqual(queries[0].ids,[]);
  assert.deepEqual(queries[0].scopes,[scope]);
  const seen:string[]=[];
  let cursor:string|undefined;
  do {
    const page=await service.page(state,'all',undefined,cursor,undefined,{important:true});
    assert.ok(page.rows.length<=48);
    seen.push(...page.rows.map(t=>t.id));
    cursor=page.next;
  }while(cursor && seen.length<=550);
  const sorted=rows.filter(t=>state.items[t.id].important).map(t=>t.id).sort((a,b)=>state.items[a].due!.localeCompare(state.items[b].due!)||b.localeCompare(a));
  assert.deepEqual(seen,sorted);
});

test('笔记关联和多窗口修改按字段合并，同一字段冲突不会覆盖新安排',async()=>{
  const row=task(99);
  const {service}=fixture([row],{schema:1,scopes:[scope],items:{}});
  service.kernel.document=async()=>({id:rootId,title:'关联笔记',box});
  const base=(await service.read()).items[row.id];
  await service.update(row,{important:true});
  await service.saveDraft(row,base,{due:'2099-06-20'},id(10));
  const m=(await service.read()).items[row.id];
  assert.equal(m.source,id(10));assert.equal(m.important,true);
  await assert.rejects(service.saveDraft(row,base,{due:'2099-06-21'},undefined),/其他位置/);
  assert.equal((await service.read()).items[row.id].due,'2099-06-20');
  await service.saveDraft(row,m,m,undefined);
  assert.equal((await service.read()).items[row.id].source,undefined);
  await assert.rejects(service.saveDraft({...row,title:'旧标题'},m,m,undefined),/变化/);
});

test('时间段保留在本地任务元数据中，非法时段会在创建原生块前被拒绝',async()=>{
  const {service,calls,disk}=fixture();
  const due='2028-02-29T17:15';
  for(const fields of [{endTime:'18:00'},{due:due.slice(0,10),endTime:'18:00'},
    ...['','5:00','17:14','17:15','18:60','24:01','18:00:00','2028-03-01T02:00'].map(endTime=>({due,endTime}))]){
    await assert.rejects(service.add({title:'专注',notebook:box,fields}),/结束时间/);
  }
  assert.deepEqual(calls,[]);
  assert.equal(disk.saves,0);
  const {task}=await service.add({title:'专注',notebook:box,fields:{due,endTime:'24:00'}});
  const current=(await service.read()).items[task.id];
  assert.deepEqual(current,{rootId,box,due,endTime:'24:00'});
  assert.deepEqual(calls,['inbox','create']);
  const saved=await service.reschedule(task,current,{due:'2028-02-29'});
  assert.deepEqual(saved.items[task.id],{rootId,box,due:'2028-02-29'});
  const cleared=await service.reschedule(task,saved.items[task.id],{});
  assert.equal(cleared.items[task.id],undefined);
});

test('日历只移动排期，保留单独收集授权、关联来源和其他窗口的修改',async()=>{
  const row=task(17),due='2028-01-02T09:00',endTime='09:30';
  const {service,calls}=fixture([row]);
  const {state}=await service.bind(row.id);
  const base=state.items[row.id];
  await service.update(row,{workId,important:true},{source:id(34)});
  const moved=await service.reschedule(row,base,{due,endTime});
  assert.deepEqual(moved.items[row.id],{...base,source:id(34),workId,important:true,due,endTime});
  const changed=await service.reschedule(row,moved.items[row.id],{due:'2028-01-04'});
  assert.deepEqual(changed.items[row.id],{...base,source:id(34),workId,important:true,due:'2028-01-04'});
  const removed=await service.reschedule(row,changed.items[row.id],{});
  assert.deepEqual(removed.items[row.id],{...base,source:id(34),workId,important:true});
  assert.deepEqual(calls,['get','get','get','get']);
});

test('日历和详情的开始及结束时间一起校验，拒绝交叉覆盖，其他字段可合并',async()=>{
  const row=task(24),due='2028-02-01T08:00';
  const {service,disk}=fixture([row]);
  await service.setScope(scope,true);
  const original=(await service.reschedule(row,undefined,{due,endTime:'09:00'})).items[row.id];
  const newer=(await service.reschedule(row,original,{due,endTime:'10:00'})).items[row.id];
  const saves=disk.saves;
  await assert.rejects(service.saveDraft(row,original,{due:'2028-02-03T08:00',endTime:'09:00'}),/其他位置/);
  await assert.rejects(service.reschedule(row,original,{due:'2028-01-28T09:00',endTime:'10:00'}),/其他位置/);
  await assert.rejects(service.reschedule(row,newer,{due,endTime:'06:00'}),/结束时间/);
  assert.equal(disk.saves,saves);
  const flagged=await service.saveDraft(row,original,{due,important:true});
  assert.deepEqual(flagged.items[row.id],{...newer,important:true});
  const moved=await service.saveDraft(row,flagged.items[row.id],{...flagged.items[row.id],due:'2028-02-02T08:00'});
  await assert.rejects(service.reschedule(row,flagged.items[row.id],{due,endTime:'11:00'}),/其他位置/);
  const single=await service.saveDraft(row,moved.items[row.id],{...moved.items[row.id],endTime:undefined});
  assert.deepEqual(single.items[row.id],{rootId,box,due:'2028-02-02T08:00',important:true});
});

test('已移动、删除、改写或不再收集的原生任务不可被旧日历排期',async()=>{
  const row=task(45),other=id(99),due='2028-02-02T08:00';
  const {service,disk}=fixture([row]);
  await service.setScope(scope,true);
  const base=(await service.update(row,{due})).items[row.id];
  const saves=disk.saves;
  const move={due:'2028-02-03T08:00',endTime:'08:15'};
  for(const change of [{rootId:other},{box:other},{title:'已改名'},{done:true},{parentId:other},{updated:'20261220120000'},{id:other}]){
    await assert.rejects(service.reschedule({...row,...change},base,move),/变化/);
  }
  await assert.rejects(service.reschedule(row,{...base,rootId:other},move),/变化/);
  assert.equal(disk.saves,saves);
  await service.setScope(scope,false);
  await assert.rejects(service.reschedule(row,base,move),/移出收集范围/);
  assert.equal(disk.saves,saves+1);
  assert.equal((await service.read()).items[row.id].due,due);
});

test('同一排期并发拖动只写入一次，过期的撤销也不能回滚新时段',async()=>{
  const row=task(100);
  const {service,disk}=fixture([row]);
  await service.setScope(scope,true);
  const initial={due:'2028-02-29T08:30',endTime:'10:00'};
  const base=(await service.update(row,initial)).items[row.id];
  const saves=disk.saves;
  const targets=[{due:'2028-02-29T08:30',endTime:'10:30'},{due:'2028-03-01T09:00',endTime:'10:30'}];
  const outcomes=await Promise.allSettled(targets.map(next=>service.reschedule(row,base,next)));
  assert.equal(outcomes.filter(item=>item.status==='fulfilled').length,1);
  const winner=targets[outcomes.findIndex(item=>item.status==='fulfilled')];
  const latest=(await service.read()).items[row.id];
  assert.deepEqual(latest,{rootId,box,...winner});
  await service.reschedule(row,latest,winner);
  assert.equal(disk.saves,saves+1);
  await service.reschedule(row,latest,{due:'2028-03-03'});
  await assert.rejects(service.reschedule(row,latest,initial),/其他位置/);
  assert.deepEqual((await service.read()).items[row.id],{rootId,box,due:'2028-03-03'});
});

test('备注只存在本地附加信息中，超长输入在创建前拦截，旧客户端和拖放保留备注',async()=>{
  const {service,calls}=fixture();
  for(const note of ['x'.repeat(501),'包含\x00字符',42 as unknown as string]){
    await assert.rejects(service.add({title:'读书',notebook:box,fields:{note}}),/备注/);
  }
  assert.deepEqual(calls,[]);
  const note='准备\n两个例子';
  const {task}=await service.add({title:'读书',notebook:box,fields:{note:' '+note+'  ',important:true}});
  assert.equal(task.title,'读书');
  const item=async()=>(await service.read()).items[task.id];
  assert.deepEqual(await item(),{rootId,box,important:true,note});
  await service.reschedule(task,await item(),{due:'2032-02-29'});
  assert.deepEqual(await item(),{rootId,box,important:true,note,due:'2032-02-29'});
  await service.update(task,{important:true});
  await service.saveDraft(task,await item(),{important:false});
  assert.deepEqual(await item(),{rootId,box,note});
  await service.saveDraft(task,await item(),{note:'  '});
  assert.equal(await item(),undefined);
});

test('日历和任务对同一备注的冲突写入原子拒绝，独立星标、来源和时间调整可合并',async()=>{
  const {service,disk}=fixture();
  const due='2031-11-01';
  const {task}=await service.add({title:'复习',notebook:box,fields:{due,workId,note:'查资料'},source:id(537)});
  const item=async()=>(await service.read()).items[task.id];
  const original=await item();
  const later='2031-11-03';
  await service.reschedule(task,original,{due:later});
  await service.reschedule(task,original,{due,note:'对照原文',important:true});
  assert.deepEqual(await item(),{...original,due:later,important:true,note:'对照原文'});
  const saves=disk.saves;
  await assert.rejects(service.reschedule(task,original,{due,note:'另一个版本',category:'旧'}),/其他位置/);
  await assert.rejects(service.saveDraft(task,original,{due,note:'',important:true},undefined),/其他位置/);
  assert.equal(disk.saves,saves);
  const latest=await item();
  await service.saveDraft(task,latest,{...latest,note:'新版本'},latest.source);
  await service.reschedule(task,latest,{due:later,important:false});
  assert.deepEqual(await item(),{...original,due:later,note:'新版本'});
  await service.reschedule(task,await item(),{note:undefined});
  assert.deepEqual(await item(),{rootId,box,source:id(537),workId});
});
