import test from 'node:test';
import assert from 'node:assert/strict';
import Module, {createRequire} from 'node:module';
import {JSDOM} from 'jsdom';

const name = 'siyuan-ai-collab';
const localTest = 'siyuan-hermes-workbench';

function host(t: import('node:test').TestContext) {
  const dom = new JSDOM('<body><div id="dockRight"></div><aside id="legacy"><section class="sac"><div class="sac-work"></div><button data-action="chat-actions-menu">原助手</button></section></aside></body>');
  const doc = dom.window.document;
  Object.assign(globalThis, {document: doc, window: dom.window, MutationObserver: dom.window.MutationObserver});
  const tabs = new Map<string, any>();
  class HostPlugin {
    app = {appId: 'synthetic-app'};
    models: Record<string, any> = {};
    bars: any[] = [];
    commands: any[] = [];
    eventBus = {on() {}, off() {}};
    svg = '';
    dockElement = doc.createElement('div');
    dockButton = doc.createElement('button');
    dockConfig: any;
    constructor(readonly name: string) {}
    addTab(options: any) {
      tabs.set(this.name + options.type, options);
      return this.models[this.name + options.type] = options;
    }
    addCommand(options: any) {this.commands.push(options);}
    addTopBar(options: any) {
      this.bars.push(options);
      const button = doc.createElement('button');
      doc.body.append(button);
      return button;
    }
    addIcons(svg: string) {this.svg = svg;}
    addDock(options: any) {
      this.dockConfig = options;
      this.dockButton.className = 'dock__item';
      this.dockButton.dataset.type = this.name + options.type;
      this.dockButton.onclick = () => this.dockButton.classList.add('dock__item--active');
      doc.querySelector('#dockRight')!.append(this.dockButton);
      doc.body.append(this.dockElement);
      options.init.call({element: this.dockElement});
      return {};
    }
    async loadData() {return undefined;}
    async saveData() {}
  }
  const req = createRequire(import.meta.url);
  const original = (Module as any)._load;
  (Module as any)._load = function(request: string, parent: unknown, isMain: boolean) {
    if (request === 'siyuan') return {Plugin: HostPlugin, getAllEditor: () => [], openTab: async () => {}};
    return original.call(this, request, parent, isMain);
  };
  let Plugin: any;
  try {delete req.cache[req.resolve('../dist/index.js')]; Plugin = req('../dist/index.js').default;}
  finally {(Module as any)._load = original;}
  const instances: any[] = [];
  t.after(async () => {try {await Promise.all(instances.map(instance=>instance.onunload()));}finally{dom.window.close();}});
  function load(pluginName: string) {
    const instance = new Plugin(pluginName);
    instance.onload();
    instance.onLayoutReady();
    instances.push(instance);
    return instance;
  }
  return {dom, doc, load};
}

test('SiYuan can address each Workbench dock, toolbar, menu and icon alongside another installation', t => {
  const {load} = host(t);
  const first = load(name), other = load(localTest);
  assert.notEqual(first.dockConfig.type, other.dockConfig.type);
  assert.equal(first.dockButton.dataset.type, 'siyuan-ai-collabsiyuan-ai-collab', 'restore the dock in its previously saved position');
  assert.equal(first.dockConfig.config.icon, 'iconSiyuanAICollab', '0.3.29 saved Work headers use this SVG');
  assert.notEqual(first.dockConfig.config.icon, other.dockConfig.config.icon);
  assert.match(first.svg, new RegExp('id="' + first.dockConfig.config.icon + '"'));
  assert.equal(first.dockConfig.config.title, 'Hermes Workbench · 工作对话');
  first.onLayoutReady();
  assert.deepEqual(first.bars.map((bar:any) => [bar.id, bar.title]), [
    [undefined, 'Hermes Workbench · Work'],
    ['siyuan-ai-collab-reader-toolbar', 'Hermes Workbench · Reader · 选择阅读工作区'],
  ], 'retain SiYuan’s implicit Work toolbar slot zero and register Reader once');
  assert.equal(first.commands[0].langKey, 'siyuan-ai-collab-open-reader');
  assert.notEqual(other.commands[0].langKey, first.commands[0].langKey);
  first.showChatDock();
  assert.ok(first.dockButton.classList.contains('dock__item--active'));
  assert.equal(other.dockButton.classList.contains('dock__item--active'), false);
});

