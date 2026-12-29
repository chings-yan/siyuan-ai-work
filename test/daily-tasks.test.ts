import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {DailyTasks} from '../src/work/daily-tasks.ts';
import {DailyLinks,dailyPageSize} from '../src/work/daily-tasks-links.ts';
import {TodoService,TODO_KEY,type TodoMeta,type TodoState} from '../src/todos/service.ts';
import {UnconfirmedAppend} from '../src/todos/inbox-id.ts';
import type {NativeTodo,TodoKernel,TodoQuery} from '../src/todos/types.ts';
import type {StoragePort} from '../src/work/store.ts';

const id=(n:number)=>'20261230101010-'+String(n).padStart(7,'0');
const diary=id(1000),diary2=id(1001),box=id(2000),inbox=id(3000),project=id(4000);
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const day='2026-12-29',key='daily-tasks-v1-'+diary;
function fixture(t:TestContext,options:{blank?:boolean;noInbox?:boolean}={}){
  const dom=new JSDOM('<section></section>',{pretendToBeVisual:true});
  const host=dom.window.document.querySelector('section')!;
  let doc:string|undefined=options.blank?undefined:diary,creates=0,ensures=0,books=0,reads=0;
  let current=true,failWrite=false,uncertain=false;
  const state:TodoState={schema:1,items:{},scopes:[],...options.noInbox?{}:{inbox:{id:inbox,box,title:'收集箱'}}};
  const map=new Map<string,unknown>([[TODO_KEY,state]]);
  const rows=new Map<string,NativeTodo>(),queries:TodoQuery[]=[];
  const store:StoragePort={
    loadData:k=>{if(k===TODO_KEY)reads++;return structuredClone(map.get(k));},
    saveData:(k,v)=>{if(failWrite&&k===key)throw Error();map.set(k,structuredClone(v));}
  };
  const native=(n:number,meta?:Partial<TodoMeta>,done=false,rootId=inbox)=>{
    if(meta)(map.get(TODO_KEY) as TodoState).items[id(n)]={box,rootId,...meta};
    const row={id:id(n),box,rootId,title:'任务 <b>'+n+'</b>',updated:'a',done};
    rows.set(row.id,row);return row;
  };
  const kernel:TodoKernel={
    async notebooks(){books++;return [{id:box,title:'任务本'}];},
    async document(k){return {id:k,title:'文档'};},
    async createInbox(book,k,title){
      assert.equal(book,box);
      return {id:k!,box:book,title:title!};
    },
    async list(q){
      queries.push(q);
      return [...rows.values()].reverse().filter(r=>
        (q.done===undefined||q.done===r.done)&&(q.ids?.includes(r.id)||q.scopes?.some(s=>s.id===r.rootId||s.id===r.box))&&
        (!q.search||r.title.includes(q.search))&&(!q.cursor||r.id<q.cursor)).slice(0,q.limit);
    },
    async get(k){return rows.get(k)??null;},
    async create(parent,title,notebook,root){
      creates++;
      assert.equal(parent,inbox);assert.equal(root,inbox);assert.equal(notebook,box);
      if(uncertain)throw new UnconfirmedAppend();
      const task={...native(creates+700),title};
      rows.set(task.id,task);return task;
    },
    async toggle(task,done){
      const saved={...task,done,updated:task.updated+'1'};
      rows.set(task.id,saved);return saved;
    }
  };
  const service=new TodoService(store,kernel,()=>inbox);
  const links=new DailyLinks(store,service);
  const opts={
    service,storage:store,day,document:()=>doc,current:()=>current,projects:async()=>[{id:project,title:'读书会'}],
    ensureDocument:async()=>{ensures++;return doc=diary;}
  };
  const mount=()=>new DailyTasks(host,opts);
  const ui=mount();
  t.after(()=>{ui.dispose();dom.window.close();});
  const one=(s:string)=>{
    const el=host.querySelector<HTMLButtonElement>(s);assert.ok(el,s+' '+host.textContent);return el;
  };
  const click=async (act:string)=>{one('[data-daily-action="'+act+'"]').click();await tick();};
  const save=async()=>{one('[data-plan=save]').click();await tick();};
  return {map,host,ui,service,links,rows,queries,native,one,click,save,mount,
    switchDoc:(d:string)=>{doc=d;ui.refresh();},
    broken:()=>{failWrite=true;},uncertain:()=>{uncertain=true;},hide:()=>{current=false;},
    get counts(){return {ensures,creates,reads,books};}};
}

