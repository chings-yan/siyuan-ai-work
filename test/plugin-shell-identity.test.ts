import {loadDesktopModule} from './helpers/desktop-entry.ts';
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
  try {delete req.cache[req.resolve('../dist/index.js')]; Plugin = loadDesktopModule(new URL('../dist/index.js', import.meta.url), () => req('../dist/index.js')).default;}
  finally {(Module as any)._load = original;}
  const instances: any[] = [];
  t.after(async () => {try {await Promise.all(instances.filter(instance=>!instance.disposed).map(instance=>instance.onunload()));}finally{dom.window.close();}});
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
  assert.equal(first.dockConfig.config.title, '读 · 行 · 工作对话');
  first.onLayoutReady();
  assert.deepEqual(first.bars.map((bar:any) => [bar.id, bar.title]), [
    [undefined, '读 · 行 · 工作台首页'],
    ['siyuan-ai-collab-todos-toolbar', '读 · 行 · 任务'],
    ['siyuan-ai-collab-reader-toolbar', '读 · 行 · 书架'],
    ['siyuan-ai-collab-focus-toolbar', '番茄钟'],
  ], 'retain SiYuan’s implicit Work toolbar slot zero and register Reader once');
  for(const i of [1,2,3])assert.notEqual(first.bars[i].id,other.bars[i].id);
  assert.equal(first.commands[0].langKey, 'siyuan-ai-collab-open-reader');
  assert.notEqual(other.commands[0].langKey, first.commands[0].langKey);
  first.showChatDock();
  assert.ok(first.dockButton.classList.contains('dock__item--active'));
  assert.equal(other.dockButton.classList.contains('dock__item--active'), false);
});

test('菜单按键仅留给本插件的单选项，保留浏览器默认操作，卸载后释放', async t => {
  const {doc,dom,load}=host(t);
  const plugin=load(name);
  const root=doc.createElement('div');
  root.dataset.hermesPlugin=name;
  root.innerHTML='<select><option>进行中</option></select>';
  doc.body.append(root);
  const select=root.querySelector('select')!;
  const option=select.options[0];
  const reachesForm=(target:Element,key='Escape')=>{
    let received=false;
    const handler=()=>{received=true;};
    root.addEventListener('keydown',handler);
    const event=new dom.window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true});
    target.dispatchEvent(event);
    root.removeEventListener('keydown',handler);
    assert.equal(event.defaultPrevented,false);
    return received;
  };
  assert.equal(reachesForm(option),false);
  assert.equal(reachesForm(option,'Enter'),false);
  assert.equal(reachesForm(select),true,'收起后 Esc 交还给表单');
  select.multiple=true;assert.equal(reachesForm(option),true);select.multiple=false;
  select.size=4;assert.equal(reachesForm(option),true);select.removeAttribute('size');
  root.className='protyle';assert.equal(reachesForm(option),true);root.className='';
  root.dataset.hermesPlugin=localTest;assert.equal(reachesForm(option),true);
  root.dataset.hermesPlugin=name;
  await plugin.onunload();
  assert.equal(reachesForm(option),true);
});

test('chat broadcasts, global selectors, styles and floating panels belong to the originating installation', t => {
  const {doc, dom, load} = host(t);
  const first = load(name), other = load(localTest);
  const ownMenu = first.dockElement.querySelector('[data-action="associate-studio"]');
  const otherMenu = other.dockElement.querySelector('[data-action="associate-studio"]');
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
  assert.match(panels[0].querySelector('h2')!.textContent!, /读 · 行 设置/);
  assert.equal(dom.window.getComputedStyle(panels[0]).position, 'fixed');
  panels[0].querySelector<HTMLButtonElement>('[data-settings-action="close"]')!.click();
  assert.equal(panels[1].isConnected, true);
});

const workA='20261110000000-work001', workB='20261110000000-work002';
const taskDoc='20261126000000-taskdoc';
test('a known older host still opens ordinary documents and existing chat with the task integration retired',async t=>{
  const {dom,load}=host(t);
  (dom.window as any).siyuan={config:{system:{kernelVersion:'3.8.9'}}};
  const p=load(name),page=p.mountWorkPage(dom.window.document.createElement('main'),null);t.after(()=>page.dispose());
  assert.equal(page.options.actions.openReader,undefined);assert.equal(page.options.actions.openMaterial,undefined);
  assert.equal(page.options.actions.openTaskDocument,undefined);
  const opened:string[]=[];p.workController.openWorkDocument=async(_work:string,id:string)=>{opened.push(id);};
  await page.options.actions.openDocument(workA,taskDoc);
  assert.deepEqual(opened,[taskDoc]);assert.ok(p.dockElement.querySelector('[data-thread-selector]'));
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
 assert.equal(dialog?.querySelector('[data-settings-action="agents"]')?.textContent,'模型与连接');
 assert.equal(dialog?.querySelector('[data-settings-action="ekko"]'),null);
});

