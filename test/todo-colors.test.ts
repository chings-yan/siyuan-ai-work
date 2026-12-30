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
