import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {timeFields,timeFieldValues,bindTimeFields,refreshTimeFields,focusTimeError} from '../src/todos/time-fields.ts';
import {dayOffset,todayKey} from '../src/todos/date.ts';

function fixture(t:TestContext,calendar=false,m?:Parameters<typeof timeFields>[0]){
  const dom=new JSDOM('<form></form>');
  t.after(()=>dom.window.close());
  const form=dom.window.document.querySelector('form')!;
  const reset=()=>{
    form.innerHTML=(calendar?'<input name="date" type="date"><input name="allDay" type="checkbox"><input name="start" type="time" value="09:00">':
      '<input name="day" type="date"><input name="clock" type="time">')+'<input name="endDay" type="date">'+timeFields(m);
    bindTimeFields(form);
  };
  const get=(key:string)=>form.querySelector<HTMLInputElement>('[name="'+key+'"]')!;
  const set=(key:string,value:string)=>{
    get(key).value=value;
    get(key).dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  };
  const hint=()=>form.querySelector('[data-time-preview]')!.textContent!;
  const summary=()=>form.querySelector('summary span')!.textContent!;
  reset();
  return {form,get,set,reset,hint,summary,values:()=>timeFieldValues(form)};
}

test('只在指定星期时展示星期选择，按周一至周日保存，恢复时仍可编辑',t=>{
  for(const calendar of [false,true]){
    const f=fixture(t,calendar);
    f.set(calendar?'date':'day','2031-04-14');
    assert.equal(f.hint(),'');
    assert.equal(f.get('repeatWeekday'),null);
    assert.equal(f.get('repeatInterval'),null);
    f.set('repeat','week-12345');
    assert.equal(f.values().repeat,'week-12345');
    assert.match(f.summary(),/周一至周五/);
    f.set('repeat','week-custom');
    assert.throws(f.values,/至少/);
    focusTimeError(f.form);
    assert.equal(f.form.ownerDocument.activeElement,f.get('repeatWeekday'));
    const days=f.form.querySelectorAll<HTMLInputElement>('[name=repeatWeekday]');
    assert.equal(days.length,7);
    for(const n of [5,1,3])days[n-1].click();
    assert.equal(f.values().repeat,'week-135');
    assert.match(f.summary(),/每周一、三、五/);
    assert.match(f.hint(),/下次 .*04-16 周三/);
    f.set('repeat','');
    assert.equal(f.values().repeat,undefined);
    assert.equal(f.hint(),'');
    assert.equal(days[0].closest<HTMLElement>('.to-repeat-week')!.hidden,true);
    f.set('repeat','week-custom');
    assert.equal(f.values().repeat,'week-135');
    const saved=fixture(t,calendar,f.values());
    assert.equal(saved.get('repeat').value,'week-custom');
    assert.equal(saved.values().repeat,'week-135');
    assert.equal(saved.form.querySelectorAll('[name=repeatWeekday]:checked').length,3);
  }
});

test('完成后间隔支持 1 至 365 天，非法间隔不写入，切换到预设不丢草稿',t=>{
  const f=fixture(t,false,{repeat:'after-12',deadline:'2031-04-14'});
  assert.equal(f.get('repeat').value,'after-custom');
  assert.equal(f.get('repeatInterval').value,'12');
  assert.equal(f.values().repeat,'after-12');
  for(const value of ['','-3','0','366','1000','1.5','2e2']){
    f.set('repeatInterval',value);
    assert.throws(f.values,/365/);
    assert.match(f.hint(),/365/);
  }
  focusTimeError(f.form);
  assert.equal(f.form.ownerDocument.activeElement,f.get('repeatInterval'));
  for(const value of ['1','3','365']){
    f.set('repeatInterval',value);
    assert.equal(f.values().repeat,'after-'+value);
    assert.match(f.hint(),/若今天完成，下次/);
    assert.ok(f.hint().includes(dayOffset(Number(value),todayKey()).slice(5)));
  }
  f.set('repeat','after-7');assert.equal(f.values().repeat,'after-7');
  f.set('repeat','after-custom');assert.equal(f.values().repeat,'after-365');
});

test('任务及日历共用本机时间预览，跨日、全天和快捷改期不使用失效的时间',t=>{
  for(const calendar of [false,true]){
    const f=fixture(t,calendar);
    const day=calendar?'date':'day';
    f.set('reminder','plan-60');
    assert.match(f.hint(),/先设置计划日期/);
    f.set(day,'2031-04-14');
    f.set(calendar?'start':'clock','00:10');
    assert.match(f.hint(),/04-13 23:10/);
    if(calendar)f.get('allDay').click();
    else f.set('clock','');
    assert.match(f.hint(),/04-14 08:00/);
    f.get(day).value='2031-04-15';
    refreshTimeFields(f.form);
    assert.match(f.hint(),/04-15 08:00/);
    f.set('reminder','deadline-1440');
    assert.match(f.hint(),/先设置截止日期/);
    f.set('deadlineDay','2031-05-01');
    f.set('deadlineClock','09:20');
    assert.match(f.hint(),/04-30 09:20/);
    assert.match(f.summary(),/截止前 1 天/);
    assert.equal(f.values().deadline,'2031-05-01T09:20');
    f.set('deadlineDay','');
    assert.throws(f.values,/截止时间/);
  }
});

test('重复预览随结束日期更新，跨年保持区间天数，计划提醒仍以开始日期为准',t=>{
  for(const calendar of [false,true]){
    const f=fixture(t,calendar);
    f.set(calendar?'date':'day','2030-12-24');
    f.set('repeat','weekly');
    f.set('reminder','plan');
    f.set('endDay','2030-12-26');
    assert.match(f.hint(),/12-24.*12-31 周二–.*01-02 周四/);
    f.set('endDay','2030-12-23');
    assert.match(f.hint(),/结束日期不能早于开始日期/);
    f.set('endDay','');
    assert.doesNotMatch(f.hint(),/周二–/);
  }
});

test('短月显示原月末锚点，只在编辑日期真的改变时改用新日期',t=>{
  const f=fixture(t,false,{due:'2031-02-28',deadline:'',repeat:'monthly',repeatDay:31});
  f.set('day','2031-02-28');
  assert.match(f.hint(),/03-31/);
  f.set('day','2031-02-20');
  assert.match(f.hint(),/03-20/);
});

test('反复替换添加表单的时间区域后只有一份监听，不会把上一项的规则带进来',t=>{
  const f=fixture(t);
  const handlers=new Set<unknown>();
  const original=f.form.addEventListener.bind(f.form);
  f.form.addEventListener=(name:string,listener:EventListenerOrEventListenerObject,opts?:AddEventListenerOptions|boolean)=>{
    handlers.add(listener);
    original(name,listener,opts);
  };
  for(let i=0;i<20;i++){
    f.set('repeat','week-custom');
    f.get('repeatWeekday').click();
    f.reset();
    assert.equal(f.get('repeatWeekday'),null);
    assert.equal(f.values().repeat,undefined);
  }
  assert.equal(handlers.size,1);
});

test('提醒和重复缺少日期时聚焦对应输入框，支持日历与任务表单',t=>{
  for(const calendar of [false,true]){
    const f=fixture(t,calendar);
    for(const [reminder,field] of [['deadline-1440','deadlineDay'],['plan-60',calendar?'date':'day'],['',calendar?'date':'day']]){
      f.set('repeat','weekly');f.set('reminder',reminder);
      focusTimeError(f.form);
      assert.equal(f.form.ownerDocument.activeElement,f.get(field));
    }
  }
});
