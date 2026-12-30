import test from 'node:test';
import assert from 'node:assert/strict';
import {deadlineOf,inPlan,shiftEndDay,taskScheduleText,todayTime,laterTime,planEndDay} from '../src/todos/timing.ts';
import {periodWindow,periodDate} from '../src/todos/period.ts';

test('区间覆盖本周和下周，直到结束的次日才算计划已过，只有截止日期触发逾期',()=>{
  const day='2026-12-30',p={due:'2026-12-01',endDay:'2027-01-04'};
  assert.equal(planEndDay(p),p.endDay);
  assert.equal(deadlineOf(p),undefined);
  assert.equal(todayTime(p,day),day);
  assert.equal(todayTime(p,p.endDay),p.endDay);
  assert.equal(todayTime(p,'2027-01-05'),undefined);
  assert.equal(laterTime(p,day,'2027-01-02'),'2027-01-02');
  assert.equal(inPlan({deadline:day},day),false);
  const planned=(d:string)=>periodDate(p,'missed',periodWindow('missed',d));
  assert.equal(planned(p.endDay),undefined);
  assert.equal(planned('2027-01-05'),p.due);
  for(const period of ['week','nextWeek','next7'] as const){
    const span=periodWindow(period,day);
    assert.equal(periodDate(p,period,span),span.start);
  }
  const late=periodWindow('overdue',day);
  assert.equal(periodDate(p,'overdue',late),undefined);
  assert.equal(periodDate({...p,deadline:'2026-12-29'},'overdue',late),'2026-12-29');
});

test('开始日与截止日重合时仍然能看清结束日期，跨年和夏令时按自然日计算',()=>{
  const due='2026-12-30T08:00',m={due,deadline:due,endDay:'2027-01-02',endTime:'06:00'};
  const text=taskScheduleText(m,false,'2026-12-31');
  assert.match(text,/逾期 2026-12-30 08:00 · 计划 2026-12-30 08:00–2027-01-02 06:00/);
  assert.equal(shiftEndDay(m,'2027-03-13T23:45'),'2027-03-16');
  assert.equal(shiftEndDay(m,'2027-11-06T23:45'),'2027-11-09');
  assert.throws(()=>shiftEndDay(m,'9999-12-31'),/超出范围/);
});
