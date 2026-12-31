import { JSDOM } from 'jsdom';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test, { type TestContext } from 'node:test';
import { SiyuanTodoKernel } from '../src/todos/siyuan.ts';
import { plan, completeSelection, type Source } from '../src/todos/completion-plan.ts';
import type { TodoScope } from '../src/todos/types.ts';

const uid = (n:number) => '20261219120000-' + String(n).padStart(7, '0');
const box = uid(1), other = uid(2), doc = uid(3), list = uid(4), task = uid(5), para = uid(6);
const scope:TodoScope = {kind:'document', id:doc, title:'文档', box};
const ok = (data:unknown) => Response.json({code:0, data, truncated:false, limit:0});

function fixture(t: TestContext) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`create table blocks(id text primary key, root_id text, box text, parent_id text,
    type text, subtype text, content text, fcontent text, markdown text, updated text)`);
  function add(id:string, parent:string, type:string, title='', markdown='', root=doc, notebook=box) {
    db.prepare('insert into blocks values (?,?,?,?,?,?,?,?,?,?)').run(id, root, notebook, parent,
      type, type === 'i' || type === 'l' ? 't' : '', title, title, markdown, id.slice(0,14));
  }
  add(doc, '', 'd', '待办收集箱');
  add(list, doc, 'l');
  add(task, list, 'i', '原任务', '- [ ] **原任务**\n  - [X] 子任务');
  add(para, task, 'p', '原任务');
  add(uid(7), task, 'l');
  add(uid(8), uid(7), 'i', '子任务', '- [X] 子任务');
  add(uid(9), uid(8), 'p', '子任务');
  add(uid(10), list, 'i', '进行中', '- [/] 进行中');
  add(uid(11), uid(20), 'i', '手动收集', '- [ ] 手动收集', uid(21), other);
  add(uid(12), uid(20), 'i', '未授权', '- [ ] 未授权', uid(21), other);
  const requests:string[] = [];
  const handlers:Record<string,(body:Record<string, string>)=>unknown> = {
    '/api/query/sql': ({stmt,mode}) => {
      assert.equal(mode,'readonly');
      assert.match(stmt,/ limit \d+$/);
      return db.prepare(stmt).all();
    },
    '/api/sqlite/flushTransaction': () => null,
  };
  const kernel = new SiyuanTodoKernel(async (path, init) => {
    assert.equal(init?.method,'POST');
    assert.equal(init.mode,'same-origin');
    assert.equal(init.redirect,'error');
    requests.push(String(path));
    assert.ok(Object.hasOwn(handlers, String(path)), String(path));
    return ok(handlers[String(path)](JSON.parse(String(init.body))));
  });
  return {db, kernel, add, requests, handlers};
}

test('任务按文档、笔记本和精确块 ID 取并集，原生标记筛选在分页前生效', async t => {
  const {kernel} = fixture(t);
  const query = {scopes:[scope], ids:[task,uid(11)], limit:2, done:false};
  const first = await kernel.list(query);
  assert.deepEqual(first.map(x => x.id), [uid(11),uid(10)]);
  assert.deepEqual((await kernel.list({...query,cursor:first[1].id})).map(x => x.id), [task]);
  assert.deepEqual((await kernel.list({...query,done:true})).map(x => x.id), [uid(8)]);
  assert.deepEqual((await kernel.list({scopes:[{kind:'notebook',id:other,title:'其他'}],limit:48})).map(x=>x.id),
    [uid(12), uid(11)]);
  assert.deepEqual(await kernel.list({scopes:[{...scope,box:other}],limit:48}),[]);
  const ids = Array.from({length:1024}, (_,i)=>uid(1000+i));
  ids[1023]=task;
  assert.deepEqual((await kernel.list({ids,limit:48})).map(x=>x.id), [task]);
});

