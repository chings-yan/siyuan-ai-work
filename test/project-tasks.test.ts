import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {assertTaskCreation} from './task-create-contract.ts';
import {TodoService,type TodoState,type TodoMeta} from '../src/todos/service.ts';
import type {NativeTodo,TodoKernel} from '../src/todos/types.ts';
import {ProjectTasks,type ProjectTaskDraft} from '../src/work/project-tasks.ts';
import {taskCards,taskTree} from '../src/work/project-tasks-data.ts';
import {UnconfirmedAppend} from '../src/todos/inbox-id.ts';

const id=(n:number)=>'20261230120000-'+String(n).padStart(7,'0');
const box=id(9000),rootId=id(9001),work=id(9002),other=id(9003);
const current=()=>true;
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
function fake(){
  const state:TodoState={schema:1,inbox:{id:rootId,box,title:'收集箱'},items:{},scopes:[]};
  const rows=new Map<string,NativeTodo>();
  const stats={reads:0,writes:0,links:[] as number[],titles:[] as number[],creates:[] as string[],changes:0,moves:0};
  const make=(n:number,meta:Partial<TodoMeta>={},parent?:number,done=false)=>{
    const key=id(n),task={id:key,title:'名称 <img> '+n,box,rootId,done,updated:'1',parentId:parent?id(parent):undefined};
    rows.set(key,task);
    state.items[key]={box,rootId,workId:work,...meta};
    return task;
  };
  const read=(ids:readonly string[])=>ids.flatMap(k=>rows.has(k)?[{...rows.get(k)!}]:[]);
  const kernel:TodoKernel={
    get:async k=>rows.get(k)??null,notebooks:async()=>[{id:box,title:'选择测试'}],
    document:async()=>null,createInbox:async(b,k,title)=>({id:k!,box:b,title:title!}),
    list:async q=>{assert.equal(q.limit,q.ids?.length);stats.titles.push(q.limit);return read(q.ids!);},
    links:async ids=>{stats.links.push(ids.length);return read(ids).map(({updated,title,...rest})=>rest);},
    create:async(key,title)=>{
      stats.creates.push(key);
      const t={id:id(4000+stats.creates.length),title,box,rootId,updated:'1',done:false,...key!==rootId&&{parentId:key}};
      rows.set(t.id,t);return t;
    },
    toggle:async (task,done,strict,marker)=>{
      assert.equal(rows.get(task.id)?.done,task.done);stats.changes++;
      const saved={...task,done,marker:done?'X':marker??' ',updated:task.updated+'1'};rows.set(task.id,saved);
      return saved;
    },
    reparent:async(task,parent)=>{
      stats.moves++;
      const saved={...task,parentId:parent?.id,updated:task.updated+'1'};
      rows.set(task.id,saved);return saved;
    }
  };
  const service=new TodoService({loadData:()=>{stats.reads++;return structuredClone(state);},
    saveData:(_,value)=>{stats.writes++;delete state.pendingInbox;Object.assign(state,structuredClone(value));}},kernel,()=>rootId);
  return {service,stats,state,rows,make,kernel};
}
function tab(t:TestContext,f:ReturnType<typeof fake>,detail=true){
  const markup=detail?'<section data-project-todos></section>':[work,other].map(k=>
    '<article data-work-card="'+k+'"><div data-work-id="'+k+'" data-project-summary></div></article>').join('');
  const dom=new JSDOM('<main class="sac-page-inner">'+markup+'</main>',{pretendToBeVisual:true});
  const doc=dom.window.document,root=doc.querySelector('main')!;
  const edits:string[][]=[],drafts=new Map<string,ProjectTaskDraft>();
  const mount=()=>new ProjectTasks(root,f.service,detail?work:undefined,'2026-12-30',current,(...args)=>edits.push(args),drafts);
  let ui=mount();
  const remount=()=>{ui.dispose();ui=mount();};
  t.after(()=>{ui.dispose();dom.window.close();});
  const one=(s:string)=>{const btn=root.querySelector<HTMLButtonElement>(s);assert.ok(btn,s+' in '+root.textContent);return btn;};
  const item=(n:number)=>'[data-project-task="'+id(n)+'"]';
  const button=(key:string,n?:number)=>one((n?item(n)+' ':'')+'[data-pt="'+key+'"]');
  const click=async(key:string,n?:number)=>{button(key,n).click();await tick();};
  const field=(name:string)=>{
    const input=root.querySelector<HTMLInputElement>('[data-project-compose] input[name="'+name+'"]');
    assert.ok(input&&!input.closest('[hidden]'),'添加任务时应直接显示 '+name);
    return input;
  };
  const type=(value:string,name='title')=>{
    const input=field(name);
    input.value=value;
    input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  };
  const shown=()=>[...root.querySelectorAll<HTMLElement>('[data-project-task]')].map(e=>e.dataset.projectTask);
  const drag=(a:number,b:number,child=false)=>{
    const event=(type:string)=>new dom.window.MouseEvent(type,{bubbles:true,cancelable:true,clientY:-2});
    button('drag',a).dispatchEvent(event('dragstart'));
    const target=one(item(b)+(child?' [data-pt-child]':''));
    target.dispatchEvent(event('dragover'));target.dispatchEvent(event('drop'));
  };
  return {ui,root,one,item,click,button,shown,field,type,edits,remount,drag,drafts};
}

