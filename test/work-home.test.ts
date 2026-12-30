import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { WorkStore } from '../src/work/store.ts';
import { RoomLinkStore } from '../src/work/room-store.ts';
import { WorkController } from '../src/work/controller.ts';
import { SiYuanWorkHost } from '../src/work/siyuan-host.ts';
import { bindDockTools, createChatShell } from '../src/ui.ts';

const A = '20260929120000-aaaaaaa', B = '20260929120001-bbbbbbb', C = '20260929120002-ccccccc', DOC = '20260929120003-ddddddd';
const tick = () => new Promise(resolve => setTimeout(resolve, 5));
async function modules() {
  const catalog = await import('../src/work/catalog.ts').catch(() => null);
  const page = await import('../src/work/page.ts').catch(() => null);
  assert.ok(catalog && page, 'native Work catalog and page must be implemented');
  return { ...catalog, ...page };
}
function fixture() {
  const disk = new Map<string, unknown>();
  const storage = { loadData: (key: string) => disk.get(key), saveData: (key: string, value: unknown) => { disk.set(key, structuredClone(value)); } };
  const store = new WorkStore(storage), rooms = new RoomLinkStore(storage, () => store.listWorks());
  const records = new Map([ [A, { id:A,title:'季度方案',goal:'明确交付范围',status:'active' as const }], [B,{ id:B,title:'暂停项目',goal:'等待确认',status:'paused' as const }], [C,{id:C,title:'资料整理',goal:'整理访谈',status:'active' as const}] ]);
  const host = { getAttrs: async () => ({}), getDocumentPath: async (id:string) => `/${id}.sy`, getDocumentTitle: async (id:string) => id === DOC ? '参考文档' : records.get(id)?.title || id, listDescendantDocuments: async () => [DOC], getDocumentRoot:async () => DOC };
  const service = { readWork: async (id:string) => records.get(id) || null, listExternalDocuments: async () => [DOC] };
  const taskReader = { listRecent: async () => ({kind:'found' as const,value:[]}), getTask:async () => ({kind:'unavailable' as const,reason:'任务离线'}) };
  return { disk,store,rooms,records,host,service,taskReader };
}

test('one Work catalog never looks up another Work or globally enumerates pending tasks',async()=>{
  const {WorkCatalog}=await modules(),f=fixture();
  for(const id of [A,B]){
    await f.store.registerWork(id);
    await f.store.linkTask({taskId:'task-'+id,workId:id,connectionId:'siyuan-native-local'});
  }
  const lookups:string[]=[],documents:string[]=[];let recentCalls=0;
  const catalog=new WorkCatalog({...f,
    host:{...f.host,listDescendantDocuments:async id=>{documents.push(id);return [];}},
    taskReader:{getTask:async id=>{lookups.push(id);return {kind:'missing'};},
      listRecent:async()=>{recentCalls++;return {kind:'found',value:[]};}}
  });
  const snapshot=await catalog.load(B);
  assert.deepEqual(snapshot.works.map(row=>row.id),[B]);
  assert.deepEqual(lookups,['task-'+B]);assert.deepEqual(documents,[B]);assert.equal(recentCalls,0);
  const missing=await catalog.load(C);
  assert.deepEqual(missing.works,[]);assert.match(missing.error||'',/项目/);
  assert.deepEqual(lookups,['task-'+B]);assert.deepEqual(documents,[B]);assert.equal(recentCalls,0);
});

test('catalog checks the deduplicated native material inventory once and preserves Reader-managed rows',async()=>{
  const {WorkCatalog}=await modules(),f=fixture();
  f.disk.set('work-formal-v1',{schema:1,works:[A,B],chats:[],tasks:[],pins:{}});
  f.service.listExternalDocuments=async()=>[DOC,C];
  const checked:string[][]=[];
  const catalog=new WorkCatalog({...f,readableDocuments:async ids=>{
    checked.push(ids);return new Set([A,B,DOC]);
  }});
  const {works}=await catalog.load();
  assert.deepEqual(works.map(row=>row.documents.value?.map(d=>[d.id,d.kind,d.readerEligible])),[
    [[A,'root',true],[DOC,'child',true],[C,'external',false]],
    [[B,'root',true],[DOC,'child',true],[C,'external',false]],
  ]);
  assert.equal(checked.length,1);
  assert.deepEqual(checked[0].slice().sort(),[A,B,C,DOC].sort());
  checked.length=0;
  await catalog.load(B);
  assert.deepEqual(checked,[[B,DOC,C]],'a scoped load only checks that Work’s material');
});

test('catalog keeps native materials and titles when the Reader check fails or is absent',async()=>{
  const {WorkCatalog}=await modules(),f=fixture();
  await f.store.registerWork(A);
  const withoutReader=await new WorkCatalog(f as any).load(A);
  const documents=withoutReader.works[0].documents.value!;
  assert.ok(documents.every(doc=>!Object.hasOwn(doc,'readerEligible')));
  for(const readableDocuments of [
    async()=>{throw Error('索引无法核验');},
    async()=>({} as ReadonlySet<string>),
  ]){
    const failed=await new WorkCatalog({...f,readableDocuments}).load(A);
    assert.deepEqual(failed.works[0].documents.value,documents.map(doc=>({...doc,sourceState:'unverified',readerEligible:false})));
  }
});

test('Home searches tasks outside the recent five and keeps the input while results arrive',async()=>{
  const {WorkPage}=await modules(),dom=new JSDOM('<main></main>'),root=dom.window.document.querySelector('main')!;let opened='';
  const page=new WorkPage(root,{catalog:{load:async()=>({works:[],continueWorks:[],recentTasks:{kind:'found',value:[]}})},context:null,taskReader:{search:async(q:string)=>({kind:'found',value:[{id:'older',title:q+'方案',completed:false}]})},actions:{enter:async()=>{},resume:async()=>{},openDocument:async()=>{},task:async(id:string)=>{opened=id;},create:async()=>{},linkDocument:async()=>{}}} as any);
  await page.refresh();const input=root.querySelector<HTMLInputElement>('[data-page-task-search]');assert.ok(input);
  input.value='招聘';input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));await new Promise(r=>setTimeout(r,220));
  assert.equal(root.querySelector('[data-page-task-search]'),input);assert.match(root.querySelector('[data-page-task-results]')?.textContent||'',/招聘方案/);
  root.querySelector<HTMLButtonElement>('[data-page-task-results] [data-task-id="older"]')!.click();await tick();assert.equal(opened,'older');page.dispose();dom.window.close();
});

