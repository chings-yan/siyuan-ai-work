import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {assertTaskCreation} from './task-create-contract.ts';
import {dayOffset,todayKey} from '../src/todos/date.ts';
import {SavedFilters} from '../src/todos/saved-filters.ts';
import {TodoPanel} from '../src/todos/panel.ts';
import {TodoService,type TodoState} from '../src/todos/service.ts';
import {sameNative,type NativeTodo,type TodoKernel,type TodoSeed} from '../src/todos/types.ts';

const key=(n:number)=>'20270101200000-'+String(n).padStart(7,'0');
const box=key(1),rootId=key(2),a=key(3),b=key(4);
const workNames=new Map([[a,'招聘配置'],[b,'每月共读']]);
function scene(t:TestContext,inbox=false,split=false){
  const dom=new JSDOM('<main class="sac-work-page"><section></section></main>',{pretendToBeVisual:true,url:'https://work.local/'});
  const doc=dom.window.document,host=doc.querySelector('section')!;
  const rows:NativeTodo[]=[],calls={opened:[] as string[],reads:0,scans:0,writes:0,toggles:0,pages:[] as string[][]};
  let state:TodoState={schema:1,inbox:{box,id:rootId,title:'收集箱'},scopes:[],items:{}};
  const insert=(title:string,done=false)=>{
    const id=key(1000+rows.length);
    const task={id,rootId,box,done,title,updated:'01'};
    rows.unshift(task);return task;
  };
  if(split){
    for(let i=0;i<334;i++){
      const done=i>=35,{id}=insert((done?'已归档':'待处理')+i,done);
      state.items[id]={rootId,box,workId:i%3?a:b,category:i%2?'阅读':'工作',
        due:i<14?undefined:i<28?todayKey():dayOffset(1)};
    }
  }else{
    for(let i=0;i<310;i++){
      const {id}=insert('开会'+i,i>=52);
      state.items[id]={rootId,box,workId:i===51?b:a,category:i===1?'阅读':'工作'};
    }
    insert('原生未分配');
    state.items[insert('无项目').id]={rootId,box,category:'工作'};
  }
  const query=(q:Parameters<TodoKernel['list']>[0])=>rows.filter(r=>(q.ids?.includes(r.id)||q.scopes?.some(s=>s.id===rootId))
        &&(!q.cursor||r.id<q.cursor)&&(q.done===undefined||r.done===q.done)&&(!q.search||r.title.includes(q.search))).slice(0,q.limit);
  const kernel:TodoKernel={
    async scan(q){calls.scans++;return query(q).map(({id,rootId,box,done})=>({id,rootId,box,done}));},
    async list(q){calls.pages.push(q.ids??[]);return structuredClone(query(q));},
    async notebooks(){return [];},async document(){return null;},async createInbox(){throw Error();},
    async get(id){return rows.find(r=>r.id===id)??null;},
    async create(_,title){return insert(title);},async toggle(r,done){
      const current=rows.find(t=>t.id===r.id)!;
      assert.ok(sameNative(current,r));
      current.done=done;current.updated+='1';calls.toggles++;
      return {...current};
    }
  };
  const api=new TodoService({async loadData(){calls.reads++;return structuredClone(state);},
    saveData(_,data){calls.writes++;state=structuredClone(data) as TodoState;}},kernel);
  const seed:TodoSeed={view:inbox?'inbox':'all',layout:inbox?undefined:'board',workNames};
  let update!:(e:CustomEvent)=>void;
  const savedFilters=new SavedFilters(dom.window.localStorage,'common');
  const mount=()=>new TodoPanel(api,{host,doc,savedFilters,name:'test',onSection(){},listen:fn=>{update=fn;return ()=>{};},
    works:async()=>[...workNames].map(([id,title])=>({id,title})),openBlock:async id=>{calls.opened.push(id);}},seed,()=>{});
  let panel=mount();
  t.after(async()=>{await panel.dispose();dom.window.close();});
  const get=(s:string)=>{const el=doc.querySelector<HTMLInputElement>(s);assert.ok(el,s);return el;};
  const idle=async()=>{for(let i=0;i<50&&host.querySelector('[aria-busy=true]');i++)await new Promise(r=>setImmediate(r));assert.ok(!host.querySelector('[aria-busy=true]'));};
  const click=async(s:string)=>{get(s).click();await idle();};
  const input=(s:string,value:string,e='input')=>{const el=get(s);el.value=value;el.dispatchEvent(new dom.window.Event(e,{bubbles:true}));};
  const refresh=()=>update(new dom.window.CustomEvent('ws-main',{detail:{cmd:'transactions',data:[],context:{rootIDs:[rootId]}}}));
  const reopen=async()=>{await panel.dispose();panel=mount();await idle();};
  const counts=()=>Array.from(host.querySelectorAll('[data-task-status] small'),el=>Number(el.textContent));
  const status=()=>get('[data-task-status] [aria-pressed=true]').dataset.status;
  return {get panel(){return panel;},host,get,idle,click,input,rows,calls,dom,refresh,reopen,counts,status,state:()=>state};
}