test('打开空日记不创建文档或查询任务，确认新建才创建并关联独立原生任务，保存后仅留 ID',async t=>{
  const f=fixture(t,{blank:true});
  assert.deepEqual(f.counts,{ensures:0,creates:0,reads:0,books:0});
  await f.click('add');
  assert.equal(f.ui.editing,true);
  assert.equal(f.one('[name=date]').value,day);
  f.one('[name=title]').value='未提交的任务';f.ui.refresh();
  assert.equal(f.one('[name=title]').value,'未提交的任务');
  f.one('[data-plan=cancel]').click();await tick();
  assert.equal(f.counts.ensures,0);assert.equal(f.counts.creates,0);
  await f.click('add');
  f.one('[name=title]').value='完成采访';
  f.one('[name=note]').value='只写任务备注';
  await f.save();
  assert.equal(f.ui.editing,false);
  assert.equal(f.counts.ensures,1);assert.equal(f.counts.creates,1);
  const [ref]=await f.links.read(diary);
  assert.deepEqual(ref,{id:id(701),box,rootId:inbox});
  assert.equal(f.rows.get(ref.id)!.title,'完成采访');
  const m=(await f.service.read()).items[ref.id];
  assert.equal(m.note,'只写任务备注');assert.equal(m.due,day);
  assert.equal(m.source,undefined);
  assert.deepEqual([...f.map.keys()],[TODO_KEY,key]);
  assert.doesNotMatch(JSON.stringify(f.map.get(key)),/完成采访|只写任务备注/);
  f.ui.dispose();
  const next=f.mount();
  await tick();assert.match(f.host.textContent!,/完成采访/);
  next.dispose();
});

test('首次使用任务必须选择任务笔记本，可指定项目，任务正文不写入日记',async t=>{
  const f=fixture(t,{blank:true,noInbox:true});
  await f.click('add');
  assert.equal(f.counts.books,1);
  f.one('[name=title]').value='准备会议';
  await f.save();
  assert.match(f.one('.plan-error').textContent!,/笔记本/);
  assert.equal(f.counts.ensures,0);
  f.one('[name=notebook]').value=box;
  f.one('[data-plan=assign]').click();await tick();
  f.one('[name=work]').value=project;
  await f.save();
  const state=await f.service.read();
  assert.equal(state.inbox!.id,inbox);assert.equal(state.inbox!.box,box);
  assert.equal(state.items[id(701)].workId,project);
  assert.equal(f.counts.creates,1);
});

test('关联已有任务支持搜索和完成筛选，同一项可在两篇日记中使用，解除和撤销不改动任务',async t=>{
  const f=fixture(t);
  const task=f.native(1,{important:true});
  f.native(2,{},true);
  f.native(3,{manual:true},false,diary);
  await tick();assert.equal(f.queries.length,0);
  await f.click('attach');
  assert.equal(f.host.querySelectorAll('[data-daily-match]').length,1);
  assert.equal(f.host.querySelector('[data-daily-match] b'),null);
  await f.click('done');
  assert.equal(f.one('[data-daily-match]').dataset.dailyMatch,id(2));
  await f.click('open');
  const field=f.one('[data-daily-search]');
  field.value='不存在';
  field.dispatchEvent(new field.ownerDocument.defaultView!.KeyboardEvent('keydown',{key:'Enter'}));
  await tick();assert.match(f.host.textContent!,/没有符合/);
  field.value='任务';
  field.dispatchEvent(new field.ownerDocument.defaultView!.KeyboardEvent('keydown',{key:'Enter'}));
  await tick();await f.click('link');
  assert.equal(f.one('[data-daily-item]').dataset.dailyItem,id(1));
  await f.links.change(diary2,task,true,()=>true);
  const before=await f.service.read();
  await f.click('unlink');
  assert.deepEqual(await f.links.read(diary),[]);
  assert.equal((await f.links.read(diary2)).length,1);
  assert.deepEqual(await f.service.read(),before);
  assert.deepEqual(f.rows.get(task.id),task);
  await f.click('undo');
  assert.equal((await f.links.read(diary)).length,1);
  await f.click('toggle');
  assert.equal(f.rows.get(task.id)?.done,true);
  await f.click('undo');
  assert.equal(f.rows.get(task.id)?.done,false);
  f.switchDoc(diary2);await tick();
  assert.equal(f.one('[data-daily-item]').dataset.dailyItem,id(1));
  assert.equal(f.counts.creates,0);
});

test('未排期任务可直接编辑分类和备注，不覆盖原有项目和其他独立信息',async t=>{
  const f=fixture(t);
  const task=f.native(1,{workId:project,source:id(88),important:true});
  await f.links.change(diary,task,true,()=>true);f.ui.refresh();await tick();
  await f.click('edit');
  assert.equal(f.one('[name=date]').value,'');
  f.one('[name=category]').value='阅读';f.one('[name=note]').value='下周复盘';
  await f.save();
  const next=(await f.service.read()).items[task.id];
  assert.equal(next.category,'阅读');assert.equal(next.note,'下周复盘');
  assert.equal(next.due,undefined);assert.equal(next.workId,project);
  assert.equal(next.important,true);assert.equal(next.source,id(88));
  await f.click('edit');f.one('[name=date]').value='2026-12-31';await f.save();
  assert.equal((await f.service.read()).items[task.id].due,'2026-12-31');
});