test('项目卡片批量加载，每项只获取三条任务名称；只查询所选项目',async()=>{
  const f=fake();
  for(let n=1;n<=512;n++)f.make(n,{workId:n%2?work:other});
  f.make(513,{workId:id(9004)});
  f.make(514,{workId:work},undefined,true);
  f.state.items[id(1)].due='2026-12-31';
  const cards=await taskCards(f.service,new Set([work,other]),current);
  assert.equal(f.stats.reads,1);
  assert.deepEqual(f.stats.links,[128,128,128,128]);
  assert.deepEqual(f.stats.titles,[1,6]);
  assert.deepEqual(cards.get(work)!.rows.map(r=>r.task.id),[1,511,509].map(id));
  assert.equal(cards.get(work)?.done,1);
  const more=await taskCards(f.service,new Set([work]),current,id(3));
  assert.equal(more.get(work)?.rows[0].task.id,id(3));
});
test('任务全部完成时卡片仅显示完成计数，可原地展开并恢复',async t=>{
  const f=fake();f.make(1,{deadline:'2026-12-07'},undefined,true);
  const v=tab(t,f,false);await new Promise(r=>setTimeout(r,95));
  assert.deepEqual(v.shown(),[]);
  assert.equal(v.button('preview').textContent,'已完成 1 项');
  assert.doesNotMatch(v.one('[data-work-card]').textContent!,/暂无任务|查看全部|关联已有任务/);
  await v.click('preview');
  assert.deepEqual(v.shown(),[id(1)]);
  assert.equal(v.button('toggle',1).getAttribute('aria-checked'),'true');
  assert.equal(v.button('date',1).textContent,'截止 12-07');
  assert.equal(v.root.querySelector('.sac-pt-more'),null);
  assert.match(v.button('drag',1).title,/另一个项目/);
  assert.deepEqual(f.stats.titles,[1,1]);
  await v.click('toggle',1);
  assert.equal(f.rows.get(id(1))?.done,false);
  assert.equal(v.button('toggle',1).getAttribute('aria-checked'),'false');
  assert.equal(v.button('date',1).textContent,'逾期 12-07');
  await v.click('undo');
  assert.equal(v.button('toggle',1).getAttribute('aria-checked'),'true');
  assert.equal(f.stats.changes,2);
});
test('在项目间移动直接更新两行，可撤销，保留日期、原文、顺序、来源与其他项目',async t=>{
  const f=fake();
  f.make(1,{due:'2026-12-30T10:00',endTime:'11:00',category:'工作',note:'原备注',projectOrder:{index:1}});
  f.make(2,{workId:other});f.make(3,{workId:id(9004)});
  const before=structuredClone(f.state),rows=structuredClone(f.rows);
  const v=tab(t,f,false);await new Promise(r=>setTimeout(r,95));
  v.drag(1,2);await tick();
  assert.equal(f.state.items[id(1)].workId,other);
  assert.equal(f.state.items[id(1)].projectOrder,undefined);
  assert.equal(v.button('toggle',1).closest('[data-work-card]')!.getAttribute('data-work-card'),other);
  assert.match(v.one('[data-work-card="'+work+'"]').textContent!,/暂无任务/);
  assert.equal(f.stats.writes,1);
  assert.deepEqual(f.rows,rows);
  await v.click('undo');
  assert.deepEqual(f.state,before);assert.equal(f.stats.writes,2);
  assert.deepEqual(f.rows,rows);assert.equal(v.root.querySelector('[data-pt-drop]'),null);
});
test('父任务及同项目子任务一起移动前需要确认，取消不写，内部依赖保留，撤销恢复',async t=>{
  const f=fake();f.make(1);f.make(2,{workId:other});
  f.make(3,{dependsOn:[id(1)]},1);f.make(4,{projectOrder:{index:4,parentId:id(3)}},3,true);
  const before=structuredClone(f.state);
  const v=tab(t,f,false);await new Promise(r=>setTimeout(r,90));
  v.drag(1,2);await tick();
  assert.match(v.one('dialog').textContent!,/2 项子任务/);
  await v.click('dismiss');assert.equal(f.stats.writes,0);
  v.drag(1,2);await tick();await v.click('confirm');
  for(const n of [1,3,4])assert.equal(f.state.items[id(n)].workId,other);
  assert.deepEqual(f.state.items[id(3)].dependsOn,[id(1)]);
  assert.deepEqual(f.state.items[id(4)].projectOrder,{index:4,parentId:id(3)});
  assert.equal(f.stats.writes,1);await v.click('undo');
  assert.deepEqual(f.state,before);
});
test('已完成任务拖入有待办的项目后仍能看到并撤销，移动不查其他文档的标题',async t=>{
  const f=fake();f.make(1,{},undefined,true);f.make(2,{workId:other});
  for(let n=3;n<120;n++)f.make(n,{rootId:id(9999),manual:true},undefined,true);
  const move=await f.service.transfer(f.rows.get(id(1))!,work,other,current);
  assert.deepEqual(f.stats.titles,[1]);assert.deepEqual(f.stats.links,[]);
  await f.service.transfer(f.rows.get(id(1))!,other,work,current,move.receipt,true);
  for(let n=3;n<120;n++){f.rows.delete(id(n));delete f.state.items[id(n)];}
  const v=tab(t,f,false);await new Promise(r=>setTimeout(r,95));
  await v.click('preview');v.drag(1,2);await tick();
  assert.equal(v.button('toggle',1).closest('[data-work-card]')!.getAttribute('data-work-card'),other);
  assert.equal(v.button('toggle',1).getAttribute('aria-checked'),'true');
  await v.click('undo');assert.equal(f.state.items[id(1)].workId,work);
});
test('禁止拆断跨项目依赖和关联，也不接受过期、已离开页面或子任务已变化的移动',async()=>{
  const f=fake(),a=f.make(1);f.make(2,{related:[a.id]});
  await assert.rejects(f.service.transfer(a,work,other,current),/关系图/);
  delete f.state.items[id(2)].related;
  f.state.items[id(2)].dependsOn=[a.id];
  await assert.rejects(f.service.transfer(a,work,other,current),/关系图/);
  delete f.state.items[id(2)].dependsOn;
  await assert.rejects(f.service.transfer({...a,updated:'old'},work,other,current),/变化/);
  await assert.rejects(f.service.transfer(a,work,other,()=>false),/变化/);
  f.make(3,{},1);
  const pending=await f.service.transfer(a,work,other,current);
  assert.equal(pending.confirm,true);
  f.make(4,{},1);
  await assert.rejects(f.service.transfer(a,work,other,current,pending.receipt),/变化/);
  assert.equal(f.stats.writes,0);
});
test('项目内用状态菜单切换进行中、未开始和完成，支持撤销和从已完成恢复进行中',async t=>{
  const f=fake();f.make(1);
  const v=tab(t,f,false);await new Promise(r=>setTimeout(r,90));
  const status=()=>v.one(v.item(1)+' select[data-pt-state]');
  const set=async(value:string)=>{
    const el=status();el.value=value;
    el.dispatchEvent(new el.ownerDocument.defaultView!.Event('change',{bubbles:true}));
    await tick();
  };
  assert.equal(status().value,'open');await set('active');assert.equal(status().value,'active');
  assert.equal(f.rows.get(id(1))?.marker,'/');await v.click('undo');assert.equal(status().value,'open');
  await set('active');await set('done');await v.click('preview');assert.equal(status().value,'done');
  await v.click('undo');assert.equal(status().value,'active');
  await set('open');await set('done');await set('active');assert.equal(status().value,'active');
  assert.equal(f.stats.writes,0);
});
test('折叠的已完成组跨批只统计，不加载已完成任务标题',async()=>{
  const f=fake();
  for(let i=1;i<=256;i++)f.make(i,{workId:i%2?work:other},undefined,i!==255);
  const cards=await taskCards(f.service,new Set([work,other]),current);
  assert.deepEqual(f.stats.links,[128,128]);
  assert.deepEqual(f.stats.titles,[1]);
  assert.deepEqual(cards.get(work)?.rows.map(r=>r.task.id),[id(255)]);
  assert.deepEqual(cards.get(other)?.rows,[]);assert.equal(cards.get(other)?.done,128);
  for(const card of cards.values())assert.ok(card.more);
});
test('项目详情初次打开只有已完成任务时直接显示完成页，仍能切回未完成页',async t=>{
  const f=fake();f.make(1,{},undefined,true);
  const v=tab(t,f);await tick();
  assert.equal(v.button('done').getAttribute('aria-pressed'),'true');
  assert.deepEqual(v.shown(),[id(1)]);
  assert.deepEqual(f.stats.titles,[1]);
  await v.click('open');
  assert.equal(v.button('open').getAttribute('aria-pressed'),'true');
  assert.deepEqual(v.shown(),[]);
});
test('列表中勾选、撤销和日期编辑不进入详情，不触碰另一个项目',async t=>{
  const f=fake();
  for(let n=1;n<=5;n++)f.make(n);
  f.state.items[id(1)].due='2026-12-31T09:30';
  f.make(6,{workId:other});
  const v=tab(t,f,false);
  await new Promise(r=>setTimeout(r,95));
  assert.deepEqual(v.shown(),[1,5,4,6].map(id));
  assert.equal(v.root.querySelector('img'),null);
  await v.click('date',1);await v.click('edit',6);
  assert.deepEqual(v.edits,[[work,id(1),'2026-12-31'],[other,id(6),'2026-12-30']]);
  await v.click('toggle',1);
  assert.equal(f.rows.get(id(1))?.done,true);
  assert.deepEqual(v.shown(),[5,4,3,6].map(id));
  await v.click('undo');
  assert.deepEqual(v.shown(),[1,5,4,6].map(id));
  assert.equal(f.stats.changes,2);
});
test('行内添加保留草稿，解析时间，添加在独立收集箱，新条目立即可见',async t=>{
  const f=fake();
  for(let n=1;n<=4;n++)f.make(n,{due:'2026-12-30'});
  const v=tab(t,f,false);
  assert.ok(v.ui.compose(other));await tick();
  v.type('明天下午3点回访');
  v.remount();await new Promise(r=>setTimeout(r,95));
  assert.equal(v.root.querySelector<HTMLInputElement>('[name=title]')?.value,'明天下午3点回访');
  v.one('[type=submit]').click();await tick();
  assert.deepEqual(f.stats.creates,[rootId]);
  assert.equal(f.rows.get(id(4001))?.title,'回访');
  assert.equal(f.state.items[id(4001)].workId,other);
  assert.equal(f.state.items[id(4001)].due,'2026-12-31T15:00');
  assert.equal(v.drafts.size,0);assert.ok(v.shown().includes(id(4001)));
});
test('项目卡片新建时可直接修改识别的时段，草稿恢复后一次写入名称和排期',async t=>{
  const f=fake(),v=tab(t,f,false);
  v.ui.compose(other);await tick();
  v.type('明天下午3点回访');
  assert.equal(v.field('day').value,'2026-12-31');
  assert.equal(v.field('clock').value,'15:00');
  v.type('2027-01-02','day');v.type('16:30','clock');v.type('17:00','endTime');
  v.type('明天下午3点回访客户');
  v.remount();await new Promise(r=>setTimeout(r,95));
  assert.equal(v.field('day').value,'2027-01-02');
  assert.equal(v.field('clock').value,'16:30');
  assert.equal(v.field('endTime').value,'17:00');
  assert.equal(f.stats.creates.length,0);
  const create=f.kernel.create;
  f.kernel.create=async()=>{throw Error('收集箱只读');};
  v.one('[type=submit]').click();await tick();
  assert.match(v.root.textContent!,/收集箱只读/);
  assert.equal(v.field('endTime').value,'17:00');
  f.kernel.create=create;
  v.one('[type=submit]').click();await tick();
  assert.deepEqual(f.stats.creates,[rootId]);
  assert.equal(f.rows.get(id(4001))?.title,'回访客户');
  const meta=f.state.items[id(4001)];
  assert.equal(meta.workId,other);
  assert.equal(meta.due,'2027-01-02T16:30');
  assert.equal(meta.endTime,'17:00');
  assert.equal(meta.deadline,'','仅填写计划时间不应同时设置截止时间');
  assert.equal(v.drafts.size,0);
});
test('项目内直接创建跨年任务，保留草稿的结束日期，次日结束时刻可以更早',async t=>{
  const f=fake(),v=tab(t,f);await tick();
  v.ui.compose(work);await tick();
  v.type('明天下午3点整理讲义');
  assert.equal(v.field('endDay').min,'2026-12-31');
  v.type('2026-12-30','endDay');
  v.one('[type=submit]').click();await tick();
  assert.equal(f.stats.creates.length,0);
  v.type('2027-01-01','endDay');v.type('10:15','endTime');
  v.remount();await tick();
  assert.equal(v.field('endDay').value,'2027-01-01');
  assert.equal(v.field('endTime').value,'10:15');
  v.one('[type=submit]').click();await tick();
  const plan=f.state.items[id(4001)];
  assert.equal(plan.due,'2026-12-31T15:00');
  assert.equal(plan.endDay,'2027-01-01');
  assert.equal(plan.endTime,'10:15');
  assert.match(v.button('date',4001).textContent!,/2026-12-31 15:00–2027-01-01 10:15/);
  assert.equal(v.drafts.size,0);
});

