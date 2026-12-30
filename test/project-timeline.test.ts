import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {timelineTasks,timelineTaskLimit,type TimelineSource} from '../src/work/project-timeline-data.ts';
import {WorkPage} from '../src/work/page.ts';
import type {CatalogWork} from '../src/work/catalog.ts';
import {moveTimelineTask} from '../src/work/timeline-schedule.ts';
import {ProjectTimeline,timelineState} from '../src/work/project-timeline.ts';
import {TodoService,type TodoState} from '../src/todos/service.ts';
import type {NativeTodo,TodoKernel,TodoQuery} from '../src/todos/types.ts';
import type {ScenePorts} from '../src/work/work-scenes.ts';
import type {PlanIntent} from '../src/work/calendar-schedule.ts';
import type {WorkPeriod} from '../src/work/work-period.ts';

const id=(n:number)=>'20260101000000-'+String(n).padStart(7,'0');
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const row=(n:number):NativeTodo=>({id:id(n),rootId:id(8),box:id(9),done:n===25,title:'记录 <'+n+'>',updated:''});
const start='2026-12-28',end='2027-01-10';
const state=():TodoState=>({schema:1,scopes:[],items:{}});
const meta={rootId:id(8),box:id(9),manual:true,workId:id(1)};
function source(data:TodoState,list:(q:TodoQuery)=>Promise<NativeTodo[]>):TimelineSource{
  return {read:async()=>data,kernel:{list} as TodoKernel};
}

test('时间线只读取展开项目的一页，优先选中日期范围，单独核验收集范围与原文位置',async()=>{
  const data=state(),calls:TodoQuery[]=[];
  for(let i=100;i<4196;i++)data.items[id(i)]=meta;
  data.items[id(25)]={...meta,due:start,deadline:''};
  data.items[id(26)]={...meta,due:start,deadline:end};
  data.items[id(27)]={...meta,deadline:end};
  data.items[id(28)]={...meta,workId:id(2),due:start};
  data.items[id(29)]={...meta,manual:undefined,due:start};
  data.items[id(30)]={...meta,due:start,rootId:id(90)};
  const api=source(data,async query=>{
    calls.push(query);
    return [...query.ids!.map(key=>row(Number(key.slice(-7)))),row(28)];
  });
  const result=await timelineTasks(api,new Map([[id(1),0]]),start,end,()=>true);
  const first=result.get(id(1))!;
  assert.equal(calls.length,1);assert.equal(calls[0].ids?.length,timelineTaskLimit);
  assert.equal(calls[0].scopes,undefined);assert.ok(!calls[0].ids!.includes(id(28))&&!calls[0].ids!.includes(id(29)));
  assert.ok(first.hasNext);assert.equal(first.rows.length,timelineTaskLimit-1);
  assert.deepEqual(first.rows.slice(0,3).map(t=>[t.id,t.done,t.plan,t.deadline]),[
    [id(26),false,start,end],[id(25),true,start,undefined],[id(27),false,undefined,end]
  ]);
  assert.ok(!first.rows.some(t=>t.id===id(30)));
  await timelineTasks(api,new Map([[id(1),1]]),start,end,()=>true);
  assert.ok(calls[1].ids!.every(key=>!calls[0].ids!.includes(key)));
  const stale=await timelineTasks(api,new Map([[id(1),0]]),start,end,()=>false);
  assert.equal(stale.size,0);assert.equal(calls.length,2);
});

