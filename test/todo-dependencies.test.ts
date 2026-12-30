import test from 'node:test';
import assert from 'node:assert/strict';
import {getScheduleUndo,scheduleNotice} from '../src/todos/dependencies.ts';
import {TodoService,type TodoMeta,type TodoState,TODO_KEY} from '../src/todos/service.ts';
import {moveTimelineTask} from '../src/work/timeline-schedule.ts';
import type {NativeTodo,TodoKernel} from '../src/todos/types.ts';
import type {WorkRecord} from '../src/work/service.ts';

const id=(n:number)=>'20261219120000-'+String(n).padStart(7,'0');
const box=id(80000),rootId=id(80001),workId=id(80002),other=id(80003);
const work:WorkRecord={id:workId,title:'制作报告',goal:'',status:'active'};
const meta=(due?:string,links:number[]=[],rest:Partial<TodoMeta>={}):TodoMeta=>({
  workId,rootId,box,...due&&{due,deadline:''},...links.length&&{dependsOn:links.map(id)},...rest
});
function setup(...rows:TodoMeta[]){
  const data:TodoState={schema:1,items:{},scopes:[{kind:'document',id:rootId,title:'任务'}]};
  const native=new Map<string,NativeTodo>();
  let writes=0,notices=0;
  rows.forEach((m,i)=>{
    const key=id(i);data.items[key]=m;
    native.set(key,{id:key,rootId:m.rootId,box,title:'任务'+i,updated:'one',done:false});
  });
  const queries:string[][]=[];
  const kernel={
    get:async (key:string)=>native.get(key)??null,
    links:async (keys:readonly string[])=>{
      assert.ok(keys.length<=128);
      queries.push([...keys]);
      return keys.flatMap(key=>native.get(key)??[]);
    },
    list:async ({ids}:{ids:string[]})=>ids.flatMap(key=>native.get(key)??[])
  } as unknown as TodoKernel;
  const api=new TodoService({
    loadData:()=>structuredClone(data),
    saveData:(k,v)=>{assert.equal(k,TODO_KEY);writes++;Object.assign(data,structuredClone(v));}
  },kernel);
  api.onChanged=()=>notices++;
  const task=(n:number)=>native.get(id(n))!;
  const item=(n:number)=>data.items[id(n)];
  const edit=(n:number,patch:Partial<TodoMeta>)=>api.reschedule(task(n),item(n),{due:item(n).due,endTime:item(n).endTime,...patch});
  const undo=async(n:number,s:TodoState,old:TodoMeta)=>api.reschedule(task(n),s.items[id(n)],{
    due:old.due,endTime:old.endTime,deadline:old.deadline,dependsOn:old.dependsOn??[]
  },undefined,old,getScheduleUndo(s));
  return {api,native,task,item,edit,undo,queries,data,get writes(){return writes;},get notices(){return notices;}};
}

test('前置关系按最晚前置日推进多路汇合，跨年保持时段和截止，只写一次并可整组撤销',async()=>{
  const f=setup(meta('2026-12-27'),meta('2026-12-28T09:30',[0],{endTime:'11:00',reminder:'plan-15',deadline:'2026-12-31'}),
    meta('2026-12-30',[0]),meta('2026-12-31',[1,2]),meta('2027-01-08',[3]),meta('2026-12-29'));
  const old=f.item(0),original=structuredClone(f.data);
  const result=await f.edit(0,{due:'2026-12-31'});
  assert.equal(f.writes,1);assert.equal(f.notices,1);
  assert.deepEqual(f.item(1),{...original.items[id(1)],due:'2027-01-01T09:30'});
  assert.equal(f.item(2).due,'2027-01-01');assert.equal(f.item(3).due,'2027-01-02');
  assert.equal(f.item(4).due,'2027-01-08');assert.equal(f.item(5).due,'2026-12-29');
  assert.match(scheduleNotice(result),/自动顺延 3 项.*1 项.*截止/);
  assert.ok(!f.queries.flat().includes(id(5)));
  f.item(2).note='另一窗口的笔记';original.items[id(2)].note=f.item(2).note;
  await f.undo(0,result,old);
  assert.deepEqual(f.data,original);assert.equal(f.writes,2);
  await assert.rejects(f.undo(0,result,old));assert.equal(f.writes,2);
});