test('项目任务逾期时仍能看到跨日计划和独立截止日期',async t=>{
  const f=fake();f.make(1,{due:'2026-12-28',endDay:'2026-12-31',deadline:'2026-12-29'});
  const v=tab(t,f);await tick();
  const date=v.button('date',1);
  assert.match(date.textContent!,/2026-12-28–2026-12-31/);
  assert.match(date.textContent!,/逾期 2026-12-29/);
  assert.equal(date.hasAttribute('data-pt-late'),true);
});

test('项目详情新建允许全天和待安排，下一条不沿用上条日期',async t=>{
  const f=fake(),v=tab(t,f);await tick();
  v.ui.compose(work);await tick();
  v.type('查阅资料');v.type('2027-01-01','day');
  v.one('[type=submit]').click();await tick();
  assert.equal(f.state.items[id(4001)].due,'2027-01-01');
  v.ui.compose(work);await tick();
  assert.equal(v.field('day').value,'');
  v.type('整理资料');
  v.one('[type=submit]').click();await tick();
  assert.equal(f.state.items[id(4002)].due,undefined);
});
test('明确清空自动识别的开始时间后，重新输入标题和恢复草稿仍保持全天',async t=>{
  const f=fake(),v=tab(t,f);await tick();
  v.ui.compose(work);await tick();
  v.type('明天下午3点回访');
  v.type('','clock');
  v.type('');
  v.type('明天下午4点复查');
  assert.equal(v.field('clock').value,'');
  v.remount();await tick();
  assert.equal(v.field('clock').value,'');
  v.one('[type=submit]').click();await tick();
  assert.equal(f.state.items[id(4001)].due,'2026-12-31');
});
test('旧页面迟到的保存结果不会清除新页面刚修改的排期草稿',async t=>{
  const f=fake(),v=tab(t,f);await tick();
  v.ui.compose(work);await tick();
  v.type('例会');v.type('2027-01-02','day');v.type('10:00','clock');
  const add=f.service.add.bind(f.service);
  let release!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve;});
  f.service.add=async input=>{await pending;return add(input);};
  v.one('[type=submit]').click();
  v.remount();await tick();
  v.type('11:30','clock');
  release();await tick();
  assert.equal(f.state.items[id(4001)].due,'2027-01-02T10:00');
  v.remount();await tick();
  assert.equal(v.field('clock').value,'11:30');
  assert.equal(f.stats.creates.length,1);
});
test('日期缺失或时段倒序不创建，修正后保留时间并支持当天午夜结束',async t=>{
  const f=fake(),v=tab(t,f);await tick();
  v.ui.compose(work);await tick();
  v.type('复盘');v.type('20:00','clock');
  v.one('[type=submit]').click();await tick();
  assert.equal(f.stats.creates.length,0);
  assert.match(v.root.textContent!,/日期/);
  v.type('2026-12-31','day');v.type('19:00','endTime');
  v.one('[type=submit]').click();await tick();
  assert.equal(f.stats.creates.length,0);
  assert.match(v.root.textContent!,/结束/);
  assert.equal(v.field('title').value,'复盘');
  assert.equal(v.field('clock').value,'20:00');
  v.type('00:00','endTime');
  v.one('[type=submit]').click();await tick();
  assert.deepEqual(f.stats.creates,[rootId]);
  assert.equal(f.state.items[id(4001)].due,'2026-12-31T20:00');
  assert.equal(f.state.items[id(4001)].endTime,'24:00');
});
test('首次添加选择笔记本，结果未确认时不重发',async t=>{
  const f=fake();
  delete f.state.inbox;
  f.kernel.create=async k=>{f.stats.creates.push(k);throw new UnconfirmedAppend();};
  const v=tab(t,f);await tick();v.ui.compose(work);await tick();
  v.type('记下问题');
  v.one('[type=submit]').click();await tick();
  assert.equal(f.stats.creates.length,0);
  v.root.querySelector<HTMLSelectElement>('[name=notebook]')!.value=box;
  const submit=v.one('[type=submit]');
  submit.click();submit.click();await tick();
  assert.deepEqual(f.stats.creates,[rootId]);
  assert.equal(v.drafts.size,0);
  assert.equal(v.root.querySelector('form'),null);assert.match(v.root.textContent!,/写入结果未确认/);
});
test('任务树折叠不丢失子项，完成母任务需选择未完成后代且撤销恢复原层级',async t=>{
  const f=fake();f.make(1);f.make(2,{},1);f.make(3,{},2);
  const v=tab(t,f);await tick();
  assert.deepEqual(v.shown(),[1,2,3].map(id));
  await v.click('fold',1);assert.deepEqual(v.shown(),[id(1)]);
  await v.click('toggle',1);
  assert.equal(f.stats.changes,0);
  assert.match(v.one('dialog strong').textContent!,/父任务.*名称 <img> 1/);
  assert.match(v.one('dialog [data-summary]').textContent!,/2 项子任务/);
  assert.equal(v.root.querySelectorAll('dialog li').length,2);
  assert.match(v.one('dialog ol').textContent!,/名称 <img> 2.*名称 <img> 3/);
  assert.ok(v.button('confirm').disabled);
  assert.equal(v.root.querySelector('dialog img'),null);
  await v.click('dismiss');assert.equal(f.stats.changes,0);
  await v.click('toggle',1);
  v.one('dialog li input').click();
  assert.equal(v.root.querySelectorAll('dialog li input:checked').length,2);
  v.one('dialog li:last-child input').click();
  assert.ok(v.button('confirm').disabled);
  v.one('[data-all]').click();await v.click('confirm');
  assert.equal(f.stats.changes,3);
  assert.deepEqual(v.shown(),[]);
  await v.click('done');assert.deepEqual(v.shown(),[id(1),id(2),id(3)]);
  await v.click('undo');assert.equal(f.stats.changes,6);
  for(const task of f.rows.values())assert.equal(task.done,false);
});
test('同级排序只变展示顺序，层级调整经明确确认，再次读取后仍可见',async t=>{
  const f=fake();for(let n=1;n<=4;n++)f.make(n);
  const v=tab(t,f);await tick();
  assert.deepEqual(v.shown(),[4,3,2,1].map(id));
  v.drag(1,4);await tick();
  assert.deepEqual(v.shown(),[1,4,3,2].map(id));
  assert.equal(f.stats.moves,0);
  assert.equal(f.stats.writes,1);
  v.remount();await tick();
  assert.deepEqual(v.shown(),[1,4,3,2].map(id));
  v.drag(1,4,true);await tick();
  assert.equal(f.stats.moves,0);
  await v.click('confirm');assert.equal(f.stats.moves,1);
  assert.equal(f.rows.get(id(1))?.parentId,id(4));
  assert.deepEqual(v.shown(),[4,1,3,2].map(id));
});
test('跨项目、跨层级、过时数据和切换视图后的排序均被拒绝',async()=>{
  const f=fake();
  const a=f.make(1),b=f.make(2),c=f.make(3,{},1),d=f.make(4,{workId:other});
  await assert.rejects(f.service.reorder(work,a,d,true),/刷新/);
  await assert.rejects(f.service.reorder(work,a,c,true),/同级/);
  await assert.rejects(f.service.reorder(work,a,b,true,()=>false),/刷新/);
  await assert.rejects(f.service.reorder(work,{...a,title:'过期'},b,true),/刷新/);
  assert.equal(f.stats.writes,0);
  await f.service.reorder(work,a,b,false);
  assert.deepEqual(f.state.items[a.id].projectOrder,{index:0});
  await f.service.batch([a],await f.service.read(),{kind:'work',workId:other});
  assert.equal(f.state.items[a.id]?.projectOrder,undefined);
});
test('大项目只挂载一页，离开页面中断读取与旧按钮操作',async t=>{
  const f=fake();
  for(let n=1;n<=520;n++)f.make(n);
  await taskTree(f.service,work,()=>!f.stats.links.length,new Set(),false,0);
  assert.deepEqual(f.stats.links,[256]);
  const v=tab(t,f);await tick();
  assert.equal(v.shown().length,48);
  await v.click('next');assert.equal(v.shown()[0],id(472));
  const button=v.button('toggle',472);
  v.ui.dispose();button.click();await tick();
  assert.deepEqual(v.shown(),[]);
  assert.equal(f.stats.changes,0);
});

