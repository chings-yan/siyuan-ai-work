import {test,type TestContext} from 'node:test';
import {strict as assert} from 'node:assert';
import {JSDOM} from 'jsdom';
import {WorkPage,type WorkPageActions} from '../src/work/page.ts';
import type {CatalogWork} from '../src/work/catalog.ts';
import {WorkCreateForm} from '../src/work/create-form.ts';
import type {CreateInput,WorkCreator} from '../src/work/create.ts';
import {WorkQuickPicker} from '../src/work/quick-picker.ts';

const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const noop=async()=>{};
const id=(n:number)=>'20261226000000-'+String(n).padStart(7,'0');
function work(n:number,group?:string):CatalogWork {
  return {id:id(n),record:{value:{id:id(n),title:'书目 '+n,goal:'成长',status:n%2?'active':'completed',group}},
    tasks:{value:[]},rooms:{value:[]},chats:{value:[]},documents:{value:[]},resume:{value:null}};
}
async function setup(t:TestContext,works:CatalogWork[],actions:Partial<WorkPageActions>={}){
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true});
  const root=dom.window.document.querySelector('main')!;
  let reads=0;
  const page=new WorkPage(root,{taskIntegration:false,context:null,
    catalog:{load:async()=>{reads++;return {works,continueWorks:[],recentTasks:{kind:'found',value:[]}};}},
    actions:{create:noop,enter:noop,linkDocument:noop,openDocument:noop,resume:noop,setGroup:noop,...actions}});
  t.after(()=>{page.dispose();dom.window.close();});
  await page.refresh();
  const find=(selector:string)=>{const el=root.querySelector<HTMLInputElement>(selector);assert.ok(el,selector);return el;};
  const click=(selector:string)=>find(selector).click();
  const change=(selector:string,value:string,type='change')=>{
    const el=find(selector);el.value=value;el.dispatchEvent(new dom.window.Event(type,{bubbles:true}));
  };
  const cards=()=>Array.from(root.querySelectorAll<HTMLElement>('[data-work-card]'),r=>r.dataset.workCard);
  return {root,page,dom,find,change,click,cards,reads:()=>reads};
}
const picker='[data-work-group-filter]',search='[data-work-search]',save='dialog button[type=submit]';
const move=(n:number)=>'[data-work-card="'+id(n)+'"] [data-page-action=work-group]';

