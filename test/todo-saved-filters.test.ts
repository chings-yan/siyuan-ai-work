import test from 'node:test';
import assert from 'node:assert/strict';
import {SavedFilters,type SavedFilter,type FilterSnapshot} from '../src/todos/saved-filters.ts';

const first='a'.repeat(64),other='b'.repeat(64);
const item=(name:string,state:FilterSnapshot={view:'all'}):SavedFilter=>({name,state});
function fixture(){
  const data=new Map<string,string>();
  const calls={reads:0,writes:0};
  const storage={
    getItem(key:string){calls.reads++;return data.get(key)??null;},
    setItem(key:string,raw:string){calls.writes++;data.set(key,raw);}
  };
  const open=(key='local')=>new SavedFilters(storage,key);
  return {open,store:open(),calls,data,storage};
}

test('常用筛选按账号和范围隔离，仅在使用时读取，保留未分类、来源、动态日期和本地搜索',async()=>{
  const {store,calls,open}=fixture();
  assert.deepEqual(calls,{reads:0,writes:0});
  const full=item('本周阅读',{view:'all',category:'',keyword:'书摘',filters:{
    period:'week',source:'document:20261228120100-abcdef0',important:true,hasReminder:true,repeating:true
  }});
  const inbox=item('本周阅读',{view:'inbox',filters:{period:'next7',source:'manual'}});
  await store.put(first,full);
  await store.put(other,inbox);
  assert.equal(calls.writes,2);
  assert.deepEqual(open('unrelated').list(first),[]);
  assert.deepEqual(open().list(other),[inbox]);
  const result=store.list(first);
  assert.deepEqual(result,[full]);
  result[0].state.keyword='另一条';
  assert.deepEqual(store.list(first),[full]);
  await store.remove(other,inbox);
  assert.deepEqual(store.list(other),[]);
  assert.deepEqual(store.list(first),[full]);
});

test('保存、重命名与移除核对同名项的内容，保留其他窗口刚写入的条目',async()=>{
  const {store,open,calls}=fixture();
  const old=item('阅读',{view:'today'}),second=item('工作',{view:'done'});
  const concurrent=open();
  await Promise.all([store.put(first,old),concurrent.put(first,second)]);
  const changed=item('阅读',{view:'all',filters:{period:'nextWeek'}});
  await concurrent.put(first,changed,old);
  await assert.rejects(store.put(first,item(' 阅读 ')),/同名/);
  await assert.rejects(store.put(first,second,changed),/同名/);
  await assert.rejects(store.put(first,item('新的名称'),old),/已变化/);
  await assert.rejects(store.remove(first,old),/已变化/);
  assert.equal(calls.writes,3);
  const renamed=item('下周 阅读',changed.state);
  await store.put(first,item('  下周   阅读 ',changed.state),changed);
  assert.deepEqual(concurrent.list(first),[renamed,second]);
  await store.remove(first,renamed);
  await assert.rejects(concurrent.remove(first,renamed),/已变化/);
  assert.deepEqual(store.list(first),[second]);
});

test('不持久化草稿、备注、未知筛选、无效视图或会扩大范围的值',async()=>{
  const {store,calls}=fixture();
  for(const name of ['','  ','\u200b','a'.repeat(25),'a\nb','\ud800'])
    await assert.rejects(store.put(first,item(name)),/名称/);
  for(const state of [
    {draft:'标题草稿'},{keyword:'中'.repeat(121)},{keyword:'空\n行'},{keyword:1},{category:'未分类'},{category:'*'},{category:null},
    {view:'unknown'},{view:'toString'},{filters:null},{filters:[]},{filters:{additional:true}},{filters:{important:1}},
    {filters:{hasReminder:'0'}},{filters:{repeating:null}},{filters:{day:'2028-09-10'}},{filters:{source:'unavailable'}},
    {filters:{source:'manual:other'}},{filters:{source:'document:20261228120100-abcdef0:other'}},
    {filters:{period:'invalid'}},{view:'later',filters:{period:'week'}},{view:'later',filters:{day:'2026-02-29'}},
    {view:'later',filters:{day:'2030-01-01T00:00'}},{view:'today',filters:{period:'overdue'}},
  ])await assert.rejects(store.put(first,item('无效',{view:'all',...state} as FilterSnapshot)));
  await assert.rejects(store.put(first,{...item('名称'),note:'备注'} as SavedFilter));
  await assert.rejects(store.put('__proto__',item('名称')));
  assert.equal(calls.writes,0);
});