test('工作台先联合筛选再分页，按计划日、列表和分区保留范围与准确计数',async t=>{
  const f=scene(t);await f.idle();
  const scans=f.calls.scans;
  assert.deepEqual(f.counts(),[54,258,312]);
  assert.equal(f.host.querySelectorAll('[data-lane=unscheduled] article').length,12);
  await f.click('[data-lane=unscheduled] [data-step=next]');
  assert.ok(f.panel.applyProjectScope(()=>({name:'工作',workId:a,works:new Map([[a,'招聘配置']])})));await f.idle();
  await f.click('[data-tag-filter]');
  assert.match(f.get('[data-tag-choice="工作"]').textContent!,/50 项任务/);
  f.input('[data-task-project-menu] input','阅读');
  await f.click('[data-tag-choice="阅读"]');
  assert.equal(f.get('[data-lane=unscheduled] article').dataset.id,key(1001));
  assert.deepEqual(f.counts(),[1,0,1]);
  assert.equal(f.host.querySelector('[data-lane-pages]'),null);
  for(const mode of ['list','plan','board']){
    await f.click('[data-layout='+mode+']');
    assert.equal(f.get('article').dataset.id,key(1001));
    assert.equal(f.panel.snapshot().category,'阅读');
  }
  assert.equal(f.calls.scans,scans);
  await f.click('[data-to=clear-scope]');
  assert.deepEqual(f.counts(),[54,258,312]);
  await f.click('[data-item-work="'+b+'"]');
  assert.equal(f.get('[data-task-project-filter]').textContent,'每月共读');
  await f.click('[data-item-category]');
  assert.equal(f.panel.snapshot().category,'工作');
  assert.ok(!f.host.querySelector('dialog'));
  await f.click('[data-tag-filter]');await f.click('[data-tag-choice="阅读"]');
  assert.equal(f.host.querySelectorAll('article').length,0);
  assert.equal(f.host.querySelectorAll('[data-to=clear-scope]').length,1);
  await f.click('[data-results] [data-to=clear-tag]');
  assert.equal(f.get('[data-task-project-filter]').textContent,'每月共读');
  assert.equal(f.get('article').dataset.id,key(1051));
});