test('chat broadcasts, global selectors, styles and floating panels belong to the originating installation', t => {
  const {doc, dom, load} = host(t);
  const first = load(name), other = load(localTest);
  const ownMenu = first.dockElement.querySelector('[data-action="chat-actions-menu"]');
  const otherMenu = other.dockElement.querySelector('[data-action="chat-actions-menu"]');
  first.setAssociationOpen(first.dockElement, true);
  assert.equal(ownMenu.disabled, true);
  assert.equal(otherMenu.disabled, false);
  assert.equal(doc.querySelector<HTMLButtonElement>('#legacy button')!.disabled, false);
  assert.equal(doc.querySelectorAll('.sac').length, 1, 'the old plugin broadcasts to all .sac elements');
  const oldWork = doc.querySelector<HTMLElement>('#legacy .sac-work')!;
  const newWork = first.dockElement.querySelector('.sac-work');
  assert.notEqual(dom.window.getComputedStyle(oldWork).paddingTop, dom.window.getComputedStyle(newWork).paddingTop);
  first.toggleFloatingPanel();
  const firstPanel = first.floatingPanel;
  assert.equal(firstPanel.id, 'siyuan-ai-collab-panel');
  other.toggleFloatingPanel();
  assert.ok(firstPanel.isConnected);
  assert.ok(other.floatingPanel?.isConnected);
  assert.notEqual(firstPanel.id, other.floatingPanel.id);
  first.toggleFloatingPanel();
  assert.ok(other.floatingPanel.isConnected);
});

test('simultaneous settings panels have the owning package name and own their styles', t => {
  const {doc, dom, load} = host(t);
  const first = load(name), other = load(localTest);
  first.openSettings(first.dockElement, 'hermes');
  other.openSettings(other.dockElement, 'work');
  const panels = Array.from(doc.querySelectorAll<HTMLElement>('.sac-settings-overlay'));
  assert.equal(panels.length, 2);
  assert.deepEqual(panels.map(el => el.dataset.hermesPlugin), [name,localTest]);
  assert.match(panels[0].querySelector('h2')!.textContent!, /Hermes Workbench/);
  assert.equal(dom.window.getComputedStyle(panels[0]).position, 'fixed');
  panels[0].querySelector<HTMLButtonElement>('[data-settings-action="close"]')!.click();
  assert.equal(panels[1].isConnected, true);
});

const workA='20261110000000-work001', workB='20261110000000-work002';
const taskDoc='20261126000000-taskdoc';
const relatedTask='native-task-26';

test('reading a linked task targets its document, validates a live relation and returns to the originating task',async t=>{
  const {load}=host(t),p=load(name);const input=useDraft(p,workA,'keep-working');
  const page=p.mountWorkPage(p.dockElement.ownerDocument.createElement('main'),null);
  t.after(()=>page.dispose());
  const open=page.options.actions.openTaskDocument;
  assert.equal(typeof open,'function');
  const checked:string[][]=[],pages:any[]=[];
  p.workController.assertTaskDocument=async(w:string,id:string,d:string)=>{checked.push([w,id,d]);return {id,title:'核对统计口径',documentId:d};};
  let target:any;
  p.readerFeature.openWorkSource=async(w:string,d:string,back:any,validateSource:()=>Promise<void>)=>{target={w,d,back,validateSource};};
  p.openWorkPage=async(r:unknown)=>{pages.push(r);};
  await open('read',workB,relatedTask,taskDoc,()=>true);
  assert.deepEqual([target.w,target.d],[workB,taskDoc]);
  assert.equal(target.back.label,'返回待办「核对统计口径」');
  await target.validateSource();
  assert.deepEqual(checked,[[workB,relatedTask,taskDoc],[workB,relatedTask,taskDoc]]);
  await target.back.open(()=>false);assert.equal(pages.length,0);
  await target.back.open(()=>true);
  assert.deepEqual(pages,[{kind:'detail',workId:workB,section:'tasks',taskId:relatedTask}]);
  assert.equal(input.value,'阅读前的草稿');assert.equal(p.activeThreadId,'keep-working');
  let stale=true;target=null;
  p.workController.assertTaskDocument=async()=>{stale=false;return {id:relatedTask,title:'已变化',documentId:taskDoc};};
  await open('read',workB,relatedTask,taskDoc,()=>stale);
  assert.equal(target,null);
});

