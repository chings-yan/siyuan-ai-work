import assert from 'node:assert/strict';
import test from 'node:test';
import {CalendarHistory, type CalendarEntry} from '../src/work/calendar-history.ts';
import {loadTrend, periodBounds, shiftPeriod, type TrendPort} from '../src/work/calendar-trends.ts';

const current=()=>true;
const empty={readingMs:0,documentMs:0,inputChars:0,reading:false,document:false,due:false};

function row(kind:'reading'|'document',day:string,activeMs?:number,inputChars?:number):CalendarEntry {
  const common={day,at:0,title:'不应保留的标题',sourceId:'20241230000000-source1',activeMs,inputChars};
  return kind==='reading'?{...common,kind,workspaceId:'20241230010000-work001'}:{...common,kind};
}

test('周从本地周一开始，到周日结束；包含跨月、跨年和夏令时边界',()=>{
  const week={start:'2024-12-30',end:'2025-01-05'};
  for(const key of ['2024-12-30','2024-12-31','2025-01-01','2025-01-05'])assert.deepEqual(periodBounds('week',key),week);
  assert.deepEqual(periodBounds('week','2025-03-09'),{start:'2025-03-03',end:'2025-03-09'});
  assert.equal(shiftPeriod('week','2025-03-03',1),'2025-03-10');
  assert.equal(shiftPeriod('week','2025-11-03',-1),'2025-10-27');
  assert.equal(shiftPeriod('week','2024-12-31',2),'2025-01-14');
});

test('月和年度范围覆盖闰日，翻页保留日期并限制在目标月份内',()=>{
  assert.deepEqual(periodBounds('month','2024-02-12'),{start:'2024-02-01',end:'2024-02-29'});
  assert.deepEqual(periodBounds('month','2025-02-28'),{start:'2025-02-01',end:'2025-02-28'});
  assert.deepEqual(periodBounds('year','2024-02-29'),{start:'2024-01-01',end:'2024-12-31'});
  assert.equal(shiftPeriod('month','2024-01-31',1),'2024-02-29');
  assert.equal(shiftPeriod('month','2025-03-31',-1),'2025-02-28');
  assert.equal(shiftPeriod('month','2024-12-31',1),'2025-01-31');
  assert.equal(shiftPeriod('month','2025-01-09',-2),'2024-11-09');
  assert.equal(shiftPeriod('year','2024-02-29',1),'2025-02-28');
  assert.equal(shiftPeriod('year','2024-02-29',-4),'2020-02-29');
  assert.throws(()=>periodBounds('year','2025-02-29'),RangeError);
});

test('跨年周只查两页，按天区分阅读与文档并合计两者的输入，日期点保留旧记录及待办',async()=>{
  const reads:string[]=[],dueReads:string[][]=[];
  const result=await loadTrend({
    history:{async month(key){
      reads.push(key);
      if(key==='2024-12')return [row('reading','2024-12-29',8000,77),row('document','2024-12-30'),row('reading','2024-12-31',300,2)];
      return [row('reading','2025-01-01',1000,3),row('document','2025-01-01',600,4),
        row('reading','2025-01-01',300,1),row('reading','2025-01-05'),row('document','2025-01-06',5000,50)];
    }},
    async dueDays(start,end){
      dueReads.push([start,end]);
      return ['2024-12-29','2025-01-01','2025-01-01','2025-01-04','2025-01-06'];
    }
  },'week','2025-01-03',current);
  assert.ok(result);
  assert.deepEqual(reads,['2024-12','2025-01']);
  assert.deepEqual(dueReads,[['2024-12-30','2025-01-05']]);
  assert.equal(result.days.size,5);
  assert.deepEqual(result.days.get('2024-12-30'),{...empty,document:true});
  assert.deepEqual(result.days.get('2024-12-31'),{...empty,reading:true,readingMs:300,inputChars:2});
  assert.deepEqual(result.days.get('2025-01-01'),{reading:true,document:true,due:true,readingMs:1300,documentMs:600,inputChars:8});
  assert.deepEqual(result.days.get('2025-01-04'),{...empty,due:true});
  assert.deepEqual(result.days.get('2025-01-05'),{...empty,reading:true});
  assert.deepEqual(result.totals,{reading:true,document:true,due:true,readingMs:1600,documentMs:600,inputChars:10});
  assert.deepEqual(result.failedMonths,[]);
  assert.equal(result.dueFailed,false);
});

test('月趋势复用现有日历待写数据，清除后再次读取无缓存残留',async()=>{
  let reads=0,writes=0,raw:unknown;
  const history=new CalendarHistory({
    loadData(key){assert.equal(key,'calendar-history-v1-2024-02');reads++;return raw;},
    saveData(_,v){writes++;raw=v;}
  },()=>new Date('2024-02-29T12:00').getTime());
  history.record({kind:'document',sourceId:'20240229113000-source1',title:'文档'},{day:'2024-02-29',inputChars:21,activeMs:6300});
  const first=await loadTrend({history},'month','2024-02-09',current);
  assert.deepEqual(first?.totals,{...empty,document:true,documentMs:6300,inputChars:21});
  assert.equal(reads,1);assert.equal(writes,1);
  await history.clearMonth('2024-02');
  const cleared=await loadTrend({history},'month','2024-02-09',current);
  assert.deepEqual(cleared?.totals,empty);
  assert.equal(cleared?.days.size,0);
  assert.equal(reads,3);assert.equal(writes,2);
  await history.dispose();
});

