import {SavedFilters} from '../src/todos/saved-filters.ts';
import {journalId} from '../src/work/local-journal.ts';
import {dayOffset,todayKey} from '../src/todos/date.ts';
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
type PanelOptions=Pick<ConstructorParameters<typeof TodoPanel>[1],'tools'|'works'|'taskFocus'|'taskFocusMs'|'savedFilters'>;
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
        .filter(t=>(q.done===undefined||t.done===q.done) && (!q.search || t.title.includes(q.search))).slice(0,q.limit);
    },
    async get(key){return rows.find(r=>r.id===key)??null;},
    async create(parentId,title){
      writes++;
      const item={id:id(rows.length+10),box,rootId,done:false,updated:'',title,
        ...parentId!==rootId && {parentId}};
      rows.push(item);
      return item;
    },
    async reparent(t,parent){
      const row=rows.find(r=>r.id===t.id)!;
      row.parentId=parent?.id;
      writes++;
      return {...row};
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

test('空白点加号展开任务时间，重复点击不丢草稿，填写名称后一次保存',async t=>{
  const f=fixture();t.after(()=>f.dom.window.close());await f.idle();
  await f.click('.to-submit');
  assert.equal(f.query('[data-add-schedule]').hidden,false);
  assert.equal(f.doc.activeElement,f.input);
  assert.equal(f.counts().writes,0);
  const field=(name:string)=>f.query('[data-add] [name='+name+']') as HTMLInputElement;
  field('day').value='2030-03-20';
  field('clock').value='09:30';
  field('endTime').value='11:30';
  field('note').value='带上书';
  await f.add('   ');
  assert.equal(f.counts().writes,0);
  assert.equal(f.doc.activeElement,f.input);
  assert.equal(f.input.getAttribute('aria-invalid'),'true');
  await f.add('读书会',true);
  assert.equal(f.rows.length,1);
  const task=(await f.service.read()).items[f.rows[0].id];
  assert.equal(task.due,'2030-03-20T09:30');
  assert.equal(task.endTime,'11:30');
  assert.equal(task.note,'带上书');
  assert.equal(f.input.hasAttribute('aria-invalid'),false);
  assert.equal(f.query('[data-add-schedule]').hidden,true);
});

test('读取期间加号不可提交，读取完成后恢复并保留输入',async t=>{
  let release!:()=>void;
  const f=fixture({},new Promise<void>(r=>{release=r;}));
  t.after(()=>{release();f.dom.window.close();});
  const submit=f.query('.to-submit') as HTMLButtonElement;
  assert.ok(submit.disabled);
  f.input.value='准备会议';
  f.input.dispatchEvent(new f.dom.window.Event('input'));
  release();await f.idle();
  assert.ok(!submit.disabled);
  assert.equal(f.input.value,'准备会议');
  assert.equal(f.counts().writes,0);
});

test('new inbox is opt-in, tasks are literal text, repeated submits cannot duplicate writes, and close releases listeners',async t=>{
  const f=fixture(); t.after(()=>f.dom.window.close());
  await f.idle();
  assert.deepEqual(f.counts(),{reads:0,writes:0,works:0,listeners:1,closed:0});
  await f.add('明天下午3点联系供应商');
  assert.equal(f.counts().writes,0);
  assert.match(f.query('[role=status]').textContent!,/选择/);
  assert.ok(f.doc.activeElement===f.query('[data-destination]'),'首次添加缺少保存位置时聚焦笔记本选择框');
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
  assert.match(f.query('[data-settings]').textContent!,/从哪些文档收集任务/);
  assert.match(f.query('[data-settings]').textContent!,/任务归属/);
  await f.click('[data-to=current]');
  assert.match(f.query('[data-settings]').textContent!,/不会删除原文或任务/);
  assert.match(f.query('[data-to=remove]').getAttribute('aria-label')!,/测试资料/);
  await f.click('[data-to=settings]');
  await f.click('[data-to=edit]');
  assert.ok(f.el.querySelector('[data-edit]'));
  await f.click('[data-to=settings]');
  await f.click('[data-to=remove]');
  assert.match(f.query('[data-todo-notice]').textContent!,/原文和任务已保留/);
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
  await f.click('article[data-id="'+f.rows[0].id+'"] [data-to=edit]');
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
  assert.equal(f.el.querySelectorAll('[data-main] nav [data-tab]').length,6);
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
  assert.equal(f.query('[data-view-title]').textContent,'收集箱');
  assert.doesNotMatch(f.query('[data-results]').textContent!,/联系用户/);
  await f.click('[data-view-task]');
  assert.deepEqual(f.opened,[f.rows[1].id]);
  assert.equal(f.panel.snapshot().view,'inbox');
  await f.click('[data-tab=all]');
  assert.match(f.query('[data-results]').textContent!,/联系用户.*实例工作区/s);
  assert.equal(f.counts().works,1,'只复核提交的项目');
  await f.click('[data-tab=inbox]');
  assert.equal(f.el.querySelectorAll('article').length,1);
  assert.match(f.query('article').textContent!,/独立待办/);
  assert.equal((f.query('[data-add-work]') as HTMLSelectElement).value,'','下一条收集箱任务回到未分配');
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
  assert.doesNotMatch(f.query('[data-results]').textContent!,/随手记/);
  assert.equal(f.panel.snapshot().view,'done');
  await f.click('[data-view-task]');
  assert.deepEqual(f.opened,[f.rows[1].id]);
  assert.equal(f.panel.snapshot().view,'done');
  await f.click('[data-tab=inbox]');
  assert.match(f.query('[data-results]').textContent!,/随手记/);
  assert.equal(f.query('[data-view-title]').textContent,'收集箱');
  const back=f.query('[data-to=work]');
  assert.equal(back.hidden,false);
  assert.equal(back.textContent,'返回项目任务');
  assert.equal(back.getAttribute('aria-label'),back.textContent);
  assert.equal(back.title,back.textContent);
  await f.click('[data-to=work]');
  assert.equal(f.query('[data-heading]').textContent,'实例工作区 · 任务');
  assert.match(f.query('[data-results]').textContent!,/跟进需求/);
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
  assert.equal(f.panel.snapshot().view,'inbox');
  await f.click('[data-tab=all]');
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

test('项目内可连续添加四层任务，完成顶层不会勾选或隐藏未完成的子孙任务',async t=>{
  const f=fixture({workId:work});
  t.after(async()=>{await f.panel.dispose();f.dom.window.close();});
  await f.idle();
  await f.add('发布月报',true);
  for(const title of ['核对数据','核对收入','核对退款']){
    const parent=f.rows.at(-1)!;
    await f.click('[data-id="'+parent.id+'"] [data-to=edit]');
    await f.click('[data-to=child]');
    await f.add(title);
    const child=f.rows.at(-1)!;
    assert.equal(child.title,title);
    assert.equal(child.parentId,parent.id);
    assert.equal((await f.service.read()).items[child.id].workId,work);
  }
  await f.click('[data-id="'+f.rows[0].id+'"] [data-to=toggle]');
  assert.deepEqual(f.rows.map(row=>row.done),[true,false,false,false]);
  for(const child of f.rows.slice(1)){
    const toggle=f.query('[data-id="'+child.id+'"] [data-to=toggle]');
    assert.equal(toggle.getAttribute('aria-checked'),'false');
  }
});

test('工作区已失效时，不静默改为未分配或写入，保留草稿可重新选择',async t=>{
  const missing=id(88),f=fixture({workNames:new Map([[missing,'<img src=x>']])});
  t.after(()=>f.dom.window.close());await f.idle();
  assign(f,missing);
  await f.add('保留草稿',true);
  assert.equal(f.counts().writes,0);
  assert.equal(f.input.value,'保留草稿');
  assert.equal(f.el.querySelector('img'),null);
  assert.match(f.query('[data-todo-notice]').textContent!,/项目.*重新选择/);
  await f.click('[data-to=assign]');
  assign(f,'');
  await f.click('.to-submit');
  assert.equal(f.rows.length,1);
  await f.panel.dispose();
});

test('新建任务保留来源和重要筛选，分页外的新待办提供查看入口',async t=>{
  const f=fixture();t.after(()=>f.dom.window.close());await f.idle();
  await f.click('[data-to=filter]');await f.click('[data-flag]');
  const src=f.query('[data-origin]') as HTMLSelectElement;
  src.value='manual';src.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  await f.idle();
  await f.add('未标为重要',true);
  assert.equal(src.value,'manual');
  assert.equal((f.query('[data-flag]') as HTMLInputElement).checked,true);
  assert.doesNotMatch(f.query('[data-results]').textContent!,/未标为重要/);
  assert.equal(f.query('[data-view-task]').dataset.viewTask,f.rows[0].id);
  await f.click('[data-to=reset-filter]');
  assert.match(f.query('[data-results]').textContent!,/未标为重要/);
  f.service.page=async()=>({rows:[f.rows[0]],next:f.rows[0].id});
  await f.add('未在首页的新待办');
  assert.match(f.query('[data-todo-notice]').textContent!,/已添加.*查看任务/);
  await f.click('[data-view-task]');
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
  assert.match(f.query('[data-todo-notice]').textContent!,/暂时无法读取项目/);
  assert.equal(f.input.value,'稍后分配');
  await f.click('[data-to=unassign]');
  await f.click('.to-submit');
  assert.equal((await f.service.read()).items[f.rows[0].id]?.workId,undefined);
  assert.doesNotMatch(f.query('[data-results]').textContent!,/稍后分配/);
  assert.match(f.query('[data-todo-notice]').textContent!,/收集箱.*查看任务/);
  await f.click('[data-tab=inbox]');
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
    await f.click('.to-extract .dx-trigger');await tick();await f.click('.to-extract [role=option]');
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

test('跨年任务在列表直接展示完整区间，快捷移动保留天数，清空或收为单日不会修改独立截止',async t=>{
  const f=fixture({view:'all'});t.after(()=>f.dom.window.close());await f.idle();
  const field=(name:string)=>f.query('[name='+name+']') as HTMLInputElement;
  f.input.value='2030-12-31 21:30 清点库存';
  await f.click('[data-to=schedule]');
  assert.equal(field('endDay').min,'2030-12-31');
  field('endDay').value='2031-01-02';
  field('endTime').value='07:00';
  field('deadlineDay').value='2031-01-05';
  (f.query('[data-destination]') as HTMLInputElement).value=box;
  await f.click('.to-submit');
  const item=async()=>(await f.service.read()).items[f.rows[0].id];
  assert.equal((await item()).endDay,'2031-01-02');
  assert.match(f.query('time').textContent!,/2030-12-31 21:30–2031-01-02 07:00/);
  await f.click('[data-to=edit]');
  await f.click('[data-to=due-tomorrow]');
  assert.equal(field('day').value,dayOffset(1));
  assert.equal(field('endDay').min,dayOffset(1));
  assert.equal(field('endDay').value,dayOffset(3));
  assert.equal(field('deadlineDay').value,'2031-01-05');
  await f.click('[data-to=due-clear]');
  for(const name of ['day','endDay','clock','endTime'])assert.equal(field(name).value,'');
  field('day').value=field('endDay').value='2031-01-01';
  await f.click('[data-edit] [type=submit]');
  assert.equal((await item()).due,'2031-01-01');
  assert.equal((await item()).endDay,undefined);
  assert.equal((await item()).endTime,undefined);
  assert.equal((await item()).deadline,'2031-01-05');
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
  assert.deepEqual((await f.service.read()).items[f.rows[0].id],{rootId,box,due:'2032-02-29T13:30',endTime:'14:30',deadline:''});
  assert.equal(f.counts().closed,1);
});

test('时间选择可撤销，关闭后不提交隐藏时间和过期草稿',async t=>{
  const f=fixture();t.after(()=>f.dom.window.close());await f.idle();
  await f.click('[data-to=schedule]');
  (f.query('[name=clock]') as HTMLInputElement).value='16:00';
  await f.click('[data-to=dismiss-add]');
  assert.equal(f.el.querySelector('dialog[data-task-window]'),null);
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
    assert.deepEqual(meta,full?{rootId,box,note:'准备两页材料',important:true,due:'2030-01-02T08:00',endTime:'09:10',deadline:''}:undefined);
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
  assert.deepEqual(await current(),{rootId,box,note,due:'2031-11-04T09:00',deadline:''});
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

test('更改项目首次点击即打开选项，取消不写入，缓存的项目列表不会自行弹出',async t=>{
  const f=fixture();t.after(()=>f.dom.window.close());await f.idle();
  await f.add('校对文稿',true);
  const task=f.rows[0];
  await f.service.update(task,{workId:work});
  await f.click('[data-tab=all]');
  const shown:string[]=[];
  f.dom.window.HTMLSelectElement.prototype.showPicker=function(){shown.push(this.value);};
  await f.click('[data-to=edit]');
  assert.equal(f.counts().works,0);
  assert.deepEqual(shown,[]);
  await f.click('[data-to=works]');
  assert.deepEqual(shown,[work]);
  const owner=f.query('[data-edit] [name=work]') as HTMLSelectElement;
  assert.equal(f.doc.activeElement,owner);
  owner.value='';owner.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  await f.click('[data-edit] [data-to=cancel]');
  assert.equal((await f.service.read()).items[task.id].workId,work);
  await f.click('[data-to=edit]');
  assert.equal(f.query('[data-to=works]').hidden,true);
  assert.deepEqual(shown,[work]);
  await f.panel.dispose();
});

test('任务改归属前只复查所选工作区，已删除时保留收集箱记录和编辑内容',async t=>{
  const f=fixture({text:'校对摘要'},undefined,{works:async key=>key?[]:[{id:work,title:'临时工作区'}]});
  t.after(()=>f.dom.window.close());
  await f.idle();
  (f.query('[data-destination]') as HTMLSelectElement).value=box;
  await f.click('.to-submit');await f.click('[data-to=edit]');
  const owner=f.query('[name=work]') as HTMLSelectElement;
  owner.showPicker=()=>{throw new f.dom.window.DOMException('用户操作已过期','NotAllowedError');};
  await f.click('[data-to=works]');
  assert.equal(f.doc.activeElement,owner);
  assert.equal(f.query('[data-todo-notice]').textContent,'');
  owner.value=work;
  const note=f.query('[data-edit] [name=note]') as HTMLTextAreaElement;
  note.value='仍在编辑';await f.click('[data-edit] [type=submit]');
  assert.match(f.el.textContent!,/所选项目暂不可用/);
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
    await f.click('.to-extract .dx-trigger');await tick();await f.click('.to-extract [role=option]');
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
      assert.match(f.query('output').textContent!,/项目/);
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

test('只在选择时显示批量栏，取消不更改完成状态，批量分配后保留每条任务的截止',async t=>{
  const f=fixture({view:'all'});t.after(()=>f.dom.window.close());await f.idle();
  await f.add('明天上午9点 核对提纲',true);
  await f.add('补充引用');
  const field=(key:string)=>f.query(key) as HTMLInputElement;
  await f.click('[data-to=edit]');
  field('[name=deadlineDay]').value='2030-01-01';
  field('[name=deadlineClock]').value='17:00';
  field('[name=reminder]').value='deadline-15';
  field('[name=repeat]').value='weekly';
  await f.click('[data-edit] [type=submit]');
  await f.click('[data-to=select]');
  assert.ok(f.el.querySelector('[data-batch]:not([hidden])'));
  await f.click('[data-mark]');
  await f.click('[data-to=select]');
  assert.ok(f.rows.every(t=>!t.done));
  await f.click('[data-to=select]');
  await f.click('[data-all-page]');
  const select=field('[data-operation]');
  select.value='work';select.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  await f.idle();
  field('[data-batch-value] select').value=work;
  await f.click('[data-to=batch-save]');
  const state=await f.service.read();
  assert.ok(f.rows.every(t=>state.items[t.id].workId===work&&!t.done));
  assert.equal(state.items[f.rows[0].id].deadline,'2030-01-01T17:00');
  assert.equal(state.items[f.rows[0].id].reminder,'deadline-15');
  assert.equal(f.el.querySelector('[data-mark]'),null);
  await f.click('[data-tab=unscheduled]');
  assert.equal(f.el.querySelectorAll('article').length,1);
  assert.match(f.query('article').textContent!,/补充引用/);
  await f.panel.dispose();
});

test('批量改期按每个任务自己的时长平移跨日区间，未排期项不继承结束日期',async t=>{
  const f=fixture({view:'all'});t.after(()=>f.dom.window.close());await f.idle();
  const field=(key:string)=>f.query(key) as HTMLInputElement;
  await f.add('2031-01-01 22:00 夜班',true);
  await f.click('[data-to=edit]');
  field('[name=endDay]').value='2031-01-03';
  field('[name=endTime]').value='06:30';
  field('[name=deadlineDay]').value='2031-01-10';
  await f.click('[data-edit] [type=submit]');
  await f.add('整理报告');
  await f.click('[data-to=select]');
  await f.click('[data-all-page]');
  field('[data-batch] input[type=date]').value='2032-02-28';
  field('[data-batch] input[type=time]').value='19:30';
  await f.click('[data-to=batch-save]');
  const {items}=await f.service.read();
  const [overnight,report]=f.rows.map(t=>items[t.id]);
  assert.equal(overnight.due,'2032-02-28T19:30');
  assert.equal(overnight.endDay,'2032-03-01');
  assert.equal(overnight.endTime,'04:00');
  assert.equal(overnight.deadline,'2031-01-10');
  assert.equal(report.due,overnight.due);
  assert.equal(report.endDay,undefined);
  await f.panel.dispose();
});

test('批量安排时间只在选择时显示，切换操作清空时间，错误后保留勾选和已填日期',async t=>{
  const f=fixture({view:'all'});t.after(()=>f.dom.window.close());await f.idle();
  await f.add('明天上午9点 核对提纲',true);
  await f.add('补充引用');
  const field=(selector:string)=>f.query('[data-batch] '+selector) as HTMLInputElement;
  await f.click('[data-to=edit]');
  (f.query('[data-edit] [name=endTime]') as HTMLInputElement).value='10:30';
  await f.click('[data-edit] [type=submit]');
  const select=async(value:string)=>{
    const operation=field('[data-operation]');
    operation.focus();
    operation.value=value;
    operation.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
    await f.idle();
  };
  assert.equal(field('input[type=time]'),null);
  await f.click('[data-to=select]');
  await f.click('[data-all-page]');
  field('input[type=time]').value='20:00';
  await select('category');
  assert.equal(field('input[type=time]'),null);
  await select('date');
  const clock=field('input[type=time]'),day=field('input[type=date]');
  assert.equal(f.doc.activeElement,day);
  assert.equal(clock.value,'');
  day.value='2028-02-06';clock.value='23:00';
  await f.click('[data-to=batch-save]');
  assert.match(f.query('[data-todo-notice]').textContent!,/跨天/);
  assert.equal(day.value,'2028-02-06');
  assert.equal(f.el.querySelectorAll('[data-mark]:checked').length,2);
  clock.value='13:50';
  await f.click('[data-to=batch-save]');
  const {items}=await f.service.read();
  assert.equal(items[f.rows[0].id].endTime,'15:20');
  assert.ok(f.rows.every(t=>items[t.id].due==='2028-02-06T13:50'&&!t.done));
  assert.equal(field('input[type=time]'),null);
  await f.panel.dispose();
});

test('重复任务在列表可直接跳过、撤销，完成本次不会创建重复块',async t=>{
  const f=fixture({view:'all'});t.after(()=>f.dom.window.close());await f.idle();
  await f.click('[data-to=schedule]');
  (f.query('[name=day]') as HTMLInputElement).value='2028-01-01';
  (f.query('[name=repeat]') as HTMLSelectElement).value='weekly';
  await f.add('每周读书会',true);
  const latest=async()=>(await f.service.read()).items[f.rows[0].id];
  const original=await latest();
  await f.click('[data-to=edit]');await f.click('[data-to=skip-repeat]');
  assert.equal((await latest()).due,'2028-01-08');
  await f.click('[data-to=undo]');assert.deepEqual(await latest(),original);
  await f.click('[data-to=toggle]');
  assert.equal((await latest()).lastAction,'complete');
  assert.equal(f.rows.length,1);assert.equal(f.rows[0].done,false);
  await f.panel.dispose();
});

test('在任务行和详情共享专注，更新按钮不替换编辑区、抢焦点或重读任务，离开时退订',async t=>{
  const listeners=new Set<()=>void>();
  let state:'running'|'paused'|undefined, totalReads=0;
  const emit=()=>listeners.forEach(cb=>cb());
  const f=fixture({},undefined,{
    taskFocus:{
      subscribe(cb){listeners.add(cb);return ()=>listeners.delete(cb);},
      getState:()=>state,
      async press(){state=state==='running'?'paused':'running';emit();return '已更新';},
      async finish(){state=undefined;emit();return '已结束本轮专注。';}
    },
    async taskFocusMs(){totalReads++;return 18000;}
  });
  t.after(()=>f.dom.window.close());
  await f.idle();
  assert.equal(listeners.size,0);
  await f.add('比对两种假设',true);
  assert.equal(listeners.size,1);
  const quick=f.query('.to-row [data-task-focus]');
  assert.equal(quick.getAttribute('aria-label'),'开始专注');
  const before=f.counts();
  await f.click('.to-row [data-task-focus]');
  assert.equal(quick.dataset.taskFocus,'running');
  assert.equal(totalReads,0);
  await f.click('[data-to=edit]');
  const input=f.query('[data-edit] [name=note]') as HTMLTextAreaElement;
  const action=f.query('[data-edit] [data-task-focus]');
  assert.equal(action.textContent,'暂停专注');
  input.value='未保存的想法';
  input.focus();
  state='paused';emit();
  await f.idle();
  assert.equal(f.doc.activeElement,input);
  assert.equal(quick.dataset.taskFocus,'paused');
  assert.equal(action.textContent,'继续专注');
  assert.equal(f.query('[data-task-duration]').textContent,'已专注 18 秒');
  assert.equal(totalReads,1);
  emit();
  assert.equal(totalReads,1);
  await f.click('[data-edit] [data-task-focus]');
  assert.equal(f.query('[data-task-duration]').hidden,true);
  const stop=f.query('[data-to=finish-task]');
  stop.focus();
  await f.click('[data-to=finish-task]');
  assert.equal(f.doc.activeElement,action);
  assert.equal(stop.hidden,true);
  assert.equal(input.value,'未保存的想法');
  assert.equal(f.counts().reads,before.reads);
  assert.equal(f.counts().writes,before.writes);
  await f.click('[data-to=cancel]');
  await f.click('[data-tab=done]');
  assert.equal(listeners.size,0);
  await f.click('[data-tab=all]');
  assert.equal(listeners.size,1);
  await f.panel.dispose();
  assert.equal(listeners.size,0);
});

test('更改归属待保存时不误记专注，失败不显示内部报错',async t=>{
  let presses=0;
  const f=fixture({},undefined,{taskFocus:{
    subscribe(){return ()=>{};},getState:()=>undefined,
    async press(){presses++;throw Error('private host stack');},async finish(){return '';}
  }});
  t.after(()=>f.dom.window.close());await f.idle();
  await f.add('准备读书会',true);await f.click('[data-to=edit]');
  if(!f.query('[data-to=works]').hidden)await f.click('[data-to=works]');
  const owner=f.query('[data-edit] [name=work]') as HTMLSelectElement;
  owner.value=work;
  await f.click('[data-edit] [data-task-focus]');
  assert.equal(presses,0);
  assert.match(f.query('[data-todo-notice]').textContent!,/保存项目/);
  owner.value='';
  await f.click('[data-edit] [data-task-focus]');
  assert.equal(presses,1);
  assert.doesNotMatch(f.query('[data-todo-notice]').textContent!,/host stack/);
  await f.panel.dispose();
});

test('快速输入、详情和任务行共用重复日期与提醒，空星期不写入，双击只推进一次',async t=>{
  const f=fixture({view:'all'});t.after(()=>f.dom.window.close());await f.idle();
  await f.click('[data-to=schedule]');
  const change=(key:string,value:string)=>{
    const el=f.query('[data-add] [name='+key+']') as HTMLInputElement;
    el.value=value;el.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  };
  change('repeat','week-custom');change('reminder','plan-60');
  await f.add('2028-02-29 10:00 准备讨论',true);
  assert.equal(f.counts().writes,0);assert.equal(f.input.value,'2028-02-29 10:00 准备讨论');
  assert.equal(f.doc.activeElement,f.query('[name=repeatWeekday]'));
  await f.click('[name=repeatWeekday][value="3"]');await f.click('[name=repeatWeekday][value="5"]');
  assert.match(f.query('[data-time-preview]').textContent!,/02-29 09:00.*03-01/);
  await f.click('.to-submit');assert.equal(f.rows.length,1);
  assert.match(f.query('article').textContent!,/每周三、五 · 计划前 1 小时提醒/);
  assert.equal(f.query('[data-to=toggle]').title,'完成本次');
  await f.click('[data-to=toggle]');
  f.query('[data-to=toggle]').dispatchEvent(new f.dom.window.MouseEvent('click',{bubbles:true,detail:2}));
  await f.idle();
  const m=(await f.service.read()).items[f.rows[0].id];
  assert.equal(m.due,'2028-03-01T10:00');assert.equal(m.occurrence,1);
  await f.click('[data-to=undo]');await f.click('[data-to=edit]');
  const form=f.query('[data-edit]');
  assert.equal(form.querySelectorAll('[name=repeatWeekday]:checked').length,2);
  await f.click('[data-edit] [data-to=due-clear]');
  assert.match(form.querySelector('[data-time-preview]')!.textContent!,/计划日期/);
  await f.panel.dispose();
});

test('收集箱和任务列表可组合筛选提醒与重复，关闭规则后有反馈，添加普通任务不继承筛选',async t=>{
  const f=fixture({view:'all'});t.after(()=>f.dom.window.close());await f.idle();
  for(const [name,reminder,repeat] of [['甲','plan','daily'],['乙','plan-15',''],['丙','','weekly']]){
    await f.click('[data-to=schedule]');
    (f.query('[data-add] [name=day]') as HTMLInputElement).value='2028-01-09';
    (f.query('[data-add] [name=reminder]') as HTMLSelectElement).value=reminder;
    (f.query('[data-add] [name=repeat]') as HTMLSelectElement).value=repeat;
    await f.add(name,name==='甲');
  }
  const names=()=>Array.from(f.doc.querySelectorAll('article .to-task>span:first-child'),s=>s.textContent!.trim()).sort();
  assert.equal(f.query('[data-filters]').hidden,true);
  await f.click('[data-to=filter]');await f.click('[data-has-reminder]');
  assert.deepEqual(names(),['甲','乙'].sort());
  await f.click('[data-repeating]');assert.deepEqual(names(),['甲']);
  await f.click('[data-tab=inbox]');assert.deepEqual(names(),['甲']);
  await f.click('[data-to=edit]');
  (f.query('[data-edit] [name=reminder]') as HTMLSelectElement).value='';
  await f.click('[data-edit] [type=submit]');
  assert.deepEqual(names(),[]);
  assert.match(f.query('[data-todo-notice]').textContent!,/移出当前筛选/);
  await f.click('[data-has-reminder]');assert.deepEqual(names(),['甲','丙'].sort());
  await f.add('丁');assert.deepEqual(f.panel.snapshot().filters,{repeating:true});
  assert.deepEqual(names(),['甲','丙'].sort());
  assert.equal((await f.service.read()).items[f.rows[3].id]?.repeat,undefined);
  await f.click('[data-repeating]');assert.equal(names().length,4);
  await f.panel.dispose();
});

function filterStore(){
  const storage={value:null as string|null,reads:0,writes:0,
    getItem(){this.reads++;return this.value;},
    setItem(_:string,raw:string){this.writes++;this.value=raw;}};
  const savedFilters=new SavedFilters(storage,'test-views');
  const scope=(area:string)=>journalId(['task-filters',area]);
  return {storage,savedFilters,scope};
}

function dateControls(f:ReturnType<typeof fixture>){
  const field=(key:string)=>f.query('['+key+']') as HTMLInputElement;
  const set=async(key:string,value:string,event='change')=>{
    const el=field(key);el.value=value;el.dispatchEvent(new f.dom.window.Event(event,{bubbles:true}));await f.idle();
  };
  const save=async(name:string)=>{
    await f.click('[data-to=edit-filter]');
    await set('data-filter-name',name,'input');
    await f.click('[data-filter-editor] [type=submit]');
  };
  return {field,set,save};
}

test('常用筛选只在展开时读取，保存、改名、移除不查询任务，切回时按当前数据应用且不保存草稿',async t=>{
  const {storage,savedFilters,scope}=filterStore();
  const f=fixture({view:'all'},undefined,{savedFilters});t.after(()=>f.dom.window.close());await f.idle();
  const {field,set,save}=dateControls(f);
  await f.add('今天整理书摘',true);await f.add('寄信');
  assert.equal(storage.reads,0);
  await f.click('[data-to=filter]');
  assert.equal(storage.reads,1);
  await set('data-period','week');
  assert.equal(f.el.querySelectorAll('article').length,1);
  await f.click('[data-to=search]');
  await set('data-query','书摘','input');
  await f.click('[data-to=edit-filter]');
  assert.match(f.query('[data-todo-notice]').textContent!,/关键词/);
  assert.ok(!f.query('[data-filter-editor]'));
  await f.click('[data-search] [type=submit]');
  const earlier=f.counts();
  await save('本周  阅读');
  assert.equal(field('data-saved-filter').value,'1');
  assert.deepEqual(savedFilters.list(scope('tasks')),[{name:'本周 阅读',state:{view:'all',keyword:'书摘',filters:{period:'week'}}}]);
  assert.deepEqual(f.counts(),earlier);
  await save('本周摘录');
  assert.equal(storage.writes,2);
  assert.deepEqual(f.counts(),earlier);
  await f.click('[data-to=reset-filter]');
  assert.deepEqual(f.panel.snapshot(),{view:'all'});
  await f.add('今天读书摘');
  f.input.value='我正在写的内容';
  await set('data-saved-filter','1');
  assert.equal(f.el.querySelectorAll('article').length,2);
  assert.equal(field('data-query').value,'书摘');
  assert.equal(f.input.value,'我正在写的内容');
  await f.click('[data-to=filter]');
  assert.equal(f.query('[data-saved-filter]'),null);
  assert.match(f.query('[data-filter-summary]').textContent!,/本周/);
  await f.click('[data-filter-summary]');
  assert.equal(field('data-saved-filter').value,'1');
  const before=f.counts();
  await f.click('[data-to=edit-filter]');
  await f.click('[data-to=remove-filter]');
  assert.equal(savedFilters.list(scope('tasks')).length,1);
  await f.click('[data-to=remove-filter]');
  assert.deepEqual(savedFilters.list(scope('tasks')),[]);
  assert.deepEqual(f.counts(),before);
  assert.equal(field('data-period').value,'week');
  await f.click('[data-to=reset-filter]');
  assert.equal(f.input.value,'我正在写的内容');
  assert.doesNotMatch(storage.value!,/我正在写/);
  await f.panel.dispose();
});

test('工作区、分组、收集箱隔离常用筛选，跨窗口变更和编辑中的行不被覆盖',async t=>{
  const {savedFilters,scope}=filterStore();
  const only=scope('work:'+work);
  const old={name:'交付',state:{view:'all' as const,filters:{period:'overdue' as const}}};
  await savedFilters.put(only,old);
  await savedFilters.put(scope('inbox'),{name:'收集箱专用',state:{view:'inbox',filters:{important:true}}});
  const f=fixture({workId:work},undefined,{savedFilters});t.after(()=>f.dom.window.close());await f.idle();
  const {field,set}=dateControls(f);
  await f.add('整理资料',true);
  await f.click('[data-to=filter]');
  assert.match(field('data-saved-filter').textContent!,/交付/);
  assert.doesNotMatch(field('data-saved-filter').textContent!,/收集箱/);
  await f.click('[data-to=edit]');
  (f.query('[data-edit] textarea') as HTMLTextAreaElement).value='保留下来的备注';
  await set('data-saved-filter','1');
  assert.equal((f.query('[data-edit] textarea') as HTMLTextAreaElement).value,'保留下来的备注');
  await f.click('[data-to=cancel]');
  await savedFilters.remove(only,old);
  const before=f.counts();
  await set('data-saved-filter','1');
  assert.deepEqual(f.counts(),before);
  assert.match(f.query('[data-todo-notice]').textContent!,/已更改/);
  assert.equal(field('data-saved-filter').hidden,true);
  await f.click('[data-tab=inbox]');
  assert.match(field('data-saved-filter').textContent!,/收集箱专用/);
  await set('data-saved-filter','1');
  assert.deepEqual(f.panel.snapshot(),{view:'inbox',filters:{important:true}});
  await f.panel.dispose();
});

test('保存的具体日期过期、来源被移除时保持空结果，不扩大查询，用户仍能移除旧条件',async t=>{
  const {savedFilters,scope}=filterStore();
  const tasks=scope('tasks');
  await savedFilters.put(tasks,{name:'以前的日期',state:{view:'later',filters:{day:dayOffset(-1)}}});
  await savedFilters.put(tasks,{name:'旧来源',state:{view:'all',category:'旧分类',filters:{source:'document:'+id(100)}}});
  const f=fixture({view:'all'},undefined,{savedFilters});t.after(()=>f.dom.window.close());await f.idle();
  const {field,set}=dateControls(f);
  await f.add('留在收集箱',true);await f.click('[data-to=filter]');
  const before=f.counts();
  await set('data-saved-filter','1');
  assert.match(f.query('[data-results]').textContent!,/过期/);
  assert.equal(field('data-saved-filter').value,'1');
  await f.click('[data-to=edit-filter]');
  await f.click('[data-to=remove-filter]');await f.click('[data-to=remove-filter]');
  await set('data-saved-filter','1');
  assert.equal(field('data-category-filter').value,'旧分类');
  assert.match(field('data-origin').textContent!,/已移除/);
  assert.equal(f.el.querySelectorAll('article').length,0);
  assert.deepEqual(f.counts(),before);
  await f.click('[data-to=reset-filter]');
  assert.equal(f.el.querySelectorAll('article').length,1);
  await f.panel.dispose();
});

test('计划已过和已逾期分开，主日期跟着命中条件，添加不符合日期的任务保留日期条件',async t=>{
  const f=fixture({view:'all'});t.after(()=>f.dom.window.close());await f.idle();
  const {field,set}=dateControls(f);
  for(const [title,plan,deadline] of [['应改期',-2,1],['已超时',-4,-1]] as const){
    await f.click('[data-to=schedule]');
    (f.query('[data-add] [name=day]') as HTMLInputElement).value=dayOffset(plan);
    (f.query('[data-add] [name=deadlineDay]') as HTMLInputElement).value=dayOffset(deadline);
    await f.add(title,title==='应改期');
  }
  await f.click('[data-to=filter]');
  await set('data-period','missed');
  assert.equal(f.el.querySelectorAll('article').length,1);
  assert.match(f.query('article').textContent!,/应改期/);
  assert.match(f.query('time').textContent!,/原计划/);
  await set('data-period','overdue');
  assert.equal(f.el.querySelectorAll('article').length,1);
  assert.match(f.query('article').textContent!,/已超时/);
  assert.equal(f.query('time').getAttribute('datetime'),dayOffset(-1));
  await set('data-period','next7');
  assert.equal(f.query('time').getAttribute('datetime'),dayOffset(1,todayKey()));
  await f.add('没有日期的新任务');
  assert.equal(field('data-period').value,'next7');
  assert.equal(f.el.querySelectorAll('article').length,1);
  assert.equal(f.query('[data-view-task]').dataset.viewTask,f.rows[2].id);
  await set('data-period','');
  assert.equal(f.el.querySelectorAll('article').length,3);
  await f.panel.dispose();
});

test('套用或清除常用条件不会静默改写输入中任务的日期或分类',async t=>{
  const {savedFilters,scope}=filterStore();
  const tasks=scope('tasks');
  await savedFilters.put(tasks,{name:'备课',state:{view:'later',category:'教案',filters:{day:dayOffset(4)}}});
  const f=fixture({view:'today',category:'阅读'},undefined,{savedFilters});t.after(()=>f.dom.window.close());await f.idle();
  const {field,set}=dateControls(f);
  await f.click('[data-to=filter]');
  f.input.value='记录想法';
  await f.click('[data-to=schedule]');
  const day=f.query('[data-add] [name=day]') as HTMLInputElement;
  const category=f.query('[data-add] [name=category]') as HTMLInputElement;
  assert.equal(day.value,'');
  await set('data-saved-filter','1');
  assert.match(f.query('[data-todo-notice]').textContent!,/新任务/);
  await f.click('[data-to=reset-filter]');
  assert.equal(day.value,'');
  assert.equal(category.value,'');
  assert.equal(field('data-saved-filter').value,'0');
  assert.equal(f.input.value,'记录想法');
  assert.deepEqual(f.panel.snapshot(),{view:'today',category:'阅读'});
  await f.panel.dispose();
});

test('条件相同也只移除实际选中的名字，编辑时防止覆盖未搜索的新词',async t=>{
  const {savedFilters,scope}=filterStore();
  const tasks=scope('tasks');
  for(const name of ['窗口一','窗口二'])await savedFilters.put(tasks,{name,state:{view:'all',keyword:'书摘'}});
  const f=fixture({view:'all'},undefined,{savedFilters});t.after(()=>f.dom.window.close());await f.idle();
  const {field,set}=dateControls(f);
  await f.click('[data-to=filter]');
  await set('data-saved-filter','2');
  assert.equal(field('data-saved-filter').value,'2');
  await f.click('[data-to=edit-filter]');
  assert.equal(field('data-filter-name').value,'窗口二');
  assert.equal(field('data-query').readOnly,true);
  await f.click('[data-to=remove-filter]');await f.click('[data-to=remove-filter]');
  assert.deepEqual(savedFilters.list(tasks).map(x=>x.name),['窗口一']);
  assert.equal(field('data-query').readOnly,false);
  await set('data-query','新关键词','input');
  assert.equal(f.panel.canLeave(true),false);
  await f.click('[data-search] [type=submit]');
  assert.equal(f.panel.canLeave(),true);
  await f.panel.dispose();
});

test('读取失败后不会将收集箱快捷条件写入旧分组',async t=>{
  const {savedFilters,scope}=filterStore();
  const group={name:'阅读',works:new Map([[work,'读书会']])};
  const f=fixture({view:'all',group},undefined,{savedFilters});t.after(()=>f.dom.window.close());await f.idle();
  const {save}=dateControls(f);
  await f.click('[data-to=filter]');
  const original=f.service.read.bind(f.service);
  f.service.read=async()=>{throw Error('模拟失败');};
  await f.click('[data-tab=inbox]');
  assert.equal(f.panel.snapshot().view,'inbox');
  assert.equal(f.query('[data-to=edit-filter]'),null);
  f.service.read=original;
  await f.click('[data-to=reload]');
  await save('未分配');
  assert.deepEqual(savedFilters.list(scope('group:阅读')),[]);
  assert.equal(savedFilters.list(scope('inbox'))[0].name,'未分配');
  await f.panel.dispose();
});

test('项目仅在未筛选的任务列表显示层级，收起不读正文，今天与搜索仍显示子任务',async t=>{
  const f=fixture({workId:work});
  t.after(async()=>{await f.panel.dispose();f.dom.window.close();});
  await f.idle();await f.add('交付手册',true);
  const parent='article[data-id="'+f.rows[0].id+'"]';
  await f.click(parent+' [data-to=quick-child]');
  assert.equal(f.query('dialog[data-task-window=add] [data-title]'),f.input);
  await f.add('今天校对');
  assert.equal(f.rows[1].parentId,f.rows[0].id);
  assert.equal(f.el.querySelectorAll('[data-add]').length,1);
  assert.equal(f.query(parent+' [data-progress]').textContent,'0/1');
  assert.equal(f.query('[data-level="2"] .to-task>span').textContent,'校对');
  const reads=f.counts().reads;
  await f.click(parent+' [data-to=fold]');
  assert.equal(f.counts().reads,reads);
  assert.equal(f.el.querySelector('[data-level="2"]'),null);
  assert.equal(f.query('[data-view-count]').textContent,'2');
  await f.click('[data-tab=today]');
  assert.equal(f.el.querySelector('[data-level]'),null);
  assert.match(f.query('[data-results]').textContent!,/校对/);
  await f.click('[data-tab=all]');
  assert.equal(f.query('[data-to=fold]').getAttribute('aria-expanded'),'false');
  await f.click('[data-to=search]');
  (f.query('[data-query]') as HTMLInputElement).value='校对';
  await f.click('[data-search] [type=submit]');
  assert.match(f.query('[data-results]').textContent!,/校对/);
  assert.equal(f.el.querySelector('[data-level]'),null);
  await f.click('[data-to=end-search]');
  await f.click('[data-to=fold]');
  await f.click('[data-level="2"] [data-to=toggle]');
  assert.equal(f.query('[data-progress]').textContent,'1/1');
  assert.equal(f.query('[data-view-count]').textContent,'1');
  assert.equal(f.el.querySelector('[data-to=fold]'),null);
  await f.click('[data-to=undo]');
  assert.equal(f.query('[data-progress]').textContent,'0/1');
  assert.ok(f.query('[data-level="2"]'));
});

test('子任务浮窗保留原来的父级、日期与输入框，取消回到当前项目',async t=>{
  const f=fixture({workId:work});
  t.after(async()=>{await f.panel.dispose();f.dom.window.close();});
  await f.idle();await f.add('编辑',true);
  await f.click('[data-to=quick-child]');
  const title=f.input;
  assert.equal(f.query('[data-task-window]').getAttribute('aria-label'),'新建子任务');
  await f.click('[data-task-window] [data-to=due-tomorrow]');
  title.value='发出邀请';
  await f.click('[data-to=quick-child]');
  assert.match(f.query('[data-todo-notice]').textContent!,/请先/);
  assert.equal(f.panel.canLeave(true),false);
  assert.ok(title.isConnected);
  assert.equal(title.value,'发出邀请');
  assert.ok(f.el.querySelector('dialog[data-task-window=add]'));
  await f.click('.to-submit');
  assert.equal(f.rows[1].parentId,f.rows[0].id);
  assert.equal((await f.service.read()).items[f.rows[1].id].due,dayOffset(1));
  await f.click('[data-to=quick-child]');
  await f.click('[data-to=cancel-child]');
  assert.equal(f.el.querySelector('dialog[data-task-window=add]'),null);
  assert.equal(f.input.value,'');
});

test('拖动调整项目任务层级，拒绝循环和外部拖入，键盘可提升或缩进',async t=>{
  const f=fixture({workId:work});
  t.after(async()=>{await f.panel.dispose();f.dom.window.close();});
  await f.idle();await f.add('编写摘要',true);await f.add('发布报告');
  const row=(i:number)=>f.query('[data-id="'+f.rows[i].id+'"] .to-task');
  const drag=(el:Element,type:string)=>el.dispatchEvent(new f.dom.window.Event(type,{bubbles:true,cancelable:true}));
  drag(row(0),'drop');await f.idle();
  assert.equal(f.rows[0].parentId,undefined);
  drag(row(0),'dragstart');drag(row(1),'dragover');
  assert.ok(f.query('[data-drop-on]'));
  drag(row(1),'drop');await f.idle();
  assert.equal(f.rows[0].parentId,f.rows[1].id);
  assert.equal(f.el.querySelector('[data-moving]'),null);
  const writes=f.counts().writes;
  drag(row(1),'dragstart');drag(row(0),'drop');await f.idle();
  assert.equal(f.counts().writes,writes);
  assert.match(f.query('[data-todo-notice]').textContent!,/子任务/);
  const adjust=async(key:string)=>{
    row(0).dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{bubbles:true,altKey:true,key}));
    await f.idle();
  };
  await adjust('ArrowLeft');
  assert.equal(f.rows[0].parentId,undefined);
  await adjust('ArrowRight');
  assert.equal(f.rows[0].parentId,f.rows[1].id);
  drag(row(0),'dragstart');drag(f.query('[data-tree-root]'),'drop');await f.idle();
  assert.equal(f.rows[0].parentId,undefined);
  await f.click('[data-to=select]');
  assert.equal(f.el.querySelector('[draggable=true]'),null);
});

test('项目页末展开跨页任务，可返回父级，收起后仅保留一页',async t=>{
  const f=fixture({workId:work});
  t.after(async()=>{await f.panel.dispose();f.dom.window.close();});
  await f.idle();
  for(let n=0;n<120;n++)f.rows.push({
    id:id(n+100),rootId,box,done:false,title:'步骤 '+n,updated:'',
    ...(n>=48?{parentId:id(100)}:{}),
  });
  f.service.read=async()=>({schema:1,inbox:{id:rootId,box,title:'收集箱'},scopes:[],
    items:Object.fromEntries(f.rows.map(row=>[row.id,{workId:work,rootId,box}]))});
  await f.click('[data-to=reload]');
  assert.equal(f.el.querySelectorAll('[data-level]').length,48);
  assert.equal(f.query('[data-progress]').textContent,'0/72');
  await f.click('[data-to=fold]');
  assert.equal(f.el.querySelectorAll('[data-level="2"]').length,48);
  assert.equal(f.query('[data-view-count]').textContent,'120');
  await f.click('[data-to=next]');
  assert.equal(f.el.querySelectorAll('[data-level="2"]').length,24);
  await f.click('[data-to=branch-up]');
  assert.equal(f.doc.activeElement?.closest('article')?.dataset.id,id(100));
  await f.click('[data-to=fold]');
  assert.equal(f.el.querySelector('[data-to=next]'),null);
  assert.equal(f.el.querySelectorAll('[data-level]').length,48);
  await f.panel.dispose();
  assert.equal(f.counts().listeners,0);
});

test('项目任务编辑复用前置选择，勾选可保存，关闭不再保留候选，移至收集箱解除依赖',async t=>{
  const f=fixture({workId:work});t.after(()=>f.dom.window.close());
  await f.idle();await f.add('采访',true);await f.add('整理采访稿');
  const [parent,child]=f.rows;
  const edit='article[data-id="'+child.id+'"] [data-to=edit]';
  await f.click(edit);
  const options=f.query('.to-dependencies') as HTMLDetailsElement;
  assert.ok(options&&!options.hidden);
  assert.equal(options.querySelector('input'),null);
  options.open=true;await new Promise(r=>setTimeout(r,10));
  await f.click('[data-predecessor="'+parent.id+'"]');
  options.open=false;await new Promise(r=>setTimeout(r,10));
  assert.equal(options.querySelector('input'),null);
  await f.click('[data-edit] [type=submit]');
  assert.deepEqual((await f.service.read()).items[child.id].dependsOn,[parent.id]);
  await f.click(edit);
  if(!f.query('[data-to=works]').hidden)await f.click('[data-to=works]');
  const owner=f.query('[data-edit] [name=work]') as HTMLSelectElement;
  owner.value='';owner.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  assert.equal(f.query('.to-dependencies').hidden,true);
  const reads=f.counts().reads;
  await f.click('[data-edit] [type=submit]');
  assert.match(f.query('[data-move-warning]').textContent!,/移至收集箱.*解除 1 条任务依赖/);
  assert.equal(f.doc.activeElement,f.query('[data-move-cancel]'));
  await f.click('[data-move-cancel]');
  assert.equal(f.counts().reads,reads);
  assert.deepEqual((await f.service.read()).items[child.id].dependsOn,[parent.id]);
  assert.equal(f.doc.activeElement,f.query('[data-edit] [type=submit]'));
  assert.equal(owner.value,'');
  await f.click('[data-edit] [type=submit]');
  await f.click('[data-move-accept]');
  assert.equal((await f.service.read()).items[child.id]?.dependsOn,undefined);
  assert.match(f.query('[data-todo-notice]').textContent!,/解除 1 条跨项目依赖/);
  await f.panel.dispose();
});


test('批量分配项目只提示会解除的关系，取消保留勾选，整组迁移不打断',async t=>{
  const other=id(8);
  const f=fixture({workId:work},undefined,{works:async()=>[{id:work,title:'项目一'},{id:other,title:'项目 <img>'}]});
  t.after(()=>f.dom.window.close());
  await f.idle();await f.add('方案',true);await f.add('审核');await f.add('提交');
  const [a,b,c]=f.rows;
  const relate=async(from:string,to:string,kind:'link'|'dependency')=>f.service.applyRelation(
    await f.service.previewRelation({from,to,kind,workId:work,remove:false}));
  await relate(a.id,b.id,'link');
  await relate(b.id,c.id,'dependency');
  await f.click('[data-to=reload]');
  await f.click('[data-to=select]');
  await f.click('article[data-id="'+b.id+'"] [data-mark]');
  const operation=f.query('[data-operation]') as HTMLSelectElement;
  operation.value='work';operation.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));await f.idle();
  const destination=f.query('[data-batch-value] select') as HTMLSelectElement;
  destination.value=other;
  const reads=f.counts().reads;
  await f.click('[data-to=batch-save]');
  assert.match(f.query('[data-move-warning]').textContent!,/项目 <img>.*解除 1 条任务依赖和1 条普通关联/);
  assert.equal(f.el.querySelector('[data-move-warning] img'),null);
  f.query('[data-move-cancel]').dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  await f.idle();
  assert.equal(f.el.querySelector('[data-move-warning]'),null);
  assert.equal(f.counts().reads,reads);
  assert.equal(f.el.querySelectorAll('[data-mark]:checked').length,1);
  assert.equal((await f.service.read()).items[b.id].workId,work);
  assert.equal(destination.value,other);
  await f.click('[data-all-page]');
  await f.click('[data-to=batch-save]');
  assert.equal(f.el.querySelector('[data-move-warning]'),null);
  const {items}=await f.service.read();
  assert.ok(f.rows.every(row=>items[row.id].workId===other));
  assert.deepEqual(items[a.id].related,[b.id]);
  assert.deepEqual(items[c.id].dependsOn,[b.id]);
  await f.panel.dispose();
});

test('批量移到收集箱会解除组内关系，关闭面板期间取消确认，不写入',async t=>{
  const f=fixture({workId:work});t.after(()=>f.dom.window.close());
  await f.idle();await f.add('采访',true);await f.add('撰稿');
  const [a,b]=f.rows;
  await f.service.applyRelation(await f.service.previewRelation({from:a.id,to:b.id,kind:'link',workId:work,remove:false}));
  await f.click('[data-to=reload]');await f.click('[data-to=select]');await f.click('[data-all-page]');
  const operation=f.query('[data-operation]') as HTMLSelectElement;
  operation.value='work';operation.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));await f.idle();
  (f.query('[data-batch-value] select') as HTMLSelectElement).value='inbox';
  await f.click('[data-to=batch-save]');
  assert.match(f.query('[data-move-warning]').textContent!,/解除 1 条普通关联/);
  const accept=f.query('[data-move-accept]');
  await f.panel.dispose();accept.click();
  const {items}=await f.service.read();
  assert.deepEqual(items[a.id].related,[b.id]);
  assert.equal(items[b.id].workId,work);
  assert.equal(f.doc.querySelector('[data-move-warning]'),null);
});

test('移除一个收集来源时，双击不应误移下一篇文档，原任务与项目归属仍在',async t=>{
  const f=fixture({view:'all'});t.after(()=>f.dom.window.close());
  await f.idle();
  for(const n of [21,22]){
    const source=id(n);
    await f.service.setScope({kind:'document',id:source,box,title:'资料'+n},true);
    const row={id:id(100+n),rootId:source,box,title:'记录'+n,done:false,updated:''};
    f.rows.push(row);
    await f.service.update(row,{workId:work,due:todayKey(),deadline:''});
  }
  const before=(await f.service.read()).items;
  await f.click('[data-to=settings]');
  await f.click('[data-to=remove]');
  f.query('[data-to=remove]').dispatchEvent(new f.dom.window.MouseEvent('click',{bubbles:true,detail:2}));
  await f.idle();
  const current=await f.service.read();
  assert.deepEqual(current.scopes.map(s=>s.id),[id(22)]);
  assert.deepEqual(current.items,before);
  assert.deepEqual(f.rows.map(r=>r.title),['记录21','记录22']);
  await f.click('[data-to=settings]');
  assert.equal(f.el.querySelectorAll('article').length,1);
  assert.equal(f.query('article').dataset.id,id(122));
});

test('任务编辑到一半切换收集范围或刷新时，先提示处理草稿',async t=>{
  const f=fixture({view:'all'});t.after(()=>f.dom.window.close());await f.idle();
  await f.add('阅读日记',true);
  await f.click('[data-to=edit]');
  const note=f.query('[data-edit] [name=note]') as HTMLTextAreaElement;
  note.value='这段记录还没保存';
  note.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  for(const action of ['settings','reload','edit']){
    await f.click('[data-to='+action+']');
    assert.ok(f.query('[data-settings]').hidden);
    assert.equal(f.query('[data-edit] [name=note]'),note);
    assert.equal(note.value,'这段记录还没保存');
    assert.match(f.query('[data-todo-notice]').textContent!,/先保存或取消/);
  }
  await f.click('[data-to=cancel]');
  await f.click('[data-to=settings]');
  assert.equal(f.query('[data-settings]').hidden,false);
});

test('阅读摘录创建任务保留项目、原文块和字面日期，不提前创建或自动排期',async t=>{
  const f=fixture({workId:work,compose:true,draft:'今天讨论日期格式',blockId:id(80)});
  t.after(()=>f.dom.window.close());await f.idle();
  assert.equal(f.input.value,'今天讨论日期格式');assert.equal(f.rows.length,0);
  assert.match(f.query('[data-to=assign]').textContent!,/实例工作区/);
  (f.query('[data-destination]') as HTMLSelectElement).value=box;
  await f.click('.to-submit');
  assert.equal(f.rows[0].title,'今天讨论日期格式');
  const saved=(await f.service.read()).items[f.rows[0].id];
  assert.equal(saved.source,id(80));assert.equal(saved.workId,work);assert.ok(!saved.due);
  assert.equal(saved.deadline,undefined);assert.equal(saved.category,undefined);
  assert.match(f.doc.querySelector('[data-create-receipt]')!.textContent!,/实例工作区.*无标签.*查看任务/);
  const view=f.doc.querySelector<HTMLButtonElement>('[data-create-receipt] [data-view-task]')!;
  assert.equal(view.dataset.viewTask,f.rows[0].id);
  view.click();await f.idle();assert.deepEqual(f.opened,[f.rows[0].id]);
  assert.equal(f.doc.querySelector('[data-create-receipt]'),null);
});

test('清空任务关键词立即恢复结果且保持搜索模式和新建草稿',async t=>{
  const f=fixture({blockId:id(77),text:'合同复核'});t.after(()=>f.dom.window.close());
  await f.idle();
  await f.add('合同复核',true);await f.add('联系客户');
  f.input.value='新建内容';
  await f.click('[data-to=search]');
  const input=f.query('[data-query]') as HTMLInputElement;
  input.value='合同';
  await f.click('[data-search] [type=submit]');
  assert.equal(f.el.querySelectorAll('article').length,1);
  await f.click('[data-query] + [data-search-clear]');
  assert.equal(input.value,'');
  assert.equal(f.doc.activeElement,input);
  assert.equal(f.query('[data-search]').hidden,false);
  assert.equal(f.el.querySelectorAll('article').length,2);
  assert.equal(f.input.value,'新建内容');
});
