import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {assertTaskCreation} from './task-create-contract.ts';
import {DailyTasks,dailyTaskStyles} from '../src/work/daily-tasks.ts';
import {DailyLinks,dailyPageSize} from '../src/work/daily-tasks-links.ts';
import {TodoService,TODO_KEY,type TodoMeta,type TodoState} from '../src/todos/service.ts';
import {UnconfirmedAppend} from '../src/todos/inbox-id.ts';
import type {NativeTodo,TodoKernel,TodoQuery} from '../src/todos/types.ts';
import type {StoragePort} from '../src/work/store.ts';

const id=(n:number)=>'20261230101010-'+String(n).padStart(7,'0');
const diary=id(1000),diary2=id(1001),box=id(2000),inbox=id(3000),project=id(4000);
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const day='2026-12-29',key='daily-tasks-v1-'+diary;
function fixture(t:TestContext,options:{blank?:boolean;noInbox?:boolean;documents?:boolean}={}){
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
  const service=new TodoService(store,kernel,()=>inbox,options.documents?{
    async listNotebooks(){return [{id:box,name:'笔记本'}];},
    async searchDocuments(){return [{id:diary2,title:'复盘',notebookId:box}];},
    async open(){}
  }:undefined);
  const links=new DailyLinks(store,service);
  const opts={
    service,storage:store,day,document:()=>doc,current:()=>current,projects:async()=>[{id:project,title:'读书会'}],
    ensureDocument:async():Promise<string|undefined>=>{ensures++;return doc=diary;}
  };
  const mount=()=>new DailyTasks(host,opts);
  const ui=mount();
  t.after(()=>{ui.dispose();dom.window.close();});
  const one=(s:string)=>{
    const el=host.querySelector<HTMLButtonElement>(s);assert.ok(el,s+' '+host.textContent);return el;
  };
  const click=async (act:string)=>{one('[data-daily-action="'+act+'"]').click();await tick();};
  const save=async()=>{one('[data-plan=save]').click();await tick();};
  return {map,host,ui,service,links,rows,queries,native,one,click,save,mount,store,opts,
    switchDoc:(d:string)=>{doc=d;ui.refresh();},
    broken:(value=true)=>{failWrite=value;},uncertain:()=>{uncertain=true;},hide:()=>{current=false;},
    get counts(){return {ensures,creates,reads,books};}};
}

