import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {TodoService,type TodoState} from '../src/todos/service.ts';
import type {NativeTodo,TodoKernel} from '../src/todos/types.ts';
import {bindDependencies} from '../src/todos/dependency-picker.ts';
import {ProjectGraph} from '../src/work/project-graph.ts';
import {graphPageSize} from '../src/work/project-graph-data.ts';

const id=(n:number)=>'20261229100000-'+String(n).padStart(7,'0');
const workId=id(8000),box=id(8001),rootId=id(8002);
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
function fixture(t:TestContext,n=3){
  const dom=new JSDOM('<section data-graph-host></section>',{pretendToBeVisual:true});
  const doc=dom.window.document,host=doc.querySelector('section')!;
  const state:TodoState={schema:1,scopes:[],items:{}};
  const rows=new Map<string,NativeTodo>();
  let observers=0,reads=0,writes=0,active=true;
  Object.assign(dom.window,{ResizeObserver:class{
    observe(){observers++;}
    disconnect(){observers--;}
  }});
  for(let i=1;i<=n+1;i++){
    const k=id(i);
    state.items[k]={workId:i>n?id(8003):workId,rootId,box,manual:true,due:'2026-12-12'};
    rows.set(k,{id:k,rootId,box,title:'任务 <b>'+i+'</b>',done:false,updated:'one'});
  }
  const list=(ids:readonly string[])=>ids.flatMap(key=>rows.get(key)??[]);
  const kernel:Partial<TodoKernel>={
    get:async k=>rows.get(k)??null,
    list:async q=>list(q.ids!),
    links:async ids=>list(ids),
    toggle:async (task,done)=>{
      const updated={...task,updated:task.updated+'1',done};
      rows.set(task.id,updated);return updated;
    }
  };
  const service=new TodoService({
    loadData:()=>{reads++;return structuredClone(state);},
    saveData:(_,s)=>{writes++;Object.assign(state,structuredClone(s));}
  },kernel as TodoKernel);
  const edits:unknown[]=[];
  const graph=new ProjectGraph(host,service,workId,()=>active,(key,day)=>edits.push([key,day]));
  t.after(()=>{graph.dispose();dom.window.close();assert.equal(observers,0);});
  const one=(s:string)=>{const el=host.querySelector<HTMLButtonElement>(s);assert.ok(el,s+' '+host.textContent);return el;};
  const click=(act:string)=>one('[data-graph-action="'+act+'"]').click();
  const inCard=(n:number,act:string)=>one('[data-graph-node="'+id(n)+'"] [data-graph-action="'+act+'"]').click();
  const pin=(n:number)=>inCard(n,'pin');
  const connect=async(a:number,b:number,kind='link')=>{
    pin(a);pin(b);one('[data-graph-kind="'+kind+'"]').click();await tick();
  };
  return {graph,host,one,click,pin,connect,inCard,edits,rows,service,state,hide:()=>{active=false;},
    get observers(){return observers;},get reads(){return reads;},get writes(){return writes;}};
}
test('关系图仅加载所在项目，编辑沿用原计划日，勾选、撤销与普通关联不会互相改写',async t=>{
  const f=fixture(t);await tick();
  assert.equal(f.host.querySelectorAll('[data-graph-node]').length,3);
  assert.equal(f.host.querySelector('b'),null);
  assert.match(f.one('[role=status]').textContent!,/普通关联或前置依赖/);
  assert.equal(f.reads,1);
  f.inCard(1,'edit');
  assert.deepEqual(f.edits,[[id(1),'2026-12-12']]);
  const original=structuredClone(f.state);
  await f.connect(1,2);
  assert.deepEqual(f.state.items[id(1)].related,[id(2)]);
  assert.equal(f.one('svg .sac-graph-link').getAttribute('d')?.includes('NaN'),false);
  f.inCard(2,'toggle');await tick();
  assert.equal(f.rows.get(id(2))?.done,true);
  f.click('undo');await tick();
  assert.equal(f.rows.get(id(2))?.done,false);
  assert.deepEqual(f.state.items[id(1)].related,[id(2)]);
  f.click('disconnect');await tick();
  assert.deepEqual(f.state,original);
  assert.equal(f.observers,1);
});
test('跨页选点仅保留一个起点，可定位另一页并解除，不额外挂载隐藏卡片',async t=>{
  const f=fixture(t,graphPageSize+1);await tick();
  assert.equal(f.host.querySelectorAll('[data-graph-node]').length,graphPageSize);
  f.pin(25);f.click('page-next');await tick();
  assert.equal(f.host.querySelectorAll('[data-graph-node]').length,1);
  f.pin(1);
  assert.match(f.one('dialog').textContent!,/25.*1/);
  f.one('[data-graph-kind=link]').click();await tick();
  assert.deepEqual(f.state.items[id(1)].related,[id(25)]);
  f.click('locate');await tick();
  assert.equal(f.host.ownerDocument.activeElement?.parentElement?.dataset.graphNode,id(25));
  f.click('disconnect');await tick();
  assert.equal(f.state.items[id(1)].related,undefined);
  assert.equal(f.writes,2);
});
test('依赖预览标出顺延与超期，可取消、确认、整组撤销，拒绝循环与过期提交',async t=>{
  const f=fixture(t);await tick();
  const original=structuredClone(f.state);
  await f.connect(1,2,'dependency');
  assert.equal(f.writes,0);
  assert.match(f.one('dialog').textContent!,/2026-12-13.*超过截止时间/);
  f.click('cancel');
  assert.equal(f.writes,0);
  await f.connect(1,2,'dependency');
  f.click('confirm');await tick();
  assert.equal(f.state.items[id(2)].due,'2026-12-13');
  assert.equal(f.writes,1);
  await f.connect(2,1,'dependency');
  assert.match(f.one('[role=status]').textContent!,/循环/);
  assert.equal(f.writes,1);
  f.click('undo');await tick();
  assert.deepEqual(f.state,original);
  await f.connect(1,2,'dependency');
  f.state.items[id(1)].due='2026-12-19';
  f.click('confirm');await tick();
  assert.equal(f.writes,2);
  assert.match(f.one('[role=status]').textContent!,/变化/);
});
test('隐藏或卸载后迟到的连线操作失效，关闭对话框且不留观察器',async t=>{
  const f=fixture(t);await tick();
  f.pin(1);f.pin(2);
  const old=f.one('[data-graph-kind=link]');
  old.click();f.hide();f.graph.dispose();
  await tick();old.click();await tick();
  assert.equal(f.writes,0);
  assert.equal(f.observers,0);
  assert.equal(f.host.childElementCount,0);
  assert.equal(f.host.onclick,null);
  assert.equal(f.host.onkeydown,null);
});
test('原有日历与任务编辑器的前置选项排除两个方向的普通关联',async t=>{
  const f=fixture(t,4);await tick();
  await f.connect(1,2);await f.connect(3,2);
  const form=f.host.ownerDocument.createElement('form');
  form.innerHTML='<select name="repeat"></select><div class="to-time-options"></div>';
  f.host.after(form);
  bindDependencies(form,f.service,f.rows.get(id(2))!,f.state.items[id(2)]);
  const options=form.querySelector('details')!;
  options.open=true;options.dispatchEvent(new form.ownerDocument.defaultView!.Event('toggle'));
  await tick();
  assert.deepEqual([...form.querySelectorAll<HTMLElement>('[data-predecessor]')].map(el=>el.dataset.predecessor),[id(4)]);
});
test('撤销重新打开前重新核对重复设置，不把新设的重复任务推进到明天',async t=>{
  const f=fixture(t);f.rows.get(id(1))!.done=true;await tick();
  f.inCard(1,'toggle');await tick();
  assert.equal(f.rows.get(id(1))!.done,false);
  f.state.items[id(1)].repeat='daily';
  f.click('undo');await tick();
  assert.match(f.one('[role=status]').textContent!,/变化/);
  assert.equal(f.state.items[id(1)].due,'2026-12-12');
  assert.equal(f.writes,0);
});
test('刷新到空项目清除选中的起点，立刻释放旧画布和观察器',async t=>{
  const f=fixture(t);await tick();
  f.pin(1);assert.match(f.one('[role=status]').textContent!,/已选/);
  f.state.items={};
  f.graph.refresh();await tick();
  assert.equal(f.host.querySelector('svg'),null);
  assert.equal(f.observers,0);
  assert.doesNotMatch(f.host.textContent!,/已选/);
});
test('跨页标题延迟返回时，来回翻页不重复写入旧关系行',async t=>{
  const f=fixture(t,34);
  f.state.items[id(34)].related=Array.from({length:10},(_,i)=>id(i+1));
  await tick();
  const list=f.service.kernel.list;
  let resume!:()=>void;
  const wait=new Promise<void>(resolve=>{resume=resolve;});
  let blocked=false;
  f.service.kernel.list=async q=>{
    if(!blocked){blocked=true;await wait;}
    return list(q);
  };
  f.click('edges-next');await tick();assert.equal(blocked,true);
  f.click('edges-prev');await tick();
  f.click('edges-next');await tick();
  resume();await tick();
  assert.equal(f.host.querySelectorAll('[data-graph-from]').length,2);
});
