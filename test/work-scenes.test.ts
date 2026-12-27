import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import type {ShelfPort,ShelfEntry} from '../src/work/shelf.ts';
import {WorkPage} from '../src/work/page.ts';
import type {CatalogWork} from '../src/work/catalog.ts';
import type {ScenePorts,WorkArea} from '../src/work/work-scenes.ts';
import {homeTodoSource,dueDays} from '../src/work/calendar-due.ts';
import type {TodoSeed,TodoKernel,WorkGroupScope} from '../src/todos/types.ts';
import type {TodoState} from '../src/todos/service.ts';

const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const noop=async()=>{};
const id=(n:number)=>'20280201000000-'+String(n).padStart(7,'0');
function work(n:number):CatalogWork{
  const key=id(n);
  return {id:key,record:{value:{id:key,title:'书目 '+n,goal:'',status:n===5?'completed':'active',group:n<3?'阅读':'项目'}},
    tasks:{value:[]},rooms:{value:[]},chats:{value:[]},documents:{value:[]},resume:{value:null}};
}
async function mount(t:TestContext,shelf?:ShelfPort,direct=false){
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true});
  const root=dom.window.document.querySelector('main')!;
  const works=[1,2,3,4,5].map(work);
  const info={dirty:false,active:0,created:0,reads:0,history:0,external:0,chats:[] as string[]};
  const state:TodoState={schema:1,scopes:[],items:{}};
  const service=homeTodoSource({kernel:{list:async()=>[]} as unknown as TodoKernel,read:async()=>state,toggle:async task=>task});
  const calendars:{state:Parameters<ScenePorts['calendar']>[1];group?:WorkGroupScope}[]=[];
  const tasks:TodoSeed[]=[];
  const callbacks:(()=>void)[]=[];
  function panel<T>(host:HTMLElement,read:()=>T,closed:()=>void){
    assert.equal(info.active++,0);
    info.created++;
    const el=host.ownerDocument.createElement('section');host.append(el);
    return {canLeave:()=>!info.dirty,snapshot:read,dispose:()=>{info.active--;el.remove();closed();}};
  }
  const page=new WorkPage(root,{shelf,context:null,taskIntegration:false,
    scenes:{
      calendar(host,state,group,closed){
        calendars.push({state,group});
        return panel(host,()=>state,closed);
      },
      tasks(host,seed,section,closed){
        tasks.push(seed);callbacks.push(()=>{section('inbox');closed();});
        return panel(host,()=>({view:seed.view!,category:seed.category,keyword:seed.keyword,filters:seed.filters}),closed);
      }
    },
    catalog:{load:async()=>{info.reads++;return {works,continueWorks:[works[3]],recentTasks:{kind:'found',value:[]}};}},
    actions:{enter:noop,create:noop,openDocument:noop,linkDocument:noop,resume:noop,setGroup:noop,
      openChat:async(_,link)=>{info.chats.push(link.connectionId);},calendar:()=>{info.external++;}},
    homeCalendar:{now:()=>new Date('2028-03-01T12:00'),agenda:{...service,reschedule:async()=>state},
      history:{month:async()=>{info.history++;return [];}},
      dueDays:(a,b,current,g,c)=>dueDays(service,a,b,current,g,c)},
    homeTodos:{service,open:()=>{},openBlock:noop}});
  t.after(()=>{page.dispose();dom.window.close();});
  const find=(s:string)=>{const el=root.querySelector<HTMLSelectElement>(s);assert.ok(el,s);return el;};
  const click=(s:string)=>find(s).click();
  function change(selector:string,value:string,event='change'){
    const field=find(selector);field.value=value;
    field.dispatchEvent(new dom.window.Event(event,{bubbles:true}));
  }
  const active=()=>find('.sac-nav-pages [aria-current=page]').dataset.area;
  const go=(area:WorkArea)=>click('.sac-nav-pages [data-area='+area+']');
  const group=(name:string)=>change('[data-work-group-filter]',name);
  if(direct)page.show({kind:'home',area:'shelf'});
  await page.refresh();await tick();
  return {info,works,page,root,calendars,tasks,callbacks,go,group,active,click,find,change};
}

