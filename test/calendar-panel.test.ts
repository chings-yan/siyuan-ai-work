import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {CalendarPanel,shiftMonth} from '../src/work/calendar-panel.ts';
import type {CalendarEntry} from '../src/work/calendar-history.ts';
import type {TodoKernel} from '../src/todos/types.ts';
import type {TodoState} from '../src/todos/service.ts';

const settle=()=>new Promise<void>(done=>setImmediate(done));
const day='2028-02-29',sourceId='20270101230001-source1',workspaceId='20270101230001-worksp1',box='20270101230002-docbox1';
const at=new Date(day+'T14:22').getTime();
const rows:CalendarEntry[]=[
  {kind:'reading',day,sourceId,workspaceId,at,title:'书籍 <img onerror=alert(1)>',activeMs:600000,inputChars:125},
  {kind:'document',day,sourceId,at,title:'会议纪要',activeMs:60000,inputChars:33},
];
function create(t:TestContext,opts:Partial<ConstructorParameters<typeof CalendarPanel>[0]>={}){
  const dom=new JSDOM('<!doctype html><button id="from">日历</button>',{pretendToBeVisual:true});
  const doc=dom.window.document;
  const from=doc.getElementById('from')!;from.focus();
  const state:TodoState={schema:1,scopes:[{kind:'document',id:sourceId,title:'会议'}],items:{
    task:{rootId:sourceId,due:day+'T11:00',box},stale:{rootId:'removed',due:day,box},
    noDay:{rootId:sourceId,box},next:{rootId:sourceId,due:'2028-03-01',box},
  }};
  const opened:string[]=[],months:string[]=[],added:string[]=[],cleared:string[]=[],requests:string[][]=[];
  const kernel={async list(q){
    assert.ok(!q.scopes&&q.ids?.length);
    requests.push(q.ids);
    return q.ids.map(id=>({id,title:'回访',rootId:sourceId,box,done:false,updated:''}));
  }} as TodoKernel;
  const usage={enabled:true,stop(){},setEnabled(v:boolean){this.enabled=v;}};
  let closed=0;
  const panel=new CalendarPanel({doc,name:'test',usage,now:()=>new Date(at),history:{
    async month(key){months.push(key);return key==='2028-02'&&!cleared.length?rows:[];},
    async clearMonth(key){cleared.push(key);}},
    todos:{read:async()=>state,kernel},open:async row=>{opened.push(row.kind);},
    openTask:async id=>{opened.push(id);},addTask:date=>added.push(date),closed(){closed++;},...opts});
  t.after(()=>{panel.dispose();dom.window.close();});
  const get=(s:string)=>doc.querySelector<HTMLElement>(s)!;
  const click=async(s:string)=>{get(s).click();await settle();};
  return {doc,get,click,panel,from,dom,opened,months,added,cleared,requests,usage,closed:()=>closed};
}

