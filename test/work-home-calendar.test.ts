import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {WorkPage} from '../src/work/page.ts';
import type {CatalogWork} from '../src/work/catalog.ts';
import type {CalendarEntry} from '../src/work/calendar-history.ts';
import type {TodoKernel} from '../src/todos/types.ts';

const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const noop=async()=>{};
const today='2028-03-01';
const leap='2028-02-29';
const id='20280228090000-source1',workspaceId='20280228090000-worksp1';
const at=(day:string)=>new Date(day+'T12:00').getTime();
const activity:CalendarEntry[]=[
  {day:'2028-02-27',at:at('2028-02-27'),kind:'document',sourceId:id,title:'周外文档',activeMs:60_000,inputChars:18},
  {day:leap,at:at(leap),kind:'reading',sourceId:id,workspaceId,title:'私密书名',activeMs:13*60_000,inputChars:123},
  {day:today,at:at(today),kind:'document',sourceId:id,title:'私密文档',activeMs:26*60_000,inputChars:359},
];

function home(t:TestContext,hidden=false){
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true});
  const root=dom.window.document.querySelector('main')!;
  root.hidden=hidden;
  const works:CatalogWork[]=['财务','设计'].map((title,i)=>{
    const id='20280228090000-000000'+i;
    return {id,record:{value:{id,title,status:'active',goal:''}},resume:{value:null},
      documents:{value:[]},tasks:{value:[]},rooms:{value:[]},chats:{value:[]}};
  });
  const plans:string[]=[];
  const opened:(string|undefined)[]=[],months:string[]=[],due:string[][]=[];
  const reads={catalog:0,todos:0};
  const source={async month(month:string){return activity.filter(row=>row.day.startsWith(month));}};
  const unexpected=async():Promise<never>=>assert.fail('无任务来源时不应请求思源内核');
  const kernel:TodoKernel={notebooks:unexpected,document:unexpected,createInbox:unexpected,
    list:unexpected,get:unexpected,create:unexpected,toggle:unexpected};
  const page=new WorkPage(root,{context:null,taskIntegration:false,
    homeCalendar:{history:{month:month=>{months.push(month);return source.month(month);}},
      now:()=>new Date(at(today)),enabled:()=>true,dueDays:async(start,end)=>{due.push([start,end]);return [leap];}},
    homeTodos:{open:noop,openBlock:noop,service:{kernel,
      read:async()=>{reads.todos++;return {schema:1,scopes:[],items:{}};},toggle:async task=>task}},
    catalog:{load:async()=>{reads.catalog++;return {works,continueWorks:[],recentTasks:{kind:'found',value:[]}};}},
    actions:{calendar:(day,plan)=>plan?plans.push(day!):opened.push(day),enter:noop,create:noop,openDocument:noop,linkDocument:noop,resume:noop}
  });
  function button(selector:string){
    const item=root.querySelector<HTMLButtonElement>(selector);
    assert.ok(item,selector);
    return item;
  }
  const click=async(selector:string)=>{button(selector).click();await tick();};
  const days=()=>Array.from(root.querySelectorAll<HTMLElement>('[data-trend-day]'),el=>el.dataset.trendDay);
  const day=(date:string)=>button('[data-trend-day="'+date+'"]');
  const metric=(name:string)=>button('[data-metric="'+name+'"]').textContent!;
  const refresh=async()=>{await page.refresh();await tick();};
  function pauseNextRead(){
    const previous=source.month;
    let release!:(rows:CalendarEntry[])=>void;
    const pending=new Promise<CalendarEntry[]>(resolve=>{release=resolve;});
    source.month=()=>{source.month=previous;return pending;};
    return release;
  }
  t.after(()=>{page.dispose();dom.window.close();});
  return {root,dom,page,source,months,opened,plans,reads,due,button,click,days,day,metric,refresh,pauseNextRead};
}