test('Home empty matches are explicit and a late search cannot replace another page',async()=>{
  const {WorkPage}=await modules(),dom=new JSDOM('<main></main>'),root=dom.window.document.querySelector('main')!;let release!:(v:any)=>void;
  const page=new WorkPage(root,{catalog:{load:async()=>({works:[],continueWorks:[],recentTasks:{kind:'found',value:[]}})},context:null,taskReader:{search:async(q:string)=>q==='迟到'?new Promise(r=>release=r):{kind:'found',value:[]}},actions:{enter:async()=>{},resume:async()=>{},openDocument:async()=>{},task:async()=>{},create:async()=>{},linkDocument:async()=>{}}} as any);
  await page.refresh();const input=root.querySelector<HTMLInputElement>('[data-page-task-search]')!;
  input.value='无匹配';input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));await new Promise(r=>setTimeout(r,220));assert.match(root.querySelector('[data-page-task-results]')?.textContent||'',/暂无|没有/);
  input.value='迟到';input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));await new Promise(r=>setTimeout(r,220));page.show({kind:'detail',workId:A});release({kind:'found',value:[{id:'late',title:'不能覆盖新页'}]});await tick();
  assert.equal(root.querySelector('[data-page-task-results]'),null);assert.doesNotMatch(root.textContent||'',/不能覆盖新页/);page.dispose();dom.window.close();
});

test('Home retries the failed current task search instead of merely reloading the Work catalog',async()=>{
  const {WorkPage}=await modules(),dom=new JSDOM('<main></main>'),root=dom.window.document.querySelector('main')!;const queries:string[]=[];
  const page=new WorkPage(root,{catalog:{load:async()=>({works:[],continueWorks:[],recentTasks:{kind:'found',value:[]}})},context:null,taskReader:{search:async(q:string)=>{queries.push(q);return queries.length===1?{kind:'unavailable',reason:'offline'}:{kind:'found',value:[{id:'retry',title:'恢复后的匹配任务'}]};}},actions:{enter:async()=>{},resume:async()=>{},openDocument:async()=>{},task:async()=>{},create:async()=>{},linkDocument:async()=>{}}} as any);
  await page.refresh();const input=root.querySelector<HTMLInputElement>('[data-page-task-search]')!;input.value='招聘';input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));await new Promise(r=>setTimeout(r,220));
  root.querySelector<HTMLButtonElement>('[data-page-task-results] button')!.click();await tick();
  assert.deepEqual(queries,['招聘','招聘']);assert.match(root.querySelector('[data-page-task-results]')?.textContent||'',/恢复后的匹配任务/);page.dispose();dom.window.close();
});
test('catalog preserves read failures and only offers active valid Resume ordered by activity', async () => {
  const { WorkCatalog } = await modules(); const f = fixture();
  for (const [id,time] of [[A,'2026-09-28'],[B,'2026-09-30'],[C,'2026-09-29']]) {
    await f.store.registerWork(id);
    await f.store.saveResume({workId:id,documentId:DOC,focusBlockId:null,chatId:null,taskId:null,updatedAt:time});
  }
  await f.store.linkTask({taskId:'t1',workId:A,connectionId:'siyuan-native-local'});
  await f.store.linkChat({chatId:'chat-1',workId:A,documentRootId:A,connectionId:'local'});
  const catalog = new WorkCatalog(f as any);
  const snapshot = await catalog.load();
  assert.deepEqual(snapshot.continueWorks.map((row:any) => row.id),[C,A]);
  assert.equal(snapshot.works[0].documents.value!.length,2, 'root and deduplicated resource');
  assert.equal(snapshot.works[0].chats.value![0].chatId,'chat-1');
  const lookup=snapshot.works[0].tasks.value![0].lookup;
  assert.equal(lookup.kind,'unavailable');if(lookup.kind==='unavailable')assert.match(lookup.reason,/离线/);
  f.host.listDescendantDocuments = async () => { throw new Error('目录读取失败'); };
  f.service.readWork = async () => { throw new Error('目标块错误'); };
  const failed = await catalog.load();
  assert.match(failed.works[0].record.error!,/目标块错误/);
  assert.match(failed.works[0].documents.error!,/目录读取失败/);
  assert.deepEqual(failed.continueWorks,[]);
  f.disk.set('work-formal-v2',{schema:9});
  const corrupt = await catalog.load();
  assert.match(corrupt.error!,/正式关系/);
  assert.deepEqual(f.disk.get('work-formal-v2'),{schema:9});
});

test('a Work without a Goal remains enterable and offers a later Goal action in management',async()=>{
  const {WorkCatalog,WorkPage}=await modules(),f=fixture();f.records.get(A)!.goal='';await f.store.registerWork(A);
  const dom=new JSDOM('<main></main>'),root=dom.window.document.querySelector('main')!;let added='';
  const page=new WorkPage(root,{catalog:new WorkCatalog(f as any),context:null,actions:{enter:async()=>{},resume:async()=>{},openDocument:async()=>{},task:async()=>{},create:async()=>{},linkDocument:async()=>{},addGoal:async(id:string)=>{added=id;}}});
  await page.refresh();assert.doesNotMatch(root.querySelector('[data-work-card]')?.textContent||'',/未设置目标/);
  const entry=root.querySelector<HTMLButtonElement>('[data-work-card] [data-page-action="detail"]');assert.ok(entry);
  entry.click();assert.ok(root.querySelector('[data-linked-tasks]'));
  assert.equal(root.querySelector('.sac-work-more,[data-page-action="enter"],[data-page-action="document"]'),null);
  root.querySelector<HTMLButtonElement>('[data-section="documents"]')!.click();
  assert.equal(root.querySelector<HTMLElement>('[data-page-action="document"]')?.dataset.documentId,A);
  assert.equal(root.querySelector('[data-page-action="enter"]'),null);
  root.querySelector<HTMLButtonElement>('[data-page-action="work-settings"]')!.click();
  root.querySelector<HTMLButtonElement>('[data-page-action="add-goal"]')!.click();await tick();assert.equal(added,A);
  page.dispose();dom.window.close();
});