test('新建和移除前置关系，立即处理冲突，旧数据的隐含截止日保留；已完成、未排期不动',async()=>{
  const f=setup(meta('2028-02-28'),meta('2028-02-27'),meta('2028-02-28',[1]),meta(undefined,[1]),meta('2028-02-27',[2]));
  delete f.item(1).deadline;f.task(2).done=true;
  const original=f.item(1);
  const result=await f.edit(1,{dependsOn:[id(0)]});
  assert.equal(f.item(1).due,'2028-02-29');assert.equal(f.item(1).deadline,'2028-02-27');
  assert.equal(f.item(2).due,'2028-02-28');assert.equal(f.item(3).due,undefined);assert.equal(f.item(4).due,'2028-02-27');
  await f.undo(1,result,original);
  assert.deepEqual(f.item(1),original);
  await f.edit(1,{dependsOn:[id(0)]});
  await f.edit(1,{dependsOn:[]});assert.equal(f.item(1).dependsOn,undefined);
  await f.edit(0,{due:'2028-03-03'});assert.equal(f.item(1).due,'2028-02-29');
});

test('自环、间接环、重复和跨项目关系不写入，删除旧前置后可解除',async()=>{
  const f=setup(meta('2027-01-01'),meta('2027-01-02',[0]),meta('2027-01-03',[1]),
    meta('2027-01-04',[],{workId:other}),meta('2027-01-02',[],{repeat:'daily'}));
  for(const parents of [[0],[2],[3],[4],[1,1],[99]]){
    await assert.rejects(f.edit(0,{dependsOn:parents.map(id)}));
  }
  await assert.rejects(f.edit(0,{repeat:'weekly'}));
  await assert.rejects(f.edit(1,{dependsOn:[id(0),id(2)]}),/循环/);
  assert.equal(f.writes,0);assert.equal(f.notices,0);
  f.native.delete(id(0));
  await f.edit(1,{dependsOn:[]});assert.equal(f.item(1).dependsOn,undefined);
});

test('后续任务发生并发改期或完成，不允许撤销覆盖新计划；移出范围的任务不参与顺延',async()=>{
  for(const action of ['date','done','removed','scope']){
    const f=setup(meta('2026-11-01'),meta('2026-11-02',[0]));
    const before=f.item(0),result=await f.edit(0,{due:'2026-11-03'});
    if(action==='date')f.item(1).due='2026-11-08';
    if(action==='done')f.task(1).done=true;
    if(action==='removed')f.native.delete(id(1));
    if(action==='scope')f.data.scopes=[];
    await assert.rejects(f.undo(0,result,before));
    assert.equal(f.item(0).due,'2026-11-03');assert.equal(f.writes,1);
  }
  const f=setup(meta('2026-11-01'),meta('2026-11-02',[0],{rootId:id(101)}));
  await f.edit(0,{due:'2026-11-03'});
  assert.equal(f.item(1).due,'2026-11-02');assert.equal(f.queries.length,0);
});

test('项目内批量改期和详情修改共用顺延，移动项目仅清除断开的边',async()=>{
  const f=setup(meta('2027-01-01'),meta('2027-01-02',[0]),meta('2027-01-03',[1]));
  await f.api.batch([f.task(0),f.task(1)],f.data,{kind:'date',day:'2027-01-08'});
  assert.equal(f.item(1).due,'2027-01-09');assert.equal(f.item(2).due,'2027-01-10');
  await f.api.saveDraft(f.task(0),f.item(0),{workId,due:'2027-01-10'});
  assert.equal(f.item(2).due,'2027-01-12');
  const result=await f.api.batch([f.task(0),f.task(1)],f.data,{kind:'work',workId:other});
  assert.deepEqual(f.item(1).dependsOn,[id(0)]);assert.equal(f.item(2).dependsOn,undefined);
  assert.match(scheduleNotice(result),/解除 1 条/);
  await f.api.saveDraft(f.task(1),f.item(1),{workId,due:'2027-01-18'});
  assert.equal(f.item(1).dependsOn,undefined);
});