test('键盘向左只提升一层，保留原本的祖先链并确认后移动',async t=>{
  const f=fake();f.make(1);f.make(2,{},1);f.make(3,{},2);
  const v=tab(t,f);await tick();
  const win=v.root.ownerDocument.defaultView!;
  v.button('drag',3).dispatchEvent(new win.KeyboardEvent('keydown',{bubbles:true,altKey:true,key:'ArrowLeft'}));
  await tick();
  assert.equal(f.stats.moves,0);
  await v.click('confirm');
  assert.equal(f.rows.get(id(3))?.parentId,id(1));
  assert.equal(f.rows.get(id(2))?.parentId,id(1));
});

test('读取中改为展开另一个项目，只查询仍然展开的任务并保留新建输入框',async t=>{
  const f=fake();f.make(1);f.make(2,{workId:other});
  const read=f.service.read.bind(f.service);
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  f.service.read=async()=>{await gate;return read();};
  const v=tab(t,f,false);
  const host=(id:string)=>v.one('[data-project-summary][data-work-id="'+id+'"]');
  assert.ok(v.ui.setExpanded(other,host(other),false));
  assert.ok(v.ui.compose(work)); // Starts the shared batch without waiting for the timer.
  assert.ok(v.ui.setExpanded(other,host(other),true));
  assert.ok(v.ui.setExpanded(work,host(work),false));
  assert.ok(v.ui.compose(other));
  release();await tick();
  assert.deepEqual(f.stats.titles,[1]);
  assert.deepEqual(v.shown(),[id(2)]);
  assert.equal(host(work).childElementCount,0);
  assert.ok(host(other).querySelector('[data-project-compose]'));
});

