import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {TodoPanel} from '../src/todos/panel.ts';
import {TodoService} from '../src/todos/service.ts';
import type {NativeTodo,TodoKernel,TodoSeed} from '../src/todos/types.ts';

const id=(n:number)=>'20261219183000-'+String(n).padStart(7,'0');
const box=id(3), rootId=id(4), work=id(5);
function fixture(seed:TodoSeed={},gate?:Promise<void>){
  const dom=new JSDOM('<!doctype html><body><button id="from">open</button></body>');
  const doc=dom.window.document;
  const trigger=doc.querySelector('button')!;
  trigger.focus();
  let data:unknown, listeners=0, reads=0, writes=0, closed=0, works=0;
  const rows:NativeTodo[]=[];
  const kernel:TodoKernel={
    async notebooks(){return [{id:box,title:'笔记本 A'},{id:id(6),title:'笔记本 B'}];},
    async createInbox(target){assert.equal(target,box);writes++;return {id:rootId,box,title:'待办收集箱'};},
    async document(){return null;},
    async list(q){
      reads++;
      return rows.filter(t=>q.ids?.includes(t.id)||q.scopes?.some(s=>s.id===t.rootId))
        .filter(t=>t.done===q.done).slice(0,q.limit);
    },
    async get(key){return rows.find(r=>r.id===key)??null;},
    async create(parentId,title){
      writes++;
      const item={id:id(rows.length+10),box,rootId,done:false,updated:'',title,
        ...parentId!==rootId && {parentId}};
      rows.push(item);
      return item;
    },
    async toggle(t,done){t.done=done;return t;},
  };
  const service=new TodoService({
    async loadData(){await gate;return structuredClone(data);},
    saveData(_,value){data=structuredClone(value);},
  },kernel,()=>rootId);
  const panel=new TodoPanel(service,{
    name:'test-plugin',doc,
    async works(){works++;return [{id:work,title:'实例工作区'}];},
    listen(){listeners++;return ()=>listeners--;},
    async openBlock(){},
  },seed,()=>closed++);
  const el=doc.querySelector('dialog')!;
  const input=el.querySelector<HTMLInputElement>('[data-title]')!;
  const query=(s:string)=>el.querySelector<HTMLElement>(s)!;
  const idle=async()=>{
    for(let i=0;i<30 && el.hasAttribute('aria-busy');i++) await new Promise(resolve=>setTimeout(resolve,0));
    assert.ok(!el.hasAttribute('aria-busy'));
  };
  const click=async(selector:string)=>{query(selector).click();await idle();};
  const add=async (text:string,choose=false)=>{
    input.value=text;
    input.dispatchEvent(new dom.window.Event('input'));
    if(choose) (query('[data-destination]') as HTMLSelectElement).value=box;
    await click('.to-submit');
  };
  return {dom,doc,trigger,panel,el,input,query,rows,service,idle,click,add,
    counts:()=>({reads,writes,works,listeners,closed})};
}

test('new inbox is opt-in, tasks are literal text, repeated submits cannot duplicate writes, and close releases listeners',async t=>{
  const f=fixture(); t.after(()=>f.dom.window.close());
  await f.idle();
  assert.deepEqual(f.counts(),{reads:0,writes:0,works:0,listeners:1,closed:0});
  await f.add('明天下午3点联系供应商');
  assert.equal(f.counts().writes,0);
  assert.match(f.query('[role=status]').textContent!,/选择/);
  (f.query('[data-destination]') as HTMLSelectElement).value=box;
  f.query('.to-submit').click();
  f.query('.to-submit').click();
  await f.idle();
  assert.equal(f.rows.length,1);
  assert.equal(f.rows[0].title,'联系供应商');
  assert.match(f.query('time').textContent!,/15:00/);
  await f.add('<img src=x onerror=alert(1)>');
  assert.equal(f.el.querySelector('img'),null);
  assert.match(f.query('[data-results]').textContent!,/<img/);
  assert.equal(f.counts().works,0);
  await f.click('[data-to=close]');
  assert.equal(f.counts().listeners,0);
  assert.equal(f.doc.querySelector('dialog'),null);
  assert.equal(f.doc.activeElement,f.trigger);
  assert.equal(f.counts().closed,1);
});

test('only explicit assignment removes a task from inbox; selecting text keeps its literal date and source',async t=>{
  const f=fixture({text:'今天讨论日期格式',blockId:id(80)});t.after(()=>f.dom.window.close());
  await f.idle();
  (f.query('[data-destination]') as HTMLSelectElement).value=box;
  await f.click('.to-submit');
  assert.equal(f.rows[0].title,'今天讨论日期格式');
  assert.equal((await f.service.read()).items[f.rows[0].id].source,id(80));
  await f.click('[data-to=edit]');
  assert.equal(f.counts().works,0);
  await f.click('[data-to=works]');
  (f.query('[name=work]') as HTMLSelectElement).value=work;
  await f.click('[data-edit] [type=submit]');
  assert.equal(f.el.querySelector('article'),null);
  await f.click('[data-tab=all]');
  assert.ok(f.el.querySelector('article'));
  await f.click('[data-to=toggle]');
  assert.equal(f.el.querySelector('article'),null);
  await f.click('[data-tab=done]');
  assert.equal(f.rows[0].done,true);
  await f.panel.dispose();
});

test('closing during load cannot reattach a panel or start a native query',async t=>{
  let resolve!:()=>void;
  const f=fixture({},new Promise<void>(r=>{resolve=r;}));t.after(()=>f.dom.window.close());
  await Promise.resolve();
  const close=f.panel.dispose();
  resolve();
  await close;
  assert.deepEqual(f.counts(),{reads:0,writes:0,works:0,listeners:0,closed:1});
  assert.equal(f.el.isConnected,false);
});


test('escaping collection settings refreshes immediately and revokes an expanded task',async t=>{
  const docId=id(101);
  const f=fixture({documentId:docId});t.after(()=>f.dom.window.close());
  await f.idle();
  f.service.kernel.document=async()=>({id:docId,box,title:'测试资料'});
  f.rows.push({id:id(102),rootId:docId,box,done:false,title:'外部待办',updated:''});
  await f.click('[data-to=settings]');
  await f.click('[data-to=current]');
  await f.click('[data-to=settings]');
  await f.click('[data-to=edit]');
  assert.ok(f.el.querySelector('[data-edit]'));
  await f.click('[data-to=settings]');
  await f.click('[data-to=remove]');
  f.el.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  await f.idle();
  assert.equal(f.el.querySelector('article'),null);
  assert.equal(f.el.querySelector('[data-edit]'),null);
  assert.equal(f.rows[0].done,false);
  await f.panel.dispose();
});

test('unconfirmed writes block repeated Enter and preserve the draft until explicit review',async t=>{
  const {UnconfirmedAppend}=await import('../src/todos/inbox-id.ts');
  const f=fixture();t.after(()=>f.dom.window.close());
  await f.idle();
  let attempts=0;
  f.service.kernel.create=async()=>{attempts++;throw new UnconfirmedAppend();};
  await f.add('准备材料',true);
  assert.equal(attempts,1);
  assert.equal(f.input.value,'准备材料');
  f.query('[data-add]').dispatchEvent(new f.dom.window.Event('submit',{bubbles:true,cancelable:true}));
  await f.idle();
  assert.equal(attempts,1);
  assert.equal(f.query('[data-uncertain]').hidden,false);
  await f.click('[data-to=checked]');
  await f.click('.to-submit');
  assert.equal(attempts,2);
  await f.panel.dispose();
});