test('原生任务按创建时间在分页前限定块 ID 范围，手动收集和文档范围共用边界',async t=>{
  const {kernel,add,requests}=fixture(t);
  const from='20261227000000-0000000',before='20270103000000-0000000',latest='20270102235959-zzzzzzz';
  add(from,list,'i','第一天','- [ ] 第一天');
  add(latest,list,'i','进行中','- [/] 进行中',uid(21),other);
  add(before,list,'i','明天','- [ ] 明天');
  const query={scopes:[scope],ids:[uid(11),latest],idRange:{from,before},done:false,limit:2};
  assert.deepEqual((await kernel.list(query)).map(t=>t.id),[latest,from]);
  assert.deepEqual((await kernel.list({...query,cursor:latest})).map(t=>t.id),[from]);
  assert.equal(requests.length,2);
});

test('空范围不访问内核，异常 ID、游标或页大小在发起请求前拒绝', async t => {
  const {kernel, requests} = fixture(t);
  const bogus = "x' or 1=1 --";
  assert.deepEqual(await kernel.list({limit:48}),[]);
  for (const limit of [-1, 0, 2.5, 257, Infinity]) await assert.rejects(kernel.list({limit,ids:[task]}));
  await assert.rejects(kernel.list({limit:1,ids:[task,bogus]}));
  await assert.rejects(kernel.list({limit:1,scopes:[{...scope,id:bogus}]}));
  await assert.rejects(kernel.list({limit:1,scopes:[scope],cursor:bogus}));
  await assert.rejects(kernel.list({limit:1,scopes:[scope],idRange:{from:bogus,before:task}}));
  await assert.rejects(kernel.list({limit:1,scopes:[scope],idRange:{from:task,before:bogus}}));
  await assert.rejects(kernel.document(bogus));
  await assert.rejects(kernel.get(bogus));
  await assert.rejects(kernel.createInbox(bogus));
  assert.equal(requests.length,0);
});

test('从光标所在段落找到最近的任务和文档，父项标题不包含子任务', async t => {
  const {kernel} = fixture(t);
  assert.deepEqual(await kernel.document(para), {id:doc,box,title:'待办收集箱'});
  assert.equal(await kernel.document(uid(42)), null);
  assert.equal(await kernel.get(doc), null);
  assert.equal(await kernel.get(uid(42)), null);
  assert.deepEqual(await kernel.get(para), await kernel.get(task));
  assert.equal((await kernel.get(para))?.title,'原任务');
  assert.equal((await kernel.get(para))?.done,false);
  const child = await kernel.get(uid(9));
  assert.equal(child?.id,uid(8));
  assert.equal(child?.parentId,task);
  assert.equal(child?.done,true);
});

test('勾选只提交指定标记，复核结果，拒绝已移动、改名或缺失的目标', async t => {
  const {kernel, db, handlers} = fixture(t);
  const row = (await kernel.get(task))!;
  const markers:string[] = [];
  handlers['/api/block/updateTaskListItemMarker'] = body => {
    assert.deepEqual(body, {id:task,marker:markers.length ? ' ' : 'X'});
    markers.push(body.marker);
    db.prepare('update blocks set markdown=substr(markdown,1,3) || ? || substr(markdown,5) where id=?')
      .run(body.marker,task);
    return [];
  };
  const saved = await kernel.toggle(row,true);
  assert.equal(saved.done,true);
  assert.deepEqual(await kernel.toggle(row,true),saved);
  assert.deepEqual(await kernel.toggle(saved,false),row);
  for (const target of [{...row,box:other},{...row,title:'过期'}, {...row,id:uid(80)}]) {
    await assert.rejects(kernel.toggle(target,true));
  }
  assert.deepEqual(markers,['X',' ']);
  handlers['/api/block/updateTaskListItemMarker'] = () => [];
  await assert.rejects(kernel.toggle(row,true),/未确认/);
});

