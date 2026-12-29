import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { WorkPage, type WorkPageActions } from '../src/work/page.ts';
import type { CatalogSnapshot, CatalogWork } from '../src/work/catalog.ts';
import type { WorkStatus } from '../src/work/service.ts';

function workspace(n: number, status: WorkStatus): CatalogWork {
  const id = '20261130120000-' + String(n).padStart(7, '0');
  return {
    id, record: {value: {id, title: '工作区 ' + n, goal: '', status}}, resume: {value: null},
    documents: {value: []}, tasks: {value: []}, rooms: {value: []}, chats: {value: []},
  };
}

function home(t: TestContext, works: CatalogWork[], actions: Partial<WorkPageActions> = {},
  documentResumes?:ConstructorParameters<typeof WorkPage>[1]['documentResumes']) {
  const dom = new JSDOM('<main></main>', {pretendToBeVisual: true});
  const root = dom.window.document.querySelector('main')!;
  const task = {id: 'global', title: '全局待办', completed: false, documentId: null, projectId: null, createdAt: ''};
  const snapshot: CatalogSnapshot = {works, continueWorks: [], recentTasks: {kind: 'found', value: [task]}};
  const catalog = {load: async (workId?:string,_materials?:boolean):Promise<CatalogSnapshot> => workId
    ? {...snapshot, works: snapshot.works.filter(row => row.id === workId), continueWorks: []} : snapshot};
  const page = new WorkPage(root, {
    catalog,
    context: {documentId: '20261130120000-ccccccc', title: '当前文档', focusBlockId: null},documentResumes,
    taskReader: {search: async () => ({kind: 'found', value: [task]})},
    actions: {
      enter: async () => {}, resume: async () => {}, openDocument: async () => {}, task: async () => {},
      create: async () => {}, startDocument: async () => {}, linkDocument: async () => {}, ...actions,
    },
  });
  const button = (selector: string) => {
    const element = root.querySelector<HTMLButtonElement>(selector);
    assert.ok(element, selector);
    return element;
  };
  const filter = (value: string) => button('[data-home-status="' + value + '"]');
  const action = (value: string) => button('[data-page-action="' + value + '"]');
  const cards = () => Array.from(root.querySelectorAll<HTMLElement>('[data-work-card]'), el => el.dataset.workCard);
  t.after(() => { page.dispose(); dom.window.close(); });
  return {dom, root, page, snapshot, catalog, filter, action, cards, button};
}

test('returning from a native document picks up its new collaboration position without replacing the focused home filter',async t=>{
 const row=workspace(1,'active'),a='20261201000000-source1',b='20261201000000-source2';
 row.documents={value:[a,b].map(id=>({id,kind:'child',title:{value:id===a?'上篇讨论':'刚编辑的文档'},sourceState:'verified'}))};
 const saved={workId:row.id,documentId:a,focusBlockId:null,chatId:null,taskId:null,updatedAt:'2026-12-01T10:00:00Z'};
 row.resume={value:saved};let recent={...saved,documentId:b};const opened:string[]=[];
 const f=home(t,[row],{resumeDocument:async(_work,id,current)=>{assert.ok(current());opened.push(id);}},async()=>[recent]);
 await f.page.refresh();const entry=()=>f.root.querySelector<HTMLButtonElement>('[data-page-action="resume-document"]:not([hidden])');
 assert.match(entry()?.textContent??'',/上篇讨论/);const status=f.filter('active');status.click();status.focus();
 f.page.refreshReadingProgress();await settle();
 assert.match(entry()?.textContent??'',/刚编辑的文档/);assert.equal(f.dom.window.document.activeElement,status);
 entry()!.click();await settle();assert.deepEqual(opened,[b]);
 recent={...saved,documentId:'20261201000000-removed'};f.page.refreshReadingProgress();await settle();
 assert.equal(entry(),null);assert.ok(f.action('detail'));
});

const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));
function quick(f: ReturnType<typeof home>, id: string) {
  const field = f.root.querySelector<HTMLSelectElement>('select[data-quick-work-status][data-work-id="' + id + '"]');
  assert.ok(field, '应有独立的项目状态下拉框 ' + id);
  return field;
}
function choose(f: ReturnType<typeof home>, field: HTMLSelectElement, status: WorkStatus) {
  field.value = status;
  field.dispatchEvent(new f.dom.window.Event('input', {bubbles:true}));
  field.dispatchEvent(new f.dom.window.Event('change', {bubbles:true}));
}