test('浮层关闭后保留草稿，添加到别处及查看原文保持筛选',async t=>{
  const f=scene(t);await f.idle();
  await f.click('[data-item-category]');
  const first=f.get('[data-cards] article'),scans=f.calls.scans;
  assert.equal(f.host.querySelector('.to-list > [data-add]'),null);
  await f.click('header [data-to=new-task]');
  assert.equal(f.dom.window.document.activeElement,f.get('[data-title]'));
  assert.equal(f.get('[data-add] [name=category]').value,'');
  f.input('[data-title]','保存到共读');
  f.input('[data-add-work]',b,'change');
  f.input('[data-add] [name=note]','具体备注');
  assert.match(f.get('[data-add-target]').textContent!,/每月共读.*筛选/);
  await f.click('[data-to=dismiss-add]');
  assert.equal(first,f.get('[data-cards] article'));
  await f.click('[data-to=new-task]');
  assert.equal(f.get('[data-add] [name=note]').value,'具体备注');
  assert.equal(f.calls.scans,scans);
  await f.click('.to-submit');
  assert.equal(f.panel.snapshot().category,'工作');
  assert.match(f.get('[data-todo-notice]').textContent!,/每月共读.*筛选/);
  f.refresh();await new Promise(r=>setTimeout(r,510));await f.idle();
  await f.click('[data-to=view-added]');
  assert.equal(f.panel.snapshot().category,'工作');
  assert.deepEqual(f.calls.opened,[f.rows[0].id]);
  assert.deepEqual(f.state().items[f.rows[0].id],{box,rootId,workId:b,note:'具体备注'});
  await f.click('[data-to=new-task]');
  assert.equal(f.get('.to-submit').textContent,'添加');
  assert.equal(f.get('[data-title]').value,'');
  assert.equal(f.get('[data-add-work]').value,'');
});

test('收集箱只有标签筛选，含没有元数据的任务，分配到项目后直接查看且保持原范围',async t=>{
  const f=scene(t,true);await f.idle();
  assert.equal(f.host.querySelector('[data-task-project-filter]:not([hidden])'),null);
  assert.equal(f.host.querySelector('[data-task-status]:not([hidden])'),null);
  await f.click('[data-tag-filter]');await f.click('[data-tag-choice=""]');
  assert.equal(f.host.querySelectorAll('article').length,1);
  assert.match(f.get('article').textContent!,/原生未分配/);
  await f.click('[data-to=new-task]');
  f.input('[data-title]','读书');f.input('[data-add-work]',b,'change');
  await f.click('.to-submit');
  assert.equal(f.panel.snapshot().view,'inbox');
  await f.click('[data-to=view-added]');
  assert.deepEqual(f.panel.snapshot(),{view:'inbox',category:''});
  assert.deepEqual(f.calls.opened,[f.rows[0].id]);
  assert.equal(f.state().items[f.rows[0].id].workId,b);
  assert.equal(f.host.querySelectorAll('article').length,1);
});

test('首屏只读未完成的三列，历史用一张分页列表，全部恢复四列且切换不重扫索引',async t=>{
  const f=scene(t,false,true);await f.idle();
  assert.deepEqual(f.counts(),[35,299,334]);
  assert.equal(f.status(),'open');
  assert.deepEqual(Array.from(f.host.querySelectorAll('[data-lane-title] small'),n=>Number(n.textContent)),[14,14,7]);
  assert.equal(f.host.querySelector('[data-lane=done]'),null);
  assert.equal(f.calls.pages.length,1);
  assert.equal(f.calls.pages[0].length,31);
  assert.ok(f.calls.pages[0].every(id=>!f.rows.find(r=>r.id===id)!.done));
  const scans=f.calls.scans;
  await f.click('[data-status=done]');
  assert.equal(f.host.querySelector('[data-lane]'),null);
  assert.equal(f.get('[data-layout=board]').getAttribute('aria-pressed'),'true');
  assert.equal(f.panel.snapshot().layout,'board');
  assert.match(f.get('[data-results]').textContent!,/已完成任务/);
  assert.equal(f.host.querySelectorAll('article [aria-checked=true]').length,48);
  await f.click('[data-to=next]');
  assert.equal(f.get('article').dataset.id,key(1333-48));
  assert.deepEqual(f.counts(),[35,299,334]);
  for(const mode of ['plan','list','board']){
    await f.click('[data-layout='+mode+']');
    assert.equal(f.status(),'done');
    assert.equal(f.host.querySelector('[data-lane],article [aria-checked=false]'),null);
    if(mode==='plan')assert.ok(f.get('.to-group'));
  }
  await f.click('[data-status=all]');
  assert.equal(f.host.querySelectorAll('[data-lane]').length,4);
  assert.equal(f.host.querySelectorAll('[data-lane=done] article').length,12);
  for(const mode of ['list','plan','board']){
    await f.click('[data-layout='+mode+']');
    assert.equal(f.status(),'all');
    assert.deepEqual(f.counts(),[35,299,334]);
  }
  assert.equal(f.calls.scans,scans);
  assert.equal(f.calls.writes+f.calls.toggles,0);
});