test('项目列表按需展开、编辑周期与任务使用原始 ID，日历返回原日期，离开时回收',async t=>{
  const dom=new JSDOM('<div id="root"></div>',{pretendToBeVisual:true});
  const root=dom.window.document.querySelector<HTMLElement>('#root')!;
  const data=state();data.items[id(25)]={...meta,due:start,deadline:end};data.items[id(26)]=meta;
  data.items[id(27)]={...meta,due:end};data.items[id(28)]={...meta,deadline:end};
  const works:CatalogWork[]=[1,2,3].map(n=>({id:id(n),
    record:{value:{id:id(n),title:'项目 '+n,goal:'',status:'active',period:n===1?{start,end}:n===2?{end}:undefined}},
    tasks:{value:[]},rooms:{value:[]},chats:{value:[]},documents:{value:[]},resume:{value:null}}));
  const intents:{day?:string;intent?:PlanIntent}[]=[],calendars:Parameters<ScenePorts['calendar']>[1][]=[];
  const changes:{key:string;value?:WorkPeriod;previous?:WorkPeriod}[]=[];
  const noop=async()=>{};
  let reads=0;
  const service={...source(data,async q=>{reads++;return q.ids!.map(key=>row(Number(key.slice(-7))));}),toggle:async(task:NativeTodo)=>task};
  const page=new WorkPage(root,{context:null,taskIntegration:false,catalog:{load:async()=>({works,continueWorks:[],recentTasks:{kind:'found',value:[]}})},
    actions:{create:noop,linkDocument:noop,openDocument:noop,resume:noop,enter:noop,
      calendar:(day,_,intent)=>intents.push({day,intent}),
      setPeriod:async(key,value,previous,current)=>{assert.ok(current());changes.push({key,value,previous});}},
    scenes:{calendar:(_,c)=>{calendars.push(c);return {canLeave:()=>true,snapshot:()=>c,dispose(){}};},
      tasks:()=>{throw Error('unexpected tasks panel');}},
    homeCalendar:{agenda:{...service,reschedule:async()=>data},history:{month:async()=>[]},now:()=>new Date('2026-12-29T12:00'),dueDays:async()=>new Set()},
    homeTodos:{service,open:()=>{},openBlock:noop}});
  t.after(()=>{page.dispose();dom.window.close();});
  const click=(selector:string)=>{const b=root.querySelector<HTMLButtonElement>(selector);assert.ok(b,selector);b.click();};
  const count=(selector:string)=>root.querySelectorAll(selector).length;
  page.show({kind:'home',area:'works'});await page.refresh();await tick();
  // The list's delayed summaries may have run already on a busy machine.
  reads=0;
  click('[data-view=timeline]');await tick();assert.equal(count('[data-time-project]'),3);assert.equal(reads,0);
  assert.equal(count('.sac-time-bar'),1);assert.equal(count('.sac-time-axis b'),14);
  assert.ok(root.textContent?.includes('2027年1月10日'));
  click('[data-line=toggle]');await tick();assert.equal(reads,1);
  assert.equal(count('[data-time-id]'),4);assert.equal(count('[data-time-id][data-done]'),1);
  assert.equal(count('[data-time-id] .sac-time-bar'),0);
  assert.equal(count('[data-time-id] [data-paired]'),2);
  assert.equal(count('[data-time-id] [data-deadline]'),3);
  click('[data-time-id="'+id(26)+'"] [data-line=edit]');
  assert.deepEqual(intents,[{day:'2026-12-29',intent:{kind:'edit',id:id(26),timelineWorkId:id(1)}}]);
  click('.sac-time-bar');root.querySelector<HTMLInputElement>('[name=periodEnd]')!.value='2027-01-06';
  click('[data-page-action=save-period]');await tick();
  assert.deepEqual(changes,[{key:id(1),previous:{start,end},value:{start,end:'2027-01-06'}}]);
  assert.equal(data.items[id(25)].deadline,end);
  click('[data-line=open]');await tick();assert.equal(count('[data-time-project]'),1);
  assert.ok(root.querySelector('[data-section=timeline][aria-current=page]'));
  root.hidden=true;page.releaseHiddenRows();assert.equal(count('[data-time-id]'),0);
  root.hidden=false;page.refreshReadingProgress();await tick();assert.equal(count('[data-time-id]'),4);
  click('[data-page-action=back]');await tick();assert.equal(count('[data-time-project]'),3);
  click('[data-view=list]');assert.equal(count('[data-time-id]'),0);assert.equal(count('[data-work-card]'),3);
  click('[data-area=calendar]');Object.assign(calendars[0],{day:'2027-01-08',view:'day'});
  page.openProjectTimeline(id(1),'2027-01-08');await tick();assert.ok(root.querySelector('[data-time-id]'));
  assert.equal(root.querySelector('[data-page-action=back]')?.textContent,'返回日历');
  click('[data-page-action=back]');await tick();
  assert.equal(calendars.at(-1)?.day,'2027-01-08');assert.equal(calendars.at(-1)?.view,'day');
});

