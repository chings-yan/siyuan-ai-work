import {openTaskProjectFilter} from '../src/work/task-project-filter.ts';
import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import type {ShelfPort,ShelfEntry} from '../src/work/shelf.ts';
import type {ProjectTaskService} from '../src/work/project-tasks.ts';
import type {DiaryPort} from '../src/work/daily-page.ts';
import {WorkPage} from '../src/work/page.ts';
import type {CatalogWork} from '../src/work/catalog.ts';
import type {ScenePorts,WorkArea} from '../src/work/work-scenes.ts';
import {homeTodoSource,dueDays} from '../src/work/calendar-due.ts';
import type {TodoSeed,TodoKernel,WorkGroupScope,NativeTodo} from '../src/todos/types.ts';
import type {TodoState} from '../src/todos/service.ts';

const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const noop=async()=>{};
const id=(n:number)=>'20280201000000-'+String(n).padStart(7,'0');
function work(n:number):CatalogWork{
  const key=id(n);
  return {id:key,record:{value:{id:key,title:'书目 '+n,goal:'',status:n===5?'completed':'active',group:n<3?'阅读':'项目'}},
    tasks:{value:[]},rooms:{value:[]},chats:{value:[]},documents:{value:[]},resume:{value:null}};
}
async function mount(t:TestContext,shelf?:ShelfPort,direct=false,todayNote?:()=>void,projectService?:ProjectTaskService,diary?:DiaryPort){
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true});
  const root=dom.window.document.querySelector('main')!;
  const works=[1,2,3,4,5].map(work);
  const info={dirty:false,active:0,created:0,refreshes:0,reads:0,history:0,external:0,sidebar:0,chats:[] as string[]};
  const state:TodoState={schema:1,scopes:[],items:{}};
  const service=homeTodoSource({kernel:{list:async()=>[]} as unknown as TodoKernel,read:async()=>state,toggle:async task=>task});
  const calendars:{state:Parameters<ScenePorts['calendar']>[1];group?:WorkGroupScope}[]=[];
  const tasks:TodoSeed[]=[];
  const projectTasks:string[]=[],added:string[]=[];
  const callbacks:(()=>void)[]=[];
  function panel<T>(host:HTMLElement,read:()=>T,closed:()=>void){
    assert.equal(info.active++,0);
    info.created++;
    const el=host.ownerDocument.createElement('section');host.append(el);
    return {canLeave:()=>!info.dirty,snapshot:read,dispose:()=>{info.active--;el.remove();closed();}};
  }
  const page=new WorkPage(root,{shelf,projectService,diary,projectVisibility:{hidden:false},context:null,taskIntegration:false,
    scenes:{
      calendar(host,state,group,closed){
        calendars.push({state,group});
        return panel(host,()=>state,closed);
      },
      tasks(host,seed,section,closed){
        tasks.push(seed);callbacks.push(()=>{section('inbox');closed();});
        const mounted=panel(host,()=>({layout:seed.layout,view:seed.view!,category:seed.category,keyword:seed.keyword,filters:seed.filters,
          status:seed.status,includeDone:seed.includeDone}),closed);
        return {...mounted,refreshTasks:()=>{info.refreshes++;}};
      }
    },
    catalog:{load:async()=>{info.reads++;return {works,continueWorks:works.slice(3,4),recentTasks:{kind:'found',value:[]}};}},
    actions:{todayNote,setStatus:async(key,status,before,current)=>{
      const original=works.find(w=>w.id===key)?.record.value;
      if(!original||original.status!==before||!current())return false;
      original.status=status;return true;
    },openSidebar(){info.sidebar++;},enter:noop,create:noop,openDocument:noop,linkDocument:noop,resume:noop,setGroup:noop,
      todos:key=>projectTasks.push(key!),addTodo:key=>added.push(key),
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
  const group=(name:string)=>active()==='inbox'?change('[data-inbox-group]',name):
    click('[data-page-action=filter-group][value="'+name+'"]');
  if(direct)page.show({kind:'home',area:'shelf'});
  await page.refresh();await tick();
  return {info,works,page,root,calendars,tasks,callbacks,go,group,active,click,find,change,added,projectTasks};
}

test('最近项目和项目列表可直接添加任务，查看和添加锁定所点项目，保留搜索和筛选',async t=>{
  const f=await mount(t);
  const add='[data-page-action=add-todo]',list='[data-page-action=work-todos]';
  f.click('[data-work-card="'+id(4)+'"] '+add);
  assert.deepEqual(f.added,[id(4)]);
  assert.equal(f.active(),'home');
  f.go('works');
  f.change('[data-work-search]','书目 2','input');
  f.click(list);f.click(add);
  assert.deepEqual(f.projectTasks,[id(2)]);
  assert.deepEqual(f.added,[id(4),id(2)]);
  assert.equal(f.active(),'works');
  assert.equal(f.find('[data-work-search]').value,'书目 2');
  assert.equal(f.info.created,0);
  assert.equal(f.info.reads,1);
  f.find(add).dataset.workId=id(1);f.click(add);
  f.works[1].record.value!.id=id(3);f.click(list);
  assert.equal(f.added.length,2);assert.equal(f.projectTasks.length,1);
});

test('首页只预览三项，工作区列表保留搜索和状态，详情返回和直接点击导航都恢复上次位置',async t=>{
  const f=await mount(t);
  assert.equal(f.root.querySelectorAll('.sac-nav-pages button').length,5);
  assert.equal(f.root.querySelectorAll('[data-work-card]').length,3);
  assert.equal(f.find('[data-work-card]').dataset.workCard,id(4));
  assert.equal(f.root.querySelector('[data-work-search]'),null);
  f.go('works');
  assert.equal(f.find('[data-home-status=active]').getAttribute('aria-pressed'),'true');
  assert.equal(f.root.querySelectorAll('[data-work-card]').length,4);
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

test('项目页分组选择与侧栏共用范围，不依赖展开状态，关键字只过滤项目',async t=>{
  const f=await mount(t);
  f.go('works');
  const select='select[data-project-group-filter]';
  const reads=f.info.reads;
  assert.equal(f.find(select).value,'*');
  f.click('[data-page-action=toggle-group][data-group="阅读"]');
  f.change(select,'阅读');
  assert.equal(f.find('.sac-nav-groups [aria-pressed=true]').value,'阅读');
  assert.equal(f.root.querySelectorAll('[data-work-card]').length,2);
  f.change('[data-work-search]','书目 2','input');
  assert.equal(f.root.querySelectorAll('[data-work-card]').length,1);
  f.go('tasks');
  assert.deepEqual([...f.tasks.at(-1)!.group!.works.keys()],[id(1),id(2)]);
  f.go('calendar');assert.equal(f.calendars.at(-1)?.group?.name,'阅读');
  f.go('works');f.group('项目');
  assert.equal(f.find(select).value,'项目');
  f.change(select,'*');f.go('tasks');
  assert.equal(f.tasks.at(-1)?.group,undefined);
  assert.equal(f.info.reads,reads);
});

test('日历任务联动分组和分类，收集箱保留独立筛选，跨页无额外目录或热力读取',async t=>{
  const f=await mount(t);
  f.group('阅读');f.go('calendar');
  const cal=f.calendars[0];
  assert.equal(cal.state.view,'month');
  assert.deepEqual([...cal.group!.works.keys()],[id(1),id(2)]);
  Object.assign(cal.state,{view:'week',day:'2028-04-15',category:'书评'});
  f.go('tasks');
  assert.equal(f.tasks[0].workNames?.get(id(4)),'书目 4');
  assert.equal(f.tasks[0].layout,'board');assert.equal(f.tasks[0].category,'书评');assert.equal(f.tasks[0].group,cal.group);
  const filters={day:'2028-04-16',important:true,source:'one'};
  Object.assign(f.tasks[0],{keyword:'笔记',view:'later',filters});
  f.go('inbox');assert.equal(f.tasks[1].view,'inbox');
  assert.equal(f.tasks[1].group,undefined);assert.equal(f.tasks[1].category,undefined);
  assert.match(f.find('[data-work-group-filter]').textContent!,/阅读/);
  assert.equal(f.root.querySelectorAll('[data-inbox-project]').length,2);
  Object.assign(f.tasks[1],{keyword:'独立',category:'其他',filters:{important:true}});
  f.go('tasks');assert.deepEqual(f.tasks[2],f.tasks[0]);
  f.go('calendar');assert.deepEqual(f.calendars[1],cal);
  f.callbacks[0]();assert.equal(f.active(),'calendar');
  f.go('inbox');assert.deepEqual(f.tasks[3],f.tasks[1]);
  f.go('tasks');f.group('项目');
  assert.equal(f.tasks.at(-1)?.group?.name,'项目');
  assert.equal(f.tasks.at(-1)?.category,'书评');
  assert.equal(f.tasks.at(-1)?.filters,undefined);
  assert.equal(f.info.reads,1);assert.equal(f.info.history,0);assert.equal(f.info.active,1);
});

test('草稿阻止换组和跳页，隐藏时回收干净面板并且仅恢复一次',async t=>{
  const f=await mount(t);
  f.go('tasks');f.info.dirty=true;
  f.go('calendar');f.group('项目');f.page.show({kind:'home'});f.page.refreshHomeTodos();
  assert.equal(f.active(),'tasks');assert.equal(f.find('[data-work-group-filter] [aria-pressed=true]').value,'*');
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

test('日历保留单日选择，回到首页明确切周后从侧栏进入也跟随周视图',async t=>{
  const f=await mount(t);
  f.go('calendar');
  Object.assign(f.calendars[0].state,{view:'day',day:'2028-03-12',category:'分享'});
  f.go('tasks');f.go('calendar');
  assert.deepEqual(f.calendars[1].state,f.calendars[0].state);
  f.go('home');f.click('[data-agenda-view=week]');await tick();
  f.go('calendar');
  assert.deepEqual(f.calendars[2].state,{view:'week',day:'2028-03-12',category:'分享',planning:true});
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
  assert.equal(f.root.querySelectorAll('[data-work-card]').length,4);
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

for(const shelf of [true,false])test('先项目再任务，收集箱可单独进入 · '+(shelf?'含书架':'无书架'),async t=>{
  const f=await mount(t,shelf?shelfFixture().port:undefined);
  const nav=()=>Array.from(f.root.querySelectorAll<HTMLButtonElement>('.sac-nav-pages button'),b=>[b.dataset.area,b.textContent]);
  const expected=[['home','首页'],...(shelf?[['shelf','书架']]:[]),['calendar','日历'],['works','项目'],['tasks','任务'],['inbox','收集箱']];
  assert.deepEqual(nav(),expected);
  assert.deepEqual(Array.from(f.root.querySelectorAll('.sac-home-main h2'),h=>h.textContent),
    [...(shelf?['继续阅读']:[]),'日历','最近项目','任务']);
  assert.equal(f.find('.sac-page-header [data-page-action=create]').textContent,'新建项目');
  assert.equal(f.find('.sac-page-header [data-area=works]').textContent,'项目列表');
  f.works[0].record.value!.title='工作区设计研究';
  f.go('works');
  assert.equal(f.active(),'works');
  assert.equal(f.find('.sac-page-header h2').textContent,'项目');
  assert.equal(f.find('[data-work-card="'+id(1)+'"] [data-page-action=detail]').getAttribute('aria-label'),'进入项目 工作区设计研究');
  f.go('tasks');assert.equal(f.active(),'tasks');
  f.go('inbox');assert.equal(f.active(),'inbox');
  assert.equal(f.tasks.at(-1)?.view,'inbox');
  assert.deepEqual(nav(),expected);
});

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
  assert.equal(f.find('[data-work-group-filter] [aria-pressed=true]').value,'阅读');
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

test('主页与完整日历双向沿用所选日期和日视图，不额外挂载日历',async t=>{
  const f=await mount(t);
  f.click('[data-agenda-view=day]');await tick();
  f.click('[data-trend-action=prev]');await tick();
  f.click('[data-trend-action=expand]');
  assert.deepEqual(f.calendars[0].state,{day:'2028-02-29',view:'day',category:undefined,planning:true});
  assert.equal(f.info.active,1);assert.equal(f.info.external,0);
  Object.assign(f.calendars[0].state,{day:'2029-01-01'});
  f.go('home');await tick();
  assert.ok(f.find('[data-agenda-view=day][aria-pressed=true]'));
  assert.equal(f.find('[data-selected][data-month-day]').dataset.monthDay,'2029-01-01');
  f.click('[data-trend-action=prev]');await tick();
  assert.equal(f.find('[data-selected][data-month-day]').dataset.monthDay,'2028-12-31');
  f.click('[data-agenda-view=week]');await tick();
  assert.equal(f.find('[data-selected][data-month-day]').dataset.monthDay,'2028-12-31');
  assert.equal(f.info.active,0);assert.equal(f.info.history,0);
});

test('今日笔记始终一键打开原生日记，分组常显并共享筛选，不重读项目',async t=>{
  let opened=0;
  const f=await mount(t,undefined,false,()=>{opened++;});
  const today='.sac-nav-pages [data-page-action=today-note]';
  assert.equal(f.find(today).textContent,'今日笔记');
  assert.deepEqual(Array.from(f.root.querySelectorAll('.sac-nav-groups [data-page-action=filter-group]'),b=>[b.getAttribute('value'),b.querySelector('small')?.textContent]),[['*','5 个项目'],['项目','3 个项目'],['阅读','2 个项目']]);
  f.group('阅读');
  f.go('tasks');f.click(today);
  assert.equal(f.info.active,1);
  assert.equal(f.tasks.at(-1)?.group?.name,'阅读');
  f.group('*');f.go('calendar');f.click(today);
  assert.equal(f.calendars.at(-1)?.group,undefined);
  assert.equal(f.active(),'calendar');
  assert.equal(opened,2);assert.equal(f.info.reads,1);
});

test('最近项目原地展开任务，按项目读取、添加和完成，项目名和文档分别进入详情和资料',async t=>{
  const box=id(101),rootId=id(102),calls:string[][]=[];
  const state:TodoState={schema:1,scopes:[],inbox:{id:rootId,box,title:'收集箱'},items:{}};
  const rows=new Map<string,NativeTodo>();
  function add(n:number,workId:string,title:string){
    const task={id:id(n),box,rootId,title,done:false,updated:'1'};
    rows.set(task.id,task);state.items[task.id]={manual:true,box,rootId,workId};
    return task;
  }
  for(let i=10;i<14;i++)add(i,id(4),'阅读 '+i);
  add(20,id(2),'交流');
  const unexpected=async()=>{throw Error('unexpected kernel operation');};
  const service:ProjectTaskService={
    kernel:{notebooks:unexpected,document:unexpected,createInbox:unexpected,create:unexpected,toggle:unexpected,
      get:async key=>rows.get(key)??null,links:async ids=>ids.map(i=>rows.get(i)!),
      list:async({ids})=>{calls.push([...ids!]);return ids!.map(i=>rows.get(i)!);}},
    reorder:async()=>{throw Error('unexpected reorder');},reparent:async()=>{throw Error('unexpected reparent');},
    read:async()=>state,
    toggle:async task=>{const updated={...task,done:!task.done};rows.set(task.id,updated);return updated;},
    add:async input=>({task:add(21,input.fields.workId!,input.title)})
  };
  const f=await mount(t,undefined,false,undefined,service);
  const wait=()=>new Promise(r=>setTimeout(r,100));
  const card=(n:number)=>'[data-work-card="'+id(n)+'"] ';
  const arrow=(n:number)=>card(n)+'[data-page-action=toggle-project-todos]';
  const summary=(n:number)=>card(n)+'[data-project-summary]';
  const compose=card(4)+'[data-project-compose]';
  const shown=(n:number)=>f.root.querySelectorAll(card(n)+'[data-project-task]').length;
  await wait();
  assert.deepEqual(calls,[]);
  const percent=()=>f.find(card(4)+'[data-project-progress]').textContent;
  assert.equal(percent(),'0%');
  const docs=card(4)+'[data-page-action=project-docs]';
  assert.equal(f.find(arrow(4)).textContent,'任务');
  assert.equal(f.find(arrow(4)).title,'展开任务');
  assert.equal(f.find(card(4)+'[data-page-action=add-todo]').textContent,'添加任务');
  assert.equal(f.find(docs).textContent,'文档');
  f.click(docs);await tick();
  assert.equal(f.find('[data-section][aria-current]').dataset.section,'documents');
  assert.equal(f.find('[data-page-action=add-todo]').textContent,'添加任务');
  f.click('[data-page-action=add-todo]');await tick();
  f.find('[data-project-compose-only] [data-project-compose]');
  assert.deepEqual(calls,[],'打开添加弹窗无需预读项目任务');
  f.click('[data-pt=dismiss-add]');
  assert.equal(f.root.querySelector('[data-project-compose]'),null);
  f.click('[data-page-action=back]');await wait();
  assert.equal(f.active(),'home');
  assert.deepEqual(calls,[]);
  assert.equal(f.find(arrow(4)).getAttribute('aria-expanded'),'false');
  assert.equal(f.find(summary(4)).hidden,true);
  f.click(arrow(4));await wait();
  assert.equal(f.active(),'home');
  assert.equal(f.find(arrow(4)).getAttribute('aria-expanded'),'true');
  assert.equal(f.find(arrow(4)).title,'收起任务');
  assert.equal(shown(4),3);
  assert.deepEqual(calls,[[10,11,12,13].map(id)]);
  f.click(arrow(4));
  assert.equal(f.find(summary(4)).childElementCount,0);
  f.click(card(4)+'[data-page-action=add-todo]');await tick();
  f.change(compose+' input','新任务','input');
  f.click(arrow(4));f.click(arrow(4));await wait();
  assert.equal(f.find(compose+' input').value,'新任务');
  f.click(arrow(2));await wait();
  assert.equal(shown(2),1);
  assert.deepEqual(calls.at(-1),[id(20)]);
  assert.equal(f.find(compose+' input').value,'新任务');
  f.click(compose+' [type=submit]');await tick();
  assert.equal(state.items[id(21)].workId,id(4));
  assert.equal(f.added.length,0);
  f.click('[data-project-task="'+id(21)+'"] [data-pt=toggle]');await tick();
  assert.equal(rows.get(id(21))?.done,true);
  assert.equal(percent(),'20%');
  f.click(arrow(2));f.click(card(4)+'[data-pt=undo]');await tick();
  assert.equal(rows.get(id(21))?.done,false);
  assert.equal(percent(),'0%');
  f.click(card(4)+'[data-pt=preview]');await wait();
  assert.equal(shown(4),5);
  f.click(card(4)+'[data-page-action=detail]');await tick();
  assert.equal(f.find('[data-section][aria-current]').dataset.section,'tasks');
  f.click('[data-page-action=back]');await wait();
  assert.equal(f.find(arrow(4)).getAttribute('aria-expanded'),'true');
  assert.equal(shown(4),5,'返回后保留展开的任务窗口');
  f.go('works');await wait();
  assert.equal(f.find(arrow(4)).textContent,'任务');
  assert.equal(f.find(docs).textContent,'文档');
  assert.equal(shown(4),3);
  assert.equal(shown(2),1);
  f.click(arrow(4));
  assert.equal(shown(4),0);
  assert.equal(shown(2),1);
  const all='[data-page-action=toggle-summaries]',reads=calls.length;
  assert.equal(f.find(all).textContent,'收起全部');
  f.click(all);
  assert.equal(f.find(all).textContent,'展开全部');
  assert.equal(shown(2),0);
  assert.equal(shown(4),0);
  assert.equal(percent(),'0%');
  assert.equal(calls.length,reads);
  f.click(arrow(2));await wait();
  assert.equal(shown(2),1);
  assert.equal(shown(4),0);
  assert.equal(f.find(all).textContent,'收起全部');
  f.click(all);f.click(all);await wait();
  assert.equal(shown(4),3);
  assert.equal(shown(2),1);
  assert.equal(f.find(arrow(4)).getAttribute('aria-expanded'),'true');
  f.go('home');await wait();
  assert.equal(shown(4),5);
  assert.equal(shown(2),0);
});

test('项目筛选与批量操作紧邻任务，锁定当前项目，不出现在其他栏目',async t=>{
  const service:ProjectTaskService={
    kernel:{list:async()=>[]} as unknown as TodoKernel,
    read:async()=>({schema:1,scopes:[],items:{}}),
    toggle:async task=>task,
    add:async()=>{throw Error('unexpected add');},
    reorder:async()=>{throw Error('unexpected reorder');},
    reparent:async()=>{throw Error('unexpected reparent');}
  };
  const f=await mount(t,undefined,false,undefined,service);
  const action='[data-page-action=todos]';
  f.page.show({kind:'detail',workId:id(4),section:'tasks'});
  await tick();
  const tools=f.find('.sac-pt-top '+action);
  assert.equal(tools.textContent,'筛选与批量操作');
  assert.equal(tools.getAttribute('aria-haspopup'),'dialog');
  assert.equal(f.root.querySelectorAll(action).length,1);
  tools.click();
  assert.deepEqual(f.projectTasks,[id(4)]);
  for(const section of ['documents','sessions','timeline']){
    f.click('[data-section='+section+']');await tick();
    assert.equal(f.root.querySelector(action+',.sac-work-more'),null);
  }
});

test('阅读返回按真实入口恢复，保留书架筛选、选中条目和滚动位置',async t=>{
  const s=shelfFixture();
  s.port.setOnShelf=async()=>{};
  const f=await mount(t,s.port);
  const home=f.page.readerOrigin(id(24),id(54));
  assert.equal(home.label,'返回首页');
  f.go('shelf');await tick();
  f.click('[data-shelf-mode=recent]');
  f.change('[data-shelf-search]','文章 4','input');
  f.find('.sac-work-page').scrollTop=231;
  const shelf=f.page.readerOrigin(id(24),id(54));
  assert.equal(shelf.label,'返回书架');
  f.go('works');await tick();
  f.page.show(shelf.route);await tick();
  assert.equal(f.active(),'shelf');
  assert.equal(f.find('[data-shelf-search]').value,'文章 4');
  assert.equal(f.find('[data-shelf-mode=recent]').getAttribute('aria-pressed'),'true');
  assert.equal(f.find('.sac-work-page').scrollTop,231);
  assert.equal(f.root.ownerDocument.activeElement,f.find('[data-shelf-open="'+id(24)+'"]'));
  f.page.show(home.route);await tick();
  assert.equal(f.active(),'home');
  f.page.show({kind:'detail',section:'documents',workId:id(4)});await tick();
  const docs=f.page.readerOrigin(id(24));
  assert.equal(docs.label,'返回项目资料');
  assert.equal(docs.route.kind,'detail');
  assert.ok(docs.route.kind==='detail'&&docs.route.workId===id(4)&&docs.route.documentId===id(24));
});

test('收集箱保留侧栏项目，分组只筛目标，不重建列表或跳过草稿检查',async t=>{
  const f=await mount(t);
  f.go('inbox');
  const projects=()=>Array.from(f.root.querySelectorAll<HTMLElement>('[data-inbox-project]'),p=>p.dataset.workId);
  assert.deepEqual(projects(),[1,2,3,4,5].map(id));
  const mounted=f.find('[data-scene-host]');
  f.info.dirty=true;
  f.group('阅读');
  assert.deepEqual(projects(),[id(1),id(2)]);
  assert.equal(f.find('[data-scene-host]'),mounted);
  f.click('[data-page-action=open-sidebar]');
  assert.equal(f.info.sidebar,1);
  f.click('[data-inbox-project]');
  assert.equal(f.active(),'inbox');
  f.info.dirty=false;f.group('*');
  assert.equal(f.tasks.length,1);
  assert.equal(f.tasks[0].group,undefined);
  assert.equal(f.info.reads,1);
  f.click('[data-inbox-project]');
  assert.ok(f.root.querySelector('[data-work-page=detail]'));
});

test('收集箱仅有未分组项目时仍有目标，标题安全输出且不展示无效项目',async t=>{
  const f=await mount(t);
  f.works.splice(1);
  const project=f.works[0].record.value!;
  delete project.group;project.title='测试 <img>';
  await f.page.refresh();f.go('inbox');
  assert.equal(f.find('[data-inbox-project]').textContent,'测试 <img>');
  assert.equal(f.root.querySelector('[data-inbox-project] img'),null);
  f.works.length=0;
  await f.page.refresh();
  assert.equal(f.root.querySelector('[data-inbox-project]'),null);
  assert.match(f.find('[data-inbox-projects]').textContent!,/项目/);
});

test('项目较多时收集箱分批呈现目标，切换分组重置数量且复用原任务列表',async t=>{
  const f=await mount(t);
  for(let n=6;n<=54;n++)f.works.push(work(n));
  await f.page.refresh();f.go('inbox');
  const count=()=>f.root.querySelectorAll('[data-inbox-project]').length;
  assert.equal(count(),20);
  f.click('[data-page-action=inbox-next]');
  assert.equal(count(),40);
  assert.equal((f.root.ownerDocument.activeElement as HTMLElement).dataset.workId,id(21));
  f.group('阅读');assert.equal(count(),2);
  f.group('*');assert.equal(count(),20);
  assert.equal(f.tasks.length,1);
});

test('隐藏已完成项目后仍可回查，归属选项排除已完成但保留原名称',async t=>{
  const f=await mount(t);f.go('works');
  const check='[data-page-action=hide-completed]',last='[data-work-card="'+id(5)+'"]';
  f.click('[data-home-status=all]');f.find(last);f.click(check);
  assert.equal(f.root.querySelector(last),null);
  assert.equal(f.find('[data-home-status=all] span').textContent,'4');
  f.click('[data-home-status=completed]');f.find(last);
  f.go('tasks');assert.ok(f.tasks.at(-1)?.hiddenWorks?.has(id(5)));
  assert.equal(f.tasks.at(-1)?.workNames?.get(id(5)),'书目 5');
  f.go('inbox');assert.equal(f.root.querySelector('[data-inbox-project][data-work-id="'+id(5)+'"]'),null);
  f.go('works');f.click(check);f.click('[data-home-status=all]');f.find(last);
});

test('更改项目状态与撤销保留视口和相邻项目，隐藏完成项仅移出目标行',async t=>{
  const f=await mount(t);f.go('works');
  f.click('[data-home-status=all]');
  const key=id(2),field='[data-quick-work-status][data-work-id="'+key+'"]';
  const neighbor='[data-work-card="'+id(1)+'"]',scroll=f.find('.sac-work-page');
  const first=f.find(field),other=f.find(neighbor);
  scroll.scrollTop=236;first.focus();
  f.change(field,'paused');await tick();
  assert.equal(f.find(field),first);assert.equal(first.value,'paused');
  assert.equal(f.find(neighbor),other);assert.equal(scroll.scrollTop,236);
  assert.equal(f.root.ownerDocument.activeElement,first);
  f.click('[data-page-action=undo-status]');await tick();
  assert.equal(f.find(field),first);assert.equal(first.value,'active');
  f.click('[data-page-action=hide-completed]');
  const pinned=f.find(neighbor);
  f.change(field,'completed');await tick();
  assert.equal(f.root.querySelector(field),null);
  assert.equal(f.find(neighbor),pinned);
  assert.equal(f.find('[data-home-status=all] span').textContent,'3');
  f.click('[data-page-action=undo-status]');await tick();
  assert.equal(f.find(field).value,'active');assert.equal(f.find(neighbor),pinned);
});

test('收集箱重新唤出修复丢失的项目栏，不替换当前面板或丢弃输入',async t=>{
  const f=await mount(t);f.go('inbox');
  const host=f.find('[data-scene-host]');
  f.info.dirty=true;
  f.find('[data-inbox-projects]').remove();
  f.go('inbox');
  assert.equal(f.find('[data-scene-host]'),host);
  assert.equal(f.root.querySelectorAll('[data-inbox-project]').length,5);
  f.find('[data-inbox-projects]').replaceChildren();
  assert.ok(f.page.focusScene('inbox'));
  assert.equal(f.root.querySelectorAll('[data-inbox-project]').length,5);
});

test('收集箱的分组只过滤分配目标，项目计数带单位，其他页面保留原分组',async t=>{
  const f=await mount(t);
  f.go('works');f.group('阅读');f.go('inbox');
  const picker='select[data-inbox-group]';
  assert.equal(f.root.querySelector('.sac-nav-groups'),null);
  assert.match(f.find('[data-inbox-heading]').textContent!,/分配到项目/);
  assert.equal(f.find(picker).selectedOptions[0].textContent,'阅读（2 个项目）');
  f.group('项目');
  assert.equal(f.find(picker).selectedOptions[0].textContent,'项目（3 个项目）');
  assert.equal(f.root.querySelectorAll('[data-inbox-project]').length,3);
  assert.equal(f.tasks.length,1);
  f.go('works');assert.equal(f.find('[data-work-group-filter] [aria-pressed=true]').value,'阅读');
});

function projectFixture(){
  const box=id(1000),rootId=id(1001),project=id(1);
  const rows=new Map<string,NativeTodo>();
  const calls:string[]=[];
  const state:TodoState={schema:1,items:{},scopes:[],inbox:{id:rootId,box,title:'收集箱'}};
  const add=(n:number,workId=project,parentId?:string,done=false)=>{
    const key=id(n);
    rows.set(key,{id:key,title:'事项 '+n,box,rootId,updated:'a',done,parentId});
    state.items[key]={box,rootId,workId};
  };
  const unexpected=async()=>{throw Error('unexpected call');};
  const service:ProjectTaskService={
    read:async()=>structuredClone(state),
    kernel:{notebooks:unexpected,document:unexpected,createInbox:unexpected,create:unexpected,toggle:unexpected,
      get:async key=>rows.get(key)??null,
      list:async({ids})=>structuredClone(ids!.map(i=>rows.get(i)!))},
    toggle:async(task,scope)=>{
      assert.equal(scope?.works.has(state.items[task.id].workId!),true);
      const saved={...task,done:!task.done,updated:task.updated+'1'};
      calls.push(saved.id);rows.set(saved.id,saved);return saved;
    },
    add:unexpected,reparent:unexpected,reorder:unexpected
  };
  return {rows,state,service,calls,add};
}

test('完成项目覆盖收起和分页的任务，部分勾选保留进行中，整批撤销不改变此前完成项',async t=>{
  const p=projectFixture();
  for(let i=20;i<46;i++)p.add(i);
  p.add(60,id(1),id(20));p.add(61,id(2),id(20));p.add(62,id(1),undefined,true);
  const f=await mount(t,undefined,false,undefined,p.service);
  f.go('works');await new Promise(r=>setTimeout(r,90));
  const first='[data-work-card="'+id(1)+'"] ',field=first+'[data-quick-work-status]';
  const neighbor=f.find('[data-work-card="'+id(2)+'"]'),confirm='dialog [data-pt=confirm]';
  f.click(first+'[data-page-action=toggle-project-todos]');
  f.change(field,'completed');await tick();
  assert.match(f.find('dialog [data-summary]').textContent!,/27 项/);
  assert.equal(f.root.querySelectorAll('dialog li').length,10);
  assert.equal(f.find(field).value,'active');assert.equal(f.find(confirm).disabled,true);
  f.click('dialog [data-pt=dismiss]');await tick();
  assert.equal(p.calls.length,0);
  f.change(field,'completed');await tick();
  f.click('dialog [data-next]');await tick();
  const picked=f.find('dialog li input').value;
  f.click('dialog li input');f.click(confirm);await tick();
  assert.equal(f.find(field).value,'active');assert.deepEqual(p.calls,[picked]);
  f.change(field,'completed');await tick();
  f.click('dialog [data-all]');f.click(confirm);await tick();
  assert.equal(p.calls.length,27);
  assert.equal(p.rows.get(id(61))!.done,false);
  assert.ok(p.calls.indexOf(id(60))<p.calls.indexOf(id(20)));
  assert.equal(f.root.querySelector(field),null);
  assert.equal(f.find('[data-work-card="'+id(2)+'"]'),neighbor);
  f.click('[data-page-action=undo-status]');await tick();
  assert.equal(f.find(field).value,'active');
  assert.deepEqual([...p.rows.values()].filter(r=>r.done).map(r=>r.id),[picked,id(62)]);
});

test('详情完成与列表共用核对，提交前新添任务不写入，中途失败不关闭项目',async t=>{
  const p=projectFixture();p.add(20);p.add(21);
  const f=await mount(t,undefined,false,undefined,p.service);
  f.go('works');f.click('[data-work-card="'+id(1)+'"] [data-page-action=detail]');await tick();
  const field='[data-quick-work-status]';
  f.change(field,'completed');await tick();
  f.click('dialog [data-all]');p.add(22);
  f.click('dialog [data-pt=confirm]');await tick();
  assert.match(f.find('dialog [role=status]').textContent!,/已变化/);
  assert.equal(p.calls.length,0);f.click('dialog [data-pt=dismiss]');await tick();
  const toggle=p.service.toggle;
  p.service.toggle=async(...args)=>{
    if(p.calls.length===1)throw Error('写入失败');
    return toggle(...args);
  };
  f.change(field,'completed');await tick();f.click('dialog [data-all]');f.click('dialog [data-pt=confirm]');await tick();
  assert.equal(f.find(field).value,'active');
  assert.equal(p.calls.length,1);
  assert.match(f.find('[data-page-notice]').textContent!,/已确认完成 1 项.*项目未完成/);
  assert.equal(f.find('[data-project-progress]').textContent,'33%');
});

test('历史已完成项目只提示未完成任务，手动复核后不重写项目状态',async t=>{
  const p=projectFixture();p.add(20,id(5));
  const f=await mount(t,undefined,false,undefined,p.service);
  f.go('works');f.click('[data-home-status=completed]');await new Promise(r=>setTimeout(r,95));
  const review='[data-page-action=review-open]';
  assert.match(f.find(review).textContent!,/剩余 1 项/);
  assert.equal(p.calls.length,0);
  const reads=f.info.reads;
  f.click(review);await tick();f.click('dialog [data-all]');f.click('dialog [data-pt=confirm]');await tick();
  assert.equal(f.find('[data-quick-work-status]').value,'completed');
  assert.equal(f.info.reads,reads);
  assert.equal(f.root.querySelector(review),null);
  assert.equal(f.find('[data-project-progress]').textContent,'100%');
});

test('项目范围可进入单个项目，切组延续标签和布局，收集箱分配目标保持独立',async t=>{
  const f=await mount(t);
  f.go('tasks');
  Object.assign(f.tasks.at(-1)!,{category:'摘录',layout:'list'});
  f.group('阅读');
  f.click('[data-scope-work="'+id(2)+'"]');
  const single=f.tasks.at(-1)!;
  assert.equal(single.group!.workId,id(2));
  assert.equal(single.group!.name,'阅读');
  assert.deepEqual([...single.group!.works.keys()],[id(2)]);
  assert.equal(single.layout,'list');assert.equal(single.category,'摘录');
  f.go('calendar');
  assert.equal(f.calendars.at(-1)!.group,single.group);
  assert.equal(f.calendars.at(-1)!.state.category,'摘录');
  f.go('inbox');
  assert.equal(f.tasks.at(-1)!.group,undefined);
  f.go('tasks');f.group('阅读');
  assert.deepEqual([...f.tasks.at(-1)!.group!.works.keys()],[id(1),id(2)]);
  assert.equal(f.info.reads,1);
});

test('项目快捷筛选可按分组搜索、区分同名项目、隐藏完成项，关闭后移除菜单',t=>{
  const dom=new JSDOM('<main class="sac-work-page"><button></button></main>',{pretendToBeVisual:true});
  t.after(()=>dom.window.close());
  const doc=dom.window.document,trigger=doc.querySelector('button')!;
  const rows=Array.from({length:50},(_,i)=>work(i+1));
  rows[2].record.value!.title=rows[0].record.value!.title;
  rows[3].record={error:'不可读'};
  const selected:unknown[]=[];
  let closed=0;
  const open=()=>openTaskProjectFilter(trigger,rows,{name:'阅读',works:new Map()},true,
    (...args)=>selected.push(args),()=>closed++);
  open();
  const menu=doc.querySelector('[data-task-project-menu]')!;
  assert.ok(menu.querySelector('[data-project-choice=more]'));
  assert.equal(menu.querySelector('[data-project-choice="'+id(5)+'"]'),null);
  assert.equal(menu.querySelector('[data-project-choice="'+id(4)+'"]'),null);
  menu.querySelector<HTMLButtonElement>('[data-project-choice=more]')!.click();
  assert.ok(menu.querySelector('[data-project-choice="'+id(50)+'"]'));
  const input=menu.querySelector('input')!;
  input.value='阅读';
  input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  assert.equal(menu.querySelectorAll('[data-child]').length,2);
  assert.ok(menu.querySelector('[data-project-choice="group:阅读"]'));
  input.value='书目 1';
  input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  const option=menu.querySelector<HTMLButtonElement>('[data-project-choice="'+id(3)+'"]')!;
  assert.match(option.textContent!,/项目/);
  option.click();
  assert.deepEqual(selected,[['项目',id(3)]]);
  assert.equal(menu.isConnected,false);
  assert.equal(doc.activeElement,trigger);
  open();
  doc.querySelector('input')!.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(trigger.getAttribute('aria-expanded'),'false');
  assert.equal(closed,2);
  assert.equal(selected.length,1);
});

test('隐藏阅读项目只影响项目视图、分组数和最近项目，保留任务归属、同名分组和书架',async t=>{
 const f=await mount(t);
 f.works[3].record.value!.bookSourceId=id(40);
 f.works[0].record.value!.bookSourceId=id(1);
 f.go('works');
 const pref='[data-page-action=show-books]',book='[data-work-card="'+id(4)+'"]';
 f.find(book);assert.equal(f.find(pref).getAttribute('aria-checked'),'true');
 const reads=f.info.reads;
 f.click(pref);assert.equal(f.find(pref).getAttribute('aria-checked'),'false');
 assert.equal(f.root.querySelector(book),null);
 f.find('[data-work-card="'+id(2)+'"]');
 assert.equal(f.find('[data-home-status=active] span').textContent,'2');
 assert.equal(f.find('[data-page-action=filter-group][value="阅读"] small').textContent,'1 个项目');
 assert.equal(f.info.reads,reads);
 f.go('home');assert.equal(f.root.querySelector(book),null);
 f.go('tasks');assert.equal(f.tasks.at(-1)?.workNames?.get(id(4)),'书目 4');
 f.go('works');f.click(pref);f.find(book);
});

test('项目侧栏跟随当前状态，点击具体项目直达详情，返回仍保留原列表',async t=>{
  const f=await mount(t);
  f.works[1].record.value!.status='closed';
  f.go('works');
  const group='[data-page-action=expand-scope][value="阅读"]',row=(n:number)=>'[data-scope-work="'+id(n)+'"]';
  f.click(group);f.find(row(1));assert.equal(f.root.querySelector(row(2)),null);
  f.change('[data-work-search]','书目 3','input');
  f.click(row(1));await tick();
  assert.match(f.find('.sac-workspace-title').textContent!,/书目 1/);
  f.click('[data-page-action=back]');await tick();
  assert.equal(f.find('[data-work-search]').value,'书目 3');
  f.change('[data-work-search]','','input');
  f.click('[data-home-status=closed]');
  f.find(row(2));assert.equal(f.root.querySelector(row(1)),null);
  f.click('[data-home-status=active]');
  f.change('[data-quick-work-status][data-work-id="'+id(1)+'"]','closed');await tick();
  assert.equal(f.root.querySelector(row(1)),null);
  f.click('[data-page-action=undo-status]');await tick();
  f.find(row(1));
});

test('快捷添加或截图确认后就地刷新任务和收集箱，不重建正在浏览的面板',async t=>{
  const f=await mount(t);
  for(const area of ['tasks','inbox'] as const){
    f.go(area);
    const {created,refreshes}=f.info;
    f.page.refreshHomeTodos(true,true);
    assert.equal(f.info.created,created);
    assert.equal(f.info.refreshes,refreshes+1);
  }
});

test('任务页重新挂载保留状态，主动导航重新打开时交给启动偏好，首页预览显式选未完成',async t=>{
  const f=await mount(t);
  f.go('tasks');
  Object.assign(f.tasks.at(-1)!,{view:'done',keyword:'已提交'});
  f.page.refreshHomeTodos();
  assert.equal(f.tasks.at(-1)?.status,'done');
  assert.equal(f.tasks.at(-1)?.layout,'board');
  f.group('阅读');
  assert.equal(f.tasks.at(-1)?.status,'done');
  f.go('inbox');
  assert.equal(f.tasks.at(-1)?.status,undefined);
  f.go('tasks');
  assert.equal(f.tasks.at(-1)?.status,undefined);
  assert.equal(f.tasks.at(-1)?.view,'all');
  Object.assign(f.tasks.at(-1)!,{includeDone:true});
  f.root.hidden=true;f.page.releaseHiddenRows();f.root.hidden=false;f.page.refreshReadingProgress();
  assert.equal(f.tasks.at(-1)?.status,'all');
  f.go('home');
  f.click('[data-home-todos] [data-page-action=todos]');
  assert.equal(f.tasks.at(-1)?.status,'open');
  assert.equal(f.info.active,1);
});

test('日记直接返回任务保留历史，转去首页后再进任务按打开偏好显示',async t=>{
  const f=await mount(t,undefined,false,noop,undefined,{
    notes:{resolve:async()=>({book:id(9)})},
    tasks:{storage:{loadData:()=>undefined,saveData:()=>assert.fail()},service:{} as DiaryPort['tasks']['service']},
    create:()=>assert.fail(),openWindow:assert.fail,report:assert.fail
  });
  f.go('tasks');
  Object.assign(f.tasks.at(-1)!,{view:'done',keyword:'复盘'});
  const diary=async()=>{
    f.click('[data-page-action=today-note]');await tick();
    assert.ok(f.find('[data-diary-page]'));
    assert.equal(f.info.active,0);
  };
  await diary();
  f.click('[data-diary=back]');await tick();
  assert.equal(f.tasks.at(-1)?.status,'done');
  await diary();
  f.go('tasks');await tick();
  assert.equal(f.tasks.at(-1)?.status,'done');
  for(const home of [()=>f.go('home'),()=>f.page.show({kind:'home'})]){
    Object.assign(f.tasks.at(-1)!,{status:'done'});
    await diary();
    home();await tick();
    assert.equal(f.active(),'home');
    f.go('tasks');await tick();
    assert.equal(f.tasks.at(-1)?.status,undefined);
    assert.equal(f.tasks.at(-1)?.view,'all');
    assert.equal(f.tasks.at(-1)?.keyword,'复盘');
  }
});

test('清空项目和书架搜索只清关键词并返回原输入框',async t=>{
  const f=await mount(t,shelfFixture().port);
  f.go('works');f.group('阅读');
  f.change('[data-work-search]','书目 2','input');
  assert.equal(f.root.querySelectorAll('[data-work-card]').length,1);
  f.click('[data-work-search] + [data-search-clear]');
  assert.equal(f.find('[data-work-search]').value,'');
  assert.equal(f.root.ownerDocument.activeElement,f.find('[data-work-search]'));
  assert.equal(f.root.querySelectorAll('[data-work-card]').length,2);
  assert.equal(f.find('[data-home-status=active]').getAttribute('aria-pressed'),'true');
  f.go('shelf');await tick();
  f.change('[data-shelf-search]','找不到的书','input');
  assert.equal(f.root.querySelectorAll('[data-shelf-book]').length,0);
  f.click('[data-shelf-search] + [data-search-clear]');
  assert.equal(f.find('[data-shelf-search]').value,'');
  assert.equal(f.root.ownerDocument.activeElement,f.find('[data-shelf-search]'));
  assert.ok(f.root.querySelector('[data-shelf-book]'));
});
