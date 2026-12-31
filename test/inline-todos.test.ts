import {SavedFilters} from '../src/todos/saved-filters.ts';
import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {TodoPanel} from '../src/todos/panel.ts';
import {dayOffset} from '../src/todos/date.ts';
import {TodoService,type TodoState} from '../src/todos/service.ts';
import type {NativeTodo,TodoKernel,TodoSeed} from '../src/todos/types.ts';

const key=(n:number)=>'20281222120000-'+String(n).padStart(7,'0');
const rootId=key(1),box=key(2),work=key(3);
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const group={name:'读书',works:new Map([[work,'精读']])};

function fixture(t:TestContext,seed:TodoSeed={},holds:{read?:Promise<void>;write?:Promise<void>;savedFilters?:SavedFilters}={}){
  const dom=new JSDOM('<body><button>任务</button><main data-scene-host></main><a href="#next">下一步</a></body>');
  const doc=dom.window.document;
  const origin=doc.querySelector('button')!;origin.focus();
  const host=doc.querySelector('main')!;
  const rows:NativeTodo[]=[
    {id:key(5),rootId,box,done:false,title:'书摘讨论',updated:''},
    {id:key(6),rootId,box,done:false,title:'未分配的事项',updated:''},
  ];
  let data:TodoState={schema:1,scopes:[],inbox:{box,id:rootId,title:'收集箱'},
    items:{[key(5)]:{rootId,box,workId:work,category:'写作'}}};
  const count={listen:0,closed:0,reads:0,queries:0,saved:0};
  const changed:string[]=[],opened:string[]=[];
  const kernel:TodoKernel={
    async notebooks(){return [];},async document(){return null;},async createInbox(){throw Error();},
    async list(q){
      count.queries++;
      return rows.filter(r=>(q.done===undefined||r.done===q.done)&&(!q.search||r.title.includes(q.search))&&
        (q.ids?.includes(r.id)||q.scopes?.some(s=>s.id===rootId))).slice(0,q.limit);
    },
    async get(id){return rows.find(r=>r.id===id)??null;},
    async create(_,title){
      await holds.write;
      const row={id:key(98),rootId,box,title,done:false,updated:''};
      rows.push(row);return row;
    },
    async toggle(task,done){task.done=done;return task;},
  };
  const api=new TodoService({
    async loadData(){count.reads++;await holds.read;return structuredClone(data);},
    saveData(_key,value){count.saved++;data=structuredClone(value) as TodoState;}
  },kernel);
  const panel=new TodoPanel(api,{
    doc,host,savedFilters:holds.savedFilters,name:'inline-todo-test',onSection:s=>changed.push(s),
    listen:()=>{count.listen++;return ()=>{count.listen--;};},
    async works(){return [{id:work,title:'精读'}];},
    async openBlock(id){opened.push(id);},
    tools:{assistant:()=>({}),daily:{current:()=>({}),save(){}}} as unknown as ConstructorParameters<typeof TodoPanel>[1]['tools']
  },seed,()=>count.closed++);
  t.after(async()=>{await panel.dispose();dom.window.close();});
  const get=(selector:string)=>host.querySelector<HTMLInputElement>(selector)!;
  const idle=async()=>{
    for(let n=0;n<40&&host.querySelector('[aria-busy=true]');++n)await tick();
    assert.equal(host.querySelector('[aria-busy=true]'),null);
  };
  const click=async(selector:string)=>{get(selector).click();await idle();};
  const type=(selector:string,value:string,event='input')=>{
    const field=get(selector);
    field.value=value;
    field.dispatchEvent(new dom.window.Event(event,{bubbles:true}));
  };
  const press=(selector:string,key:string)=>{
    const ev=new dom.window.KeyboardEvent('keydown',{key,cancelable:true,bubbles:true});
    get(selector).dispatchEvent(ev);return ev.defaultPrevented;
  };
  return {host,doc,panel,count,get,click,type,idle,press,changed,opened,origin,kernel,api};
}