test('native task collaboration opens the editor and original chat, its contextual Reader shortcut returns to the same document',async t=>{
  const {load,doc}=host(t),p=load(name),input=useDraft(p,workA,'original-chat');
  const page=p.mountWorkPage(doc.createElement('main'),null);t.after(()=>page.dispose());
  const open=page.options.actions.openTaskDocument;
  assert.equal(typeof open,'function');
  const editor=doc.createElement('div');editor.className='protyle';doc.body.append(editor);
  p.currentEditor=()=>({protyle:{element:editor,block:{rootID:p.currentDocumentId()}}});
  const opened:string[][]=[];
  let actual:any=null;
  Object.defineProperty(p.workController,'currentTaskDocument',{get:()=>actual});
  p.workController.enterTaskDocument=async(w:string,id:string,d:string)=>{
    opened.push([w,id,d]);p.workController.documentId=d;actual={workId:w,taskId:id,documentId:d};
  };
  p.workController.assertTaskDocument=async()=>({id:relatedTask,title:'核对统计口径',documentId:taskDoc});
  p.workHost.getDocumentTitle=async(d:string)=>d===taskDoc?'统计口径说明':'其他书';
  let eligible=true;
  p.readerWorkContext={assertSource:async(w:string,d:string)=>{
    assert.deepEqual([w,d],[workA,taskDoc]);
    if(!eligible)throw Error('资料不属于当前工作区');
    return {documentId:d};
  }};
  let target:any;
  p.readerFeature.openWorkSource=async(w:string,d:string,back:any)=>{target={w,d,back};};
  await open('collab',workA,relatedTask,taskDoc,()=>true);
  assert.deepEqual(opened,[[workA,relatedTask,taskDoc]]);assert.equal(Boolean(target),false);
  assert.ok(p.dockButton.classList.contains('dock__item--active'));
  const read=p.dockElement.querySelector('[data-action="read-task-document"]');
  assert.ok(read);assert.equal(read.hidden,false);read.click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual([target.w,target.d],[workA,taskDoc]);
  assert.equal(target.back.label,'返回文档协作《统计口径说明》');
  await target.back.open(()=>true);
  assert.deepEqual(opened,[[workA,relatedTask,taskDoc],[workA,relatedTask,taskDoc]]);
  assert.equal(input.value,'阅读前的草稿');assert.equal(p.activeThreadId,'original-chat');
  let release!:()=>void;const waiting=new Promise<void>(resolve=>{release=resolve;});
  p.workController.assertTaskDocument=async()=>{await waiting;return {title:'核对统计口径'};};
  target=null;read.click();editor.hidden=true;p.dockNavigation.forEach((n:any)=>n.sync());
  release();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(target,null,'切到其他页签后，迟到的任务读取不能抢回焦点');editor.hidden=false;
  eligible=false;await open('collab',workA,relatedTask,taskDoc,()=>true);
  assert.equal(read.hidden,true,'失去阅读归属后仍可协作，侧栏隐藏 Reader 快捷入口');
  actual=null;p.dockNavigation.forEach((n:any)=>n.sync());assert.equal(read.hidden,true);
  target=null;read.click();await new Promise(resolve=>setImmediate(resolve));assert.equal(target,null);
});

test('a completed task reopens its Reader or original collaboration while its live Work, document and status match',async t=>{
  const {load,doc}=host(t),p=load(name),draft=useDraft(p,workA,'original-chat');
  const page=p.mountWorkPage(doc.createElement('main'),null);t.after(()=>page.dispose());
  const open=page.options.actions.openTaskDocument;
  const editor=doc.createElement('div');editor.className='protyle';doc.body.append(editor);
  p.currentEditor=()=>({protyle:{element:editor,block:{rootID:p.currentDocumentId()}}});
  const task={id:relatedTask,title:'确认统计口径',documentId:taskDoc,completed:true,projectId:null,createdAt:''};
  p.taskReader.getTask=async(id:string)=>id===relatedTask?{kind:'found',value:{...task}}:{kind:'missing'};
  p.workController.options.readTaskLinks=async()=>[{workId:workA,taskId:relatedTask,connectionId:'siyuan-native-local'}];
  p.workHost.getDocumentPath=async(id:string)=>'/'+id+'.sy';
  p.workHost.getDocumentTitle=async(id:string)=>id===taskDoc?'口径说明':'测试工作区';
  p.readerWorkContext.assertSource=async(w:string,d:string)=>{
    assert.deepEqual([w,d],[workA,taskDoc]);return {documentId:d};
  };
  const native:string[]=[],pages:unknown[]=[];
  p.workController.options.openDocument=async(id:string)=>{native.push(id);};
  p.openWorkPage=async(route:unknown)=>{pages.push(route);};
  type Reading={w:string;d:string;back:{label:string;open:(current:()=>boolean)=>Promise<void>};validate:()=>Promise<void>};
  const reading:Reading[]=[];
  p.readerFeature.openWorkSource=async(w:string,d:string,back:Reading['back'],validate:Reading['validate'])=>{
    await validate();reading.push({w,d,back,validate});
  };
  await open('read',workA,relatedTask,taskDoc,()=>true,true);
  assert.deepEqual([reading[0].w,reading[0].d],[workA,taskDoc]);assert.deepEqual(native,[]);
  await reading[0].back.open(()=>true);
  assert.deepEqual(pages,[{kind:'detail',workId:workA,section:'tasks',taskId:relatedTask}]);
  await open('collab',workA,relatedTask,taskDoc,()=>true,true);
  const shortcut=p.dockElement.querySelector('[data-action="read-task-document"]');
  assert.equal(shortcut.hidden,false);shortcut.click();await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual([reading[1].w,reading[1].d],[workA,taskDoc]);
  p.threads.push({id:'other-chat',documentRootId:workA,title:'另一个对话',messages:[]});
  await p.selectChat(p.dockElement,'other-chat');assert.equal(p.activeThreadId,'other-chat');
  await reading[1].back.open(()=>true);
  assert.deepEqual(native,[taskDoc,taskDoc]);assert.equal(p.workController.currentTask,null);
  assert.equal(p.activeThreadId,'original-chat');assert.equal(draft.value,'阅读前的草稿');
  task.completed=false;
  await assert.rejects(reading[0].validate(),/任务/);await assert.rejects(reading[1].validate(),/任务/);
  await assert.rejects(reading[1].back.open(()=>true),/任务/);assert.deepEqual(native,[taskDoc,taskDoc]);
});