test('完成、恢复和撤销保持当前页、位置与统计，末页消失后撤销回到原任务',async t=>{
  const f=scene(t,false,true);await f.idle();
  await f.click('[data-lane=today] [data-step=next]');
  const item='[data-lane=today] article',id=f.get(item).dataset.id,scans=f.calls.scans;
  f.get('[data-lane=unscheduled] [data-cards]').scrollTop=61;
  await f.click(item+' [data-to=toggle]');
  assert.deepEqual(f.counts(),[34,300,334]);
  assert.equal(f.host.querySelectorAll(item).length,1);
  assert.equal(f.get('[data-lane=unscheduled] [data-cards]').scrollTop,61);
  await f.click('[data-to=undo]');
  assert.equal(f.get(item).dataset.id,id);
  assert.equal(f.get('[data-lane=unscheduled] [data-cards]').scrollTop,61);
  await f.click(item+' [data-to=toggle]');
  const end=f.get(item).dataset.id;
  await f.click(item+' [data-to=toggle]');
  assert.equal(f.host.querySelectorAll(item).length,12);
  await f.click('[data-to=undo]');
  assert.equal(f.get(item).dataset.id,end);
  assert.deepEqual(f.counts(),[34,300,334]);
  await f.click('[data-status=done]');
  await f.click('[data-to=next]');
  const history=f.get('article').dataset.id;
  f.get('[data-results]').scrollTop=233;
  await f.click('article [data-to=toggle]');
  assert.deepEqual(f.counts(),[35,299,334]);
  assert.match(f.get('[data-todo-notice]').textContent!,/已恢复/);
  assert.equal(f.get('[data-results]').scrollTop,233);
  await f.click('[data-to=undo]');
  assert.equal(f.get('article').dataset.id,history);
  assert.deepEqual(f.counts(),[34,300,334]);
  assert.equal(f.get('[data-results]').scrollTop,233);
  assert.equal(f.calls.toggles,7);
  assert.equal(f.calls.scans,scans);
});

test('状态计数叠加项目、分组、标签和关键词，三种空结果能直接调整',async t=>{
  const f=scene(t,false,true);await f.idle();
  await f.click('[data-status=done]');
  f.panel.applyProjectScope(()=>({name:'分组',works:new Map([[a,'招聘配置']])}));await f.idle();
  await f.click('[data-tag-filter]');await f.click('[data-tag-choice="阅读"]');
  assert.equal(f.status(),'done');
  const match=(n:number)=>n%3!==0&&n%2===1;
  const open=Array.from({length:35},(_,i)=>i).filter(match).length;
  const total=Array.from({length:334},(_,i)=>i).filter(match).length;
  assert.deepEqual(f.counts(),[open,total-open,total]);
  const search=async(q:string)=>{
    f.input('[data-query]',q);
    await f.click('[data-search] [type=submit]');
  };
  await f.click('[data-to=search]');await search('待处理');
  assert.deepEqual(f.counts(),[open,0,open]);
  assert.match(f.get('[data-results]').textContent!,/当前范围还没有已完成任务/);
  await f.click('[data-no-results] button');
  assert.equal(f.status(),'open');
  await search('已归档');
  assert.deepEqual(f.counts(),[0,total-open,total-open]);
  assert.match(f.get('[data-results]').textContent!,/当前范围的任务已全部完成/);
  await f.click('[data-no-results] button');
  assert.equal(f.status(),'done');
  assert.equal(f.host.querySelectorAll('article').length,48);
  await search('无此记录');
  assert.deepEqual(f.counts(),[0,0,0]);
  assert.equal(f.host.querySelectorAll('[data-to=clear-scope]').length,1);
  assert.equal(f.get('[data-task-scope] [data-to=clear-scope]').hidden,false);
  await f.click('[data-task-scope] [data-to=clear-scope]');
  assert.equal(f.status(),'done');
  assert.deepEqual(f.counts(),[35,299,334]);
  assert.equal(f.calls.writes+f.calls.toggles,0);
});

