import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {TodoPanel} from '../src/todos/panel.ts';
import {TodoService,type TodoState} from '../src/todos/service.ts';
import type {TodoKernel,NativeTodo,TodoSeed,TodoQuery,WorkGroupScope} from '../src/todos/types.ts';
import {todayKey,dayOffset} from '../src/todos/date.ts';

const id=(n:number)=>'20281222120000-'+String(n).padStart(7,'0');
const box=id(901),rootId=id(900),work=id(902),sibling=id(903),other=id(904);
const group:WorkGroupScope={name:'阅读',works:new Map([[work,'读书会'],[sibling,'读书笔记']])};
const only:WorkGroupScope={name:'',works:new Map([[work,'独立学习']])};
const names=new Map([...group.works,[other,'项目工作区'] as const]);
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
function fixture(t:TestContext,options:TodoSeed={}){
  const dom=new JSDOM('<main></main>'),doc=dom.window.document;
  const rows:NativeTodo[]=[],queries:TodoQuery[]=[],checks:string[]=[],sent:string[]=[];
  let data:TodoState={schema:1,scopes:[],items:{},inbox:{id:rootId,box,title:'收集箱'}};
  let validation=async(_id:string)=>true;
  const row=(title:string,workId?:string,category?:string,due?:string,done=false)=>{
    const task:NativeTodo={id:id(rows.length+1),title,box,rootId,done,updated:''};
    if(workId||category||due)data.items[task.id]={box,rootId,workId,category,due};
    rows.push(task);
    return task;
  };
  const kernel:TodoKernel={
    async notebooks(){throw Error('不应读取笔记本');},
    async document(){return null;},
    async createInbox(){throw Error('不应创建收集箱');},
    async create(parent,title){
      const task=row(title);
      if(parent!==rootId)task.parentId=parent;
      return task;
    },
    async list(q){
      queries.push(q);
      return rows.filter(r=>(q.ids?.includes(r.id)||q.scopes?.some(s=>s.id===r.rootId))&&(!q.search||r.title.includes(q.search))
        &&(!q.cursor||q.cursor>r.id)&&r.done===q.done).sort((a,b)=>b.id.localeCompare(a.id)).slice(0,q.limit);
    },
    async get(key){return rows.find(r=>r.id===key)??null;},
    async toggle(task,value){task.done=value;return task;},
  };
  const service=new TodoService({loadData:()=>structuredClone(data),saveData:(_key,value)=>{data=structuredClone(value) as TodoState;}},kernel);
  const ui:ConstructorParameters<typeof TodoPanel>[1]={
    name:'workgroup-test',doc,listen:()=>()=>{},async openBlock(){},
    works:async key=>{assert.ok(key,'无需额外加载项目目录');return names.has(key)?[{id:key,title:names.get(key)!}]:[];},
    async verifyGroupWork(key,scope){
      assert.equal(scope,options.group??group);checks.push(key);return validation(key);
    },
    tools:{assistant:()=>({
      catalog:async()=>[{kind:'api',key:'model',label:'测试'}],
      extract:async(_choice:unknown,draft:string)=>{sent.push(draft);return [{title:'准备提纲'},{title:'整理摘录'}];},
    })} as unknown as ConstructorParameters<typeof TodoPanel>[1]['tools'],
  };
  const panel=new TodoPanel(service,ui,{group,workNames:names,...options},()=>{});
  t.after(async()=>{await panel.dispose();dom.window.close();});
  const get=(q:string)=>doc.querySelector<HTMLInputElement>(q)!;
  const idle=async()=>{
    for(let i=0;i<50&&doc.querySelector('dialog[aria-busy]');i++)await tick();
    assert.equal(doc.querySelector('dialog[aria-busy]'),null);
  };
  const click=async(q:string)=>{get(q).click();await idle();};
  const input=(q:string,value:string,event='input')=>{
    const target=get(q);target.value=value;target.dispatchEvent(new dom.window.Event(event,{bubbles:true}));
  };
  const visible=()=>[...doc.querySelectorAll<HTMLElement>('article[data-id]')].map(article=>article.dataset.id);
  return {get,doc,click,input,idle,visible,rows,queries,checks,sent,row,data:()=>data,panel,
    check:(fn:typeof validation)=>{validation=fn;}};
}

