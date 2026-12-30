import {loadDesktopModule} from './helpers/desktop-entry.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createRequire } from 'node:module';
import Module from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { WorkNativeTab } from '../src/work/native-tab.ts';

test('a live 0.3.29 Work survives a same-ID upgrade with its tab, focus listener and public storage owner',async()=>{
  const dom=new JSDOM('<body><main><div class="sac-work-page"><div class="sac-page-inner"><header class="sac-page-header">AI Work</header></div></div></main></body>');
  const element=dom.window.document.querySelector('main')!;
  const tab:any={panelElement:element,icon:'iconSiyuanAICollab'};
  const old=tab.model={type:'siyuan-ai-collabai-work-home',data:undefined,element,tab,init(){},destroy(){}};
  const foreignTab:any={panelElement:dom.window.document.createElement('main'),icon:'iconSiyuanAICollab'};
  const foreign=foreignTab.model={type:'siyuan-hermes-workbenchai-work-home',element:foreignTab.panelElement,tab:foreignTab};
  const unknownTab:any={panelElement:dom.window.document.createElement('main'),icon:'iconBook'};
  const unknown=unknownTab.model={type:old.type,element:unknownTab.panelElement,tab:unknownTab};
  Object.defineProperty(unknown,'data',{get(){throw Error('unexpected access to unknown saved data');}});
  let focusCount=0,mounts=0,disposals=0,opens=0;
  element.addEventListener('click',()=>focusCount++);
  const plugin:any={name:'siyuan-ai-collab',app:{},models:{},addTab(options:any){
    return this.models[this.name+options.type]=()=>{throw Error('a live upgrade must reuse its native Custom');};
  },getOpenedTab(){return {'ai-work-home':[old,unknown], 'siyuan-hermes-workbenchai-work-home':[foreign]};}};
  const replacement=new WorkNativeTab(plugin,async options=>{
    opens++;assert.equal(options.custom?.id,tab.model.type);
    assert.deepEqual(options.custom?.data,tab.model.data);
    return tab;
  },root=>{
    mounts++;root.textContent='current Work';
    return {show(){},setContext(){},refresh(){},dispose(){disposals++;}} as any;
  });
  try {
    assert.equal(tab.model,old);
    assert.equal(element.textContent,'current Work','the new instance must take over the real, already open 0.3.29 tab');
    assert.equal(old.type,':hermes-work:v1:siyuan-ai-collab');
    await replacement.open({kind:'home'},null);
    assert.equal(mounts,1);assert.equal(opens,1);
    element.click();assert.equal(focusCount,1);
    assert.equal(foreign.type,'siyuan-hermes-workbenchai-work-home');
    assert.equal(unknown.type,'siyuan-ai-collabai-work-home');
    old.destroy();assert.equal(disposals,1);
  } finally {replacement.dispose();dom.window.close();}
});

test('opening Work reuses a lazy 0.3.29 layout tab through the host and can recover when the host declines it',async()=>{
  for(const hostAccepts of [true,false]){
    const dom=new JSDOM('<body><main></main></body>');
    const doc=dom.window.document,legacy='siyuan-ai-collabai-work-home',stable=':hermes-work:v1:siyuan-ai-collab';
    const head=doc.createElement('li');head.setAttribute('data-initdata','untouched-by-plugin');
    const saved:any={headElement:head,panelElement:doc.querySelector('main'),icon:'iconSiyuanAICollab'};
    const ids:string[]=[];let mounts=0;
    const plugin:any={name:'siyuan-ai-collab',app:{},models:{},addTab(options:any){
      return this.models[this.name+options.type]=({tab,data}:any)=>{
        const model={...options,element:tab.panelElement,tab,data};
        model.init();return model;
      };
    }};
    const work=new WorkNativeTab(plugin,async({custom}:any)=>{
      ids.push(custom.id);
      if(custom.id===legacy&&!hostAccepts)return saved;
      const tab=custom.id===legacy?saved:{panelElement:doc.createElement('aside')};
      tab.model=plugin.models[custom.id]({tab,data:custom.data});return tab;
    },()=>{mounts++;return {show(){},refresh(){},setContext(){},dispose(){}} as any;},type=>type===legacy?[saved]:[]);
    try{
      await work.open({kind:'home'},null);
      assert.deepEqual(ids,hostAccepts?[legacy]:[legacy,stable]);
      assert.equal(mounts,1);
      assert.equal(saved.model?.type,hostAccepts?stable:undefined);
      assert.equal(head.getAttribute('data-initdata'),'untouched-by-plugin');
    }finally{work.dispose();dom.window.close();}
  }
});