test('management keeps Goal reconciliation reachable after a successful native write',async()=>{
  const {WorkCatalog,WorkPage}=await modules(),f=fixture();await f.store.registerWork(A);
  const dom=new JSDOM('<main></main>'),root=dom.window.document.querySelector('main')!;let selected='';
  const page=new WorkPage(root,{catalog:new WorkCatalog(f as any),context:null,actions:{enter:async()=>{},resume:async()=>{},openDocument:async()=>{},task:async()=>{},create:async()=>{},linkDocument:async()=>{},addGoal:async(id:string)=>{selected=id;}}});
  await page.refresh();root.querySelector<HTMLButtonElement>('[data-page-action="detail"]')!.click();
  root.querySelector<HTMLButtonElement>('[data-page-action="work-settings"]')!.click();
  const button=root.querySelector<HTMLButtonElement>('[data-page-action="add-goal"]');assert.ok(button);
  button.click();await tick();assert.equal(selected,A);page.dispose();dom.window.close();
});
test('reading from Work detail targets that Work and a late error cannot replace another route',async()=>{
  const {WorkCatalog,WorkPage}=await modules(),f=fixture();
  await f.store.registerWork(A);await f.store.registerWork(B);
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true}),root=dom.window.document.querySelector('main')!;
  const opened:string[]=[];let live:()=>boolean=()=>false,reject!:(error:Error)=>void;
  const page=new WorkPage(root,{catalog:new WorkCatalog(f as any),context:{documentId:DOC,title:'外部资料',focusBlockId:null},actions:{
    enter:async()=>{assert.fail('reading must not switch the active Work chat');},resume:async()=>{},openDocument:async()=>{},task:async()=>{},create:async()=>{},linkDocument:async()=>{},
    openReader:async(id:string,current:()=>boolean)=>{opened.push(id);live=current;await new Promise<void>((_,r)=>reject=r);}
  }});
  try{
    await page.refresh();page.show({kind:'detail',workId:B});
    root.querySelector<HTMLButtonElement>('[data-section="documents"]')!.click();
    const entry=root.querySelector<HTMLButtonElement>('[data-page-action="open-reader"]');
    assert.ok(entry,'the displayed Work offers access to its materials');entry.click();await tick();
    assert.deepEqual(opened,[B]);assert.equal(live(),true);
    page.show({kind:'detail',workId:A});assert.equal(live(),false);
    reject(Error('旧工作区读取失败'));await tick();
    assert.doesNotMatch(root.textContent??'',/旧工作区读取失败/);
    root.querySelector<HTMLButtonElement>('[data-section="documents"]')!.click();
    assert.equal(root.querySelector<HTMLElement>('[data-page-action="open-reader"]')?.dataset.workId,A);
  }finally{page.dispose();dom.window.close();}
});
test('home filtering/back and details never mutate composer or use Resume for a document', async () => {
  const { WorkCatalog, WorkPage } = await modules(); const f = fixture();
  for (const id of [A,B,C]) await f.store.registerWork(id);
  const dom = new JSDOM('<main></main><textarea>原始草稿</textarea>');
  const root = dom.window.document.querySelector('main')!;
  const calls:string[]=[];
  const page = new WorkPage(root, { catalog:new WorkCatalog(f as any), context:{documentId:DOC,title:'参考文档',focusBlockId:null}, actions:{
    enter:async (id:string)=>{calls.push(`enter:${id}`);}, resume:async (id:string)=>{calls.push(`resume:${id}`);}, openDocument:async (_id:string,doc:string)=>{calls.push(`doc:${doc}`);},
    task:async()=>{}, create:async()=>{}, linkDocument:async()=>{},
  }});
  await page.refresh();
  const click = (selector:string) => { const button=root.querySelector<HTMLButtonElement>(selector);assert.ok(button,selector);button.click(); };
  assert.equal(root.querySelector('[data-page-action="list"]'),null);
  assert.equal(root.querySelector('dialog'),null);
  assert.equal(root.querySelectorAll('[data-work-card]').length,3);
  const search=root.querySelector<HTMLInputElement>('[data-work-search]')!; search.value='交付';search.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  assert.equal(root.querySelectorAll('[data-work-card]').length,1);
  click('[data-page-action="detail"]');
  click('[data-section="documents"]');
  click('[data-page-action="document"]'); await tick();
  assert.deepEqual(calls,[`doc:${A}`]);
  click('[data-page-action="back"]');
  assert.equal(root.querySelector<HTMLInputElement>('[data-work-search]')!.value,'交付');
  click('[data-page-action="detail"]');
  click('[data-section="documents"]');
  click(`[data-page-action="document"][data-document-id="${DOC}"]`);await tick();
  assert.deepEqual(calls,[`doc:${A}`,`doc:${DOC}`]);
  assert.equal(dom.window.document.querySelector('textarea')!.value,'原始草稿');
  click('[data-page-action="back"]');
  const searchAgain=root.querySelector<HTMLInputElement>('[data-work-search]')!;searchAgain.value='不存在';searchAgain.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  assert.match(root.textContent||'',/没有符合/);
  page.dispose();const count=calls.length;root.querySelector<HTMLButtonElement>('[data-page-action="back"]')?.click();await tick();assert.equal(calls.length,count);
  dom.window.close();
});
test('native tab registers synchronously, opens one stable identity on demand and disposes only page', async () => {
  const module = await import('../src/work/native-tab.ts').catch(()=>null);assert.ok(module,'native tab adapter must exist');
  const dom = new JSDOM('<main></main>');let registration:any;let opened=0,mounted=0,disposed=0;const ids:string[]=[];
  const plugin:any={name:'plugin-',app:{},addTab:(options:any)=>{registration=options;}};
  const tab=new module.WorkNativeTab(plugin,async (options:any)=>{opened++;ids.push(options.custom.id);if(mounted===0){registration.init.call({element:dom.window.document.querySelector('main')});}return {} as any;},()=>{mounted++;return {show:()=>{},dispose:()=>{disposed++;},setContext:()=>{},refresh:async()=>{}} as any;});
  assert.ok(registration);assert.equal(opened,0);
  await tab.open({kind:'home'},null);await tab.open({kind:'list'},null);
  assert.equal(mounted,1);assert.deepEqual(ids,[':hermes-work:v1:plugin-',':hermes-work:v1:plugin-']);
  registration.destroy.call({element:dom.window.document.querySelector('main')});assert.equal(disposed,1);
  mounted=0;await tab.open({kind:'home'},null);assert.equal(mounted,1);tab.dispose();assert.equal(disposed,2);dom.window.close();
});
test('explicit Work entry opens root, Resume opens saved document; draft is outside navigation state', async () => {
  const f=fixture();await f.store.registerWork(A);await f.store.saveResume({workId:A,documentId:DOC,focusBlockId:null,chatId:null,taskId:null,updatedAt:'2026-09-29'});
  const opened:string[]=[];
  const controller=new WorkController({...f,host:f.host as any,service:f.service as any,taskReader:f.taskReader as any,currentDocumentId:()=>DOC,currentFocusBlockId:()=>null,currentChatId:()=>null,isBusy:()=>false,hasPendingWrite:()=>false,openDocument:(id:string)=>{opened.push(id);},onWorkChanged:async()=>{},onLinkCurrentChat:async()=>{},status:()=>{}});
  assert.equal(typeof (controller as any).enterWork,'function','explicit entry must not reuse Resume');
  await (controller as any).enterWork(A);assert.deepEqual(opened,[A]);
  // Save a later reading position, independently of the entry's pending update.
  await controller.flushResume();await f.store.saveResume({workId:A,documentId:DOC,focusBlockId:null,chatId:null,taskId:null,updatedAt:'2026-09-29'});
  await controller.resumeWork(A);assert.deepEqual(opened,[A,DOC]);controller.detach();
});

