import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {TodoPanel} from '../src/todos/panel.ts';
import {TodoService} from '../src/todos/service.ts';
import {TODO_CSS} from '../src/todos/styles.ts';
import {DAILY_CSS} from '../src/todos/daily-panel.ts';
import {EXTRACT_CSS} from '../src/todos/extract-panel.ts';
import type {NativeTodo,TodoKernel,TodoSeed} from '../src/todos/types.ts';

const id=(n:number)=>'20261219183000-'+String(n).padStart(7,'0');
const box=id(3), rootId=id(4), work=id(5);
type PanelOptions=Pick<ConstructorParameters<typeof TodoPanel>[1],'tools'|'works'>;
function fixture(seed:TodoSeed={},gate?:Promise<void>,overrides:Partial<PanelOptions>={}){
  const dom=new JSDOM('<!doctype html><body><button id="from">open</button></body>');
  const doc=dom.window.document;
  const trigger=doc.querySelector('button')!;
  trigger.focus();
  let data:unknown, listeners=0, reads=0, writes=0, closed=0, works=0;
  const rows:NativeTodo[]=[],opened:string[]=[];
  const kernel:TodoKernel={
    async notebooks(){return [{id:box,title:'笔记本 A'},{id:id(6),title:'笔记本 B'}];},
    async createInbox(target){assert.equal(target,box);writes++;return {id:rootId,box,title:'收集箱'};},
    async document(){return null;},
    async list(q){
      reads++;
      return rows.filter(t=>q.ids?.includes(t.id)||q.scopes?.some(s=>s.id===t.rootId))
        .filter(t=>t.done===q.done && (!q.search || t.title.includes(q.search))).slice(0,q.limit);
    },
    async get(key){return rows.find(r=>r.id===key)??null;},
    async create(parentId,title){
      writes++;
      const item={id:id(rows.length+10),box,rootId,done:false,updated:'',title,
        ...parentId!==rootId && {parentId}};
      rows.push(item);
      return item;
    },
    async toggle(t,done){const row=rows.find(r=>r.id===t.id)!;row.done=done;return row;},
  };
  const service=new TodoService({
    async loadData(){await gate;return structuredClone(data);},
    saveData(_,value){data=structuredClone(value);},
  },kernel,()=>rootId);
  const returns:(boolean|undefined)[][]=[];
  const panel=new TodoPanel(service,{
    name:'test-plugin',doc,
    async works(){works++;return [{id:work,title:'实例工作区'}];},
    listen(){listeners++;return ()=>listeners--;},
    async openBlock(target){opened.push(target);},
    ...overrides,
  },seed,(...args)=>{returns.push(args);closed++;});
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
  return {dom,doc,trigger,panel,el,input,query,rows,service,idle,click,add,opened,returns,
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

test('待办、AI 写入及每日提醒共用思源主题颜色',()=>{
  const styles=[TODO_CSS,DAILY_CSS,EXTRACT_CSS].join('\n');
  assert.doesNotMatch(styles, /#[\da-f]{3,8}\b|(?:rgb|hsl)a?\(|\b(?:white|black|blue)\s*[;})]/i);
  assert.match(TODO_CSS,/--to-accent:var\(--b3-theme-primary/);
  for(const sheet of [TODO_CSS,DAILY_CSS,EXTRACT_CSS])assert.ok(sheet.includes('var(--to-accent)'));
});

test('视图标题随筛选切换，只有完整列表显示数量，翻页不会误报总数',async t=>{
  const f=fixture();t.after(()=>f.dom.window.close());
  await f.idle();
  const count=()=>f.query('[data-view-count]').textContent;
  assert.equal(f.query('[data-view-title]').textContent,'收集箱');
  assert.equal(count(),'0');
  await f.add('整理访谈',true);
  assert.equal(count(),'1');
  const rows=[...f.rows,{...f.rows[0],id:id(321),title:'草拟提纲'}];
  f.service.page=async(_state,_view,_work,cursor)=>cursor?{rows:rows.slice(1)}:{rows:rows.slice(0,1),next:rows[0].id};
  await f.click('[data-tab=all]');
  assert.equal(f.query('[data-view-title]').textContent,'未完成');
  assert.equal(f.query('[data-tab=all]').getAttribute('aria-pressed'),'true');
  assert.equal(count(),'');
  await f.click('[data-to=next]');
  assert.match(f.query('article').textContent!,/草拟提纲/);
  assert.equal(count(),'');
  await f.panel.dispose();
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


test('搜索按回车提交，保留新增草稿并支持跨标签找回和一键回到选区来源', async t=>{
  const f=fixture({blockId:id(77),text:'合同复核'});t.after(()=>f.dom.window.close());
  await f.idle();
  await f.add('合同复核',true);
  await f.add('联系客户');
  f.input.value='明天收款';
  const reads=f.counts().reads;
  const key=(key:string,ctrlKey=false)=>f.el.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key,ctrlKey,bubbles:true,cancelable:true}));
  key('f',true);
  await f.idle();
  const search=f.query('[data-query]') as HTMLInputElement;
  assert.equal(f.doc.activeElement,search);
  assert.equal(f.query('[data-add]').hidden,true);
  search.value=' 合同 ';
  search.dispatchEvent(new f.dom.window.Event('input'));
  assert.equal(f.counts().reads,reads);
  await f.click('[data-search] [type=submit]');
  assert.equal(f.el.querySelectorAll('article').length,1);
  assert.match(f.query('article').textContent!,/合同复核/);
  await f.click('[data-tab=done]');
  assert.match(f.query('[data-results]').textContent!,/没有匹配/);
  await f.click('[data-tab=all]');
  assert.equal(f.el.querySelectorAll('article').length,1);
  key('Escape');
  await f.idle();
  assert.equal(f.doc.activeElement,f.input);
  assert.equal(f.input.value,'明天收款');
  assert.equal(f.el.querySelectorAll('article').length,2);
  assert.equal(f.counts().works,0);
  assert.equal(f.rows.length,2);
  await f.click('[data-to=search]');
  assert.equal(search.value,'');
  f.query('[data-to=source]').click();
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(f.el.isConnected,false);
  assert.deepEqual(f.opened,[id(77)]);
  assert.equal(f.counts().listeners,0);
});

test('查找不会丢弃正在编辑的内容，搜索结果也能添加子任务',async t=>{
  const f=fixture();t.after(()=>f.dom.window.close());
  await f.idle();
  await f.add('合同复核',true);
  await f.click('[data-to=edit]');
  const date=f.query('[name=day]') as HTMLInputElement;
  date.value='2030-01-01';
  await f.click('[data-to=search]');
  assert.equal(date.isConnected,true);
  assert.equal(date.value,'2030-01-01');
  assert.equal(f.query('[data-search]').hidden,true);
  await f.click('[data-to=cancel]');
  await f.click('[data-to=search]');
  (f.query('[data-query]') as HTMLInputElement).value='合同';
  await f.click('[data-search] [type=submit]');
  await f.click('[data-to=edit]');
  await f.click('[data-to=child]');
  assert.equal(f.query('[data-add]').hidden,false);
  assert.equal(f.doc.activeElement,f.input);
  await f.add('找法务');
  assert.equal(f.rows[1].parentId,f.rows[0].id);
  await f.panel.dispose();
});

test('搜索请求未返回时按 Esc 仍回到新增草稿，输入法组合中的 Esc 不会退出',async t=>{
  const f=fixture();t.after(()=>f.dom.window.close());
  await f.idle();
  await f.add('合同复核',true);
  f.input.value='稍后再写';
  await f.click('[data-to=search]');
  const query=f.query('[data-query]') as HTMLInputElement;
  const escape=(isComposing=false)=>query.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Escape',isComposing,bubbles:true,cancelable:true}));
  escape(true);
  await f.idle();
  assert.equal(f.query('[data-search]').hidden,false);
  const list=f.service.kernel.list;
  let release!:()=>void;
  const gate=new Promise<void>(r=>{release=r;});
  f.service.kernel.list=async q=>{await gate;return list(q);};
  query.value='不匹配';
  f.query('[data-search] [type=submit]').click();
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(f.el.hasAttribute('aria-busy'),true);
  escape();
  release();
  await f.idle();
  assert.equal(f.el.isConnected,true);
  assert.equal(f.doc.activeElement,f.input);
  assert.equal(f.input.value,'稍后再写');
  assert.equal(f.el.querySelectorAll('article').length,1);
  await f.panel.dispose();
});

test('日程单日创建、重要筛选、完成撤销和编辑改期共用一条原生任务',async t=>{
  const f=fixture();t.after(()=>f.dom.window.close());
  await f.idle();
  assert.equal(f.el.querySelectorAll('[data-main] nav [data-tab]').length,5);
  assert.ok(f.el.querySelector('[data-tools] nav [data-to=daily]'));
  await f.click('[data-tab=later]');
  assert.equal(f.el.querySelectorAll('[data-to=day]').length,7);
  const first=f.query('[data-to=day]').dataset.date!;
  await f.click('[data-to=day]');
  await f.add('整理实验',true);
  assert.equal((await f.service.read()).items[f.rows[0].id].due,first);
  assert.equal(f.query('[data-tab=later]').getAttribute('aria-pressed'),'true');
  assert.ok(f.el.querySelector("article"),f.el.textContent?.slice(-330));
  await f.click('[data-to=toggle]');
  assert.equal(f.rows[0].done,true);
  await f.click('[data-to=undo]');
  assert.equal(f.rows[0].done,false);
  await f.click('[data-to=filter]');
  await f.click('[data-flag]');
  assert.equal(f.el.querySelector('article'),null);
  await f.click('[data-to=reset-filter]');
  await f.click('[data-to=edit]');
  await f.click('[data-to=due-today]');
  await f.click('[data-edit] [type=submit]');
  await f.click('[data-tab=today]');
  assert.match(f.query('article').textContent!,/整理实验/);
  assert.equal(f.rows.length,1);
  await f.panel.dispose();
});

test('列表刷新保留键盘焦点，退出编辑返回原待办',async t=>{
  const f=fixture();t.after(()=>f.dom.window.close());
  await f.idle();
  const activate=async(selector:string)=>{
    f.query(selector).focus();
    await f.click(selector);
    assert.equal(f.doc.activeElement,f.query(selector),selector);
  };
  const plan=f.query('[data-tab=later]');
  await activate('[data-tab=later]');
  await activate('[data-to=week-next]');
  f.query('[data-to=week-prev]').focus();
  await f.click('[data-to=week-prev]');
  assert.equal(f.doc.activeElement,f.query('[data-to=day]'));
  await activate('[data-to=day]');
  await f.click('[data-to=filter]');
  await activate('[data-flag]');
  await activate('[data-flag]');
  assert.equal(f.query('[data-tab=later]'),plan);
  await f.add('约定时间',true);
  await f.click('[data-to=edit]');
  const day=f.query('[name=day]');
  day.focus();
  day.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(f.doc.activeElement,f.query('[data-to=edit]'));
  assert.equal(f.el.querySelector('[data-edit]'),null);
  await f.panel.dispose();
});

const assign=(f:ReturnType<typeof fixture>,value:string)=>{
  const field=f.query('[data-add-work]') as HTMLSelectElement;
  assert.equal(field.hidden,false);
  field.value=value;
  assert.equal(field.value,value);
  field.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
};

test('首页给出工作区名称时，新建栏可直接指定归属，未分配仍保留在收集箱',async t=>{
  const f=fixture({view:'all',workNames:new Map([[work,'实例工作区']])});
  t.after(()=>f.dom.window.close());await f.idle();
  assert.equal(f.query('[data-view-title]').textContent,'未完成');
  assert.equal((f.query('[data-add-work]') as HTMLSelectElement).value,'');
  assert.match(f.query('[data-add-work]').textContent!,/未分配.*实例工作区/);
  await f.add('独立待办',true);
  assert.equal(f.counts().works,0);
  assert.match(f.query('[data-add]').textContent!,/写入思源文档「收集箱」/);
  assign(f,work);
  await f.click('[data-tab=inbox]');
  await f.add('联系用户');
  assert.equal((await f.service.read()).items[f.rows[1].id].workId,work);
  assert.equal(f.rows[1].rootId,rootId);
  assert.equal(f.query('[data-view-title]').textContent,'未完成');
  assert.match(f.query('[data-results]').textContent!,/联系用户.*实例工作区/s);
  assert.equal(f.counts().works,1,'只复核提交的工作区');
  await f.click('[data-tab=inbox]');
  assert.equal(f.el.querySelectorAll('article').length,1);
  assert.match(f.query('article').textContent!,/独立待办/);
  assert.equal((f.query('[data-add-work]') as HTMLSelectElement).value,work,'切换筛选不改变已选归属');
  await f.panel.dispose();
});

test('工作区入口默认选中该工作区，指定未分配后仍写入独立收集箱，筛选不会改变草稿归属',async t=>{
  const f=fixture({workId:work});t.after(()=>f.dom.window.close());
  await f.idle();
  assert.match(f.query('[data-to=assign]').textContent!,/实例工作区/);
  assert.equal(f.counts().works,1);
  await f.add('跟进需求',true);
  assert.equal((await f.service.read()).items[f.rows[0].id].workId,work);
  await f.click('[data-to=assign]');
  assign(f,'');
  await f.click('[data-tab=done]');
  await f.add('随手记');
  assert.equal((await f.service.read()).items[f.rows[1].id]?.workId,undefined);
  assert.match(f.query('[data-results]').textContent!,/随手记/);
  assert.equal(f.query('[data-view-title]').textContent,'收集箱');
  await f.click('[data-to=work]');
  assert.equal((f.query('[data-add-work]') as HTMLSelectElement).value,'');
  await f.panel.dispose();
});

test('从全局按需读取归属目录，新增子任务继承父待办归属与位置，完成后保留原草稿选项',async t=>{
  const f=fixture();t.after(()=>f.dom.window.close());await f.idle();
  assert.equal(f.counts().works,0);
  await f.click('[data-to=assign]');
  assert.equal(f.counts().works,1);
  assign(f,work);
  await f.add('核对文档',true);
  assign(f,'');
  await f.click('[data-to=edit]');
  await f.click('[data-to=child]');
  assert.match(f.query('[data-assignment]').textContent!,/父任务.*实例工作区/);
  assert.ok(f.query('[data-assign-controls]').hidden);
  await f.add('收集材料');
  const state=await f.service.read();
  assert.equal(state.items[f.rows[1].id].workId,work);
  assert.equal(f.rows[1].parentId,f.rows[0].id);
  assert.equal((f.query('[data-add-work]') as HTMLSelectElement).value,'');
  await f.panel.dispose();
});

test('工作区已失效时，不静默改为未分配或写入，保留草稿可重新选择',async t=>{
  const missing=id(88),f=fixture({workNames:new Map([[missing,'<img src=x>']])});
  t.after(()=>f.dom.window.close());await f.idle();
  assign(f,missing);
  await f.add('保留草稿',true);
  assert.equal(f.counts().writes,0);
  assert.equal(f.input.value,'保留草稿');
  assert.equal(f.el.querySelector('img'),null);
  assert.match(f.query('[data-todo-notice]').textContent!,/工作区.*重新选择/);
  await f.click('[data-to=assign]');
  assign(f,'');
  await f.click('.to-submit');
  assert.equal(f.rows.length,1);
  await f.panel.dispose();
});

test('新建任务清除不兼容的来源和重要筛选，分页外的新待办提供原文入口',async t=>{
  const f=fixture();t.after(()=>f.dom.window.close());await f.idle();
  await f.click('[data-to=filter]');await f.click('[data-flag]');
  const src=f.query('[data-origin]') as HTMLSelectElement;
  src.value='manual';src.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  await f.idle();
  await f.add('未标为重要',true);
  assert.equal(src.value,'');
  assert.equal((f.query('[data-flag]') as HTMLInputElement).checked,false);
  assert.match(f.query('[data-results]').textContent!,/未标为重要/);
  f.service.page=async()=>({rows:[f.rows[0]],next:f.rows[0].id});
  await f.add('未在首页的新待办');
  assert.match(f.query('[data-todo-notice]').textContent!,/未在首页的新待办/);
  await f.click('[data-to=open-added]');
  assert.deepEqual(f.opened,[f.rows[1].id]);
});

test('首页快速新建不读取任务列表或监听事件，确认写入后自动关闭，取消不通知新增',async t=>{
  const f=fixture({compose:true,workNames:new Map([[work,'实例工作区']])});t.after(()=>f.dom.window.close());
  await f.idle();
  assert.equal(f.el.getAttribute('aria-label'),'新建任务');
  assert.equal(f.query('.to-submit').textContent,'添加');
  assert.equal(f.el.querySelector('[data-results],[data-search],[data-tools],[data-tab]'),null);
  assert.equal(f.doc.activeElement,f.input);
  assign(f,work);
  await f.add('明天回访');
  assert.match(f.query('[data-todo-notice]').textContent!,/选择/);
  assert.equal(f.el.isConnected,true);
  await f.add('明天回访',true);
  assert.equal((await f.service.read()).items[f.rows[0].id].workId,work);
  assert.equal(f.el.isConnected,false);
  assert.equal(f.counts().reads,0);
  assert.equal(f.counts().listeners,0);
  assert.deepEqual(f.returns,[[true]]);
  const cancel=fixture({compose:true});t.after(()=>cancel.dom.window.close());await cancel.idle();
  await cancel.click('[data-to=close]');
  assert.deepEqual(cancel.returns,[[]]);
  assert.equal(cancel.counts().writes,0);
});

test('首页快速新建附加信息未保存时保留提示，避免再次提交同一任务',async t=>{
  const f=fixture({compose:true});t.after(()=>f.dom.window.close());await f.idle();
  f.service.update=async()=>{throw Error('模拟拒绝');};
  await f.add('明天联系作者',true);
  assert.equal(f.el.isConnected,true);
  assert.match(f.query('[data-todo-notice]').textContent!,/附加信息未保存/);
  await f.click('.to-submit');
  assert.equal(f.rows.length,1);
  await f.click('[data-to=close]');
  assert.deepEqual(f.returns,[[true]]);
});


test('读取归属失败时保留草稿，只有明确改为未分配后才写入收集箱',async t=>{
  const f=fixture({workId:work},undefined,{async works(){throw Error('读取出错');}});
  t.after(()=>f.dom.window.close());await f.idle();
  await f.add('稍后分配',true);
  assert.equal(f.counts().writes,0);
  await f.click('[data-to=assign]');
  assert.match(f.query('[data-todo-notice]').textContent!,/暂时无法读取工作区/);
  assert.equal(f.input.value,'稍后分配');
  await f.click('[data-to=unassign]');
  await f.click('.to-submit');
  assert.equal((await f.service.read()).items[f.rows[0].id]?.workId,undefined);
  assert.match(f.query('[data-results]').textContent!,/稍后分配/);
  await f.panel.dispose();
});

test('AI 提取预览不会通知新增，确认保存后关闭才通知首页',async t=>{
  const tools={assistant:()=>({
    catalog:async()=>[{kind:'api',key:'test',label:'测试模型'}],
    extract:async()=>[{title:'回访客户'}],
  })} as unknown as PanelOptions['tools'];
  const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
  for(const save of [false,true]){
    const f=fixture({documentId:rootId,draft:'明天回访客户'},undefined,{tools});
    t.after(()=>f.dom.window.close());await f.idle();await f.click('[data-to=tools]');
    const change=(field:string,value:string)=>{
      const target=f.query(field) as HTMLSelectElement;
      target.value=value;
      target.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
    };
    change('[data-kind]','api');await tick();
    await f.click('[data-generate]');await tick();
    assert.ok(f.query('[data-choose]'));
    if(save){
      change('[data-notebook]',box);await f.click('[data-choose]');
      await f.click('[data-save]');await tick();
      assert.equal(f.rows.length,1);
    }
    assert.equal(f.returns.length,0);
    await f.click('[data-to=close]');
    assert.deepEqual(f.returns,save?[[true]]:[[]]);
  }
});

test('从日历添加时沿用选定日期，输入明确日期可覆盖，非法日期不写入',async t=>{
  for(const [day,raw,expected] of [['2032-02-29','阅读','2032-02-29'],['2032-02-29','2032-03-01 阅读','2032-03-01'],['2031-02-29','阅读',undefined]] as const){
    const f=fixture({compose:true,dueDay:day});t.after(()=>f.dom.window.close());await f.idle();
    await f.add(raw,true);
    assert.equal((await f.service.read()).items[f.rows[0].id]?.due,expected);
    assert.equal(f.rows[0].title,'阅读');
    assert.equal(f.counts().closed,1);
  }
});

test('新建任务可直接安排时间，列表和编辑器保留时间段，全天和取消日期会一起清除时间',async t=>{
  const f=fixture();t.after(()=>f.dom.window.close());await f.idle();
  const field=(s:string)=>f.query(s) as HTMLInputElement;
  f.input.value='2030-01-10 09:00 一起读书';
  await f.click('[data-to=schedule]');
  assert.equal(field('[data-add] [name=day]').value,'2030-01-10');
  assert.equal(field('[data-add] [name=clock]').value,'09:00');
  field('[data-add] [name=endTime]').value='10:30';
  field('[data-destination]').value=box;
  await f.click('.to-submit');
  const item=async()=>(await f.service.read()).items[f.rows[0].id];
  assert.equal(f.rows[0].title,'一起读书');
  assert.equal((await item()).endTime,'10:30');
  assert.match(f.query('time').textContent!,/09:00–10:30/);
  assert.equal(f.el.querySelector('[data-add] [name=day]'),null);
  await f.click('[data-to=edit]');
  assert.equal(field('[data-edit] [name=endTime]').value,'10:30');
  field('[name=day]').value='2030-01-11';
  field('[name=endTime]').value='00:00';
  await f.click('[data-edit] [type=submit]');
  assert.equal((await item()).due,'2030-01-11T09:00');
  assert.match(f.query('time').textContent!,/09:00–24:00/);
  await f.click('[data-to=edit]');
  assert.equal(field('[name=endTime]').value,'00:00');
  await f.click('[data-to=due-clear]');
  for(const fieldName of ['day','clock','endTime'])assert.equal(field('[name='+fieldName+']').value,'');
  await f.click('[data-edit] [type=submit]');
  assert.equal(await item(),undefined);
  await f.panel.dispose();
});

test('快捷添加处理时间冲突，不会在报错时写入原生块或丢掉已选时间',async t=>{
  const f=fixture({compose:true,dueDay:'2032-02-29'});t.after(()=>f.dom.window.close());await f.idle();
  const field=(s:string)=>f.query(s) as HTMLInputElement;
  assert.equal(f.query('[data-add-schedule]').hidden,false);
  assert.equal(field('[name=day]').value,'2032-02-29');
  const clock=field('[name=clock]');
  clock.value='13:30';
  clock.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  field('[name=endTime]').value='13:00';
  await f.add('会前讨论',true);
  assert.equal(f.counts().writes,0);
  assert.match(f.query('[data-todo-notice]').textContent!,/结束时间/);
  assert.equal(f.input.value,'会前讨论');
  field('[name=endTime]').value='14:30';
  await f.click('.to-submit');
  assert.deepEqual((await f.service.read()).items[f.rows[0].id],{rootId,box,due:'2032-02-29T13:30',endTime:'14:30'});
  assert.equal(f.counts().closed,1);
});

test('时间选择可撤销，关闭后不提交隐藏时间和过期草稿',async t=>{
  const f=fixture();t.after(()=>f.dom.window.close());await f.idle();
  await f.click('[data-to=schedule]');
  (f.query('[name=clock]') as HTMLInputElement).value='16:00';
  await f.click('[data-to=schedule]');
  await f.add('2031-04-02 交换意见',true);
  assert.equal((await f.service.read()).items[f.rows[0].id].due,'2031-04-02');
  await f.panel.dispose();
});

test('首页展示任务名称、日期、起止时间、星标和备注，可仅填名称或写入带备注的任务',async t=>{
  for(const full of [false,true]){
    const f=fixture({compose:true});t.after(()=>f.dom.window.close());await f.idle();
    const field=(name:string)=>f.query('[data-add] [name='+name+']') as HTMLInputElement;
    assert.equal(f.input.getAttribute('aria-label'),'任务名称');
    for(const name of ['day','clock','endTime','important','note'])assert.equal(field(name).closest('[hidden]'),null);
    assert.equal(field('day').value,'');
    assert.equal(f.query('[data-location]').hidden,false);
    if(full){
      field('important').click();
      field('note').value='  准备两页材料  ';
      field('day').value='2030-01-02';
      field('clock').value='08:00';field('endTime').value='09:10';
    }
    await f.add('会议',true);
    const meta=(await f.service.read()).items[f.rows[0].id];
    assert.deepEqual(meta,full?{rootId,box,note:'准备两页材料',important:true,due:'2030-01-02T08:00',endTime:'09:10'}:undefined);
    assert.equal(f.rows[0].title,'会议');
    assert.equal(f.counts().reads,0);assert.equal(f.counts().listeners,0);
  }
});

test('快录手动星标覆盖标题识别，备注仅在列表摘要和编辑中可见，保存后不污染下一条',async t=>{
  const f=fixture();t.after(()=>f.dom.window.close());await f.idle();
  const flag=f.query('[data-add] [name=important]') as HTMLInputElement;
  f.input.value='!2031-11-04 09:00 写新报告';f.input.dispatchEvent(new f.dom.window.Event('input'));
  assert.equal(flag.checked,true);flag.click();
  await f.click('[data-to=schedule]');
  const note='</textarea><img src=x>\n第二行';
  (f.query('[data-add] [name=note]') as HTMLTextAreaElement).value=note;
  await f.add(f.input.value,true);
  const current=async()=>(await f.service.read()).items[f.rows[0].id];
  assert.deepEqual(await current(),{rootId,box,note,due:'2031-11-04T09:00'});
  assert.match(f.query('[data-item-note]').textContent!,/第二行/);
  assert.equal(f.panel.canLeave(),true);
  assert.equal(flag.checked,false);
  await f.click('[data-to=edit]');
  const editor=f.query('[data-edit] [name=note]') as HTMLTextAreaElement;
  assert.equal(editor.value,note);
  assert.equal(f.el.querySelector('img'),null);
  editor.value='';await f.click('[data-edit] [type=submit]');
  assert.equal((await current()).note,undefined);
  await f.add('独立任务');
  assert.equal((await f.service.read()).items[f.rows[1].id],undefined);
  await f.panel.dispose();
});

test('详情中的日期快捷键优先于名称解析，清除日期后重新输入标题不会恢复旧时间',async t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date(2032,1,28,14)});
  const f=fixture({compose:true});t.after(()=>f.dom.window.close());await f.idle();
  const field=(name:string)=>f.query('[data-add] [name='+name+']') as HTMLInputElement;
  f.input.value='!2031-11-04 09:00 会议';
  f.input.dispatchEvent(new f.dom.window.Event('input'));
  await f.click('[data-to=due-today]');
  assert.equal(field('day').value,'2032-02-28');
  await f.click('[data-to=due-tomorrow]');
  assert.equal(field('day').value,'2032-02-29');
  assert.equal(field('clock').value,'09:00');
  field('endTime').value='10:00';
  await f.click('[data-to=due-clear]');
  for(const fieldName of ['day','clock','endTime'])assert.equal(field(fieldName).value,'');
  field('important').click();
  assert.doesNotMatch(f.query('[data-preview]').textContent!,/重要|2031/);
  await f.add('!2031-11-04 09:00 复盘会议',true);
  assert.equal((await f.service.read()).items[f.rows[0].id],undefined);
  assert.equal(f.rows[0].title,'复盘会议');
});