test('内嵌任务没有弹窗、焦点陷阱或自动聚焦，打开思源原文后保留列表',async t=>{
  const f=fixture(t);
  await f.idle();
  assert.ok(f.host.querySelector('.hwb-inbox'));
  assert.equal(f.doc.querySelector('dialog'),null);
  assert.equal(f.doc.activeElement,f.origin);
  assert.equal(f.get('[data-heading]').textContent,'任务');
  assert.equal(f.get('[data-tab=all]').getAttribute('aria-pressed'),'true');
  assert.equal(f.host.querySelectorAll('article').length,2);
  assert.equal(f.count.listen,1);
  f.get('[data-title]').focus();
  assert.equal(f.press('[data-title]','Tab'),false);
  assert.equal(f.press('[data-title]','Escape'),false);
  assert.equal(f.host.querySelector('[data-to=open]'),null);
  await f.click('[data-to=edit]');
  assert.ok(f.host.querySelector('dialog[data-task-window=edit][open]'));
  assert.equal(f.opened.length,0);
  await f.click('[data-to=open]');
  assert.equal(f.opened.length,1);assert.equal(f.count.closed,0);
  assert.equal(f.panel.canLeave(),true);
  const detached=f.get('[data-tab=today]');
  await f.panel.dispose();await f.panel.dispose();detached.click();
  assert.equal(f.host.childElementCount,0);
  assert.equal(f.count.listen,0);assert.equal(f.count.closed,1);
  assert.notEqual(f.doc.activeElement,f.origin);
});

test('内嵌工作组任务保留筛选、分类和本地搜索，收集箱独立',async t=>{
  const f=fixture(t,{group,view:'all',category:'写作',keyword:'书摘'});
  await f.idle();
  assert.equal(f.get('[data-query]').value,'书摘');
  assert.equal(f.get('[data-search]').hidden,false);
  assert.equal(f.get('[data-heading]').textContent,'读书 · 任务');
  assert.equal(f.get('[data-results]').textContent?.includes('未分配的事项'),false);
  assert.deepEqual(f.panel.snapshot(),{view:'all',category:'写作',keyword:'书摘'});
  await f.click('[data-to=end-search]');await f.click('[data-status=done]');
  assert.equal(f.panel.snapshot().view,'done');
  assert.equal(f.panel.snapshot().keyword,undefined);
  assert.deepEqual(f.changed,[]);
  const inbox=fixture(t,{view:'inbox'});
  await inbox.idle();
  assert.equal(inbox.get('[data-heading]').textContent,'收集箱');
  assert.match(inbox.get('[data-results]').textContent!,/未分配/);
  assert.doesNotMatch(inbox.get('[data-results]').textContent!,/书摘讨论/);
  await inbox.click('[data-to=new-task]');
  inbox.type('[data-title]','已归属精读');
  await inbox.click('[data-to=assign]');
  inbox.type('[data-add-work]',work,'change');
  await inbox.click('.to-submit');
  assert.deepEqual(inbox.changed,[]);assert.equal(inbox.panel.snapshot().view,'inbox');
  assert.match(inbox.get('[data-todo-notice]').textContent!,/精读/);
});

test('静默回收与用户导航均不丢弃未提交标题、编辑和保存中的新任务',async t=>{
  let release!:()=>void;
  const f=fixture(t,{view:'all'},{write:new Promise<void>(resolve=>{release=resolve;})});
  t.after(()=>release());
  await f.idle();
  await f.click('[data-to=new-task]');
  f.type('[data-title]','待保存的标题');await f.click('[data-to=dismiss-add]');
  assert.equal(f.panel.canLeave(true),false);assert.equal(f.get('[data-todo-notice]').textContent,'');
  assert.equal(f.panel.canLeave(),false);assert.match(f.get('[data-todo-notice]').textContent!,/添加/);
  assert.equal(f.get('[data-title]').value,'待保存的标题');
  await f.click('[data-to=discard-draft]');
  assert.equal(f.panel.canLeave(),true);assert.equal(f.get('[data-title]').value,'');
  await f.click('[data-to=edit]');
  assert.equal(f.panel.canLeave(),false);assert.match(f.get('[data-todo-notice]').textContent!,/保存或取消/);
  await f.click('[data-to=cancel]');assert.equal(f.panel.canLeave(),true);
  await f.click('[data-to=new-task]');
  f.type('[data-title]','明天 保存后可离开');f.get('.to-submit').click();
  await tick();
  assert.equal(f.panel.canLeave(),false);assert.match(f.get('[data-todo-notice]').textContent!,/保存/);
  release();await f.idle();assert.ok(f.count.saved>0);
  assert.equal(f.panel.canLeave(),true);
});

test('AI 提取草稿和每日提醒未保存设置可在页内处理，无系统确认框',async t=>{
  const f=fixture(t,{view:'all'});
  await f.idle();
  await f.click('[data-to=tools]');
  f.type('.to-extract textarea','明天整理资料');
  assert.equal(f.panel.canLeave(),false);
  assert.equal(f.get('.to-extract textarea').value,'明天整理资料');
  f.type('.to-extract textarea','');
  assert.equal(f.panel.canLeave(),true);
  await f.click('[data-to=daily]');
  f.type('[data-daily-time]','10:20');
  assert.equal(f.panel.canLeave(true),false);
  await f.click('[data-daily-save]');
  assert.equal(f.panel.canLeave(),true);
});