test('未设周期时，即使项目折叠也按所有有效任务的计划汇总，边界核验不逐项目读取',async()=>{
  const data=state(),calls:TodoQuery[]=[];
  for(let i=100;i<4196;i++)data.items[id(i)]={...meta,due:'2026-12-30'};
  data.items[id(20)]={...meta,due:start+'T16:00',endDay:end,endTime:'12:00',deadline:'2027-03-01'};
  data.items[id(21)]={...meta,deadline:'2027-04-01'};
  data.items[id(22)]={...meta,due:'2027-07-01',manual:false};
  data.items[id(23)]={...meta,due:'2026-12-31',workId:id(2)};
  const api=source(data,async q=>{calls.push(q);return q.ids!.map(key=>row(Number(key.slice(-7))));});
  const result=await timelineTasks(api,new Map(),start,end,()=>true,new Set([id(1),id(2)]));
  assert.equal(calls.length,1);
  assert.ok(calls[0].ids!.length<=4);
  assert.deepEqual(result.get(id(1))?.range,{start,end});
  assert.deepEqual(result.get(id(2))?.range,{start:'2026-12-31',end:'2026-12-31'});
  assert.deepEqual(result.get(id(1))?.rows,[]);
  assert.equal(data.items[id(20)].deadline,'2027-03-01');
});

test('区间覆盖整个窗口时优先显示，项目范围排除已移除、已移动的任务和仅有截止日的任务',async()=>{
  const data=state();
  for(let i=100;i<240;i++)data.items[id(i)]={...meta};
  data.items[id(20)]={...meta,due:'2026-12-13',endDay:'2027-01-22'};
  data.items[id(21)]={...meta,due:'2026-12-11',rootId:id(80)};
  data.items[id(22)]={...meta,due:'2027-02-01'};
  data.items[id(23)]={...meta,workId:id(2),deadline:end};
  const api=source(data,async q=>q.ids!.filter(k=>k!==id(22)).map(key=>row(Number(key.slice(-7)))));
  const result=await timelineTasks(api,new Map([[id(1),0]]),start,end,()=>true,new Set([id(1),id(2)]));
  assert.equal(result.get(id(1))?.rows[0].id,id(20));
  assert.deepEqual(result.get(id(1))?.range,{start:'2026-12-13',end:'2027-01-22'});
  assert.equal(result.get(id(2))?.range,undefined);
});