test('list starts with all Works and Back restores the originating filters; cancelled association is not success', async () => {
  const {WorkCatalog,WorkPage}=await modules();const f=fixture();for(const id of [A,B,C])await f.store.registerWork(id);
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true}),root=dom.window.document.querySelector('main')!;
  const page=new WorkPage(root,{catalog:new WorkCatalog(f as any),context:{documentId:DOC,title:'参考',focusBlockId:null},actions:{enter:async()=>{},resume:async()=>{},openDocument:async()=>{},task:async()=>{},create:async()=>{},linkDocument:async()=>false}});
  await page.refresh();
  assert.equal(root.querySelector('[data-work-card] [data-page-action="link"]'),null);
  assert.ok(root.querySelector('[data-page-action="link-list"]'),'Home keeps an explicit path for the captured document');
  assert.ok(root.querySelector('[data-work-page="home"] [data-work-search]'));
  assert.equal(root.querySelector('[data-work-status]'),null);
  assert.equal(root.querySelectorAll('[data-work-card]').length,3);
  const input=root.querySelector<HTMLInputElement>('[data-work-search]')!;input.value='交付';input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  root.querySelector<HTMLButtonElement>('[data-home-status="active"]')!.click();
  const entry=root.querySelector<HTMLButtonElement>('[data-page-action="detail"]')!;entry.focus();entry.click();
  const settings=root.querySelector<HTMLButtonElement>('[data-page-action="work-settings"]')!;settings.focus();settings.click();
  root.querySelector<HTMLButtonElement>('[data-page-action="back"]')!.click();
  assert.equal(dom.window.document.activeElement,root.querySelector('[data-page-action="work-settings"]'));
  root.querySelector<HTMLButtonElement>('[data-page-action="back"]')!.click();
  assert.equal(root.querySelector<HTMLInputElement>('[data-work-search]')!.value,'交付');
  assert.equal(root.querySelector('[data-home-status="active"]')?.getAttribute('aria-pressed'),'true');
  assert.equal(dom.window.document.activeElement,root.querySelector(`[data-work-card="${A}"] [data-page-action="detail"]`));
  root.querySelector<HTMLButtonElement>('[data-page-action="link-list"]')!.click();
  assert.equal(root.querySelector<HTMLInputElement>('[data-work-search]')!.value,'');
  assert.equal(root.querySelector<HTMLSelectElement>('[data-work-status]')!.value,'all');
  assert.equal(root.querySelectorAll('[data-work-card]').length,3);
  root.querySelector<HTMLButtonElement>('[data-page-action="link"]')!.click();await tick();
  assert.doesNotMatch(root.querySelector('[role="status"]')?.textContent||'',/已关联/);
  page.dispose();dom.window.close();
});

for (const surface of ['link list','workspace materials'] as const) test(`captured document association in ${surface} keeps the selected Work and document without opening native navigation`, async () => {
  const {WorkCatalog,WorkPage}=await modules(),f=fixture();
  await f.store.registerWork(A);await f.store.registerWork(B);
  const dom=new JSDOM('<main></main>'),root=dom.window.document.querySelector('main')!;
  let release!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve;});
  const links:string[][]=[];let entries=0;
  const page=new WorkPage(root,{catalog:new WorkCatalog(f as any),context:{documentId:DOC,title:'参考文档',focusBlockId:null},actions:{
    enter:async()=>{entries++;},resume:async()=>{},openDocument:async()=>{},task:async()=>{},create:async()=>{},
    linkDocument:async(id,context,current)=>{assert.equal(current?.(),true);links.push([id,context.documentId]);await pending;assert.equal(current?.(),true);},
  }});
  try {
    await page.refresh();
    if(surface==='link list') {
      root.querySelector<HTMLButtonElement>('[data-page-action="link-list"]')!.click();
      assert.match(root.textContent||'',/参考文档/);
    } else {
      root.querySelector<HTMLButtonElement>(`[data-work-card="${B}"] [data-page-action="detail"]`)!.click();
      root.querySelector<HTMLButtonElement>('[data-section="documents"]')!.click();
    }
    assert.deepEqual(links,[]);
    const link=root.querySelector<HTMLButtonElement>(`[data-page-action="link"][data-work-id="${B}"]`);assert.ok(link);
    link.click();link.click();await tick();
    assert.deepEqual(links,[[B,DOC]]);
    assert.doesNotMatch(root.textContent||'',/当前文档已关联/);
    release();await tick();
    assert.deepEqual(links,[[B,DOC]]);assert.equal(entries,0);
    if(surface==='link list') {
      assert.match(root.querySelector('h2')?.textContent||'',/关联.*项目/);
      assert.ok(root.querySelector(`[data-work-card="${B}"] [data-page-action="link"]`));
    } else assert.equal(root.querySelector('h2')?.textContent,'暂停项目');
    assert.match(root.textContent||'',/当前文档已关联/);
  } finally {page.dispose();dom.window.close();}
});