test('a task with multiple linked conversations requires an explicit selection before using any conversation',async t=>{
  const {load,doc}=host(t),p=load(name);useDraft(p,workA,'previous');
  const page=p.mountWorkPage(doc.createElement('main'),null);t.after(()=>page.dispose());
  const open=page.options.actions.openTaskDocument;assert.equal(typeof open,'function');
  const S=workNavigation(p);p.workStore.listChats=async()=>[S,{...S,chatId:'another',storedSessionId:'two'}];
  p.workStore.getResume=async()=>null;p.workStore.listPending=async()=>[];
  p.workController.enterTaskDocument=async()=>{
    p.workController.workId=workB;p.workController.documentId=taskDoc;
    await p.onWorkChanged(workB);
  };
  await open('collab',workB,relatedTask,taskDoc,()=>true);
  assert.equal(p.activeThreadId,'');
  assert.equal(p.ensureThread(),undefined);
  const select=p.dockElement.querySelector('[data-thread-selector]') as HTMLSelectElement;
  assert.equal(select.selectedOptions[0]?.textContent,'选择工作对话');
  assert.equal(p.threads.length,2);
  await p.selectChat(p.dockElement,'another');
  assert.equal(p.activeThreadId,'another');
});

test('a linked task return cannot reopen a chat whose canonical remote binding changed during reading',async t=>{
  const {load}=host(t),p=load(name);useDraft(p,workA,'original-chat');
  const link={...workNavigation(p),workId:workA,documentRootId:taskDoc,chatId:'original-chat'};
  p.threads=[p.threadFromLink(link)];p.workController.documentId=taskDoc;
  const route={workId:workA,taskId:relatedTask,documentId:taskDoc};
  Object.defineProperty(p.workController,'currentTaskDocument',{get:()=>route});
  p.workController.assertTaskDocument=async()=>({title:'核对口径'});p.workHost.getDocumentTitle=async()=>'口径说明';
  let back:any; p.readerFeature.openWorkSource=async(_w:string,_d:string,origin:any)=>{back=origin;};
  await p.readFromTaskCollaboration(route,()=>true);
  p.workStore.listAllChatsReadOnly=async()=>[{...link,storedSessionId:'different-history'}];
  let attempts=0;p.workController.enterTaskDocument=async()=>{attempts++;};
  await assert.rejects(back.open(()=>true),/对话关联已变化/);
  assert.equal(attempts,0);assert.equal(p.activeThreadId,'original-chat');
  p.workStore.listAllChatsReadOnly=async()=>[{...link,state:'unknown'}];
  await assert.rejects(back.open(()=>true),/对话关联已变化/);
  assert.equal(attempts,0);
  let changed=false;
  p.workStore.listAllChatsReadOnly=async()=>changed?[]:[link];
  p.workController.enterTaskDocument=async()=>{attempts++;changed=true;};
  let revealed=false;p.showChatDock=()=>{revealed=true;return p.dockElement;};
  await assert.rejects(back.open(()=>true),/对话关联已变化/);
  assert.equal(attempts,1);assert.equal(revealed,false);
});

