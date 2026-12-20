import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { ReaderFeature, type ReaderCustom, type ReaderFeatureOptions } from '../src/reader/feature.ts';
import type { ReaderLibraryPort, ReaderWorkspace } from '../src/reader/contracts.ts';

const pluginName='siyuan-ai-collab';
const localTestName='siyuan-hermes-workbench';
const legacyId='siyuan-ai-collabhermes-reader-v1';
const workspaceId='20261115090000-work001';
type TabData={workspaceId:string|null};
type SavedTab={instance:'Custom';customModelType:string;customModelData:TabData};
interface HostTab {panelElement:HTMLElement;headElement:HTMLElement;model?:HostCustom;updateTitle(title:string):void}
interface HostCustom extends ReaderCustom {
  type:string;tab:HostTab;
  init(this:HostCustom):void;
  beforeDestroy?(this:HostCustom):void;
  destroy?(this:HostCustom):void;
  resize?(this:HostCustom):void;
  update?(this:HostCustom):void;
}
type Registration={type:string}&Pick<HostCustom,'init'|'beforeDestroy'|'destroy'|'resize'|'update'>;
type Factory=(options:{tab:HostTab;data:TabData})=>HostCustom;
interface HostPlugin {name:string;models:Record<string,Factory>}
const tick=async()=>{for(let i=0;i<8;i++)await new Promise<void>(resolve=>setImmediate(resolve));};