test('收集箱始终在选定的开放笔记本创建独立文档，已有同名文档不受影响', async t => {
  const {kernel,add,handlers} = fixture(t);
  add(uid(110),'','d','收集箱','',uid(110));
  handlers['/api/notebook/lsNotebooks'] = () => ({notebooks:[
    {id:box,name:'开放',closed:false}, {id:other,name:'关闭',closed:true},
    {id:uid(90),name:'加密',closed:false,encrypted:true,unlocked:false},
  ]});
  assert.deepEqual(await kernel.notebooks(),[{id:box,title:'开放'}]);
  let reserved = '';
  handlers['/api/block/checkBlockExist'] = ({id}) => {
    reserved = id;
    return false;
  };
  handlers['/api/filetree/createDoc'] = body => {
    assert.deepEqual(body, {notebook:box,path:`/${reserved}.sy`,title:'收集箱',md:''});
    add(reserved,'','d','收集箱','',reserved);
    return {id:reserved};
  };
  const a = await kernel.createInbox(box), b = await kernel.createInbox(box);
  assert.notEqual(a.id,b.id);
  assert.notEqual(a.id,doc);
  assert.notEqual(a.id,uid(110));
  assert.equal(a.box,box);
  assert.equal((await kernel.get(task))?.title,'原任务');
  handlers['/api/block/checkBlockExist'] = () => true;
  await assert.rejects(kernel.createInbox(box), /位置已被使用/);
  assert.deepEqual(await kernel.createInbox(box,a.id),a);
  await assert.rejects(kernel.createInbox(box,a.id,'待办收集箱'),/位置已被使用/);
  await assert.rejects(kernel.createInbox(other,a.id),/位置已被使用/);
});

test('升级恢复收集箱时只认对应的文档 ID、笔记本和预留标题，无关文档不接管也不改名',async t=>{
  const {kernel,db,handlers,requests}=fixture(t);
  handlers['/api/block/checkBlockExist']=()=>true;
  const legacy='待办收集箱';
  await assert.rejects(kernel.createInbox(box,doc,'我的待办'),/收集箱/);
  await assert.rejects(kernel.createInbox(box,undefined,legacy),/收集箱/);
  assert.equal(requests.length,0);
  assert.deepEqual(await kernel.createInbox(box,doc,legacy),{id:doc,box,title:legacy});
  await assert.rejects(kernel.createInbox(box,doc),/位置已被使用/);
  await assert.rejects(kernel.createInbox(other,doc,legacy),/位置已被使用/);
  await assert.rejects(kernel.createInbox(box,para,legacy),/位置已被使用/);
  db.prepare('update blocks set content=? where id=?').run('我的待办',doc);
  await assert.rejects(kernel.createInbox(box,doc,legacy),/位置已被使用/);
  assert.equal((await kernel.document(doc))?.title,'我的待办');
  assert.equal((await kernel.get(task))?.title,'原任务');
  assert.ok(requests.every(path=>path==='/api/block/checkBlockExist'||path==='/api/query/sql'));
});

test('旧版已预留 ID 但思源还没有创建文档时，按原名称和 ID 完成一次创建',async t=>{
  const {kernel,add,handlers,requests}=fixture(t);
  const reserved=uid(112),title='待办收集箱';
  let exists=false;
  handlers['/api/block/checkBlockExist']=()=>exists;
  handlers['/api/filetree/createDoc']=body=>{
    assert.deepEqual(body,{notebook:box,path:'/'+reserved+'.sy',title,md:''});
    add(reserved,'','d',title,'',reserved);
    exists=true;
    return {id:reserved};
  };
  for(let i=0;i<2;i++)assert.deepEqual(await kernel.createInbox(box,reserved,title),{id:reserved,box,title});
  assert.equal(requests.filter(path=>path.endsWith('createDoc')).length,1);
});

test('追加单行纯文本，按返回的列表核对其唯一子项，拒绝错误笔记本或目标块', async t => {
  const {kernel,add,handlers,requests} = fixture(t);
  const title = '[ ] **示例** <b> {{abc}} ![图](url)';
  for (const bad of ['','\u200b','换行\n- [ ] 多项','测'.repeat(501)]) await assert.rejects(kernel.create(doc,bad));
  assert.equal(requests.length,0);
  await assert.rejects(kernel.create(doc,title,other));
  await assert.rejects(kernel.create(para,title));
  await assert.rejects(kernel.create(task,title,box,other),/位置已变更/);
  handlers['/api/block/appendBlock'] = body => {
    assert.deepEqual(body,{parentID:task,dataType:'markdown',
      data:String.raw`- [ ] \[ \] \*\*示例\*\* \<b\> \{\{abc\}\} \!\[图\]\(url\)`});
    add(uid(80), task, 'l');
    add(uid(81), uid(80), 'i', title, body.data);
    return [{doOperations:[{action:'insert',id:uid(80),parentID:task}]}];
  };
  const child = await kernel.create(task,title,box);
  assert.equal(child.id,uid(81));
  assert.equal(child.parentId,task);
  handlers['/api/block/appendBlock'] = () => [];
  await assert.rejects(kernel.create(doc,title),/避免重复/);
  assert.equal(requests.filter(path=>path.endsWith('appendBlock')).length,2);
});