test('a known older host keeps native task collaboration available and omits Reader actions',async t=>{
  const {dom,load}=host(t);
  (dom.window as any).siyuan={config:{system:{kernelVersion:'3.8.9'}}};
  const p=load(name),page=p.mountWorkPage(dom.window.document.createElement('main'),null);t.after(()=>page.dispose());
  assert.equal(page.options.actions.openReader,undefined);assert.equal(page.options.actions.openMaterial,undefined);
  assert.equal(typeof page.options.actions.openTaskDocument,'function');
  assert.ok(p.dockElement.querySelector('[data-thread-selector]'));
  await assert.rejects(page.options.actions.openTaskDocument('read',workA,relatedTask,taskDoc,()=>true),/Reader/);
});
function useDraft(p:any, workId:string, chatId:string) {
  p.workController.workId=workId;
  p.workController.documentId=workId;
  p.currentDocumentId=()=>p.workController.documentId;
  p.workService.readWork=async(id:string)=>({id,title:'合成 Work',goal:'',status:'active'});
  p.threadWorkId=workId;
  p.threadConnection=p.connectionIdentity();
  p.threads=[{id:chatId,documentRootId:workId,title:'已在使用的对话',messages:[]}];p.activeThreadId=chatId;
  p.activateDraft();p.rememberThreads();
  const input=p.dockElement.querySelector('[data-composer] textarea');
  input.value='阅读前的草稿';
  input.dispatchEvent(new p.dockElement.ownerDocument.defaultView.Event('input',{bubbles:true}));
  return input as HTMLTextAreaElement;
}

test('Reader can return to an active Work chat without replacing its pending draft or submitting anything', async t => {
  const {load} = host(t), plugin=load(name);
  const field=useDraft(plugin,workA,'original-chat');
  plugin.pendingProposal={threadId:'original-chat'};
  const route=plugin.readerFeature.options.openWorkChat;
  assert.equal(typeof route,'function');
  await route(workA,()=>true);
  assert.ok(plugin.dockButton.classList.contains('dock__item--active'));
  assert.equal(plugin.activeThreadId,'original-chat');
  assert.equal(field.value,'阅读前的草稿');
  assert.equal(plugin.pendingProposal.threadId,'original-chat');
  await assert.rejects(route(workB,()=>true));
  assert.equal(plugin.workController.currentWorkId,workA);
  assert.equal(field.value,'阅读前的草稿');
});

test('Reader cannot invent a chat for another Work or steal navigation while checking original bindings',async t=>{
  const {load}=host(t),p=load(name);
  const field=useDraft(p,workA,'original-chat'),route=p.readerFeature.options.openWorkChat;
  assert.equal(typeof route,'function');
  let entered=0;p.workController.enterWork=async()=>{entered++};
  const pages:unknown[]=[];p.openWorkPage=async(page:unknown)=>{pages.push(page);};
  await route(workB,()=>true);
  assert.deepEqual(pages,[{kind:'detail',workId:workB,section:'sessions'}]);
  assert.equal(entered,0);assert.equal(p.activeThreadId,'original-chat');
  let release!:()=>void;
  p.workStore.listChats=async()=>{await new Promise<void>(resolve=>release=resolve);return [{workId:workB,chatId:'other-chat',documentRootId:workB,state:'ready'}]};
  let current=true;const opening=route(workB,()=>current);
  while(!release)await new Promise(resolve=>setImmediate(resolve));
  current=false;release();await opening;
  assert.equal(entered,0);assert.equal(pages.length,1);assert.equal(field.value,'阅读前的草稿');
});

test('Reader Protyle switches do not change the original dock context; external native editor switches still refresh it',t=>{
  const {doc,load}=host(t),p=load(name);
  const reader=doc.createElement('main');reader.className='hermes-reader';reader.innerHTML='<div class="protyle" tabindex="0"></div>';doc.body.append(reader);
  const native=doc.createElement('div');native.className='protyle';doc.body.append(native);
  let refreshes=0;p.workController.refreshFromEditor=async()=>{refreshes++};
  p.onProtyleSwitch({detail:{protyle:{element:reader.firstElementChild}}});
  assert.equal(refreshes,0);
  p.onProtyleSwitch({detail:{protyle:{element:native}}});
  assert.equal(refreshes,1);
});

function workNavigation(p:any) {
  p.workHost.getDocumentPath=async(id:string)=>'/'+id+'.sy';
  p.workController.options.openDocument=async()=>{};
  p.loadThreadMessages=async()=>true;
  return {workId:workB,documentRootId:workB,chatId:'linked-chat',connectionId:'hermes-local',adapter:'serve',profile:'default',installId:'test-install',storedSessionId:'existing-session',title:'另一个 Work 的原会话',state:'ready'};
}