function host(installedNames:string[]=[pluginName,'siyuan-ai','siyuan-ai-collabhermes'],disabledNames:string[]=['siyuan-ai-collabhermes'],runtimeName=pluginName) {
  const dom=new JSDOM('<!doctype html><html><head></head><body></body></html>');
  const doc=dom.window.document,owners=new WeakMap<HostTab,string>();
  const app:{plugins:HostPlugin[]}={plugins:[]},tabs:HostTab[]=[],opens:string[]=[],registrations:Registration[]=[];
  const factoryCalls=new Map<string,number>(),focused=new Set<HostTab>();
  // SiYuan 3.8.10 be17ed1, plugin/customTabOwner.ts: the installed catalog includes disabled plugins.
  // No prefix inference is allowed when the saved key could belong to more than one installed plugin.
  const resolve=(id:string,tab:HostTab):Factory|undefined=>{
    let name=owners.get(tab);
    if(!name){
      const names=new Set([...installedNames,...app.plugins.map(plugin=>plugin.name)]);
      const candidates=[...names].filter(name=>id.startsWith(name)&&id.length>name.length);
      if(candidates.length>1)return;
      const registered=app.plugins.filter(plugin=>Object.hasOwn(plugin.models,id));
      if(registered.length>1||(candidates.length&&registered.some(plugin=>plugin.name!==candidates[0])))return;
      name=candidates[0]??registered[0]?.name;
    }
    const plugin=app.plugins.find(plugin=>plugin.name===name);
    return plugin&&Object.hasOwn(plugin.models,id)?plugin.models[id]:undefined;
  };
  let plugin={name:runtimeName,models:{} as Record<string,Factory>,app,
    addCommand:()=>{},addTopBar:()=>{},
    getOpenedTab(){
      const opened:Record<string,HostCustom[]>={};
      for(const tab of tabs)if(tab.model&&owners.get(tab)===this.name)(opened[tab.model.type]??=[]).push(tab.model);
      return opened;
    },
    // The actual addTab factory sets runtime ownership, constructs/initializes Custom, then binds panel focus.
    addTab(registration:Registration):Factory {
      registrations.push(registration);
      const type=this.name+registration.type;
      const factory:Factory=({tab,data})=>{
        factoryCalls.set(this.name,(factoryCalls.get(this.name)??0)+1);owners.set(tab,this.name);
        const custom:HostCustom={...registration,type,tab,data,element:tab.panelElement,editors:[]};
        custom.init();custom.element.addEventListener('click',()=>focused.add(tab));return custom;
      };
      this.models[type]=factory;return factory;
    }};
  app.plugins.push(plugin);
  for(const name of installedNames.filter(name=>name!==runtimeName&&!disabledNames.includes(name))) {
    app.plugins.push({name,models:{[legacyId]:()=>{factoryCalls.set(name,(factoryCalls.get(name)??0)+1);throw Error('foreign factory received Reader data');}}});
  }
  const createTab=():HostTab=>{
    const panelElement=doc.createElement('div'),headElement=doc.createElement('li');doc.body.append(panelElement,headElement);
    const tab={panelElement,headElement,updateTitle:(title:string)=>{headElement.textContent=title;}};tabs.push(tab);return tab;
  };
  const restore=(saved:SavedTab):HostTab=>{
    const tab=createTab(),factory=resolve(saved.customModelType,tab);
    if(factory)tab.model=factory({tab,data:structuredClone(saved.customModelData)});
    else {tab.headElement.setAttribute('data-initdata',JSON.stringify(saved));tab.panelElement.textContent='Plugin unavailable';}
    return tab;
  };
  const workspace:ReaderWorkspace={schemaVersion:1,workspaceId,sourceDocumentId:'20261115090000-source1',notesDocumentId:'20261115090000-notes01',containerId:'20261115090000-fold001',outlineMapDocumentId:'20261115090000-map0001',title:'Reader workspace',sourceTitle:'Source',defaultAgent:null,state:'ready'};
  const library:ReaderLibraryPort={inspectOutlineMap:async()=>{throw Error('outline inspection not provided by this fixture');},refreshOutlineMap:async()=>{throw Error('outline update not provided by this fixture');},verifySourceBlock:async()=>{},version:async()=>'3.8.10',source:async()=>({sourceDocumentId:workspace.sourceDocumentId,title:'Source',workspaces:[workspace]}),recent:async()=>[workspace],searchSources:async()=>({items:[],hasMore:false}),createWorkspace:async()=>workspace,loadWorkspace:async()=>workspace,sourceOutline:async()=>[],notesOutline:async()=>[],insertTemplate:async()=>{},loadOutlineMap:async()=>{throw Error('not requested');},listAiMaps:async()=>[],loadAiMap:async()=>{throw Error('not requested');},verifySaved:async()=>({source:'Source',notes:'Notes'})};
  let editorCount=0,destroyedEditors=0;
  const sdk:ReaderFeatureOptions['sdk']={
    openTab:async options=>{
      const custom=options.custom!;opens.push(custom.id!);
      const existing=tabs.find(tab=>tab.model?.type===custom.id&&JSON.stringify(tab.model.data)===JSON.stringify(custom.data));
      return existing??restore({instance:'Custom',customModelType:custom.id!,customModelData:custom.data});
    },
    createProtyle:element=>{editorCount++;return {protyle:{element},destroy:()=>{destroyedEditors++;},resize:()=>{},reload:()=>{}} as unknown as ReturnType<ReaderFeatureOptions['sdk']['createProtyle']>;},
  };
  const createFeature=(instance=plugin)=>new ReaderFeature({plugin:instance as unknown as ReaderFeatureOptions['plugin'],sdk,library,storage:{loadData:async()=>undefined,saveData:async()=>{}},document:doc,currentDocumentId:()=>workspace.sourceDocumentId});
  const enableSecondReader=(name:string)=>{
    const instance={...plugin,name,models:{}};
    app.plugins.push(instance);
    return createFeature(instance);
  };
  let feature=createFeature();
  const replace=()=>{
    const position=app.plugins.indexOf(plugin);
    plugin={...plugin,models:{}};app.plugins[position]=plugin;feature=createFeature();
  };
  const reload=async()=>{await feature.unload();replace();};
  const close=(tab:HostTab)=>{tab.model?.beforeDestroy?.();tab.model?.destroy?.();tabs.splice(tabs.indexOf(tab),1);tab.panelElement.remove();tab.headElement.remove();};
  const save=(tab:HostTab):SavedTab=>({instance:'Custom',customModelType:tab.model!.type,customModelData:structuredClone(tab.model!.data)});
  const dispose=()=>{feature.dispose();dom.window.close();};
  return {get feature(){return feature;},get plugin(){return plugin;},replace,reload,enableSecondReader,app,tabs,opens,registrations,factoryCalls,owners,focused,resolve,restore,save,close,dispose,dom,get editorCount(){return editorCount;},get destroyedEditors(){return destroyedEditors;}};
}

test('Reader opens through one native factory despite active and disabled installed-name prefixes',async()=>{
  const h=host();try {
    await h.feature.openWorkspace(workspaceId);await tick();
    assert.ok(h.tabs[0]?.model,'the host must resolve Reader instead of leaving a Plugin unavailable placeholder');
    assert.equal(h.registrations.length,1);
    assert.equal(h.factoryCalls.get(pluginName),1);
    assert.deepEqual([...h.factoryCalls.keys()],[pluginName]);
    assert.equal(h.owners.get(h.tabs[0]),pluginName,'native addTab must retain ownership of the Tab');
    assert.equal(h.tabs[0].model.type,h.opens[0],'native dedupe and persistence must see the registered open ID');
    assert.equal(h.editorCount,2);
    h.tabs[0].model.element.dispatchEvent(new h.dom.window.MouseEvent('click',{bubbles:true}));
    assert.ok(h.focused.has(h.tabs[0]),'the native factory must retain its click/focus binding');
    await h.feature.openWorkspace(workspaceId);await tick();
    assert.equal(h.tabs.length,1,'same type and data must reuse the native Custom');
    assert.equal(h.factoryCalls.get(pluginName),1);assert.equal(h.editorCount,2);
    h.close(h.tabs[0]);assert.equal(h.destroyedEditors,2,'native beforeDestroy/destroy callbacks must release editors once');
  } finally {h.dispose();}
});