test('plugin registers native Home during onload; topbar and Work picker share tab without touching chat', async () => {
  const dom=new JSDOM('<!doctype html><html><body><main id="page"></main><div class="protyle"><input class="protyle-title__input" value="实际文档"></div><textarea id="draft">保留草稿</textarea></body></html>');
  Object.assign(globalThis,{document:dom.window.document,window:dom.window,MutationObserver:dom.window.MutationObserver});
  const opened:any[]=[];let registration:any;let topbar:any;let mounts=0;
  const originalLoad=(Module as any)._load;
  (Module as any)._load=function(request:string,parent:any,isMain:boolean){if(request==='siyuan')return {Plugin:class{},getAllEditor:()=>[],openTab:async(options:any)=>{opened.push(options);if(options.custom&&mounts++===0)registration.init.call({element:dom.window.document.querySelector('#page')});return {};}};return originalLoad.call(this,request,parent,isMain);};
  const require=createRequire(import.meta.url);delete require.cache[require.resolve('../dist/index.js')];
  let PluginClass:any;try{PluginClass=loadDesktopModule(new URL('../dist/index.js', import.meta.url), () => require('../dist/index.js')).default;}finally{(Module as any)._load=originalLoad;}
  const manifest = JSON.parse(readFileSync(new URL('../plugin.json', import.meta.url), 'utf8'));
  const plugin:any=new PluginClass();plugin.name=manifest.name;plugin.app={};plugin.models={};
  const commands=new Map<string,any>();
  plugin.addCommand=(cmd:any)=>commands.set(cmd.langKey,cmd);
  plugin.addIcons=()=>{};plugin.addTab=(options:any)=>{registration=options;};plugin.addDock=()=>({});plugin.addTopBar=(options:any)=>{if(options.title.endsWith(' · 工作台首页'))topbar=options;return dom.window.document.createElement('button');};plugin.loadData=async()=>undefined;plugin.eventBus={on:()=>{},off:()=>{}};
  plugin.workController.refreshFromEditor=async()=>{};
  plugin.currentEditor=()=>({protyle:{element:dom.window.document.querySelector('.protyle'),block:{rootID:'20260929120000-aaaaaaa'}}});
  plugin.onload();
  try {
    assert.ok(registration,'onload must synchronously register the native tab');
    assert.equal(opened.length,0,'startup must not open Home');
    plugin.workCatalog.load=async()=>({works:[],continueWorks:[],recentTasks:{kind:'found',value:[]}});
    plugin.onLayoutReady();
    assert.equal(topbar.title, manifest.displayName.default+' · 工作台首页');
    assert.equal(commands.get(manifest.name+'-todos').langText,'任务 · '+manifest.displayName.default);
    commands.get(manifest.name+'-quick-actions').callback();
    const shortcuts=dom.window.document.querySelector('dialog[aria-label="快捷操作与 AI 任务"]')!;
    const input=shortcuts.querySelector('input')!;
    assert.equal(shortcuts.querySelector('[data-prefix="+"]')?.textContent,'+任务');
    for(const [legacy,label] of [['今日待办','今天的任务'],['待办收集箱','收集箱'],['管理工作区','项目列表'],['工作区','项目列表'],['管理项目','项目列表'],['切换工作区','切换项目'],['连接设置','Hermes 连接'],
      ['阅读首页','选择阅读项目'],['选择阅读资料','选择阅读项目'],['Hermes 连接设置','Hermes 连接'],['AI任务','AI 任务'],
      ['工作列表','项目列表'],['专注计时','番茄钟'],['Hermes 房间','管理 Hermes 群聊'],['打开群聊','管理 Hermes 群聊'],
      ['关联已有会话','关联 Hermes 对话或群聊']]){
      input.value=legacy;input.dispatchEvent(new dom.window.Event('input'));
      const current=shortcuts.querySelector('[data-current]')?.textContent;
      assert.ok(current,legacy);
      assert.ok(current.includes(label),current);
      assert.ok(!current.includes(legacy),current);
    }
    shortcuts.querySelector<HTMLButtonElement>('[data-close]')!.click();
    const savedTab=plugin.workTab,openTodos=plugin.openTodos;
    const group={name:'阅读',works:new Map([['work','读书会']])},seeds:unknown[]=[];
    try {
      plugin.workTab={calendarSelection:()=>({group,category:'访谈'}),focusScene:()=>true};
      plugin.openTodos=(seed:unknown)=>seeds.push(seed);
      for(const label of ['今天的任务','未来任务','收集箱']){
        commands.get(manifest.name+'-quick-actions').callback();
        const panel=dom.window.document.querySelector('dialog[aria-label="快捷操作与 AI 任务"]')!;
        const query=panel.querySelector('input')!;
        query.value=label;query.dispatchEvent(new dom.window.Event('input'));
        panel.querySelector<HTMLElement>('[data-current] [data-main]')!.click();
        await new Promise(resolve=>setTimeout(resolve,0));
      }
      assert.deepEqual(seeds,[{view:'today',group,category:'访谈'},{view:'later',group,category:'访谈'},undefined]);
    }finally{plugin.workTab=savedTab;plugin.openTodos=openTodos;}
    topbar.callback();await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(opened[0].custom.id,':hermes-work:v1:'+manifest.name);
    assert.deepEqual(opened[0].custom.data,{});
    assert.equal(dom.window.document.querySelector('.sac-page-context'),null,'captured identifiers belong in explicit creation or association, not a permanent Home banner');
    plugin.workHost.listNotebooks=async()=>[{id:'20260929120001-aaaaaaa',name:'工作本'}];
    plugin.workHost.getDocumentNotebook=async()=>'20260929120001-aaaaaaa';
    plugin.workHost.getDocumentTitle=async()=>'冻结的原生文档';
    plugin.taskReader.listRecent=async()=>({kind:'unavailable',reason:'任务离线'});
    dom.window.document.querySelector<HTMLButtonElement>('[data-page-action="create"]')!.click();await new Promise(resolve=>setTimeout(resolve,10));
    const mode=dom.window.document.querySelector<HTMLSelectElement>('[name="mode"]')!;
    assert.equal(mode.value,'blank');mode.value='current';mode.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
    assert.match(dom.window.document.querySelector('[aria-label="新建项目"]')!.textContent||'',/冻结的原生文档/);
    assert.match(dom.window.document.querySelector('[aria-label="新建项目"]')!.textContent||'',/20260929120000-aaaaaaa/);
    await plugin.workController.beginCreate('20260929120002-aaaaaaa');
    assert.equal(dom.window.document.querySelectorAll('[aria-label="新建项目"]').length,1);
    assert.match(dom.window.document.querySelector('[aria-label="新建项目"]')!.textContent||'',/20260929120000-aaaaaaa/,'an open form must not silently retarget from another entry');
    dom.window.document.querySelector<HTMLButtonElement>('[data-create-action="close"]')!.click();
    await plugin.workController.beginCreate('20260929120002-aaaaaaa');
    assert.match(dom.window.document.querySelector('[aria-label="新建项目"]')!.textContent||'',/20260929120002-aaaaaaa/);
    dom.window.document.querySelector<HTMLButtonElement>('[data-create-action="close"]')!.click();
    await plugin.openWorkPage({kind:'list'});
    assert.equal(opened[1].custom.id,opened[0].custom.id);assert.equal(mounts,2);
    assert.equal(dom.window.document.querySelector<HTMLTextAreaElement>('#draft')!.value,'保留草稿');
    assert.deepEqual([...dom.window.document.querySelectorAll('#page [data-work-page=home] h2')].map(el=>el.textContent),['继续阅读','日历','最近项目','任务']);
    assert.equal(dom.window.document.querySelector('#page [data-page-action=list],#page [data-page-action=filtered-list]'),null);
    assert.equal(plugin.currentDocumentId(),'20260929120000-aaaaaaa');
    const realController=plugin.workController;
    let entered=0,associated=0;
    plugin.workController={currentWorkId:'another-work',enterWork:async()=>{entered++;},flushResume:async()=>{},detach:()=>{}};
    plugin.showChatDock=()=>dom.window.document.body;
    plugin.associateStudio=async(_root:any,id:string,current:()=>boolean)=>{associated++;assert.equal(id,'target-work');assert.equal(current(),true);};
    plugin.workCatalog.load=async()=>({works:[{id:'target-work',record:{value:{id:'target-work',title:'所选 Work',goal:'目标',status:'active'}},documents:{value:[]},tasks:{value:[]},chats:{value:[]},rooms:{value:[]},resume:{value:null}}],continueWorks:[],recentTasks:{kind:'found',value:[]}});
    await plugin.openWorkPage({kind:'detail',workId:'target-work',section:'sessions'});await new Promise(resolve=>setTimeout(resolve,10));
    dom.window.document.querySelector<HTMLButtonElement>('[data-page-action="associate-chat"]')!.click();await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(entered,0,'association from another Work detail cannot silently switch the active Work');
    assert.equal(associated,1,'association explicitly targets the displayed Work without navigation');

    plugin.workController=realController;
    let writes=0;
    plugin.workService.linkExternalDocument=async()=>{writes++;};
    plugin.currentEditor=()=>({protyle:{element:dom.window.document.querySelector('.protyle'),block:{rootID:'20260929120003-aaaaaaa'}}});
    const page=plugin.mountWorkPage(dom.window.document.querySelector('#page'),{documentId:'20260929120000-aaaaaaa',title:'旧文档',focusBlockId:null});
    await page.refresh();
    dom.window.document.querySelector<HTMLButtonElement>('[data-page-action="link-list"]')!.click();
    dom.window.document.querySelector<HTMLButtonElement>('[data-work-card] [data-page-action="link"]')!.click();
    await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(writes,0,'stale Home context must not link the previous document after editor navigation');
    assert.match(dom.window.document.querySelector('#page')!.textContent||'',/当前编辑器已切换文档/);
    page.dispose();
  } finally {await plugin.onunload();dom.window.close();}
});