test('a lost Work-to-chat link cannot leave the old chat assigned to the newly opened Work',async t=>{
  const {load}=host(t),p=load(name),field=useDraft(p,workA,'original-chat'),link=workNavigation(p);
  let reads=0;p.workStore.listChats=async()=>++reads===1?[link]:[];
  await assert.rejects(p.readerFeature.options.openWorkChat(workB,()=>true));
  assert.equal(p.workController.currentWorkId,workA);assert.equal(p.threadWorkId,workA);
  assert.equal(p.activeThreadId,'original-chat');assert.equal(field.value,'阅读前的草稿');
});

test('Reader restores the selected original in a different Work, including its own pending notice',async t=>{
  const {load}=host(t),p=load(name);useDraft(p,workA,'original-chat');const link=workNavigation(p);
  p.workStore.listChats=async()=>[link];
  p.workStore.listPending=async()=>[{id:'chat-run:linked-chat',workId:workB,kind:'chat',state:'unknown',details:'原会话等待核对'}];
  await p.readerFeature.options.openWorkChat(workB,()=>true);
  assert.equal(p.workController.currentWorkId,workB);assert.equal(p.threadWorkId,workB);
  assert.equal(p.activeThreadId,link.chatId);assert.equal(p.activeDraft.pending.message,'原会话等待核对');
  assert.ok(p.dockButton.classList.contains('dock__item--active'));
  assert.equal(p.sessionMemory.draft(workA,p.draftIdentity({id:'original-chat'}),'original-chat').text,'阅读前的草稿');
});

test('the SiYuan plugin settings command opens the owning full settings dialog',t=>{
 const {doc,load}=host(t),p=load(name);
 assert.equal(typeof p.openSetting,'function');p.openSetting();
 const dialog=doc.querySelector<HTMLElement>('.sac-settings-overlay');
 assert.equal(dialog?.dataset.hermesPlugin,name);
 assert.ok(dialog?.querySelector('[data-settings-action="hermes"]'));
 assert.ok(dialog?.querySelector('[data-settings-action="ekko"]'));
});

test('returning from Reader reopens the original dock after SiYuan has moved and closed it',async t=>{
 const {doc,load}=host(t),p=load(name);useDraft(p,workA,'original-chat');
 const moved=doc.createElement('div');moved.id='dockBottom';doc.body.append(moved);moved.append(p.dockButton);
 p.dockElement.hidden=true;p.dockButton.onclick=()=>{p.dockButton.classList.add('dock__item--active');p.dockElement.hidden=false};
 await p.readerFeature.options.openWorkChat(workA,()=>true);
 assert.equal(p.dockElement.hidden,false);assert.equal(p.activeThreadId,'original-chat');
 assert.equal(p.floatingPanel,undefined);
});

test('the original chat dock opens reading and scoped tasks in one click without replacing its draft',async t=>{
  const {load}=host(t),p=load(name),input=useDraft(p,workA,'original-chat');
  await p.workController.renderAll();
  assert.equal(p.dockElement.querySelector('[data-action="work-picker"]').hasAttribute('data-has-work'),true);
  const read:string[]=[],pages:unknown[]=[];
  p.readerFeature.openWork=async(id:string)=>{read.push(id);};
  p.openWorkPage=async(page:unknown)=>{pages.push(page);};
  const root=p.dockElement as HTMLElement;
  const readButton=root.querySelector<HTMLButtonElement>('[data-action="work-read"]');
  const tasks=root.querySelector<HTMLButtonElement>('[data-action="work-tasks"]');
  assert.ok(readButton && tasks);
  readButton.click(); tasks.click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(read,[workA]);
  assert.deepEqual(pages,[{kind:'detail',workId:workA,section:'tasks'}]);
  assert.equal(p.activeThreadId,'original-chat');assert.equal(input.value,'阅读前的草稿');
});

test('ordinary document chat can choose a destination Work for reading or tasks, without entering or linking the Work',async t=>{
  const {load}=host(t),p=load(name),root=p.dockElement as HTMLElement;
  await p.workController.renderAll();
  assert.equal(root.querySelector('[data-work-title]')?.textContent,'选择工作区');
  assert.equal(root.querySelector('[data-action="work-picker"]')?.hasAttribute('data-has-work'),false);
  const reads:string[]=[],pages:unknown[]=[];
  p.workStore.listWorks=async()=>[workA,workB];
  p.workService.readWork=async(id:string)=>({id,title:id===workA?'甲工作区':'乙工作区',goal:'',status:'active'});
  p.readerFeature.hasReadingProgress=async(id:string)=>id===workB;
  p.readerFeature.openWork=async(id:string)=>{reads.push(id);};
  p.openWorkPage=async(page:unknown)=>{pages.push(page);};
  p.workController.enterWork=async()=>assert.fail('reading navigated the original chat');
  p.workService.linkExternalDocument=async()=>assert.fail('reading linked a document');
  for(const action of ['read','tasks']){
    const button=root.querySelector<HTMLButtonElement>('[data-action="work-'+action+'"]');
    assert.ok(button);button.click();
    await new Promise(resolve=>setImmediate(resolve));
    const menu=root.querySelector<HTMLElement>('[data-work-quick-menu]')!;
    assert.equal(menu.hidden,false);
    const target=menu.querySelector<HTMLButtonElement>('[data-quick-action="'+action+'"][data-work-id="'+workB+'"]');
    assert.ok(target);target.click();await new Promise(resolve=>setImmediate(resolve));
    assert.equal(menu.hidden,true);
  }
  assert.deepEqual(reads,[workB]);assert.deepEqual(pages,[{kind:'detail',workId:workB,section:'tasks'}]);
  assert.equal(p.workController.currentWorkId,null);
});

