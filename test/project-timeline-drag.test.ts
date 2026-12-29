import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {ProjectTimeline,timelineState,type TimelineWriteResult} from '../src/work/project-timeline.ts';
import {movePeriod} from '../src/work/project-timeline-drag.ts';
import type {WorkPeriod} from '../src/work/work-period.ts';
import type {TodoKernel} from '../src/todos/types.ts';
import type {TodoState} from '../src/todos/service.ts';

const id=(n:number)=>'20260101000000-'+String(n).padStart(7,'0');
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const period={start:'2026-12-29',end:'2027-01-02'};

test('拖动周期保留实际跨度及单边日期，调整两端不能反转日期，跨年和闰年也可调整',()=>{
  assert.deepEqual(movePeriod(period,undefined,'2026-12-31',2),{start:'2026-12-31',end:'2027-01-04'});
  assert.deepEqual(movePeriod({start:'2024-02-20',end:'2024-02-28'},undefined,'2024-02-28',1),{start:'2024-02-21',end:'2024-02-29'});
  assert.deepEqual(movePeriod({start:period.start},undefined,'2026-12-31',2),{start:'2026-12-31'});
  assert.deepEqual(movePeriod({end:period.end},undefined,'2027-01-01',-1),{end:'2027-01-01'});
  assert.deepEqual(movePeriod(undefined,undefined,'2027-01-01',0),{start:'2027-01-01'});
  assert.deepEqual(movePeriod(period,'start',period.end,1),{start:period.end,end:period.end});
  assert.equal(movePeriod(period,'start','2027-03-01',1),undefined);
  assert.equal(movePeriod(period,'end','2026-10-01',-1),undefined);
  assert.equal(movePeriod({start:'9999-12-27',end:'9999-12-31'},undefined,'9999-12-30',1),undefined);
});

async function setup(){
  const dom=new JSDOM('<div data-time-host></div>',{pretendToBeVisual:true});
  const win=dom.window,doc=win.document,host=doc.querySelector<HTMLElement>('[data-time-host]')!;
  const base={rootId:id(9),box:id(10),workId:id(1),manual:true};
  const state:TodoState={schema:1,scopes:[],items:{
    [id(2)]:{...base,due:period.start+'T10:30',endTime:'11:00',deadline:period.end},
    [id(3)]:{...base,due:period.end,deadline:'',dependsOn:[id(2)]},
    [id(4)]:{...base,due:'2026-12-30'},[id(5)]:base,
  }};
  const query=(selector:string)=>{const el=host.querySelector<HTMLElement>(selector);assert.ok(el,selector);return el;};
  let undo=0,reads=0,edits=0,periodEdits=0;
  let blocked:Promise<TimelineWriteResult>|undefined;
  const periods:WorkPeriod[]=[];
  const moves:string[][]=[];
  host.parentElement!.onclick=e=>{if((e.target as Element).closest('[data-page-action]'))periodEdits++;};
  const chart=new ProjectTimeline(host,[{id:id(1),title:'项目',goal:'',status:'active',period}],timelineState(),{
    source:{read:async()=>{reads++;return state;},kernel:{list:async({ids})=>ids!.map(key=>({
      id:key,rootId:base.rootId,box:base.box,title:'子任务',updated:'',done:key===id(4)
    }))} as TodoKernel},single:true,today:period.start,editable:true,current:()=>true,edit:()=>edits++,open:()=>{},
    moveTask:async(work,task,part,day,trigger)=>{
      assert.ok(chart.owns(trigger,work));
      assert.equal(task.native.id,task.id);assert.equal(task.meta,state.items[task.id]);
      moves.push([task.id,part,day]);if(blocked)return blocked;
      chart.refresh();
      return {message:'更新完成',undo:async()=>{undo++;chart.refresh();}};
    },
    movePeriod:async(work,next,trigger)=>{
      assert.ok(chart.owns(trigger,work.id));periods.push(next);
      chart.updatePeriod(work.id,next);
      return {message:'项目已调整',undo:async()=>{undo++;chart.updatePeriod(work.id,work.period);}};
    },
  });
  await tick();
  const viewport=query('.sac-time-window');
  Object.defineProperty(viewport,'clientWidth',{value:760});
  viewport.getBoundingClientRect=()=>new win.DOMRect(0,0,760,450);
  const fire=(element:HTMLElement,type:string,x:number,y=100,pointer=1)=>{
    const event=new win.MouseEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,detail:1});
    Object.defineProperty(event,'pointerId',{value:pointer});element.dispatchEvent(event);
  };
  const start=(selector:string,from:number)=>{
    const el=query(selector);
    el.closest<HTMLElement>('.sac-time-track')!.getBoundingClientRect=()=>new win.DOMRect(200,100,560,40);
    fire(el,'pointerdown',220+from*40);return el;
  };
  const drop=async(selector:string,from:number,to:number)=>{
    const el=start(selector,from);
    fire(el,'pointermove',220+to*40);fire(el,'pointerup',220+to*40);
    fire(el,'click',220+to*40);await tick();
  };
  return {win,doc,host,chart,query,fire,start,drop,periods,moves,
    count:()=>({undo,reads,edits,periodEdits}),
    block:(promise:Promise<TimelineWriteResult>)=>{blocked=promise;},
    dispose:()=>{chart.dispose();win.close();}};
}