test('returning from Reader reopens the original dock after SiYuan has moved and closed it',async t=>{
 const {doc,load}=host(t),p=load(name);useDraft(p,workA,'original-chat');
 const moved=doc.createElement('div');moved.id='dockBottom';doc.body.append(moved);moved.append(p.dockButton);
 p.dockElement.hidden=true;p.dockButton.onclick=()=>{p.dockButton.classList.add('dock__item--active');p.dockElement.hidden=false};
 await p.readerFeature.options.openWorkChat(workA,()=>true);
 assert.equal(p.dockElement.hidden,false);assert.equal(p.activeThreadId,'original-chat');
 assert.equal(p.floatingPanel,undefined);
});

test('the original chat dock opens reading directly with its draft intact',async t=>{
  const {load}=host(t),p=load(name),input=useDraft(p,workA,'original-chat');
  await p.workController.renderAll();
  assert.equal(p.dockElement.querySelector('[data-action="work-picker"]').hasAttribute('data-has-work'),true);
  const read:string[]=[],pages:unknown[]=[];
  p.readerFeature.openWork=async(id:string)=>{read.push(id);};
  p.openWorkPage=async(page:unknown)=>{pages.push(page);};
  const root=p.dockElement as HTMLElement;
  const readButton=root.querySelector<HTMLButtonElement>('[data-action="work-read"]');
  const tasks=root.querySelector<HTMLButtonElement>('[data-action="work-tasks"]');
  assert.ok(readButton);assert.equal(tasks,null);
  readButton.click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(read,[workA]);
  assert.deepEqual(pages,[]);
  assert.equal(p.activeThreadId,'original-chat');assert.equal(input.value,'阅读前的草稿');
});