test('a Work transition cannot open the stale Work and a Reader error leaves the dock usable',async t=>{
  const {load}=host(t),p=load(name),root=p.dockElement as HTMLElement;
  const field=useDraft(p,workA,'original-chat'),calls:string[]=[];
  const read=root.querySelector<HTMLButtonElement>('[data-action="work-read"]');
  assert.ok(read);
  p.readerFeature.openWork=async(id:string)=>{calls.push(id);throw Error('合成阅读失败');};
  p.workController.transition=1;read.click();await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,[]);assert.match(root.querySelector('[data-status]')!.textContent!,/切换/);
  p.workController.transition=0;read.click();await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,[workA]);assert.match(root.querySelector('[data-status]')!.textContent!,/合成阅读失败/);
  assert.equal(field.value,'阅读前的草稿');assert.equal(p.activeThreadId,'original-chat');
});

test('Reader returns to the scoped workspace, task list or material list from its matching entry',async t=>{
  const {load,doc}=host(t),p=load(name);useDraft(p,workA,'original-chat');
  const routes:unknown[]=[];p.openWorkPage=async(page:unknown)=>{routes.push(page);};
  for(const open of [p.readerFeature.options.openWorkDetail,p.readerFeature.options.openWorkTasks]){
    await open(workB,()=>false);await open(workB,()=>true);
  }
  const page=p.mountWorkPage(doc.createElement('main'),null);t.after(()=>page.dispose());
  let back:any;p.readerFeature.openWorkSource=async(_w:string,_d:string,origin:any)=>{back=origin;};
  await page.options.actions.openMaterial(workB,taskDoc,()=>true);
  await back.open(()=>false);await back.open(()=>true);
  assert.deepEqual(routes,[{kind:'detail',workId:workB},{kind:'detail',workId:workB,section:'tasks'},{kind:'detail',workId:workB,section:'documents'}]);
  assert.equal(p.activeThreadId,'original-chat');
});

test('a late Reader failure is not shown on the newer scoped task, Work or chat surface',async t=>{
  const {load}=host(t),p=load(name),root=p.dockElement as HTMLElement;
  useDraft(p,workA,'original-chat');
  const read=root.querySelector<HTMLButtonElement>('[data-action="work-read"]')!;
  const tasks=root.querySelector<HTMLButtonElement>('[data-action="work-tasks"]')!;
  const errors:string[]=[];
  p.setScopePreparationStatus=(_root:HTMLElement,message:string)=>{errors.push(message);};
  p.openWorkPage=async()=>{};
  for(const interrupt of [()=>tasks.click(),()=>{p.workController.workId=workB;},()=>{root.querySelector<HTMLElement>('.hwb-chat')!.dataset.surface='ekko';}]){
    let rejectOpen!:(error:Error)=>void;
    p.readerFeature.openWork=()=>new Promise<void>((_,reject)=>{rejectOpen=reject;});
    read.click();interrupt();rejectOpen(Error('旧请求失败'));
    await new Promise(resolve=>setImmediate(resolve));
  }
  assert.deepEqual(errors,[]);
});

