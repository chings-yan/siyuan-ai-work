import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {TodoPanel} from '../src/todos/panel.ts';
import {TodoService,type TodoMeta,type TodoState} from '../src/todos/service.ts';
import {alarmTime} from '../src/todos/timing.ts';
import {todayKey,dayOffset} from '../src/todos/date.ts';
import {within} from '../src/todos/projection.ts';
import {SiyuanTodoKernel} from '../src/todos/siyuan.ts';
import {sameNative,type NativeTodo} from '../src/todos/types.ts';

const id=(n:number)=>'20261219183000-'+String(n).padStart(7,'0');
const box=id(3),rootId=id(4),workId=id(5);
const today=todayKey(),future=dayOffset(2,today);
const tick=()=>new Promise<void>(resolve=>setTimeout(resolve,0));
async function board(t:TestContext,meta:Partial<TodoMeta>={},done=false,group=false,count=1){
  const dom=new JSDOM('<body><main></main></body>');
  const doc=dom.window.document,host=doc.querySelector('main')!;
  const kernel=new SiyuanTodoKernel(async()=>{throw Error('unexpected kernel call');});
  const rows:NativeTodo[]=[];
  const state:TodoState={schema:1,inbox:{id:rootId,box,title:'收集箱'},scopes:[],items:{}};
  for(let n=0;n<count;n++){
    const key=id(100+n);
    rows.push({id:key,title:'复查 <主题> '+n,box,rootId,updated:'01',done});
    state.items[key]={box,rootId,workId,...meta};
  }
  const info={reads:0,writes:0,toggles:0,verified:true,closed:0,completed:0};
  kernel.get=async key=>structuredClone(rows.find(r=>r.id===key)??null);
  kernel.list=async q=>structuredClone(rows.filter(r=>(q.ids?.includes(r.id)||within(q.scopes??[],r))&&
    (!q.cursor||r.id<q.cursor)&&(q.done===undefined||r.done===q.done)&&(!q.search||r.title.includes(q.search)))
    .reverse().slice(0,q.limit));
  kernel.scan=kernel.list;
  kernel.links=async ids=>rows.filter(r=>ids.includes(r.id));
  kernel.openChildren=async task=>rows.filter(r=>r.parentId===task.id&&!r.done).map(r=>r.id);
  kernel.toggle=async (task,value,strict)=>{
    const r=rows.find(r=>r.id===task.id)!;
    assert.ok(strict&&sameNative(task,r));
    info.toggles++;r.done=value;r.updated+='1';
    return {...r};
  };
  const api=new TodoService({
    async loadData(){info.reads++;return structuredClone(state);},
    saveData(_,raw){info.writes++;Object.assign(state,structuredClone(raw));},
  },kernel);
  api.captureCompletion=()=>async()=>{info.completed++;};
  const panel=new TodoPanel(api,{doc,host,name:'test-plugin',onSection(){},
    listen:()=>()=>{info.closed++;},works:async()=>[],openBlock:async()=>{},verifyGroupWork:async()=>info.verified},
    {layout:'board',view:'all',group:group?{name:'分组',works:new Map([[workId,'项目']])}:undefined},()=>{});
  t.after(async()=>{await panel.dispose();dom.window.close();});
  const get=(s:string)=>{const el=host.querySelector<HTMLElement>(s);assert.ok(el,s);return el;};
  async function idle(){
    for(let n=0;n<50&&host.querySelector('[aria-busy=true]');n++)await tick();
    assert.equal(host.querySelector('[aria-busy=true]'),null);
  }
  const click=async(s:string)=>{get(s).click();await idle();};
  const key=async(right=true,selector='[data-grip]')=>{
    get(selector).dispatchEvent(new dom.window.KeyboardEvent('keydown',{bubbles:true,altKey:true,key:right?'ArrowRight':'ArrowLeft'}));
    await tick();
  };
  await idle();
  return {state,rows,info,panel,api,host,get,click,idle,key,item:()=>state.items[rows[0].id]};
}

