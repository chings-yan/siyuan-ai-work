import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {TodoService,type TodoMeta,type TodoState} from '../src/todos/service.ts';
import {TodoPanel} from '../src/todos/panel.ts';
import {projectTodos} from '../src/todos/projection.ts';
import {ExtractPanel} from '../src/todos/extract-panel.ts';
import type {TodoAssistant} from '../src/todos/assistant.ts';
import type {NativeTodo,TodoKernel,TodoQuery,TodoSeed} from '../src/todos/types.ts';

const id=(n:number)=>'20281221000000-'+String(n).padStart(7,'0');
const box=id(5000),rootId=id(5001),workId=id(5002);
function fixture(){
  let disk:TodoState={schema:1,scopes:[],items:{},inbox:{id:rootId,box,title:'收集箱'}};
  const rows:NativeTodo[]=[],queries:TodoQuery[]=[];
  const kernel:TodoKernel={
    async notebooks(){throw Error('无需列出笔记本');},
    async createInbox(){throw Error('已有收集箱');},
    async document(){return null;},
    async get(key){return rows.find(r=>r.id===key)??null;},
    async create(parent,title){
      const row={id:id(rows.length+1),box,rootId,done:false,title,updated:'',...parent!==rootId&&{parentId:parent}};
      rows.push(row);return row;
    },
    async list(query){
      queries.push(query);
      return rows.filter(t=>(query.ids?.includes(t.id)||query.scopes?.some(s=>s.id===t.rootId))
        &&(!query.cursor||query.cursor>t.id)&&(!query.search||t.title.includes(query.search))&&t.done===query.done)
        .sort((a,b)=>b.id.localeCompare(a.id)).slice(0,query.limit);
    },
    async toggle(task,done){task.done=done;return task;},
  };
  const api=new TodoService({
    loadData(){return structuredClone(disk);},
    saveData(_key,data){disk=structuredClone(data) as TodoState;},
  },kernel);
  return {api,queries,rows,state:()=>disk};
}

test('分类独立存入附加信息，未分类兼容旧待办，非法输入不会写入原文',async()=>{
  const {api,rows}=fixture();
  for(const category of ['*','未分类','全部分类','\n','字'.repeat(25),null as unknown as string])
    await assert.rejects(api.add({title:'准备归档',fields:{category}}),/标签/);
  assert.equal(rows.length,0);
  const {task}=await api.add({title:'准备归档',fields:{category:'  学习  笔记  '}});
  const read=async()=>(await api.read()).items[task.id];
  assert.deepEqual(await read(),{rootId,box,category:'学习 笔记'});
  assert.equal(task.title,'准备归档');
  const initial=await read();
  await api.update(task,{workId,important:true});
  assert.equal((await read()).category,initial.category);
  await api.saveDraft(task,await read(),{});
  assert.deepEqual(await read(),initial);
  await api.reschedule(task,initial,{due:'2031-01-02'});
  await api.reschedule(task,await read(),{});
  assert.deepEqual(await read(),initial);
  await api.reschedule(task,initial,{category:undefined});
  assert.equal(await read(),undefined);
});

test('跨窗口改期与分类只变动各自字段，同一项冲突整次拒绝，撤销保留后来的分类',async()=>{
  const {api}=fixture();
  const {task}=await api.add({title:'计划',fields:{category:'学习',due:'2030-01-01',workId,important:true},source:id(819)});
  const read=async()=>(await api.read()).items[task.id];
  const before=await read();
  const moved={due:'2030-01-03T09:00',endTime:'10:30'};
  await api.reschedule(task,before,moved);
  await api.reschedule(task,before,{due:before.due,category:'生活'});
  const merged=await read();
  assert.deepEqual(merged,{...before,...moved,category:'生活'});
  await assert.rejects(api.reschedule(task,before,{due:'2030-01-05',category:'私人'}),/其他位置/);
  await assert.rejects(api.reschedule(task,before,{due:'2030-01-05',category:'生活'}),/其他位置/);
  assert.deepEqual(await read(),merged);
  await api.saveDraft(task,merged,{...merged,category:'活动'},merged.source);
  await api.reschedule(task,merged,{due:before.due});
  assert.deepEqual(await read(),{...before,category:'活动'});
  await assert.rejects(api.saveDraft(task,merged,{...merged,category:'',important:false},merged.source),/其他位置/);
  assert.equal((await read()).important,true);
});

test('分类筛选先取来源、工作区和日期交集，再分批查询。未分类包含无本地记录的任务',async()=>{
  const {api,queries,rows,state}=fixture();
  const items=state().items;
  const due='2030-01-01';
  for(let n=1;n<=158;n++){
    const row=await api.kernel.create(rootId,'动作 '+n);
    if(n%7===0)continue;
    const meta:TodoMeta={box,rootId,due};
    if(n%3!==0)meta.category='生活';
    if(n%4===0)meta.workId=workId;
    if(n%5===0)meta.important=true;
    items[row.id]=meta;
  }
  const collect=async(category:string)=>{
    let cursor:string|undefined;
    const ids:string[]=[];
    do{
      const page=await projectTodos(api.kernel,state(),{view:'all',limit:5,cursor,category});
      ids.push(...page.rows.map(row=>row.id));
      cursor=page.next;
    }while(cursor);
    const expected=rows.filter(r=>(items[r.id]?.category??'')===category).map(r=>r.id);
    assert.deepEqual(ids,expected.reverse());
  };
  await collect('');
  queries.length=0;
  await collect('生活');
  assert.ok(queries.every(q=>!q.scopes?.length&&q.ids!.length<=5&&q.ids!.every(k=>items[k].category==='生活')));
  queries.length=0;
  const qualified=await api.page(state(),'all',workId,undefined,'动作',{category:'生活',important:true,day:due,source:'document:'+rootId});
  assert.deepEqual(qualified.rows.map(r=>r.id),[100,80,40,20].map(id));
  assert.deepEqual(queries[0].ids,qualified.rows.map(r=>r.id));
  queries.length=0;
  assert.equal((await api.page(state(),'all',undefined,undefined,undefined,{category:'不存在'})).rows.length,0);
  assert.equal(queries.length,0);
});