test('首页周历只读取本周涉及的月份，跨月保留闰日，点击日期打开同一天',async t=>{
  const f=home(t);
  assert.deepEqual(f.months,[]);
  await f.refresh();
  assert.equal(f.root.querySelectorAll('[data-home-calendar]').length,1);
  assert.ok(f.button('[data-period=month][aria-pressed=true]'));
  assert.deepEqual(f.months,['2028-03']);
  assert.deepEqual(f.due,[['2028-03-01','2028-03-31']]);
  f.months.length=0;f.due.length=0;
  await f.click('[data-period=week]');
  assert.ok(f.button('[data-period=week][aria-pressed=true]'));
  assert.deepEqual(f.days(),['2028-02-28',leap,today,'2028-03-02','2028-03-03','2028-03-04','2028-03-05']);
  assert.deepEqual(f.months,['2028-02','2028-03']);
  assert.deepEqual(f.due,[['2028-02-28','2028-03-05']]);
  assert.match(f.metric('readingMs'),/13/);
  assert.match(f.metric('documentMs'),/26/);
  assert.match(f.metric('inputChars'),/482/);
  assert.doesNotMatch(f.root.innerHTML,/私密书名|私密文档|周外文档/);
  assert.ok(f.day(leap).querySelector('[data-activity=reading]'));
  assert.ok(f.day(leap).querySelector('[data-activity=task]'));
  assert.ok(f.day(today).querySelector('[data-activity=document]'));
  assert.equal(f.day(today).getAttribute('aria-current'),'date');
  f.day(today).focus();
  f.day(today).dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));
  assert.equal(f.dom.window.document.activeElement,f.day(leap));
  assert.match(f.root.querySelector('[data-preview]')!.textContent!,/13 分钟.*123 字/);
  f.day(leap).click();
  assert.deepEqual(f.opened,[leap]);
});

test('日历、工作区搜索和待办各自刷新，切换年图指标无需重读明细',async t=>{
  const f=home(t);await f.refresh();
  const search=f.root.querySelector<HTMLInputElement>('[data-work-search]')!;
  search.value='设计';search.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  await f.click('[data-todo-view=inbox]');
  assert.equal(f.months.length,1);
  const before={...f.reads};
  await f.click('[data-period=month]');
  assert.equal(f.days().length,31);
  assert.match(f.metric('inputChars'),/359/);
  f.months.length=0;
  await f.click('[data-period=year]');
  const days=f.days();
  assert.equal(days.length,366);
  assert.ok(days.includes(leap)&&days.includes('2028-12-31'));
  assert.match(f.metric('inputChars'),/500/);
  assert.ok(f.months.length<=12);
  const count=f.months.length,due=f.due.length;
  const cells=[f.day(leap),f.day(today)];
  for(const [key,levels] of [['documentMs',['0','2']],['inputChars',['2','2']],['readingMs',['1','0']]] as const){
    await f.click('[data-metric='+key+']');
    assert.ok(f.button('[data-metric='+key+'][aria-pressed=true]'));
    assert.deepEqual(cells.map(cell=>cell.dataset.level),levels);
    assert.equal(f.day(leap),cells[0],'切换指标应复用年图单元格');
  }
  assert.equal(f.months.length,count);
  assert.equal(f.due.length,due);
  assert.deepEqual(f.reads,before);
  assert.ok(f.button('[data-todo-view=inbox][aria-pressed=true]'));
  assert.ok(search.isConnected);
  assert.equal(search.value,'设计');
  assert.equal(f.root.querySelectorAll('[data-work-card]').length,1);
  assert.match(f.root.querySelector('[data-work-card]')!.textContent!,/设计/);
  await f.click('[data-trend-day="2028-12-31"]');
  assert.deepEqual(f.opened,['2028-12-31']);
});

test('未完成的年统计不能阻塞切月或覆盖新结果，取消后停止后续月份读取',async t=>{
  const f=home(t);await f.refresh();
  const release=f.pauseNextRead();
  await f.click('[data-period=year]');
  await f.click('[data-period=month]');
  const reads=f.months.length;
  assert.match(f.metric('inputChars'),/359/);
  release([]);await tick();
  assert.equal(f.months.length,reads);
  assert.equal(f.days().length,31);
  assert.ok(f.button('[data-period=month][aria-pressed=true]'));
  assert.match(f.metric('inputChars'),/359/);
});

test('主页隐藏时不读日历，隐藏后释放年图，返回时读取新的记录',async t=>{
  const f=home(t,true);await f.refresh();
  assert.equal(f.months.length,0);assert.equal(f.due.length,0);
  f.root.hidden=false;f.page.refreshReadingProgress();await tick();
  assert.match(f.metric('inputChars'),/359/);
  await f.click('[data-period=year]');
  assert.equal(f.days().length,366);
  f.root.hidden=true;f.page.releaseHiddenRows();
  assert.equal(f.days().length,0);
  f.source.month=async key=>key==='2028-03'?[{...activity[2],inputChars:777}]:[];
  f.root.hidden=false;f.page.refreshReadingProgress();await tick();
  assert.match(f.metric('inputChars'),/777/);
});