test('旧的任务名称只用于快捷搜索和旧数据兼容，不出现在新入口中',()=>{
  const root=new URL('../src/',import.meta.url);
  const unexpected:string[]=[];
  for (const file of readdirSync(root,{recursive:true,encoding:'utf8'})){
    if(!file.endsWith('.ts'))continue;
    const path=file.replaceAll('\\','/');
    let source=readFileSync(new URL(path,root),'utf8');
    // Only the search-keyword argument, never the command label or hint.
    if(path==='index.ts')source=source.replace(/,'(?:收集箱 选中文字添加待办|全部待办 任务管理|待办收集箱|今日待办 今日任务|未来待办 待办计划|管理项目 我的项目 全部项目 工作列表)'\);/g,');');
    if(path==='todos/types.ts')source=source.replace("title==='待办收集箱'",'');
    if(path==='todos/daily.ts')source=source.replace(/status===prefix\+'(?:没有到期或逾期的待办。|待办已变化，未转发。)'/g,'');
    if(path==='work/action-center.ts')source=source.replace("term.replaceAll('工作区',projectLabel)",'');
    // Project cards use 待办 for the remaining unfinished group, never as a destination.
    if(path==='work/project-tasks.ts')source=source.replace(/再显示 20 项待办| 项待办|收起待办/g,'');
    const found=source.match(/待办|任务任务|新增日程|新建日程|编辑日程|工作区|项目设置|我的项目|管理项目(?!任务)|原助手的 Bridge/g);
    if(found)unexpected.push(path+' '+found.join('、'));
  }
  assert.deepEqual(unexpected,[]);
});