test('nested Work descendant discovery uses its actual path and reports truncated or failed reads', async () => {
  const queries:string[]=[];
  let rows:unknown=[{id:DOC}];
  const host=new SiYuanWorkHost(async(_path,body)=>{queries.push(String(body.stmt));return String(body.stmt).includes('select path')?[{path:`/${B}/${A}.sy`}]:rows;});
  assert.deepEqual(await host.listDescendantDocuments(A),[DOC]);
  assert.match(queries.at(-1)!,new RegExp(`/${B}/${A}/`));
  rows=Array.from({length:201},()=>({id:DOC}));
  await assert.rejects(host.listDescendantDocuments(A),/过多|完整/);
  rows={failed:true};await assert.rejects(host.listDescendantDocuments(A),/读取|格式/);
});

test('page failed reads expose retry and disposing ignores late refresh without adding listeners on reopen', async () => {
  const {WorkPage}=await modules();const dom=new JSDOM('<main></main>'),root=dom.window.document.querySelector('main')!;
  let reads=0;let release!:(value:any)=>void;
  const catalog={load:async()=>{reads++;if(reads===1)throw new Error('暂时离线');return new Promise<any>(resolve=>{release=resolve;});}};
  const actions={enter:async()=>{},resume:async()=>{},openDocument:async()=>{},task:async()=>{},create:async()=>{},linkDocument:async()=>{}};
  const page=new WorkPage(root,{catalog,context:null,actions});await page.refresh();assert.match(root.textContent||'',/暂时离线/);
  root.querySelector<HTMLButtonElement>('.sac-page-error [data-page-action="refresh"]')!.click();await tick();assert.equal(reads,2);
  page.dispose();release({works:[],continueWorks:[],recentTasks:{kind:'found',value:[]}});await tick();assert.match(root.textContent||'',/暂时离线/);
  const next=new WorkPage(root,{catalog:{load:async()=>{reads++;return {works:[],continueWorks:[],recentTasks:{kind:'found',value:[]}};}},context:null,actions});
  root.querySelector<HTMLButtonElement>('[data-page-action="refresh"]')!.click();await tick();assert.equal(reads,3);next.dispose();dom.window.close();
});

test('recent task with a formal Work but no linked document does not jump to the Work root', async () => {
  const f=fixture();await f.store.registerWork(A);await f.store.linkTask({workId:A,taskId:'task',connectionId:'siyuan-native-local'});
  const opened:string[]=[];
  const controller=new WorkController({...f,host:f.host as any,service:f.service as any,taskReader:{getTask:async()=>({kind:'found',value:{id:'task',title:'待办',completed:false,documentId:null}})} as any,currentDocumentId:()=>DOC,currentFocusBlockId:()=>null,currentChatId:()=>null,isBusy:()=>false,hasPendingWrite:()=>false,openDocument:(id:string)=>{opened.push(id);},onWorkChanged:async()=>{},onLinkCurrentChat:async()=>{},status:()=>{}});
  await assert.rejects(controller.enterTask('task'),/关联文档/);controller.detach();
  assert.deepEqual(opened,[]);assert.equal(controller.currentTask,null);
});

test('task with a broken formal Work still opens its existing document without changing Work ownership', async () => {
  const f=fixture();await f.store.registerWork(A);await f.store.linkTask({workId:A,taskId:'task',connectionId:'siyuan-native-local'});
  f.service.readWork=async()=>{throw new Error('Work 目标角色块缺失或重复，已停止更新');};
  const opened:string[]=[],messages:string[]=[];
  const controller=new WorkController({...f,host:f.host as any,service:f.service as any,taskReader:{getTask:async()=>({kind:'found',value:{id:'task',title:'待办',completed:false,documentId:A}})} as any,currentDocumentId:()=>DOC,currentFocusBlockId:()=>null,currentChatId:()=>null,isBusy:()=>false,hasPendingWrite:()=>false,openDocument:async(id:string)=>{opened.push(id);},onWorkChanged:async()=>{},onLinkCurrentChat:async()=>{},status:(message:string)=>{messages.push(message);}});
  await controller.enterTask('task');controller.detach();
  assert.deepEqual(opened,[A]);assert.equal(controller.currentWorkId,null,'broken Work remains unselected');
  assert.match(messages.at(-1)||'',/已打开任务文档.*无法读取关联的项目信息.*未切换项目/);
  assert.deepEqual(await f.store.listTasks(A),[{workId:A,taskId:'task',connectionId:'siyuan-native-local'}]);
});

test('unowned task never links to a Work whose goal marker broke after selection', async () => {
  const f=fixture();await f.store.registerWork(A);
  const opened:string[]=[];
  const controller=new WorkController({...f,host:f.host as any,service:f.service as any,taskReader:{getTask:async()=>({kind:'found',value:{id:'task',title:'待办',completed:false,documentId:DOC}})} as any,currentDocumentId:()=>DOC,currentFocusBlockId:()=>null,currentChatId:()=>null,isBusy:()=>false,hasPendingWrite:()=>false,openDocument:async(id:string)=>{opened.push(id);},onWorkChanged:async()=>{},onLinkCurrentChat:async()=>{},status:()=>{}});
  await controller.selectWork(A);
  f.service.readWork=async()=>{throw new Error('Work 目标角色块缺失或重复，已停止更新');};
  await controller.enterTask('task');controller.detach();
  assert.deepEqual(opened,[DOC]);assert.deepEqual(await f.store.listTasks(A),[]);
});