test('任务改归属前只复查所选工作区，已删除时保留收集箱记录和编辑内容',async t=>{
  const f=fixture({text:'校对摘要'},undefined,{works:async key=>key?[]:[{id:work,title:'临时工作区'}]});
  t.after(()=>f.dom.window.close());
  await f.idle();
  (f.query('[data-destination]') as HTMLSelectElement).value=box;
  await f.click('.to-submit');await f.click('[data-to=edit]');await f.click('[data-to=works]');
  (f.query('[name=work]') as HTMLSelectElement).value=work;
  const note=f.query('[data-edit] [name=note]') as HTMLTextAreaElement;
  note.value='仍在编辑';await f.click('[data-edit] [type=submit]');
  assert.match(f.el.textContent!,/所选工作区暂不可用/);
  assert.ok(note.isConnected);assert.equal(note.value,'仍在编辑');
  assert.equal((await f.service.read()).items[f.rows[0].id]?.workId,undefined);
  await f.panel.dispose();
});

test('保存时锁定正在编辑的表单，失败后恢复原草稿并允许重试',async t=>{
  const f=fixture();t.after(()=>f.dom.window.close());
  await f.idle();await f.add('整理资料',true);await f.click('[data-to=edit]');
  const form=f.query('[data-edit]') as HTMLFormElement;
  const note=f.query('[data-edit] [name=note]') as HTMLTextAreaElement;
  note.value='保持草稿';
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>release=resolve);
  const save=f.service.saveDraft.bind(f.service);
  f.service.saveDraft=async()=>{await gate;throw Error('保存失败');};
  f.query('[data-edit] [type=submit]').click();assert.equal(form.inert,true);
  release();await f.idle();assert.ok(form.isConnected);assert.equal(form.inert,false);
  assert.equal(note.value,'保持草稿');
  f.service.saveDraft=save;
  await f.click('[data-edit] [type=submit]');
  assert.equal((await f.service.read()).items[f.rows[0].id].note,'保持草稿');
  await f.panel.dispose();
});

