import {monthBars,monthTaskLimit,renderBars} from '../src/work/calendar-bars.ts';
import {monthOverview} from '../src/work/calendar-overview.ts';
import {dueDays} from '../src/work/calendar-due.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkDay,clockRange,dayKeys,visibleSlot,fieldsFor,fromMeta,minutes,moveTo,placeRows,rangeFor,
  readSchedule,readUnscheduled,selectTime,stretch,timeString,type Scheduled,type ScheduleService,
} from '../src/work/calendar-schedule.ts';
import type {TodoState} from '../src/todos/service.ts';
import type {NativeTodo,TodoQuery} from '../src/todos/types.ts';
import {monthSlots,trayView} from '../src/work/calendar-plan-view.ts';

const day='2028-02-29',next='2028-03-01',current=()=>true;
const origin={rootId:'doc',box:'box'};
const task=(id:string):NativeTodo=>({...origin,id,title:id,done:false,updated:''});
const event=(start?:number,end?:number):Scheduled=>({task:task(String(start)),slot:{day,start,end}});

test('排期按本地自然日生成完整周，含闰日、跨年、夏令时切换和月历的前后邻日',()=>{
  assert.ok(checkDay(day));
  for(const invalid of ['2027-02-29','2028-04-31','2028-02-00','2028-02-29T00:00','2028-2-2'])assert.ok(!checkDay(invalid));
  assert.deepEqual(rangeFor('day',day),{start:day,end:day});
  assert.deepEqual(rangeFor('week','2024-12-31'),{start:'2024-12-30',end:'2025-01-05'});
  assert.deepEqual(rangeFor('month',day),{start:'2028-01-31',end:'2028-03-05'});
  const six=rangeFor('month','2025-03-09');
  assert.deepEqual(six,{start:'2025-02-24',end:'2025-04-06'});
  assert.equal(dayKeys(six.start,six.end).length,42);
  assert.deepEqual(dayKeys('2025-03-08','2025-03-10'),['2025-03-08','2025-03-09','2025-03-10']);
  assert.deepEqual(dayKeys('2025-11-01','2025-11-03'),['2025-11-01','2025-11-02','2025-11-03']);
  assert.deepEqual(dayKeys(day,day),[day]);
  assert.deepEqual(dayKeys(next,day),[]);
});

test('全天、旧版单一时间和起止时间可往返，24:00 作为当日结束且不移动日期',()=>{
  for(const [due,endTime,label] of [
    [day,undefined,'全天'],[day+'T00:00',undefined,'00:00'],[day+'T09:07',undefined,'09:07'],
    [day+'T23:59','24:00','23:59–24:00'],[day+'T00:00','24:00','00:00–24:00'],
  ] as const){
    const slot=fromMeta({...origin,due,endTime});
    assert.equal(clockRange(slot),label);
    assert.deepEqual(fieldsFor(slot),{due,endTime});
  }
  assert.deepEqual(fieldsFor(undefined),{});
  for(let m=0;m<=1440;m++)assert.equal(minutes(timeString(m)),m);
});

test('空白时段点按、正反向框选和跨界拖选都会生成同日有效区间',()=>{
  assert.deepEqual(selectTime(day,551),{day,start:540,end:600});
  assert.deepEqual(selectTime(day,540,630),{day,start:540,end:630});
  assert.deepEqual(selectTime(day,630,540),{day,start:540,end:630});
  assert.deepEqual(selectTime(day,540,541),{day,start:540,end:555});
  assert.deepEqual(selectTime(day,-20,1500),{day,start:0,end:1440});
  assert.deepEqual(selectTime(day,1439),{day,start:1425,end:1440});
  assert.deepEqual(moveTo(undefined,day,546),{day,start:540,end:600});
  assert.deepEqual(moveTo({day},next,1440),{day:next,start:1425,end:1440});
});