test('释放正在读取的内嵌任务会停止订阅，迟到的结果不能写回或抢焦点',async t=>{
  let release!:()=>void;
  const f=fixture(t,{view:'all'},{read:new Promise<void>(resolve=>{release=resolve;})});
  await tick();
  const allowed=f.panel.canLeave(true);
  const closing=f.panel.dispose();
  release();await closing;
  assert.ok(allowed);assert.equal(f.host.childElementCount,0);assert.equal(f.count.listen,0);
  assert.equal(f.count.queries,0);assert.equal(f.doc.activeElement,f.origin);
});

test('来源、重要、计划日期切换后恢复，移除的来源或失效的日期不扩大搜索范围',async t=>{
  const day=dayOffset(11),filters={source:'document:'+rootId,important:true,day};
  const f=fixture(t,{view:'later',filters});
  await f.idle();
  assert.equal(f.get('[data-origin]').value,filters.source);
  assert.equal(f.get('[data-flag]').checked,true);
  assert.equal(f.get('[data-to=day][aria-pressed=true]').dataset.date,day);
  assert.deepEqual(f.panel.snapshot(),{view:'later',filters});
  for(const invalid of [{source:'document:'+key(99)},{day:'2026-02-31'},{day:dayOffset(-1)},{source:''}]){
    const expired=fixture(t,{view:'later',filters:invalid});
    await expired.idle();
    assert.equal(expired.count.queries,0);
    assert.equal(expired.get('[data-filters]').hidden,false);
    assert.equal(expired.host.querySelectorAll('[data-results] article').length,0);
    await expired.click('[data-to=reset-filter]');await expired.click('[data-tab=all]');
    assert.equal(expired.host.querySelectorAll('[data-results] article').length,2);
  }
});

test('只有备注或星标的输入也会保护草稿，放弃后可立即回收任务面板',async t=>{
  const f=fixture(t);await f.idle();
  await f.click('[data-to=new-task]');
  f.type('[data-add] [name=note]','只输入了备注');
  assert.equal(f.panel.canLeave(),false);
  await f.click('[data-to=discard-draft]');
  assert.equal(f.panel.canLeave(),true);
  await f.click('[data-to=new-task]');
  await f.click('[data-add] [name=important]');
  assert.equal(f.panel.canLeave(),false);
  await f.click('[data-to=discard-draft]');
  assert.equal(f.panel.canLeave(),true);
  assert.equal(f.count.saved,0);
});

test('内嵌任务恢复提醒和重复筛选，空集合时不请求内核，清除之后恢复原范围',async t=>{
  const filters={hasReminder:true,repeating:true};
  const f=fixture(t,{view:'all',filters});
  await f.idle();
  assert.equal(f.count.queries,0);assert.deepEqual(f.panel.snapshot(),{view:'all',filters});
  assert.equal(f.get('[data-has-reminder]').checked,true);assert.equal(f.get('[data-repeating]').checked,true);
  assert.equal(f.get('[data-filters]').hidden,false);
  await f.click('[data-to=reset-filter]');
  assert.equal(f.host.querySelectorAll('article').length,2);
  assert.deepEqual(f.panel.snapshot(),{view:'all'});
  const bad=fixture(t,{view:'all',filters:{hasReminder:'yes' as unknown as boolean}});
  await bad.idle();assert.equal(bad.count.queries,0);assert.match(bad.get('[data-results]').textContent!,/已过期/);
});

