import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dueDays,dueItems,homeTodoSource} from '../src/work/calendar-due.ts';
import {loadTrend} from '../src/work/calendar-trends.ts';
import type {NativeTodo,TodoKernel,TodoQuery} from '../src/todos/types.ts';
import type {TodoState} from '../src/todos/service.ts';

const start='2028-02-28',end='2028-03-05';
const valid=()=>true;
function fixture(){
  const queries:TodoQuery[]=[];
  const state:TodoState={schema:1,scopes:[{kind:'document',id:'doc',title:'文档'}],items:{}};
  const row={rootId:'doc',box:'box'};
  function add(id:string,due?:string){state.items[id]={...row,due};}
  const task=(id:string):NativeTodo=>({id,...row,title:'待办'+id,done:false,updated:''});
  let reads=0;
  const kernel={list:async(query:TodoQuery)=>{
    queries.push(query);return (query.ids??[]).map(task);
  }} as TodoKernel;
  const source=homeTodoSource({kernel,read:async()=>{reads++;return state;},toggle:async task=>task});
  return {queries,state,source,task,add,reads:()=>reads};
}

test('主页待办和日历同轮只读取一份收集设置，切换月份时重新核实',async()=>{
  const f=fixture();
  f.add('date',start);f.add('in','2028-02-29T09:10');f.add('last',end);
  f.add('none');f.add('outside','2028-03-06');
  f.state.items.removed={rootId:'old',box:'box',due:start};
  const [_,trend]=await Promise.all([f.source.read(),loadTrend({
    history:{month:async()=>[]},dueDays:(a,b)=>dueDays(f.source,a,b,valid),
  },'week',start,valid)]);
  assert.equal(f.reads(),1);
  assert.deepEqual([...f.queries],[{ids:['date','in','last'],limit:3}]);
  assert.deepEqual([...trend!.days.keys()],[start,'2028-02-29',end]);
  const items=await dueItems(f.source,'2028-03',valid);
  assert.equal(f.reads(),2);assert.deepEqual(items.map(t=>t.id),['last','outside']);
  assert.equal(f.queries[1].scopes,undefined);
});

test('无范围命中时不访问内核，不接纳已移动或越界的任务',async()=>{
  const f=fixture();
  assert.equal((await dueDays(f.source,start,end,valid)).size,0);
  assert.equal(f.queries.length,0);
  f.add('moved',start);f.add('other','2028-03-06');
  f.source.kernel.list=async()=>[{...f.task('moved'),rootId:'elsewhere'},f.task('other')];
  assert.equal((await dueDays(f.source,start,end,valid)).size,0);
});

test('更换周期后立即停止后续待办批次，单次至多查询 128 个 ID',async()=>{
  const f=fixture();for(let n=0;n<270;n++)f.add('item'+n,start);
  const validWhilePending=()=>!f.queries.length;
  const dates=await dueDays(f.source,start,end,validWhilePending);
  assert.equal(dates.size,0);assert.equal(f.queries.length,1);
  assert.equal(f.queries[0].limit,128);
});