test('首页只预览三项，工作区列表保留搜索和状态，详情返回和直接点击导航都恢复上次位置',async t=>{
  const f=await mount(t);
  assert.equal(f.root.querySelectorAll('.sac-nav-pages button').length,5);
  assert.equal(f.root.querySelectorAll('[data-work-card]').length,3);
  assert.equal(f.find('[data-work-card]').dataset.workCard,id(4));
  assert.equal(f.root.querySelector('[data-work-search]'),null);
  f.go('works');
  assert.equal(f.root.querySelectorAll('[data-work-card]').length,5);
  f.change('[data-work-search]','书目 2','input');f.click('[data-home-status=active]');
  for(const action of ['[data-page-action=back]','.sac-nav-pages [data-area=works]']){
    f.click('[data-page-action=detail]');await tick();
    f.click(action);await tick();
    assert.equal(f.active(),'works');
    assert.equal(f.find('[data-work-search]').value,'书目 2');
    assert.equal(f.find('[data-home-status=active]').getAttribute('aria-pressed'),'true');
  }
  f.go('home');assert.equal(f.root.querySelectorAll('[data-work-card]').length,3);
  f.go('works');assert.equal(f.root.querySelectorAll('[data-work-card]').length,1);
});

test('日历任务联动分组和分类，收集箱保留独立筛选，跨页无额外目录或热力读取',async t=>{
  const f=await mount(t);
  f.group('阅读');f.go('calendar');
  const cal=f.calendars[0];
  assert.deepEqual([...cal.group!.works.keys()],[id(1),id(2)]);
  Object.assign(cal.state,{view:'month',day:'2028-04-15',category:'书评'});
  f.go('tasks');
  assert.equal(f.tasks[0].workNames?.get(id(4)),'书目 4');
  assert.equal(f.tasks[0].category,'书评');assert.equal(f.tasks[0].group,cal.group);
  const filters={day:'2028-04-16',important:true,source:'one'};
  Object.assign(f.tasks[0],{keyword:'笔记',view:'later',filters});
  f.go('inbox');assert.equal(f.tasks[1].view,'inbox');
  assert.equal(f.tasks[1].group,undefined);assert.equal(f.tasks[1].category,undefined);
  assert.equal(f.root.querySelector('[data-work-group-filter]'),null);
  Object.assign(f.tasks[1],{keyword:'独立',category:'其他',filters:{important:true}});
  f.go('tasks');assert.deepEqual(f.tasks[2],f.tasks[0]);
  f.go('calendar');assert.deepEqual(f.calendars[1],cal);
  f.callbacks[0]();assert.equal(f.active(),'calendar');
  f.go('inbox');assert.deepEqual(f.tasks[3],f.tasks[1]);
  f.go('tasks');f.group('项目');
  assert.equal(f.tasks.at(-1)?.group?.name,'项目');
  assert.equal(f.tasks.at(-1)?.category,undefined);
  assert.equal(f.tasks.at(-1)?.filters,undefined);
  assert.equal(f.info.reads,1);assert.equal(f.info.history,0);assert.equal(f.info.active,1);
});

test('草稿阻止换组和跳页，隐藏时回收干净面板并且仅恢复一次',async t=>{
  const f=await mount(t);
  f.go('tasks');f.info.dirty=true;
  f.go('calendar');f.group('项目');f.page.show({kind:'home'});f.page.refreshHomeTodos();
  assert.equal(f.active(),'tasks');assert.equal(f.find('[data-work-group-filter]').value,'*');
  f.root.hidden=true;f.page.releaseHiddenRows();assert.equal(f.info.active,1);
  f.root.hidden=false;f.page.refreshReadingProgress();
  assert.equal(f.info.created,1);
  f.info.dirty=false;f.tasks[0].keyword='恢复';
  f.root.hidden=true;f.page.releaseHiddenRows();assert.equal(f.info.active,0);
  f.root.hidden=false;f.page.refreshReadingProgress();f.page.refreshReadingProgress();
  assert.equal(f.tasks[1].keyword,'恢复');assert.equal(f.info.created,2);
  assert.ok(f.page.focusScene('tasks'));assert.ok(!f.page.focusScene('calendar'));
  f.page.dispose();assert.equal(f.info.active,0);
});

