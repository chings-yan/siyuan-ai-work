import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,link,W,D,tick} from './shared-ui-fixture.ts';
test('Work 资料确认读取原生可编辑标题，分清资料文档与目标 Work，取消不写入',async()=>{
 const f=await fixture();try{
  const {p,root,dom}=f,source='20261009120000-ccccccc';
  const editor=dom.window.document.createElement('div');editor.className='protyle';
  editor.innerHTML='<div class="protyle-title__input" contenteditable="true">虚构访谈记录</div>';dom.window.document.body.append(editor);
  p.currentDocumentId=()=>source;p.currentEditor=()=>({protyle:{element:editor,block:{rootID:source}}});
  p.workService.readWork=async(id:string)=>({id,title:'虚构工作计划',goal:'',status:'active'});
  const writes:any[]=[];p.workService.linkExternalDocument=async(id:string,sourceId:string,approved:boolean,check:()=>void)=>{check();writes.push([id,sourceId,approved]);};
  let confirmation='';dom.window.confirm=(message:string)=>{confirmation=message;return false;};
  const chat=p.activeThreadId,input=root.querySelector<HTMLTextAreaElement>('[data-composer] textarea')!;input.value='虚构草稿';
  root.querySelector<HTMLButtonElement>('[data-action="work-picker"]')!.click();await tick();
  assert.match(root.querySelector('.sac-quick-context')!.textContent||'',/虚构访谈记录/);
  root.querySelector<HTMLButtonElement>(`[data-quick-action="link"][data-work-id="${W}"]`)!.click();await tick();
  assert.match(confirmation,/关联当前文档为 Work 资料\n\n资料文档：虚构访谈记录\n目标 Work：虚构工作计划/);
  assert.deepEqual(writes,[]);
  dom.window.confirm=()=>true;root.querySelector<HTMLButtonElement>(`[data-quick-action="link"][data-work-id="${W}"]`)!.click();await tick();
  assert.deepEqual(writes,[[W,source,true]]);assert.equal(p.activeThreadId,chat);assert.equal(input.value,'虚构草稿');
 }finally{f.close();}
});

test('实际工作区选择器关闭后，原生关联在读取资料标题完成时取消写入',async()=>{
 const f=await fixture();try{
  const {p,root,dom}=f,source='20261009120000-ccccccc';p.currentDocumentId=()=>source;
  dom.window.confirm=()=>true;let release!:()=>void,writes=0;
  const originalTitle=p.workHost.getDocumentTitle.bind(p.workHost);
  p.workHost.getDocumentTitle=async(id:string)=>{
   if(id!==source)return originalTitle(id);
   await new Promise<void>(resolve=>{release=resolve;});return '虚构资料';
  };
  p.workHost.appendMarkdown=async()=>{writes++;return '20261009120001-ccccccc';};
  const link=p.workService.linkExternalDocument.bind(p.workService);let pending:Promise<void>|undefined;
  p.workService.linkExternalDocument=(...args:any[])=>pending=link(...args);
  root.querySelector<HTMLButtonElement>('[data-action="work-picker"]')!.click();await tick();
  root.querySelector<HTMLButtonElement>(`[data-quick-action="link"][data-work-id="${W}"]`)!.click();await tick();
  assert.equal(typeof release,'function');assert.ok(pending);
  root.querySelector<HTMLButtonElement>('[data-quick-action="close"]')!.click();release();
  await pending.catch(()=>{});assert.equal(writes,0);assert.equal(root.querySelector<HTMLElement>('[data-work-quick-menu]')!.hidden,true);
 }finally{f.close();}
});

for(const invalidation of ['closed-page','unloaded-plugin'] as const)test(`资料关联读取目标 Work 时${invalidation}，迟到结果不能确认或写入`,async()=>{
 const f=await fixture();try{
  const {p,dom}=f,source='20261009120000-ccccccc';p.currentDocumentId=()=>source;
  const element=dom.window.document.createElement('main');dom.window.document.body.append(element);
  const page=p.mountWorkPage(element,{documentId:source,title:'虚构资料',focusBlockId:null});await page.refresh();
  let release!:(value:any)=>void,confirmed=0,writes=0;
  p.workService.readWork=()=>new Promise(resolve=>{release=resolve;});
  dom.window.confirm=()=>{confirmed++;return true;};p.workService.linkExternalDocument=async()=>{writes++;};
  element.querySelector<HTMLButtonElement>('[data-page-action="link-list"]')!.click();
  element.querySelector<HTMLButtonElement>(`[data-work-card="${W}"] [data-page-action="link"]`)!.click();await tick();assert.equal(typeof release,'function');
  if(invalidation==='closed-page')page.dispose();else p.disposed=true;
  release({id:W,title:'虚构工作计划',goal:'',status:'active'});await tick();
  assert.equal(confirmed,0);assert.equal(writes,0);page.dispose();
 }finally{f.close();}
});

