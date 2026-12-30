import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {bindDates} from '../src/work/date-menu.ts';

function setup(t:TestContext,props='',topLayer=true){
  const dom=new JSDOM('<form><label>计划日期<input type="date" value="2028-03-31" '+props+'></label><button>保存</button></form>');
  const doc=dom.window.document,field=doc.querySelector('input')!,form=doc.querySelector('form')!;
  if(topLayer)dom.window.HTMLElement.prototype.showPopover=()=>{};
  bindDates(form);
  const key=(key:string,altKey=false)=>{
    const event=new dom.window.KeyboardEvent('keydown',{bubbles:true,cancelable:true,key,altKey});
    doc.activeElement!.dispatchEvent(event);return event;
  };
  const popup=()=>doc.querySelector<HTMLElement>('.sac-date-menu');
  const date=(day:string)=>doc.querySelector<HTMLButtonElement>('[data-day-key="'+day+'"]');
  t.after(()=>dom.window.close());
  return {key,popup,date,field,form,doc};
}

test('手填日期保留，跨月移动只在确定时同步，支持闰日、键盘与清空',t=>{
  const f=setup(t);
  const events:string[]=[];
  f.form.onchange=()=>events.push('change');
  f.form.oninput=()=>events.push('input');
  assert.equal(f.popup(),null);
  f.field.focus();
  assert.equal(f.key('ArrowDown').defaultPrevented,false);
  assert.ok(f.key('ArrowDown',true).defaultPrevented);
  assert.equal(f.doc.activeElement,f.date('2028-03-31'));
  assert.equal(f.date(f.field.value)!.getAttribute('aria-pressed'),'true');
  f.key('PageUp');
  assert.equal(f.doc.activeElement,f.date('2028-02-29'));
  f.key('ArrowRight');
  assert.equal(f.doc.activeElement,f.date('2028-03-01'));
  f.popup()!.querySelector<HTMLButtonElement>('[data-month="-1"]')!.click();
  assert.equal(f.doc.activeElement,f.date('2028-02-01'));
  assert.equal(f.field.value,'2028-03-31');
  assert.deepEqual(events,[]);
  f.date('2028-02-29')!.click();
  assert.equal(f.doc.activeElement,f.field);
  assert.equal(f.field.value,'2028-02-29');
  assert.equal(f.popup(),null);
  assert.deepEqual(events,['input','change']);
  f.key('F4');f.date('')!.click();
  assert.equal(f.field.value,'');
  assert.deepEqual(events,['input','change','input','change']);
});

test('遵守日期范围及必填，Esc 或焦点离开关闭弹层且不更改日期',t=>{
  const f=setup(t,'min="2028-03-29" max="2028-04-02" required');
  f.field.focus();f.key('F4');
  assert.equal(f.date(''),null);
  assert.equal(f.date('2028-03-28')!.disabled,true);
  f.key('ArrowUp');
  assert.equal(f.doc.activeElement,f.date('2028-03-29'));
  f.key('PageDown');
  assert.equal(f.doc.activeElement,f.date('2028-04-02'));
  f.form.onkeydown=()=>assert.fail('Escape 不应一并关闭外层的任务表单');
  assert.ok(f.key('Escape').defaultPrevented);
  assert.equal(f.popup(),null);
  assert.equal(f.doc.activeElement,f.field);
  f.form.onkeydown=null;
  f.key('F4');const popup=f.popup()!;
  f.form.querySelector<HTMLButtonElement>('button:not([type])')!.focus();
  assert.equal(popup.isConnected,false);
  assert.equal(f.field.getAttribute('aria-expanded'),'false');
  assert.equal(f.field.value,'2028-03-31');
});

test('没有顶层弹出能力时保留系统日期选择和手动输入',t=>{
  const f=setup(t,'',false);
  f.field.focus();
  assert.equal(f.field.type,'date');
  assert.equal(f.field.hasAttribute('data-date-picker'),false);
  assert.equal(f.key('ArrowDown',true).defaultPrevented,false);
  assert.equal(f.popup(),null);
});

test('窗口缩放时日历弹层避开窗口按钮，保留选中日与键盘焦点，关闭后释放',t=>{
  const f=setup(t),win=f.doc.defaultView!;
  Object.assign(win,{innerWidth:230,innerHeight:430});
  const controls=f.doc.createElement('div');controls.id='windowControls';f.doc.body.prepend(controls);
  controls.getBoundingClientRect=()=>new win.DOMRect(130,0,100,43.5);
  let reads=0;
  f.field.getBoundingClientRect=()=>{reads++;return new win.DOMRect(96,274,130,30);};
  f.field.focus();f.key('F4');
  const popup=f.popup()!;
  assert.equal(popup.style.width,'214px');
  assert.equal(popup.style.left,'8px');
  assert.equal(popup.style.maxHeight,'218px');
  assert.equal(popup.style.bottom,'160px');
  Object.assign(win,{innerHeight:730});win.dispatchEvent(new win.Event('resize'));
  assert.equal(popup.style.top,'308px');
  assert.equal(popup.style.maxHeight,'320px');
  assert.equal(f.doc.activeElement,f.date('2028-03-31'));
  f.key('Escape');
  const last=reads;win.dispatchEvent(new win.Event('resize'));
  assert.equal(reads,last);
  assert.equal(f.doc.activeElement,f.field);
});

test('点日期菜单外只关闭日期，不触发后面的保存，滚轮不传到父表单',t=>{
  const f=setup(t);f.field.focus();f.key('F4');
  const win=f.doc.defaultView!,save=f.form.querySelector<HTMLButtonElement>('button:not([type])')!;
  let hits=0;f.form.onsubmit=e=>{e.preventDefault();hits++;};
  assert.equal(save.dispatchEvent(new win.WheelEvent('wheel',{bubbles:true,cancelable:true})),false);
  save.dispatchEvent(new win.Event('pointerdown',{bubbles:true,cancelable:true}));save.click();
  assert.equal(hits,0);assert.equal(f.popup(),null);assert.equal(f.doc.activeElement,f.field);
  save.click();assert.equal(hits,1);
});