test('跨日平移保留非整刻分钟与原始时长，越界整体回推，单点旧任务不凭空增加时长',()=>{
  const original={day,start:547,end:588};
  assert.deepEqual(moveTo(original,next,547),{day:next,start:547,end:588});
  assert.deepEqual(moveTo(original,next,562),{day:next,start:562,end:603});
  assert.deepEqual(moveTo(original,next,-15),{day:next,start:0,end:41});
  assert.deepEqual(moveTo(original,next,1440),{day:next,start:1399,end:1440});
  assert.deepEqual(moveTo({day,start:0,end:1440},next,1200),{day:next,start:0,end:1440});
  const point=moveTo({day,start:547},next,1440);
  assert.equal(point.start,1439);
  assert.equal(point.end,undefined);
  assert.deepEqual(stretch(point,1430),{day:next,start:1439,end:1440});
  assert.deepEqual(stretch(original,618),{day,start:547,end:615});
  assert.deepEqual(stretch(original,2000),{day,start:547,end:1440});
  assert.deepEqual(original,{day,start:547,end:588});
});

test('重叠任务按连通组分栏，边界相接复用空栏，后续独立任务恢复全宽',()=>{
  const rows=[event(),event(480,600),event(510,540),event(520,560),event(540,650),event(625,680),event(680,750)];
  const placements=placeRows(rows);
  assert.deepEqual(placements.map(p=>p.lanes),[3,3,3,3,3,1]);
  assert.equal(placements[1].lane,placements[3].lane);
  for(const a of placements){
    assert.ok(a.lane>=0&&a.lane<a.lanes);
    for(const b of placements){
      if(a!==b&&a.start<b.end&&b.start<a.end)assert.notEqual(a.lane,b.lane);
    }
  }
});

test('临近午夜的短任务、旧单点和同一时刻的任务都能独立点击，视觉最小高度不写回原始时间',()=>{
  const rows=[event(1410,1425),event(1438,1439),event(1439),event(1439,1440)];
  const placements=placeRows(rows);
  assert.deepEqual(placements.map(p=>p.lanes),[4,4,4,4]);
  assert.equal(new Set(placements.map(p=>p.lane)).size,4);
  for(const p of placements)assert.ok(p.end<=1440&&p.end-p.start>=20);
  assert.deepEqual(rows.map(r=>clockRange(r.slot)),['23:30–23:45','23:58–23:59','23:59','23:59–24:00']);
});

function fixture(list:(q:TodoQuery)=>NativeTodo[]){
  const queries:TodoQuery[]=[];
  const state:TodoState={schema:1,items:{},scopes:[{id:origin.rootId,kind:'document',title:'已选择的文档'}]};
  const api={read:async()=>state,kernel:{list:async(q:TodoQuery)=>{queries.push(q);return list(q);}}} as ScheduleService;
  return {api,state,queries};
}

test('跨月排期只按可见日期内的已收集 ID 核实，全天在前，按开始时间整理乱序返回值',async()=>{
  const {api,state,queries}=fixture(q=>(q.ids??[]).map(id=>({
    ...task(id),done:id==='closed',rootId:id==='moved'?'elsewhere':origin.rootId,
  })).reverse());
  state.items={
    first:{...origin,due:'2028-01-31'},last:{...origin,due:'2028-03-05'},later:{...origin,due:'2028-03-06'},
    all:{...origin,due:day},legacy:{...origin,due:day+'T08:30'},planned:{...origin,due:day+'T09:07',endTime:'10:12'},
    closed:{...origin,due:day+'T09:07'},moved:{...origin,due:day},other:{...origin,rootId:'elsewhere',due:day},
    unplanned:{...origin},
  };
  const {start,end}=rangeFor('month',day);
  const groups=await readSchedule(api,start,end,current);
  assert.equal(Number(queries.length),1);
  assert.deepEqual(queries[0].ids,['first','last','all','legacy','planned','closed','moved']);
  assert.equal(queries[0].scopes,undefined);
  assert.deepEqual([...groups.keys()].sort(),[start,day,end]);
  const rows=groups.get(day)!;
  assert.deepEqual(rows.map(r=>r.task.id),['all','legacy','planned','closed']);
  assert.deepEqual(rows.map(r=>clockRange(r.slot)),['全天','08:30','09:07–10:12','09:07']);
  assert.deepEqual(rows[2].meta,state.items.planned);
});