test('任务分区共用一次读取，任务只出现一次，切换列表再回来保留草稿',async t=>{
  const f=await board(t,{due:dayOffset(-1),deadline:''});
  assert.equal(f.info.reads,1);
  assert.equal(f.host.querySelectorAll('[data-lane]').length,3);
  assert.equal(f.host.querySelectorAll('article').length,1);
  assert.match(f.get('[data-lane=today] time').textContent!,/原计划/);
  assert.doesNotMatch(f.get('[data-lane=today] article').textContent!,/逾期/);
  assert.equal(f.get('[data-layout=plan]').textContent,'按计划日');
  assert.equal(f.panel.snapshot().layout,'board');
  await f.click('[data-to=new-task]');
  const input=f.get('[data-title]') as HTMLInputElement;
  input.value='明天读书';await f.click('[data-to=dismiss-add]');
  await f.click('[data-layout=list]');
  assert.equal(f.host.querySelector('[data-lane]'),null);
  assert.equal(f.panel.snapshot().layout,'list');
  assert.equal(f.get('[data-layout=list]').getAttribute('aria-pressed'),'true');
  assert.ok(!f.get('[data-main] nav').hidden);
  await f.click('[data-layout=board]');
  assert.equal(input.value,'明天读书');
  await f.click('.to-task');
  await f.key();
  assert.equal(f.info.writes,0);
  await f.click('[data-to=cancel]');
  f.get('[data-grip]').click();await tick();
  await f.click('[data-choice=cancel]');
  assert.equal(f.info.writes,0);
});

test('计划日拖到未来可取消或保存，保留时间段与截止，撤销时不覆盖备注',async t=>{
  const f=await board(t,{due:today+'T10:30',endTime:'11:45',deadline:future,reminder:'plan-15',note:'旧备注'});
  await f.key();
  assert.equal((f.get('[data-board-dialog] input') as HTMLInputElement).min,dayOffset(1));
  await f.click('[data-choice=cancel]');
  assert.equal(f.info.writes,0);
  await f.key();
  (f.get('[data-board-dialog] input') as HTMLInputElement).value=future;
  await f.click('[data-choice=save]');
  assert.equal(f.item().due,future+'T10:30');
  assert.equal(f.item().endTime,'11:45');assert.equal(f.item().deadline,future);
  f.item().note='新备注';
  await f.click('[data-to=undo-plan]');
  assert.equal(f.item().due,today+'T10:30');assert.equal(f.item().note,'新备注');
  assert.equal(f.item().reminder,'plan-15');
  assert.equal(f.info.toggles,0);
});

test('移除计划前明确确认提醒和重复，取消不改数据，撤销还原原始规则',async t=>{
  const f=await board(t,{due:today,deadline:'',reminder:'plan',repeat:'monthly',repeatDay:29,occurrence:5});
  const before=structuredClone(f.item());
  await f.key(false);
  assert.match(f.get('[data-board-dialog]').textContent!,/计划提醒和重复规则/);
  await f.click('[data-choice=cancel]');
  assert.deepEqual(f.item(),before);
  await f.key(false);await f.click('[data-choice=save]');
  assert.equal(f.item().due,undefined);assert.equal(f.item().reminder,undefined);assert.equal(f.item().repeat,undefined);
  await f.click('[data-to=undo-plan]');
  assert.deepEqual(f.item(),before);
});

test('完成重复卡片只推进一次，原生勾选与重复共用撤销入口',async t=>{
  const f=await board(t,{due:future,repeat:'daily'});
  await f.click('[data-status=all]');
  await f.key();await f.idle();
  assert.equal(f.info.completed,1);assert.equal(f.info.toggles,0);
  assert.equal(f.item().due,dayOffset(1,future));
  await f.click('[data-to=undo]');
  assert.equal(f.item().due,future);assert.equal(f.info.completed,1);
});

test('已完成拖到今天会重新打开，撤销同时恢复完成和原日期，不重复计入专注',async t=>{
  const f=await board(t,{due:future,deadline:''},true);
  await f.click('[data-status=all]');
  f.get('[data-grip]').click();await tick();
  await f.click('[data-choice=today]');
  assert.equal(f.rows[0].done,false);assert.equal(f.item().due,today);
  await f.click('[data-to=undo-plan]');
  assert.equal(f.rows[0].done,true);assert.equal(f.item().due,future);
  assert.equal(f.info.completed,0);
});