test('长链按批核实原生状态，无关的项目和普通编辑不产生额外查询，越界时不部分写入',async()=>{
  const f=setup(...Array.from({length:2050},(_,i)=>meta('2027-01-01',i?[i-1]:[])));
  await f.edit(12,{note:'只改备注'});assert.equal(f.queries.length,0);
  await f.edit(0,{due:'2027-01-02'});
  assert.equal(f.queries.length,17);assert.equal(f.writes,2);
  assert.equal(f.item(2049).due,new Date(Date.UTC(2027,0,2051)).toISOString().slice(0,10));
  const prev=f.item(0).due;
  await assert.rejects(f.edit(0,{due:'9999-12-31'}),/超出/);
  assert.equal(f.item(0).due,prev);assert.equal(f.writes,2);
});

test('时间线拖动与撤销共享任务记录，截止日和计划日可分别调整，拒绝跨项目写入',async()=>{
  const f=setup(meta('2027-01-01T13:00',[],{endTime:'14:00',deadline:'2027-01-12T09:00'}),meta('2027-01-02',[0]));
  const task=()=>({...f.task(0),started:false,native:f.task(0),meta:f.item(0),plan:f.item(0).due,deadline:f.item(0).deadline});
  const original=structuredClone(f.data);
  const drop=(part:'plan'|'deadline',day:string)=>moveTimelineTask(f.api,work,task(),part,day,()=>true,()=>{});
  const moved=await drop('plan','2027-01-03');
  assert.match(moved.message,/自动顺延 1 项/);assert.equal(f.item(0).due,'2027-01-03T13:00');
  assert.equal(f.item(0).endTime,'14:00');assert.equal(f.item(1).due,'2027-01-04');
  await moved.undo();assert.deepEqual(f.data,original);
  const changed=await drop('deadline','2027-01-15');
  assert.equal(f.item(0).deadline,'2027-01-15T09:00');assert.equal(f.item(1).due,'2027-01-02');
  await changed.undo();assert.deepEqual(f.data,original);
  f.item(0).workId=other;
  await assert.rejects(drop('plan','2027-01-04'));assert.equal(f.writes,4);
});

test('暂停收集的中间任务不参与查询，仍不能经它构成隐蔽循环',async()=>{
  const f=setup(meta('2026-12-01'),meta('2026-12-02',[0],{rootId:id(204)}),meta('2026-12-03',[1]));
  await assert.rejects(f.edit(0,{dependsOn:[id(2)]}),/循环/);
  assert.equal(f.writes,0);assert.equal(f.queries.length,0);
  f.task(0).done=true;
  await assert.rejects(f.edit(2,{dependsOn:[id(0)]}),/未完成/);
  assert.equal(f.writes,0);
});

test('顺延中的原生状态查询和第二个窗口的写入串行，后者不能吞掉关联更新',async()=>{
  const f=setup(meta('2026-08-01'),meta('2026-08-02',[0]));
  const read=f.api.kernel.links!;
  let entered!:()=>void,finish!:()=>void;
  const started=new Promise<void>(resolve=>{entered=resolve;});
  const wait=new Promise<void>(resolve=>{finish=resolve;});
  f.api.kernel.links=async keys=>{entered();await wait;return read(keys);};
  const first=f.edit(0,{due:'2026-08-06'});await started;
  const second=f.edit(1,{due:'2026-08-05'});
  finish();await first;
  await assert.rejects(second,/其他位置/);
  assert.equal(f.item(1).due,'2026-08-07');assert.equal(f.writes,1);
});