test('从首页放大明确采用当前周月选择，刷新时保留组内最新成员',async t=>{
  const f=await mount(t);
  f.group('阅读');f.go('calendar');
  Object.assign(f.calendars[0].state,{view:'day',planning:false});
  f.go('home');f.click('[data-agenda-view=month]');await tick();
  f.click('[data-trend-action=expand]');
  assert.equal(f.info.external,0);assert.equal(f.active(),'calendar');
  assert.equal(f.calendars[1].state.view,'month');assert.ok(f.calendars[1].state.planning);
  f.works[0].record.value!.group='项目';await f.page.refresh();
  assert.deepEqual([...f.calendars.at(-1)!.group!.works.keys()],[id(2)]);
});

test('继续对话仅使用该工作区、文档下唯一的已就绪会话，连接重名时不自动选择',async t=>{
  const f=await mount(t),row=f.works[3],key=row.id;
  row.documents.value=[{id:key,title:{value:'书目'},kind:'root',sourceState:'verified'}];
  row.resume.value={workId:key,documentId:key,focusBlockId:null,taskId:null,chatId:'chat',updatedAt:'2028-01-01'};
  const link={workId:key,documentRootId:key,chatId:'chat',connectionId:'one',profile:'default',adapter:'studio' as const,
    storedSessionId:null,installId:null,title:'上次会话',state:'ready' as const};
  row.chats.value=[link];await f.page.refresh();
  f.click('[data-page-action=resume-chat]');await tick();assert.deepEqual(f.info.chats,['one']);
  row.chats.value.push({...link,connectionId:'two'});await f.page.refresh();
  const button=f.find('[data-page-action=resume-chat]');
  assert.ok(button.hidden);button.click();await tick();assert.deepEqual(f.info.chats,['one']);
});

test('管理工作区直达完整列表，旧首页入口仍只显示最近三项，切换时保留筛选',async t=>{
  const {workListRoute}=await import('../src/work/destinations.ts');
  const f=await mount(t);
  f.page.show(workListRoute);
  assert.equal(f.active(),'works');
  assert.equal(f.root.querySelectorAll('[data-work-card]').length,5);
  f.change('[data-work-search]','书目 2','input');
  f.page.show({kind:'home'});
  assert.equal(f.active(),'home');
  assert.equal(f.root.querySelectorAll('[data-work-card]').length,3);
  f.page.show(workListRoute);
  assert.equal(f.find('[data-work-search]').value,'书目 2');
  assert.equal(f.root.querySelectorAll('[data-work-card]').length,1);
});

function shelfFixture(){
  const opened:ShelfEntry[]=[],catalogs:(number|null)[]=[];
  const port:ShelfPort={
    start(data,home){
      catalogs.push(data?.works.length??null);
      return {next:async()=>({books:[4,1].map(n=>({sourceId:id(20+n),ambiguous:false,entries:[{
        workId:id(n),sourceId:id(20+n),workspaceId:id(n+50),title:'文章 '+n,workTitle:'书目 '+n,kind:'document',at:n
      }]})),loading:false,more:false})};
    },
    open:async entry=>{opened.push(entry);}
  };
  return {opened,catalogs,port};
}