test('日记编辑任务可以改关联文档，移除此篇后刷新日记，不改动任务块、排期或来源',async t=>{
  const f=fixture(t,{documents:true});
  const task=f.native(7,{source:id(97),workId:project});
  await f.links.change(diary,task,true,()=>true);
  f.ui.refresh();await tick();
  await f.click('edit');
  assert.equal(f.one('[data-document-open]').dataset.documentOpen,diary);
  f.one('[data-document-remove]').click();
  const query=f.one('[data-document-query]');
  query.value='复盘';
  query.dispatchEvent(new f.host.ownerDocument.defaultView!.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
  await tick();
  f.one('[data-document-add]').click();
  assert.equal((await f.links.read(diary)).length,1);
  await f.save();
  assert.equal(f.host.querySelector('[data-daily-item]'),null);
  assert.deepEqual(await f.links.read(diary),[]);
  assert.equal((await f.links.read(diary2))[0].id,task.id);
  assert.equal(f.rows.get(task.id),task);
  assert.deepEqual((await f.service.read()).items[task.id],{box,rootId:inbox,source:id(97),workId:project});
});

test('打开空日记不创建文档或查询任务，确认新建才创建并关联独立原生任务，保存后仅留 ID',async t=>{
  const f=fixture(t,{blank:true});
  assert.deepEqual(f.counts,{ensures:0,creates:0,reads:0,books:0});
  await f.click('add');
  assert.equal(f.ui.editing,true);
  assertTaskCreation(f.host);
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
  assert.equal(m.deadline,'');
  assert.equal(f.one('[data-daily-count]').textContent,'1');
  assert.equal(f.one('[data-view-task]').dataset.viewTask,ref.id);
  f.one('[data-view-task]').click();await tick();
  assert.ok(f.ui.editing);
  f.one('[data-plan=cancel]').click();await tick();
  assert.equal(f.counts.creates,1);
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
  f.one('[name=category]').value='纪要';
  await f.save();
  const state=await f.service.read();
  assert.equal(state.inbox!.id,inbox);assert.equal(state.inbox!.box,box);
  assert.equal(state.items[id(701)].workId,project);
  assert.equal(state.items[id(701)].category,'纪要');
  assert.match(f.one('[data-daily-result]').textContent!,/读书会.*#纪要.*查看任务/);
  assert.equal(f.counts.creates,1);
});

test('日记回执长项目名可断行，项目和标签均以纯文本展示',async t=>{
  const f=fixture(t);await tick();
  const title='Roadmap'.repeat(17)+'<img>';
  f.opts.projects=async()=>[{id:project,title}];
  const doc=f.host.ownerDocument;
  doc.head.appendChild(doc.createElement('style')).textContent=dailyTaskStyles;
  await f.click('add');
  f.one('[name=title]').value='核对草稿';
  f.one('[data-plan=assign]').click();await tick();
  f.one('[name=work]').value=project;
  f.one('[name=category]').value='<b>归档';
  await f.save();
  const result=f.one('[data-daily-result]');
  assert.ok(result.textContent!.includes(title+'」 · #<b>归档'));
  assert.equal(result.querySelector('img,b'),null);
  assert.equal(doc.defaultView!.getComputedStyle(result).overflowWrap,'anywhere');
});

test('关联已有任务支持搜索和完成筛选，同一项可在两篇日记中使用，解除和撤销不改动任务',async t=>{
  const f=fixture(t);
  const task=f.native(1,{important:true});
  f.native(2,{},true);
  f.native(3,{manual:true},false,diary);
  await tick();assert.equal(f.queries.length,0);
  assert.equal(f.host.querySelector('[data-daily-action=attach]'),null);
  await f.click('add');f.one('[name=title]').value='笔记中的草稿';
  await f.click('attach');await f.click('compose-new');
  assert.equal(f.one('[name=title]').value,'笔记中的草稿');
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

test('日记里的跨日任务可修改和缩短，倒序日期不创建，关联始终指向同一任务',async t=>{
  const f=fixture(t,{blank:true});
  await f.click('add');
  f.one('[name=title]').value='跨年轮值';
  f.one('[name=endDay]').value='2026-12-28';
  await f.save();
  assert.equal(f.counts.ensures,0);
  assert.match(f.one('.plan-error').textContent!,/结束日期/);
  f.one('[name=endDay]').value='2027-01-02';
  f.one('[name=allDay]').click();
  f.one('[name=start]').value='23:00';
  f.one('[name=end]').value='06:00';
  await f.save();
  const read=async()=>(await f.service.read()).items[id(701)];
  assert.equal((await read()).endDay,'2027-01-02');
  assert.match(f.one('.sac-daily-info').textContent!,/2026-12-29 23:00–2027-01-02 06:00/);
  await f.click('edit');
  assert.equal(f.one('[name=endDay]').value,'2027-01-02');
  f.one('[name=endDay]').value='2026-12-30';
  await f.save();
  assert.equal((await read()).endDay,'2026-12-30');
  await f.click('edit');
  f.one('[name=endDay]').value='';
  await f.save();
  assert.match(f.one('.plan-error').textContent!,/跨天/);
  f.one('[name=allDay]').click();
  await f.save();
  assert.equal((await read()).due,day);
  assert.equal((await read()).endDay,undefined);
  assert.equal((await read()).endTime,undefined);
  assert.equal(f.counts.creates,1);
  assert.deepEqual(await f.links.read(diary),[{id:id(701),box,rootId:inbox}]);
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
  assert.match(f.one('[data-daily-result]').textContent!,/任务已创建.*尚未关联.*重新关联/);
  assert.equal(f.host.querySelector('[data-plan=save]'),null);
  assert.equal(f.rows.get(id(701))?.title,'先保留原任务');
  const before=await f.service.read();
  await f.click('relink'); // still offline
  assert.deepEqual(await f.links.read(diary),[]);
  f.broken(false);
  const again=f.one('[data-daily-action=relink]');
  again.click();again.click();
  assert.match(f.one('[data-daily-result]').textContent!,/正在核对/);await tick();
  assert.doesNotMatch(f.one('[data-daily-result]').textContent!,/新建/);
  assert.match(f.one('[data-daily-result]').textContent!,/收集箱.*无标签.*查看任务/);
  assert.equal(f.host.querySelector('[data-daily-action=relink]'),null);
  assert.equal(f.one('[data-daily-item]').dataset.dailyItem,id(701));
  assert.equal((await f.links.read(diary)).length,1);
  assert.deepEqual(await f.service.read(),before);
  assert.equal(f.counts.creates,1);
});

test('关联回执丢失时读取实际结果，不再提示补写已存在的关联',async t=>{
  const f=fixture(t);await tick();
  const save=f.store.saveData;
  f.store.saveData=async(k,v)=>{await save(k,v);if(k===key)throw Error('timeout');};
  await f.click('add');f.one('[name=title]').value='核对回执';await f.save();
  assert.equal(f.counts.creates,1);
  assert.equal(f.one('[data-daily-item]').dataset.dailyItem,id(701));
  assert.match(f.one('[data-daily-result]').textContent!,/已新建并关联/);
  assert.equal(f.host.querySelector('[data-daily-action=relink]'),null);
});

test('另一窗口补全关联时，重新关联只核对，不再次写入',async t=>{
  const f=fixture(t);await tick();f.broken();
  await f.click('add');f.one('[name=title]').value='只建一次';await f.save();f.broken(false);
  await f.links.change(diary,f.rows.get(id(701))!,true,()=>true);
  let writes=0;
  f.store.saveData=()=>{writes++;};
  await f.click('relink');
  assert.equal(writes,0);assert.equal(f.counts.creates,1);
  assert.equal(f.one('[data-daily-item]').dataset.dailyItem,id(701));
});

test('关联记录无法核对或任务移出原位置时，引导选择已有任务，保留原数据',async t=>{
  const f=fixture(t);await tick();f.broken();
  await f.click('add');f.one('[name=title]').value='已移动';await f.save();f.broken(false);
  f.rows.get(id(701))!.rootId=diary2;
  await f.click('relink');
  assert.match(f.one('[data-daily-result]').textContent!,/关联已有任务/);
  assert.equal(f.host.querySelector('[data-daily-action=relink]'),null);
  assert.deepEqual(await f.links.read(diary),[]);
  await f.click('add');f.one('[name=title]').value='核对关联';
  const bad={schema:9,tasks:[]};
  f.map.set(key,bad);await f.save();
  assert.match(f.one('[data-daily-result]').textContent!,/关联已有任务/);
  assert.equal(f.host.querySelector('[data-daily-action=relink]'),null);
  assert.deepEqual(f.map.get(key),bad);
  assert.equal(f.counts.creates,2);
});

test('空白日期创建笔记失败时保留任务草稿，重试只创建一次',async t=>{
  const f=fixture(t,{blank:true});
  const ensure=f.opts.ensureDocument;
  f.opts.ensureDocument=async()=>undefined;
  await f.click('add');f.one('[name=title]').value='保留草稿';await f.save();
  assert.match(f.one('.plan-error').textContent!,/任务未创建.*笔记/);
  assert.equal(f.one('[name=title]').value,'保留草稿');
  assert.equal(f.counts.creates,0);assert.equal(f.one('[data-plan=save]').disabled,false);
  f.opts.ensureDocument=ensure;
  await f.save();assert.equal(f.counts.creates,1);
});

test('慢写入期间重复提交或切换日记，不重复创建或补写已切换的日记',async t=>{
  const f=fixture(t);await tick();
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>release=resolve),add=f.service.add.bind(f.service);
  f.service.add=async input=>{await gate;return add(input);};
  await f.click('add');f.one('[name=title]').value='一次';
  const form=f.one('dialog form');
  for(let i=0;i<2;i++)form.dispatchEvent(new form.ownerDocument.defaultView!.Event('submit',{bubbles:true,cancelable:true}));
  await tick();assert.equal(f.ui.busy,true);
  f.switchDoc(diary2);release();await tick();
  assert.equal(f.counts.creates,1);
  assert.deepEqual(await f.links.read(diary),[]);assert.deepEqual(await f.links.read(diary2),[]);
  assert.equal(f.host.querySelector('[data-daily-action=relink]'),null);
  assert.equal(f.one('[data-daily-result]').textContent!,'');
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
  await f.click('add');await f.click('attach');
  const input=f.one('[data-daily-search]');input.value='任务';
  input.dispatchEvent(new input.ownerDocument.defaultView!.Event('input'));
  const count=f.queries.length;
  f.hide();f.ui.dispose();
  await new Promise(resolve=>setTimeout(resolve,205));
  assert.equal(f.queries.length,count);
  assert.equal(f.host.childElementCount,0);assert.equal(f.host.onclick,null);
  assert.equal(f.counts.ensures,0);
});

test('重新关联只在原日记中有效，切换日记后不会复用失败的关联',async t=>{
  const f=fixture(t);await tick();f.broken();
  await f.click('add');f.one('[name=title]').value='不可跨日记关联';await f.save();
  const retry=f.one('[data-daily-action=relink]');
  f.switchDoc(diary2);f.broken(false);await tick();
  assert.equal(f.host.querySelector('[data-daily-action=relink]'),null);
  retry.click();await tick();
  assert.deepEqual(await f.links.read(diary2),[]);
  assert.equal(f.counts.creates,1);
});

test('无法确认写入时禁止重复回车，不能误报任务未创建或提供重新关联',async t=>{
  const f=fixture(t);await tick();f.uncertain();
  await f.click('add');f.one('[name=title]').value='只发送一次';
  await f.save();
  const form=f.one('dialog form');
  form.dispatchEvent(new form.ownerDocument.defaultView!.Event('submit',{bubbles:true,cancelable:true}));await tick();
  assert.equal(f.counts.creates,1);assert.equal(f.one('[name=title]').value,'只发送一次');
  assert.doesNotMatch(f.one('.plan-error').textContent!,/未创建/);
  assert.match(f.one('.plan-error').textContent!,/未确认/);
  assert.equal(f.host.querySelector('[data-daily-action=relink]'),null);
});

test('关联已有任务和日记中的同一任务同时标出计划时段和独立截止时间，引用不改排期',async t=>{
  const f=fixture(t);
  const task=f.native(1,{due:'2029-12-30T09:30',endTime:'10:45',deadline:'2030-01-02T18:00'});
  await tick();
  const state=await f.service.read();
  await f.click('add');await f.click('attach');
  const detail=()=>f.one('.sac-daily-info').textContent!;
  const initial=detail();
  assert.match(initial,/计划.*2029-12-30 09:30.*10:45/);
  assert.match(initial,/截止.*2030-01-02 18:00/);
  await f.click('link');
  assert.equal(f.one('[data-daily-item]').dataset.dailyItem,task.id);
  assert.equal(detail(),initial);
  assert.deepEqual(await f.service.read(),state);
});

test('日记中仅有截止日的任务不会补计划，原有共用日期只显示一次',async t=>{
  const f=fixture(t);
  f.native(1,{deadline:'2030-02-11'});
  f.native(2,{due:'2030-02-12'});
  await tick();
  await f.click('add');await f.click('attach');
  const line=(n:number)=>f.one('[data-daily-match="'+id(n)+'"] .sac-daily-info').textContent!;
  assert.match(line(1),/截止.*2030-02-11/);
  assert.doesNotMatch(line(1),/计划/);
  assert.equal(line(2).match(/2030-02-12/g)?.length,1);
});

test('日记编辑已关联任务可以分配项目或改回收集箱，保留日记关联且不补日期',async t=>{
  const f=fixture(t);
  const task=f.native(1,{category:'生活',source:id(88),important:true});
  await f.links.change(diary,task,true,()=>true);f.ui.refresh();await tick();
  for(const target of [project,'']){
    await f.click('edit');
    f.one('[data-plan=assign]').click();await tick();
    f.one('[name=work]').value=target;
    await f.save();
    const saved=(await f.service.read()).items[task.id];
    assert.equal(saved.workId,target||undefined);
    assert.equal(saved.due,undefined);assert.equal(saved.source,id(88));assert.equal(saved.category,'生活');
    assert.equal(f.host.querySelectorAll('[data-daily-item]').length,1);
  }
});

test('从日记任务第二页创建，回执可打开第一页的新任务，原分页与来源保留',async t=>{
  const f=fixture(t);
  for(let i=1;i<=dailyPageSize+1;i++)await f.links.change(diary,f.native(i),true,()=>true);
  f.ui.refresh();await tick();await f.click('next');
  await f.click('add');
  f.one('[name=title]').value='讨论进展';
  await f.save();
  assert.equal(f.one('[data-daily-count]').textContent,String(dailyPageSize+2));
  assert.equal(f.one('[data-daily-action=next]').disabled,true);
  assert.equal(f.host.querySelector('[data-daily-item="'+id(701)+'"]'),null);
  assert.deepEqual((await f.links.read(diary))[0],{id:id(701),rootId:inbox,box});
  const reads=f.queries.length;
  f.one('[data-view-task]').click();await tick();
  assert.ok(f.ui.editing);
  assert.match(f.one('dialog').textContent!,/讨论进展/);
  f.one('[data-plan=cancel]').click();await tick();
  assert.equal(f.one('[data-daily-action=next]').disabled,true);
  assert.equal(f.queries.length,reads);
  assert.equal(f.counts.creates,1);
});