test('收起时只读取日期边界的原文归属，点开后显示任务，清除项目周期回到自动范围',async t=>{
  const dom=new JSDOM('<div data-time-host></div>'),root=dom.window.document.querySelector<HTMLElement>('[data-time-host]')!;
  const data=state(),period={start,end};
  data.items[id(20)]={...meta,due:'2026-12-20',endDay:'2027-01-31'};
  data.items[id(21)]={...meta,workId:id(2),due:'2027-01-03',deadline:'2027-04-05'};
  let lists=0;
  const links:string[][]=[];
  const service=source(data,async q=>{lists++;return q.ids!.map(key=>row(Number(key.slice(-7))));});
  service.kernel.links=async keys=>{links.push([...keys]);return keys.map(key=>row(Number(key.slice(-7))));};
  const chart=new ProjectTimeline(root,[{id:id(1),title:'自动',goal:'',status:'active'},
    {id:id(2),title:'手动',goal:'',status:'active',period}],timelineState(),{
    source:service,single:false,today:start,editable:true,current:()=>true,
    moveTask:async()=>{},edit:()=>{},open:()=>{}
  });
  t.after(()=>{chart.dispose();dom.window.close();});
  const trigger=root.querySelector<HTMLButtonElement>('[data-page-action=edit-period]')!;
  trigger.focus();await tick();
  assert.equal(root.ownerDocument.activeElement,trigger);
  assert.ok(trigger.hasAttribute('data-inferred'));
  assert.deepEqual(links,[[id(20)]]);assert.equal(lists,0);
  const inferred=()=>root.querySelectorAll('[data-inferred]');
  assert.equal(inferred().length,1);
  assert.equal(root.querySelector('[data-time-id]'),null);
  chart.updatePeriod(id(2),undefined);await tick();
  assert.equal(inferred().length,2);
  assert.match(inferred()[1].getAttribute('title')!,/2027\/1\/3/);
  assert.doesNotMatch(inferred()[1].getAttribute('title')!,/2027\/4\/5/);
  root.querySelector<HTMLButtonElement>('[data-line=toggle]')!.click();await tick();
  const clipped=root.querySelector<HTMLElement>('[data-time-id] .sac-time-bar')!;
  assert.equal(clipped.style.gridColumn,'1/15');
  assert.equal(clipped.querySelector('[data-time-grip]'),null);
  assert.equal(clipped.dataset.timeDrag,'plan');
  assert.equal(lists,1);
  delete data.items[id(20)];
  chart.refresh();await tick();
  assert.equal(inferred().length,1);
  assert.equal(root.querySelector('[data-time-id]'),null);
});

test('时间线拖长任务先确认关联顺延，截止日单独拖动，缩回单日和撤销都保存真实起止时间',async()=>{
  const data=state();
  const first=row(20),second=row(21);
  data.items[first.id]={...meta,due:start+'T13:00',endDay:'2026-12-30',endTime:'14:00',deadline:'2027-01-06T09:00'};
  data.items[second.id]={...meta,due:'2026-12-31',endDay:'2027-01-02',dependsOn:[first.id],deadline:''};
  const before=structuredClone(data);
  const native=(key:string)=>key===first.id?first:second;
  const kernel:Pick<TodoKernel,'get'|'links'>={get:async key=>native(key),links:async keys=>keys.map(native)};
  const api=new TodoService({
    loadData:()=>structuredClone(data),saveData:(_,v)=>{Object.assign(data,structuredClone(v));}
  },kernel as TodoKernel);
  const work={id:id(1),title:'项目',goal:'',status:'active' as const};
  const move=(part:'plan'|'deadline',day:string,through?:string)=>{
    const m=data.items[first.id];
    return moveTimelineTask(api,work,{...first,native:first,started:false,meta:m,plan:m.due,deadline:m.deadline},
      part,day,()=>true,()=>{},{
        current:()=>true,confirm:async rows=>{
          assert.deepEqual(data,before);assert.deepEqual(rows.map(r=>r.after),['2027-01-04']);
          return true;
        }
      },through);
  };
  const change=await move('plan',start,'2027-01-03');
  assert.match(change.message,/2027-01-03 14:00/);
  assert.equal(data.items[second.id].endDay,'2027-01-06');
  assert.equal(data.items[first.id].deadline,'2027-01-06T09:00');
  await change.undo();assert.deepEqual(data,before);
  const deadline=await move('deadline',end);
  assert.equal(data.items[first.id].endDay,'2026-12-30');
  assert.equal(data.items[first.id].deadline,end+'T09:00');
  await deadline.undo();assert.deepEqual(data,before);
  const shrink=await move('plan',start,start);
  assert.equal(data.items[first.id].endDay,undefined);
  assert.equal(data.items[first.id].endTime,'14:00');
  await shrink.undo();assert.deepEqual(data,before);
  data.items[first.id].endTime='09:00';
  await assert.rejects(move('plan',start,start),/结束时间/);
  assert.equal(data.items[first.id].endDay,'2026-12-30');
});