test('项目移动和两端调整仅修改对应周期，可撤销，已展开的任务不重读',async t=>{
  const f=await setup();t.after(f.dispose);
  await f.drop('.sac-time-bar',3,5);
  await f.drop('[data-time-grip=start]',3,4);
  await f.drop('[data-time-grip=end]',7,8);
  assert.deepEqual(f.periods,[
    {start:'2026-12-31',end:'2027-01-04'},
    {start:'2027-01-01',end:'2027-01-04'},
    {start:'2027-01-01',end:'2027-01-05'},
  ]);
  f.query('[data-line=undo]').click();await tick();
  assert.ok(f.query('.sac-time-bar').title.includes('2027/1/4'));
  assert.deepEqual(f.count(),{reads:1,edits:0,periodEdits:0,undo:1});
  f.query('.sac-time-bar').click();assert.equal(f.count().periodEdits,1);
});

const marker='[data-time-id="'+id(2)+'"] [data-time-drag=plan]';
test('时间线区分计划日和截止日，未安排可拖动，已完成不能拖，编辑仍可用',async t=>{
  const f=await setup();t.after(f.dispose);
  assert.ok(f.query('.sac-time-linked svg path'));
  assert.ok(f.query('.sac-time-dep'));
  assert.equal(f.host.querySelector('[data-done] [data-time-drag]'),null);
  await f.drop(marker,1,2);
  assert.equal(f.query('.sac-time-feedback').textContent,'更新完成撤销');
  f.query('[data-line=undo]').click();await tick();
  assert.equal(f.host.querySelector('[data-line=undo]'),null);
  await f.drop('[data-time-drag=deadline]',5,6);
  await f.drop('[data-time-id="'+id(5)+'"] .sac-time-out',0,4);
  assert.deepEqual(f.moves,[[id(2),'plan','2026-12-30'],[id(2),'deadline','2027-01-03'],[id(5),'plan','2027-01-01']]);
  assert.equal(f.count().edits,0);
  f.query(marker).click();assert.equal(f.count().edits,1);assert.equal(f.count().undo,1);
});

test('取消手势与失效视图清理预览，离开区域、刷新及销毁后不提交',async t=>{
  const f=await setup();t.after(f.dispose);
  for(const action of ['escape','pointercancel','lostpointercapture','outside','refresh','dispose']){
    const el=f.start(marker,1);
    f.fire(el,'pointermove',300);
    assert.ok(f.query('.sac-time-preview').textContent?.includes('12/30'));
    if(action==='escape')f.doc.dispatchEvent(new f.win.KeyboardEvent('keydown',{key:'Escape'}));
    else if(action==='refresh')f.chart.refresh();
    else if(action==='dispose')f.chart.dispose();
    else if(action==='outside')f.fire(el,'pointerup',300,500);
    else f.fire(el,action,300);
    f.fire(el,'pointerup',300);await tick();
    assert.equal(f.host.querySelector('.sac-time-ghost,[data-time-hover],.sac-time-preview'),null);
    assert.equal(f.moves.length,0);
  }
});

test('保存中忽略重复手势，写入错误用行内提示，迟到的结果不会覆盖新页面',async t=>{
  const f=await setup();t.after(f.dispose);
  let reject!:(reason:Error)=>void;
  f.block(new Promise((_,no)=>{reject=no;}));
  await f.drop(marker,1,2);await f.drop(marker,1,3);
  assert.equal(f.moves.length,1);
  reject(Error('数据已变化，请刷新。'));await tick();
  assert.equal(f.query('.sac-time-feedback').textContent,'数据已变化，请刷新。');
  let finish!:(v:TimelineWriteResult)=>void;
  f.block(new Promise(resolve=>{finish=resolve;}));
  await f.drop(marker,1,2);f.chart.dispose();f.host.textContent='新页面';
  finish({message:'旧结果'});await tick();
  assert.equal(f.host.textContent,'新页面');
});