test('项目状态菜单用键盘确认后，焦点跟随项目回到新按钮',async t=>{
  const row=workspace(1,'active');
  const f=home(t,[row],{setStatus:async(_id,next)=>{row.record.value!.status=next;return true;}});
  await f.page.refresh();
  const field=quick(f,row.id),option=field.options[1];
  option.tabIndex=-1;option.focus();
  assert.equal(f.dom.window.document.activeElement,option);
  choose(f,field,'planned');await settle();
  assert.equal(quick(f,row.id).value,'planned');
  assert.equal(f.dom.window.document.activeElement,quick(f,row.id));
});

test('快捷状态 · 工作区状态选择独立于整行入口，更新后按原筛选重算结果', async t => {
  const a = workspace(1,'active'), b = workspace(2,'paused'), records = [a,b];
  const writes: string[][] = [];
  const f = home(t, records, {setStatus: async (id,next,expected,current) => {
    assert.ok(current()); writes.push([id,next,expected]);
    records.find(row => row.id === id)!.record.value!.status=next; return true;
  }});
  await f.page.refresh();
  for(const row of records){
    const field=quick(f,row.id);
    assert.equal(field.closest('button'),null);
    assert.equal(field.closest('[data-work-card]')?.getAttribute('data-work-card'),row.id);
    assert.match(field.getAttribute('aria-label') || '',new RegExp(row.record.value!.title));
    assert.equal(field.value,row.record.value!.status);
    assert.deepEqual([...field.options].map(option=>option.value),['active','planned','paused','completed','closed']);
  }
  f.filter('active').click(); const field=quick(f,a.id);field.focus();choose(f,field,'planned');await settle();
  assert.deepEqual(writes,[[a.id,'planned','active']]);assert.deepEqual(f.cards(),[]);
  assert.match(f.filter('planned').textContent!,/1/);assert.match(f.filter('active').textContent!,/0/);
  assert.equal(f.dom.window.document.activeElement,f.filter('active'));
  f.filter('paused').click();
  assert.deepEqual(f.cards(),[b.id]);choose(f,quick(f,b.id),'completed');await settle();
  assert.deepEqual(writes,[[a.id,'planned','active'],[b.id,'completed','paused']]);
  assert.deepEqual(f.cards(),[]);assert.equal(f.filter('paused').getAttribute('aria-pressed'),'true');
  assert.equal(a.record.value!.status,'planned');
});

test('快捷状态 · 任务、资料和对话标题可直接更改当前工作区，取消或失败恢复已存的值', async t => {
  const a=workspace(1,'active'), b=workspace(2,'paused');
  const writes:string[][]=[];let result:'cancel'|'error'|'save'='cancel';
  const f=home(t,[a,b],{setStatus:async(id,next,expected,current)=>{
    writes.push([id,next,expected]);assert.ok(current());
    if(result==='error')throw Error('原文档拒绝这次状态写入');
    if(result==='cancel')return false;
    b.record.value!.status=next;return true;
  }});
  await f.page.refresh();const entry=f.button('[data-work-card="'+b.id+'"] [data-page-action="detail"]');
  entry.click();
  for(const section of ['tasks','documents','sessions']){
    f.button('[data-section="'+section+'"]').click();
    const field=quick(f,b.id);assert.ok(field.closest('.sac-workspace-title'));
    assert.equal(field.value,'paused');assert.equal(f.root.querySelector('[data-quick-work-status][data-work-id="'+a.id+'"]'),null);
    choose(f,field,'paused');assert.deepEqual(writes,[]);
  }
  let field=quick(f,b.id);field.focus();choose(f,field,'closed');await settle();
  assert.equal(quick(f,b.id).value,'paused');assert.equal(quick(f,b.id).disabled,false);
  result='error';choose(f,quick(f,b.id),'planned');await settle();
  assert.match(f.root.querySelector('[data-page-notice]')?.textContent||'',/拒绝这次状态写入/);
  assert.equal(quick(f,b.id).value,'paused');
  result='save';field=quick(f,b.id);field.focus();choose(f,field,'planned');await settle();
  assert.equal(quick(f,b.id).value,'planned');assert.equal(f.dom.window.document.activeElement,quick(f,b.id));
  assert.equal(f.root.querySelector('[data-section="sessions"]')?.getAttribute('aria-current'),'page');
  result='cancel';choose(f,quick(f,b.id),'closed');await settle();
  assert.doesNotMatch(f.root.querySelector('[data-page-notice]')?.textContent||'',/已更新/,'取消本次更改不能显示上次更改的成功提示');
  assert.deepEqual(writes,[[b.id,'closed','paused'],[b.id,'planned','paused'],[b.id,'planned','paused'],[b.id,'closed','planned']]);
  assert.equal(a.record.value!.status,'active');
});