test('常用筛选按分组隔离，未提交名称可取消，切换日期视图后不保留互斥条件',async t=>{
  let data:string|null=null,writes=0;
  const savedFilters=new SavedFilters({getItem:()=>data,setItem:(_,v)=>{data=v;writes++;}},'inline');
  const f=fixture(t,{group,view:'all'},{savedFilters});await f.idle();
  await f.click('[data-to=filter]');
  f.type('[data-period]','nextWeek','change');await f.idle();
  assert.deepEqual(f.panel.snapshot(),{view:'all',filters:{period:'nextWeek'}});
  await f.click('[data-to=edit-filter]');
  f.type('[data-filter-name]','下周读书');
  assert.equal(f.panel.canLeave(true),false);
  assert.ok(f.press('[data-filter-name]','Escape'));
  assert.equal(f.panel.canLeave(true),true);
  assert.equal(writes,0);
  await f.click('[data-to=edit-filter]');
  f.type('[data-filter-name]','下周读书');
  await f.click('[data-filter-editor] [type=submit]');
  assert.equal(writes,1);
  assert.match(f.get('[data-saved-filter]').textContent!,/下周读书/);
  const old=f.get('[data-saved-filter]');
  await f.click('[data-tab=today]');
  assert.equal(f.get('[data-period]').hidden,true);
  assert.deepEqual(f.panel.snapshot(),{view:'today'});
  f.type('[data-saved-filter]','1','change');await f.idle();
  assert.deepEqual(f.panel.snapshot(),{view:'all',filters:{period:'nextWeek'}});
  assert.equal(f.get('[data-period]').hidden,false);
  const same=fixture(t,{group,view:'all'},{savedFilters});
  await same.idle();await same.click('[data-to=filter]');
  assert.match(same.get('[data-saved-filter]').textContent!,/下周读书/);
  for(const seed of [{group:{...group,name:'另一个组'}},{view:'all' as const},{view:'inbox' as const}]){
    const other=fixture(t,seed,{savedFilters});await other.idle();await other.click('[data-to=filter]');
    assert.equal(other.get('[data-saved-filter]').hidden,true);
    assert.doesNotMatch(other.host.textContent!,/下周读书/);
  }
  await f.panel.dispose();
  const calls=f.count.queries;
  old.dispatchEvent(new f.doc.defaultView!.Event('change',{bubbles:true}));
  assert.equal(f.count.listen,0);assert.equal(f.count.queries,calls);assert.equal(writes,1);
});

test('损坏或与列表不兼容的动态日期条件不扩大任务范围',async t=>{
  for(const seed of [{view:'today',filters:{period:'week'}},{view:'all',filters:{period:'unknown'}},
    {view:'later',filters:{period:'week',day:dayOffset(1)}}] as TodoSeed[]){
    const f=fixture(t,seed);await f.idle();
    assert.equal(f.count.queries,0);
    assert.match(f.get('[data-results]').textContent!,/已过期/);
  }
});

test('在今天新建明天的项目任务，查看任务后保留原筛选与项目',async t=>{
  const f=fixture(t,{view:'today',layout:'list'});
  await f.idle();
  await f.click('[data-to=new-task]');
  f.type('[data-title]','明天核对方案');
  await f.click('[data-to=assign]');
  f.type('[data-add-work]',work,'change');
  await f.click('.to-submit');
  assert.deepEqual(f.changed,[]);
  assert.equal(f.panel.snapshot().view,'today');
  await f.click('[data-to=view-added]');
  assert.equal(f.panel.snapshot().view,'today');
  assert.deepEqual(f.changed,[]);
  assert.deepEqual(f.opened,[key(98)]);
  assert.equal((await f.kernel.get(key(98)))?.title,'核对方案');
  assert.equal(f.get('[data-task-project-filter]').textContent,'全部项目');
  assert.deepEqual((await f.api.read()).items[key(98)],{rootId,box,workId:work,due:dayOffset(1),deadline:''});
});

test('新建在原页打开浮窗，关闭、取消和 Esc 保留未提交的草稿',async t=>{
  const f=fixture(t,{view:'inbox'});await f.idle();
  const item=f.get('article');
  for(const close of ['[data-to=dismiss-task]','[data-to=dismiss-add]','Escape']){
    await f.click('[data-to=new-task]');
    assert.ok(f.get('dialog[data-task-window=add][open] [data-title]'));
    assert.equal(f.doc.activeElement,f.get('[data-title]'));
    f.type('[data-title]','仅本次临时内容');
    if(close==='Escape')f.press('[data-title]',close);
    else await f.click(close);
    assert.equal(f.get('[data-title]').value,'仅本次临时内容');
    assert.equal(f.doc.activeElement,f.get('[data-to=new-task]'));
    assert.equal(f.get('article'),item);
    assert.equal(f.get('dialog'),null);
    assert.equal(f.count.saved,0);
  }
  assert.equal(f.count.closed,0);
  assert.equal(f.opened.length,0);
});