test('captured document association · a changed list filter cancels the original target before confirmation', async () => {
  const f = await fixture();
  let finish!: () => void;
  const read = new Promise<void>(resolve => { finish = resolve; });
  try {
    const { p, page, doc, dom } = f;
    f.setDocument(D); page.setContext({ documentId: D, title: '访谈原文', focusBlockId: null });
    doc.querySelector<HTMLButtonElement>('[data-page-action="link-list"]')!.click();
    let reading = false, confirmations = 0, writes = 0;
    p.workService.readWork = async (id: string) => {
      assert.equal(id, W); reading = true; await read;
      return { id: W, title: '冻结 Work', goal: '', status: 'active' };
    };
    dom.window.confirm = () => { confirmations++; return true; };
    p.workService.linkExternalDocument = async () => { writes++; };
    doc.querySelector<HTMLButtonElement>(`[data-work-card="${W}"] [data-page-action="link"]`)!.click();
    assert.equal(reading, true);
    const filter = doc.querySelector<HTMLInputElement>('[data-work-search]')!;
    filter.focus(); filter.value = '另一工作区'; filter.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    assert.equal(doc.querySelector(`[data-work-card="${W}"]`), null);
    filter.value = ''; filter.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    assert.ok(doc.querySelector(`[data-work-card="${W}"]`));
    finish(); await tick();
    assert.equal(confirmations, 0, 'restoring the filter cannot revive a previous choice');
    assert.equal(writes, 0);
    assert.equal(doc.activeElement, filter);
  } finally { finish(); f.close(); }
});

test('captured document association · leaving workspace materials after confirmation cancels the pending native write', async () => {
  const f = await fixture();
  let finish!: () => void;
  const reading = new Promise<void>(resolve => { finish = resolve; });
  try {
    const { p, page, doc, dom } = f;
    f.setDocument(D); page.setContext({ documentId: D, title: '访谈原文', focusBlockId: null });
    doc.querySelector<HTMLButtonElement>(`[data-work-card="${W}"] [data-page-action="detail"]`)!.click();
    doc.querySelector<HTMLButtonElement>('[data-section="documents"]')!.click();
    let confirmations = 0, titleRequested = false;
    const writes: string[] = [];
    dom.window.confirm = () => { confirmations++; return true; };
    const originalTitle = p.workHost.getDocumentTitle.bind(p.workHost);
    p.workHost.getDocumentTitle = async (id: string) => {
      // A concurrent catalog refresh still needs the original Work title.
      if (id !== D) return originalTitle(id);
      assert.equal(id, D); titleRequested = true; await reading; return '访谈原文';
    };
    p.workHost.appendMarkdown = async (id: string) => { writes.push(id); return '20261009120001-ccccccc'; };
    p.workService.listExternalDocuments = async () => writes.length ? [D] : [];
    const link = p.workService.linkExternalDocument.bind(p.workService);
    let pending: Promise<void> | undefined;
    p.workService.linkExternalDocument = (...args: unknown[]) => pending = link(...args);
    doc.querySelector<HTMLButtonElement>('[data-page-action="link"]')!.click(); await tick();
    assert.equal(confirmations, 1); assert.equal(titleRequested, true); assert.ok(pending);
    doc.querySelector<HTMLButtonElement>('[data-section="sessions"]')!.click();
    finish(); await pending.catch(() => {}); await tick();
    assert.deepEqual(writes, []);
    assert.equal(doc.querySelector('[data-section="sessions"]')?.getAttribute('aria-current'), 'page');
    assert.equal(doc.querySelector('[data-page-notice]'), null);
  } finally { finish(); f.close(); }
});