test('组内管理待办按工作区和分类取交集，今天、计划、已完成、搜索和分页不扩大范围',async t=>{
  const f=fixture(t,{category:'笔记'});
  const today=todayKey(),later=dayOffset(1,today);
  const due=f.row('完成复盘',work,'笔记',today);
  const future=f.row('写摘要',sibling,'笔记',later);
  const finished=f.row('检查引用',work,'笔记',today,true);
  const otherCategory=f.row('联系主讲人',sibling,'会议',today);
  for(let i=0;i<47;i++)f.row('讨论主题 '+i,work,'笔记');
  f.row('同名异组',other,'笔记',today);f.row('其他分组',other,'外组分类');
  f.row('未分配',undefined,'笔记',today);
  await f.idle();
  assert.match(f.get('[data-heading]').textContent!,/阅读/);
  assert.deepEqual(f.visible().length,48);
  assert.doesNotMatch(f.get('[data-category-filter]').textContent!,/外组分类/);
  await f.click('[data-to=next]');assert.deepEqual(f.visible(),[due.id]);
  await f.click('[data-tab=today]');assert.deepEqual(f.visible(),[due.id]);
  await f.click('[data-tab=later]');assert.deepEqual(f.visible(),[future.id]);
  await f.click('[data-tab=done]');assert.deepEqual(f.visible(),[finished.id]);
  await f.click('[data-tab=all]');await f.click('[data-to=search]');
  f.input('[data-query]','写摘要');await f.click('[data-search] button[type=submit]');
  assert.deepEqual(f.visible(),[future.id]);
  assert.ok(f.queries.every(q=>!q.scopes?.length&&q.ids!.every(key=>group.works.has(f.data().items[key].workId!))));
  await f.click('[data-to=end-search]');
  f.input('[data-category-filter]','会议','change');await f.idle();
  assert.deepEqual(f.visible(),[otherCategory.id]);
});
test('独立收集箱与当前组互不污染，返回时保留原筛选，新增不预填分类或归属',async t=>{
  const f=fixture(t,{category:'笔记',group:only});
  const local=f.row('复盘',work,'笔记'),loose=f.row('抓取材料');
  await f.idle();assert.deepEqual(f.visible(),[local.id]);
  assert.match(f.get('[data-heading]').textContent!,/未分组/);
  assert.equal(f.get('[data-add-work]').value,'');
  assert.equal(f.get('[data-add] [name=category]').value,'');
  await f.click('[data-tab=inbox]');
  assert.equal(f.get('[data-add-work]').value,'');assert.deepEqual(f.visible(),[loose.id]);
  assert.equal(f.get('[data-add] [name=category]').value,'');
  f.input('[data-title]','自由记录');await f.click('.to-submit');
  assert.equal(f.data().items[f.rows.at(-1)!.id]?.workId,undefined);
  await f.click('[data-tab=all]');
  assert.equal(f.get('[data-category-filter]').value,'笔记');
  assert.equal(f.get('[data-add-work]').value,'');assert.deepEqual(f.visible(),[local.id]);
});
test('组内快速新建默认为收集箱，显式分配时复核工作区且失败保留草稿',async t=>{
  const f=fixture(t,{compose:true,category:'会议'});
  await f.idle();
  assert.match(f.get('[data-add-group]').textContent!,/阅读/);
  assert.equal(f.queries.length,0);
  assert.deepEqual([...f.doc.querySelectorAll<HTMLOptionElement>('[data-add-work] option')].map(v=>v.value),['',work,sibling]);
  assert.equal(f.get('[data-add-work]').value,'');
  assert.equal(f.get('[data-add] [name=category]').value,'');
  f.input('[data-title]','联系主讲人');
  f.input('[data-add] [name=category]','会议');
  f.input('[data-add-work]',sibling,'change');f.check(async()=>false);await f.click('.to-submit');
  assert.equal(f.rows.length,0);assert.equal(f.get('[data-title]').value,'联系主讲人');
  f.check(async()=>true);await f.click('.to-submit');
  assert.equal(f.doc.querySelector('dialog'),null);assert.deepEqual(f.checks,[sibling,sibling]);
  assert.deepEqual(f.data().items[f.rows[0].id],{rootId,box,category:'会议',workId:sibling});
});
test('分组内的子任务继承父工作区，编辑移出组后刷新当前组并提示',async t=>{
  const f=fixture(t),parent=f.row('准备读书会',sibling,'会议');
  await f.idle();await f.click('[data-to=edit]');await f.click('[data-to=child]');
  f.input('[data-title]','确认场地');await f.click('.to-submit');
  assert.equal(f.rows[1].parentId,parent.id);
  assert.equal(f.data().items[f.rows[1].id].workId,sibling);
  assert.deepEqual(f.checks,[sibling]);
  await f.click('[data-to=edit]');f.input('[data-edit] [name=work]',other,'change');await f.click('[data-edit] button[type=submit]');
  assert.deepEqual(f.visible(),[parent.id]);assert.equal(f.data().items[f.rows[1].id].workId,other);
  assert.match(f.get('[data-todo-notice]').textContent!,/已移出当前分组/);
});
test('已在外部移出当前组的待办不能继续打勾、修改或撤销',async t=>{
  const f=fixture(t),row=f.row('原组工作区',work);
  await f.idle();f.data().items[row.id].workId=other;
  await f.click('[data-to=toggle]');assert.equal(row.done,false);
  await f.click('[data-to=edit]');f.input('[data-edit] [name=category]','修改');
  await f.click('[data-edit] button[type=submit]');assert.equal(f.data().items[row.id].category,undefined);
  f.data().items[row.id].workId=work;await f.click('[data-to=cancel]');await f.click('[data-to=toggle]');
  assert.equal(row.done,true);f.data().items[row.id].workId=other;await f.click('[data-to=undo]');
  assert.equal(row.done,true);
});
test('AI 提取只发草稿，按组选择工作区后逐条复核，部分成功后仅重试未写入项',async t=>{
  const f=fixture(t,{category:'笔记'});await f.idle();
  f.input('[data-title]','讨论议程');f.input('[data-add] [name=category]','笔记');await f.click('[data-to=tools]');
  await f.click('.to-extract .dx-trigger');await tick();await f.click('.to-extract [role=option]');await f.click('[data-generate]');await tick();
  assert.deepEqual(f.sent,['讨论议程']);
  await f.click('[data-all]');assert.ok(f.get('[data-save]').disabled);
  assert.doesNotMatch(f.get('[data-batch-work]').textContent!,/项目工作区/);
  f.input('[data-batch-work]',work,'change');
  f.check(async()=>f.checks.length===1);
  await f.click('[data-save]');await tick();assert.equal(f.rows.length,1);
  assert.equal(f.data().items[f.rows[0].id].workId,work);
  assert.match(f.get('output').textContent!,/项目/);
  f.check(async()=>true);f.input('[data-batch-work]',sibling,'change');await f.click('[data-save]');await tick();
  assert.deepEqual(f.rows.map(r=>r.title),['准备提纲','整理摘录']);
  assert.equal(f.data().items[f.rows[1].id].workId,sibling);
  assert.equal(f.data().items[f.rows[1].id].category,'笔记');
  await f.click('[data-to=tools]');assert.equal(f.visible().length,2);
  assert.deepEqual(f.checks,[work,work,sibling]);
});
test('跨收集箱查看待办不改变在写草稿的归属，清空草稿后新建回到未分配',async t=>{
  const f=fixture(t,{category:'会议'});await f.idle();
  f.input('[data-add-work]',work,'change');f.input('[data-title]','草稿');
  await f.click('[data-tab=inbox]');
  assert.equal(f.get('[data-add-work]').value,work);assert.equal(f.get('[data-assign-controls] span').textContent,'阅读');
  await f.click('.to-submit');
  assert.equal(f.data().items[f.rows[0].id].workId,work);assert.deepEqual(f.visible(),[]);
  assert.equal(f.panel.snapshot().view,'inbox');
  assert.equal(f.get('[data-view-task]').dataset.viewTask,f.rows[0].id);
  await f.click('[data-tab=inbox]');f.input('[data-title]','未分配');
  await f.click('[data-tab=all]');assert.equal(f.get('[data-assign-controls] span').textContent,'收集箱');
  f.input('[data-title]','');
  assert.doesNotMatch(f.get('[data-add-work]').textContent!,/项目工作区/);
  f.input('[data-title]','新的组内任务');await f.click('.to-submit');
  assert.equal(f.rows.length,2);assert.match(f.get('[data-todo-notice]').textContent!,/收集箱.*查看任务/);
  assert.equal(f.data().items[f.rows[1].id]?.workId,undefined);
  assert.equal(f.data().items[f.rows[1].id]?.category,undefined);
  assert.deepEqual(f.panel.snapshot(),{view:'all',category:'会议'});
});
test('工作区校验中关闭快速新增时，延迟回执不能新建原生待办',async t=>{
  const f=fixture(t,{compose:true,group:only});await f.idle();
  let release!:(valid:boolean)=>void;
  f.check(()=>new Promise<boolean>(resolve=>release=resolve));
  f.input('[data-title]','关闭就不写入');f.input('[data-add-work]',work,'change');
  f.get('.to-submit').click();await tick();const closed=f.panel.dispose();
  release(true);await closed;
  assert.deepEqual(f.checks,[work]);assert.equal(f.rows.length,0);
});

test('提取到另一个项目和标签后，已经保存的任务有独立回执，返回保留浏览条件',async t=>{
  const f=fixture(t,{category:'笔记'});await f.idle();
  f.input('[data-title]','安排讨论');await f.click('[data-to=tools]');
  await f.click('.to-extract .dx-trigger');await tick();await f.click('.to-extract [role=option]');await f.click('[data-generate]');await tick();
  f.input('[data-batch-work]',sibling,'change');
  f.input('[data-batch-category] [name=category]','会议','change');
  await f.click('[data-all]');await f.click('[data-save]');await tick();
  assert.equal(f.rows.length,2);
  const views=f.get('[data-confirm]').querySelectorAll<HTMLButtonElement>('[data-view-task]');
  assert.equal(views.length,2);
  for(const [index,button] of Array.from(views).entries()){
    assert.equal(button.dataset.viewTask,f.rows[index].id);
    assert.ok(button.parentElement?.textContent?.includes(group.works.get(sibling)!+'」 · #会议'));
  }
  await f.click('[data-to=tools]');await f.idle();
  assert.equal(f.get('[data-category-filter]').value,'笔记');
  assert.equal(f.visible().length,0);
});
