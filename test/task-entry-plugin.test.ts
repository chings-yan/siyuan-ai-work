import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {D, fixture, tick, W} from './shared-ui-fixture.ts';

const taskId = 'legacy-task-1';
const formalLinks = [
  {workId:W,taskId,connectionId:'siyuan-native-local'},
  {workId:W,taskId:'legacy-other',connectionId:'other-connection'},
];
const documentLinks = {schema:1,links:[{documentId:D,taskId,connectionId:'siyuan-native-local'}]};
const resume = {workId:W,documentId:W,focusBlockId:null,chatId:null,taskId,updatedAt:'2026-11-01T00:00:00Z'};

async function retainedWork(t: TestContext) {
  const taskRpc: string[] = [];
  t.mock.method(globalThis,'fetch',async (input: RequestInfo|URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input),'https://fixture.invalid');
    if (url.pathname === '/mcp') {
      taskRpc.push(JSON.parse(String(init?.body)).method);
      return Response.json({error:{message:'test task transport'}});
    }
    return Response.json({code:0,data:[]});
  });
  const initialData = new Map<string,unknown>([
    ['work-formal-v2',{schema:2,works:[W],chats:[],tasks:structuredClone(formalLinks),pins:{}}],
    ['ai-work-document-task-links-v1',structuredClone(documentLinks)],
    ['work-resume-v1',{schema:1,items:{[W]:structuredClone(resume)}}],
  ]);
  const f = await fixture({initialData});
  t.after(f.close);
  const edits: unknown[][] = [];
  f.p.app.plugins[0].openReminderEditDialog = async (...args:unknown[]) => {edits.push(args);return true;};
  const preserved = async () => {
    assert.deepEqual(await f.p.workStore.listTasks(W),formalLinks);
    assert.deepEqual(f.data.get('ai-work-document-task-links-v1'),documentLinks);
    assert.equal((await f.p.workStore.getResume(W)).taskId,taskId);
    assert.deepEqual(taskRpc,[]);
    assert.deepEqual(edits,[]);
    assert.equal(f.opens(),0);
    assert.equal(f.calendar(),0);
    assert.equal(f.p.activeThreadId,f.chat);
    assert.equal(f.input.value,'原 Chat 草稿');
  };
  return {...f,preserved};
}

function staleButton(root: HTMLElement, attribute: string, action: string) {
  const button=root.ownerDocument.createElement('button');
  button.setAttribute(attribute,action);
  button.dataset.workId=W;button.dataset.taskId=taskId;button.dataset.row='0';
  root.append(button);button.click();button.remove();
}

test('an ordinary document opens Work associations and its chat while old task controls and task updates have no effect',async t=>{
  const f=await retainedWork(t);
  f.setDocument(D);f.p.workController.workId=null;f.p.workController.documentId=D;
  f.root.querySelector<HTMLButtonElement>('[data-dock-tab="associations"]')!.click();await tick();
  const panel=f.root.querySelector<HTMLElement>('[data-document-associations]')!;
  assert.equal(panel.hidden,false);
  assert.ok(panel.querySelector('[data-doc-action="create-work"]'));
  assert.equal(panel.querySelector('[data-doc-section="tasks"],[data-doc-action$="-task"]'),null);
  staleButton(panel,'data-doc-section','tasks');
  for(const action of ['link-task','edit-task','unlink-task'])staleButton(panel,'data-doc-action',action);
  f.dom.window.dispatchEvent(new f.dom.window.Event('reminderUpdated'));
  await new Promise(resolve=>setTimeout(resolve,140));
  assert.equal(panel.querySelector('[data-doc-action$="-task"]'),null);
  f.root.querySelector<HTMLButtonElement>('[data-dock-tab="chat"]')!.click();
  assert.equal(f.root.querySelector('[data-composer] textarea'),f.input);
  assert.equal(f.p.workController.currentWorkId,null);
  await f.preserved();
});