test('分组校验失败、计划被改、卸载日期弹窗均不写入',async t=>{
  const f=await board(t,{due:today,deadline:''},false,true);
  f.info.verified=false;await f.key(false);await f.idle();
  assert.equal(f.info.writes,0);
  f.info.verified=true;f.item().due=future;
  await f.key(false);await f.idle();
  assert.equal(f.info.writes,0);
  await f.key();
  assert.ok(f.get('[data-board-dialog]'));
  await f.panel.dispose();
  assert.equal(f.info.closed,1);
  assert.equal(f.info.writes,0);
  assert.equal(f.host.childElementCount,0);
});

test('分区按页读取，完成后切换其他分区不回到首屏',async t=>{
  const f=await board(t,{due:today,deadline:''},false,false,26);
  await f.click('[data-status=all]');
  assert.equal(f.host.querySelectorAll('[data-lane=today] article').length,12);
  await f.click('[data-lane=today] [data-step=next]');
  const key=f.get('[data-lane=today] article').dataset.id;
  assert.equal(key,id(113));
  await f.click('[data-lane=today] [data-to=toggle]');
  assert.equal(f.get('[data-lane=done] article').dataset.id,key);
  assert.equal(f.get('[data-lane=today] article').dataset.id,id(112));
  await f.click('[data-lane=today] [data-step=prev]');
  assert.equal(f.get('[data-lane=today] article').dataset.id,id(125));
});

test('新增的依赖不被旧撤销静默推迟',async t=>{
  const f=await board(t,{due:future,deadline:''},false,false,2);
  await f.key(false);await f.idle();
  const key=f.rows[1].id;
  assert.equal(f.state.items[key].due,today);
  const before=f.state.items[key];
  f.item().dependsOn=[key];f.item().due=dayOffset(1,today);
  await f.click('[data-to=undo-plan]');
  assert.match(f.get('[data-todo-notice]').textContent!,/依赖已变化/);
  assert.deepEqual(f.state.items[key],before);
  assert.equal(f.item().due,dayOffset(1,today));
});

test('前置任务改期先给出预览，取消不写，确认后整组撤销',async t=>{
  const f=await board(t,{due:today,deadline:''},false,false,2);
  const key=f.rows[1].id;
  f.item().dependsOn=[key];f.item().due=dayOffset(1,today);
  const before=structuredClone(f.state);
  const move=async()=>{
    await f.key(true,'[data-id="'+key+'"] [data-grip]');
    (f.get('[data-board-dialog] input') as HTMLInputElement).value=future;
    f.get('[data-choice=save]').click();
    await tick();
  };
  await move();
  await f.click('[data-review=cancel]');
  assert.equal(f.info.writes,0);
  assert.deepEqual(f.state,before);
  await move();
  await f.click('[data-review=save]');
  assert.equal(f.item().due,dayOffset(1,future));
  await f.click('[data-to=undo-plan]');
  assert.deepEqual(f.state,before);
});

test('已完成卡片使用特殊标记时拒绝可能破坏原标记的拖动',async t=>{
  const f=await board(t,{due:future},true);
  await f.click('[data-status=all]');
  f.rows[0].marker='!';
  await f.click('[data-to=reload]');
  f.get('[data-grip]').click();await tick();
  await f.click('[data-choice=today]');
  assert.match(f.get('[data-todo-notice]').textContent!,/自定义标记/);
  assert.equal(f.info.toggles,0);assert.equal(f.info.writes,0);
});


test('只设今晚截止的任务在待安排和今天共用一条记录，列表完成后回到分区可撤销',async t=>{
  const f=await board(t,{deadline:today+'T20:30'});
  await f.click('[data-status=all]');
  const key=f.rows[0].id;
  assert.equal(f.get('[data-lane=unscheduled] time').textContent,'今天截止 20:30');
  assert.equal(f.host.querySelectorAll('article').length,1);
  await f.click('[data-layout=list]');
  await f.click('[data-tab=today]');
  assert.equal(f.get('article').dataset.id,key);
  assert.equal(f.get('article time').textContent,'今天截止 20:30');
  await f.click('[data-to=toggle]');
  await f.click('[data-layout=board]');
  assert.equal(f.get('[data-lane=done] article').dataset.id,key);
  assert.equal(f.item().due,undefined);
  await f.click('[data-to=undo]');
  assert.equal(f.get('[data-lane=unscheduled] article').dataset.id,key);
  assert.equal(f.item().deadline,today+'T20:30');
  assert.equal(f.info.toggles,2);
});