test('saved Reader type resolves after a cold host restart without runtime ownership and dedupes on reopen',async()=>{
  const first=host([pluginName],[]);let saved:SavedTab;
  try {await first.feature.openWorkspace(workspaceId);await tick();saved=first.save(first.tabs[0]);} finally {first.dispose();}
  const cold=host();try {
    const tab=cold.restore(saved!);await tick();
    assert.ok(tab.model,'cold restore must resolve using only the stable registered key');
    assert.equal(tab.model.type,saved!.customModelType);assert.deepEqual(tab.model.data,{workspaceId});
    assert.equal(cold.owners.get(tab),pluginName);assert.equal(cold.factoryCalls.get(pluginName),1);
    await cold.feature.openWorkspace(workspaceId);await tick();
    assert.equal(cold.tabs.length,1);assert.equal(cold.editorCount,2);assert.equal(cold.factoryCalls.get(pluginName),1);
  } finally {cold.dispose();}
});

test('unambiguous legacy Reader restoration migrates the saved type through the native factory',async()=>{
  const h=host([pluginName],[]);try {
    const legacy={instance:'Custom' as const,customModelType:legacyId,customModelData:{workspaceId}};
    const tab=h.restore(legacy);await tick();assert.ok(tab.model);
    assert.notEqual(h.save(tab).customModelType,legacyId,'only a successfully resolved legacy Custom may adopt the stable key');
    assert.equal(h.owners.get(tab),pluginName);
    await h.feature.openWorkspace(workspaceId);await tick();assert.equal(h.tabs.length,1);assert.equal(h.factoryCalls.get(pluginName),1);
  } finally {h.dispose();}
});

test('ambiguous legacy Reader data remains a host placeholder even when the competing plugin is disabled',async()=>{
  const h=host([pluginName,'siyuan-ai'],['siyuan-ai']);try {
    const legacy={instance:'Custom' as const,customModelType:legacyId,customModelData:{workspaceId}};
    const tab=h.restore(legacy);await tick();assert.equal(tab.model,undefined);
    assert.deepEqual(JSON.parse(tab.headElement.getAttribute('data-initdata')!),legacy);
    assert.equal(h.factoryCalls.size,0,'neither the native Reader factory nor a competing factory may receive ambiguous saved data');
    await h.feature.openWorkspace(workspaceId);await tick();
    assert.ok(h.tabs[1]?.model,'reopening the known workspace uses the new ID without rewriting the ambiguous tab');
    assert.equal(tab.model,undefined);assert.deepEqual(JSON.parse(tab.headElement.getAttribute('data-initdata')!),legacy);
  } finally {h.dispose();}
});

test('same-name reload restores live Reader editors and their callbacks once without claiming disabled legacy tabs',async()=>{
  const candidate=pluginName,h=host([candidate,localTestName,'siyuan-ai'],[localTestName,'siyuan-ai'],candidate);
  try {
    const foreign=h.restore({instance:'Custom',customModelType:':hermes-reader:v1:'+localTestName,customModelData:{workspaceId}});
    await h.feature.openWorkspace(workspaceId);await tick();
    const tab=h.tabs[1],model=tab.model!,oldEditors=[...model.editors];
    assert.equal(oldEditors.length,2);assert.equal(model.type,':hermes-reader:v1:'+candidate);
    await h.reload();await tick();
    assert.equal(tab.model,model);assert.equal(h.destroyedEditors,2);assert.equal(model.editors.length,2);
    assert.ok(model.editors.every(editor=>!oldEditors.includes(editor)));
    const editors=[...model.editors];
    await h.feature.openWorkspace(workspaceId);await tick();
    assert.deepEqual(model.editors,editors);assert.equal(h.editorCount,4);assert.equal(h.factoryCalls.get(candidate),1);
    assert.equal(foreign.model,undefined);assert.ok(foreign.headElement.hasAttribute('data-initdata'));
    h.close(tab);assert.equal(h.destroyedEditors,4);assert.equal(model.editors.length,0);
  } finally {h.dispose();}
});