test('书架常驻首页，筛选工作区不会丢书，切回读过的页面仍可搜索原文和返回工作区',async t=>{
  const s=shelfFixture(),f=await mount(t,s.port);
  assert.equal(f.root.querySelectorAll('.sac-nav-pages button').length,6);
  assert.ok(f.find('[data-reading-shelf]').nextElementSibling?.matches('[data-home-calendar]'));
  f.group('阅读');
  assert.equal(f.root.querySelectorAll('[data-shelf-book]').length,2);
  f.click('[data-shelf-open="'+id(24)+'"]');
  assert.equal(s.opened[0]?.workId,id(4));
  f.click('[data-shelf-all]');
  await tick();
  assert.equal(f.active(),'shelf');
  assert.equal(f.root.querySelector('[data-work-group-filter],[data-home-todos],[data-home-calendar]'),null);
  f.change('[data-shelf-search]','文章 4','input');
  f.root.hidden=true;f.page.releaseHiddenRows();
  const detached=f.find('[data-shelf-open]');
  detached.click();assert.equal(s.opened.length,1);
  f.root.hidden=false;f.page.refreshReadingProgress();await tick();
  assert.equal(f.find('[data-shelf-search]').value,'文章 4');
  assert.equal(f.root.querySelectorAll('[data-shelf-book]').length,1);
  f.click('[data-shelf-work]');await tick();
  assert.equal(f.page.displayedFocusWork(),id(4));
  f.click('[data-page-action=back]');await tick();
  assert.equal(f.active(),'shelf');
  assert.equal(f.find('[data-shelf-search]').value,'文章 4');
  f.go('works');await tick();
  assert.equal(f.find('[data-work-group-filter]').value,'阅读');
  assert.equal(f.root.querySelectorAll('[data-work-card]').length,2);
});

test('从顶部直达书架无需先读取所有工作区、对话和日历，离开时再加载其他内容',async t=>{
  const s=shelfFixture(),f=await mount(t,s.port,true);
  assert.equal(f.active(),'shelf');
  assert.equal(f.info.reads,0);assert.equal(f.info.history,0);
  assert.deepEqual(s.catalogs,[null]);
  f.click('[data-shelf-open]');assert.equal(s.opened.length,1);
  await f.page.refresh();
  assert.equal(f.info.reads,0);
  f.go('home');await tick();
  assert.equal(f.info.reads,1);
  assert.equal(s.catalogs.at(-1),5);
  assert.equal(f.active(),'home');
  assert.ok(f.find('[data-home-calendar]'));
});

test('首页与导航共用任务名称，查看全部沿用今天和分组，清除无关的旧搜索和筛选',async t=>{
  const f=await mount(t);
  const title=f.find('.sac-nav-pages [data-area=tasks]').textContent;
  assert.equal(title,'任务');
  assert.equal(f.find('[data-home-todos] h2').textContent,title);
  assert.equal(f.find('[data-home-todos]').getAttribute('aria-label'),title);
  assert.equal(f.find('[data-home-todos] [data-page-action=todo-add]').textContent?.trim(),'新建任务');
  f.group('阅读');
  f.go('tasks');
  Object.assign(f.tasks.at(-1)!,{view:'done',keyword:'上次搜索',filters:{important:true}});
  f.go('home');f.go('tasks');
  assert.equal(f.tasks.at(-1)?.keyword,'上次搜索');
  for(const view of ['today','all']){
    f.go('home');
    f.click('[data-todo-view='+view+']');
    f.click('[data-home-todos] [data-page-action=todos]');
    assert.equal(f.active(),'tasks');
    const seed=f.tasks.at(-1)!;
    assert.equal(seed.view,view);
    assert.equal(seed.group?.name,'阅读');
    assert.equal(seed.filters,undefined);
    assert.equal(seed.keyword,undefined);
  }
});

test('首页和侧栏重新打开书架时显示自己选的书，阅读页暂时遮挡时保留当前筛选',async t=>{
  const s=shelfFixture(),changes:string[]=[];
  s.port.setOnShelf=async(entry,on)=>{if(on)changes.push(entry.sourceId);};
  const f=await mount(t,s.port);
  f.go('shelf');await tick();
  f.click('[data-shelf-mode=recent]');
  f.change('[data-shelf-search]','文章 4','input');
  f.root.hidden=true;f.page.releaseHiddenRows();
  f.root.hidden=false;f.page.refreshReadingProgress();await tick();
  assert.equal(f.find('[data-shelf-mode=recent]').getAttribute('aria-pressed'),'true');
  f.click('[data-shelf-mark=add]');await tick();
  assert.deepEqual(changes,[id(24)]);
  f.go('home');await tick();
  f.click('[data-shelf-all]');await tick();
  assert.equal(f.find('[data-shelf-mode=books]').getAttribute('aria-pressed'),'true');
  assert.equal(f.find('[data-shelf-search]').value,'');
});
