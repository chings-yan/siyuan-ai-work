import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTodoInput, todayKey } from '../src/todos/date.ts';

const now = new Date(2026, 11, 31, 23, 55); // 周四

test('按本地日历跨年，日期未指定时分则保持全天', () => {
  assert.equal(todayKey(new Date(2027, 0, 2, 0, 5)), '2027-01-02');
  assert.deepEqual(parseTodoInput(' 今天  整理材料 ', now), { title:'整理材料', due:'2026-12-31' });
  assert.deepEqual(parseTodoInput('明天下午3点联系供应商', now), { title:'联系供应商', due:'2027-01-01T15:00' });
  assert.deepEqual(parseTodoInput('后天上午9点半 复盘', now), { title:'复盘', due:'2027-01-02T09:30' });
  assert.deepEqual(parseTodoInput('明天下午两点开会', now), { title:'开会', due:'2027-01-01T14:00' });
  assert.deepEqual(parseTodoInput('明天中午十二点吃饭', now), { title:'吃饭', due:'2027-01-01T12:00' });
  assert.equal(todayKey(now), '2026-12-31');
});

test('周几含今天，下周按周一开始的下一自然周计算', () => {
  assert.deepEqual(parseTodoInput('周五提交', now), { title:'提交', due:'2027-01-01' });
  assert.equal(parseTodoInput('周四 交接', now).due, '2026-12-31');
  assert.equal(parseTodoInput('周一 交接', now).due, '2027-01-04');
  assert.equal(parseTodoInput('下周五 交接', now).due, '2027-01-08');
  assert.equal(parseTodoInput('下周一 交接', new Date(2027, 0, 3)).due, '2027-01-04');
});

test('明确日期、时分和重要标记可组合使用', () => {
  assert.deepEqual(parseTodoInput('! 2027-01-01 17:30 发报告', now), {
    title:'发报告', due:'2027-01-01T17:30', important:true,
  });
  assert.deepEqual(parseTodoInput('2028-02-29 提交', now), { title:'提交', due:'2028-02-29' });
  assert.deepEqual(parseTodoInput('！归档', now), { title:'归档', important:true });
  assert.deepEqual(parseTodoInput('明天晚上8点15分复习', now), { title:'复习', due:'2027-01-01T20:15' });
});

test('不猜测正文中的日期、时间、无效前缀、范围或缺少标题的输入', () => {
  for (const title of [
    '', '提交！', '![截图](example.png)', '讨论明天的计划', '下午3点开会', '下周出差',
    '周一到周五值班', '周五或周六出发', '明天上午9:5出发', '明天晚上12点交接',
    '2027-02-29 提交', '2027-01-015 编号', '2027-01-01 17:60 出发',
    '明天25点提交', '周五 9:5 交接', '今天', '明天下午3点', '2027-01-01 17:30',
  ]) assert.deepEqual(parseTodoInput(title, now), { title }, title);
});