function panel(t:TestContext,seed:TodoSeed={}){
  const f=fixture();
  const dom=new JSDOM('<body></body>'),doc=dom.window.document;
  const view=new TodoPanel(f.api,{doc,name:'test-plugin',works:async()=>[{id:workId,title:'春季书展'}],
    openBlock:async()=>{},listen:()=>()=>{}},seed,()=>{});
  t.after(async()=>{await view.dispose();dom.window.close();});
  const get=(s:string)=>doc.querySelector<HTMLInputElement>(s)!;
  const idle=async()=>{
    for(let i=0;i<20&&doc.querySelector('dialog[aria-busy]');i++)await new Promise<void>(r=>setImmediate(r));
    assert.equal(doc.querySelector('dialog[aria-busy]'),null);
  };
  const click=async(s:string)=>{get(s).click();await idle();};
  const enter=(s:string,value:string,event='input')=>{
    const el=get(s);
    el.value=value;
    el.dispatchEvent(new dom.window.Event(event,{bubbles:true}));
  };
  return {...f,doc,idle,click,enter,get};
}
const addCategory='[data-add] [name=category]',picker='[data-category-filter]';

test('筛选不预填分类，编辑可清除，切换筛选保留手填草稿，列表和建议转义名称',async t=>{
  const f=panel(t,{view:'all'});await f.idle();
  assert.ok(f.get(picker).hidden);
  const custom='"><script>私密';
  f.enter('[data-title]','资料归档');f.enter(addCategory,custom);await f.click('.to-submit');
  assert.ok(!f.get(picker).hidden);
  assert.equal(f.get('[data-item-category]').textContent,'#'+custom);
  f.get(addCategory).click();
  assert.equal(f.get('[data-add-category] [role=option]').textContent,custom);
  f.get(addCategory).click();
  assert.equal(f.doc.querySelector('script'),null);
  f.enter(picker,custom,'change');await f.idle();
  assert.equal(f.get(addCategory).value,'');
  f.enter(addCategory,custom);f.enter('[data-title]','追加资料');await f.click('.to-submit');
  assert.equal(f.doc.querySelectorAll('article').length,2);
  await f.click('[data-to=edit]');
  assert.equal(f.get('[data-edit] [name=category]').value,custom);
  f.enter('[data-edit] [name=category]','');await f.click('[data-edit] [type=submit]');
  assert.equal(f.doc.querySelectorAll('article').length,1);
  f.enter(addCategory,'新分类');
  f.enter(picker,'','change');await f.idle();
  assert.equal(f.get(addCategory).value,'新分类');
  assert.match(f.get('article').textContent!,/追加资料/);
  f.enter('[data-title]','另一项');await f.click('.to-submit');
  assert.equal(f.get(picker).value,'');
  assert.equal(f.doc.querySelectorAll('article').length,1);
  assert.equal(f.state().items[f.rows[2].id].category,'新分类');
  assert.equal(f.get('[data-view-task]').dataset.viewTask,f.rows[2].id);
  f.enter(picker,'*','change');await f.idle();
  assert.equal(f.doc.querySelectorAll('article').length,3);
  assert.equal(f.get(addCategory).value,'');
});

test('项目快速新增仅预填明确的工作区，不继承分类或读取任务列表',async t=>{
  const f=panel(t,{compose:true,category:'项目',workId});await f.idle();
  assert.equal(f.get(addCategory).value,'');
  f.enter('[data-title]','需求复核');await f.click('.to-submit');
  assert.equal(f.doc.querySelector('dialog'),null);
  assert.equal(f.queries.length,0);
  assert.deepEqual(f.state().items[f.rows[0].id],{rootId,box,workId});
});

test('AI 提取只发送草稿，确认时分类批量应用于已选任务，调整输入后保留分类',async t=>{
  const {api,state,rows}=fixture();
  const dom=new JSDOM('<main></main>'),root=dom.window.document.querySelector('main')!,ctl=new AbortController();
  t.after(()=>{ctl.abort();dom.window.close();});
  const sends:string[]=[];
  const assistant={catalog:async()=>[{kind:'api',key:'select',label:'测试'}],
    extract:async(_choice:unknown,text:string)=>{sends.push(text);return [{title:'打印清单'},{title:'分发清单'}];}};
  new ExtractPanel(root,api,assistant as unknown as TodoAssistant,{signal:ctl.signal,draft:'任务原句',category:'私人事项',onBusy(){},onSaved(){}});
  const get=(s:string)=>root.querySelector<HTMLInputElement>(s)!;
  const tick=()=>new Promise<void>(r=>setImmediate(r));
  get('.dx-trigger').click();await tick();get('[role=option]').click();
  await tick();get('[data-generate]').click();await tick();
  assert.equal(get('[name=category]').value,'私人事项');
  get('[name=category]').value='个人';
  get('[data-adjust]').click();get('[data-generate]').click();await tick();
  assert.equal(get('[name=category]').value,'个人');
  get('[data-all]').click();get('[data-save]').click();await tick();
  assert.deepEqual(sends,['任务原句','任务原句']);
  assert.equal(rows.length,2);
  for(const row of rows)assert.equal(state().items[row.id].category,'个人');
});
