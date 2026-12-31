import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {markPluginRoot} from '../src/plugin-identity.ts';
import {bindCategory,categoryInput} from '../src/category.ts';
import {categoryDefault,categoryKey,taskStyle} from '../src/work/task-tint.ts';
import {TaskColors} from '../src/work/task-color.ts';
import {bindColorButton,colorButton,openTaskColors} from '../src/work/task-color-dialog.ts';

const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
function fixture(t:test.TestContext){
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true});
  const doc=dom.window.document,root=doc.querySelector('main')!;
  markPluginRoot(root,'test');
  const db={data:undefined as any,reads:0,writes:0,fail:false,
    loadData(key:string){assert.equal(key,'task-colors-v1');this.reads++;return structuredClone(this.data);},
    saveData(key:string,value:unknown){
      assert.equal(key,'task-colors-v1');if(this.fail)throw Error('private');
      this.writes++;this.data=structuredClone(value);
    }};
  const store=new TaskColors(db,'test');
  t.after(()=>{store.dispose();dom.window.close();});
  const get=(s:string)=>root.querySelector<HTMLElement>(s)!;
  const click=(s:string)=>get(s).click();
  const fill=(s:string,value:string)=>{
    const el=get(s) as HTMLInputElement;el.focus();el.value=value;
    el.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  };
  return {doc,dom,root,db,store,get,click,fill};
}