test('AI 写入只关联草稿里明确选择的工作区，未勾选和收集箱不复用入口工作区',async t=>{
  const other=id(8),name='项目 B <img>';
  const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
  for(const mode of ['assign','unchecked','inbox','removed','closing']){
    const lookups:(string|undefined)[]=[];
    const sent:string[]=[];
    let release!:()=>void;
    const tools={assistant:()=>({
      catalog:async()=>[{kind:'api',key:'test',label:'测试模型'}],
      extract:async(_choice:unknown,draft:string)=>{sent.push(draft);return [{title:'确认细节'}];},
    })} as unknown as PanelOptions['tools'];
    const f=fixture({workId:work,workNames:new Map([[work,'项目 A'],[other,name]]),documentId:rootId,draft:'会议记录'},undefined,{
      tools,async works(key){
        lookups.push(key);
        if(mode==='closing')await new Promise<void>(resolve=>{release=resolve;});
        return [{id:other,title:name,unavailable:mode==='removed'},{id:work,title:'项目 A'}];
      }
    });
    t.after(()=>f.dom.window.close());await f.idle();
    const select=(selector:string,value:string)=>{
      const el=f.query(selector) as HTMLSelectElement;
      el.value=value;
      el.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
    };
    select('[data-add-work]',mode==='inbox'?'':other);
    await f.click('[data-to=tools]');
    select('[data-kind]','api');await tick();
    await f.click('[data-generate]');await tick();
    assert.deepEqual(sent,['会议记录']);
    const owner=f.query('[data-work]').closest('label')!;
    assert.equal(owner.hidden,mode==='inbox');
    if(!owner.hidden)assert.ok(owner.textContent!.includes(name));
    assert.equal(f.el.querySelector('img'),null);
    select('[data-notebook]',box);await f.click('[data-choose]');
    const shouldLink=mode!=='inbox'&&mode!=='unchecked';
    if(shouldLink)await f.click('[data-work]');
    assert.deepEqual(lookups,[]);
    await f.click('[data-save]');await tick();
    assert.deepEqual(lookups,shouldLink?[other]:[]);
    if(mode==='closing'){
      await f.panel.dispose();release();await tick();
      assert.equal(f.counts().writes,0);continue;
    }
    if(mode==='removed'){
      assert.equal(f.counts().writes,0);
      assert.match(f.query('output').textContent!,/工作区/);
      await f.click('[data-work]');await f.click('[data-save]');await tick();
      assert.deepEqual(lookups,[other]);
    }
    assert.equal(f.rows.length,1);
    assert.equal((await f.service.read()).items[f.rows[0].id]?.workId,mode==='assign'?other:undefined);
    await f.panel.dispose();
  }
});

test('任务弹窗在切换收集箱和任务时同步标题、无障碍名称和助手返回入口',async t=>{
  const tools={assistant:()=>({catalog:async()=>[]})} as unknown as PanelOptions['tools'];
  const f=fixture({documentId:rootId},undefined,{tools});
  t.after(()=>f.dom.window.close());
  await f.idle();
  for(const [view,title] of [['inbox','收集箱'],['today','任务'],['inbox','收集箱']]){
    await f.click('[data-tab='+view+']');
    assert.equal(f.query('[data-heading]').textContent,title);
    assert.equal(f.el.getAttribute('aria-label'),title);
    await f.click('[data-to=tools]');
    assert.equal(f.query('[data-to=tools]').textContent,'返回'+title);
    await f.click('[data-to=tools]');
  }
  await f.panel.dispose();
});