test('逐层追加四层原生任务后，单条读取和列表查询都返回直接父任务',async t=>{
  const {kernel,handlers,add}=fixture(t);
  let next=100;
  handlers['/api/block/appendBlock']=body=>{
    const listId=uid(++next),itemId=uid(++next);
    add(listId,body.parentID,'l');
    add(itemId,listId,'i',body.data.slice('- [ ] '.length),body.data);
    return [{doOperations:[{action:'insert',id:listId,parentID:body.parentID}]}];
  };
  const ids=[task];
  for(const title of ['子任务甲','孙任务乙','曾孙任务丙']){
    const parent=ids.at(-1)!;
    const child=await kernel.create(parent,title,box,doc);
    assert.equal(child.parentId,parent);
    assert.equal((await kernel.get(child.id))?.parentId,parent);
    ids.push(child.id);
  }
  const rows=await kernel.list({ids,limit:ids.length});
  const parents=new Map(rows.map(row=>[row.id,row.parentId]));
  assert.equal(parents.size,ids.length);
  assert.deepEqual(ids.map(id=>parents.get(id)),[undefined,...ids.slice(0,-1)]);
});

test('移动层级只移动原任务，复用目标列表或在同一事务中创建列表，保留子树',async t=>{
  const {kernel,add,db,handlers,requests}=fixture(t);
  const first=(await kernel.get(task))!,otherTask=(await kernel.get(uid(10)))!;
  requests.length=0;
  const subtree=()=>db.prepare('select * from blocks where id in (?,?,?,?) order by id').all(para,uid(7),uid(8),uid(9));
  const original=subtree();
  const move=(item:string,listId:string)=>{
    db.prepare('update blocks set parent_id=?,updated=? where id=?').run(listId,'20261219130000',item);
    return null;
  };
  let destination=otherTask.id,pending:(()=>void)|undefined;
  handlers['/api/sqlite/flushTransaction']=()=>{
    pending?.();pending=undefined;
    return null;
  };
  handlers['/api/transactions']=body=>{
    assert.equal(requests[0],'/api/sqlite/flushTransaction');
    assert.ok(Number.isSafeInteger(body.reqId));
    assert.ok(!('app' in body)&&!('session' in body));
    const [{doOperations}]=body.transactions as unknown as {doOperations:Record<string,string>[]}[];
    const [insert,transfer]=doOperations;
    assert.equal(doOperations.length,2);
    assert.equal(insert.action,'appendInsert');
    assert.equal(insert.parentID,destination);
    assert.match(insert.data,/data-type="NodeList"/);
    assert.doesNotMatch(insert.data,/NodeListItem|原任务|子任务/);
    assert.ok(insert.data.includes('data-node-id="'+insert.id+'"'));
    assert.deepEqual(transfer,{action:'move',id:task,parentID:insert.id});
    pending=()=>{
      add(insert.id,destination,'l');
      move(task,insert.id);
    };
    return null;
  };
  const checked:string[]=[];
  const nested=await kernel.reparent(first,otherTask,id=>checked.push(id));
  assert.deepEqual(checked,[uid(8)]);
  assert.equal(nested.parentId,otherTask.id);
  assert.equal(nested.id,first.id);
  destination=doc;
  const promoted=await kernel.reparent(nested,null);
  assert.equal(promoted.parentId,undefined);
  assert.deepEqual(subtree(),original);
  handlers['/api/block/moveBlock']=body=>{
    assert.deepEqual(body,{id:otherTask.id,parentID:uid(7)});
    return move(body.id,body.parentID);
  };
  const moved=await kernel.reparent(otherTask,promoted);
  assert.equal(moved.parentId,task);
  assert.equal(moved.marker,'/');
  assert.deepEqual(requests.filter(p=>/^\/api\/(block|transactions)/.test(p)),
    ['/api/transactions','/api/transactions','/api/block/moveBlock']);
});