test('计划在未来而今天截止时，未来分区和今天列表都显示计划时段与截止时间',async t=>{
  const f=await board(t,{due:future+'T09:30',endTime:'10:45',deadline:today+'T18:00'});
  assert.equal(f.get('[data-lane=later] time').textContent,'今天截止 18:00');
  assert.match(f.get('[data-lane=later] article').textContent!,/计划 .*09:30–10:45/);
  await f.click('[data-layout=list]');await f.click('[data-tab=today]');
  assert.equal(f.get('article time').textContent,'今天截止 18:00');
  assert.equal(f.host.querySelectorAll('article').length,1);
  await f.click('[data-tab=later]');
  assert.match(f.get('article time').textContent!,/计划 .*09:30–10:45/);
  assert.match(f.get('article').textContent!,/今天截止 18:00/);
  assert.equal(f.info.writes,0);
});

test('今天计划、逾期和已错过的单独计划含义不同，今天列表不显示错过的单独计划',async t=>{
  const f=await board(t,{due:today+'T09:00',endTime:'10:00',deadline:''},false,false,3);
  const first=f.rows[0].id,late=f.rows[1].id,past=f.rows[2].id;
  f.state.items[late].deadline=dayOffset(-1);
  f.state.items[past].due=dayOffset(-1)+'T13:00';delete f.state.items[past].endTime;
  await f.click('[data-layout=list]');await f.click('[data-tab=today]');
  assert.equal(f.get('[data-id="'+first+'"] time').textContent,'今天计划 09:00–10:00');
  assert.match(f.get('[data-id="'+late+'"] time.to-late').textContent!,/逾期/);
  assert.match(f.get('[data-id="'+late+'"]').textContent!,/今天计划 09:00–10:00/);
  assert.equal(f.host.querySelector('[data-id="'+past+'"]'),null);
});


test('月末重复任务在分区连点两次只推进一期，列表中撤销后恢复原截止提醒',async t=>{
  const f=await board(t,{due:'2028-01-31T09:00',endTime:'10:00',deadline:'2028-02-01T16:00',
    reminder:'deadline-15',repeat:'monthly'});
  const before=structuredClone(f.item());
  f.get('[data-to=toggle]').click();
  f.get('[data-to=toggle]').click();
  await f.idle();
  assert.equal(f.item().due,'2028-02-29T09:00');
  assert.equal(f.item().deadline,'2028-03-01T16:00');
  assert.equal(alarmTime(f.item()),Date.parse('2028-03-01T15:45'));
  assert.equal(f.info.completed,1);
  assert.equal(f.info.toggles,0);
  await f.click('[data-layout=list]');await f.click('[data-to=undo]');
  assert.equal(alarmTime(f.item()),Date.parse('2028-02-01T15:45'));
  assert.deepEqual(f.item(),before);
  assert.equal(f.rows.length,1);
});

test('计划分区按计划日分列，今天列表含截止和逾期且不把过去的单独计划算进来',async t=>{
  const f=await board(t,{deadline:''},false,false,5);
  const [a,b,c,d,e]=f.rows.map(r=>r.id);
  const m=f.state.items;
  m[a].deadline=today;
  m[b].due=dayOffset(-1);
  Object.assign(m[c],{due:future,deadline:today});
  m[d].due=today;
  m[e].deadline=dayOffset(-1);
  f.panel.refreshTasks();await new Promise(r=>setTimeout(r,540));await f.idle();
  assert.match(f.get('[data-layout=board]').textContent!,/计划分区/);
  assert.equal(f.get('[data-lane=today] strong').textContent,'今天及以前');
  assert.equal(f.host.querySelectorAll('[data-lane=today] article').length,2);
  assert.equal(f.host.querySelectorAll('[data-lane=unscheduled] article').length,2);
  assert.equal(f.host.querySelectorAll('[data-lane=later] article').length,1);
  await f.click('[data-layout=list]');
  assert.match(f.get('[data-tab=today]').title,/计划.*截止.*逾期/);
  await f.click('[data-tab=today]');
  assert.equal(f.host.querySelectorAll('article').length,4);
  assert.equal(f.info.writes,0);
});