test('opening an unowned task only navigates to its document without offering association', async () => {
  const f=fixture();await f.store.registerWork(A);
  const opened:string[]=[],messages:string[]=[];let confirms=0;
  const controller=new WorkController({...f,host:f.host as any,service:f.service as any,taskReader:{getTask:async()=>({kind:'found',value:{id:'task',title:'待办',completed:false,documentId:DOC}})} as any,currentDocumentId:()=>A,currentFocusBlockId:()=>null,currentChatId:()=>null,isBusy:()=>false,hasPendingWrite:()=>false,openDocument:async(id:string)=>{opened.push(id);},onWorkChanged:async()=>{},onLinkCurrentChat:async()=>{},status:(message:string)=>{messages.push(message);}});
  await controller.selectWork(A);
  const previousWindow=(globalThis as any).window;(globalThis as any).window={confirm:()=>{confirms++;return true;}};
  try {
    await controller.enterTask('task');
    assert.equal(confirms,0,'opening a task must never offer to write a formal relation');
    assert.deepEqual(await f.store.listTasks(A),[]);
    assert.deepEqual(opened,[DOC]);
    assert.equal(controller.currentWorkId,A);
    assert.equal(controller.currentTask,null);
    assert.match(messages.at(-1)||'',/已打开任务文档.*任务未关联项目/);
  } finally {controller.detach();(globalThis as any).window=previousWindow;}
});

test('opening cannot associate an unowned task that changed after its first read', async () => {
  const f=fixture();await f.store.registerWork(A);
  let live={id:'task',title:'待办',completed:false,documentId:DOC};let reads=0,confirms=0;
  const opened:string[]=[];
  f.host.getDocumentPath=async(id:string)=>{live={...live,completed:true,documentId:B};return `/${id}.sy`;};
  const controller=new WorkController({...f,host:f.host as any,service:f.service as any,taskReader:{getTask:async()=>{reads++;return {kind:'found',value:{...live}};}} as any,currentDocumentId:()=>A,currentFocusBlockId:()=>null,currentChatId:()=>null,isBusy:()=>false,hasPendingWrite:()=>false,openDocument:async(id:string)=>{opened.push(id);},onWorkChanged:async()=>{},onLinkCurrentChat:async()=>{},status:()=>{}});
  await controller.selectWork(A);
  const previousWindow=(globalThis as any).window;(globalThis as any).window={confirm:()=>{confirms++;return true;}};
  try {
    await controller.enterTask('task');
    assert.equal(reads,1);
    assert.equal(live.completed,true);
    assert.equal(live.documentId,B);
    assert.equal(confirms,0);
    assert.deepEqual(await f.store.listTasks(A),[],'a changed task must not gain formal Work ownership through opening');
    assert.deepEqual(opened,[DOC],'navigation uses the document observed for this opening');
  } finally {controller.detach();(globalThis as any).window=previousWindow;}
});

test('opening a task with existing ownership enters its Work and actual linked document', async () => {
  const f=fixture();await f.store.registerWork(A);await f.store.registerWork(B);
  await f.store.linkTask({workId:A,taskId:'task',connectionId:'siyuan-native-local'});
  const opened:string[]=[];
  const controller=new WorkController({...f,host:f.host as any,service:f.service as any,taskReader:{getTask:async()=>({kind:'found',value:{id:'task',title:'待办',completed:false,documentId:DOC}})} as any,currentDocumentId:()=>B,currentFocusBlockId:()=>null,currentChatId:()=>null,isBusy:()=>false,hasPendingWrite:()=>false,openDocument:async(id:string)=>{opened.push(id);},onWorkChanged:async()=>{},onLinkCurrentChat:async()=>{},status:()=>{}});
  await controller.selectWork(B);
  try {
    await controller.enterTask('task');
    assert.deepEqual(opened,[DOC]);
    assert.equal(controller.currentWorkId,A);
    assert.equal(controller.currentTask,'task');
    assert.deepEqual(await f.store.listTasks(A),[{workId:A,taskId:'task',connectionId:'siyuan-native-local'}]);
    assert.deepEqual(await f.store.listTasks(B),[]);
  } finally {controller.detach();}
});

test('unowned task awaits native document opening and a task without a document reports why entry cannot navigate', async () => {
  const f=fixture();let release!:()=>void;const opened:string[]=[];
  let documentId:string|null=DOC;
  const controller=new WorkController({...f,host:f.host as any,service:f.service as any,taskReader:{getTask:async()=>({kind:'found',value:{id:'task',title:'待办',completed:false,documentId}})} as any,currentDocumentId:()=>DOC,currentFocusBlockId:()=>null,currentChatId:()=>null,isBusy:()=>false,hasPendingWrite:()=>false,openDocument:async(id:string)=>{opened.push(id);await new Promise<void>(resolve=>{release=resolve;});},onWorkChanged:async()=>{},onLinkCurrentChat:async()=>{},status:()=>{}});
  let done=false;const entry=controller.enterTask('task').then(()=>{done=true;});
  for(let i=0;i<10&&!release;i++)await tick();assert.deepEqual(opened,[DOC]);assert.equal(done,false,'native navigation must be awaited');
  release();await entry;documentId=null;
  await assert.rejects(controller.enterTask('task'),/没有关联文档|无法打开/);
  controller.detach();
});

test('failed entry to an unowned task preserves the current task and Resume', async () => {
  const f=fixture();await f.store.registerWork(A);await f.store.linkTask({workId:A,taskId:'owned',connectionId:'siyuan-native-local'});
  const controller=new WorkController({...f,host:f.host as any,service:f.service as any,taskReader:{getTask:async(id:string)=>({kind:'found',value:{id,title:'待办',completed:false,documentId:id==='owned'?A:null}})} as any,currentDocumentId:()=>DOC,currentFocusBlockId:()=>null,currentChatId:()=>null,isBusy:()=>false,hasPendingWrite:()=>false,openDocument:async()=>{},onWorkChanged:async()=>{},onLinkCurrentChat:async()=>{},status:()=>{}});
  await controller.enterTask('owned');await controller.flushResume();
  const previousWindow=(globalThis as any).window;(globalThis as any).window={confirm:()=>false};
  try {await assert.rejects(controller.enterTask('unowned'),/没有关联文档/);}finally{(globalThis as any).window=previousWindow;}
  await controller.flushResume();assert.equal(controller.currentTask,'owned');assert.equal((await f.store.getResume(A))?.taskId,'owned');
  controller.detach();
});

