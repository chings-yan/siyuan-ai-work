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

test('调整任务层级复核项目、文档与收集范围，不重建任务或重写备注、时间和提醒',async()=>{
  const source=task(1),target=task(2),child=task(3,{parentId:source.id});
  const meta={rootId,box,workId};
  const state:TodoState={schema:1,scopes:[scope],items:{
    [source.id]:{...meta,note:'保留备注',due:'2027-02-01T12:00',repeat:'daily',reminder:'plan'},
    [target.id]:{...meta},[child.id]:{...meta}
  }};
  const {service,disk,calls}=fixture([source,target,child],state);
  await assert.rejects(service.reparent(source,target,workId),/无法调整层级/);
  let writes=0;
  service.kernel.reparent=async (row,parent,checkChild)=>{
    checkChild!(child.id);
    writes++;
    return {...row,updated:'20261219130000',parentId:parent?.id};
  };
  await assert.rejects(service.reparent(source,target,id(800)),/同一项目/);
  await assert.rejects(service.reparent(source,child,workId),/自己的子任务/);
  await assert.rejects(service.reparent(source,{...target,box:id(701)},workId),/同一文档/);
  state.items[target.id].workId=id(700);
  await assert.rejects(service.reparent(source,target,workId),/同一项目/);
  state.items[target.id].workId=workId;
  state.items[child.id].workId=id(700);
  await assert.rejects(service.reparent(source,target,workId),/同一项目/);
  state.items[child.id].workId=workId;
  state.scopes=[];
  await assert.rejects(service.reparent(source,target,workId),/收集范围/);
  assert.equal(writes,0);
  state.scopes=[scope];
  const nested=await service.reparent(source,target,workId);
  assert.equal(nested.parentId,target.id);
  assert.equal((await service.reparent(nested,null,workId)).parentId,undefined);
  assert.equal(writes,2);
  assert.equal(disk.saves,0);
  assert.deepEqual(calls,[]);
  assert.deepEqual(await service.read(),state);
  service.kernel.reparent=async row=>row;
  await assert.rejects(service.reparent(source,target,workId),/确认移动结果/);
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

import {advance,deadlineOf,rowTime} from '../src/todos/timing.ts';
import {todayKey,dayOffset} from '../src/todos/date.ts';

test('计划、截止与逾期共用同一个投影，双日期只列一次，旧日期继续有效',async()=>{
  const today=todayKey(),tomorrow=dayOffset(1),yesterday=dayOffset(-1);
  const rows=Array.from({length:7},(_,i)=>task(i+1));
  const {service}=fixture(rows);
  await service.setScope(scope,true);
  const dates=[
    {due:today,deadline:tomorrow},{due:yesterday,deadline:''},{due:yesterday,deadline:today},
    {deadline:yesterday},{due:today,deadline:today},{due:yesterday},{due:tomorrow,deadline:dayOffset(2)}
  ];
  for(const [i,row] of rows.entries())await service.update(row,dates[i]);
  const state=await service.read();
  const ids=async(view:'today'|'later'|'unscheduled',day?:string)=>(await service.page(state,view,undefined,undefined,undefined,{day})).rows.map(t=>t.id).sort();
  assert.deepEqual(await ids('today'),[1,3,4,5,6].map(id));
  assert.deepEqual(await ids('later'),[1,7].map(id));
  assert.deepEqual(await ids('later',dayOffset(2)),[id(7)]);
  assert.deepEqual(await ids('unscheduled'),[id(4)]);
  assert.equal(rowTime(dates[1],'all',today)?.prefix,'原计划 ');
  assert.equal(deadlineOf(dates[1]),undefined);
  assert.equal(deadlineOf(dates[5]),yesterday);
});

test('计划改期保留截止与提醒，移出后截止独立存在，丢失依赖的计划提醒不会再响',async()=>{
  const row=task(2),{service}=fixture([row]);
  await service.setScope(scope,true);
  const deadline='2028-02-11T17:00';
  const base=(await service.update(row,{due:'2028-02-09T14:00',deadline,reminder:'deadline-15'})).items[row.id];
  const moved=(await service.reschedule(row,base,{due:'2028-02-10T09:00'})).items[row.id];
  assert.equal(moved.deadline,deadline);assert.equal(moved.reminder,'deadline-15');
  const unplanned=(await service.reschedule(row,moved,{})).items[row.id];
  assert.equal(unplanned.due,undefined);assert.equal(unplanned.deadline,deadline);
  assert.equal(unplanned.reminder,'deadline-15');
  const planned=(await service.reschedule(row,unplanned,{due:'2028-02-10',reminder:'plan'})).items[row.id];
  assert.equal((await service.reschedule(row,planned,{})).items[row.id].reminder,undefined);
  await assert.rejects(service.add({title:'非法提醒',fields:{reminder:'plan'}}),/计划日期/);
  await assert.rejects(service.add({title:'非法重复',fields:{repeat:'daily'}}),/日期/);
});

test('同一期只前进一次，保留原任务与子任务关系，跳过和撤销按发生次序核对',async()=>{
  const row=task(2,{parentId:id(1)}),{service,storage,calls}=fixture([row]);
  await service.setScope(scope,true);
  const base=(await service.update(row,{repeat:'weekly',due:'2028-01-05T09:00',endTime:'10:30',deadline:'2028-01-07T17:00',note:'要点',reminder:'plan-15'})).items[row.id];
  const other=new TodoService(storage,service.kernel);
  const attempts=await Promise.allSettled([service.toggle(row,undefined,base),other.toggle(row,undefined,base)]);
  const ok=attempts.filter(v=>v.status==='fulfilled');
  assert.equal(ok.length,1);
  const saved=ok[0].value;
  assert.equal(saved.id,row.id);assert.equal(saved.parentId,id(1));assert.equal(saved.advancedTo,'2028-01-12T09:00');
  const next=(await service.read()).items[row.id];
  assert.deepEqual(next,{...base,occurrence:1,lastDay:todayKey(),lastAction:'complete',due:'2028-01-12T09:00',deadline:'2028-01-14T17:00'});
  const skipped=await other.toggle(row,undefined,next,true);
  assert.equal(skipped.advancedTo,'2028-01-19T09:00');
  await assert.rejects(service.toggle(saved),/变化/);
  await other.toggle(skipped);
  assert.deepEqual((await service.read()).items[row.id],next);
  await service.toggle(saved);
  assert.deepEqual((await service.read()).items[row.id],base);
  assert.ok(!calls.includes('create'));
});

test('月底重复可恢复原日期，重新安排后撤销恢复月末锚点，解除手动收集不回滚已完成的一期',async()=>{
  const row=task(1),{service}=fixture([row]);
  await service.setScope(scope,true);
  const m=(await service.update(row,{due:'2028-01-31',deadline:'',repeat:'monthly'},{manual:true})).items[row.id];
  await service.toggle(row,undefined,m);
  const feb=(await service.read()).items[row.id];
  assert.equal(feb.due,'2028-02-29');
  const edit=(await service.reschedule(row,feb,{due:'2028-02-27'})).items[row.id];
  const undo=(await service.reschedule(row,edit,{due:feb.due},undefined,feb)).items[row.id];
  assert.deepEqual(undo,feb);
  assert.equal((await service.toggle(row,undefined,undo)).advancedTo,'2028-03-31');
  await service.unbind(row);
  const after=(await service.read()).items[row.id];
  assert.equal(after.due,'2028-03-31');assert.equal(after.manual,undefined);
  assert.equal(advance({...after,repeat:'after-7'},false,'2028-04-01').due,'2028-04-08');
});

test('批量更新只核对本页、只写一次，支持跨窗口合并其他字段并原子拒绝并发改期',async()=>{
  const rows=[task(2),task(1)],{service,disk,queries}=fixture(rows);
  await service.setScope(scope,true);
  await service.update(rows[0],{due:'2028-01-05T14:20',endTime:'14:50',important:true,reminder:'plan'});
  const baseline=await service.read();
  const saves=disk.saves;
  const changed=await service.batch(rows,baseline,{kind:'date',day:'2028-01-04'});
  assert.equal(queries.length,1);assert.equal(queries[0].limit,2);assert.equal(disk.saves,saves+1);
  assert.equal(changed.items[id(2)].deadline,'2028-01-05T14:20');
  assert.equal(changed.items[id(2)].due,'2028-01-04T14:20');assert.equal(changed.items[id(2)].endTime,'14:50');
  assert.equal(changed.items[id(1)].deadline,'');
  await assert.rejects(service.batch([...rows].reverse(),baseline,{kind:'date',day:'2028-01-06'}),/变化/);
  assert.deepEqual(await service.read(),changed);
  const named=await service.batch(rows,baseline,{kind:'category',category:'阅读'});
  assert.equal(named.items[id(2)].due,changed.items[id(2)].due);
  const assigned=await service.batch(rows,named,{kind:'work',workId});
  assert.equal(assigned.items[id(1)].category,'阅读');assert.equal(assigned.items[id(2)].workId,workId);
  await assert.rejects(service.batch(rows,named,{kind:'work'}),/变化/);
  assert.deepEqual(await service.read(),assigned);
});

test('批量指定开始时间保留各自时长、提醒、截止和每月重复日，空时间只改日期',async()=>{
  const rows=[task(1),task(2),task(3),task(4)],{service,queries,disk}=fixture(rows);
  await service.setScope(scope,true);
  const jan=(await service.update(rows[0],{due:'2028-01-31T08:05',endTime:'09:13',repeat:'monthly',reminder:'plan-15',deadline:''})).items[id(1)];
  await service.toggle(rows[0],undefined,jan);
  await service.update(rows[1],{due:'2028-02-12T23:15',endTime:'24:00',important:true});
  await service.update(rows[2],{due:'2028-02-25',deadline:'2028-03-01T16:00',reminder:'deadline'});
  const original=await service.read(),saves=disk.saves;
  const aligned=await service.batch(rows,original,{kind:'date',day:'2028-02-29',clock:'22:52'});
  assert.equal(disk.saves,saves+1);assert.equal(queries.length,1);
  const item=(n:number)=>aligned.items[id(n)];
  for(const row of rows)assert.equal(aligned.items[row.id].due,'2028-02-29T22:52');
  assert.equal(item(1).endTime,'24:00');assert.equal(item(1).reminder,'plan-15');
  assert.equal(advance(item(1),false).due,'2028-03-31T22:52');
  assert.equal(item(2).endTime,'23:37');assert.equal(item(2).deadline,'2028-02-12T23:15');
  assert.equal(item(3).endTime,undefined);assert.equal(item(3).deadline,'2028-03-01T16:00');
  assert.equal(item(3).reminder,'deadline');assert.equal(item(4).deadline,'');
  assert.equal(item(4).endTime,undefined);
  const moved=await service.batch(rows,aligned,{kind:'date',day:'2028-03-03',clock:''});
  assert.equal(moved.items[id(1)].due,'2028-03-03T22:52');
  assert.equal(moved.items[id(1)].endTime,'24:00');
  assert.equal(advance(moved.items[id(1)],false).due,'2028-04-03T22:52');
});

test('批量时间不完整时不查询内核，任一项跨天或被其他窗口改期时整批不写入',async()=>{
  const rows=[task(1),task(2)],{service,disk,queries}=fixture(rows);
  await service.setScope(scope,true);
  const before=await service.update(rows[1],{due:'2028-02-03T12:00',endTime:'13:00',deadline:''});
  const saves=disk.saves;
  const align=(clock:string)=>service.batch(rows,before,{kind:'date',day:'2028-02-04',clock});
  for(const clock of ['24:00','12:60','9:00','12:34:00'])await assert.rejects(align(clock),/开始时间/);
  assert.equal(queries.length,0);
  await assert.rejects(align('23:01'),/跨天/);
  assert.equal(disk.saves,saves);
  assert.deepEqual(await service.read(),before);
  const after=await service.batch([rows[1]],before,{kind:'date',day:'2028-02-03',clock:'00:00'});
  assert.equal(after.items[id(2)].endTime,'01:00');
  await assert.rejects(align('15:30'),/变化/);
  assert.equal(disk.saves,saves+1);
  assert.deepEqual(await service.read(),after);
});

test('只有任务完成、推进或跳过本次写入成功后才结束原有专注，撤销和失败均不操作',async()=>{
  const a=task(1);
  const {service}=fixture([a]);
  await service.setScope(scope,true);
  let ends=0;
  service.captureCompletion=key=>async()=>{assert.equal(key,a.id);ends++;};
  await assert.rejects(service.toggle(a),/不应更改完成状态/);
  assert.equal(ends,0);
  service.kernel.toggle=async(row,done)=>({...row,done});
  const done=await service.toggle(a);
  assert.equal(ends,1);
  await service.toggle(done);assert.equal(ends,1);
  await service.update(a,{due:'2026-12-31',repeat:'weekly'});
  const rolled=await service.toggle(a);
  assert.equal(ends,2);
  await service.toggle(rolled);assert.equal(ends,2);
  await service.toggle(a,undefined,undefined,true);
  assert.equal(ends,3);
});

test('两个窗口同时完成与跳过同一期，只写入一次，后来的不同操作不被旧撤销回滚',async()=>{
  const row=task(1),{service,storage,disk,calls}=fixture([row]);
  await service.setScope(scope,true);
  const before=(await service.update(row,{due:'2026-12-25',deadline:'',repeat:'week-135',reminder:'plan-1440'})).items[row.id];
  // Different adapters, same file and browser lock. No shared in-memory queue.
  const other=new TodoService(globalThis.navigator?.locks?{...storage}:storage,service.kernel);
  const completed:string[]=[];
  service.onCompleted=other.onCompleted=(key,m)=>{completed.push(key);assert.deepEqual(m,before);};
  const saves=disk.saves;
  const results=await Promise.allSettled([service.toggle(row,undefined,before),other.toggle(row,undefined,before,true)]);
  const ok=results.filter(v=>v.status==='fulfilled');
  assert.equal(ok.length,1);
  assert.equal(ok[0].value.advancedTo,'2026-12-28');
  assert.equal(disk.saves,saves+1);
  assert.deepEqual(completed,[row.id]);
  await service.toggle(ok[0].value);
  assert.deepEqual(completed,[row.id]);
  const skip=results[0].status==='fulfilled';
  const current=await other.toggle(row,undefined,before,skip);
  assert.equal(current.advancedTo,'2026-12-28');
  await assert.rejects(service.toggle(ok[0].value),/变化/);
  assert.equal((await service.read()).items[row.id].lastAction,skip?'skip':'complete');
  await service.toggle(current);
  assert.deepEqual((await service.read()).items[row.id],before);
  assert.deepEqual(completed,[row.id,row.id]);
  assert.ok(!calls.includes('create'));
});

test('日期相同也不能跨期改规则和提醒，备注可以单独合并',async()=>{
  const row=task(1),{service,disk}=fixture([row]);
  await service.setScope(scope,true);
  const due=dayOffset(3)+'T13:00';
  const base=(await service.update(row,{repeat:'after-3',due,reminder:'plan-60',deadline:''})).items[row.id];
  const advanced=await service.toggle(row,undefined,base);
  assert.equal(advanced.advancedTo,due);
  const saves=disk.saves;
  await assert.rejects(service.saveDraft(row,base,{...base,repeat:'week-12345'}),/其他位置/);
  await assert.rejects(service.reschedule(row,base,{due,reminder:'plan-1440'}),/其他位置/);
  await assert.rejects(service.reschedule(row,base,{due:dayOffset(4)}),/其他位置/);
  await assert.rejects(service.toggle(row,undefined,base),/变化/);
  assert.equal(disk.saves,saves);
  const merged=(await service.saveDraft(row,base,{...base,note:'下一次复习'})).items[row.id];
  assert.equal(merged.occurrence,1);
  assert.equal(merged.note,'下一次复习');
  await service.toggle(advanced);
  assert.deepEqual((await service.read()).items[row.id],{...base,note:merged.note});
});

test('固定星期任务改了提醒，旧日历、批量改期和跳过撤销都不会改动新设置',async()=>{
  const row=task(1),{service,disk}=fixture([row]);
  await service.setScope(scope,true);
  const base=(await service.update(row,{repeat:'week-246',due:'2030-05-20',reminder:'plan'})).items[row.id];
  const receipt=await service.toggle(row,undefined,base,true);
  const older=await service.read(),m=older.items[row.id];
  const updated=await service.reschedule(row,m,{due:m.due,reminder:'plan-60'});
  const saves=disk.saves;
  await assert.rejects(service.toggle(receipt),/变化/);
  await assert.rejects(service.batch([row],older,{kind:'date',day:'2030-05-27'}),/变化/);
  await assert.rejects(service.reschedule(row,m,{due:'2030-05-23'}),/其他位置/);
  assert.equal(disk.saves,saves);
  assert.deepEqual(await service.read(),updated);
});

test('只有提醒任务成功完成或跳过才取消本次稍后提醒，失败与撤销保持原状',async()=>{
  const a=task(1),{service,disk}=fixture([a]);
  await service.setScope(scope,true);
  const cancellations:string[]=[];
  service.onCompleted=(key,meta)=>cancellations.push(key+' '+meta.reminder);
  await service.update(a,{due:'2030-06-01',reminder:'plan-60'});
  await assert.rejects(service.toggle(a));
  assert.deepEqual(cancellations,[]);
  service.kernel.toggle=async(row,done)=>({...row,done});
  const done=await service.toggle(a);
  await service.toggle(done);
  assert.deepEqual(cancellations,[a.id+' plan-60']);
  await service.update(a,{due:'2030-06-01',repeat:'week-7',reminder:'deadline-1440'});
  disk.failAt=disk.saves+1;
  await assert.rejects(service.toggle(a),/写入失败/);
  const skipped=await service.toggle(a,undefined,undefined,true);
  await service.toggle(skipped);
  assert.deepEqual(cancellations,[a.id+' plan-60',a.id+' deadline-1440']);
});

test('跨日计划只保存一条，今天与指定日期均能查看，旧单日计划可扩展和还原',async()=>{
  const row=task(1),{service,disk}=fixture([row]);
  await service.setScope(scope,true);
  const start=dayOffset(-2)+'T22:30',endDay=dayOffset(2);
  const initial=(await service.update(row,{due:start,endDay,endTime:'06:30'})).items[row.id];
  assert.equal(deadlineOf(initial),undefined);
  const state=await service.read();
  assert.deepEqual(Object.keys(state.items),[row.id]);
  const list=async(view:'today'|'all'|'later',day?:string)=>(await service.page(state,view,undefined,undefined,undefined,{day})).rows;
  assert.deepEqual(await list('today'),[row]);
  assert.deepEqual(await list('all',dayOffset(-1)),[row]);
  assert.deepEqual(await list('later',dayOffset(1)),[row]);
  assert.deepEqual(await list('later',endDay),[row]);
  assert.deepEqual(await list('later',dayOffset(3)),[]);
  const moved=(await service.reschedule(row,initial,{due:todayKey()+'T22:30'})).items[row.id];
  assert.equal(moved.endDay,dayOffset(4));assert.equal(moved.endTime,'06:30');
  const original=(await service.update(row,{due:start})).items[row.id];
  const extended=(await service.reschedule(row,original,{due:start,endDay})).items[row.id];
  assert.equal(extended.deadline,original.due);
  const undone=(await service.reschedule(row,extended,{due:start,deadline:undefined},undefined,original)).items[row.id];
  assert.deepEqual(undone,original);
  const before=disk.saves;
  await assert.rejects(service.reschedule(row,undone,{endDay}),/开始日期/);
  await assert.rejects(service.reschedule(row,undone,{due:start,endDay:dayOffset(-3)}),/不能早于/);
  await assert.rejects(service.reschedule(row,undone,{due:start,endDay:start.slice(0,10),endTime:'06:30'}),/晚于/);
  assert.equal(disk.saves,before);
});

test('月末重复的跨夜任务按相同天数平移，可撤销且旧窗口不能覆盖新排期',async()=>{
  const row=task(1),{service}=fixture([row]);
  await service.setScope(scope,true);
  const base=(await service.update(row,{due:'2028-01-31T23:45',endDay:'2028-02-02',endTime:'01:00',deadline:'2028-02-04',reminder:'plan-15',repeat:'monthly'})).items[row.id];
  const completed=await service.toggle(row,undefined,base);
  const next=(await service.read()).items[row.id];
  assert.deepEqual([next.due,next.endDay,next.endTime,next.deadline],['2028-02-29T23:45','2028-03-02','01:00','2028-03-04']);
  assert.equal(advance(next,false).endDay,'2028-04-02');
  await service.toggle(completed);
  assert.deepEqual((await service.read()).items[row.id],base);
  await service.reschedule(row,base,{due:base.due,endDay:'2028-02-03',endTime:base.endTime});
  await assert.rejects(service.toggle(row,undefined,base),/变化/);
});

test('截图由原生服务创建，回读项目、标签、计划和截止。跨重启、重复截图和未知回执不补写',async()=>{
  const {review,submit}=await import('../src/screenshot/commit.ts');
  const {service,calls}=fixture();
  const data=new Map<string,string>();
  const journal={
    async load(k:string){return data.get(k)??null},
    async reserve(k:string,v:string){if(data.has(k))throw Error();data.set(k,v)}
  };
  const projects=[{id:workId,name:'示例项目',group:'工作'}];
  const result={batchId:'first',drafts:[{id:'crop-1'},{id:'crop-2'}]};
  const row={id:'crop-1',approved:true,title:'交付清单',projectId:workId,category:'工作',
    plannedDate:'2026-12-30',plannedTime:'10:20',dueDate:'2026-12-31',dueTime:'12:00'};
  const rows=[row,{...row,id:'crop-2',title:'确认清单'}];
  const plan=review(result,rows,projects,['工作']);
  const options={service,journal,inbox:{id:rootId,box,title:'收集箱'},projects:async()=>projects,signal:new AbortController().signal};
  assert.equal((await submit(plan,options)).complete,false);
  assert.ok(!calls.includes('create')&&!calls.includes('inbox'));
  await service.inbox(box);
  assert.equal((await submit(plan,{...options,projects:async()=>[]})).results[0].status,'project-changed');
  const saved=await submit(plan,options);
  assert.equal(saved.complete,true);
  assert.equal(calls.filter(c=>c==='create').length,2);
  const first=(await service.read()).items[id(1)];
  assert.deepEqual([first.workId,first.category,first.due,first.deadline],[workId,'工作','2026-12-30T10:20','2026-12-31T12:00']);
  assert.equal((await submit(plan,options)).results[0].status,'already-created');
  assert.ok(!JSON.stringify([...data]).includes('交付清单'));
  const again=review({...result,batchId:'second'},rows,projects,['工作']);
  assert.equal((await submit(again,options)).results[0].status,'duplicate');
  const failed=review({...result,batchId:'third'},rows.map(x=>({...x,title:x.title+'修改'})),projects,['工作']);
  service.kernel.create=async()=>{calls.push('create');throw Error('unknown')};
  assert.deepEqual((await submit(failed,options)).results.map(r=>r.status),['unknown','not-attempted']);
  assert.equal((await submit(failed,options)).results[0].status,'blocked');
  assert.equal(calls.filter(c=>c==='create').length,3);
  assert.throws(()=>review(result,[{...row,approved:false}],projects,['工作']));
  assert.throws(()=>review(result,[{...row,category:'外部'}],projects,['工作']));
});

test('截图只安排计划时不派生截止，附加字段写入失败后只保留一次原生追加',async()=>{
  const {review,submit}=await import('../src/screenshot/commit.ts');
  const {service,calls,disk}=fixture();
  const inbox=await service.inbox(box);
  const records=new Map<string,string>();
  const journal={async load(k:string){return records.get(k)??null},
    async reserve(k:string,v:string){if(records.has(k))throw Error();records.set(k,v)}};
  const opts={service,journal,inbox,projects:async()=>[],signal:new AbortController().signal};
  const plan=(title:string,batchId:string)=>review({batchId,drafts:[{id:'item'}]},
    [{id:'item',approved:true,projectId:null,title,plannedDate:'2026-12-30'}],[],[]);
  assert.ok((await submit(plan('写总结','a'),opts)).complete);
  assert.equal((await service.read()).items[id(1)].deadline,'');
  disk.failAt=disk.saves+1;
  const request=plan('整理材料','b');
  assert.equal((await submit(request,opts)).results[0].status,'unknown');
  assert.equal((await submit(request,opts)).results[0].status,'blocked');
  assert.equal((await submit(plan('整理材料','c'),opts)).results[0].status,'blocked');
  assert.equal(calls.filter(v=>v==='create').length,2);
});