test('工作区选择已有组、自建、清空和取消只作用于确认的工作区，不重复加载目录',async t=>{
  const saved:unknown[]=[];
  const f=await setup(t,[work(1),work(2)],{setGroup:async(key,next,old,current)=>{
    assert.ok(current());saved.push([key,next,old]);
  }});
  assert.ok(f.find(picker).hidden);
  f.click(move(1));f.click('[data-cancel]');
  assert.deepEqual(saved,[]);
  f.click(move(1));f.change('[data-work-group-input]','  读书  <em>  ');f.click(save);await tick();
  assert.deepEqual(saved,[[id(1),'读书 <em>',undefined]]);
  assert.equal(f.root.querySelector('em,dialog'),null);
  assert.equal(f.find(picker).hidden,false);
  assert.equal(f.dom.window.document.activeElement,f.find(move(1)));
  f.click(move(2));f.click('.sac-group-choices button');await tick();
  assert.deepEqual(saved[1],[id(2),'读书 <em>',undefined]);
  f.click(move(1));f.click('[data-remove]');await tick();
  assert.deepEqual(saved[2],[id(1),'','读书 <em>']);
  f.change(picker,'');assert.deepEqual(f.cards(),[id(1)]);
  assert.equal(f.reads(),1);
});
test('组合筛选、按组名搜索、返回和新增继承正确，异常工作区不能误归入未分组',async t=>{
  const created:unknown[]=[];
  const damaged=work(4);damaged.record={error:'不可读'};
  const f=await setup(t,[work(1,'阅读'),work(2,'阅读'),work(3),damaged,work(5,'项目')],{
    create:async(_c,_m,groups)=>{created.push(groups?.selected);}
  });
  f.change(picker,'');assert.deepEqual(f.cards(),[id(3)]);
  f.change(picker,'阅读');f.click('[data-home-status=completed]');assert.deepEqual(f.cards(),[id(2)]);
  f.change(search,'成长','input');assert.deepEqual(f.cards(),[id(2)]);
  f.click('[data-page-action=create]');await tick();assert.deepEqual(created,['阅读']);
  f.click('[data-page-action=detail]');f.click('[data-page-action=back]');
  assert.equal(f.find(picker).value,'阅读');assert.deepEqual(f.cards(),[id(2)]);
  f.change(search,'其他','input');f.click('[data-page-action=clear-filters]');
  assert.equal(f.find(picker).value,'*');assert.equal(f.cards().length,5);
  f.change(search,'项目','input');assert.ok(f.cards().includes(id(5)));assert.ok(!f.cards().includes(id(3)));
  assert.equal(f.reads(),1);
});
test('折叠大组不挂载隐藏行，搜索穿透折叠，翻页不重复组标题',async t=>{
  const f=await setup(t,Array.from({length:251},(_,i)=>work(i+1,i<210?'阅读':undefined)));
  assert.equal(f.cards().length,20);
  const toggle='[data-page-action=toggle-group][data-group="阅读"]';
  f.click(toggle);
  assert.equal(f.find(toggle).getAttribute('aria-expanded'),'false');
  assert.equal(f.cards()[0],id(211));
  assert.ok(f.cards().length<=20);
  f.click('[data-page-action=show-more]');
  assert.equal(f.root.querySelectorAll('[data-work-group-heading]').length,2);
  f.change(search,'书目 207','input');assert.deepEqual(f.cards(),[id(207)]);
  f.change(search,'','input');assert.equal(f.cards()[0],id(211));
  f.click(toggle);assert.equal(f.cards()[0],id(1));
  assert.equal(f.reads(),1);
});
test('切换页面后延迟的分组提交失效，失败不伪造分组',async t=>{
  let late:()=>boolean=()=>false,resolve!:()=>void;
  const wait=new Promise<void>(done=>{resolve=done;});
  const f=await setup(t,[work(1)],{setGroup:async(_key,_value,_old,current)=>{late=current;await wait;throw Error('分组已变更');}});
  f.click(move(1));f.change('[data-work-group-input]','阅读');f.click(save);assert.ok(late());
  f.page.show({kind:'detail',workId:id(1)});assert.ok(!late());
  resolve();await tick();f.click('[data-page-action=back]');
  assert.equal(f.root.querySelector('dialog'),null);
  assert.ok(f.find(picker).hidden);assert.doesNotMatch(f.root.textContent!,/已移至/);
});
test('创建表单自动填入所选分组，可以改名，建议文本无法注入 HTML',async t=>{
  const dom=new JSDOM('<body></body>',{pretendToBeVisual:true});
  Object.assign(globalThis,{document:dom.window.document,window:dom.window});
  let saved:CreateInput|undefined;
  const creator={taskIntegration:false,pending:async()=>[],prepare:async()=>({context:null,
    notebooks:[{id:id(1),name:'文档'}],notebookId:id(1),locationError:''}),
    submit:async(input:CreateInput)=>{saved=input;return {kind:'complete',work:{id:id(3),title:'新建'},message:'成功'};}} as unknown as WorkCreator;
  const form=new WorkCreateForm(creator,noop);
  t.after(()=>{form.dispose();dom.window.close();Reflect.deleteProperty(globalThis,'document');Reflect.deleteProperty(globalThis,'window');});
  await form.open(null,'blank',{names:['阅读','"><img src=x>'],selected:'阅读'});
  const field=document.querySelector<HTMLInputElement>('[name=group]')!;
  assert.equal(field.value,'阅读');assert.equal(document.querySelector('img'),null);
  field.focus();field.click();
  assert.equal(document.querySelector('[role=listbox] [aria-selected=true]')!.textContent,'阅读');
  assert.equal(document.querySelector('img'),null);
  field.value='项';field.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  document.querySelector<HTMLElement>('[role=option][data-value=项目]')!.click();
  assert.equal(field.value,'项目');assert.equal(document.querySelector('[role=listbox]'),null);
  document.querySelector<HTMLButtonElement>('[data-create-action=submit]')!.click();await tick();
  assert.equal(saved?.group,'项目');
});
test('侧栏按组名找工作区只筛选已读结果，原身份和跳转不变',async t=>{
  const dom=new JSDOM('<main><div data-work-quick-anchor><button data-action="work-picker"></button><section data-work-quick-menu hidden></section></div></main>',{pretendToBeVisual:true});
  const root=dom.window.document.querySelector('main')!;
  let loads=0;const entered:string[]=[];
  const picker=new WorkQuickPicker(root,{currentDocument:()=>null,currentWork:()=>null,create:noop,link:noop,browse:()=>{},status:()=>{},confirm:()=>true,
    load:async()=>{loads++;return [work(1,'阅读'),work(2,'项目')].map(row=>row.record.value!);},enter:async key=>{entered.push(key);}});
  t.after(()=>{picker.dispose();dom.window.close();});
  root.querySelector<HTMLButtonElement>('button')!.click();await tick();
  const input=root.querySelector<HTMLInputElement>('[data-quick-search]')!;input.value='项目';input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  assert.equal(root.querySelectorAll('.sac-quick-row').length,1);
  root.querySelector<HTMLButtonElement>('[data-quick-action=enter]')!.click();await tick();
  assert.deepEqual(entered,[id(2)]);assert.equal(loads,1);
});

test('分组弹窗避开标题栏，滚动遮罩不影响项目列表，关闭后释放',async t=>{
  const f=await setup(t,[work(1)]),win=f.dom.window;
  const bar=win.document.createElement('div');bar.id='toolbar';win.document.body.prepend(bar);
  let height=60;
  bar.getBoundingClientRect=()=>new win.DOMRect(0,0,810,height);
  f.click(move(1));const dialog=f.find('dialog');
  const top=()=>dialog.style.getPropertyValue('--sac-safe-top');
  assert.equal(top(),'60px');
  height=75;win.dispatchEvent(new win.Event('resize'));assert.equal(top(),'75px');
  const wheel=new win.WheelEvent('wheel',{clientY:-1,bubbles:true,cancelable:true});
  dialog.dispatchEvent(wheel);assert.equal(wheel.defaultPrevented,true);
  f.click('[data-cancel]');await tick();
  height=48;win.dispatchEvent(new win.Event('resize'));assert.equal(top(),'75px');
});
