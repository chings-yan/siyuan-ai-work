import {test} from 'node:test';
import assert from 'node:assert/strict';
import {advance,alarmTime,nextRepeatDay,repeatLabel,timingError,type RepeatRule} from '../src/todos/timing.ts';
import {dayOffset} from '../src/todos/date.ts';
import type {TodoMeta} from '../src/todos/service.ts';

test('每周任选的 127 种组合都从当前日期之后开始，跨年、周日和首次临时改期共用预览',()=>{
  const monday='2026-12-28';
  for(let mask=1;mask<128;mask++){
    let days='';
    for(let i=0;i<7;i++)if(mask&(1<<i))days+=String(i+1);
    const repeat:RepeatRule=`week-${Number(days)}`;
    for(let i=0;i<7;i++){
      const meta:TodoMeta={rootId:'r',box:'b',due:dayOffset(i,monday)+'T08:00',endTime:'09:30',repeat};
      assert.equal(timingError(meta),undefined);
      let after=1;
      while(!(mask&(1<<((i+after)%7))))after++;
      const expected=dayOffset(i+after,monday);
      assert.equal(nextRepeatDay(meta,false),expected);
      assert.equal(nextRepeatDay(meta,true),expected);
      const advanced=advance(meta,false);
      assert.equal(advanced.due,expected+'T08:00');
      assert.equal(advanced.endTime,meta.endTime);
    }
  }
  assert.equal(repeatLabel('week-12345'),'周一至周五');
  assert.equal(repeatLabel('week-135'),'每周一、三、五');
  assert.equal(repeatLabel('week-7'),'每周日');
  assert.equal(repeatLabel('after-3'),'完成后 3 天');
});

test('固定星期只平移计划和截止，完成后间隔从完成日算，跳过从原排期算',()=>{
  const meta={rootId:'r',box:'b',due:'2028-02-25T20:15',deadline:'2028-02-27T15:00',reminder:'deadline-60' as const};
  const next=advance({...meta,repeat:'week-135'},false,'2028-02-27');
  assert.equal(next.due,'2028-02-28T20:15');
  assert.equal(next.deadline,'2028-03-01T15:00');
  assert.equal(alarmTime(next),Date.parse('2028-03-01T14:00'));
  const after={...meta,repeat:'after-3' as const};
  assert.equal(nextRepeatDay(after,false,'2028-02-27'),'2028-03-01');
  assert.equal(advance(after,false,'2028-02-27').deadline,'2028-03-03T15:00');
  assert.equal(advance(after,true,'2028-02-27').due,'2028-02-28T20:15');
  assert.equal(nextRepeatDay({...after,repeat:'after-365'},false,'2028-02-28'),'2029-02-27');
  const only=advance({...meta,due:undefined,repeat:'week-7'},false);
  assert.equal(only.due,undefined);
  assert.equal(only.deadline,'2028-03-05T15:00');
  assert.equal(nextRepeatDay({repeat:'monthly',deadline:'2028-02-29',repeatDay:31},false),'2028-03-31');
});

test('不接受未排序或重复的星期、无效间隔与未知提醒，日期溢出不写入',()=>{
  for(const value of ['week-','week-0','week-01','week-11','week-12345677','week-8','week-21','week-14.5','week-12x','week-2 ',
    'after-0','after-01','after-366','after-1e2','after--1','after-1.5','after- 1','after-1000','toString','__proto__',false,1,null]){
    const m={due:'2028-01-01',repeat:value as RepeatRule};
    assert.match(timingError(m)!,/重复/);
    assert.equal(nextRepeatDay(m,false),undefined);
  }
  assert.equal(nextRepeatDay({repeat:'after-5'},false),undefined);
  assert.equal(nextRepeatDay({repeat:'week-2',due:'2026-02-30'},false),undefined);
  assert.equal(nextRepeatDay({repeat:'week-2',due:'9999-12-31'},false),undefined);
  assert.throws(()=>advance({rootId:'r',box:'b',repeat:'daily',due:'9999-12-30',deadline:'9999-12-31'},false),/截止日期/);
  assert.match(timingError({due:'2028-01-01',reminder:'plan-123' as any})!,/提醒/);
  assert.match(timingError({due:'2028-01-01',deadline:'',reminder:'deadline-1440'})!,/截止日期/);
});

test('提前一天按本地日历计算，覆盖夏令时开始和结束，提前一小时按实际分钟计算',()=>{
  const original=process.env.TZ;
  try{
    process.env.TZ='America/New_York';
    assert.equal(alarmTime({due:'2027-03-14T09:15',reminder:'plan-1440'}),Date.parse('2027-03-13T09:15'));
    assert.equal(alarmTime({deadline:'2027-11-07',reminder:'deadline-1440'}),Date.parse('2027-11-06T09:00'));
    assert.equal(alarmTime({due:'2027-03-14T03:10',reminder:'plan-60'}),Date.parse('2027-03-14T03:10')-3_600_000);
    assert.equal(alarmTime({due:'2027-01-01T00:15',reminder:'deadline-60'}),Date.parse('2026-12-31T23:15'));
    const m=advance({rootId:'r',box:'b',due:'2027-03-12T09:00',repeat:'week-1',deadline:'2027-03-13T18:00'},false);
    assert.equal(m.due,'2027-03-15T09:00');assert.equal(m.deadline,'2027-03-16T18:00');
  }finally{
    if(original===undefined)delete process.env.TZ;else process.env.TZ=original;
  }
});