for(const change of ['filter','search','workspace','refresh'] as const)
test('快捷状态 · 等待写前核对时隔离过期的选择与错误（'+change+'）', async t => {
  const a=workspace(1,'active'),b=workspace(2,'paused');
  let release!:()=>void,requests=0,applied=false,valid=true;
  const hold=new Promise<void>(resolve=>{release=resolve;});
  const f=home(t,[a,b],{setStatus:async(_id,_next,_expected,current)=>{
    requests++;assert.ok(current());await hold;valid=current();
    if(!valid)throw Error('过期选择的错误');applied=true;return true;
  }});
  await f.page.refresh();
  const old=quick(f,a.id);choose(f,old,'completed');choose(f,old,'closed');
  assert.equal(requests,1);
  if(change==='filter')f.filter('paused').click();
  else if(change==='search'){
    const input=f.root.querySelector<HTMLInputElement>('[data-work-search]')!;
    for(const value of ['工作区 2','']){
      input.value=value;input.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
    }
    assert.notEqual(quick(f,a.id),old,'恢复同一条结果不能重新授权原来的操作');
  }
  else if(change==='workspace')f.button('[data-work-card="'+b.id+'"] [data-page-action="detail"]').click();
  else await f.page.refresh();
  release();await settle();
  assert.equal(valid,false);assert.equal(applied,false);
  assert.doesNotMatch(f.root.textContent||'',/过期选择的错误/);assert.equal(quick(f,b.id).value,'paused');
});

test('快捷状态 · 关联目标、没有写入能力或身份损坏的记录保持只读', async t => {
  const a=workspace(1,'active'), broken=workspace(2,'paused'), mismatched=workspace(3,'closed');
  broken.record={error:'属性不可读'};mismatched.record.value!.id=a.id;
  const f=home(t,[a,broken,mismatched],{setStatus:async()=>assert.fail('未确认身份不能修改')});
  await f.page.refresh();assert.deepEqual([...f.root.querySelectorAll<HTMLElement>('[data-quick-work-status]')].map(el=>el.dataset.workId),[a.id]);
  const field=quick(f,a.id);field.dataset.workId=mismatched.id;choose(f,field,'planned');await settle();
  f.action('link-list').click();assert.equal(f.root.querySelector('[data-quick-work-status]'),null);
  assert.ok(f.root.querySelector('[data-page-action="link"]'));assert.match(f.root.querySelector('[data-work-card="'+a.id+'"]')!.textContent!,/进行中/);
  f.page.show({kind:'detail',workId:mismatched.id}); assert.equal(f.root.querySelector('[data-quick-work-status]'),null);
  f.page.show({kind:'detail',workId:mismatched.id,section:'settings'});assert.equal(f.root.querySelector('[data-work-next-status], [data-next-status]'),null);
  const readonly=home(t,[a]);await readonly.page.refresh();
  assert.equal(readonly.root.querySelector('[data-quick-work-status]'),null);
  readonly.action('detail').click();assert.equal(readonly.root.querySelector('[data-quick-work-status]'),null);
  assert.match(readonly.root.querySelector('.sac-workspace-title')?.textContent||'',/进行中/);
});

