import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {bindCategory,categoryInput} from '../src/category.ts';

function setup(t:TestContext,names:readonly string[]=[],initial?:string){
  const dom=new JSDOM('<form><label>分类'+categoryInput('category',initial)+'</label><button>保存</button></form>');
  const doc=dom.window.document,field=doc.querySelector('input')!,form=doc.querySelector('form')!;
  const update=bindCategory(field,names);
  const type=(value:string,composing=false)=>{
    field.value=value;field.dispatchEvent(new dom.window.InputEvent('input',{bubbles:true,isComposing:composing}));
  };
  const key=(key:string,composing=false)=>{
    const event=new dom.window.KeyboardEvent('keydown',{bubbles:true,cancelable:true,key,isComposing:composing});
    field.dispatchEvent(event);return event;
  };
  const list=()=>doc.querySelector<HTMLElement>('[role=listbox]');
  const options=()=>[...doc.querySelectorAll<HTMLElement>('[role=option]')];
  t.after(()=>dom.window.close());
  return {key,list,options,field,doc,form,update,type};
}

test('分类只在打开时构建，支持键盘与鼠标、选中态、清空、同步表单',t=>{
  const f=setup(t,['阅读','项目'],'阅读');
  const events:string[]=[];
  f.form.onchange=()=>events.push('change');
  f.form.oninput=()=>events.push('input');
  assert.equal(f.field.list,null);
  assert.equal(f.field.getAttribute('role'),'combobox');
  assert.equal(f.list(),null);
  f.field.focus();
  assert.ok(f.key('ArrowDown').defaultPrevented);
  assert.equal(f.field.getAttribute('aria-expanded'),'true');
  assert.equal(f.field.getAttribute('aria-controls'),f.list()!.id);
  assert.equal(f.options()[0].getAttribute('aria-selected'),'true');
  f.key('ArrowDown');
  assert.equal(f.field.getAttribute('aria-activedescendant'),f.options()[1].id);
  assert.ok(f.key('Enter').defaultPrevented);
  assert.equal(f.field.value,'项目');
  assert.deepEqual(events,['input','change']);
  assert.equal(f.field.getAttribute('aria-activedescendant'),null);
  assert.equal(f.field.getAttribute('aria-expanded'),'false');
  assert.equal(f.list(),null);
  f.field.click();
  f.options().find(el=>el.dataset.value==='')!.click();
  assert.equal(f.field.value,'');
  assert.equal(f.list(),null);
  assert.equal(f.doc.activeElement,f.field);
  assert.deepEqual(events,['input','change','input','change']);
});

test('异步建议不打断中文输入，不因回车或 Escape 意外提交父对话框',t=>{
  const f=setup(t);
  let parentKeys=0;
  f.form.onkeydown=()=>parentKeys++;
  f.field.focus();
  f.type('xiang',true);
  assert.equal(f.list(),null);
  assert.equal(f.key('Enter',true).defaultPrevented,false);
  f.update(['项目','工作']);
  f.type('项',true);
  f.field.dispatchEvent(new f.doc.defaultView!.CompositionEvent('compositionend'));
  assert.deepEqual(f.options().map(o=>o.dataset.value),['项','项目','']);
  assert.equal(f.field.value,'项');
  f.update(['项目进度','项目计划']);
  assert.deepEqual(f.options().map(o=>o.dataset.value),['项','项目进度','项目计划','']);
  assert.equal(f.field.value,'项');
  assert.ok(f.key('Escape').defaultPrevented);
  assert.equal(f.list(),null);
  assert.equal(parentKeys,0);
  f.key('Escape');assert.equal(parentKeys,1);
  f.type('新分类');
  assert.ok(f.key('Enter').defaultPrevented);
  assert.equal(f.field.value,'新分类');
  assert.equal(parentKeys,1);
  f.field.click();f.key('Tab');
  assert.equal(f.list(),null);assert.equal(parentKeys,2);
});

test('大量分类仅渲染有限条，仍可查找远端名称，失焦释放选项',t=>{
  const text='"><img src=x>';
  const f=setup(t,[...Array.from({length:900},(_,i)=>'分类'+i),text]);
  f.field.focus();f.field.click();assert.equal(f.options().length,24);
  f.type('<img');
  f.options().find(el=>el.dataset.value===text)!.click();
  assert.equal(f.field.value,text);assert.equal(f.doc.querySelector('img'),null);
  f.field.click();
  const old=f.list()!;
  f.field.blur();
  assert.equal(old.isConnected,false);
  f.field.readOnly=true;
  f.field.click();assert.equal(f.list(),null);
});

test('分类弹层按标题栏下方空间翻转，外层滚动时跟随，销毁表单后不再监听',async t=>{
  const f=setup(t,['项目']),win=f.doc.defaultView!;
  Object.assign(win,{innerWidth:220,innerHeight:540});
  const bar=f.doc.createElement('div');bar.id='toolbar';f.doc.body.prepend(bar);
  bar.getBoundingClientRect=()=>new win.DOMRect(0,0,220,60);
  let top=290,reads=0;
  f.field.getBoundingClientRect=()=>{reads++;return new win.DOMRect(148,top,64,34);};
  f.field.focus();f.field.click();
  const list=f.list()!;
  assert.equal(list.style.maxHeight,'218px');
  assert.equal(list.style.bottom,'254px');
  assert.equal(list.style.left,'58px');
  top=185;
  f.form.dispatchEvent(new win.Event('scroll'));
  assert.equal(list.style.top,'223px');
  assert.equal(list.style.maxHeight,'270px');
  const measured=reads;
  list.dispatchEvent(new win.Event('scroll'));
  assert.equal(reads,measured);
  f.form.remove();await Promise.resolve();
  win.dispatchEvent(new win.Event('resize'));
  assert.equal(reads,measured);
  assert.equal(f.field.getAttribute('aria-expanded'),'false');
});

test('分类所在表单隐藏即释放浮层，下一页继续接收滚动和点击',async t=>{
  const f=setup(t),win=f.doc.defaultView!;
  const next=f.doc.createElement('button');f.doc.body.append(next);
  f.field.focus();f.field.click();
  assert.ok(f.list());f.form.hidden=true;await Promise.resolve();
  assert.equal(f.list(),null);
  for(const type of ['wheel','pointerdown'])assert.equal(next.dispatchEvent(new win.Event(type,{bubbles:true,cancelable:true})),true);
});
