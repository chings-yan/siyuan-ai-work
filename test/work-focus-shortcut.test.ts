import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
import {JSDOM} from 'jsdom';
import {WorkFocusTimer,projectFocus} from '../src/work/focus-timer.ts';
import {WorkFocusShortcut} from '../src/work/focus-shortcut.ts';

const a='20261203000000-alpha01', b='20261203000000-bravo02';
const tick=()=>new Promise<void>(done=>setTimeout(done,0));
function setup(t:TestContext, nativeDiv=false){
  const launcher=nativeDiv?'<div id="clock"></div>':'<button id="clock"></button>';
  const dom=new JSDOM(launcher+'<article contenteditable="true">正在写的段落</article>',{pretendToBeVisual:true});
  const doc=dom.window.document,button=doc.querySelector<HTMLElement>('#clock')!;
  const data=new Map<string,unknown>();let writes=0;
  const timer=new WorkFocusTimer({pluginName:'test-'+crypto.randomUUID(),hasWork:async id=>[a,b].includes(id),
    storage:{loadData:async k=>structuredClone(data.get(k)),saveData:async(k,v)=>{data.set(k,structuredClone(v));writes++;}},
    withWriter:async(_name,fn)=>fn()});
  let owner:string|null=null;
  let works:()=>Promise<{id:string;title:string;unavailable?:boolean}[]>=async()=>[{id:a,title:'甲项目'},{id:b,title:'乙项目'}];
  const ui=new WorkFocusShortcut(button,timer,{pluginName:'test-workbench',listWorks:()=>works(),contextWork:()=>owner});
  button.addEventListener('click',()=>ui.toggle());
  const find=<T extends HTMLElement>(selector:string)=>{const el=doc.querySelector<T>(selector);assert.ok(el,selector);return el;};
  async function open(){button.click();await tick();await tick();}
  function select(id:string){const e=find<HTMLSelectElement>('[data-focus-choose-work]');e.value=id;e.dispatchEvent(new dom.window.Event('change',{bubbles:true}));}
  t.after(()=>{ui.dispose();timer.dispose();dom.window.close();});
  return {dom,doc,button,data,timer,ui,find,open,select,get writes(){return writes;},setOwner:(id:string|null)=>{owner=id;},
    setWorks:(fn:typeof works)=>{works=fn;}};
}

test('ordinary document can choose a Work, start there, and finish the same run after reopening the toolbar',async t=>{
  const h=setup(t),article=h.find('article');
  await h.open();
  const picker=h.find<HTMLSelectElement>('[data-focus-choose-work]');
  assert.equal(picker.value,'');assert.equal(h.writes,0);assert.equal(h.doc.querySelector('[data-focus-action="start"]'),null);
  h.select(a);await tick();
  h.find('[data-focus-action="start"]').click();await tick();
  assert.equal(projectFocus(await h.timer.read(),Date.now(),a).phase,'focus');
  article.dispatchEvent(new h.dom.window.Event('pointerdown',{bubbles:true}));
  assert.equal(h.doc.querySelector('[data-focus-popover]'),null);
  assert.equal(h.doc.querySelector('article'),article);assert.equal(article.textContent,'正在写的段落');
  h.setOwner(b);await h.open();
  assert.equal(h.find<HTMLSelectElement>('[data-focus-choose-work]').value,a);
  h.find('[data-focus-action="finish"]').click();await tick();
  assert.equal(projectFocus(await h.timer.read(),Date.now(),a).phase,'idle');assert.equal(h.writes,2);
  assert.ok(h.doc.querySelector('[data-focus-popover]'));
  h.doc.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(h.doc.querySelector('[data-focus-popover]'),null);assert.equal(h.doc.activeElement,h.button);
});
test('a verified current Work is the initial choice; merely looking at another Work or choosing a duration never starts it',async t=>{
  const h=setup(t);h.setOwner(b);await h.open();
  assert.equal(h.find<HTMLSelectElement>('[data-focus-choose-work]').value,b);
  h.select(a);await tick();
  const duration=h.find<HTMLSelectElement>('[data-focus-duration="focus"]');duration.value='45';duration.dispatchEvent(new h.dom.window.Event('change',{bubbles:true}));
  assert.equal(h.writes,0);assert.equal(h.doc.querySelector('[data-workspace-screen]'),null);
  h.find('[data-focus-action="start"]').click();await tick();
  assert.ok(projectFocus(await h.timer.read(),Date.now(),a).remainingMs>44*60_000);
  h.find('[data-focus-action="pause"]').click();await tick();assert.equal(projectFocus(await h.timer.read(),Date.now(),a).phase,'focus-paused');
  h.find('[data-focus-action="finish"]').click();await tick();assert.equal(projectFocus(await h.timer.read(),Date.now(),b).workMs,0);
});
test('a closed or unloaded toolbar ignores a late list and never creates a timer or restores a popup',async t=>{
  const h=setup(t);let complete!:(rows:{id:string;title:string}[])=>void;
  h.setWorks(()=>new Promise(r=>{complete=r;}));h.button.click();await tick();
  h.ui.dispose();complete([{id:a,title:'迟到的旧工作区'}]);await tick();
  assert.equal(h.doc.querySelector('[data-focus-popover]'),null);assert.equal(h.writes,0);
});