test('compact chat sidebar tools open a global recent task and its linked document', async () => {
  const f=fixture(),dom=new JSDOM(createChatShell());
  const root=dom.window.document.querySelector<HTMLElement>('.hwb-chat')!;
  const opened:string[]=[],messages:string[]=[];
  const task={id:'task',title:'待办',completed:false,documentId:DOC,projectId:null,createdAt:'2026-09-29'};
  const controller=new WorkController({...f,host:f.host as any,service:f.service as any,taskReader:{listRecent:async()=>({kind:'found',value:[task]}),getTask:async()=>({kind:'found',value:task})} as any,currentDocumentId:()=>DOC,currentFocusBlockId:()=>null,currentChatId:()=>null,isBusy:()=>false,hasPendingWrite:()=>false,openDocument:async(id:string)=>{opened.push(id);},onWorkChanged:async()=>{},onLinkCurrentChat:async()=>{},status:(message:string)=>{messages.push(message);}});
  controller.attach(root);
  const disposeTools=bindDockTools(root);
  root.querySelector<HTMLButtonElement>('[data-action="dock-tools"]')!.click();
  const button=root.querySelector<HTMLButtonElement>('[data-work-action="recent-tasks"]');
  assert.ok(button);assert.equal(button.closest('[hidden]'),null);
  button.click();for(let i=0;i<10&&!root.querySelector('[data-recent-task-menu] [data-work-action="task"]');i++)await tick();
  assert.ok(root.querySelector('[data-recent-task-menu] [data-work-action="task"]'));
  root.querySelector<HTMLButtonElement>('[data-recent-task-menu] [data-work-action="task"]')!.click();
  for(let i=0;i<10&&!opened.length;i++)await tick();
  assert.deepEqual(opened,[DOC]);assert.match(messages.at(-1)||'',/已打开任务文档/);
  disposeTools();controller.detach();dom.window.close();
});

test('document path read distinguishes missing documents from malformed SQL rows and path fields', async () => {
  let response:unknown=[];
  const host=new SiYuanWorkHost(async()=>response);
  assert.equal(await host.getDocumentPath(DOC),null,'only a successful empty SQL result means missing');
  for(const malformed of [{unexpected:'invalid SQL result'},null,[null],[[]],[{}],[{path:null}],[{path:7}],[{path:''}],[{path:'  '}],[{path:'not-a-document-path'}]]) {
    response=malformed;
    await assert.rejects(host.getDocumentPath(DOC),/文档路径.*读取.*格式/);
  }
  response=[{path:`/${DOC}.sy`}];assert.equal(await host.getDocumentPath(DOC),`/${DOC}.sy`);
  response=[{path:`/${A}/${DOC}.sy`}];assert.equal(await host.getDocumentPath(DOC),`/${A}/${DOC}.sy`);
});

test('Resume path read failure stays visible with retry and never overwrites saved Resume', async () => {
  const {WorkCatalog,WorkPage}=await modules();const f=fixture();await f.store.registerWork(A);
  const saved={workId:A,documentId:DOC,focusBlockId:null,chatId:null,taskId:null,updatedAt:'2026-09-29'};
  await f.store.saveResume(saved);
  let response:unknown={unexpected:'invalid SQL result'};
  const host=new SiYuanWorkHost(async()=>response);
  f.host.getDocumentPath=id=>host.getDocumentPath(id) as Promise<string>;
  const catalog=new WorkCatalog(f as any);
  const failed=await catalog.load();
  assert.match(failed.works[0].resume.error||'',/文档路径.*读取.*格式/);
  assert.equal(failed.works[0].resume.value,undefined,'read failure cannot become a null Resume');
  assert.equal(failed.continueWorks.length,0);
  const dom=new JSDOM('<main></main>'),root=dom.window.document.querySelector('main')!;
  const resumed:string[]=[];
  const page=new WorkPage(root,{catalog,context:null,actions:{enter:async()=>{},resume:async id=>{resumed.push(id);},openDocument:async()=>{},task:async()=>{},create:async()=>{},linkDocument:async()=>{}}});
  try {
    await page.refresh();
    root.querySelector<HTMLButtonElement>('[data-work-card] [data-page-action="detail"]')!.click();
    assert.doesNotMatch(root.textContent||'',/文档路径.*读取.*格式|更多项目操作/);
    root.querySelector<HTMLButtonElement>('[data-section="documents"]')!.click();
    const error=root.querySelector('[data-workspace-screen] [role="alert"]');assert.ok(error);
    assert.match(error.textContent||'',/文档路径.*读取.*格式/);
    const retry=error.querySelector<HTMLButtonElement>('[data-page-action="refresh"]');assert.ok(retry);
    assert.equal(retry.closest('details'),null);
    response=[{path:`/${DOC}.sy`}];retry.click();
    for(let i=0;i<30&&!root.querySelector('[data-page-action="resume"]');i++)await tick();
    assert.doesNotMatch(root.textContent||'',/文档路径.*读取.*格式/);
    const resume=root.querySelector<HTMLButtonElement>('[data-workspace-screen] [data-page-action="resume"]');
    assert.ok(resume,'successful retry restores Continue inside the workspace');
    assert.equal(resume.closest('details'),null);
    resume.click();await tick();assert.deepEqual(resumed,[A]);
    root.querySelector<HTMLButtonElement>('[data-section="tasks"]')!.click();
    assert.equal(root.querySelector('[data-page-action="resume"]'),null);
    response=[];const missing=await catalog.load();
    assert.deepEqual(missing.works[0].resume,{value:null},'a genuinely missing document is distinct from the failed read');
    assert.equal(missing.continueWorks.length,0);
    assert.deepEqual(await f.store.getResume(A),saved,'neither read failure nor missing document overwrites stored Resume');
  } finally {page.dispose();dom.window.close();}
});