test('ordinary document chat can choose a destination Work for reading, without entering or linking the Work',async t=>{
  const {load}=host(t),p=load(name),root=p.dockElement as HTMLElement;
  await p.workController.renderAll();
  assert.equal(root.querySelector('[data-work-title]')?.textContent,'选择项目');
  assert.equal(root.querySelector('[data-action="work-picker"]')?.hasAttribute('data-has-work'),false);
  const reads:string[]=[],pages:unknown[]=[];
  p.workStore.listWorks=async()=>[workA,workB];
  p.workService.readWork=async(id:string)=>({id,title:id===workA?'甲工作区':'乙工作区',goal:'',status:'active'});
  p.readerFeature.hasReadingProgress=async(id:string)=>id===workB;
  p.readerFeature.openWork=async(id:string)=>{reads.push(id);};
  p.openWorkPage=async(page:unknown)=>{pages.push(page);};
  p.workController.enterWork=async()=>assert.fail('reading navigated the original chat');
  p.workService.linkExternalDocument=async()=>assert.fail('reading linked a document');
  const read=root.querySelector<HTMLButtonElement>('[data-action="work-read"]');
  assert.ok(read);read.click();await new Promise(resolve=>setImmediate(resolve));
  const menu=root.querySelector<HTMLElement>('[data-work-quick-menu]')!;
  assert.equal(menu.hidden,false);assert.equal(menu.querySelector('[data-quick-action="tasks"]'),null);
  const target=menu.querySelector<HTMLButtonElement>('[data-quick-action="read"][data-work-id="'+workB+'"]');
  assert.ok(target);target.click();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(menu.hidden,true);assert.deepEqual(reads,[workB]);assert.deepEqual(pages,[]);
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

test('Reader returns to the scoped workspace or material list from its matching entry',async t=>{
  const {load,doc}=host(t),p=load(name);useDraft(p,workA,'original-chat');
  const routes:unknown[]=[];p.openWorkPage=async(page:unknown)=>{routes.push(page);};
  assert.equal(p.readerFeature.options.openWorkTasks,undefined);
  const detail=p.readerFeature.options.openWorkDetail;
  await detail(workB,()=>false);await detail(workB,()=>true);
  const page=p.mountWorkPage(doc.createElement('main'),null);t.after(()=>page.dispose());
  let back:any;p.readerFeature.openWorkSource=async(_w:string,_d:string,origin:any)=>{back=origin;};
  await page.options.actions.openMaterial(workB,taskDoc,()=>true);
  await back.open(()=>false);await back.open(()=>true);
  assert.deepEqual(routes,[{kind:'detail',workId:workB},{kind:'detail',workId:workB,section:'documents'}]);
  assert.equal(p.activeThreadId,'original-chat');
});

test('a late Reader failure does not overwrite a newer Work or chat surface',async t=>{
  const {load}=host(t),p=load(name),root=p.dockElement as HTMLElement;
  useDraft(p,workA,'original-chat');
  const read=root.querySelector<HTMLButtonElement>('[data-action="work-read"]')!;
  const chat=root.querySelector<HTMLButtonElement>('[data-action="work-chat"]')!;
  const errors:string[]=[];
  p.setScopePreparationStatus=(_root:HTMLElement,message:string)=>{errors.push(message);};
  p.openWorkPage=async()=>{};
  for(const interrupt of [()=>chat.click(),()=>{p.workController.workId=workB;},()=>{root.querySelector<HTMLElement>('.hwb-chat')!.dataset.surface='ekko';}]){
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
  assert.equal(floating.querySelector('[data-action="work-tasks"]'),null);
  destination.click();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(floating.hidden,true);
  await p.readerFeature.options.openWorkChat(workA,()=>true);
  assert.equal(floating.hidden,false);
  assert.equal(p.floatingPanel,floating);
  assert.equal(textarea.value,'浮窗未发草稿');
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
  const entry = doc.querySelector<HTMLButtonElement>('nav [data-settings-action="agents"]');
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
  assert.equal(panel.querySelectorAll('[data-reader-generation-choice]').length,1);
  assert.equal(panel.querySelector('[data-reader-generation-purpose]'),null);
  assert.ok(panel.querySelector('[data-reader-generation-source="api"]'));
  assert.doesNotMatch(panel.textContent || '',/内置生成规则/);
  assert.ok(panel.querySelector('.dx-trigger'));
  doc.querySelector<HTMLButtonElement>('[data-model-tab=manage]')!.click();
  doc.querySelector<HTMLButtonElement>('[data-model-connections] [data-settings-action=hermes]')!.click();
  const hermesPane=doc.querySelector<HTMLElement>('[data-settings-pane=hermes]')!;
  assert.equal(hermesPane.hidden,false);
  hermesPane.querySelector<HTMLButtonElement>('[data-settings-action=agents]')!.click();
  doc.querySelector<HTMLButtonElement>('[data-model-tab=choose]')!.click();
  assert.equal(panel.isConnected,true);
  assert.equal(workPicker.value,work);
  doc.querySelector<HTMLButtonElement>('[data-settings-action="close"]')!.click();
  assert.equal(panel.isConnected,false);
  assert.equal(doc.activeElement, previous);
});

test('older SiYuan keeps existing settings without the Reader-only generation entry', t => {
  const {load, doc, dom} = host(t);
  (dom.window as any).siyuan = {config:{system:{kernelVersion:'3.8.9'}}};
  const plugin = load(name);
  plugin.openSetting();
  assert.equal(doc.querySelector('[data-settings-action="reading-ai"]'), null);
  doc.querySelector<HTMLButtonElement>('nav [data-settings-action=agents]')!.click();
  assert.equal(doc.querySelector('[data-reader-generation-settings]'), null);
  doc.querySelector<HTMLButtonElement>('[data-model-tab=manage]')!.click();
  assert.ok(doc.querySelector('[data-settings-action=hermes]'));
});

test('shipping Workbench opens documents and chat with the external task module detached', async t=>{
  const {doc,dom,load}=host(t), plugin=load(localTest);
  const shell=plugin.dockElement as HTMLElement, work=plugin.mountWorkPage(doc.createElement('main'),null);
  t.after(()=>work.dispose());
  const taskControls=['[data-action="work-tasks"]','[data-action="selection-task-draft"]',
    '[data-action="read-task-document"]','[data-work-action="recent-tasks"]','[data-doc-section="tasks"]'];
  for(const selector of taskControls)assert.equal(shell.querySelector(selector),null,selector);
  assert.ok(shell.querySelector('[data-action="work-read"]'));
  assert.ok(shell.querySelector('[data-action="work-chat"]'));
  assert.equal(plugin.readerFeature.options.openWorkTasks,undefined);
  assert.equal(work.options.actions.openTaskDocument,undefined);
  assert.equal(work.options.actions.createTask,undefined);
  assert.equal(work.options.actions.linkTask,undefined);
  const externalReads:string[]=[];
  plugin.workStore.listTasks=async()=>{externalReads.push('relations');return [{taskId:'old',connectionId:'siyuan-native-local'}];};
  plugin.taskReader.getTask=async()=>{externalReads.push('external');return {kind:'missing'};};
  plugin.workService.readWork=async()=>({id:workA,title:'合成工作区',status:'active'});
  const updates:unknown[]=[];plugin.workService.setStatus=async(id:string,status:string)=>{updates.push([id,status]);};
  dom.window.confirm=()=>assert.fail('项目状态不弹出系统确认');
  assert.equal(await work.options.actions.setStatus(workA,'completed','active',()=>true),true);
  assert.deepEqual(updates,[[workA,'completed']]);assert.deepEqual(externalReads,[]);
});

test('installed Workbench opens the focus timer from its normal Work route and persists under its own storage', async t => {
  const {doc, load} = host(t);
  Object.defineProperty(doc, 'visibilityState', {configurable: true, value: 'visible'});
  const plugin = load(localTest);
  const workId = '20261203101010-focus01';
  const values = new Map<string, unknown>();
  const keys: string[] = [];
  plugin.workflowStorage.loadData = async (key: string) => structuredClone(values.get(key));
  plugin.workflowStorage.saveData = async (key: string, value: unknown) => {
    keys.push(key);
    values.set(key, structuredClone(value));
  };
  plugin.workStore.listWorksReadOnly = async (storage: unknown) => {
    assert.equal(storage, plugin.workflowStorage);
    return [workId];
  };
  const record = {id: workId, title: '合成专注工作区', goal: '', status: 'active'};
  plugin.workHost.getAttrs = async (id: string) => id === workId ? {'custom-ai-work-v0': '1'} : {};
  const row = {id: workId, record: {value: record}, resume: {value: null}, documents: {value: []},
    chats: {value: []}, rooms: {value: []}, tasks: {value: []}};
  plugin.workCatalog.load = async () => ({works: [row], continueWorks: [], recentTasks: {kind: 'found', value: []}});
  const root = doc.createElement('main');
  doc.body.append(root);
  const page = plugin.mountWorkPage(root, null);
  t.after(() => page.dispose());
  await page.refresh();
  assert.ok(root.querySelector('[data-focus-total]'), 'home has the installed timer summary');
  assert.equal(root.querySelector('[data-page-task-results]'), null);
  page.show({kind: 'detail', workId, section: 'documents'});
  await page.refresh();
  const start = root.querySelector<HTMLButtonElement>('[data-focus-action="start"]');
  assert.ok(start, 'the material workspace offers its own timer');
  start.click();
  for (let attempt = 0; attempt < 100 && !keys.length; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.deepEqual(keys, ['work-focus-v1']);
  page.show({kind: 'home'});
  await page.refresh();
  assert.ok(root.querySelector('[data-focus-total]'));
});

test('the first dock pointer keeps the correct Reader split after the native window loses focus',t=>{
  const {doc,load,dom}=host(t),p=load(name);
  p.dockConfig.destroy.call({element:p.dockElement});
  function split(id:string,active:boolean){
    const wnd=doc.createElement('div');
    wnd.dataset.type='wnd';
    if(active)wnd.className='layout__wnd--active';
    wnd.innerHTML='<div class="layout-tab-bar"><b data-id="'+id+'" class="item--focus"></b></div>'+
      '<div class="layout-tab-container"><section class="hermes-reader" data-id="'+id+'"></section></div>';
    doc.body.append(wnd);
    const panel=wnd.querySelector('section')!;
    const slot=p.sidebars.register(panel,id);
    const pane=doc.createElement('aside');panel.append(pane);
    slot.publish({workId:id,sourceId:'source-'+id,title:id,chooseWork(){},place:(host:HTMLElement|null)=>(host??panel).append(pane)});
    return {wnd,slot,pane};
  }
  const first=split('A',false),second=split('B',true);
  p.dockButton.dispatchEvent(new dom.window.Event('pointerdown',{bubbles:true}));
  second.wnd.classList.remove('layout__wnd--active');
  p.dockConfig.init.call({element:p.dockElement});
  assert.ok(p.dockElement.contains(second.pane));
  assert.ok(!p.dockElement.contains(first.pane));
  assert.equal(p.dockElement.querySelector('[data-composer]'),null);
  first.pane.click();
  assert.ok(p.dockElement.contains(first.pane));
  assert.ok(second.wnd.contains(second.pane));
  p.dockConfig.destroy.call({element:p.dockElement});
  assert.ok(first.wnd.contains(first.pane));
  first.slot.dispose();second.slot.dispose();
});

test('only dual-access Work records are mirrored in SiYuan after a checked write', async t => {
  const {load}=host(t);
  const plugin=load(localTest);
  const files=new Map<string,string>();
  plugin.workflowStorage.request=async (url:string,init:RequestInit)=>{
    if(url==='/api/file/putFile'){
      const body=init.body as FormData;
      files.set(String(body.get('path')),await (body.get('file') as Blob).text());
      return Response.json({code:0});
    }
    assert.equal(url,'/api/file/getFile');
    const key=JSON.parse(String(init.body)).path;
    return files.has(key)?new Response(files.get(key)):Response.json({code:404},{status:202});
  };
  plugin.data={settings:{theme:'same'}};
  const keys=['reader-work-v1-example','reader-pdf-ocr-v1-page','reader-guide-v1-fixture','model-chat-v1-work-example','native-todos-v1','answer-adoption-v1-test'];
  for(const key of keys){
    const entry={body:key.repeat(600)};
    await plugin.workflowStorage.saveData(key,entry);
    assert.deepEqual(await plugin.workflowStorage.loadData(key),entry);
  }
  assert.deepEqual(Object.keys(plugin.data),['settings']);
  for(const key of ['work-formal-v2','work-pending-v1']){
    const record={schema:1,items:['original']};
    await plugin.workflowStorage.saveData(key,record);
    record.items.length=0;
    assert.deepEqual(plugin.data[key].items,['original']);
    plugin.data[key].items.push('changed');
    assert.deepEqual((await plugin.workflowStorage.loadData(key)).items,['original']);
  }
  assert.equal(plugin.data.settings.theme,'same');
});

test('任务顶栏和侧栏直达内置任务，保留收集箱，会话与编辑中的草稿不变',async t=>{
  const {load}=host(t),p=load(name);
  p.onLayoutReady();
  const toolbar=p.bars.filter((item:any)=>item.id===name+'-todos-toolbar');
  assert.equal(toolbar.length,1);
  assert.ok(p.svg.includes('id="'+toolbar[0].icon+'"'));
  const dock=p.dockElement as HTMLElement;
  const tasks=dock.querySelector<HTMLButtonElement>('.sac-header-primary [data-action=quick-todos]')!;
  assert.ok(tasks);
  assert.equal(tasks.closest('[hidden]'),null);
  const opened:any[]=[];
  p.openTodos=(s:any={})=>opened.push(s);
  p.openWorkPage=()=>assert.fail('打开任务不应切换项目');
  toolbar[0].callback();tasks.click();
  assert.deepEqual(opened,[{view:'all'},{view:'all'}]);
  const input=useDraft(p,workA,'artist');
  tasks.click();
  assert.deepEqual(opened.pop(),{workId:workA});
  assert.equal(p.activeThreadId,'artist');assert.equal(input.value,'阅读前的草稿');
  dock.querySelector<HTMLButtonElement>('[data-action=todo-inbox]')!.click();
  assert.deepEqual(opened.pop(),{});
  const group={name:'组甲',works:new Map([[workA,'甲']])};
  p.workTab.calendarSelection=()=>({planning:true,day:'2028-02-29',group,category:''});
  toolbar[0].callback();
  assert.deepEqual(opened.pop(),{view:'all',group,category:''});
  p.toggleFloatingPanel();
  p.floatingPanel.querySelector('[data-action=quick-todos]').click();
  assert.deepEqual(opened.pop(),{workId:workA});
  // Opening a Work detail tab does not change the chat or its draft.
  dock.ownerDocument.body.insertAdjacentHTML('beforeend','<div data-type="wnd"><div class="layout-tab-bar"><span class="item--focus" data-id="work"></span></div><div class="layout-tab-container"><section data-id="work"></section></div></div>');
  const panel=dock.ownerDocument.querySelector<HTMLElement>('section[data-id=work]')!;
  tasks.click();
  assert.deepEqual(opened.pop(),{view:'all',group,category:''});
  p.workTab.calendarSelection=()=>undefined;
  p.workTab.workIdForPanel=(el:HTMLElement)=>el===panel?workB:null;
  tasks.click();
  assert.deepEqual(opened.pop(),{workId:workB});
  assert.equal(p.workController.currentWorkId,workA);
  assert.equal(input.value,'阅读前的草稿');
  panel.hidden=true;
  tasks.click();
  assert.deepEqual(opened.pop(),{workId:workA});
});