test('待安排仅按需查询，跳过首批已排期任务，排除已完成和已移动任务',async()=>{
  const dated=Array.from({length:32},(_,i)=>task('dated'+i));
  const {api,state,queries}=fixture(q=>q.cursor?
    [task('new'),{...task('done'),done:true},task('moved'),task('withMeta')]:dated);
  for(const t of dated)state.items[t.id]={...origin,due:'2028-07-02'};
  state.items.moved={...origin,rootId:'old'};
  state.items.withMeta={...origin,important:true,deadline:day};
  await readSchedule(api,day,next,current);
  assert.equal(Number(queries.length),0);
  const first=await readUnscheduled(api,current);
  assert.equal(Number(queries.length),2);
  assert.equal(queries[0].limit,32);
  assert.deepEqual(queries[0].scopes,state.scopes);
  assert.equal(queries[1].cursor,'dated31');
  assert.deepEqual(first?.rows.map(r=>r.task.id),['new','withMeta']);
  assert.deepEqual(first?.rows[1].meta,state.items.withMeta);
  assert.equal(first?.next,undefined);
});

test('待安排最多连查三批，超出时明确提示继续查找，切走时立即停止',async()=>{
  const tasks=Array.from({length:97},(_,i)=>task('row'+i));
  const {api,state,queries}=fixture(q=>{
    const start=q.cursor?Number(q.cursor.slice(3))+1:0;
    return tasks.slice(start,start+q.limit);
  });
  for(const t of tasks.slice(0,96))state.items[t.id]={...origin,due:day};
  const first=await readUnscheduled(api,current);
  assert.equal(queries.length,3);
  assert.deepEqual(first,{rows:[],next:'row95'});
  const hint=trayView([],first!.next);
  assert.match(hint,/继续查找/);
  assert.doesNotMatch(hint,/没有待安排|已安排/);
  const second=await readUnscheduled(api,current,first!.next);
  assert.deepEqual(second?.rows.map(r=>r.task.id),['row96']);
  assert.equal(queries.length,4);
  assert.equal(await readUnscheduled(api,()=>queries.length<5),undefined);
  assert.equal(queries.length,5);
});

test('未设置收集范围不扫描文档，关掉待排期列表时忽略未完成的查询',async()=>{
  const {api,state,queries}=fixture(()=>[task('manual')]);
  state.scopes=[];
  assert.deepEqual((await readUnscheduled(api,current))?.rows,[]);
  assert.equal(Number(queries.length),0);
  state.items.manual={...origin,manual:true};
  assert.equal(await readUnscheduled(api,()=>false),undefined);
  assert.equal(Number(queries.length),0);
  assert.equal(await readUnscheduled(api,()=>!queries.length),undefined);
  assert.equal(Number(queries.length),1);
  assert.deepEqual(queries[0].ids,['manual']);
  assert.deepEqual(queries[0].scopes,[]);
});

test('跨年任务只核实一次，按可见窗口截取，跨周分段，跨月汇总各计一项',async()=>{
  const {api,state,queries}=fixture(q=>q.ids!.map(task));
  state.items={
    long:{...origin,due:'1001-01-01',endDay:'9998-12-31'},
    other:{...origin,due:'2027-12-31',endDay:'2028-01-30'},
    outside:{...origin,due:'2028-03-02',endDay:'2028-03-15'},
  };
  const groups=await readSchedule(api,'2028-02-01',next,current);
  assert.deepEqual(queries,[{ids:['long'],limit:1}]);
  assert.equal(groups.size,30);
  assert.equal(groups.get(day)![0],groups.get(next)![0]);
  assert.match(monthOverview(day,groups),/2 月共 1 项/);
  assert.match(monthOverview(next,groups),/3 月共 1 项/);
  const bars=monthBars([...groups.keys()],date=>groups.get(date));
  assert.deepEqual(bars.flatMap(lanes=>lanes.map(c=>c.span).filter(Boolean)),[6,7,7,7,3]);
  assert.deepEqual([...await dueDays(api,day,next,current)],[day,next]);
});