test('two enabled installations keep separate native Reader tabs and editors when the official one reloads',async()=>{
  const h=host([pluginName,localTestName,'siyuan-ai','siyuan-hermes'],[localTestName,'siyuan-ai','siyuan-hermes']);
  const other=h.enableSecondReader(localTestName);
  try {
    await Promise.all([h.feature.openWorkspace(workspaceId),other.openWorkspace(workspaceId)]);await tick();
    assert.equal(h.tabs.length,2);
    const officialTab=h.tabs.find(tab=>h.owners.get(tab)===pluginName)!;
    const localTab=h.tabs.find(tab=>h.owners.get(tab)===localTestName)!;
    assert.equal(officialTab.model?.type,':hermes-reader:v1:siyuan-ai-collab');
    assert.equal(localTab.model?.type,':hermes-reader:v1:siyuan-hermes-workbench');
    assert.deepEqual(h.registrations.map(r=>r.type),['hermes-reader-v1','hermes-reader-v1']);
    const localEditors=[...localTab.model!.editors];
    await h.reload();await tick();
    assert.equal(h.destroyedEditors,2);
    assert.deepEqual(localTab.model!.editors,localEditors);
    await Promise.all([h.feature.openWorkspace(workspaceId),other.openWorkspace(workspaceId)]);await tick();
    assert.equal(h.tabs.length,2);
    assert.equal(h.factoryCalls.get(pluginName),1);
    assert.equal(h.factoryCalls.get(localTestName),1);
  } finally {other.dispose();h.dispose();}
});

test('a replacement after a host teardown deadline keeps its live editors when the old flush eventually finishes',async()=>{
  const name=pluginName,h=host([name],[],name);
  let finish!:()=>void;
  const gate=new Promise<void>(resolve=>{finish=resolve;});
  try {
    await h.feature.openWorkspace(workspaceId);await tick();
    const model=h.tabs[0].model!;
    model.editors[0].flushPendingTransactions=()=>gate;
    const oldUnload=h.feature.unload();
    await tick();h.replace();await tick();
    const replacement=[...model.editors];assert.equal(replacement.length,2);
    finish();await oldUnload;await tick();
    assert.deepEqual(model.editors,replacement,'late teardown must not dispose or clear the replacement owner');
    assert.ok(model.element.querySelector('[data-reader-title]'));
  } finally {finish();h.dispose();}
});

test('a restored split waits for its own visible ancestry and releases the observer on close',async()=>{
  const h=host();
  try{
    const saved:SavedTab={instance:'Custom',customModelType:':hermes-reader:v1:'+pluginName,customModelData:{workspaceId}};
    const doc=h.dom.window.document,container=doc.createElement('div');
    container.hidden=true;doc.body.append(container);
    const first=h.restore(saved),second=h.restore(saved);
    first.model?.resize?.();second.model?.update?.();
    container.append(first.panelElement,second.panelElement);
    first.panelElement.classList.add('fn__none');
    second.panelElement.setAttribute('aria-hidden','true');
    await tick();
    assert.equal(h.editorCount,0);
    assert.equal(doc.querySelector('style[data-reader-style]'),null);
    container.hidden=false;await tick();assert.equal(h.editorCount,0);
    first.panelElement.classList.remove('fn__none');await tick();
    assert.equal(first.model?.editors.length,2);assert.equal(second.model?.editors.length,0);
    first.model?.resize?.();first.model?.update?.();await tick();assert.equal(h.editorCount,2);
    h.close(first);await tick();
    assert.equal(doc.querySelector('style[data-reader-style]'),null);
    second.panelElement.removeAttribute('aria-hidden');h.close(second);await tick();
    assert.equal(h.editorCount,2);assert.equal(h.destroyedEditors,2);
  }finally{h.dispose();}
});

test('explicit focus starts only the restored native tab returned by the host',async()=>{
  const h=host();
  try{
    const saved:SavedTab={instance:'Custom',customModelType:':hermes-reader:v1:'+pluginName,customModelData:{workspaceId}};
    const first=h.restore(saved),other=h.restore(saved);
    first.panelElement.style.display=other.panelElement.style.display='none';
    await tick();assert.equal(h.editorCount,0);
    await h.feature.openWorkspace(workspaceId);await tick();
    assert.equal(first.model?.editors.length,2);assert.equal(other.model?.editors.length,0);
    first.panelElement.style.display='';await tick();assert.equal(h.editorCount,2);
    await h.feature.unload();other.panelElement.style.display='';await tick();
    assert.equal(h.editorCount,2);assert.equal(h.destroyedEditors,2);
  }finally{h.dispose();}
});