test('工作状态入口确认具体目标，取消、请求处理中和旧页面均不修改状态',async()=>{
 const f=await fixture();try{
  const {p,root,dom}=f;const element=dom.window.document.createElement('main');dom.window.document.body.append(element);
  await p.workStore.linkChat(link('existing-chat'));
  const originalLinks=await p.workStore.listChats(W);
  const page=p.mountWorkPage(element,null);let writes=0,confirmation='';let current=true;
  p.workService.setStatus=async(id:string,status:string,approved:boolean,guard:any)=>{assert.equal(id,W);assert.equal(status,'completed');assert.equal(approved,true);assert.equal(guard.expectedStatus,'active');assert.equal(guard.isCurrent(),true);writes++;};
  dom.window.confirm=(message:string)=>{confirmation=message;return false;};
  assert.equal(await page.options.actions.setStatus(W,'completed','active',()=>current),false);assert.equal(writes,0);
  assert.match(confirmation,/Work.*进行中.*已完成/);
  assert.deepEqual(await p.workStore.listChats(W),originalLinks);
  dom.window.confirm=()=>true;assert.equal(await page.options.actions.setStatus(W,'completed','active',()=>current),true);assert.equal(writes,1);
  assert.deepEqual(await p.workStore.listChats(W),originalLinks);
  p.abortController=new AbortController();await assert.rejects(page.options.actions.setStatus(W,'completed','active',()=>current),/回复|修改/);p.abortController=undefined;
  const read=p.workService.readWork;p.workService.readWork=async(id:string)=>{current=false;return read(id);};
  await assert.rejects(page.options.actions.setStatus(W,'completed','active',()=>current),/页面|状态已变化/);assert.equal(writes,1);
  page.dispose();
 }finally{f.close();}
});

test('侧栏会话选择器按 AI 对话与协作房间分组，切换房间时更新类型标记',async()=>{
 const f=await fixture();try{
  const {p,root}=f;const room={workId:W,roomId:'test-room',connectionId:'ekko-test',deviceId:'device-test',accountUserId:7,roomNameAtLink:'复盘讨论室'};
  p.roomStore.listForWork=async()=>[room];p.renderThreads(root);await tick();
  const select=root.querySelector<HTMLSelectElement>('[data-thread-selector]')!;
  assert.deepEqual([...select.querySelectorAll('optgroup')].map(group=>group.label),['AI 对话 · Hermes','协作房间 · EKKO']);
  const view=p.roomViews.get(root);view.active={link:room};root.querySelector<HTMLElement>('.hwb-chat')!.dataset.surface='ekko';p.renderThreads(root);await tick();
  assert.equal(root.querySelector('[data-current-session-kind]')!.textContent,'协作房间');
  assert.equal(JSON.parse(select.value)[0],'ekko');assert.equal(JSON.parse(select.value)[5],room.roomId);
 }finally{f.close();}
});


test('shared frozen Serve reply can browse another document without changing UUID, identity or Resume',async()=>{
 const f=await fixture(),oldFetch=globalThis.fetch;let stream:ReadableStreamDefaultController<Uint8Array>|undefined;
 try{
  const {p,root}=f,a=link('fictional-stream-local');await p.workStore.linkChat(a);p.threads=[p.threadFromLink(a)];p.activeThreadId=a.chatId;p.activateDraft();
  const before={workId:W,documentId:W,focusBlockId:null,chatId:a.chatId,taskId:null,updatedAt:new Date().toISOString()};await p.workStore.saveResume(before);
  p.workController.options.openDocument=async(id:string)=>{f.setDocument(id);await p.workController.refreshFromEditor();};
  let release!:()=>void;const gate=new Promise<void>(r=>release=r);p.prepareRequestSnapshot=async()=>{await gate;return {documentId:W,nearby:[],contextText:'fictional frozen context'};};
  const requests:string[]=[];globalThis.fetch=async(url:any)=>{requests.push(String(url));if(String(url).endsWith('/chat/stream'))return new Response(new ReadableStream<Uint8Array>({start(c){stream=c;}}));if(String(url).endsWith('/chats/'+a.chatId))return Response.json({chat:{...a,kind:a.adapter}});throw Error('unexpected fictional request');};
  f.input.value='fictional frozen question';const sending=p.send(root);await tick();await assert.rejects(p.workController.enterWork(D),/生成|待处理/);release();await tick();assert.ok(stream);
  await p.workController.enterWork(D);assert.equal(p.currentDocumentId(),D);assert.equal(p.workController.currentWorkId,W);assert.equal(p.activeThreadId,a.chatId);const {updatedAt:actualTime,...actualResume}=await p.workStore.getResume(W);const {updatedAt:priorTime,...priorResume}=before;assert.deepEqual(actualResume,priorResume);
  stream.enqueue(new TextEncoder().encode('event: message.delta\ndata: {"delta":"fictional original reply"}\n\n'));await tick();
  stream.enqueue(new TextEncoder().encode('event: run.completed\ndata: {"text":"fictional original reply"}\n\n'));stream.close();stream=undefined;await sending;
  assert.equal(p.activeThreadId,a.chatId);assert.equal(p.workController.currentWorkId,W);assert.deepEqual(await p.workStore.chatLink(a.chatId),a);assert.equal(requests.filter(x=>x.endsWith('/chat/stream')).length,1);assert.match(root.querySelector('[data-messages]')!.textContent||'',/fictional original reply/);
 }finally{stream?.close();globalThis.fetch=oldFetch;f.close();}
});