test('顺延确认发生在保存前且不占用写入锁，可取消，确认后可整组撤销',async()=>{
  const f=setup(meta('2026-10-06'),meta('2026-10-07',[0],{deadline:'2026-10-07'}));
  const old=f.item(0);
  const run=(ok:boolean)=>f.api.reschedule(f.task(0),old,{due:'2026-10-09'},undefined,undefined,undefined,{
    current:()=>true,async confirm(rows){
      const read=await f.api.read();
      assert.equal(read.items[id(0)].due,old.due);
      assert.equal(f.writes,0);
      assert.equal(rows.find(r=>r.id===id(1))?.after,'2026-10-10');
      assert.ok(rows.find(r=>r.id===id(1))?.late);
      return ok;
    }
  });
  await assert.rejects(()=>run(false),/已取消/);
  assert.equal(f.writes,0);
  const saved=await run(true);assert.equal(f.writes,1);
  assert.equal(f.item(1).due,'2026-10-10');
  await f.undo(0,saved,old);
  assert.equal(f.item(1).due,'2026-10-07');
});
test('确认时从属任务排期已变化则放弃整组修改',async()=>{
  const f=setup(meta('2026-10-06'),meta('2026-10-07',[0]));
  await assert.rejects(()=>f.api.reschedule(f.task(0),f.item(0),{due:'2026-10-09'},undefined,undefined,undefined,{
    current:()=>true,async confirm(){
      f.item(1).due='2026-10-08';return true;
    }
  }),/已变化/);
  assert.equal(f.item(0).due,'2026-10-06');assert.equal(f.writes,0);
});
test('无关联改期直接保存，不增加确认步骤',async()=>{
  const f=setup(meta('2026-10-06'));
  await f.api.reschedule(f.task(0),f.item(0),{due:'2026-10-09'},undefined,undefined,undefined,{
    current:()=>true,async confirm(){assert.fail();}
  });
  assert.equal(f.writes,1);
});

test('拉长结束日按最晚结束日顺延整段，保留截止、预览及整组撤销',async()=>{
  const f=setup(meta('2026-12-28',[],{endDay:'2026-12-29'}),
    meta('2026-12-30T14:30',[0],{endDay:'2026-12-31',endTime:'09:15',deadline:'2027-01-03',reminder:'deadline-15'}),
    meta('2027-01-01',[1]));
  const old=f.item(0),initial=structuredClone(f.data);
  let asked=0;
  const result=await f.api.reschedule(f.task(0),old,{due:old.due,endDay:'2027-01-02'},undefined,undefined,undefined,{
    current:()=>true,confirm:async rows=>{
      assert.equal(f.writes,0);
      assert.deepEqual(rows.map(r=>r.after),['2027-01-03T14:30','2027-01-05']);
      assert.equal(rows[0].late,true);
      asked++;return true;
    }
  });
  assert.equal(asked,1);assert.equal(f.writes,1);
  assert.equal(f.item(1).endDay,'2027-01-04');assert.equal(f.item(1).endTime,'09:15');
  assert.equal(f.item(1).deadline,'2027-01-03');assert.equal(f.item(2).due,'2027-01-05');
  await f.undo(0,result,old);assert.deepEqual(f.data,initial);
});

test('仅调整结束日也要检查并发，取消顺延时不写入',async()=>{
  const f=setup(meta('2027-01-01'),meta('2027-01-03',[0]));
  const old=f.item(0);
  await assert.rejects(f.api.reschedule(f.task(0),old,{due:old.due,endDay:'2027-01-04'},undefined,undefined,undefined,{
    current:()=>true,confirm:async()=>false
  }),/取消/);
  assert.equal(f.writes,0);
  await f.edit(0,{endDay:'2027-01-02'});
  await assert.rejects(f.api.reschedule(f.task(0),old,{due:old.due,endDay:'2027-01-07'}),/修改/);
  assert.equal(f.item(0).endDay,'2027-01-02');assert.equal(f.writes,1);
});

test('跨年整段批量移动保留时长和时刻，清除计划保留原有截止日',async()=>{
  const f=setup(meta('2026-12-28T23:00',[],{endDay:'2026-12-30',endTime:'01:00',deadline:'2027-01-10'}));
  await f.api.batch([f.task(0)],f.data,{kind:'date',day:'2026-12-31',clock:'09:00'});
  assert.equal(f.item(0).endDay,'2027-01-01');assert.equal(f.item(0).endTime,'11:00');
  await f.api.reschedule(f.task(0),f.item(0),{});
  assert.equal(f.item(0).endDay,undefined);assert.equal(f.item(0).deadline,'2027-01-10');
});