test('项目进度统计全部任务与子任务，折叠项目只计数，不读取预览标题',async()=>{
  const f=fake();
  for(let i=1;i<=210;i++)f.make(i,{workId:i<=205?work:other},i===2?1:undefined,i!==1);
  const pages=await taskCards(f.service,new Set([work,other]),current,undefined,new Set([work]));
  assert.equal(f.stats.reads,1);
  assert.deepEqual(f.stats.links,[128,82]);
  assert.deepEqual(f.stats.titles,[1]);
  assert.equal(pages.get(work)?.done,204);
  assert.equal(pages.get(work)?.open,1);
  assert.equal(pages.get(other)?.done,5);
  assert.deepEqual(pages.get(other)?.rows,[]);
});

test('折叠后重载仍显示百分比，未全部完成不显示100%，空项目与读取失败不标作零',async t=>{
  const f=fake();
  for(let i=1;i<=201;i++)f.make(i,{},undefined,i!==1);
  const dom=new JSDOM('<main>'+[work,other].map(k=>
    '<article data-work-card="'+k+'"><span data-project-progress></span><div data-work-id="'+k+'" data-project-summary hidden></div></article>').join('')+'</main>');
  const root=dom.window.document.querySelector('main')!;
  const view=()=>new ProjectTasks(root,f.service,undefined,'2026-12-30',current,()=>{});
  const wait=()=>new Promise(r=>setTimeout(r,100));
  const progress=root.querySelector<HTMLElement>('[data-project-progress]')!;
  const host=root.querySelector<HTMLElement>('[data-project-summary]')!;
  let ui=view();
  t.after(()=>{ui.dispose();dom.window.close();});
  await wait();
  assert.equal(progress.textContent,'99%');
  assert.match(progress.title,/200 \/ 201/);
  assert.equal(root.querySelectorAll('[data-project-progress]')[1].textContent,'—');
  assert.deepEqual(f.stats.titles,[]);
  assert.equal(host.childElementCount,0);
  for(let n=0;n<2;n++){
    assert.ok(ui.setExpanded(work,host,true));host.hidden=false;
    await tick();
    if(n){host.querySelector<HTMLButtonElement>('[data-pt=preview]')!.click();await tick();}
    host.querySelector<HTMLButtonElement>('[data-pt=toggle]')!.click();await tick();
    assert.equal(progress.textContent,n?'99%':'100%');
    assert.ok(ui.setExpanded(work,host,false));host.hidden=true;
    assert.equal(host.childElementCount,0);
    assert.equal(progress.textContent,n?'99%':'100%');
  }
  assert.equal(f.stats.changes,2);
  ui.dispose();
  f.service.read=async()=>{throw Error('offline');};
  ui=view();await wait();
  assert.equal(progress.textContent,'—');
  assert.match(progress.title,/无法读取/);
  assert.equal(progress.style.getPropertyValue('--pt-percent'),'');
});

test('项目详情在折叠和切换完成筛选时保留父子任务的总进度，空项目有占位',async t=>{
  const f=fake();
  const v=tab(t,f);await tick();
  const progress=()=>v.one('[data-project-progress]').textContent;
  assert.equal(progress(),'—');
  f.make(1);f.make(2,{},1);f.make(3,{},1,true);
  v.remount();await tick();
  assert.equal(progress(),'33%');
  assert.match(v.button('drag',1).title,/同级.*子任务/);
  await v.click('fold',1);
  assert.equal(progress(),'33%');
  await v.click('done');
  assert.equal(progress(),'33%');
  await v.click('toggle',3);
  assert.equal(progress(),'0%');
  await v.click('undo');
  assert.equal(progress(),'33%');
});