test('年度最多逐月读取 12 页，6144 条活动仅保留每日数字及状态，避免复制标题和路径',async()=>{
  let pending=0,peak=0,dueReads=0;
  const reads:string[]=[];
  const trend=await loadTrend({
    history:{async month(key){
      reads.push(key);peak=Math.max(peak,++pending);
      await Promise.resolve();pending--;
      return Array.from({length:512},(_,i)=>{
        const item=row(i%2?'document':'reading',key+'-01',10,2);
        Object.defineProperty(item,'title',{get(){throw Error('不应访问标题');}});
        return item;
      });
    }},
    async dueDays(){dueReads++;return new Set(['2024-02-29']);}
  },'year','2024-07-03',current);
  assert.equal(peak,1);assert.equal(dueReads,1);
  assert.deepEqual(reads,Array.from({length:12},(_,i)=>'2024-'+String(i+1).padStart(2,'0')));
  assert.ok(trend);
  assert.equal(trend.days.size,13);
  assert.deepEqual(trend.days.get('2024-02-29'),{...empty,due:true});
  assert.deepEqual(trend.totals,{readingMs:30720,documentMs:30720,inputChars:12288,reading:true,document:true,due:true});
  for(const totals of trend.days.values())assert.deepEqual(Object.keys(totals).sort(),Object.keys(empty).sort());
});

test('读取失败的月份有单独标识，其他月份和待办仍可显示，待办故障也不覆盖阅读结果',async()=>{
  const history={async month(month:string){
    if(month==='2024-12')throw Error('本月文件不可读');
    return [row('reading','2025-01-01',10,1)];
  }};
  const mixed=await loadTrend({history,dueDays:async()=>['2024-12-31']},'week','2025-01-02',current);
  assert.deepEqual(mixed?.failedMonths,['2024-12']);
  assert.deepEqual(mixed?.days.get('2024-12-31'),{...empty,due:true});
  assert.deepEqual(mixed?.totals,{...empty,due:true,reading:true,readingMs:10,inputChars:1});
  const noTasks=await loadTrend({history,dueDays:async()=>{throw Error('待办读取失败');}},'week','2025-01-02',current);
  assert.deepEqual(noTasks?.failedMonths,['2024-12']);
  assert.equal(noTasks?.dueFailed,true);
  assert.deepEqual(noTasks?.totals,{...empty,reading:true,readingMs:10,inputChars:1});
  const none=await loadTrend({history},'month','2024-12-29',current);
  assert.deepEqual(none?.failedMonths,['2024-12']);
  assert.equal(none?.dueFailed,false);
});

test('未激活页面不读取；过期的成功或失败结果停止年度后续查询，取消时不提交残留汇总',async()=>{
  for(const fail of [false,true]){
    let live=false;
    const calls:string[]=[];
    const port:TrendPort={
      history:{async month(key){
        calls.push(key);
        await Promise.resolve();
        if(fail)throw Error('读取被中断');
        return [row('reading','2024-01-01',100,2)];
      }},
      async dueDays(){
        calls.push('due');
        if(fail)throw Error('待办查询已取消');
        return [];
      }
    };
    assert.equal(await loadTrend(port,'year','2024-02-29',()=>live),undefined);
    assert.deepEqual(calls,[]);
    live=true;
    const promise=loadTrend(port,'year','2024-02-29',()=>live);
    assert.deepEqual(calls.slice().sort(),['2024-01','due']);
    live=false;
    assert.equal(await promise,undefined);
    assert.equal(calls.length,2);
  }
  let live=true;
  let iterated=false;
  const end=await loadTrend({history:{month:async()=>[]},dueDays:async()=>{
    await Promise.resolve();
    live=false;
    return { *[Symbol.iterator](){iterated=true;yield '2024-01-01';} };
  }},'month','2024-01-01',()=>live);
  assert.equal(end,undefined);
  assert.equal(iterated,false);
});

test('首页直接投影统计数字，跳过弹窗所需的原始记录复制和排序',async()=>{
  let seen=0;
  const result=await loadTrend({history:{
    async month(){assert.fail('不应复制整月记录');},
    async visitCounts(month,visit){
      seen++;
      visit('reading',month+'-01',3600000,31);
      visit('document',month+'-01',60000,3);
    },
  }},'year','2028-03-01',current);
  assert.equal(seen,12);
  assert.equal(result?.days.size,12);
  assert.deepEqual(result?.totals,{readingMs:43200000,documentMs:720000,inputChars:408,reading:true,document:true,due:false});
});