test('分类默认色稳定，分类名不作为 CSS 或 HTML 插入，自定义色优先于默认色',async t=>{
  const {store,doc,root,db}=fixture(t);
  const names=['工作','生活','健康','学习','研究','假期🌿'];
  assert.equal(new Set(names.map(categoryDefault)).size,names.length);
  for(const name of names)assert.match(categoryDefault(name),/^#[a-f0-9]{6}$/);
  assert.notEqual(categoryKey('Aa'),categoryKey('BB'));
  const tag='"><img src=x>;}';
  root.innerHTML='<article'+taskStyle({workId:'20261201000000-aaaaaaa',category:tag},'top:2px')+'></article>';
  assert.equal(root.querySelector('img'),null);
  assert.equal(getStyle().top,'2px');
  function getStyle(){return root.querySelector('article')!.style;}
  assert.ok(getStyle().getPropertyValue('--hwb-category').includes(categoryKey(tag)));
  store.attach(doc);
  const initial=await store.read();
  await store.save(initial,'category',new Map([[tag,'#0012AE'],['__proto__','#cccccc']]),()=>true);
  assert.equal(db.writes,1);
  const css=doc.querySelector('[data-task-colors]')!.textContent!;
  assert.ok(css.includes('--hwb-tag-'+categoryKey(tag)+':#0012ae'));
  assert.ok(!css.includes(tag)&&!css.includes('--hwb-task:var(--hwb-project'));
  const again=new TaskColors(db,'test');
  const saved=await again.read();again.dispose();
  assert.equal(saved.mode,'category');
  assert.equal(saved.colors.get(tag),'#0012ae');
  assert.equal(saved.colors.get('__proto__'),'#cccccc');
});

test('多个视图共用一次读取，每个文档一套样式。切换模式不重建任务，卸载清理样式',async t=>{
  const {store,doc,root,db}=fixture(t);
  const other=new JSDOM();t.after(()=>other.window.close());
  root.innerHTML='<button'+taskStyle({category:'学习'})+'></button>';
  const row=root.firstChild;
  store.attach(doc);store.attach(other.window.document);store.attach(doc);
  const initial=await store.read();
  assert.equal(initial.mode,'smart');assert.equal(db.reads,1);
  assert.equal(doc.querySelectorAll('[data-task-colors]').length,1);
  const sheet=doc.querySelector('[data-task-colors]')!;
  assert.match(sheet.textContent!,/--hwb-task:var\(--hwb-category/);
  assert.match(sheet.textContent!,/--hwb-task:var\(--hwb-project/);
  await store.save(initial,'project',new Map(),()=>true);
  assert.doesNotMatch(sheet.textContent!,/--hwb-task:var\(--hwb-category/);
  assert.equal(other.window.document.querySelector('[data-task-colors]')!.textContent,sheet.textContent);
  assert.equal(root.firstChild,row);
  store.dispose();
  assert.equal(sheet.isConnected,false);assert.equal(other.window.document.querySelector('style'),null);
});

test('并发修改按分类合并，同一分类或模式冲突时不覆盖，失败后保留原设置',async t=>{
  const {db,store}=fixture(t);
  const base=await store.read();
  await Promise.all([
    store.save(base,'category',new Map([['工作','#334455']]),()=>true),
    store.save(base,'smart',new Map([['阅读','#445566']]),()=>true)
  ]);
  const current=await store.read();
  assert.equal(current.mode,'category');assert.equal(current.colors.size,2);
  await assert.rejects(store.save(base,'project',new Map(),()=>true));
  await assert.rejects(store.save(base,'category',new Map([['阅读','#aabbcc']]),()=>true));
  await assert.rejects(store.save(current,'smart',new Map(),()=>false));
  for(const [name,value] of [['*','#224466'],['生活','#abc'],['生活','red;}'],['学习 ','#123456']])
    await assert.rejects(store.save(current,'smart',new Map([[name,value]]),()=>true));
  db.fail=true;
  await assert.rejects(store.save(current,'smart',new Map([['工作',undefined]]),()=>true));
  assert.deepEqual(await store.read(),current);assert.equal(db.writes,2);
  db.fail=false;db.data.colors.push(['工作','#aabbcc']);
  await assert.rejects(store.save(current,'smart',new Map(),()=>true));
  assert.equal(db.writes,2);
});

test('配色面板沿用选中分类，Esc 取消、保存多项、纠正错误色值、恢复默认和再次打开',async t=>{
  const {doc,dom,root,store,click,get,fill,db}=fixture(t);
  root.innerHTML=colorButton+'<select data-agenda-category><option value="*">全部分类</option><option selected>阅读</option></select>';
  store.attach(doc);bindColorButton(root,store);
  const open=async()=>{click('[data-color-settings]');await tick();};
  await open();
  assert.equal(get('[data-tag-title]').textContent,'阅读');
  click('[data-color-mode=project]');
  get('dialog').dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape'}));
  assert.equal(get('dialog'),null);assert.equal(db.writes,0);
  assert.equal(doc.activeElement,get('[data-color-settings]'));
  await open();
  click('[data-color-mode=category]');click('[data-tint]');
  const tint=get('[data-tint]').dataset.tint;
  click('[data-tag="生活"]');fill('[data-hex]','#abc');click('[data-save]');
  assert.ok(get('[role=alert]').textContent);assert.equal(db.writes,0);
  fill('[data-hex]','#FEC001');click('[data-save]');await tick();
  const saved=await store.read();
  assert.equal(db.writes,1);assert.equal(saved.mode,'category');
  assert.deepEqual([...saved.colors],[['阅读',tint],['生活','#fec001']]);
  await open();click('[data-auto]');click('[data-save]');await tick();
  assert.deepEqual([...(await store.read()).colors],[['生活','#fec001']]);
});

test('分类搜索限制渲染量，新增自选颜色可在任务表单继续选用',async t=>{
  const {root,store,doc,click,get,fill}=fixture(t);
  root.innerHTML=colorButton+categoryInput('category');
  store.attach(doc);
  openTaskColors(get('[data-color-settings]'),store,Array.from({length:500},(_,i)=>'阅读'+i));
  await tick();
  assert.equal(root.querySelectorAll('[data-tag]').length,24);
  fill('[data-find-tag]','阅读499');click('[data-tag="阅读499"]');
  fill('[data-find-tag]','新分类');click('[data-tag="新分类"]');
  fill('[type=color]','#557799');click('[data-save]');await tick();
  const input=root.querySelector<HTMLInputElement>('[name=category]')!;
  bindCategory(input,[],store);input.click();
  const option=doc.querySelector<HTMLElement>('[role=option][data-value="新分类"]')!;
  assert.ok(option.style.getPropertyValue('--hwb-category').includes(categoryKey('新分类')));
  assert.deepEqual([...(await store.read()).colors],[['新分类','#557799']]);
});

test('分类改名与删除覆盖全部归属，核对变更、防止误删、新增会恢复默认建议',async t=>{
  const {TodoService}=await import('../src/todos/service.ts');
  const f=fixture(t);
  const key=(i:number)=>'20261230120000-'+String(i).padStart(7,'0');
  const fields={rootId:key(5),box:key(6),due:'2026-12-30',category:'工作'};
  const disk=new Map<string,unknown>();
  const db={loadData:(k:string)=>structuredClone(disk.get(k)),saveData(k:string,value:unknown){disk.set(k,structuredClone(value));}};
  const state={schema:1,scopes:[],items:{[key(1)]:{...fields,workId:key(9)},[key(2)]:{...fields,note:'保持不变'}}};
  disk.set('native-todos-v1',state);
  const todos=new TodoService(db,{} as import('../src/todos/types.ts').TodoKernel);
  const store=new TaskColors(db,'test',()=>todos);t.after(()=>store.dispose());
  f.root.innerHTML=colorButton;
  const open=async()=>{openTaskColors(f.get('button'),store,['工作'],'工作');await tick();};
  await open();f.click('[data-delete]');await tick();
  assert.match(f.get('[data-tag-review]').textContent!,/2 项任务/);
  f.click('[data-back]');f.click('[data-dismiss]');assert.deepEqual(await todos.read(),state);
  const before=await store.read(),ids=await store.members('工作');
  state.items[key(3)]={...fields,note:'外部新增'};
  await assert.rejects(store.replace(before,'工作',undefined,ids,()=>true),/已变化/);
  await open();f.click('[data-delete]');await tick();f.click('[data-confirm]');await tick();
  const changed=await todos.read();
  assert.equal(changed.items[key(1)].category,undefined);
  assert.equal(changed.items[key(1)].workId,key(9));assert.equal(changed.items[key(2)].note,'保持不变');
  assert.equal(changed.items[key(3)].due,fields.due);
  assert.ok(!store.defaults().some(name=>name==='工作'));
  const again=new TaskColors(db,'test',()=>todos);
  await again.read();assert.ok(!again.defaults().some(name=>name==='工作'));
  await store.save(await store.read(),'smart',new Map([['工作','#123456']]),()=>true);
  assert.ok(store.defaults().some(name=>name==='工作'));
  disk.set('native-todos-v1',state);await open();
  f.click('[data-rename]');await tick();f.fill('[data-next-name]','办公');f.click('[data-confirm]');await tick();
  assert.equal((await todos.read()).items[key(1)].category,'办公');
  assert.equal((await store.read()).colors.get('办公'),'#123456');again.dispose();
});

test('从标签输入处仅清空本项或核对后删除全局标签，取消和持续输入不会误改任务',async t=>{
  const f=fixture(t);
  const items={one:{category:'工作'},two:{category:'工作'}};
  const changes:string[]=[];
  const api={read:async()=>({items}),replaceCategory:async(from:string)=>{changes.push(from);}};
  const store=new TaskColors(f.db,'test',()=>api as unknown as import('../src/todos/service.ts').TodoService);
  t.after(()=>store.dispose());
  f.root.innerHTML=categoryInput('category','工作');
  const input=f.get('input') as HTMLInputElement;
  bindCategory(input,['工作'],store);
  input.click();f.click('[data-value=""]');
  assert.equal(input.value,'');assert.deepEqual(changes,[]);
  const remove='[data-value="工作"] [data-delete-tag]';
  input.click();f.click(remove);await tick();
  assert.match(f.get('[data-tag-review]').textContent!,/2 项任务/);
  f.click('[data-back]');assert.equal(f.get('dialog'),null);
  assert.deepEqual(changes,[]);
  f.fill('input','新标签');
  assert.equal(f.get('[data-value="新标签"] [data-delete-tag]'),null);
  input.click();input.click();f.click(remove);await tick();
  f.click('[data-confirm]');await tick();
  assert.equal(input.value,'新标签');assert.deepEqual(changes,['工作']);
  input.click();assert.equal(f.get(remove),null);
});

test('标签筛选固定新建和管理入口，原名带入搜索并可用回车选中，管理不改变筛选',async t=>{
  const {root,store,click,get,fill,doc,dom}=fixture(t);
  const {openTagFilter}=await import('../src/work/task-project-filter.ts');
  root.classList.add('sac-work-page');
  root.innerHTML='<button id="trigger">全部标签</button>';
  const btn=root.querySelector('button')!;
  const open=()=>openTagFilter(btn,['工作'],'工作',new Map(),()=>assert.fail(),()=>{},
    (name?:string)=>openTaskColors(btn,store,['工作'],'工作',undefined,false,name));
  open();fill('[data-task-project-menu] input','面试');
  click('[data-tag-action=add]');await tick();
  assert.equal(root.querySelector('[data-task-project-menu]'),null);
  const input=get('[data-find-tag]') as HTMLInputElement;
  assert.equal(doc.activeElement,input);assert.equal(input.value,'面试');
  input.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
  assert.equal(get('[data-tag-title]').textContent,'面试');
  click('[data-save]');await tick();
  assert.ok((await store.read()).colors.has('面试'));
  open();click('[data-tag-action=manage]');await tick();
  assert.equal(get('[data-tag-title]').textContent,'工作');
  click('[data-new-label]');
  assert.equal(doc.activeElement,get('[data-find-tag]'));
  fill('[data-find-tag]','排期');click('[data-new-label]');
  assert.equal(get('[data-tag-title]').textContent,'排期');
  click('[data-dismiss]');
  assert.equal(doc.activeElement,btn);
});

function managed(t:test.TestContext){
  const f=fixture(t);
  const writes:string[]=[];
  const make=()=>new TaskColors(f.db,'test',()=>({
    read:async()=>({schema:1,scopes:[],items:{}}),
    replaceCategory:async from=>{writes.push(from);return {schema:1,scopes:[],items:{}};}
  }));
  const store=make();
  t.after(()=>store.dispose());
  return {...f,other:f.store,store,writes,make};
}

test('删除未设色的默认标签后，另一个旧窗口不能将它带回，其他编辑可合并',async t=>{
  const {store,other,db}=managed(t);
  const ok=()=>true,stale=await other.read();
  await store.replace(await store.read(),'健康',undefined,new Set(),ok);
  await assert.rejects(other.save(stale,'smart',new Map([['健康','#556677']]),ok),/其他窗口/);
  assert.equal(db.writes,1);
  assert.ok(!other.defaults().includes('健康'));
  await other.save(stale,'smart',new Map([['工作','#112233']]),ok);
  assert.ok(!other.defaults().includes('健康'));
  await other.save(await other.read(),'smart',new Map([['健康','#556677']]),ok);
  assert.ok(other.defaults().includes('健康'));
});

test('并发移除不同默认标签不互相阻塞，目标已被删除时须重新确认',async t=>{
  const {store,make,writes}=managed(t);
  const second=make();
  t.after(()=>second.dispose());
  const ok=()=>true,first=await store.read(),stale=await second.read();
  await store.replace(first,'健康',undefined,new Set(),ok);
  await second.replace(stale,'学习',undefined,new Set(),ok);
  await assert.rejects(store.replace(first,'工作','学习',new Set(),ok),/变化/);
  assert.deepEqual(writes,['健康','学习']);
  assert.deepEqual(store.defaults(),['工作','生活']);
});

test('保存后恢复默认色只改变色值，自建标签在任务输入里仍可选，删除确认说明边界',async t=>{
  const {root,store,click,fill,get,writes}=managed(t);
  root.innerHTML=colorButton+categoryInput('category');
  const open=async()=>{openTaskColors(get('[data-color-settings]'),store,[]);await tick();};
  await open();
  fill('[data-find-tag]','校对');click('[data-tag="校对"]');fill('[data-hex]','#451287');
  click('[data-save]');await tick();
  await open();click('[data-tag="校对"]');click('[data-auto]');click('[data-save]');await tick();
  assert.equal((await store.read()).colors.get('校对'),categoryDefault('校对'));
  const input=root.querySelector<HTMLInputElement>('[name=category]')!;
  bindCategory(input,[],store);input.click();click('[role=option][data-value="校对"]');
  assert.equal(input.value,'校对');
  await open();click('[data-tag="校对"]');click('[data-delete]');await tick();
  assert.match(get('[data-tag-review]').textContent!,/0 项任务.*项目标签.*思源/);
  click('[data-back]');click('[data-dismiss]');
  assert.deepEqual(writes,[]);
});

test('管理和任务输入优先命中第 500 个同前缀标签，候选不扩容',async t=>{
  const {root,store,click,fill,get}=managed(t);
  root.innerHTML=colorButton+categoryInput('category');
  const names=[...Array.from({length:499},(_,i)=>'调研'+i),'调研'];
  openTaskColors(get('[data-color-settings]'),store,names);await tick();
  fill('[data-find-tag]','调研');
  assert.equal(get('[data-tag]').dataset.tag,'调研');
  assert.equal(root.querySelectorAll('[data-tag]').length,24);
  click('[data-dismiss]');
  const input=root.querySelector<HTMLInputElement>('[name=category]')!;
  bindCategory(input,names,store);fill('[name=category]','调研');
  assert.ok(get('[role=option][data-value="调研"] [data-delete-tag]'));
  assert.ok(root.querySelectorAll('[role=option]').length<=25);
});

test('历史隐藏与已设颜色冲突时，输入名称不会自动恢复，显式恢复保留原色',async t=>{
  const {root,db,store,get,fill,click}=managed(t);
  db.data={schema:1,mode:'smart',colors:[['健康','#004499']],hidden:['健康']};
  root.innerHTML=colorButton;
  openTaskColors(get('[data-color-settings]'),store,[]);await tick();
  assert.equal(root.querySelector('[data-tag="健康"]'),null);
  fill('[data-find-tag]','健康');click('[data-tag="健康"]');
  click('[data-save]');await tick();
  assert.equal(db.writes,0);assert.ok(get('[data-hidden-tag]'));
  click('[data-restore]');click('[data-save]');await tick();
  assert.equal(db.writes,1);assert.equal(store.tint('健康'),'#004499');
  assert.ok(store.defaults().includes('健康'));
});