test('打开任务页的偏好只影响下次进入，沿用上次选择能跨面板恢复，常用筛选独立还原状态',async t=>{
  const f=scene(t,false,true);await f.idle();
  await f.click('[data-status=done]');await f.reopen();
  assert.equal(f.status(),'open');
  await f.click('[data-status=all]');
  const pref=async(value:string,apply=true)=>{
    const reads=f.calls.reads;
    await f.click('[data-to=fields]');
    f.input('[aria-label="打开任务页时"]',value,'change');
    await f.click('[data-list-fields] '+(apply?'[data-apply]':'[data-dismiss]'));
    assert.equal(f.calls.reads,reads);
  };
  await pref('last');assert.equal(f.status(),'all');await f.reopen();
  assert.equal(f.status(),'all');
  await f.click('[data-status=done]');await pref('open',false);await f.reopen();
  assert.equal(f.status(),'done');
  await f.click('[data-to=filter]');await f.click('[data-to=edit-filter]');
  f.input('[data-filter-name]','仅历史');await f.click('[data-filter-editor] [type=submit]');
  await f.click('[data-status=open]');
  f.input('[data-saved-filter]','1','change');await f.idle();
  assert.equal(f.status(),'done');
  assert.equal(f.panel.snapshot().layout,'board');
  await pref('open');assert.equal(f.status(),'done');await f.reopen();
  assert.equal(f.status(),'open');
  assert.equal(f.calls.writes+f.calls.toggles,0);
});

test('日期与状态独立保存，分区和按计划日保留组合条件，历史中新建可主动查看',async t=>{
  const f=scene(t,false,true);await f.idle();
  await f.click('[data-layout=list]');await f.click('[data-tab=later]');
  await f.click('[data-status=done]');
  assert.deepEqual(f.counts(),[7,299,306]);
  await f.click('[data-to=filter]');await f.click('[data-to=edit-filter]');
  f.input('[data-filter-name]','未来历史');await f.click('[data-filter-editor] [type=submit]');
  await f.click('[data-status=all]');await f.click('[data-tab=all]');
  await f.click('[data-layout=board]');
  f.input('[data-saved-filter]','1','change');await f.idle();
  assert.equal(f.status(),'done');
  assert.deepEqual(f.counts(),[7,299,306]);
  assert.equal(f.panel.snapshot().view,'later');
  await f.click('[data-layout=plan]');
  assert.equal(f.status(),'done');
  assert.deepEqual(f.counts(),[7,299,306]);
  await f.click('[data-to=new-task]');
  f.input('[data-title]','普通任务');
  assert.match(f.get('[data-add-target]').textContent!,/筛选未显示/);
  await f.click('.to-submit');
  assert.equal(f.status(),'done');
  await f.click('[data-to=view-added]');
  assert.equal(f.status(),'done');
  assert.deepEqual(f.calls.opened,[f.rows[0].id]);
  assert.deepEqual(f.counts(),[7,299,306]);
  assert.equal(f.panel.snapshot().view,'later');
});

test('全部列表发现原生状态在读取间隙变化时重新核对数量',async t=>{
  const f=scene(t,false,true);await f.idle();
  const scans=f.calls.scans;
  await f.click('[data-layout=list]');
  f.rows.find(r=>!r.done)!.done=true;
  await f.click('[data-status=all]');
  assert.deepEqual(f.counts(),[34,300,334]);
  assert.equal(f.host.querySelectorAll('[data-results] [aria-checked=false]').length,34);
  assert.ok(f.calls.scans>scans);
});

