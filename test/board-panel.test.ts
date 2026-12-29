import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {TodoPanel} from '../src/todos/panel.ts';
import {TodoService,type TodoMeta,type TodoState} from '../src/todos/service.ts';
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
  kernel.links=async ids=>rows.filter(r=>ids.includes(r.id));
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
  assert.equal(f.host.querySelectorAll('[data-lane]').length,4);
  assert.equal(f.host.querySelectorAll('article').length,1);
  assert.match(f.get('[data-lane=today] time').textContent!,/待改期/);
  assert.equal(f.panel.snapshot().layout,'board');
  const input=f.get('[data-title]') as HTMLInputElement;
  input.value='明天读书';
  await f.click('[data-layout=list]');
  assert.equal(f.host.querySelector('[data-lane]'),null);
  assert.equal(f.panel.snapshot().layout,'list');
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
  await f.key();await f.idle();
  assert.equal(f.info.completed,1);assert.equal(f.info.toggles,0);
  assert.equal(f.item().due,dayOffset(1,future));
  await f.click('[data-to=undo]');
  assert.equal(f.item().due,future);assert.equal(f.info.completed,1);
});

test('已完成拖到今天会重新打开，撤销同时恢复完成和原日期，不重复计入专注',async t=>{
  const f=await board(t,{due:future,deadline:''},true);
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
  f.rows[0].marker='!';
  await f.click('[data-to=reload]');
  f.get('[data-grip]').click();await tick();
  await f.click('[data-choice=today]');
  assert.match(f.get('[data-todo-notice]').textContent!,/自定义标记/);
  assert.equal(f.info.toggles,0);assert.equal(f.info.writes,0);
});