for(const action of ['detail','hide','dispose'] as const){
  test('主页离开后忽略迟到的年度数据并停止请求 · '+action,async t=>{
    const f=home(t);await f.refresh();
    const release=f.pauseNextRead();
    await f.click('[data-period=year]');
    const count=f.months.length;
    if(action==='detail')await f.click('[data-page-action=detail]');
    else if(action==='hide'){f.root.hidden=true;f.page.releaseHiddenRows();}
    else f.page.dispose();
    const markup=f.root.innerHTML;
    release([]);await tick();
    assert.equal(f.months.length,count);
    assert.equal(f.root.innerHTML,markup);
    if(action==='detail'){
      assert.equal(f.root.querySelector('[data-home-calendar]'),null);
      await f.click('[data-page-action=back]');
      assert.ok(f.root.querySelector('[data-home-calendar]'));
      assert.ok(f.days().length>0);
    }
  });
}

test('日历读取故障仅影响统计，保留待办和导航，恢复后重新计算',async t=>{
  const f=home(t);
  const load=f.source.month;
  f.source.month=async()=>{throw new Error('不应透出的原始错误');};
  await f.refresh();
  const status=f.root.querySelector('[data-home-calendar]')!;
  assert.match(status.textContent!,/失败|无法|重试|不可用/);
  assert.doesNotMatch(f.root.innerHTML,/不应透出的原始错误/);
  assert.ok(f.button('[data-todo-view=inbox]'));
  assert.equal(f.root.querySelectorAll('[data-work-card]').length,2);
  assert.match(f.metric('inputChars'),/—/);
  f.source.month=load;await f.click('[data-trend-action=retry]');
  assert.match(f.metric('inputChars'),/359/);
  assert.equal(f.reads.catalog,1);
});

test('销毁工作台后残留按钮不能打开旧日历或重新加载统计',async t=>{
  const f=home(t);await f.refresh();
  const date=f.button('[data-trend-day="'+today+'"]'),year=f.button('[data-period=year]');
  const reads=f.months.length;
  f.page.dispose();
  date.click();year.click();f.page.refreshReadingProgress();await tick();
  assert.equal(f.months.length,reads);
  assert.deepEqual(f.opened,[]);
});

test('翻周回到今天，收起时释放日期节点并跳过刷新，重新展开后显示最新数据',async t=>{
  const f=home(t);await f.refresh();
  await f.click('[data-period=week]');
  await f.click('[data-trend-action=prev]');
  assert.deepEqual(f.days().slice(-1),['2028-02-27']);
  assert.match(f.metric('inputChars'),/18/);
  await f.click('[data-trend-action=today]');
  assert.match(f.metric('inputChars'),/482/);
  await f.click('[data-trend-action=fold]');
  assert.ok(f.button('[data-trend-action=fold][aria-expanded=false]'));
  assert.equal(f.days().length,0);
  const reads=f.months.length;
  await f.refresh();
  assert.equal(f.months.length,reads);
  f.source.month=async()=>[];
  await f.click('[data-trend-action=fold]');
  assert.ok(f.button('[data-trend-action=fold][aria-expanded=true]'));
  assert.equal(f.days().length,7);
  assert.match(f.metric('inputChars'),/0 字/);
});

test('只有文档活动时优先显示文档热力，用户选择的指标在翻页和刷新后保留',async t=>{
  const f=home(t);
  f.source.month=async key=>key==='2028-03'?[activity[2]]:[];
  await f.refresh();
  assert.ok(f.button('[data-metric=documentMs][aria-pressed=true]'));
  await f.click('[data-metric=inputChars]');
  await f.click('[data-period=month]');
  await f.refresh();
  assert.ok(f.button('[data-metric=inputChars][aria-pressed=true]'));
  assert.equal(f.day(today).dataset.level,'2');
});

test('从年图点击某一天后，切到月视图沿用该日期',async t=>{
  const f=home(t);await f.refresh();
  await f.click('[data-period=year]');
  await f.click('[data-trend-day="2028-02-29"]');
  await f.click('[data-period=month]');
  assert.equal(f.days().length,29);
  assert.equal(f.days().at(-1),leap);
});

test('主页排期沿用当前日期，待办改期不重读活动，年历不查询待办',async t=>{
  const f=home(t);await f.refresh();
  await f.click('[data-period=week]');
  await f.click('[data-trend-action=expand]');
  assert.deepEqual(f.plans,[today]);assert.deepEqual(f.opened,[]);
  const previous=f.months.length,queries=f.due.length;
  f.page.refreshHomeTodos(false,true);await tick();
  assert.equal(f.months.length,previous);assert.equal(f.due.length,queries+1);
  assert.ok(f.day(leap).querySelector('[data-activity=task]'));
  await f.click('[data-period=year]');
  const annual=f.months.length;
  f.page.refreshHomeTodos(false,true);await tick();
  assert.equal(f.months.length,annual);assert.equal(f.due.length,queries+1);
});