for(const inbox of [false,true])test((inbox?'收集箱':'任务')+'的延迟刷新不抢走标签搜索，退出后补读一次',async t=>{
  const f=scene(t,inbox);await f.idle();
  const before=f.calls.reads;
  if(!inbox)f.refresh();
  await f.click('[data-tag-filter]');
  const input=f.get('[data-task-project-menu] input');
  f.input('[data-task-project-menu] input','读');
  if(inbox){f.refresh();f.refresh();}
  await new Promise(r=>setTimeout(r,520));await f.idle();
  assert.equal(input.isConnected,true);
  assert.equal(input.value,'读');assert.equal(f.calls.reads,before);
  input.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(input.isConnected,false);
  await new Promise(r=>setTimeout(r,520));await f.idle();
  assert.equal(f.calls.reads,before+1);
  assert.equal(f.calls.writes,0);
});

test('全局创建不复制项目或标签筛选，新增标签仅写入新任务，重复确认和查看不改变条件或计数',async t=>{
  const f=scene(t);await f.idle();
  assert.ok(f.panel.applyProjectScope(()=>({name:'项目',workId:a,works:new Map([[a,'招聘配置']])})));await f.idle();
  await f.click('[data-tag-filter]');await f.click('[data-tag-choice="工作"]');
  const before=f.panel.snapshot(),counts=f.counts();
  await f.click('[data-to=new-task]');
  const form=assertTaskCreation(f.host);
  assert.equal(f.get('[data-add-work]').value,'');
  assert.equal(f.get('[data-add] [name=category]').value,'');
  assert.equal(f.get('[data-add] [name=day]').value,'');
  f.input('[data-title]','待确认任务');
  f.input('[data-add] [name=category]','新标签');
  f.input('[data-add] [name=day]','2028-07-10');
  f.input('[data-add] [name=deadlineDay]','2028-07-12');
  form.requestSubmit();form.requestSubmit();await f.idle();
  assert.equal(f.rows.length,313);
  const id=f.rows[0].id;
  assert.deepEqual(f.state().items[id],{box,rootId,due:'2028-07-10',deadline:'2028-07-12',category:'新标签'});
  assert.deepEqual(f.counts(),counts);
  assert.equal(f.get('[data-view-task]').dataset.viewTask,id);
  await f.click('[data-view-task]');
  assert.deepEqual(f.calls.opened,[id]);
  assert.deepEqual(f.counts(),counts);
  assert.deepEqual(f.panel.snapshot(),before);
  assert.equal(f.get('[data-task-project-filter]').textContent,'招聘配置');
});

test('跨项目和标签新建仅显示已提交的归属，重复确认及查看不会更改筛选',async t=>{
  const f=scene(t);await f.idle();
  assert.ok(f.panel.applyProjectScope(()=>({name:'项目',workId:a,works:new Map([[a,'招聘配置']])})));await f.idle();
  await f.click('[data-tag-filter]');await f.click('[data-tag-choice="工作"]');
  const before=f.panel.snapshot(),counts=f.counts();
  await f.click('[data-to=new-task]');
  const form=assertTaskCreation(f.host);
  f.input('[data-title]','读书笔记');
  f.input('[data-add-work]',b,'change');
  f.input('[data-add] [name=category]','分享');
  form.requestSubmit();form.requestSubmit();await f.idle();
  const id=f.rows[0].id;
  assert.deepEqual(f.state().items[id],{box,rootId,workId:b,category:'分享'});
  assert.match(f.get('[data-todo-notice]').textContent!,/每月共读.*#分享.*当前筛选未显示.*查看任务/);
  await f.click('[data-view-task]');
  assert.deepEqual(f.calls.opened,[id]);
  assert.deepEqual(f.counts(),counts);
  assert.deepEqual(f.panel.snapshot(),before);
  assert.equal(f.rows.length,313);
});