test('a floating chat reveals the native destination and keeps its draft for the return trip',async t=>{
  const {load}=host(t),p=load(name);useDraft(p,workA,'original-chat');
  p.dockButton.remove();p.dockElement.hidden=true;
  p.workController.refreshFromEditor=async()=>{};
  const floating=p.showChatDock() as HTMLElement;
  const textarea=floating.querySelector<HTMLTextAreaElement>('[data-composer] textarea')!;
  textarea.value='浮窗未发草稿';
  textarea.dispatchEvent(new floating.ownerDocument.defaultView!.Event('input',{bubbles:true}));
  const destination=floating.querySelector<HTMLButtonElement>('[data-action="work-read"]')!;
  p.readerFeature.openWork=async()=>{throw Error('合成打开失败');};
  destination.click();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(floating.hidden,false);
  // The Custom tab may replace the previous editor while the same Work/chat remains selected.
  p.readerFeature.openWork=async()=>{p.currentDocumentId=()=>'';};p.openWorkPage=async()=>{};
  for(const control of [destination,floating.querySelector<HTMLButtonElement>('[data-action="work-tasks"]')!]){
    control.click();await new Promise(resolve=>setImmediate(resolve));
    assert.equal(floating.hidden,true);
    await p.readerFeature.options.openWorkChat(workA,()=>true);
    assert.equal(floating.hidden,false);
    assert.equal(p.floatingPanel,floating);
    assert.equal(textarea.value,'浮窗未发草稿');
  }
});

test('the Work chat control and the Reader return restore the Hermes surface when a room or document tool was visible',async t=>{
  const {load}=host(t),p=load(name),root=p.dockElement as HTMLElement;
  const input=useDraft(p,workA,'original-chat'),shell=root.querySelector<HTMLElement>('.hwb-chat')!;
  const chat=root.querySelector<HTMLButtonElement>('[data-action="work-chat"]');
  assert.ok(chat);
  for(const action of [()=>chat.click(),()=>p.readerFeature.options.openWorkChat(workA,()=>true)]){
    shell.dataset.surface='ekko';p.documentPanels.get(root).show('associations');
    await action();
    assert.equal(shell.dataset.surface,'chat');assert.equal(shell.dataset.dockView,'chat');
    assert.equal(p.activeThreadId,'original-chat');assert.equal(input.value,'阅读前的草稿');
  }
});

test('plugin settings open reading AI for a chosen Work and return from connection setup with the choice intact', async t => {
  const {load, doc, dom} = host(t);
  const plugin = load(name);
  const work = '20261130120000-aaaaaaa';
  const previous = doc.createElement('button');
  doc.body.append(previous);
  previous.focus();
  plugin.workStore.listWorksReadOnly = async () => [work];
  plugin.workHost.getAttrs = async () => ({'custom-ai-work-v0':'1'});
  plugin.workHost.getDocumentTitle = async () => '合成阅读计划';
  const forbidden = async () => assert.fail('changing screens must not capture an article or start a run');
  const feature = plugin.readerFeature;
  const reviewSettings = feature.reviews.generationSettings();
  feature.reviews.generationSettings = () => reviewSettings;
  for (const port of [feature.workMaps, reviewSettings]) {
    port.agents = async () => [];
    port.preferredAgent = async () => null;
    port.generate = forbidden;
  }
  reviewSettings.agentPreference = async () => ({agent:null,inherited:false});
  feature.reviews.generate = forbidden;
  plugin.openSetting();
  const entry = doc.querySelector<HTMLButtonElement>('[data-settings-action="reading-ai"]');
  assert.ok(entry, 'plugin-wide settings expose reading AI');
  entry.click();
  const panel = doc.querySelector<HTMLElement>('[data-reader-generation-settings]');
  assert.ok(panel);
  const workPicker = panel.querySelector<HTMLSelectElement>('[data-reader-generation-work]')!;
  const tick = () => new Promise(resolve => setTimeout(resolve, 10));
  await tick();
  assert.match(workPicker.textContent || '', /合成阅读计划/);
  workPicker.value = work;
  workPicker.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
  await tick();
  for (const kind of ['map','review']) assert.ok(panel.querySelector('[data-reader-generation-purpose="'+kind+'"]'));
  const connection = panel.querySelector<HTMLButtonElement>('[data-reader-generation-connection]')!;
  connection.click();
  const hermesPane = doc.querySelector<HTMLElement>('[data-settings-pane="hermes"]')!;
  assert.equal(hermesPane.hidden, false);
  doc.querySelector<HTMLButtonElement>('[data-settings-action="close"]')!.click();
  assert.equal(panel.isConnected, true);
  assert.equal(workPicker.value, work);
  assert.equal(doc.activeElement, connection);
  panel.querySelector<HTMLButtonElement>('[data-reader-generation-close]')!.click();
  assert.equal(doc.activeElement, previous);
});

test('older SiYuan keeps existing settings without the Reader-only generation entry', t => {
  const {load, doc, dom} = host(t);
  (dom.window as any).siyuan = {config:{system:{kernelVersion:'3.8.9'}}};
  const plugin = load(name);
  plugin.openSetting();
  assert.equal(doc.querySelector('[data-settings-action="reading-ai"]'), null);
  assert.ok(doc.querySelector('[data-settings-action="hermes"]'));
});