test('收集箱任务名称和铅笔使用同一浮窗，取消不写，保存后原地显示新名称',async t=>{
  const f=fixture(t,{view:'inbox'});await f.idle();
  const changes:string[]=[];
  f.kernel.prepareRename=async(task,value)=>async()=>{
    const original=await f.kernel.get(task.id);
    original!.title=value;changes.push(value);
  };
  await f.click('article .to-task');
  f.type('dialog[open] [name=taskName]','撤回此修改');
  await f.click('[data-to=cancel]');
  assert.equal(changes.length,0);
  await f.click('[data-to=edit]');
  assert.equal(f.get('[name=taskName]').value,'未分配的事项');
  f.type('[name=taskName]','确认明天的日程');
  await f.click('dialog footer [type=submit]');
  assert.deepEqual(changes,['确认明天的日程']);
  assert.match(f.get('article .to-task').textContent!,/确认明天的日程/);
  assert.equal(f.get('dialog'),null);
  assert.deepEqual(f.opened,[]);
});

test('显示内容独立于筛选，隐藏备注和分类不重读任务，支持取消和恢复默认',async t=>{
  const f=fixture(t,{view:'all'});await f.idle();
  const reads=f.count.queries;
  assert.ok(f.get('[data-item-category]'));
  await f.click('[data-to=fields]');
  await f.click('[data-field=category]');
  await f.click('[data-list-fields] [data-dismiss]');
  assert.ok(f.get('[data-item-category]'));
  f.get('[data-results]').scrollTop=43;
  await f.click('[data-to=fields]');
  await f.click('[data-field=category]');await f.click('[data-field=note]');await f.click('[data-field=work]');
  await f.click('[data-list-fields] [data-apply]');
  assert.equal(f.get('[data-item-category],[data-item-work]'),null);
  assert.equal(f.get('[data-results]').scrollTop,43);
  assert.match(f.get('.to-task').textContent!,/书摘讨论/);
  await f.click('[data-to=fields]');
  assert.equal(f.get('[data-field=note]').checked,false);
  await f.click('[data-defaults]');await f.click('[data-list-fields] [data-apply]');
  assert.ok(f.get('[data-item-category]'));
  assert.equal(f.count.queries,reads);assert.equal(f.count.saved,0);
});

test('收集箱只在浮层中设置归属，改变草稿属性不触发列表查询',async t=>{
  const f=fixture(t,{view:'inbox'});await f.idle();
  const count=f.count.queries;
  assert.equal(f.host.querySelector('[data-main] [data-add]'),null);
  assert.ok(f.get('[data-task-scope] [data-tag-filter]'));
  await f.click('[data-to=new-task]');
  assert.ok(f.get('dialog [data-add] [data-assign-controls]'));
  f.type('[data-title]','开会');f.type('[data-add] [name=category]','工作');
  assert.equal(f.count.queries,count);
  assert.equal(f.get('[data-list-label]').textContent,'筛选');
});

test('任务页原地切换项目，保留标签和填写中的草稿，不增加订阅',async t=>{
  const project={...group,workId:work},other=key(22);
  const otherGroup={name:'学习',workId:other,works:new Map([[other,'课程']])};
  const f=fixture(t,{layout:'list',view:'all',category:'写作',workNames:new Map([[work,'精读'],[other,'课程']])});
  await f.idle();
  const picker=f.get('[data-task-project-filter]'),listeners=f.count.listen;
  assert.equal(picker.textContent,'全部项目');
  assert.ok(f.panel.applyProjectScope(()=>project));await f.idle();
  assert.equal(f.get('[data-task-project-filter]'),picker);
  assert.equal(picker.textContent,'精读');
  assert.equal(f.get('[data-heading]').textContent,'任务');
  await f.click('[data-to=new-task]');
  assert.equal(f.get('[data-add-work]').value,'');
  assert.equal(f.get('[data-add] [name=category]').value,'');
  f.type('[data-add-work]',work,'change');
  f.type('[data-add] [data-title]','先写下的草稿');
  await f.click('[data-to=dismiss-add]');
  assert.ok(f.panel.applyProjectScope(()=>otherGroup));await f.idle();
  assert.equal(picker.textContent,'课程');
  assert.equal(f.get('[data-tag-filter]').textContent,'#写作');
  assert.equal(f.get('[data-add] [data-title]').value,'先写下的草稿');
  assert.equal(f.get('[data-add-work]').value,work);
  assert.equal(f.host.querySelectorAll('article[data-id]').length,0);
  assert.equal(f.count.listen,listeners);
  assert.equal(f.count.saved,0);
  assert.deepEqual(f.changed,[]);
  await f.click('[data-to=new-task]');f.type('[data-add] [data-title]','');
  f.type('[data-add-work]','','change');await f.click('[data-to=dismiss-add]');
  assert.ok(f.panel.applyProjectScope(()=>undefined));await f.idle();
  assert.equal(picker.textContent,'全部项目');
  assert.equal(f.get('[data-add-work]').value,'');
  assert.ok(f.get('article[data-id]'));
});