test('已变化的任务、跨文档、循环以及无法完整检查的子树都不会发出移动请求',async t=>{
  const {kernel,add,requests}=fixture(t);
  const source=(await kernel.get(task))!,target=(await kernel.get(uid(10)))!;
  add(uid(31),uid(8),'l');
  add(uid(32),uid(31),'i','孙任务','- [ ] 孙任务');
  const grandchild=(await kernel.get(uid(32)))!;
  await assert.rejects(kernel.reparent(source,source),/自己/);
  await assert.rejects(kernel.reparent(source,grandchild),/子任务/);
  await assert.rejects(kernel.reparent(source,{...target,rootId:other}),/同一文档/);
  await assert.rejects(kernel.reparent(source,{...target,updated:'过期'}),/任务已变化/);
  await assert.rejects(kernel.reparent({...source,done:true},target),/任务已变化/);
  await assert.rejects(kernel.reparent(source,target,()=>{throw Error('子任务属于其他项目');}),/其他项目/);
  for(let n=100;n<360;n++)add(uid(n),task,'p','内容');
  await assert.rejects(kernel.reparent(source,target),/内容较多/);
  assert.equal(requests.some(p=>/^\/api\/(block|transactions)/.test(p)),false);
});

test('移动被跳过、写后子树变化或响应丢失只提示核对，不重试',async t=>{
  for(const scenario of ['skipped','changed','lost']){
    const {kernel,add,db,handlers,requests}=fixture(t);
    const source=(await kernel.get(task))!,target=(await kernel.get(uid(10)))!;
    add(uid(41),target.id,'l');
    handlers['/api/block/moveBlock']=()=>{
      if(scenario==='skipped')return null;
      db.prepare('update blocks set parent_id=? where id=?').run(uid(41),task);
      if(scenario==='lost')throw Error('连接中断');
      db.prepare('update blocks set parent_id=? where id=?').run(list,uid(8));
      return null;
    };
    await assert.rejects(kernel.reparent(source,target),/核对.*勿重复/);
    assert.equal(requests.filter(p=>p.endsWith('moveBlock')).length,1);
  }
});

test('内核拒绝、截断和异常数据不会被当成空任务列表', async () => {
  for (const payload of [{code:-1,msg:'失败',data:[]},{code:0,truncated:true,data:[]},
    {code:0,truncated:false,data:null},{code:0,truncated:false,data:[{}]}]) {
    const kernel = new SiyuanTodoKernel(async () => Response.json(payload));
    await assert.rejects(kernel.list({ids:[task],limit:1}));
  }
});


test('搜索仅在收集范围内按任务标题匹配，先搜索再分页，标点按字面量处理', async t => {
  const {kernel,add,requests}=fixture(t);
  const text="周报 100%_项目'🚩";
  add(uid(13),list,'i',text,'- [ ] '+text);
  add(uid(14),list,'i','周报 100项项目','- [ ] 周报 100项项目');
  add(uid(15),list,'i','周报 SQL','- [ ] 周报 SQL');
  add(uid(16),list,'i','最近待办','- [ ] 最近待办');
  const q={scopes:[scope],limit:1,done:false};
  assert.deepEqual(await kernel.list({search:'周报',limit:48}),[]);
  await assert.rejects(kernel.list({...q,search:'a'.repeat(121)}));
  await assert.rejects(kernel.list({...q,search:'a\0b'}));
  assert.equal(requests.length,0);
  const first=await kernel.list({...q,search:'周报'});
  assert.equal(first[0].id,uid(15));
  assert.equal((await kernel.list({...q,search:'周报',cursor:first[0].id}))[0].id,uid(14));
  assert.equal((await kernel.list({...q,search:'sql'}))[0].id,uid(15));
  assert.equal((await kernel.list({...q,search:"%_项目'🚩"}))[0].id,uid(13));
  assert.deepEqual(await kernel.list({...q,search:"' OR 1=1 --"}),[]);
  assert.deepEqual(await kernel.list({...q,search:'子任务'}),[]);
  assert.deepEqual(await kernel.list({...q,ids:[uid(11)],search:'未授权'}),[]);
});