test('关联已有任务只接收收集箱的未分配任务，保留时间、来源和原任务，连续点击只写一次',async t=>{
  const f=fake();
  const original={workId:undefined,deadline:'2026-12-31',due:'2026-12-30T11:00',important:true};
  f.make(1,original);f.make(2);f.make(3,{workId:other});
  const list=f.kernel.list;
  f.kernel.list=async q=>q.scopes?[...f.rows.values()]:list(q);
  const v=tab(t,f);await tick();
  assert.equal(v.root.querySelector('[data-pt=attach]'),null);
  v.ui.compose(work);await tick();v.type('保留草稿');
  await v.click('attach');await v.click('compose-new');
  assert.equal(v.field('title').value,'保留草稿');
  await v.click('attach');
  assert.equal(v.root.querySelectorAll('[data-pt-candidate]').length,1);
  assert.equal(v.root.querySelector('img'),null);
  const candidate=v.one('[data-pt-candidate]');
  assert.match(candidate.textContent!,/11:00/);
  assert.match(candidate.textContent!,/2026-12-31/);
  candidate.click();candidate.click();await tick();
  assert.deepEqual(v.shown(),[id(1),id(2)]);
  assert.equal(f.stats.writes,1);
  assert.equal(f.stats.creates.length,0);
  assert.deepEqual(f.state.items[id(1)],{box,rootId,...original,workId:work});
  assert.equal(f.state.items[id(3)].workId,other);
  assert.equal(v.root.querySelector('dialog'),null);
  await v.click('undo');assert.equal(f.state.items[id(1)].workId,undefined);
  assert.equal(f.state.items[id(1)].due,original.due);
});
test('项目卡片关联时并发变更归属则拒绝覆盖，关闭选择框后丢弃延迟返回的结果',async t=>{
  const f=fake();f.make(1,{workId:undefined});
  const list=f.kernel.list;
  f.kernel.list=async q=>q.scopes?[...f.rows.values()]:list(q);
  const v=tab(t,f,false);await new Promise(r=>setTimeout(r,100));
  v.ui.compose(work);await tick();await v.click('attach');
  f.state.items[id(1)].workId=other;
  v.one('[data-pt-candidate]').click();await tick();
  assert.equal(f.state.items[id(1)].workId,other);
  assert.equal(f.stats.writes,0);
  assert.match(v.root.textContent!,/已变化/);
  let resolve!:(rows:NativeTodo[])=>void;
  f.kernel.list=()=>new Promise(r=>{resolve=r;});
  await v.click('compose-new');await v.click('attach');
  await v.click('dismiss-add');
  resolve([...f.rows.values()]);await tick();
  assert.equal(v.root.querySelector('dialog'),null);
  assert.equal(f.stats.writes,0);
});

test('卡片分开加载待办和完成，分页与折叠不重复进入项目，长列表只留一页',async t=>{
  const f=fake();
  for(let n=1;n<=72;n++)f.make(n,{},undefined,n>62);
  const v=tab(t,f,false);await new Promise(r=>setTimeout(r,100));
  assert.equal(v.shown().length,3);
  assert.equal(v.button('preview').textContent,'再显示 20 项待办');
  await v.click('preview');assert.equal(v.shown().length,23);
  const first=v.shown();
  await v.click('later');assert.equal(v.shown().length,23);
  assert.ok(v.shown().every(id=>!first.includes(id)));
  v.one('[data-pt=preview][data-group=done]').click();await tick();
  assert.equal(v.shown().length,33);
  await v.click('preview');assert.equal(v.shown().length,13);
  assert.equal(v.root.querySelector('[data-page-action=detail]'),null);
});

test('按页核对直属子任务，不透露其他项目标题，待确认时发生变化不能提交',async t=>{
  const f=fake();f.make(1);
  for(let n=2;n<=14;n++)f.make(n,n===14?{workId:other}:{},1);
  let ids=Array.from({length:13},(_,i)=>id(i+2));
  f.kernel.openChildren=async()=>ids;
  const v=tab(t,f);await tick();
  await v.click('toggle',1);
  assert.match(v.one('dialog [data-summary]').textContent!,/12 项/);
  assert.equal(v.root.querySelectorAll('dialog li').length,10);
  v.one('[data-next]').click();await tick();
  assert.equal(v.root.querySelectorAll('dialog li').length,2);
  assert.doesNotMatch(v.one('dialog ol').textContent!,/14/);
  v.one('[data-all]').click();
  ids=ids.slice(1);
  await v.click('confirm');
  assert.match(v.one('dialog [role=status]').textContent!,/已变化/);
  assert.equal(f.stats.changes,0);await v.click('dismiss');
});

test('列表子任务按钮只完成选中项，不关闭母任务、不误处理其他项目或已完成项',async t=>{
  const f=fake();
  f.make(1,{due:'2026-12-29'});f.make(2,{},1);f.make(3,{},1);f.make(4,{workId:other},1);f.make(5,{},1,true);
  // Show only the parent in the preview, with its children beyond the first page.
  f.make(6,{due:'2026-12-30'});f.make(7,{due:'2026-12-31'});
  const v=tab(t,f,false);await new Promise(r=>setTimeout(r,100));
  assert.equal(v.button('children',1).textContent,'查看子任务 2');
  await v.click('children',1);
  assert.equal(v.root.querySelectorAll('dialog li').length,2);
  v.one('dialog [value="'+id(2)+'"]').click();
  await v.click('confirm');
  assert.equal(f.rows.get(id(1))?.done,false);
  assert.equal(f.rows.get(id(2))?.done,true);
  assert.equal(f.rows.get(id(3))?.done,false);
  assert.equal(f.stats.changes,1);
  assert.equal(v.button('children',1).textContent,'查看子任务 1');
  await v.click('children',1);v.one('[data-all]').click();await v.click('confirm');
  assert.equal(f.rows.get(id(1))?.done,false);
  assert.equal(f.rows.get(id(4))?.done,false);
  assert.equal(f.stats.changes,2);
  assert.equal(v.root.querySelector('[data-pt=children]'),null);
});

test('存在重复安排时，批量核对不自动结束重复或关闭上级',async t=>{
  const f=fake();
  f.make(1);f.make(2,{},1);f.make(3,{due:'2026-12-30',repeat:'daily'},2);f.make(4,{},1);
  const v=tab(t,f);await tick();
  await v.click('toggle',1);
  assert.equal(v.root.querySelectorAll('dialog li input:disabled').length,2);
  v.one('[data-all]').click();await v.click('confirm');
  assert.equal(f.stats.changes,1);
  assert.equal(f.rows.get(id(4))!.done,true);
  assert.equal(f.state.items[id(3)].due,'2026-12-30');
  assert.equal(f.rows.get(id(1))!.done,false);
});

test('完成子任务时名称或归属已变，阻止旧弹窗写入',async t=>{
  const f=fake();
  f.make(1);f.make(2,{},1);
  const v=tab(t,f);await tick();await v.click('toggle',1);
  v.one('[data-all]').click();f.rows.get(id(2))!.title='改名';
  await v.click('confirm');
  assert.match(v.one('dialog [role=status]').textContent!,/变化/);
  await v.click('dismiss');await v.click('toggle',1);
  v.one('[data-all]').click();f.state.items[id(2)].workId=other;
  await v.click('confirm');
  assert.match(v.one('dialog [role=status]').textContent!,/变化/);
  assert.equal(f.stats.changes,0);
});

