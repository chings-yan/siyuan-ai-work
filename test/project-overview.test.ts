import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {WorkPage} from '../src/work/page.ts';
import {projectDetail,projectSummaries} from '../src/work/project-overview.ts';
import type {TodoState} from '../src/todos/service.ts';
import type {NativeTodo,TodoKernel} from '../src/todos/types.ts';

const id=(n:number)=>'20261228220000-'+String(n).padStart(7,'0');
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const noop=async()=>{};
const meta={workId:id(1),box:id(3),rootId:id(4),manual:true};
function fixture(){
  const state:TodoState={schema:1,scopes:[],items:{}};
  const rows=new Map<string,NativeTodo>();
  const stats={reads:0,titles:[] as string[][],links:[] as string[][]};
  const add=(n:number,work=1,done=false,parent?:number)=>{
    const key=id(n);
    state.items[key]={...meta,workId:id(work)};
    rows.set(key,{id:key,title:'任务 <img> '+n,box:meta.box,rootId:meta.rootId,done,updated:'1',parentId:parent?id(parent):undefined});
  };
  const kernel={
    list:async({ids,limit})=>{
      assert.ok(ids&&ids.length&&limit===ids.length&&limit<=256);
      stats.titles.push(ids);
      return ids.map(key=>rows.get(key)!);
    },
    links:async ids=>{
      stats.links.push([...ids]);
      return ids.map(key=>{const {title,updated,...rest}=rows.get(key)!;return rest;});
    }
  } as TodoKernel;
  const service={kernel,read:async()=>{stats.reads++;return state;},toggle:async(task:NativeTodo)=>task};
  return {state,rows,service,add,stats};
}

test('项目概览批量核验已登记任务，忽略未收集、移走的任务和其他项目，优先展示未完成的计划',async()=>{
  const {state,rows,service,add,stats}=fixture();
  for(let i=10;i<310;i++)add(i,i%2+1,i<100);
  add(310,3);
  state.items[id(18)].manual=false;
  rows.get(id(21))!.rootId=id(5);
  state.items[id(124)].due='2027-01-03';
  state.items[id(126)].due='2027-01-03';
  state.items[id(124)].important=true;
  state.items[id(25)].due='2026-12-31';
  const result=await projectSummaries(service,new Set([id(1),id(2)]),()=>true);
  assert.deepEqual(result.get(id(1)),{total:149,open:105,next:id(124),title:'任务 <img> 124'});
  assert.deepEqual(result.get(id(2)),{total:149,open:105,next:id(309),title:'任务 <img> 309'});
  assert.equal(stats.reads,1);
  assert.deepEqual(stats.links.map(batch=>batch.length),[128,128]);
  assert.deepEqual(stats.titles.map(batch=>batch.length),[43,1]);
  assert.ok(![...stats.titles,...stats.links].flat().some(key=>key===id(18)||key===id(310)));
});

test('隐藏页面或切换筛选后停止下一批核对，已完成与无任务可区分',async()=>{
  const f=fixture();
  for(let i=10;i<300;i++)f.add(i,1,true);
  const projects=new Set([id(1),id(2)]);
  await projectSummaries(f.service,projects,()=>false);
  assert.equal(f.stats.reads,0);
  await projectSummaries(f.service,projects,()=>!f.stats.links.length);
  assert.equal(f.stats.links.length,1);
  const rows=await projectSummaries(f.service,projects,()=>true);
  assert.deepEqual(rows.get(id(1)),{total:290,open:0});
  assert.deepEqual(rows.get(id(2)),{total:0,open:0});
});

test('项目详情保留任务树并仅渲染少量任务，离开后不能打开旧任务',async t=>{
  const dom=new JSDOM('<main></main>');
  t.after(()=>dom.window.close());
  const host=dom.window.document.querySelector('main')!;
  const {service,add,stats}=fixture();
  add(10);
  for(let i=11;i<300;i++)add(i,1,false,10);
  const opened:string[]=[];
  let visible=true;
  await projectDetail(host,service,id(1),'2026-12-29',()=>visible,k=>opened.push(k));
  assert.deepEqual(stats.titles.map(group=>group.length),[12]);
  assert.equal(host.querySelectorAll('button').length,12);
  assert.equal(host.querySelector('img'),null);
  assert.match(host.textContent!,/未完成 290/);
  const second=host.querySelectorAll('button')[1];
  assert.equal(second.style.getPropertyValue('--level'),'1');
  second.click();visible=false;second.click();
  assert.deepEqual(opened,[id(299)]);
});

test('项目列表摘要与详情来自同一批原生任务，默认打开任务，支持文档、排期、管理和添加',async t=>{
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true}),root=dom.window.document.querySelector('main')!;
  const {service,add,state,stats}=fixture();
  add(21);add(22,1,false,21);add(23,2,true);
  state.items[id(21)].due='2027-01-03';
  const edited:any[]=[],managed:string[]=[],added:string[]=[];
  const works=[1,2].map(n=>({id:id(n),record:{value:{id:id(n),title:'项目 '+n,status:'active' as const,goal:''}},
    tasks:{value:[]},chats:{value:[]},resume:{value:null},documents:{value:[{id:id(n),title:{value:'记录 '+n},kind:'root' as const}]}}));
  const page=new WorkPage(root,{context:null,taskIntegration:false,
    actions:{enter:noop,openDocument:noop,resume:noop,create:noop,linkDocument:noop,calendar:(day,_,intent)=>edited.push({day,intent}),
      todos:key=>managed.push(key!),addTodo:key=>added.push(key)},
    catalog:{load:async()=>({works,continueWorks:[],recentTasks:{kind:'found',value:[]}})},
    homeTodos:{service,open:noop,openBlock:noop},
    homeCalendar:{history:{month:async()=>[]},dueDays:async()=>new Set(),agenda:{...service,reschedule:async()=>state}},
    scenes:{calendar(){throw Error('unexpected');},tasks(){throw Error('unexpected');}}
  });
  t.after(()=>{page.dispose();dom.window.close();});
  const find=(s:string)=>{const btn=root.querySelector<HTMLButtonElement>(s);assert.ok(btn,s);return btn;};
  page.show({kind:'home',area:'works'});await page.refresh();await new Promise(resolve=>setTimeout(resolve,120));
  assert.equal(stats.reads,1);
  assert.match(find('[data-project-summary]').textContent!,/未完成 2 项 · 任务 <img> 21/);
  assert.match(find('[data-project-summary][data-work-id="'+id(2)+'"]').textContent!,/已完成 1 项/);
  find('[data-page-action=detail]').click();await tick();
  assert.equal(find('[data-section]').dataset.section,'tasks');
  assert.equal(find('[data-section][aria-current]').dataset.section,'tasks');
  assert.equal(root.querySelectorAll('[data-open-todo]').length,2);
  find('[data-open-todo]').click();
  assert.deepEqual(edited,[{day:'2027-01-03',intent:{kind:'edit',id:id(21),timelineWorkId:id(1)}}]);
  find('[data-page-action=todos]').click();find('[data-page-action=add-todo]').click();
  assert.deepEqual(added,[id(1)]);assert.deepEqual(managed,[id(1)]);
  add(24);page.refreshHomeTodos(true);await tick();
  assert.equal(root.querySelectorAll('[data-open-todo]').length,3);
  find('[data-section=documents]').click();assert.match(find('[data-work-materials]').textContent!,/记录 1/);
  find('[data-page-action=back]').click();find('[data-page-action=project-docs]').click();
  assert.match(find('[data-work-materials]').textContent!,/记录 1/);
});