test('原生进行中勾选后撤销精确恢复斜杠标记',async t=>{
  const {kernel,db,handlers}=fixture(t);
  const mark=(marker:string)=>db.prepare('update blocks set markdown=substr(markdown,1,3) || ? || substr(markdown,5) where id=?').run(marker,task);
  mark('/');
  handlers['/api/block/updateTaskListItemMarker']=body=>{mark(body.marker);return [];};
  const before=(await kernel.get(task))!;
  const saved=await kernel.toggle(before,true,true);
  assert.equal(saved.marker,'X');
  const restored=await kernel.toggle(saved,false,true,'/');
  assert.deepEqual(restored,before);
  const pending=await kernel.toggle(restored,false,true,' ');
  assert.equal(pending.marker,' ');
  assert.equal(pending.done,false);
  await assert.rejects(kernel.toggle(restored,false,true,'/'),/已变化/);
  assert.deepEqual(await kernel.toggle(pending,false,true,'/'),before);
});

test('大项目层级查询仅取明确指定的 ID 和关系，不加载标题或原文',async t=>{
  const {kernel,handlers}=fixture(t);
  const select=handlers['/api/query/sql'];
  handlers['/api/query/sql']=body=>{
    assert.doesNotMatch(body.stmt,/fcontent|updated|b\.content/);
    assert.match(body.stmt,/substr\(b\.markdown,1,5\)/);
    return select(body);
  };
  const rows=await kernel.links([uid(8),task]);
  assert.equal(rows.length,2);
  assert.equal(rows.find(r=>r.done)?.parentId,task);
  assert.ok(rows.every(r=>!('title' in r)));
  await assert.rejects(kernel.links(['invalid']));
  await assert.rejects(kernel.links(Array(257).fill(task)));
});

test('改名只更新首段的纯文本，转义输入并保留子任务、完成状态和原块 ID',async t=>{
  const {kernel,handlers,db}=fixture(t),win=new JSDOM().window;
  t.after(()=>win.close());
  const title='确认 <时间> & "地点"',child=await kernel.get(uid(8));
  const original=(await kernel.get(task))!;
  handlers['/api/block/getBlockDOM']=({id})=>({id,dom:'<div data-node-id="'+id+'" data-type="NodeParagraph"><div contenteditable="true">原任务</div><div class="protyle-attr"></div></div>'});
  let writes=0;
  handlers['/api/block/updateBlock']=b=>{
    assert.equal(b.id,para);assert.equal(b.dataType,'dom');
    assert.match(b.data,/确认 &lt;时间&gt; &amp; "地点"/);
    assert.equal(++writes,1);
    db.prepare("update blocks set fcontent=? where id=?").run(title,task);
    return [];
  };
  const apply=await kernel.prepareRename(original,title,win.document);
  assert.equal(writes,0);
  await apply();
  assert.deepEqual(await kernel.get(task),{...original,title});
  assert.deepEqual(await kernel.get(uid(8)),child);
  assert.equal(writes,1);
});

test('任务改名保护双链、富文本、多段内容和编辑过程中已变化的原文',async t=>{
  const {kernel,handlers,requests,db,add}=fixture(t),win=new JSDOM().window;
  t.after(()=>win.close());
  const original=(await kernel.get(task))!;
  let content='原任务';
  handlers['/api/block/getBlockDOM']=({id})=>({id,dom:'<div data-node-id="'+id+'" data-type="NodeParagraph"><div contenteditable="true">'+content+'</div><div class="protyle-attr"></div></div>'});
  const prepare=()=>kernel.prepareRename(original,'新标题',win.document);
  const apply=await prepare();
  for(content of ['<span data-type="block-ref">原任务</span>','<strong>原任务</strong>','其他内容']){
    await assert.rejects(prepare,/格式、引用/);
  }
  content='原任务';
  db.prepare('update blocks set updated=? where id=?').run('20261219130000',task);
  await assert.rejects(apply,/已变化/);
  db.prepare('update blocks set updated=? where id=?').run(original.updated,task);
  add(uid(16),task,'p','备注');
  await assert.rejects(prepare,/多段/);
  assert.ok(!requests.includes('/api/block/updateBlock'));
});