test('月历按本地日期正确处理跨年、闰日和月末',()=>{
  assert.equal(shiftMonth('2028-01-31',1),day);
  assert.equal(shiftMonth('2027-03-31',-1),'2027-02-28');
  assert.equal(shiftMonth('2027-12-31',1),'2028-01-31');
  assert.equal(shiftMonth('2029-01-01',-1),'2028-12-01');
});
test('日历三类圆点、合计、筛选和定向回到文档，不扫描笔记本或把标题当作页面代码',async t=>{
  const h=create(t);await settle();
  assert.equal(h.get('[data-cal=activity], [data-cal=plan]'),null);
  assert.equal(h.doc.querySelectorAll('[data-date]').length,29);
  assert.equal(h.doc.querySelectorAll('[aria-current=date] [data-dot]').length,3);
  assert.match(h.get('[aria-current=date]').ariaLabel!,/阅读1项，文档1项，任务1项/);
  assert.match(h.get('[data-stats]').textContent!,/11 分钟 · 输入 158 字/);
  assert.equal(h.get('[data-items] img'),null);
  assert.ok(h.get('[data-items]').textContent!.includes('<img'));
  assert.deepEqual(h.requests,[['task']]);
  await h.click('[data-filter=reading]');
  assert.equal(h.doc.querySelectorAll('[aria-current=date] [data-dot]').length,2);
  assert.match(h.get('[data-stats]').textContent!,/1 分钟 · 输入 33 字/);
  await h.click('[data-date="2028-02-11"]');await h.click('[aria-current=date]');
  assert.deepEqual(h.months,['2028-02']);assert.equal(h.requests.length,1);
  await h.click('[data-item]');
  assert.deepEqual(h.opened,['document']);assert.equal(h.closed(),1);
});
test('日历切月键盘导航、按日期新建和原生待办跳转',async t=>{
  const h=create(t);await settle();
  h.get('[aria-current=date]').dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
  await settle();
  assert.equal(h.doc.activeElement?.getAttribute('data-date'),'2028-03-01');
  assert.deepEqual(h.requests,[['task'],['next']]);
  await h.click('[data-cal=add]');assert.deepEqual(h.added,['2028-03-01']);
  const tasks=create(t);await settle();await tasks.click('[data-item="2"]');
  assert.deepEqual(tasks.opened,['task']);
});
test('清除有二次确认，设置暂停后仍能查看待办，退出释放对话框和焦点',async t=>{
  const h=create(t);await settle();await h.click('[data-cal=settings]');await h.click('[data-record]');
  assert.equal(h.usage.enabled,false);
  await h.click('[data-cal=clear]');await h.click('[data-cal=cancel]');assert.deepEqual(h.cleared,[]);
  await h.click('[data-cal=clear]');await h.click('[data-cal=confirm]');
  assert.deepEqual(h.cleared,['2028-02']);assert.equal(h.doc.querySelectorAll('[data-item]').length,1);
  await h.click('[data-cal=close]');assert.equal(h.doc.activeElement,h.from);assert.equal(h.get('dialog'),null);
});
test('迟到的月份和关闭后的结果不覆盖新视图',async t=>{
  let release!:(v:CalendarEntry[])=>void;
  const h=create(t,{history:{month:key=>key==='2028-02'?new Promise(r=>{release=r;}):Promise.resolve([]),clearMonth:async()=>{}}});
  await h.click('[data-cal=prev]');release(rows);await settle();
  assert.equal(h.get('[data-month]').textContent,'2028 年 1 月');
  assert.equal(h.get('[data-item]'),null);
  await h.click('[data-cal=next]');h.panel.dispose();release(rows);await settle();
  assert.equal(h.get('dialog'),null);
});
test('读取记录失败不阻塞到期待办，重试后打开既有阅读记录',async t=>{
  let first=true;
  const h=create(t,{history:{async month(){if(first){first=false;throw Error('secret');}return rows;},clearMonth:async()=>{}}});await settle();
  assert.match(h.get('[role=status]').textContent!,/使用记录/);
  assert.doesNotMatch(h.doc.body.textContent!,/secret/);
  assert.equal(h.doc.querySelectorAll('[data-item]').length,1);
  await h.click('[data-cal=retry]');await h.click('[data-item="0"]');
  assert.deepEqual(h.opened,['reading']);
});

test('单日大量活动按需展开，切换日期后回到紧凑视图',async t=>{
  const many=Array.from({length:117},(_,i)=>({...rows[0],title:'阅读 '+i}));
  const h=create(t,{history:{month:async()=>many,clearMonth:async()=>{}}});
  await settle();
  const count=()=>h.doc.querySelectorAll('[data-item]').length;
  assert.equal(count(),41);
  await h.click('[data-cal=more]');assert.equal(count(),81);
  assert.equal(h.doc.activeElement?.getAttribute('data-item'),'40');
  await h.click('[data-cal=more]');assert.equal(count(),118);assert.equal(h.get('[data-cal=more]'),null);
  await h.click('[data-date="2028-02-01"]');await h.click('[aria-current=date]');assert.equal(count(),41);
});

test('清除确认、记录设置、日历按顺序退出，焦点逐层返回',async t=>{
  const h=create(t);await settle();await h.click('[data-cal=settings]');await h.click('[data-cal=clear]');
  const esc=()=>h.doc.activeElement!.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  esc();
  assert.equal(h.closed(),0);assert.equal(h.get('[data-check]').hidden,true);
  assert.equal(h.doc.activeElement,h.get('[data-cal=clear]'));
  esc();assert.equal(h.closed(),0);assert.equal(h.get('[data-options]').hidden,true);
  assert.equal(h.doc.activeElement,h.get('[data-cal=settings]'));
  esc();assert.equal(h.closed(),1);assert.equal(h.doc.activeElement,h.from);assert.deepEqual(h.cleared,[]);
});