test('重复任务完成后可撤销，撤销前若日期已被其他窗口改变则保留外部改动',async t=>{
  const f=fixture(t);
  const task=f.native(1,{due:'2026-12-31',repeat:'daily',note:'不丢'});
  await f.links.change(diary,task,true,()=>true);f.ui.refresh();await tick();
  await f.click('toggle');
  assert.equal((await f.service.read()).items[task.id].due,'2027-01-01');
  await f.click('undo');
  assert.equal((await f.service.read()).items[task.id].due,'2026-12-31');
  await f.click('toggle');
  (f.map.get(TODO_KEY) as TodoState).items[task.id].due='2027-05-01';
  await f.click('undo');
  assert.equal((await f.service.read()).items[task.id].due,'2027-05-01');
  assert.match(f.one('[data-daily-result]').textContent!,/变化/);
});

test('关联按文档分页且不读取离开收集范围的任务标题，删除和移动不自动复用',async t=>{
  const f=fixture(t);
  const tasks=Array.from({length:26},(_,i)=>f.native(i+1));
  await Promise.all(tasks.map(task=>f.links.change(diary,task,true,()=>true)));
  f.ui.refresh();await tick();
  assert.equal(f.host.querySelectorAll('[data-daily-item]').length,dailyPageSize);
  assert.equal(f.queries.length,1);
  assert.equal(f.queries[0].ids?.length,dailyPageSize);assert.equal(f.queries[0].scopes,undefined);
  await f.click('next');await f.click('next');
  assert.equal(f.host.querySelectorAll('[data-daily-item]').length,6);
  f.rows.delete(id(1));f.rows.get(id(2))!.rootId=diary;
  f.ui.refresh();await tick();
  assert.equal(f.host.querySelectorAll('[data-daily-action=edit]').length,4);
  const state=f.map.get(TODO_KEY) as TodoState;
  delete state.inbox;
  f.queries.length=0;
  f.ui.refresh();await tick();
  assert.equal(f.queries.length,0);assert.equal(f.host.querySelectorAll('[data-daily-action=edit]').length,0);
  await f.click('unlink');
  assert.equal((await f.links.read(diary)).length,25);
});

test('同篇日记并行关联避免重复，存储存在错误则保留原值并拒绝写入',async t=>{
  const f=fixture(t),a=f.native(1),b=f.native(2);
  await Promise.all([a,b,a].map(row=>f.links.change(diary,row,true,()=>true)));
  assert.equal((await f.links.read(diary)).length,2);
  await assert.rejects(f.links.change(diary,{...a,rootId:diary},true,()=>true));
  const bad={schema:77,tasks:[a]};f.map.set(key,bad);
  await assert.rejects(f.links.change(diary,b,false,()=>true));
  assert.deepEqual(f.map.get(key),bad);
});

test('任务创建成功而关联保存失败时只提示重新关联，不重复提交原生块',async t=>{
  const f=fixture(t);await tick();f.broken();
  await f.click('add');f.one('[name=title]').value='先保留原任务';
  await f.save();
  assert.equal(f.counts.creates,1);
  assert.match(f.one('[data-daily-result]').textContent!,/关联已有任务/);
  assert.equal(f.host.querySelector('[data-plan=save]'),null);
  assert.equal(f.rows.get(id(701))?.title,'先保留原任务');
});

test('未确认写入后禁用重复发送，用户可取消关闭',async t=>{
  const f=fixture(t);await tick();f.uncertain();
  await f.click('add');f.one('[name=title]').value='核对一次';
  await f.save();
  assert.equal(f.one('[data-plan=save]').disabled,true);
  assert.equal(f.counts.creates,1);
  f.one('[data-plan=cancel]').click();assert.equal(f.ui.editing,false);
});

test('关闭页面会取消搜索计时，迟到的编辑与选择结果不能复活界面或写入笔记',async t=>{
  const f=fixture(t,{blank:true});
  f.native(1);
  await f.click('attach');
  const input=f.one('[data-daily-search]');input.value='任务';
  input.dispatchEvent(new input.ownerDocument.defaultView!.Event('input'));
  const count=f.queries.length;
  f.hide();f.ui.dispose();
  await new Promise(resolve=>setTimeout(resolve,205));
  assert.equal(f.queries.length,count);
  assert.equal(f.host.childElementCount,0);assert.equal(f.host.onclick,null);
  assert.equal(f.counts.ensures,0);
});