test('首页按完整工作区目录过滤后再取前 20 个，保留排序、全局待办与文档入口', async t => {
  const active = Array.from({length: 21}, (_, index) => workspace(index + 1, 'active'));
  const p1 = workspace(22, 'planned'), p2 = workspace(23, 'planned'), paused = workspace(24, 'paused');
  const f = home(t, [...active, p1, p2, paused, workspace(25, 'completed')]);
  f.snapshot.continueWorks = [active[6], active[2]];
  await f.page.refresh();
  assert.deepEqual(f.cards(), [6, 2, 0, 1, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19].map(index => active[index].id));
  const filters = [...f.root.querySelectorAll<HTMLButtonElement>('button[data-home-status]')];
  assert.deepEqual(filters.map(el => el.textContent!.replace(/\s/g, '')), ['全部25', '进行中21', '待进行2', '已暂停1', '已完成1', '已关闭0']);
  assert.ok(filters.every(el => el.tabIndex === 0));
  const search = f.root.querySelector<HTMLInputElement>('[data-page-task-search]')!;
  const document = f.action('start-document'), link = f.action('link-list');
  search.value = '全局'; search.dispatchEvent(new f.dom.window.Event('input', {bubbles: true}));
  const planned = f.filter('planned');
  planned.focus(); planned.click();
  assert.deepEqual(f.cards(), [p1.id, p2.id]);
  assert.equal(f.root.querySelector('[data-page-action="show-more"]'),null);
  assert.equal(planned.getAttribute('aria-pressed'), 'true');
  assert.equal(f.filter('all').getAttribute('aria-pressed'), 'false');
  assert.equal(f.dom.window.document.activeElement, planned);
  assert.equal(f.root.querySelector('[data-page-task-search]'), search); assert.equal(search.value, '全局');
  assert.equal(f.action('start-document'), document); assert.equal(f.action('link-list'), link);
  f.filter('closed').click();
  assert.deepEqual(f.cards(), []);
  assert.match(f.root.querySelector('[data-home-work-results]')!.textContent!, /(?:暂无|没有).*已关闭/);
  assert.equal(f.root.querySelector('[data-first-use]'), null);
  assert.equal(f.action('link-list'), link);
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.match(f.root.querySelector('[data-page-task-results]')!.textContent!, /全局待办/);
});