test('卡片内同页的子任务跟随父级，跨页时不补读父级正文',async()=>{
  const f=fake();f.make(1);f.make(2,{},1);f.make(3,{},2);
  const cards=await taskCards(f.service,new Set([work]),current);
  assert.deepEqual(cards.get(work)?.rows.map(r=>[r.task.id,r.level]),[[id(1),0],[id(2),1],[id(3),2]]);
  assert.deepEqual(f.stats.titles,[3]);
  for(let i=4;i<100;i++)f.make(i,{},1);
  const more=await taskCards(f.service,new Set([work]),current);
  assert.equal(more.get(work)?.rows.length,3);
  assert.equal(f.stats.titles.at(-1),3);
});

test('快速添加连续写入直属子任务，预填标签但不复制排期，移组后拒绝追加',async t=>{
  const f=fake(),parent=f.make(1,{category:'工作',due:'2026-12-31',deadline:'2027-01-02',note:'原备注'});
  const v=tab(t,f);await tick();
  await v.click('quick-child',1);
  const pop='[data-quick-child] ';
  const input=(name:string)=>v.root.querySelector<HTMLInputElement>(pop+'[name='+name+']')!;
  assertTaskCreation(v.one('[data-quick-child]'));
  assert.equal(input('category').value,'工作');
  assert.equal(input('day').value,'');
  assert.equal(input('deadlineDay').value,'');
  const add=async(title:string)=>{
    assert.equal(input('title'),v.root.ownerDocument.activeElement);
    input('title').value=title;
    v.one(pop+'[type=submit]').click();await tick();
  };
  await add('接洽');
  assert.equal(v.one(pop+'[data-view-task]').dataset.viewTask,id(4001));
  assert.match(v.one(pop+'output').textContent!,/项目.*#工作.*查看任务/);
  input('category').value='';input('day').value='2027-01-01';
  input('deadlineDay').value='2027-01-04';
  await add('核对资料');
  assert.deepEqual(f.stats.creates,[parent.id,parent.id]);
  assert.equal(f.state.items[id(4001)].workId,work);
  assert.equal(f.state.items[id(4001)].category,'工作');
  assert.equal(f.state.items[id(4001)].due,undefined);
  assert.equal(f.state.items[id(4001)].note,undefined);
  assert.equal(f.state.items[id(4002)].category,undefined);
  assert.equal(f.state.items[id(4002)].due,'2027-01-01');
  assert.equal(f.state.items[id(4002)].deadline,'2027-01-04');
  assert.equal(input('day').value,'');
  assert.equal(input('deadlineDay').value,'');
  assert.equal(f.rows.get(id(4002))?.parentId,parent.id);
  f.state.items[id(1)].workId=other;
  await add('过期追加');
  assert.equal(f.stats.creates.length,2);
  assert.match(v.one(pop+'output').textContent!,/父任务/);
  assert.equal(input('title').value,'过期追加');
  f.state.items[id(1)].workId=work;
  v.one(pop+'[aria-label="关闭子任务窗口"]').click();await tick();
  assert.equal(v.root.querySelector('[data-quick-child]'),null);
  assert.equal(v.shown().length,3);
});

test('项目标签只筛选任务预览，项目进度、完成核对和其他未加载项目的计数仍完整',async()=>{
  const f=fake();
  f.make(1,{category:'工作'});f.make(2,{category:'学习'},1);
  f.make(3,{},undefined,true);f.make(4,{category:'学习',workId:other});
  const keys=new Set([work]),counts=new Map<string,number>();
  const pages=await taskCards(f.service,keys,current,undefined,keys,undefined,{category:'工作',scope:new Set([work,other]),counts});
  const page=pages.get(work)!;
  assert.deepEqual([page.open,page.done],[2,1]);
  assert.deepEqual(page.matched,{open:1,done:0});
  assert.equal(page.rows.length,1);assert.equal(page.rows[0].childCount,1);
  assert.equal(counts.get('学习'),2);assert.equal(counts.get(''),1);
  assert.equal(f.stats.reads,1);
});

test('项目标签按已核对的原文计数，去掉已删、跨文档、跨笔记本和重复项，不重扫或读取未展示的正文',async()=>{
  const f=fake(),counts=new Map<string,number|null>(),keys=new Set([work]);
  f.make(1,{category:'阅读'});f.make(2,{category:'阅读'}).rootId=id(888);
  f.make(3,{category:'阅读'}).box=id(889);
  f.make(4,{category:'失效'});f.rows.delete(id(4));
  f.make(5,{category:'阅读'},undefined,true);
  f.make(6,{category:'学习',workId:other});
  f.make(7,{category:'学习',workId:other}).rootId=id(890);
  f.make(8,{category:'外部',workId:id(891)});
  const links=f.kernel.links!,snapshot=structuredClone(f.state);
  f.kernel.links=async ids=>[...await links(ids),f.rows.get(id(1))!,f.rows.get(id(8))!];
  const pages=await taskCards(f.service,keys,current,undefined,keys,undefined,{category:'阅读',scope:new Set([work,other]),counts});
  assert.equal(counts.get('阅读'),2);assert.equal(counts.get('学习'),1);
  assert.equal(counts.get('失效'),0);assert.ok(!counts.has('外部'));
  assert.deepEqual(pages.get(work)?.matched,{open:1,done:1});
  assert.deepEqual(pages.get(work)?.rows.map(r=>r.task.id),[id(1)]);
  assert.deepEqual(f.stats.links,[7]);assert.deepEqual(f.stats.titles,[1]);
  assert.equal(f.stats.reads,1);assert.deepEqual(f.state,snapshot);assert.equal(f.stats.writes,0);
});

test('项目标签未加载部分不额外查询，待核对时不展示误导数字，读取失败也不沿用旧数字',async t=>{
  const f=fake();
  f.make(1,{category:'阅读'});
  for(let n=2;n<400;n++)f.make(n,{workId:other,category:'学习'});
  const dom=new JSDOM('<main><select data-project-tag></select><article data-work-card="'+work+'"><div data-work-id="'+work+'" data-project-summary></div></article></main>');
  const root=dom.window.document.querySelector('main')!;
  const ui=new ProjectTasks(root,f.service,undefined,'2026-12-30',current,()=>{},undefined,undefined,undefined,undefined,undefined,undefined,undefined,
    {category:'阅读',scope:()=>new Set([work,other]),clear:()=>{}});
  t.after(()=>{ui.dispose();dom.window.close();});
  const field=root.querySelector('select')!;
  const text=(tag:string)=>field.querySelector('option[value="'+tag+'"]')?.textContent;
  await new Promise(r=>setTimeout(r,100));
  assert.equal(field.value,'阅读');
  assert.match(text('阅读')!,/1 项任务/);
  assert.match(text('学习')!,/待核对/);assert.doesNotMatch(text('学习')!,/\d+ 项/);
  assert.equal(f.stats.links.length,1);assert.ok(f.stats.links[0]<=128);assert.deepEqual(f.stats.titles,[1]);
  assert.equal(root.querySelectorAll('[data-project-task]').length,1);
  f.kernel.links=async()=>{throw Error('不可用');};
  ui.refreshProject(work);await tick();
  assert.equal(field.value,'阅读');assert.match(text('阅读')!,/待核对/);
  assert.doesNotMatch(field.textContent!,/\d+ 项/);
});

test('项目链接已读但展示时任务移走，标签数不会沿用过期摘要',async()=>{
  const f=fake(),counts=new Map<string,number|null>(),keys=new Set([work]);
  f.make(1,{category:'阅读'});
  const list=f.kernel.list;
  f.kernel.list=async q=>{f.rows.get(id(1))!.rootId=other;return list(q);};
  const pages=await taskCards(f.service,keys,current,undefined,keys,undefined,{category:'阅读',scope:keys,counts});
  assert.equal(pages.get(work)?.rows.length,0);assert.equal(counts.get('阅读'),null);
  assert.deepEqual(f.stats.links,[1]);assert.deepEqual(f.stats.titles,[1]);
});

test('预览页原地收起和展开子任务，保留内层展开状态，不重新读取标题',async t=>{
  const f=fake();f.make(1);f.make(2,{},1);f.make(3,{},2);
  const v=tab(t,f,false);await new Promise(r=>setTimeout(r,100));
  const reads=f.stats.reads;
  assert.equal(v.button('children',1).getAttribute('aria-expanded'),'true');
  await v.click('children',2);
  assert.deepEqual(v.shown(),[id(1),id(2)]);
  await v.click('children',1);
  assert.deepEqual(v.shown(),[id(1)]);
  assert.equal(v.button('children',1),v.root.ownerDocument.activeElement);
  await v.click('children',1);
  assert.deepEqual(v.shown(),[id(1),id(2)]);
  await v.click('children',2);
  assert.deepEqual(v.shown(),[id(1),id(2),id(3)]);
  assert.equal(f.stats.reads,reads);
  assert.equal(f.stats.changes,0);
});

test('项目详情只预填项目，取消不写入，重复确认仅创建一条并保持已完成页',async t=>{
  const f=fake();f.make(1,{category:'原有标签',due:'2026-12-31'},undefined,true);
  const v=tab(t,f);await tick();
  v.ui.compose(work);await tick();
  assertTaskCreation(v.root);
  assert.match(v.one('[data-create-owner]').textContent!,/当前项目/);
  for(const name of ['category','day','clock','endDay','endTime','deadlineDay','deadlineClock'])
    assert.equal(v.field(name).value,'');
  v.type('取消本次添加');await v.click('cancel');
  assert.equal(f.stats.writes,0);assert.deepEqual(f.stats.creates,[]);
  v.root.insertAdjacentHTML('afterbegin','<div data-workspace-screen><h2>档案室</h2></div>');
  v.ui.compose(work);await tick();
  v.type('整理文件');v.type('准备','category');v.type('2027-01-02','day');v.type('11:30','clock');
  v.type('2027-01-06','deadlineDay');v.type('17:10','deadlineClock');
  v.one('[name=note]').value='补正副本';v.field('important').checked=true;
  const submit=v.one('[data-task-submit]');
  submit.click();submit.click();await tick();
  assert.deepEqual(f.stats.creates,[rootId]);
  assert.deepEqual(f.state.items[id(4001)],{box,rootId,workId:work,category:'准备',
    due:'2027-01-02T11:30',deadline:'2027-01-06T17:10',note:'补正副本',important:true});
  assert.equal(v.button('done').getAttribute('aria-pressed'),'true');
  assert.match(v.button('open').textContent!,/1/);
  assert.deepEqual(v.shown(),[id(1)]);
  assert.match(v.one('[data-pt-status]').textContent!,/档案室.*#准备.*当前筛选未显示.*查看任务/);
  v.one('[data-view-task]').click();await tick();
  assert.deepEqual(v.edits,[[work,id(4001),'2026-12-30']]);
  assert.deepEqual(v.shown(),[id(1)]);
});

test('项目新建写入成功但列表刷新失败时保留回执，查看与重试不会再次写入',async t=>{
  const f=fake();f.make(1);
  const v=tab(t,f);await tick();
  v.ui.compose(work);await tick();
  const list=f.kernel.list;
  f.kernel.list=async()=>{throw Error('暂时无法读取');};
  v.type('整理资料');v.one('[data-task-submit]').click();await tick();
  assert.match(v.root.textContent!,/无法读取本项目任务/);
  assert.equal(v.one('[data-view-task]').dataset.viewTask,id(4001));
  v.one('[data-view-task]').click();await tick();
  assert.deepEqual(v.edits,[[work,id(4001),'2026-12-30']]);
  f.kernel.list=list;await v.click('retry');
  assert.equal(v.shown().length,2);
  assert.deepEqual(f.stats.creates,[rootId]);
});

test('子任务查看失败留在原回执，重试成功才关闭且只创建一次',async t=>{
  const f=fake(),parent=f.make(1,{category:'工作'});
  const v=tab(t,f);await tick();
  const {quickChild}=await import('../src/todos/quick-child.ts');
  const opened:string[]=[];
  quickChild(v.button('quick-child',1),f.service,parent,f.state.items[parent.id],{
    host:v.root,project:'档案室',current,changed:()=>{},
    view:async id=>{opened.push(id);if(opened.length===1)throw Error('offline');}
  });
  const pop='[data-quick-child] ';
  v.one(pop+'[name=title]').value='归档发票';
  v.one(pop+'[type=submit]').click();await tick();
  v.one(pop+'[data-view-task]').click();await tick();
  assert.match(v.one(pop+'output').textContent!,/档案室.*#工作.*重试/);
  v.one(pop+'[data-view-task]').click();await tick();
  assert.equal(v.root.querySelector('[data-quick-child]'),null);
  assert.deepEqual(opened,[id(4001),id(4001)]);
  assert.deepEqual(f.stats.creates,[parent.id]);
});