test('a bookmarked tasks route opens built-in project tasks and keeps materials and sessions accessible',async t=>{
  const f=await retainedWork(t),home=f.pageRoot;
  assert.ok(home.querySelector('[data-work-card]'));
  assert.equal(home.querySelector('[data-page-action="create-task"],[data-home-tasks]'),null);
  // The synthetic SiYuan inventory has one ordinary Work document.
  f.p.workflowStorage.loadData=async(key:string)=>structuredClone(f.data.get(key));
  f.p.readerDocuments.list=async()=>[];
  f.p.readerDocuments.readableDocuments=async(ids:string[])=>new Set(ids);
  f.p.readerDocuments.sourcesWithReaderRecords=async()=>new Set();
  f.p.readerDocuments.sourcesWithPdfAttachments=async()=>new Set();
  f.p.readerLibrary.listWorkMaps=async()=>[];
  f.page.show({kind:'detail',workId:W,section:'tasks',taskId});
  await f.page.refresh();
  assert.equal(home.querySelector('[aria-current="page"][data-section]')?.getAttribute('data-section'),'tasks');
  assert.ok(home.querySelector('[data-project-todos]'));
  home.querySelector<HTMLButtonElement>('[data-section="documents"]')!.click();
  await f.page.refresh();
  assert.equal(home.querySelector('[aria-current="page"][data-section]')?.getAttribute('data-section'),'documents');
  assert.match(home.querySelector('[data-material-id="'+W+'"]')?.textContent??'',/冻结 Work 文档/,home.textContent??'');
  assert.equal(home.querySelector('[data-page-action$="-task"]'),null);
  for(const action of ['create-task','link-task','edit-task','task'])staleButton(home,'data-page-action',action);
  await tick();
  assert.equal(f.doc.querySelector('[data-task-dialog]'),null);
  home.querySelector<HTMLButtonElement>('[data-section="sessions"]')!.click();await tick();
  assert.ok(home.querySelector('[data-session-kind]'));
  await f.preserved();
});

test('opening dock tools or clicking retired work actions cannot query or invoke the installed task plug-in',async t=>{
  const f=await retainedWork(t);
  f.root.querySelector<HTMLButtonElement>('[data-action="dock-tools"]')!.click();
  assert.ok(f.root.querySelector('[data-dock-tab="associations"]'));
  assert.ok(f.root.querySelector('[data-dock-tab="knowledge"]'));
  assert.equal(f.root.querySelector('[data-work-action*="task"],[data-action="read-task-document"],[data-action="selection-task-draft"]'),null);
  for(const action of ['recent-tasks','task','create-task','link-task','manage-tasks'])staleButton(f.root,'data-work-action',action);
  await tick();
  assert.equal(f.doc.querySelector('[data-task-dialog], [data-recent-task-results]'),null);
  assert.equal(f.p.workController.currentWorkId,W);
  await f.preserved();
});

for(const nextStatus of ['completed','closed'] as const)test('changing Work status to '+nextStatus+' leaves task receipts and original document relations intact',async t=>{
  const f=await retainedWork(t);
  let status='active';
  const writes: string[]=[];
  f.p.workService.readWork=async(id:string)=>({id,title:'合成工作区',goal:'',status});
  f.p.workHost.setAttrs=async(id:string,attrs:Record<string,string>)=>{
    assert.equal(id,W);status=attrs['custom-ai-work-status'];writes.push(status);
  };
  f.page.show({kind:'detail',workId:W,section:'settings'});await f.page.refresh();
  const select=f.doc.querySelector<HTMLSelectElement>('[data-work-next-status]')!;
  assert.equal(f.doc.querySelector('[data-page-action="set-status"]:not([data-next-status])'),null);
  let confirms=0;
  f.dom.window.confirm=()=>{confirms++;return false;};
  select.value=nextStatus;
  select.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));await tick();
  assert.equal(confirms,0);
  assert.equal(f.doc.querySelector('[data-decision]'),null);
  assert.deepEqual(writes,[nextStatus]);
  assert.equal(status,nextStatus);
  await f.preserved();
});