test('从详情返回和刷新保留首页选择，文档关联单独筛选并在返回后还原焦点', async t => {
  const planned = workspace(1, 'planned'), paused = workspace(2, 'paused');
  const f = home(t, [planned, paused]);
  await f.page.refresh();
  f.filter('planned').click(); f.action('detail').click();
  assert.equal(f.root.querySelector('[data-workspace-screen]')?.getAttribute('data-workspace-screen'), planned.id);
  f.action('back').click(); await f.page.refresh();
  assert.equal(f.filter('planned').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(f.cards(), [planned.id]);
  const refresh = f.page.refresh();
  f.filter('planned').focus();
  await refresh;
  assert.equal(f.dom.window.document.activeElement, f.filter('planned'), '目录刷新完成时保留筛选按钮上的键盘焦点');
  f.action('link-list').click();
  assert.equal(f.root.querySelector('[data-work-page="list"] h2')?.textContent,'选择要关联的项目');
  assert.equal(f.root.querySelector('[data-home-status], [data-page-action="detail"]'),null);
  const listStatus = f.root.querySelector<HTMLSelectElement>('[data-work-status]')!;
  assert.equal(listStatus.value, 'all'); assert.deepEqual(f.cards(), [planned.id, paused.id]);
  listStatus.value = 'paused'; listStatus.dispatchEvent(new f.dom.window.Event('change', {bubbles: true}));
  assert.deepEqual(f.cards(), [paused.id]);
  f.action('back').click();
  assert.equal(f.dom.window.document.activeElement,f.action('link-list'));
  assert.equal(f.filter('planned').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(f.cards(), [planned.id]);
});

test('工作区分批原地展开，返回详情来源保留范围，搜索覆盖未展开的结果', async t => {
  const rows = Array.from({length:42}, (_,i) => workspace(i+1, i ? 'active' : 'paused'));
  const f = home(t,rows);
  await f.page.refresh();
  const ids = rows.slice(1).map(row => row.id);
  f.filter('active').click();
  const input = () => f.root.querySelector<HTMLInputElement>('[data-work-search]')!;
  const search = (text:string) => {
    input().value=text;
    input().dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  };
  const page = f.root.querySelector('[data-work-page="home"]');
  const screen = () => f.root.querySelector<HTMLElement>('.sac-work-page')!;
  const field = input();
  search('工作区');
  assert.deepEqual(f.cards(),ids.slice(0,20));
  const item = (index:number) => f.button('[data-work-card="'+ids[index]+'"] [data-page-action="detail"]');
  const first = item(0);
  f.action('show-more').focus();
  f.action('show-more').click();
  assert.equal(f.root.querySelector('[data-work-page="home"]'),page);
  assert.equal(input(),field);
  assert.deepEqual(f.cards(),ids.slice(0,40));
  assert.equal(item(0),first,'追加一批时不销毁已有条目');
  assert.equal(f.dom.window.document.activeElement,item(20));
  screen().scrollTop=710;
  screen().dispatchEvent(new f.dom.window.Event('scroll'));
  item(39).focus();item(39).click();
  f.action('back').click();
  assert.deepEqual(f.cards(),ids.slice(0,40));
  assert.equal(input().value,'工作区');
  assert.equal(f.filter('active').getAttribute('aria-pressed'),'true');
  assert.equal(f.dom.window.document.activeElement,item(39));
  assert.equal(screen().scrollTop,710);
  f.action('show-more').click();
  assert.deepEqual(f.cards(),ids);
  assert.equal(f.dom.window.document.activeElement,item(40));
  assert.equal(f.root.querySelector('[data-page-action="show-more"]'),null);
  search('');
  assert.deepEqual(f.cards(),ids.slice(0,20));
  search('区 42');
  assert.deepEqual(f.cards(),[ids[40]]);
  assert.equal(f.root.querySelector('[data-page-action="show-more"]'),null);
  search('');
  f.action('show-more').click();
  f.filter('all').click();
  assert.deepEqual(f.cards(),rows.slice(0,20).map(row=>row.id));
});

test('工作区零命中时仍能关联当前文档，刷新保留搜索，清除筛选一起恢复关键字和状态', async t => {
  const a = workspace(1,'active'), b = workspace(2,'paused');
  const f = home(t,[a,b]);
  await f.page.refresh();
  f.filter('paused').click();
  const input = () => f.root.querySelector<HTMLInputElement>('[data-work-search]')!;
  input().focus();
  input().value='未知条目';
  input().setSelectionRange(1,3);
  input().dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  await f.page.refresh();
  assert.deepEqual(f.cards(),[]);
  assert.equal(f.root.querySelector('[data-first-use]'), null);
  assert.equal(f.dom.window.document.activeElement,input());
  assert.deepEqual([input().selectionStart,input().selectionEnd],[1,3]);
  f.action('link-list').click();
  assert.deepEqual(f.cards(),[a.id,b.id]);
  assert.equal(input().value,'');
  f.action('back').click();
  assert.equal(f.dom.window.document.activeElement,f.action('link-list'));
  assert.equal(input().value,'未知条目');
  assert.equal(f.filter('paused').getAttribute('aria-pressed'),'true');
  f.action('clear-filters').click();
  assert.equal(input().value,'');
  assert.equal(f.dom.window.document.activeElement,input());
  assert.equal(f.filter('all').getAttribute('aria-pressed'),'true');
  assert.deepEqual(f.cards(),[a.id,b.id]);
});

test('首页分别处理目录读取失败、状态未核实和真正的首次使用', async t => {
  const unreadable = workspace(1, 'active');
  unreadable.record = {error: '原文档属性读取失败'};
  const f = home(t, [unreadable]);
  await f.page.refresh(); f.filter('planned').click();
  assert.deepEqual(f.cards(), []);
  const results = () => f.root.querySelector<HTMLElement>('[data-home-work-results]')!;
  assert.match(results().textContent!, /1 个项目.{0,6}状态.{0,5}(?:读取|核实|核对)/);
  assert.ok(results().querySelector('[data-page-action="refresh"]'));
  assert.equal(f.root.querySelector('[data-first-use]'), null);
  f.filter('all').click(); assert.match(results().textContent!, /原文档属性读取失败/);
  f.snapshot.works = []; f.snapshot.error = '工作区目录离线'; await f.page.refresh();
  assert.match(f.root.querySelector('[role="alert"]')!.textContent!, /目录离线/);
  assert.equal(f.root.querySelector('[data-first-use]'), null);
  assert.doesNotMatch(f.filter('all').textContent!, /\d/);
  delete f.snapshot.error; await f.page.refresh();
  assert.ok(f.root.querySelector('[data-first-use] [data-page-action="create-existing"]'));
});

test('用户可在工作区设置直接改为待进行，并从同一工作区明确开始工作', async t => {
  const row = workspace(1, 'active'), record = row.record.value!;
  const changes: WorkStatus[] = [];
  const f = home(t, [row], {setStatus: async (id, status, expected, current) => {
    assert.equal(id, row.id); assert.equal(record.status, expected); assert.ok(current());
    record.status = status; changes.push(status); return true;
  }});
  await f.page.refresh(); f.action('detail').click(); f.action('work-settings').click();
  const select = f.root.querySelector<HTMLSelectElement>('[data-work-next-status]')!;
  assert.ok([...select.options].some(option => option.value === 'planned' && option.text === '待进行'));
  assert.ok(select.closest('.sac-workspace-title')); assert.equal(f.root.querySelectorAll('[data-quick-work-status]').length,1); select.value = 'planned';
  select.dispatchEvent(new f.dom.window.Event('change', {bubbles: true}));
  assert.equal(f.root.querySelector('[data-work-lifecycle] details [data-page-action="set-status"]'),null);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(changes, ['planned']);
  f.action('home').click();
  await f.page.refresh(); f.filter('planned').click(); f.action('detail').click();
  assert.deepEqual(changes, ['planned'], '进入项目本身不更改状态');
  f.action('work-settings').click();
  const start = f.button('[data-work-lifecycle] [data-next-status="active"]');
  assert.match(start.textContent!, /开始工作/); start.click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(changes, ['planned', 'active']);
  f.action('back').click(); f.action('back').click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(f.filter('planned').getAttribute('aria-pressed'), 'true'); assert.deepEqual(f.cards(), []);
  assert.equal(f.dom.window.document.activeElement, f.filter('planned'));
});

test('工作区移出筛选后仍可撤销，只核验该工作区且保留主页控件',async t=>{
  const row=workspace(1,'active'), other=workspace(2,'paused');
  const writes:WorkStatus[][]=[];
  const f=home(t,[row,other],{setStatus:async(id,next,expected,current)=>{
    assert.equal(id,row.id);assert.ok(current());assert.equal(row.record.value!.status,expected);
    writes.push([next,expected]);row.record.value!.status=next;return true;
  }});
  await f.page.refresh();
  const reads=t.mock.method(f.catalog,'load');
  const active=f.filter('active'), input=f.root.querySelector('[data-work-search]');
  active.click();choose(f,quick(f,row.id),'completed');await settle();
  assert.deepEqual(f.cards(),[]);assert.equal(f.filter('active'),active);
  const undo=f.action('undo-status');
  assert.match(undo.getAttribute('aria-label')!,/工作区 1.*进行中/);
  assert.equal(undo.closest('[data-home-work-results]'),null);
  f.filter('paused').click();assert.deepEqual(f.cards(),[other.id]);
  undo.click();undo.click();await settle();
  assert.deepEqual(writes,[['completed','active'],['active','completed']]);
  assert.deepEqual(reads.mock.calls.map(call=>call.arguments),[[row.id,false],[row.id,false]]);
  assert.equal(f.filter('active'),active);assert.equal(f.root.querySelector('[data-work-search]'),input);
  assert.deepEqual(f.cards(),[other.id]);
  active.click();assert.deepEqual(f.cards(),[row.id]);assert.equal(quick(f,row.id).value,'active');
  assert.equal(f.root.querySelector('[data-page-action=undo-status]'),null);
  assert.match(f.root.querySelector('[data-page-notice]')!.textContent!,/已恢复为进行中/);
});

test('新变更取代旧撤销，旧按钮或已变化的工作状态不能覆盖最新结果',async t=>{
  const a=workspace(1,'active'),b=workspace(2,'paused');
  let writes=0;
  const f=home(t,[a,b],{setStatus:async(id,next,expected,current)=>{
    assert.ok(current());writes++;const row=id===a.id?a:b;
    assert.equal(row.record.value!.status,expected);
    row.record.value!.status=next;return true;
  }});
  await f.page.refresh();
  choose(f,quick(f,a.id),'completed');await settle();
  const old=f.action('undo-status');
  choose(f,quick(f,b.id),'closed');await settle();
  const recent=f.action('undo-status');
  assert.equal(old.isConnected,false);
  f.root.append(old);old.click();old.remove();await settle();
  assert.equal(writes,2);assert.equal(f.action('undo-status'),recent);
  b.record.value!.status='planned';recent.click();await settle();
  assert.equal(writes,2);assert.equal(b.record.value!.status,'planned');
  assert.match(f.root.querySelector('[data-page-notice]')!.textContent!,/状态已变化/);
  assert.equal(f.root.querySelector('[data-page-action=undo-status]'),null);
});

test('回读不符不能误报成功，过期或失败的撤销不重试',async t=>{
  const row=workspace(1,'active');
  let writes=0;
  const f=home(t,[row],{setStatus:async(_id,next,expected,current)=>{
    assert.ok(current());assert.equal(row.record.value!.status,expected);writes++;
    if(writes===2)row.record.value!.status=next;
    if(writes===3)throw Error('工作区已在另一处变更，请刷新');
    return true;
  }});
  await f.page.refresh();
  choose(f,quick(f,row.id),'completed');await settle();
  assert.match(f.root.querySelector('[data-page-notice]')!.textContent!,/未能核对/);
  assert.equal(quick(f,row.id).value,'active');
  assert.equal(f.root.querySelector('[data-page-action=undo-status]'),null);
  choose(f,quick(f,row.id),'completed');await settle();
  f.action('undo-status').click();await settle();
  assert.equal(writes,3);assert.equal(f.root.querySelector('[data-page-action=undo-status]'),null);
  assert.match(f.root.querySelector('[data-page-notice]')!.textContent!,/另一处变更/);
});

test('刷新、换页、过期和销毁均释放工作状态提示',async t=>{
  const row=workspace(1,'active');
  const f=home(t,[row],{setStatus:async(_id,next)=>{
    row.record.value!.status=next;return true;
  }});
  await f.page.refresh();
  t.mock.timers.enable({apis:['setTimeout']});
  const change=async(next:WorkStatus)=>{
    choose(f,quick(f,row.id),next);await new Promise<void>(resolve=>setImmediate(resolve));
    assert.ok(f.action('undo-status'));
  };
  const cleared=()=>assert.equal(f.root.querySelector('[data-page-notice]'),null);
  await change('completed');await f.page.refresh();cleared();
  await change('active');f.action('detail').click();cleared();
  await change('planned');t.mock.timers.tick(12001);cleared();
  await change('active');f.page.dispose();cleared();
});

for (const action of ['filter','refresh','leave','dispose'] as const)
test('状态定向回读期间切换 '+action+'，仅同一页面可更新状态与撤销', async t=>{
  const row=workspace(1,'active');
  const f=home(t,[row],{setStatus:async()=>true});
  await f.page.refresh();
  let finish!:()=>void;
  const original=f.catalog.load;
  f.catalog.load=async(id,materials)=>{
    if(!id)return original();
    assert.equal(id,row.id);assert.equal(materials,false);
    await new Promise<void>(resolve=>{finish=resolve;});
    return {...f.snapshot,works:[workspace(1,'completed')]};
  };
  const field=quick(f,row.id);
  choose(f,field,'completed');await settle();
  assert.equal(field.disabled,true);assert.equal(field.value,'completed');
  assert.equal(f.root.querySelector('[data-page-action=undo-status]'),null);
  if(action==='filter')f.filter('completed').click();
  else if(action==='refresh')await f.page.refresh();
  else if(action==='leave')f.action('detail').click();
  else f.page.dispose();
  finish();await settle();
  if(action==='filter'){
    assert.deepEqual(f.cards(),[row.id]);assert.equal(quick(f,row.id).value,'completed');
    assert.ok(f.action('undo-status'));
  }else{
    assert.equal(f.root.querySelector('[data-page-action=undo-status]'),null);
    assert.equal(row.record.value!.status,'active');
  }
});