test('the native non-button toolbar can be opened by keyboard and regains focus on Escape',async t=>{
  const h=setup(t,true);
  assert.equal(h.button.tabIndex,0);
  assert.equal(h.button.getAttribute('role'),'button');
  h.button.focus();h.button.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
  await tick();assert.ok(h.find('[data-focus-popover]'));
  h.doc.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(h.doc.querySelector('[data-focus-popover]'),null);assert.equal(h.doc.activeElement,h.button);
  assert.equal(h.writes,0);
});
test('unavailable registered Works can be retried without leaving the document or writing focus state',async t=>{
  const h=setup(t);h.setWorks(async()=>[{id:a,title:'正在读取',unavailable:true}]);await h.open();
  const retry=h.find<HTMLButtonElement>('[data-focus-picker-retry]');assert.equal(retry.hidden,false);
  assert.doesNotMatch(h.find('[data-focus-picker-status]').textContent??'',/创建/);
  h.setWorks(async()=>[{id:a,title:'甲项目'}]);retry.click();await tick();
  const select=h.find<HTMLSelectElement>('[data-focus-choose-work]');assert.equal(select.disabled,false);
  assert.equal(select.value,'');assert.equal(h.writes,0);
});

test('a new focused dialog dismisses the clock without taking focus back or restarting the timer',async t=>{
  const h=setup(t);
  await h.open();h.select(a);await tick();
  const other=h.doc.createElement('button');h.doc.body.append(other);other.focus();
  assert.equal(h.doc.activeElement,other);assert.equal(h.doc.querySelector('[data-focus-popover]'),null);
  assert.equal(h.button.getAttribute('aria-expanded'),'false');assert.equal(h.writes,0);
});

test('短窗口的番茄钟避开工具栏，窗口变化重新限高，关闭后不再调整',async t=>{
  const h=setup(t),win=h.dom.window;
  const bar=h.doc.createElement('div');bar.id='toolbar';
  h.doc.body.prepend(bar);bar.append(h.button);
  let height=76;
  bar.getBoundingClientRect=()=>new win.DOMRect(0,0,320,height);
  h.button.getBoundingClientRect=()=>new win.DOMRect(260,8,32,32);
  Object.defineProperty(win,'innerWidth',{value:320});
  Object.defineProperty(win,'innerHeight',{value:240});
  await h.open();
  const popup=h.find('[data-focus-popover]');
  assert.equal(popup.style.left,'8px');
  assert.equal(popup.style.top,'82px');assert.equal(popup.style.maxHeight,'150px');
  height=32;win.dispatchEvent(new win.Event('resize'));
  assert.equal(popup.style.top,'46px');assert.equal(popup.style.maxHeight,'186px');
  h.find('[data-focus-close]').click();
  height=88;win.dispatchEvent(new win.Event('resize'));
  assert.equal(popup.style.top,'46px');assert.equal(h.writes,0);
});

test('番茄钟不拦截上层弹窗、项目下拉、子浮层或输入法的 Escape',async t=>{
  const h=setup(t),win=h.dom.window;
  await h.open();
  const clock=h.find('[data-focus-popover]'),picker=h.find<HTMLSelectElement>('[data-focus-choose-work]');
  const esc=(node:HTMLElement,composing=false)=>node.dispatchEvent(new win.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true,isComposing:composing}));
  const modal=h.doc.createElement('dialog');modal.open=true;
  const item=h.doc.createElement('button');modal.append(item);h.doc.body.append(modal);
  item.focus();item.click();
  assert.ok(clock.isConnected);
  assert.equal(esc(item),true);assert.equal(h.doc.activeElement,item);
  modal.remove();
  const popover=h.doc.createElement('section');popover.setAttribute('popover','manual');clock.append(popover);popover.append(item);
  item.focus();assert.equal(esc(item),true);assert.equal(h.doc.activeElement,item);popover.remove();
  picker.focus();
  const matches=picker.matches.bind(picker);
  picker.matches=selector=>selector===':open'||matches(selector);
  assert.equal(esc(picker),true);assert.equal(h.doc.activeElement,picker);
  picker.matches=matches;
  assert.equal(esc(picker,true),true);assert.ok(clock.isConnected);
  assert.equal(esc(picker),false);assert.equal(h.doc.activeElement,h.button);
  assert.equal(clock.isConnected,false);assert.equal(h.writes,0);
});

test('专注浮层挡住背景滚轮和关闭时同一次点击，释放后正常操作',async t=>{
  const h=setup(t);await h.open();
  const win=h.dom.window,article=h.find('article');
  let hits=0;article.onclick=()=>hits++;
  const wheel=()=>article.dispatchEvent(new win.WheelEvent('wheel',{bubbles:true,cancelable:true}));
  assert.equal(wheel(),false);
  article.dispatchEvent(new win.Event('pointerdown',{bubbles:true,cancelable:true}));
  article.click();assert.equal(hits,0);assert.equal(h.doc.activeElement,h.button);
  assert.equal(wheel(),true);article.click();assert.equal(hits,1);
});