test('已过期的固定日期保留原筛选，不降级为任意日期，仍能删除',async()=>{
  const {store}=fixture();
  const expired=item('往期',{view:'later',filters:{day:'2024-02-29',source:'notebook:20261228120100-abcdef0'}});
  await store.put(first,expired);
  assert.deepEqual(store.list(first),[expired]);
  await store.remove(first,expired);
  assert.deepEqual(store.list(first),[]);
});

test('常用筛选有上限，满额仍能替换或删除，不自动淘汰别人的条件',async()=>{
  const {store}=fixture();
  for(let scope=0;scope<10;scope++)for(let i=0;i<12;i++)await store.put(first.slice(1)+scope,item('规则'+i));
  const key=first.slice(1)+'0';
  await assert.rejects(store.put(key,item('额外')),/12/);
  await assert.rejects(store.put(other,item('额外')),/120/);
  await store.put(key,item('改名'),item('规则1'));
  assert.equal(store.list(key).length,12);
  await store.remove(key,item('改名'));
  await store.put(other,item('额外'));
  assert.equal(store.list(key).length,11);
  assert.deepEqual(store.list(other),[item('额外')]);
});

test('损坏、超限或含未知条件的常用筛选不覆盖，拒绝写入和读回不一致时有可读提示',async()=>{
  const {store,storage,data,calls}=fixture();
  const valid=item('提醒',{view:'all',filters:{hasReminder:true}});
  await store.put(first,valid);
  const raw=data.get('local')!;
  for(const corrupt of ['','{','0'.repeat(100000),'[]','{"schema":2}',raw.replace('hasReminder','unknown')]){
    data.set('local',corrupt);
    assert.throws(()=>store.list(first),/常用筛选/);
    await assert.rejects(store.put(first,item('另一项')),/常用筛选/);
    assert.equal(data.get('local'),corrupt);
  }
  assert.equal(calls.writes,1);
  data.set('local',raw);
  storage.setItem=()=>{};
  await assert.rejects(store.remove(first,valid),/核对/);
  storage.setItem=()=>{throw Error('secret');};
  await assert.rejects(store.put(first,item('另一项')),/保存/);
  storage.getItem=()=>{throw Error('secret');};
  assert.throws(()=>store.list(first),/读取/);
});

test('无法获得多窗口写入权限时保留原记录，无 Web Locks 时同步合并同一窗口的变更',async()=>{
  const {store,calls}=fixture();
  const original=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  const one=item('本周'),two=item('下一周');
  try{
    Object.defineProperty(globalThis,'navigator',{configurable:true,value:{
      locks:{request:async()=>{throw Error('Access denied');}}
    }});
    await assert.rejects(store.put(first,one),/暂时无法更新常用筛选/);
    assert.deepEqual(calls,{reads:0,writes:0});
    Object.defineProperty(globalThis,'navigator',{configurable:true,value:{}});
    await Promise.all([store.put(first,one),store.put(first,two)]);
    assert.deepEqual(store.list(first),[one,two]);
  }finally{
    if(original)Object.defineProperty(globalThis,'navigator',original);
    else Reflect.deleteProperty(globalThis,'navigator');
  }
});

test('全部状态和未完成的常用筛选分别恢复，收集箱不允许包含完成项',async()=>{
  const {store}=fixture();
  await store.put(first,item('所有研究',{view:'all',category:'研究',includeDone:true}));
  await store.put(first,item('未完成研究',{view:'all',category:'研究'}));
  const saved=store.list(first);
  assert.equal(saved.find(x=>x.name==='所有研究')?.state.includeDone,true);
  assert.equal(saved.find(x=>x.name==='未完成研究')?.state.includeDone,undefined);
  await assert.rejects(store.put(first,item('错误',{view:'inbox',includeDone:true})),/筛选条件/);
});

test('日期范围可组合历史或全部，拒绝冲突状态和扩展收集箱范围的条件',async()=>{
  const {store}=fixture();
  const history=item('本周历史',{view:'all',status:'done',filters:{period:'week'}});
  const all=item('全部未来事项',{view:'later',status:'all',filters:{day:'2030-01-01'}});
  await store.put(first,history);
  await store.put(first,all);
  assert.deepEqual(store.list(first),[history,all]);
  for(const state of [
    {view:'done',status:'all'},{view:'inbox',status:'done'},
    {view:'all',status:'done',includeDone:true},{view:'later',status:'invalid'}
  ])await assert.rejects(store.put(first,item('冲突',state as FilterSnapshot)),/筛选条件/);
});