test('完成前按原生层级分页核对未完成的直属子任务，排除其他文档、完成项和孙任务',async t=>{
  const {add,kernel,requests}=fixture(t);
  const parent=(await kernel.get(task))!;
  assert.deepEqual(await kernel.openChildren(parent),[]);
  const ids=Array.from({length:130},(_,n)=>uid(300+n));
  ids.forEach((key,i)=>add(key,uid(7),'i','直接子任务',i%2?'- [/] 进行中':'- [ ] 未开始'));
  add(uid(60),ids[0],'l');
  add(uid(61),uid(60),'i','第三级','- [ ] 第三级');
  add(uid(62),uid(7),'i','不同文档','- [ ] 不同文档',other);
  add(uid(63),uid(7),'i','其他笔记本','- [ ] 其他笔记本',doc,other);
  const count=requests.length;
  assert.deepEqual(await kernel.openChildren(parent),ids);
  assert.equal(requests.length-count,2);
  assert.deepEqual(await kernel.openBranches(parent,[ids[0],ids[1]]),[{id:uid(61),parentId:ids[0]}]);
  assert.deepEqual((await kernel.openBranches(parent,[task])).map(r=>r.id),ids);
  await assert.rejects(kernel.openBranches(parent,ids),/范围/);
});

test('无项目的原生任务按层级核对，略过其他项目分支，子任务转出后拒绝提交',async t=>{
  const {add,kernel}=fixture(t);
  const parent=(await kernel.get(task))!;
  add(uid(30),uid(7),'i','分支','- [ ] 分支');
  add(uid(31),uid(7),'i','并列','- [/] 并列');
  add(uid(32),uid(7),'i','已分配','- [ ] 已分配');
  add(uid(33),uid(30),'l');
  add(uid(34),uid(33),'i','孙任务','- [ ] 孙任务');
  add(uid(35),uid(32),'l');
  add(uid(36),uid(35),'i','跨项目分支','- [ ] 跨项目分支');
  const items:Record<string,{workId:string;rootId:string;box:string}>={[uid(32)]:{workId:uid(99),rootId:doc,box}};
  const source:Source={kernel,read:async()=>({schema:1,scopes:[scope],items}),toggle:async()=>assert.fail('不应写入')};
  const subject={task:parent,title:parent.title},live=()=>true;
  const snapshot=await plan(source,subject,live);
  assert.deepEqual(snapshot.entries.map(e=>[e.id,e.depth]),[[uid(30),0],[uid(34),1],[uid(31),0]]);
  const ids=snapshot.entries.map(e=>e.id);
  const rows=await snapshot.rows(ids);
  assert.deepEqual(rows.map(r=>r.title),['分支','孙任务','并列']);
  items[uid(34)]=items[uid(32)];
  await assert.rejects(completeSelection(source,subject,snapshot,new Set(ids),
    new Map(rows.map(t=>[t.id,t])),live,()=>{}),/已变化/);
});

test('筛选计数只读取授权的任务标记和位置，先搜索再分页，保留无属性的原生任务',async t=>{
  const {kernel,handlers}=fixture(t);
  const run=handlers['/api/query/sql'];
  handlers['/api/query/sql']=q=>{
    assert.doesNotMatch(q.stmt.split(' from ')[0],/fcontent|as title|updated/);
    assert.doesNotMatch(q.stmt,/join blocks/i);
    return run(q);
  };
  const query={scopes:[scope],ids:[uid(11),task],limit:2};
  const first=await kernel.scan(query);
  assert.deepEqual(first.map(t=>[t.id,t.done]),[[uid(11),false],[uid(10),false]]);
  assert.equal('title' in first[0],false);
  assert.deepEqual((await kernel.scan({...query,cursor:first[1].id})).map(t=>[t.id,t.done]),[[uid(8),true],[task,false]]);
  assert.deepEqual((await kernel.scan({...query,search:'原任务',limit:1})).map(t=>t.id),[task]);
  assert.deepEqual(await kernel.scan({...query,search:'未授权'}),[]);
});