test('跨日任务首尾时段各自裁剪，途中全天，横移保留准确分钟，纵移保持时长',()=>{
  const fields={due:day+'T23:17',endDay:'2028-03-02',endTime:'01:21'};
  const slot=fromMeta({...origin,...fields});
  assert.deepEqual(fieldsFor(slot),fields);
  assert.deepEqual(visibleSlot(slot,day),{day,start:1397,end:1440});
  assert.deepEqual(visibleSlot(slot,next),{day:next});
  assert.deepEqual(visibleSlot(slot,fields.endDay),{day:fields.endDay,start:0,end:81});
  assert.deepEqual(visibleSlot({...slot,end:undefined},fields.endDay),{day:fields.endDay});
  assert.deepEqual(moveTo(slot,next,1412),{day:next,endDay:'2028-03-03',start:1412,end:96});
  assert.deepEqual(moveTo(slot,next,1397),{...slot,day:next,endDay:'2028-03-03'});
  assert.deepEqual(stretch(slot,32),{...slot,end:30});
});

test('跨夜拖动可越过零点，正好抵达午夜按前一日 24:00 保存，重开不多一天',()=>{
  const slot={day,start:1380,endDay:next,end:60};
  assert.deepEqual(moveTo(slot,day,1320),{day,start:1320,end:1440});
  assert.deepEqual(moveTo(slot,day,1440),{day:next,start:0,end:120});
  assert.deepEqual(stretch(slot,0),{day,start:1380,end:1440});
  assert.deepEqual(stretch({...slot,endDay:'2028-03-02'},0),{day,start:1380,endDay:next,end:1440});
  assert.deepEqual(fieldsFor(moveTo(slot,day,1320)),{due:day+'T22:00',endTime:'24:00'});
});

test('月历按完整周分配空余行，最后一项可放下时直接显示，多余任务保留全部入口',()=>{
  const peaks=[0,1,0,0,5];
  assert.deepEqual(monthSlots(peaks,436,1024),peaks);
  assert.deepEqual(monthSlots(peaks,435,1024),[0,1,0,0,4]);
  assert.equal(monthTaskLimit(5,5),5);
  assert.equal(monthTaskLimit(6,5),4);
  assert.equal(monthTaskLimit(7,5),4);
  const busy=[15000,9000,1,0,3,20];
  const slots=monthSlots(busy,805,1200);
  assert.ok(slots[0]>3&&slots[0]<20);
  assert.ok(Math.max(slots[0],slots[1],slots[5])-Math.min(slots[0],slots[1],slots[5])<=1);
  assert.deepEqual(monthSlots(busy,0,0),[3,3,1,0,3,3]);
  assert.ok(monthSlots(busy,805,370)[0]<slots[0]);
});

test('月格第五行跨天任务保留上方空位，次日新增可补空位；空间不足时重新起条',()=>{
  const dates=[day,next,'2028-03-02'];
  const spanning:Scheduled={task:task('range'),slot:{day,endDay:dates[2]}};
  const items=[...[1,2,3,4].map(n=>event(n)),spanning];
  const bars=monthBars(dates,d=>d===day?items:d===next?[spanning]:[spanning,event(6)]);
  assert.equal(bars[0][4].span,3);
  assert.equal(bars[1][4].span,0);
  assert.equal(bars[2][0].row.task.id,'6');
  assert.equal(bars[2][4].span,0);
  assert.equal(renderBars(bars[1],()=>'-').match(/plan-gap/g)?.length,4);
  const moved=monthBars(dates,d=>d===day?items:[spanning],i=>i?3:5);
  assert.equal(moved[0][4].span,1);
  assert.equal(moved[1][0].span,2);
  assert.equal(moved[2][0].span,0);
});

test('月历先按剩余行数选出卡片，再按当天时段展示，保留原数组及折叠优先级',()=>{
  const finished=event(),morning=event(480);
  finished.task.done=morning.task.done=true;
  const rows=[event(),event(600),event(900),finished,morning];
  assert.deepEqual(monthBars([day],()=>rows,()=>4)[0].map(c=>c.row.slot.start),[undefined,undefined,600,900]);
  assert.deepEqual(monthBars([day],()=>rows)[0].map(c=>c.row.slot.start),[undefined,undefined,480,600,900]);
  assert.deepEqual(rows.map(row=>row.slot.start),[undefined,600,900,undefined,480]);
});