test('catalog reads one validated relationship set per refresh, scopes links and skips retired room storage',async()=>{
  const {WorkCatalog}=await modules(),f=fixture();
  for(const id of [A,B])await f.store.registerWork(id);
  await f.store.linkChat({chatId:'one',workId:A,documentRootId:A,connectionId:'local'});
  await f.store.linkTask({taskId:'two',workId:B,connectionId:'siyuan-native-local'});
  await f.rooms.linkRoom({workId:B,roomId:'reader',connectionId:'ekko',roomNameAtLink:'读书群',deviceId:'desk',accountUserId:1});
  await f.store.saveResume({workId:A,documentId:DOC,focusBlockId:null,chatId:null,taskId:null,updatedAt:'2026-09-29'});
  const reads:string[]=[];
  const storage={loadData:(k:string)=>{reads.push(k);return structuredClone(f.disk.get(k));},saveData:()=>assert.fail('unexpected write')};
  const catalog=new WorkCatalog({...f,store:new WorkStore(storage),
    sessionTitles:(id,links)=>links.map(link=>({...link,title:'已打开 '+id}))});
  const first=await catalog.load();
  assert.deepEqual(reads.sort(),['work-formal-v2','work-resume-v1']);
  assert.deepEqual(first.works.map(row=>[row.id,row.chats.value?.map(link=>link.title),row.tasks.value?.length,row.rooms]),
    [[A,['已打开 '+A],0,undefined],[B,[],1,undefined]]);
  assert.deepEqual(first.continueWorks.map(r=>r.id),[A]);
  reads.length=0;
  await f.store.registerWork(C);
  f.disk.set('work-rooms-v1',{schema:99});
  const second=await catalog.load();
  assert.deepEqual(second.works.map(row=>row.id),[A,B,C]);
  assert.ok(second.works.every(row=>!row.rooms&&row.documents.value&&row.chats.value));
  assert.deepEqual(reads.sort(),['work-formal-v2','work-resume-v1']);
});

test('catalog bounds native reads, preserves order and resolves goals and external documents in one scan',async()=>{
  const {WorkCatalog}=await modules(),{WorkService}=await import('../src/work/service.ts'),f=fixture();
  await f.store.registerWork(A);
  const many=Array.from({length:128},(_,i)=>'20260929124000-'+String(i).padStart(7,'0'));
  let active=0,peak=0,scans=0,attrs=0;
  const host={...f.host,
    getChildren:async()=>{scans++;return many;},
    getAttrs:async(id:string):Promise<Record<string,string>>=>{
      peak=Math.max(peak,++active);attrs++;
      await new Promise<void>(resolve=>setImmediate(resolve));
      active--;
      if(id===A)return {'custom-ai-work-v0':'1'};
      if(id===many[7])return {'custom-ai-work-role':'external-ref','custom-ai-work-document-id':B};
      if(id===many[11])return {'custom-ai-work-role':'goal'};
      return {};
    },
    getBlockMarkdown:async()=> '当前目标',setAttrs:async()=>{},prependMarkdown:async()=>{},appendMarkdown:async()=>{},
  };
  const catalog=new WorkCatalog({...f,host,service:new WorkService(host,f.store)});
  const result=await catalog.load(A);
  assert.equal(result.works[0].record.value?.goal,'当前目标');
  assert.deepEqual(result.works[0].documents.value?.map(d=>d.id),[A,DOC,B]);
  assert.equal(scans,1);assert.equal(attrs,many.length+1);
  assert.ok(peak>1&&peak<=8);
});

test('an inactive workspace drops large static lists only and restores rows, controls and scroll without a reload',async()=>{
  const {WorkPage}=await modules(),dom=new JSDOM('<section><main></main></section>'),root=dom.window.document.querySelector('main')!;
  const works=Array.from({length:100},(_,i)=>{
    const id='20260929124000-'+String(i).padStart(7,'0');
    return {id,record:{value:{id,title:'资料 '+i,goal:'笔记',status:'active' as const}},resume:{value:null},documents:{value:[]},tasks:{value:[]},chats:{value:[]},rooms:{value:[]}};
  });
  let loads=0;
  const page=new WorkPage(root,{catalog:{load:async()=>{loads++;return {works,continueWorks:[],recentTasks:{kind:'found',value:[]}};}},
    actions:{setStatus:async()=>{}} as any,context:null,taskIntegration:false});
  try{
    await page.refresh();page.show({kind:'list'});
    for (let i=0;i<4;i++) root.querySelector<HTMLButtonElement>('[data-page-action="show-more"]')!.click();
    assert.equal(root.querySelector('[data-page-action="show-more"]'),null);
    const outer=root.parentElement!,screen=root.querySelector<HTMLElement>('.sac-work-page')!;
    const filter=root.querySelector<HTMLInputElement>('input[data-work-search]')!;
    const count=()=>root.querySelectorAll('article').length;
    screen.scrollTop=270;screen.dispatchEvent(new dom.window.Event('scroll'));
    page.releaseHiddenRows();assert.equal(count(),100);
    outer.classList.add('fn__none');
    page.releaseHiddenRows();assert.equal(count(),100,'the newly focused entry must stay mounted while it still has focus');
    filter.focus();
    const field=root.querySelector<HTMLSelectElement>('[data-quick-work-status]')!;
    field.value='paused';page.releaseHiddenRows();assert.equal(count(),100);
    field.value='active';page.releaseHiddenRows();assert.equal(count(),0);
    screen.scrollTop=0;outer.classList.remove('fn__none');page.refreshReadingProgress();
    assert.equal(count(),100);assert.equal(loads,1);
    assert.equal(root.querySelector('input[data-work-search]'),filter);assert.equal(screen.scrollTop,270);
    assert.deepEqual([...root.querySelectorAll<HTMLElement>('[data-work-card]')].map(row=>row.dataset.workCard),works.map(row=>row.id));
  }finally{page.dispose();dom.window.close();}
});

test('background workspace refreshes coalesce until its native tab returns, even without task integration',async()=>{
  const {WorkNativeTab}=await import('../src/work/native-tab.ts');
  const dom=new JSDOM('<section><main></main></section>'),root=dom.window.document.querySelector('main')!;
  let loads=0,registration:any;
  const tab=new WorkNativeTab({name:'fixture',app:{},addTab:(value:any)=>registration=value} as any,async()=>({} as any),
    ()=>({show(){},refresh(){loads++;},dispose(){},refreshReadingProgress(){}} as any),undefined,{taskIntegration:false});
  try{
    registration.init.call({element:root});await tick();assert.equal(loads,1);
    root.parentElement!.hidden=true;await tick();
    for(let i=0;i<20;i++)tab.refresh();
    assert.equal(loads,1);
    root.parentElement!.hidden=false;await tick();
    assert.equal(loads,2);
    tab.refresh();assert.equal(loads,3);
    root.hidden=true;tab.refresh();root.hidden=false;
    await tick();assert.equal(loads,4);
  }finally{tab.dispose();dom.window.close();}
});
