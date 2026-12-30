import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { ReaderFeature, type ReaderCustom } from '../src/reader/feature.ts';
import { ReaderToolsPlacement } from '../src/reader/sidebar.ts';
import type { ReaderLibraryPort, ReaderWorkspace } from '../src/reader/contracts.ts';
import type { ReaderEditor, ReaderProtyleOptions } from '../src/reader/workspace.ts';
import { defaultWorkspaceUi } from '../src/reader/ui-state.ts';
const source='20261115090000-source1',notes='20261115090000-notes01';
const workspace=(suffix='1'):ReaderWorkspace=>({schemaVersion:1,workspaceId:'20261115090000-work00'+suffix,sourceDocumentId:source,notesDocumentId:notes,containerId:'20261115090000-fold001',outlineMapDocumentId:'20261115090000-map0001',title:'Workspace '+suffix,sourceTitle:'真实原文',defaultAgent:null,state:'ready'});
const layoutKey='reader-v1-layout-article-'+workspace().workspaceId;
const tick=async()=>{for(let i=0;i<12;i++)await new Promise<void>(resolve=>setImmediate(resolve));};
function harness(change:Partial<ReaderLibraryPort>={},dom=new JSDOM('<!doctype html><html><head></head><body></body></html>',{pretendToBeVisual:true}),name='siyuan-ai-collab'){
  const registrations:any[]=[];const customs:ReaderCustom[]=[];const opens:any[]=[];const data=new Map<string,unknown>();
  const editors:{editor:ReaderEditor;options:ReaderProtyleOptions;destroyed:number}[]=[];
  const library:ReaderLibraryPort={inspectOutlineMap:async()=>{throw Error('outline inspection not provided by this fixture');},refreshOutlineMap:async()=>{throw Error('outline update not provided by this fixture');},verifySourceBlock:async()=>{},searchSources:async()=>({items:[],hasMore:false}),listAiMaps:async()=>[],loadAiMap:async()=>{throw Error('no stored AI map');},version:async()=> '3.8.10',source:async()=>({sourceDocumentId:source,title:'真实原文',workspaces:[workspace()]}),recent:async()=>[workspace()],createWorkspace:async()=>workspace('2'),loadWorkspace:async id=>workspace(id.slice(-1)),sourceOutline:async()=>[{id:'20261115090000-head001',parentId:null,level:1,text:'第一章'}],notesOutline:async()=>[{id:'20261115090000-note001',sourceHeadingId:'20261115090000-head001',text:'第一章'}],insertTemplate:async()=>{},loadOutlineMap:async()=>{throw Error('not requested');},verifySaved:async()=>({source:'原文',notes:'笔记'}),...change};
  const plugin:any={name,models:{},app:{appId:'fixture'},addTab:(registration:any)=>{registrations.push(registration);const type=plugin.name+registration.type;return plugin.models[type]=({tab,data}:any)=>{const custom:ReaderCustom={type,element:tab.panelElement,data,editors:[]};registration.init.call(custom);return custom;};},addCommand:()=>{},addTopBar:()=>{}};
  const restore=(element:HTMLElement,data:ReaderCustom['data'],type:string):ReaderCustom=>plugin.models[type]({tab:{panelElement:element},data});
  const sdk={openTab:async(options:any)=>{opens.push(options);let custom=customs.find(c=>c.type===options.custom.id&&JSON.stringify(c.data)===JSON.stringify(options.custom.data));if(custom)return custom;
    const element=dom.window.document.createElement('div');dom.window.document.body.append(element);custom=restore(element,options.custom.data,options.custom.id);customs.push(custom);return custom;},createProtyle:(element:HTMLElement,options:ReaderProtyleOptions)=>{
      element.innerHTML='<div class="protyle-content"><div data-node-id="'+(options.blockId===notes?'20261115090000-note001':'20261115090000-head001')+'">Native editor fixture</div></div>';
      const row={editor:undefined as unknown as ReaderEditor,options,destroyed:0};row.editor={protyle:{element,contentElement:element.firstElementChild as HTMLElement},destroy:()=>{row.destroyed++;},resize:()=>{},reload:()=>{}} as unknown as ReaderEditor;editors.push(row);return row.editor;
    }};
  const storage={loadData:async(k:string)=>structuredClone(data.get(k)),saveData:async(k:string,v:unknown)=>{data.set(k,structuredClone(v));}};
  const feature=new ReaderFeature({plugin,library,sdk,storage,currentDocumentId:()=>source,document:dom.window.document});
  const close=(custom:ReaderCustom)=>{registrations[0].destroy.call(custom);custom.element.remove();};
  return {feature,registrations,customs,editors,library,opens,data,dom,close,sdk,storage,restore};
}
const linkedNote='20261201000000-journal';
function noteChoiceHarness(initial?:string, unavailable=false){
  let linked=initial;
  const loaded=(id:string)=>({...workspace(id.slice(-1)),...(linked?{linkedNotesDocumentId:linked}:{})});
  const writes:Array<string|null>=[];
  const h=harness({
    loadWorkspace:async id=>loaded(id),
    noteSelection:async w=>({documentId:w.linkedNotesDocumentId??notes,title:w.linkedNotesDocumentId?'随读札记':'阅读笔记',
      defaultTitle:'阅读笔记',linked:!!w.linkedNotesDocumentId,...(w.linkedNotesDocumentId&&unavailable?{unavailable:'笔记已删除'}:{})}),
    setNoteSelection:async(w,id)=>{assert.equal(w.linkedNotesDocumentId,linked);linked=id??undefined;writes.push(id);return loaded(w.workspaceId);},
    searchSources:async()=>({items:[{documentId:linkedNote,title:'随读札记',path:'/研究/随读札记'}],hasMore:false}),
    notesOutline:async w=>w.linkedNotesDocumentId?[]:[{id:'20261115090000-note001',sourceHeadingId:null,text:'全文'}],
  });
  return {...h,writes};
}
test('middle-column chooser flushes notes, switches just the notes root, restores the default and updates another open workspace',async()=>{
  const h=noteChoiceHarness();
  try {
    await h.feature.openWorkspace(workspace().workspaceId);await h.feature.openWorkspace(workspace('2').workspaceId);await tick();
    const [first,second]=h.customs.map(item=>item.element),sourceEditor=h.editors[0];let saves=0;
    h.editors[1].editor.flushPendingTransactions=async()=>{saves++;};
    first.querySelector<HTMLButtonElement>('[data-reader-note-picker]')!.click();await tick();
    first.querySelector<HTMLButtonElement>(`[data-reader-note-result="${linkedNote}"]`)!.click();
    first.querySelector<HTMLButtonElement>('[data-reader-note-confirm]')!.click();await tick();
    assert.deepEqual(h.writes,[linkedNote]);assert.ok(saves);assert.equal(sourceEditor.destroyed,0);
    for(const root of [first,second])assert.equal(root.querySelector('[data-reader-note-title]')!.textContent,'随读札记');
    assert.deepEqual(h.editors.filter(row=>!row.destroyed).map(row=>row.options.rootId).sort(),[source,source,linkedNote,linkedNote].sort());
    first.querySelector<HTMLButtonElement>('[data-reader-template]')!.click();await tick();
    assert.match(first.querySelector('[role="dialog"]')!.textContent??'',/随读札记/);
    assert.equal(first.querySelector<HTMLSelectElement>('[data-reader-template-heading]')!.value,linkedNote);
    first.querySelector<HTMLButtonElement>('[data-reader-template-cancel]')!.click();
    first.querySelector<HTMLButtonElement>('[data-reader-note-picker]')!.click();await tick();
    first.querySelector<HTMLButtonElement>('[data-reader-note-default]')!.click();
    first.querySelector<HTMLButtonElement>('[data-reader-note-confirm]')!.click();await tick();
    assert.deepEqual(h.writes,[linkedNote,null]);assert.equal(sourceEditor.destroyed,0);
    assert.deepEqual(h.editors.filter(row=>!row.destroyed).map(row=>row.options.rootId).sort(),[source,source,notes,notes].sort());
  }finally{h.feature.dispose();h.dom.window.close();}
});
test('switching a note broadcasts only to Reader tabs in the same installation',async()=>{
  const official=noteChoiceHarness();
  let otherReads=0;
  const local=harness({
    loadWorkspace:async id=>{otherReads++;return workspace(id.slice(-1));},
    noteSelection:async()=>({documentId:notes,title:'Local reader note',defaultTitle:'Local reader note',linked:false}),
  },official.dom,'siyuan-hermes-workbench');
  try {
    await official.feature.openWorkspace(workspace().workspaceId);
    await local.feature.openWorkspace(workspace().workspaceId);
    await tick();
    const baseline=otherReads;
    const root=official.customs[0].element;
    root.querySelector<HTMLButtonElement>('[data-reader-note-picker]')!.click();await tick();
    root.querySelector<HTMLButtonElement>(`[data-reader-note-result="${linkedNote}"]`)!.click();
    root.querySelector<HTMLButtonElement>('[data-reader-note-confirm]')!.click();await tick();
    assert.deepEqual(official.writes,[linkedNote]);
    assert.equal(otherReads,baseline,'the separate test installation must not refresh its private reading state');
    assert.equal(local.editors[1].destroyed,0);
  } finally {local.feature.dispose();official.feature.dispose();official.dom.window.close();}
});
test('an unavailable linked note keeps the article readable and requires explicit recovery before mounting any note editor',async()=>{
  const h=noteChoiceHarness(linkedNote,true);
  try {
    await h.feature.openWorkspace(workspace().workspaceId);await tick();
    const root=h.customs[0].element;
    assert.deepEqual(h.editors.map(row=>row.options.rootId),[source]);
    assert.match(root.querySelector('[data-reader-notes-editor]')!.textContent??'',/笔记已删除/);
    assert.equal(root.querySelector<HTMLButtonElement>('[data-reader-template]')!.disabled,true);
    root.querySelector<HTMLButtonElement>('[data-reader-note-picker]')!.click();await tick();
    root.querySelector<HTMLButtonElement>('[data-reader-note-default]')!.click();
    root.querySelector<HTMLButtonElement>('[data-reader-note-confirm]')!.click();await tick();
    assert.deepEqual(h.writes,[null]);assert.deepEqual(h.editors.map(row=>row.options.rootId),[source,notes]);
  }finally{h.feature.dispose();h.dom.window.close();}
});
test('failure to flush an outgoing note keeps its editor mounted and the requested link uncommitted',async()=>{
  const h=noteChoiceHarness();
  try {
    await h.feature.openWorkspace(workspace().workspaceId);await tick();
    const root=h.customs[0].element;
    h.editors[1].editor.flushPendingTransactions=async()=>{throw Error('模拟原生事务尚未保存');};
    root.querySelector<HTMLButtonElement>('[data-reader-note-picker]')!.click();await tick();
    root.querySelector<HTMLButtonElement>(`[data-reader-note-result="${linkedNote}"]`)!.click();
    root.querySelector<HTMLButtonElement>('[data-reader-note-confirm]')!.click();await tick();
    assert.match(root.querySelector('[data-reader-note-status]')!.textContent??'',/事务尚未保存/);
    assert.deepEqual(h.writes,[]);assert.deepEqual(h.editors.map(row=>row.destroyed),[0,0]);
    h.editors[1].editor.flushPendingTransactions=async()=>{};
    root.querySelector<HTMLButtonElement>('[data-reader-note-confirm]')!.click();await tick();
    assert.deepEqual(h.writes,[linkedNote]);assert.equal(h.editors[0].destroyed,0);
  }finally{h.feature.dispose();h.dom.window.close();}
});
test('the note chooser appears on the first click while an ownership read is pending',async()=>{
  const h=noteChoiceHarness();
  try {
    await h.feature.openWorkspace(workspace().workspaceId);await tick();
    const root=h.customs[0].element;
    let complete:(w:ReaderWorkspace)=>void=()=>{};
    h.library.loadWorkspace=()=>new Promise(resolve=>{complete=resolve;});
    root.querySelector<HTMLButtonElement>('[data-reader-note-picker]')!.click();
    assert.ok(root.querySelector('[data-reader-note-dialog]'),'the picker must be usable before another kernel round trip');
    assert.deepEqual(h.writes,[]);
    root.querySelector<HTMLButtonElement>('[data-reader-note-cancel]')!.click();
    complete(workspace());await tick();
    assert.equal(root.querySelector('[data-reader-note-dialog]'),null);
  }finally{h.feature.dispose();h.dom.window.close();}
});
test('synchronous registration restores each Custom data and repeated opens retain editor instances',async()=>{
  const h=harness();assert.equal(h.registrations.length,1);
  await h.feature.openWorkspace(workspace().workspaceId);await tick();
  assert.equal(h.editors.length,2);assert.deepEqual(h.editors.map(x=>x.options.blockId),[source,notes]);
  assert.equal(h.customs[0].editors.length,2);await h.feature.openWorkspace(workspace().workspaceId);await tick();assert.equal(h.editors.length,2);
  await h.feature.openWorkspace(workspace('2').workspaceId);await tick();assert.equal(h.customs.length,2);assert.equal(h.editors.length,4);
  assert.equal(h.editors[3].options.blockId,notes);assert.notEqual(h.customs[0].data.workspaceId,h.customs[1].data.workspaceId);
  const saved=h.customs[0].data;h.close(h.customs[0]);const element=h.dom.window.document.createElement('div');h.dom.window.document.body.append(element);
  const restored=h.restore(element,saved,h.customs[0].type);await tick();assert.equal(restored.editors.length,2);assert.equal(restored.type,h.opens[0].custom.id);
  h.feature.dispose();assert.ok(h.editors.every(x=>x.destroyed===1));h.dom.window.close();
});
test('close during load and late Protyle after callbacks cannot resurrect or double destroy editors',async()=>{
  let resolve!:(v:ReaderWorkspace)=>void;const pending=new Promise<ReaderWorkspace>(r=>resolve=r);const h=harness({loadWorkspace:()=>pending});
  await h.feature.openWorkspace(workspace().workspaceId);h.close(h.customs[0]);resolve(workspace());await tick();assert.equal(h.editors.length,0);
  h.feature.dispose();h.dom.window.close();
  const ready=harness();await ready.feature.openWorkspace(workspace().workspaceId);await tick();const rows=[...ready.editors];ready.close(ready.customs[0]);
  rows.forEach(row=>row.options.after?.(row.editor as any));ready.feature.dispose();await tick();assert.ok(rows.every(x=>x.destroyed===1));assert.equal(ready.customs[0].editors.length,0);ready.dom.window.close();
});
test('source and notes chapter selection stay independent of scrolling; unload persists latest anchors',async()=>{
  const h=harness();await h.feature.openWorkspace(workspace().workspaceId);await tick();h.editors.forEach(row=>row.options.after?.(row.editor as any));await tick();
  const root=h.customs[0].element;
  const sourceSelect=root.querySelector<HTMLSelectElement>('[data-reader-source-outline]')!;sourceSelect.value='20261115090000-head001';sourceSelect.dispatchEvent(new h.dom.window.Event('change'));
  root.querySelector<HTMLButtonElement>('[data-reader-notes-outline-toggle]')!.click();await tick();root.querySelector<HTMLButtonElement>('[data-reader-notes-heading]')!.click();await tick();
  const scroll=h.editors[0].editor.protyle.contentElement!;scroll.scrollTop=210;scroll.dispatchEvent(new h.dom.window.Event('scroll'));h.feature.dispose();await tick();
  const saved=h.data.get('reader-v1-ui-'+workspace().workspaceId) as any;assert.equal(saved.sourceChapterId,'20261115090000-head001');assert.equal(saved.notesChapterId,'20261115090000-note001');assert.equal(saved.sourcePosition.scrollTop,210);assert.equal(saved.notesPosition.scrollTop,0);h.dom.window.close();
});
test('unsupported Reader and native load errors remain explicit without editor creation',async()=>{
  const old=harness({version:async()=> '3.8.4'});await old.feature.open();await tick();assert.match(old.customs[0].element.textContent??'',/3\.8\.10/);assert.equal(old.editors.length,0);old.feature.dispose();old.dom.window.close();
  const failed=harness({loadWorkspace:async()=>{throw Error('原生笔记角色冲突');}});await failed.feature.openWorkspace(workspace().workspaceId);await tick();assert.match(failed.customs[0].element.textContent??'',/角色冲突/);assert.equal(failed.editors.length,0);failed.feature.dispose();failed.dom.window.close();
});
test('late chapter lookup cannot override the newer explicit source selection',async()=>{
  let delayed!:(value:any)=>void;let reads=0;
  const headings=[{id:'20261115090000-head001',parentId:null,level:1,text:'第一章'},{id:'20261115090000-head002',parentId:null,level:1,text:'第二章'}];
  const h=harness({sourceOutline:async()=>{if(++reads===2)return new Promise(resolve=>{delayed=resolve;});return headings;}});
  await h.feature.openWorkspace(workspace().workspaceId);await tick();h.editors.forEach(row=>row.options.after?.(row.editor as any));await tick();
  const select=h.customs[0].element.querySelector<HTMLSelectElement>('[data-reader-source-outline]')!;select.value=headings[0].id;select.dispatchEvent(new h.dom.window.Event('change'));select.value=headings[1].id;select.dispatchEvent(new h.dom.window.Event('change'));await tick();delayed(headings);await tick();h.feature.dispose();await tick();
  assert.equal((h.data.get('reader-v1-ui-'+workspace().workspaceId) as any).sourceChapterId,headings[1].id);h.dom.window.close();
});
test('partial native editor mount failure releases the first editor immediately',async()=>{
  const h=harness();const create=h.sdk.createProtyle;let calls=0;h.sdk.createProtyle=(element,options)=>{if(++calls===2)throw Error('native notes mount failed');return create(element,options);};
  await h.feature.openWorkspace(workspace().workspaceId);await tick();assert.match(h.customs[0].element.textContent??'',/native notes mount failed/);assert.equal(h.editors[0].destroyed,1);assert.equal(h.customs[0].editors.length,0);h.feature.dispose();assert.equal(h.editors[0].destroyed,1);h.dom.window.close();
});
test('a slow previous picker refresh cannot overwrite the current source or creation input',async()=>{
  let resolve!:(value:any)=>void;let reads=0;const h=harness({source:async()=>{if(++reads===1)return new Promise(r=>{resolve=r;});return {sourceDocumentId:source,title:'最新原文',workspaces:[]};}});
  await h.feature.open();await tick();const root=h.customs[0].element;root.querySelector<HTMLButtonElement>('[data-reader-reload-list]')!.click();await tick();assert.equal(root.querySelector('[data-reader-current]')!.textContent,'最新原文');
  const input=root.querySelector<HTMLInputElement>('[data-reader-workspace-name]')!;input.value='用户输入的名称';input.dispatchEvent(new h.dom.window.Event('input'));resolve({sourceDocumentId:source,title:'先前原文',workspaces:[]});await tick();assert.equal(root.querySelector('[data-reader-current]')!.textContent,'最新原文');assert.equal(input.value,'用户输入的名称');h.feature.dispose();h.dom.window.close();
});
test('layout and view save failures stay visible after a native content readback',async()=>{
  const h=harness();await h.feature.openWorkspace(workspace().workspaceId);await tick();
  // Fault is injected at the actual persistence boundary used by ReaderUiStore.
  h.storage.saveData=async()=>{throw Error('layout disk readback failed');};
  h.customs[0].element.querySelector<HTMLButtonElement>('[data-reader-map-expand]')!.click();await tick();assert.match(h.customs[0].element.textContent??'',/未保存/);
  h.customs[0].element.querySelector<HTMLButtonElement>('[data-reader-verify]')!.click();await tick();assert.match(h.customs[0].element.textContent??'',/layout disk readback failed/);h.feature.dispose();await tick();h.dom.window.close();
});
test('expanded map divider cannot silently replace the saved normal width',async()=>{
  const h=harness();h.data.set('reader-v1-layout',{schemaVersion:1,leftRatio:53,rightWidth:430,rightCollapsed:false,notesOutlineCollapsed:true,mapExpanded:true});
  await h.feature.openWorkspace(workspace().workspaceId);await tick();const root=h.customs[0].element;root.querySelector<HTMLButtonElement>('[data-reader-tab="maps"]')!.click();await tick();
  const divider=root.querySelector<HTMLElement>('[data-reader-divider="right"]')!;divider.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'ArrowLeft'}));await tick();assert.equal((h.data.get('reader-v1-layout') as any).rightWidth,430);
  assert.equal(root.querySelector('[data-reader-source-editor]')!.hasAttribute('hidden'),false);assert.equal(root.querySelector('[data-reader-notes-editor]')!.hasAttribute('hidden'),false);
  root.querySelector<HTMLButtonElement>('[data-reader-tab="ai"]')!.click();await tick();divider.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'ArrowLeft'}));await tick();assert.equal((h.data.get(layoutKey) as any).layout.rightWidth,450);assert.equal((h.data.get('reader-v1-layout') as any).rightWidth,430);h.feature.dispose();h.dom.window.close();
});
test('divider drag previews movement and saves one final normal width',async()=>{
  const h=harness();let saves=0;const save=h.storage.saveData;h.storage.saveData=async(key,value)=>{if(key===layoutKey)saves++;return save(key,value);};await h.feature.openWorkspace(workspace().workspaceId);await tick();
  const divider=h.customs[0].element.querySelector<HTMLElement>('[data-reader-divider="right"]')!;divider.onpointerdown!(new h.dom.window.MouseEvent('pointerdown',{button:0,clientX:500}) as unknown as PointerEvent);for(const x of [480,460,440])h.dom.window.dispatchEvent(new h.dom.window.MouseEvent('pointermove',{clientX:x}));await tick();assert.equal(saves,0);
  h.dom.window.dispatchEvent(new h.dom.window.MouseEvent('pointerup',{clientX:440}));await tick();assert.equal(saves,1);assert.equal((h.data.get(layoutKey) as any).layout.rightWidth,420);assert.equal(h.data.has('reader-v1-layout'),false);h.feature.dispose();h.dom.window.close();
});

test('the compact Reader opens each tool from its rail and restores the saved wide inspector after resizing',async()=>{
  const h=harness();
  let width=596,resize!:()=>void;
  Object.defineProperty(h.dom.window.HTMLElement.prototype,'clientWidth',{configurable:true,get:()=>width});
  Object.defineProperty(h.dom.window,'ResizeObserver',{value:class {
    constructor(callback:()=>void){resize=callback;}
    observe(){} disconnect(){}
  }});
  const layout={schemaVersion:1,leftRatio:53,rightWidth:430,rightCollapsed:true,notesOutlineCollapsed:true,mapExpanded:true};
  h.data.set('reader-v1-layout',layout);
  try{
    await h.feature.openWorkspace(workspace().workspaceId);await tick();
    const root=h.customs[0].element,editors=[...h.customs[0].editors];
    const tabs=Array.from(root.querySelectorAll<HTMLButtonElement>('[data-reader-tab]'));
    const panel=(name:string)=>root.querySelector<HTMLElement>(`[data-reader-panel="${name}"]`)!;
    const columns=root.querySelector<HTMLElement>('[data-reader-columns]')!;
    const widths=()=>columns.style.gridTemplateColumns.split(/\s+/).map(parseFloat);
    const close=root.querySelector<HTMLButtonElement>('[data-reader-collapse]')!;
    assert.equal(widths().at(-1),60,'the compact rail stays 60px even if wide tools were folded');
    assert.equal(widths().reduce((a,b)=>a+b,0),596);
    assert.deepEqual(tabs.map(b=>b.dataset.readerTab),['guide','ai','maps','materials']);
    assert.deepEqual(tabs.map(b=>b.tabIndex),[0,0,0,0]);
    assert.ok(tabs.every(b=>b.getAttribute('aria-expanded')==='false' && panel(b.dataset.readerTab!).hidden));
    tabs[0].focus();tabs[0].dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
    assert.equal(h.dom.window.document.activeElement,tabs[1]);
    assert.equal(panel('maps').hidden,true);
    for(const tab of tabs){
      tab.click();await tick();
      assert.equal(panel(tab.dataset.readerTab!).hidden,false);
      assert.ok(widths().at(-1)!>180);
      assert.ok(widths()[0]>145 && widths()[2]>145);
      assert.equal(widths().reduce((a,b)=>a+b,0),596);
      close.click();
      assert.equal(h.dom.window.document.activeElement,tab);
      assert.equal(panel(tab.dataset.readerTab!).hidden,true);
    }
    const maps=tabs.find(b=>b.dataset.readerTab==='maps')!;
    maps.click();await tick();
    maps.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    assert.equal(widths().at(-1),60);
    assert.deepEqual(h.data.get('reader-v1-layout'),layout,'temporary tool changes must not write wide preferences');
    width=1500;resize();
    assert.equal(widths().at(-1),40);
    close.click();await tick();assert.equal(widths().at(-1),680);
    root.querySelector<HTMLButtonElement>('[data-reader-map-expand]')!.click();await tick();
    assert.equal(widths().at(-1),430);
    assert.deepEqual(h.customs[0].editors,editors);
  }finally{h.feature.dispose();h.dom.window.close();}
});

for(const width of [596,1500])test(`a reading question reveals AI over a folded map at ${width}px and keeps both native texts`,async()=>{
  const h=harness();
  Object.defineProperty(h.dom.window.HTMLElement.prototype,'clientWidth',{configurable:true,get:()=>width});
  const layout={schemaVersion:1,leftRatio:51,rightWidth:430,rightCollapsed:true,notesOutlineCollapsed:true,mapExpanded:true};
  h.data.set('reader-v1-layout',layout);
  const id=workspace().workspaceId;
  h.data.set('reader-v1-ui-'+id,{...defaultWorkspaceUi(id),rightTab:'maps'});
  try{
    await h.feature.openWorkspace(workspace().workspaceId);await tick();
    const root=h.customs[0].element,editors=[...h.customs[0].editors];
    const view=[...(h.feature as any).views.values()][0];
    assert.equal(typeof view.showQuestionPanel,'function','the source column needs a way to reveal its question inspector');
    await view.showQuestionPanel();await view.showQuestionPanel();
    assert.equal(root.querySelector<HTMLElement>('[data-reader-panel="ai"]')!.hidden,false);
    assert.deepEqual(h.customs[0].editors,editors);
    assert.deepEqual(h.data.get('reader-v1-layout'),layout);
    if(width===596)assert.equal(h.data.has(layoutKey),false);
    else assert.deepEqual((h.data.get(layoutKey) as any).layout,{...layout,rightCollapsed:false});
  }finally{h.feature.dispose();h.dom.window.close();}
});

test('picker retries reuse persisted operation and title, then allow an explicit next workspace',async()=>{
  const calls:{sourceId:string;title:string;operationId:string}[]=[];
  const h=harness({createWorkspace:async(sourceId,title,operationId)=>{calls.push({sourceId,title,operationId});if(calls.length===1)throw Error('final native receipt lost');return workspace('2');}});
  await h.feature.open();await tick();const root=h.customs[0].element;
  const submit=async(title:string)=>{root.querySelector<HTMLInputElement>('[data-reader-workspace-name]')!.value=title;root.querySelector<HTMLFormElement>('[data-reader-create-form]')!.dispatchEvent(new h.dom.window.Event('submit',{bubbles:true,cancelable:true}));await tick();};
  await submit('精读');assert.match(root.textContent??'',/沿用原创建请求/);
  // Refresh the form as a user would after a failed result; the durable request is authoritative.
  root.querySelector<HTMLButtonElement>('[data-reader-reload-list]')!.click();await tick();
  await submit('后来输入');assert.equal(calls.length,2);assert.deepEqual(calls[1],calls[0]);
  assert.ok(h.opens.some(o=>o.custom.data.workspaceId===workspace('2').workspaceId));
  await submit('精读');assert.equal(calls.length,3);assert.notEqual(calls[2].operationId,calls[0].operationId);
  h.feature.dispose();await tick();h.dom.window.close();
});
test('a failed local completion receipt still opens the confirmed native workspace',async()=>{
  const h=harness(),save=h.storage.saveData;
  h.storage.saveData=async(k,v)=>{if(k.startsWith('reader-v1-request-')&&(v as {state:string}).state==='completed')throw Error('completion storage unavailable');await save(k,v);};
  await h.feature.open();await tick();const root=h.customs[0].element;
  root.querySelector<HTMLFormElement>('[data-reader-create-form]')!.dispatchEvent(new h.dom.window.Event('submit',{bubbles:true,cancelable:true}));await tick();
  assert.ok(h.opens.some(o=>o.custom.data.workspaceId===workspace('2').workspaceId));
  assert.match(h.dom.window.document.body.textContent??'',/阅读项目已创建；请求完成记录未能核验/);
  assert.doesNotMatch(root.textContent??'',/创建或恢复未完成/);
  assert.equal((h.data.get('reader-v1-request-'+source) as {state:string}).state,'pending');
  h.feature.dispose();await tick();h.dom.window.close();
});

function storedMap(w:ReaderWorkspace,kind:'outline'|'ai',mapId:string,label:string):any{return {schemaVersion:1,mapDocumentId:mapId,kind,sourceDocumentId:w.sourceDocumentId,workspaceId:kind==='ai'?w.workspaceId:null,title:label,scope:{kind:'full-document'},sourceSnapshotDigest:'a'.repeat(64),tree:{id:'root',text:label,sourceRefs:[],children:[]},generatedBy:kind==='ai'?{agent:{agentId:'synthetic-only'},originChatId:'fixture',runId:'fixture',generatedAt:'2026-11-18T00:00:00Z'}:null};}
test('map panel switches real saved-map mode and restores per-Workspace AI selection',async()=>{
  const w=workspace(),aiId='20261118000000-aimap01',calls:string[]=[];
  const h=harness({loadOutlineMap:async()=>storedMap(w,'outline',w.outlineMapDocumentId,'原文树'),listAiMaps:async()=>[{mapDocumentId:aiId,title:'已保存合成图'}],loadAiMap:async(_w,id)=>{calls.push(id);return storedMap(w,'ai',id,'已保存合成图');}});
  await h.feature.openWorkspace(w.workspaceId);await tick();const root=h.customs[0].element;root.querySelector<HTMLButtonElement>('[data-reader-tab="maps"]')!.click();await tick();
  root.querySelector<HTMLButtonElement>('[data-reader-map-mode="ai"]')!.click();await tick();assert.deepEqual(calls,[aiId]);assert.equal(root.querySelector('[data-reader-map-mode="ai"]')!.getAttribute('aria-selected'),'true');
  const state=h.data.get('reader-v1-ui-'+w.workspaceId) as any;assert.equal(state.mapMode,'ai');assert.equal(state.activeAiMapDocumentId,aiId);assert.equal(state.activeMapDocumentId,w.outlineMapDocumentId);assert.equal(root.querySelector<HTMLButtonElement>('[data-reader-map-generate]')!.disabled,true);
  const custom=h.customs[0];h.close(custom);const element=h.dom.window.document.createElement('div');h.dom.window.document.body.append(element);const restored={element,data:custom.data,editors:[],type:custom.type};h.registrations[0].init.call(restored);await tick();assert.equal(element.querySelector('[data-reader-map-mode="ai"]')!.getAttribute('aria-selected'),'true');assert.equal(calls.length,2);h.feature.dispose();await tick();h.dom.window.close();
});
test('switching to empty AI mode cannot leave the old outline displayed, including a late outline response',async()=>{
  let delayed!:(value:any)=>void;const h=harness({loadOutlineMap:()=>new Promise(resolve=>{delayed=resolve;})});await h.feature.openWorkspace(workspace().workspaceId);await tick();const root=h.customs[0].element;root.querySelector<HTMLButtonElement>('[data-reader-tab="maps"]')!.click();await tick();
  root.querySelector<HTMLButtonElement>('[data-reader-map-mode="ai"]')!.click();await tick();delayed(storedMap(workspace(),'outline',workspace().outlineMapDocumentId,'迟到的原文图'));await tick();
  assert.match(root.querySelector('[data-reader-map-empty]')!.textContent??'',/暂无已保存/);assert.equal(root.querySelector<HTMLElement>('[data-reader-map-canvas]')!.dataset.mapDocumentId,undefined);assert.equal((h.data.get('reader-v1-ui-'+workspace().workspaceId) as any).mapMode,'ai');h.feature.dispose();await tick();h.dom.window.close();
});

test('AI ordinary paragraph reference targets the original block without changing chapter selection',async()=>{
 const paragraph='20261115090000-para001';let verifies=0;const h=harness({verifySourceBlock:async(root,block)=>{assert.equal(root,source);assert.equal(block,paragraph);verifies++;}});
 await h.feature.openWorkspace(workspace().workspaceId);await tick();h.editors.forEach(row=>row.options.after?.(row.editor as any));await tick();
 const view=[...(h.feature as any).views.values()][0];await view.locateReference({kind:'block',documentId:source,blockId:paragraph,digest:'a'.repeat(64)});
 assert.equal(verifies,1);assert.equal(h.editors.at(-1)!.options.blockId,paragraph);assert.equal(h.editors.at(-1)!.options.rootId,source);assert.equal(view.ui.sourceChapterId,null);
 h.feature.dispose();h.dom.window.close();
});

test('left source choice opens the source picker and cancellation preserves native editors and workspace',async()=>{
 const h=harness();await h.feature.openWorkspace(workspace().workspaceId);await tick();h.editors.forEach(row=>row.options.after?.(row.editor as any));await tick();
 const root=h.customs[0].element,editors=[...h.customs[0].editors];
 root.querySelector<HTMLButtonElement>('.reader-source [data-reader-select-source]')!.click();await tick();
 assert.ok(root.querySelector('[role="dialog"][aria-label="选择资料"]'),'left source action must select a document');
 root.querySelector<HTMLButtonElement>('[data-reader-source-cancel]')!.click();await tick();
 assert.equal(h.opens.length,1);assert.deepEqual(h.customs[0].editors,editors);assert.deepEqual(h.customs[0].data,{workspaceId:workspace().workspaceId});
 assert.equal(h.editors.filter(e=>e.destroyed).length,0);h.feature.dispose();h.dom.window.close();
});
test('top right switches an existing workspace by identity and reuses the same notes root',async()=>{
 const h=harness({source:async()=>({sourceDocumentId:source,title:'原文',workspaces:[workspace(),workspace('2')]}),recent:async()=>[workspace('2'),workspace()]});
 await h.feature.openWorkspace(workspace().workspaceId);await tick();const root=h.customs[0].element;
 const button=root.querySelector<HTMLButtonElement>('.reader-toolbar [data-reader-switch-workspace]');assert.ok(button,'workspace navigation belongs in the toolbar');button.click();await tick();
 const dialog=root.querySelector('[role="dialog"][aria-label="切换项目"]');assert.ok(dialog);
 dialog.querySelector<HTMLButtonElement>('[data-reader-workspace-choice="'+workspace('2').workspaceId+'"]')!.click();await tick();
 assert.equal(h.customs[1].data.workspaceId,workspace('2').workspaceId);assert.deepEqual(h.editors.map(e=>e.options.rootId),[source,notes,source,notes]);assert.equal(h.customs[0].data.workspaceId,workspace().workspaceId);
 h.feature.dispose();h.dom.window.close();
});
test('Reader home separates starting a source from continuing a workspace and keeps manual IDs optional',async()=>{
 const h=harness();await h.feature.open();await tick();const root=h.customs[0].element;
 assert.ok(root.querySelector('[data-reader-create-form]')!.closest('details:not([open])'));
 const start=root.querySelector('[data-reader-home-start]'),resume=root.querySelector('[data-reader-home-resume]');assert.ok(start);assert.ok(resume);
 start.querySelector<HTMLButtonElement>('[data-reader-read-current]')!.click();await tick();assert.ok(root.querySelector('[role="dialog"][aria-label="选择资料"]'));assert.ok(root.querySelector('[data-reader-source-workspace]'));assert.equal(h.opens.length,1);
 root.querySelector<HTMLButtonElement>('[data-reader-source-cancel]')!.click();
 resume.querySelector<HTMLButtonElement>('[data-reader-open-workspace]')!.click();await tick();assert.equal(h.customs[1].data.workspaceId,workspace().workspaceId);assert.equal(h.editors.length,2);
 h.feature.dispose();h.dom.window.close();
});

function outlineStatus(stale=true,pendingRequest:any=null):any {const w=workspace();return {map:storedMap(w,'outline',w.outlineMapDocumentId,'原文树'),payloadDigest:'b'.repeat(64),currentSnapshotDigest:(stale?'c':'a').repeat(64),headings:[{id:'20261115090000-head001',parentId:null,level:1,text:'最新章节'}],stale,pendingRequest};}
test('outline UI checks without writing, explicitly refreshes and updates chapter choices without replacing editors',async()=>{
 let s=outlineStatus(),checks=0;const writes:any[]=[];
 const h=harness({loadOutlineMap:async()=>s.map,inspectOutlineMap:async()=>{checks++;return structuredClone(s);},refreshOutlineMap:async(w,r)=>{writes.push({w,r});s=outlineStatus(false);return s.map;}});
 await h.feature.openWorkspace(workspace().workspaceId);await tick();const root=h.customs[0].element,editors=[...h.customs[0].editors];root.querySelector<HTMLButtonElement>('[data-reader-tab="maps"]')!.click();await tick();
 assert.match(root.querySelector('[data-reader-outline-state]')?.textContent??'',/章节已变化/);assert.equal(writes.length,0);
 assert.match(root.querySelector('[data-reader-source-outline]')!.textContent??'',/最新章节/);
 root.querySelector<HTMLButtonElement>('[data-reader-outline-update]')!.click();await tick();assert.equal(writes.length,1);assert.equal(writes[0].w.sourceDocumentId,source);assert.equal(writes[0].r.expectedPayloadDigest,'b'.repeat(64));
 assert.match(root.querySelector('[data-reader-outline-state]')!.textContent??'',/与已保存章节一致/);assert.equal(root.querySelector<HTMLButtonElement>('[data-reader-outline-update]')!.disabled,true);assert.deepEqual(h.customs[0].editors,editors);
 const previous=checks;root.querySelector<HTMLButtonElement>('[data-reader-tab="ai"]')!.click();root.querySelector<HTMLButtonElement>('[data-reader-tab="maps"]')!.click();await tick();assert.ok(checks>previous);
 h.feature.dispose();h.dom.window.close();
});
test('failed freshness check keeps saved map visible and cannot be mistaken for latest or trigger writes',async()=>{
 const h=harness({loadOutlineMap:async()=>outlineStatus().map,inspectOutlineMap:async()=>{throw Error('offline');},refreshOutlineMap:async()=>assert.fail('no write without checked state')});
 await h.feature.openWorkspace(workspace().workspaceId);await tick();const root=h.customs[0].element;root.querySelector<HTMLButtonElement>('[data-reader-tab="maps"]')!.click();await tick();
 assert.equal(root.querySelector<HTMLElement>('[data-reader-map-canvas]')!.dataset.mapDocumentId,workspace().outlineMapDocumentId);assert.match(root.querySelector('[data-reader-outline-state]')?.textContent??'',/无法核验.*offline/);assert.equal(root.querySelector<HTMLButtonElement>('[data-reader-outline-update]')!.disabled,true);
 h.feature.dispose();h.dom.window.close();
});
test('pending outline recovery reuses the durable request and a late completion cannot replace AI mode',async()=>{
 const request={operationId:'40000000-0000-4000-8000-000000000001',expectedPayloadDigest:'b'.repeat(64),expectedSourceDigest:'c'.repeat(64)};let finish!:(v:any)=>void;const writes:any[]=[];
 const h=harness({loadOutlineMap:async()=>outlineStatus().map,inspectOutlineMap:async()=>outlineStatus(false,request),refreshOutlineMap:async(_w,r)=>{writes.push(r);return new Promise(resolve=>finish=resolve);}});
 await h.feature.openWorkspace(workspace().workspaceId);await tick();const root=h.customs[0].element;root.querySelector<HTMLButtonElement>('[data-reader-tab="maps"]')!.click();await tick();
 const update=root.querySelector<HTMLButtonElement>('[data-reader-outline-update]')!;assert.ok(update);assert.equal(update.textContent,'核验上次更新');update.click();update.click();await tick();assert.deepEqual(writes,[request]);
 root.querySelector<HTMLButtonElement>('[data-reader-map-mode="ai"]')!.click();await tick();finish(outlineStatus(false).map);await tick();
 assert.equal(root.querySelector('[data-reader-map-mode="ai"]')!.getAttribute('aria-selected'),'true');assert.equal(root.querySelector<HTMLElement>('[data-reader-outline-tools]')!.hidden,true);assert.equal(root.querySelector<HTMLElement>('[data-reader-map-canvas]')!.dataset.mapDocumentId,undefined);
 h.feature.dispose();h.dom.window.close();
});
test('a late freshness check after mode switch never overwrites current navigation',async()=>{
 let finish!:(v:any)=>void;const h=harness({loadOutlineMap:async()=>outlineStatus().map,inspectOutlineMap:()=>new Promise(resolve=>finish=resolve)});
 await h.feature.openWorkspace(workspace().workspaceId);await tick();const root=h.customs[0].element;root.querySelector<HTMLButtonElement>('[data-reader-tab="maps"]')!.click();await tick();root.querySelector<HTMLButtonElement>('[data-reader-map-mode="ai"]')!.click();await tick();
 assert.equal(typeof finish,'function');finish(outlineStatus());await tick();assert.doesNotMatch(root.querySelector('[data-reader-source-outline]')!.textContent??'',/最新章节/);assert.equal(root.querySelector<HTMLElement>('[data-reader-map-canvas]')!.dataset.mapDocumentId,undefined);
 h.feature.dispose();h.dom.window.close();
});

test('a stale outline node cannot navigate to an old or deleted source heading',async()=>{
 let fresh=true,located=0;const s=outlineStatus(false);s.map.tree.sourceRefs=[{kind:'block',documentId:source,blockId:'20261115090000-head001',digest:'a'.repeat(64)}];
 const h=harness({loadOutlineMap:async()=>s.map,inspectOutlineMap:async()=>fresh?s:outlineStatus(),verifySourceBlock:async()=>{located++;}});
 await h.feature.openWorkspace(workspace().workspaceId);await tick();h.editors.forEach(row=>row.options.after?.(row.editor as any));await tick();const root=h.customs[0].element;root.querySelector<HTMLButtonElement>('[data-reader-tab="maps"]')!.click();await tick();
 const view=[...(h.feature as any).views.values()][0],callback=view.map.map.locate,ref=s.map.tree.sourceRefs[0];fresh=false;await callback(ref);
 assert.equal(located,0);assert.match(root.querySelector('[data-reader-outline-state]')!.textContent??'',/章节已变化/);
 fresh=true;await callback(ref);assert.equal(located,1);h.feature.dispose();h.dom.window.close();
});

test('a freshness check completing after leaving top-level maps does not update chapter navigation',async()=>{
 let finish!:(v:any)=>void;const h=harness({loadOutlineMap:async()=>outlineStatus().map,inspectOutlineMap:()=>new Promise(resolve=>finish=resolve)});
 await h.feature.openWorkspace(workspace().workspaceId);await tick();const root=h.customs[0].element;root.querySelector<HTMLButtonElement>('[data-reader-tab="maps"]')!.click();await tick();root.querySelector<HTMLButtonElement>('[data-reader-tab="ai"]')!.click();finish(outlineStatus());await tick();
 assert.doesNotMatch(root.querySelector('[data-reader-source-outline]')!.textContent??'',/最新章节/);h.feature.dispose();h.dom.window.close();
});
test('switching map mode while native source verification is pending cancels the old node navigation',async()=>{
 let release!:()=>void;const s=outlineStatus(false);s.map.tree.sourceRefs=[{kind:'block',documentId:source,blockId:'20261115090000-head001',digest:'a'.repeat(64)}];
 const h=harness({loadOutlineMap:async()=>s.map,inspectOutlineMap:async()=>s,verifySourceBlock:()=>new Promise(resolve=>release=resolve)});
 await h.feature.openWorkspace(workspace().workspaceId);await tick();h.editors.forEach(row=>row.options.after?.(row.editor as any));await tick();const root=h.customs[0].element;root.querySelector<HTMLButtonElement>('[data-reader-tab="maps"]')!.click();await tick();
 const view=[...(h.feature as any).views.values()][0],navigation=view.map.map.locate(s.map.tree.sourceRefs[0]);await tick();assert.equal(typeof release,'function');root.querySelector<HTMLButtonElement>('[data-reader-map-mode="ai"]')!.click();release();await navigation;await tick();
 assert.equal(view.ui.sourceChapterId,null);h.feature.dispose();h.dom.window.close();
});

test('cancelling an update before native submission releases controls in the newly opened mode',async()=>{
 let release!:()=>void;let calls=0;const h=harness({loadOutlineMap:async()=>outlineStatus().map,inspectOutlineMap:async()=>outlineStatus(),refreshOutlineMap:async()=>{calls++;return outlineStatus(false).map;}});
 await h.feature.openWorkspace(workspace().workspaceId);await tick();const root=h.customs[0].element;root.querySelector<HTMLButtonElement>('[data-reader-tab="maps"]')!.click();await tick();let once=true;
 h.customs[0].editors[0].flushPendingTransactions=async()=>{if(once){once=false;await new Promise<void>(resolve=>release=resolve);}};
 root.querySelector<HTMLButtonElement>('[data-reader-outline-update]')!.click();await tick();root.querySelector<HTMLButtonElement>('[data-reader-map-mode="ai"]')!.click();await tick();root.querySelector<HTMLButtonElement>('[data-reader-map-mode="outline"]')!.click();await tick();release();await tick();
 assert.equal(calls,0);assert.equal(root.querySelector<HTMLButtonElement>('[data-reader-outline-check]')!.disabled,false);assert.equal(root.querySelector<HTMLButtonElement>('[data-reader-outline-update]')!.disabled,false);h.feature.dispose();h.dom.window.close();
});

test('failed navigation reads keep both verified native editors and saved chapter choices',async()=>{
 const h=harness({sourceOutline:async()=>{throw Error('outline read unavailable');},notesOutline:async()=>{throw Error('notes outline unavailable');}});
 const state={...(await import('../src/reader/ui-state.ts')).defaultWorkspaceUi(workspace().workspaceId),sourceChapterId:'20261115090000-head001',notesChapterId:'20261115090000-note001'};h.data.set('reader-v1-ui-'+workspace().workspaceId,structuredClone(state));
 await h.feature.openWorkspace(workspace().workspaceId);await tick();const root=h.customs[0].element;
 assert.equal(h.customs[0].editors.length,2);assert.match(root.querySelector('[data-reader-source-navigation-status]')?.textContent??'',/outline read unavailable/);assert.match(root.querySelector('[data-reader-notes-navigation-status]')?.textContent??'',/notes outline unavailable/);
 assert.equal(root.querySelector<HTMLSelectElement>('[data-reader-source-outline]')!.disabled,true);assert.equal(root.querySelector<HTMLButtonElement>('[data-reader-template]')!.disabled,true);
 const saved=h.data.get('reader-v1-ui-'+workspace().workspaceId) as any;assert.equal(saved.sourceChapterId,state.sourceChapterId);assert.equal(saved.notesChapterId,state.notesChapterId);h.feature.dispose();h.dom.window.close();
});
test('an unresolved outline does not postpone native editor creation or the other navigation',async()=>{
 let finish!:(v:any)=>void;const h=harness({sourceOutline:()=>new Promise(resolve=>finish=resolve)});await h.feature.openWorkspace(workspace().workspaceId);await tick();const root=h.customs[0].element;
 assert.equal(h.customs[0].editors.length,2);assert.match(root.querySelector('[data-reader-notes-outline-toggle]')?.textContent??'',/1 节/);
 h.feature.dispose();finish([{id:'20261115090000-head001',parentId:null,level:1,text:'迟到标题'}]);await tick();assert.doesNotMatch(root.textContent??'',/迟到标题/);h.dom.window.close();
});
test('navigation retry restores current headings without replacing either editor',async()=>{
 let available=false;const h=harness({sourceOutline:async()=>{if(!available)throw Error('temporary outage');return [{id:'20261115090000-head001',parentId:null,level:1,text:'恢复后的章节'}];}});
 await h.feature.openWorkspace(workspace().workspaceId);await tick();const root=h.customs[0].element,editors=[...h.customs[0].editors];assert.equal(editors.length,2);available=true;
 root.querySelector<HTMLButtonElement>('[data-reader-source-navigation-refresh]')!.click();await tick();assert.match(root.querySelector('[data-reader-source-outline]')!.textContent??'',/恢复后的章节/);assert.equal(root.querySelector<HTMLSelectElement>('[data-reader-source-outline]')!.disabled,false);assert.deepEqual(h.customs[0].editors,editors);h.feature.dispose();h.dom.window.close();
});
test('opening notes navigation and template reads renamed and new saved sections before choosing a target',async()=>{
 let headings=[{id:'20261115090000-note001',sourceHeadingId:'20261115090000-head001',text:'原章节'}];const inserted:string[]=[];
 const h=harness({notesOutline:async()=>structuredClone(headings),insertTemplate:async(_w,id)=>{inserted.push(id);}});await h.feature.openWorkspace(workspace().workspaceId);await tick();const root=h.customs[0].element;
 headings=[{...headings[0],text:'已重命名章节'},{id:'20261115090000-note002',sourceHeadingId:'20261115090000-head002',text:'新笔记章节'}];
 root.querySelector<HTMLButtonElement>('[data-reader-notes-outline-toggle]')!.click();await tick();assert.match(root.querySelector('[data-reader-notes-outline-list]')!.textContent??'',/已重命名章节/);assert.match(root.querySelector('[data-reader-notes-outline-list]')!.textContent??'',/新笔记章节/);
 headings=[{...headings[0],text:'再次重命名'},headings[1]];root.querySelector<HTMLButtonElement>('[data-reader-template]')!.click();await tick();
 const choices=root.querySelector<HTMLSelectElement>('[data-reader-template-heading]')!;assert.match(choices.textContent??'',/再次重命名/);
 const preview=choices.closest('[role="dialog"]')!;assert.match(preview.textContent??'',/哪条依据/);assert.match(preview.textContent??'',/已有的认识/);assert.match(preview.textContent??'',/出处/);assert.deepEqual(inserted,[]);
 choices.value=headings[1].id;root.querySelector<HTMLButtonElement>('[data-reader-template-confirm]')!.click();await tick();assert.deepEqual(inserted,[headings[1].id]);h.feature.dispose();h.dom.window.close();
});
test('an old pending source outline cannot replace a newer checked map outline',async()=>{
 let finish!:(v:any)=>void;const h=harness({sourceOutline:()=>new Promise(resolve=>finish=resolve),loadOutlineMap:async()=>outlineStatus().map,inspectOutlineMap:async()=>outlineStatus()});
 await h.feature.openWorkspace(workspace().workspaceId);await tick();const root=h.customs[0].element;assert.equal(h.customs[0].editors.length,2);root.querySelector<HTMLButtonElement>('[data-reader-tab="maps"]')!.click();await tick();assert.match(root.querySelector('[data-reader-source-outline]')!.textContent??'',/最新章节/);
 finish([{id:'20261115090000-head001',parentId:null,level:1,text:'旧请求章节'}]);await tick();assert.doesNotMatch(root.querySelector('[data-reader-source-outline]')!.textContent??'',/旧请求章节/);assert.equal(root.querySelector<HTMLSelectElement>('[data-reader-source-outline]')!.disabled,false);h.feature.dispose();h.dom.window.close();
});
test('an older map check cannot erase a heading selected from a newer source directory read',async()=>{
 let finish!:(v:any)=>void;const newer=[{id:'20261115090000-head002',parentId:null,level:1,text:'后新增的章节'}];
 const h=harness({loadOutlineMap:async()=>outlineStatus().map,inspectOutlineMap:()=>new Promise(resolve=>finish=resolve)});
 await h.feature.openWorkspace(workspace().workspaceId);await tick();const root=h.customs[0].element;root.querySelector<HTMLButtonElement>('[data-reader-tab="maps"]')!.click();await tick();
 h.library.sourceOutline=async()=>newer;root.querySelector<HTMLButtonElement>('[data-reader-source-navigation-refresh]')!.click();await tick();const select=root.querySelector<HTMLSelectElement>('[data-reader-source-outline]')!;select.value=newer[0].id;select.dispatchEvent(new h.dom.window.Event('change'));await tick();
 finish(outlineStatus(false));await tick();assert.match(select.textContent??'',/后新增的章节/);assert.equal(select.value,newer[0].id);assert.match(root.querySelector('[data-reader-outline-state]')!.textContent??'',/重新检查/);assert.equal(root.querySelector<HTMLButtonElement>('[data-reader-outline-update]')!.disabled,true);h.feature.dispose();await tick();assert.equal((h.data.get('reader-v1-ui-'+workspace().workspaceId) as any).sourceChapterId,newer[0].id);h.dom.window.close();
});
test('a pending chapter selection cannot jump after a newer map document navigation',async()=>{
 const h=harness();await h.feature.openWorkspace(workspace().workspaceId);await tick();h.editors.forEach(row=>row.options.after?.(row.editor as any));await tick();const view=[...(h.feature as any).views.values()][0];let finish!:(v:any)=>void;
 h.library.sourceOutline=()=>new Promise(resolve=>finish=resolve);const root=h.customs[0].element,select=root.querySelector<HTMLSelectElement>('[data-reader-source-outline]')!;select.value='20261115090000-head001';select.dispatchEvent(new h.dom.window.Event('change'));await tick();
 await view.locateReference({kind:'document',documentId:source,digest:'a'.repeat(64)});finish(outlineStatus().headings);await tick();assert.equal(view.ui.sourceChapterId,null);assert.equal(h.editors.length,2);h.feature.dispose();h.dom.window.close();
});
test('source directory retry can supersede an indefinitely stalled request',async()=>{
 let finish!:(v:any)=>void;const h=harness({sourceOutline:()=>new Promise(resolve=>finish=resolve)});await h.feature.openWorkspace(workspace().workspaceId);await tick();const root=h.customs[0].element;
 h.library.sourceOutline=async()=>outlineStatus().headings;const retry=root.querySelector<HTMLButtonElement>('[data-reader-source-navigation-refresh]')!;assert.equal(retry.disabled,false);retry.click();await tick();assert.match(root.querySelector('[data-reader-source-outline]')!.textContent??'',/最新章节/);
 finish([{id:'20261115090000-head001',parentId:null,level:1,text:'过时章节'}]);await tick();assert.doesNotMatch(root.querySelector('[data-reader-source-outline]')!.textContent??'',/过时章节/);h.feature.dispose();h.dom.window.close();
});
test('a healthy notes retry releases the template action after its earlier read stalls',async()=>{
 const h=harness();await h.feature.openWorkspace(workspace().workspaceId);await tick();const root=h.customs[0].element;let finish!:(v:any)=>void;const headings=[{id:'20261115090000-note001',sourceHeadingId:null,text:'恢复的笔记章节'}];
 h.library.notesOutline=()=>new Promise(resolve=>finish=resolve);root.querySelector<HTMLButtonElement>('[data-reader-template]')!.click();await tick();
 h.library.notesOutline=async()=>headings;root.querySelector<HTMLButtonElement>('[data-reader-notes-outline-toggle]')!.click();await tick();const template=root.querySelector<HTMLButtonElement>('[data-reader-template]')!;assert.equal(template.disabled,false);template.click();await tick();assert.ok(root.querySelector('[data-reader-template-heading]'));
 finish(headings);await tick();assert.equal(root.querySelectorAll('[data-reader-template-heading]').length,1);h.feature.dispose();h.dom.window.close();
});
test('opening template can discover the first saved section after a previously empty notes read',async()=>{
 const h=harness({notesOutline:async()=>[]});await h.feature.openWorkspace(workspace().workspaceId);await tick();const root=h.customs[0].element,template=root.querySelector<HTMLButtonElement>('[data-reader-template]')!;
 assert.equal(template.disabled,false);template.click();await tick();assert.match(root.querySelector('[data-reader-status]')!.textContent??'',/先.*二级标题/);assert.equal(root.querySelector('[data-reader-template-heading]'),null);
 h.library.notesOutline=async()=>[{id:'20261115090000-note001',sourceHeadingId:null,text:'第一个笔记章节'}];template.click();await tick();assert.match(root.querySelector('[data-reader-template-heading]')!.textContent??'',/第一个笔记章节/);h.feature.dispose();h.dom.window.close();
});
test('an older map node check cannot supersede a newer explicit source chapter',async()=>{
 const s=outlineStatus(false);s.map.tree.sourceRefs=[{kind:'block',documentId:source,blockId:'20261115090000-head001',digest:'a'.repeat(64)}];const h=harness({loadOutlineMap:async()=>s.map,inspectOutlineMap:async()=>s});
 await h.feature.openWorkspace(workspace().workspaceId);await tick();h.editors.forEach(row=>row.options.after?.(row.editor as any));await tick();const root=h.customs[0].element;root.querySelector<HTMLButtonElement>('[data-reader-tab="maps"]')!.click();await tick();const view=[...(h.feature as any).views.values()][0];let finish!:(v:any)=>void;
 assert.equal(root.querySelector('[data-reader-map-mode="outline"]')!.textContent,'目录图');
 assert.equal(root.querySelector<HTMLButtonElement>('[data-reader-map-notebook]')!.hidden,true);
 h.library.inspectOutlineMap=()=>new Promise(resolve=>finish=resolve);const navigation=view.map.map.locate(s.map.tree.sourceRefs[0]);await tick();const headings=[...s.headings,{id:'20261115090000-head002',parentId:null,level:1,text:'新选择章节'}];h.library.sourceOutline=async()=>headings;
 root.querySelector<HTMLButtonElement>('[data-reader-source-navigation-refresh]')!.click();await tick();const select=root.querySelector<HTMLSelectElement>('[data-reader-source-outline]')!;select.value=headings[1].id;select.dispatchEvent(new h.dom.window.Event('change'));await tick();finish({...s,headings});await navigation;await tick();assert.equal(view.ui.sourceChapterId,headings[1].id);h.feature.dispose();h.dom.window.close();
});
for(const order of ['older-first','newer-first','older-rejects'] as const)test('latest outline node click wins across pending inspections: '+order,async()=>{
 const s=outlineStatus(false);s.headings.push({id:'20261115090000-head002',parentId:null,level:1,text:'第二章'});const h=harness({sourceOutline:async()=>s.headings,loadOutlineMap:async()=>s.map,inspectOutlineMap:async()=>s});
 await h.feature.openWorkspace(workspace().workspaceId);await tick();h.editors.forEach(row=>row.options.after?.(row.editor as any));await tick();const root=h.customs[0].element;root.querySelector<HTMLButtonElement>('[data-reader-tab="maps"]')!.click();await tick();const view=[...(h.feature as any).views.values()][0],pending:{resolve:(s:any)=>void;reject:(e:Error)=>void}[]=[];
 h.library.inspectOutlineMap=()=>new Promise((resolve,reject)=>pending.push({resolve,reject}));const callback=view.map.map.locate;
 const first=callback({kind:'block',documentId:source,blockId:s.headings[0].id,digest:'a'.repeat(64)});await tick();const second=callback({kind:'block',documentId:source,blockId:s.headings[1].id,digest:'a'.repeat(64)});await tick();assert.equal(pending.length,2);
 if(order==='older-first'){pending[0].resolve(s);await tick();pending[1].resolve(s);}else{pending[1].resolve(s);await tick();if(order==='older-rejects')pending[0].reject(Error('obsolete node lookup failed'));else pending[0].resolve(s);}
 await Promise.all([first,second]);await tick();assert.equal(view.ui.sourceChapterId,s.headings[1].id);assert.doesNotMatch(root.querySelector('[data-reader-outline-state]')!.textContent??'',/obsolete node lookup failed/);h.feature.dispose();h.dom.window.close();
});

test('plugin unload waits for native edits and the final scroll write before a replacement Reader may restore them',async()=>{
  const h=harness();
  let releaseEdit!:()=>void, releaseSave!:()=>void;
  const edit=new Promise<void>(resolve=>{releaseEdit=resolve;}), save=new Promise<void>(resolve=>{releaseSave=resolve;});
  try {
    await h.feature.openWorkspace(workspace().workspaceId);await tick();
    h.editors.forEach(row=>row.options.after?.(row.editor as any));await tick();
    const sourceEditor=h.editors[0], scroller=sourceEditor.editor.protyle.contentElement!;
    let edits=0, writes=0, settled=false;
    sourceEditor.editor.flushPendingTransactions=async()=>{await edit;assert.equal(sourceEditor.destroyed,0);edits++;};
    const saveData=h.storage.saveData;
    h.storage.saveData=async (key,value)=>{if(key.startsWith('reader-v1-ui-')){writes++;await save;}await saveData(key,value);};
    scroller.scrollTop=387;scroller.dispatchEvent(new h.dom.window.Event('scroll'));
    assert.equal(typeof h.feature.unload,'function','the plugin lifecycle needs an awaitable Reader unload hook');
    const unloading=h.feature.unload().then(()=>{settled=true;});
    await tick();assert.equal(settled,false);assert.equal(sourceEditor.destroyed,0);
    releaseEdit();await tick();assert.equal(edits,1);assert.ok(writes>0);assert.equal(settled,false);
    releaseSave();await unloading;
    assert.equal(sourceEditor.destroyed,1);assert.equal(h.customs[0].editors.length,0);
    assert.equal((h.data.get('reader-v1-ui-'+workspace().workspaceId) as any).sourcePosition.scrollTop,387);
  } finally {releaseEdit();releaseSave();h.feature.dispose();h.dom.window.close();}
});

test('unloading an unused Reader performs no kernel storage reads or writes',async()=>{
  const h=harness(),io:string[]=[];
  h.storage.loadData=async key=>{io.push(key);return undefined;};
  h.storage.saveData=async key=>{io.push(key);};
  try {await h.feature.unload();assert.deepEqual(io,[]);}
  finally {h.feature.dispose();h.dom.window.close();}
});

test('disable removes Reader home actions while retaining the native tab identity and data',async()=>{
  const h=harness();
  try {
    await h.feature.open();await tick();const custom=h.customs[0],id=custom.type;
    assert.ok(custom.element.querySelector('button'));
    await h.feature.unload();
    assert.equal(custom.element.querySelector('button'),null);
    assert.match(custom.element.textContent!,/停用/);
    assert.equal(custom.type,id);assert.deepEqual(custom.data,{workspaceId:null});
  } finally {h.feature.dispose();h.dom.window.close();}
});

test('source plus map layout preserves three-column widths and native notes while restoring its own ratio',async()=>{
 const h=harness();try{
  await h.feature.openWorkspace(workspace().workspaceId);await tick();let root=h.customs[0].element;
  const old={schemaVersion:1,leftRatio:58,rightWidth:390,rightCollapsed:false,notesOutlineCollapsed:true,mapExpanded:false};
  h.data.set('reader-v1-layout',old);
  root.querySelector<HTMLButtonElement>('[data-reader-view=source-map]')!.click();await tick();
  assert.equal(root.dataset.readerView,'source-map');assert.equal(root.querySelector<HTMLElement>('.reader-notes')!.hidden,true);
  const splitter=root.querySelector<HTMLElement>('[data-reader-divider=right]')!;splitter.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));await tick();
  assert.equal((h.data.get(layoutKey) as any).view.sourceMapRatio,43);assert.equal(h.data.has('reader-v1-view'),false);assert.deepEqual(h.data.get('reader-v1-layout'),old);
  root.querySelector<HTMLButtonElement>('[data-reader-view=three-column]')!.click();await tick();assert.equal(root.querySelector<HTMLElement>('.reader-notes')!.hidden,false);
  assert.deepEqual(h.editors.map(e=>e.destroyed),[0,0]);assert.deepEqual(h.data.get('reader-v1-layout'),old);
 }finally{h.feature.dispose();h.dom.window.close();}
});

test('scroll bursts defer geometry until rest, follow only a verified visible chapter and save both anchors',async()=>{
 const headings=['一','二'].map((text,i)=>({id:'20261115090000-head00'+(i+1),text,parentId:null,level:1}));
 const h=harness({sourceOutline:async()=>headings});
 try{
  await h.feature.openWorkspace(workspace().workspaceId);await tick();
  h.editors.forEach(row=>row.options.after?.(row.editor as any));await tick();
  const scroll=h.editors[0].editor.protyle.contentElement!;
  let reads=0;Object.defineProperty(scroll,'clientHeight',{value:600});
  scroll.innerHTML='';
  for(const [i,id] of [headings[0].id,headings[1].id,'20261115090000-foreign'].entries()){
   const node=h.dom.window.document.createElement('div');node.dataset.nodeId=id;node.dataset.type='NodeHeading';
   node.getBoundingClientRect=()=>{reads++;return {top:[-710,10,14][i],bottom:[-675,46,50][i],height:36} as DOMRect;};
   scroll.append(node);
  }
  for(let i=1;i<=30;i++){scroll.scrollTop=i*24;scroll.dispatchEvent(new h.dom.window.Event('scroll'));}
  assert.equal(reads,0);
  await new Promise(r=>setTimeout(r,220));await tick();
  assert.ok(reads>0&&reads<=6);
  const saved=h.data.get('reader-v1-ui-'+workspace().workspaceId) as any;
  assert.equal(saved.sourceChapterId,headings[1].id);assert.equal(saved.sourcePosition.scrollTop,720);
  assert.equal(saved.notesChapterId,null);assert.equal(saved.notesPosition.scrollTop,0);
  assert.equal(h.customs[0].element.querySelector<HTMLSelectElement>('[data-reader-source-outline]')!.value,headings[1].id);
 }finally{h.feature.dispose();h.dom.window.close();}
});
test('reader-specific styles activate once on first native mount and leave on unload',async()=>{
 const h=harness(),sheets=()=>h.dom.window.document.querySelectorAll<HTMLStyleElement>('style[data-reader-style]');
 try{
  assert.equal(sheets().length,0);
  await h.feature.openWorkspace(workspace().workspaceId);await tick();
  assert.equal(sheets().length,1);
  assert.ok(sheets()[0].sheet?.cssRules.length);
  await h.feature.open();await tick();assert.equal(sheets().length,1);
 }finally{h.feature.dispose();assert.equal(sheets().length,0);h.dom.window.close();}
});

test('the Reader and its detached sidebar inherit SiYuan accent colors in both theme modes',async()=>{
 const h=harness(),{document}=h.dom.window;
 try{
  await h.feature.openWorkspace(workspace().workspaceId);await tick();
  const reader=h.customs[0].element;
  const placement=new ReaderToolsPlacement(reader);
  const dock=reader.cloneNode(false) as HTMLElement;
  dock.dataset.readingSidebar='';dock.dataset.readerView='three-column';document.body.append(dock);
  const css=(el:Element)=>h.dom.window.getComputedStyle(el);
  // jsdom exposes the local declarations. The browser resolves the theme variables.
  for(const mode of ['light','dark','1']){
   document.documentElement.dataset.themeMode=mode;
   for(const root of [reader,dock]){
    placement.place(root===dock?dock:null,false);
    assert.equal(css(root).getPropertyValue('--reading-tint'),'var(--b3-theme-primary)');
    const style=css(placement.tools);
    for(const key of ['--b3-theme-primary','--b3-theme-primary-lightest','--b3-list-hover']){
     assert.equal(style.getPropertyValue(key),'',key+' must stay under host control');
    }
   }
  }
  placement.place(null,false);
  const actions=document.createElement('div');
  actions.innerHTML='<footer class="reader-source-actions"><button data-reader-finish-review></button></footer>'+
   '<div class="reader-notebook"><footer><button class="reader-button reader-primary"></button></footer></div>'+
   '<dialog class="reader-revision-dialog"><button class="reader-button" data-guide-confirm></button></dialog>';
  reader.append(actions);
  for(const button of actions.querySelectorAll('button'))assert.equal(css(button).color,'var(--b3-theme-on-primary)');
 }finally{h.feature.dispose();h.dom.window.close();}
});

test('source and notes has exactly one divider, retains editors and its own ratio across a cold restore',async()=>{
 const h=harness();const old={schemaVersion:1,mode:'source-map',mapSurface:'reference',sourceMapRatio:48};
 try{
  h.data.set('reader-v1-view',old);await h.feature.openWorkspace(workspace().workspaceId);await tick();
  const root=h.customs[0].element;
  const choose=async(mode:string)=>{root.querySelector<HTMLButtonElement>('button[data-reader-view="'+mode+'"]')!.click();await tick();};
  await choose('source-notes');
  assert.equal(root.dataset.readerView,'source-notes');
  for(const selector of ['[data-reader-right]','[data-reader-divider=right]'])assert.ok(root.querySelector<HTMLElement>(selector)!.hidden);
  for(const selector of ['.reader-notes','.reader-source','[data-reader-divider=reading]'])assert.ok(!root.querySelector<HTMLElement>(selector)!.hidden);
  assert.equal(root.querySelector<HTMLElement>('[data-reader-columns]')!.style.gridTemplateColumns.split(' ').length,3);
  const divider=root.querySelector<HTMLElement>('[data-reader-divider=reading]')!;
  divider.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'ArrowRight'}));await tick();
  const ratio=Number(divider.getAttribute('aria-valuenow'));assert.equal(ratio,56);
  assert.deepEqual(h.data.get('reader-v1-view'),old);assert.equal(h.data.has('reader-v1-layout'),false);
  const {ReaderUiStore}=await import('../src/reader/ui-state.ts');
  const restored=new ReaderUiStore(h.storage).forLayout('article',workspace().workspaceId);await restored.ready();
  assert.equal(restored.mode,'source-notes');assert.equal(restored.notesView.ratio,ratio);
  await choose('three-column');assert.equal(root.querySelector<HTMLElement>('[data-reader-right]')!.hidden,false);
  await choose('source-map');assert.equal(root.querySelector('[data-reader-divider=right]')!.getAttribute('aria-valuenow'),'48');
  await choose('source-notes');assert.equal(divider.getAttribute('aria-valuenow'),'56');
  assert.deepEqual(h.editors.map(e=>e.destroyed),[0,0]);
 }finally{h.feature.dispose();h.dom.window.close();}
});
test('offline study outline follows a real heading and jumps to its note by verified source heading id',async()=>{
 const h=harness();try{
  await h.feature.openWorkspace(workspace().workspaceId);await tick();
  h.editors.forEach(r=>r.options.after?.(r.editor as any));await tick();
  const root=h.customs[0].element;
  const chip=root.querySelector<HTMLButtonElement>('[data-knowledge-heading]')!;
  assert.equal(chip.textContent,'第一章');chip.click();await tick();
  const action=root.querySelector<HTMLButtonElement>('[data-knowledge-note]')!;assert.ok(action);
  action.click();await tick();
  const saved=h.data.get('reader-v1-ui-'+workspace().workspaceId) as any;
  assert.equal(saved.sourceChapterId,'20261115090000-head001');assert.equal(saved.notesChapterId,'20261115090000-note001');
  assert.ok(!root.querySelector('[data-knowledge-branch]'));
  h.library.notesOutline=async()=>[{id:'20261115090000-note001',sourceHeadingId:null,text:'第一章'}];
  root.querySelector<HTMLButtonElement>('[data-reader-notes-navigation-refresh]')!.click();await tick();
  assert.equal(root.querySelector('[data-knowledge-note]'),null);
 }finally{h.feature.dispose();h.dom.window.close();}
});
test('long native scroll anchors near the end without scanning thousands of rectangles',async()=>{
 const h=harness();try{
  await h.feature.openWorkspace(workspace().workspaceId);await tick();h.editors.forEach(r=>r.options.after?.(r.editor as any));await tick();
  const scroll=h.editors[0].editor.protyle.contentElement!;scroll.innerHTML='<div class="protyle-wysiwyg"></div>';
  const body=scroll.firstElementChild!;let reads=0;
  Object.defineProperty(scroll,'clientHeight',{value:600});
  for(let i=0;i<1200;i++){
    const el=h.dom.window.document.createElement('div');
    el.dataset.nodeId='20261115090000-'+String(i).padStart(7,'0');el.dataset.type='NodeParagraph';
    el.getBoundingClientRect=()=>{reads++;return {top:(i-1032)*30-12,bottom:(i-1032)*30+18,height:30} as DOMRect;};
    body.append(el);
  }
  scroll.scrollTop=30972;scroll.dispatchEvent(new h.dom.window.Event('scroll'));await new Promise(r=>setTimeout(r,230));await tick();
  assert.deepEqual((h.data.get('reader-v1-ui-'+workspace().workspaceId) as any).sourcePosition,{blockId:'20261115090000-0001032',offset:-12,scrollTop:30972});
  assert.ok(reads<45,'geometry reads '+reads);
 }finally{h.feature.dispose();h.dom.window.close();}
});
test('a long book keeps menus light, exposes all options on keyboard focus and keeps only the selected one on blur',async()=>{
 const headings=Array.from({length:451},(_,i)=>({id:'20261115090000-'+String(i).padStart(7,'0'),text:'第'+i+'章',parentId:null,level:1}));
 const h=harness({sourceOutline:async()=>structuredClone(headings),notesOutline:async()=>headings.map(r=>({...r,sourceHeadingId:r.id}))});
 try{
  await h.feature.openWorkspace(workspace().workspaceId);await tick();
  h.editors.forEach(row=>row.options.after?.(row.editor as any));await tick();
  const root=h.customs[0].element,select=root.querySelector<HTMLSelectElement>('[data-reader-source-outline]')!;
  const notes=()=>root.querySelectorAll('[data-reader-notes-heading]');
  assert.equal(notes().length,0);assert.equal(select.options.length,1);
  assert.equal(root.querySelectorAll('[data-reader-panel=guide] [data-knowledge-heading]').length,10);
  root.querySelector<HTMLButtonElement>('[data-reader-guide-move]')!.click();await tick();
  assert.equal(root.querySelectorAll('.reader-notes [data-knowledge-heading]').length,4);
  root.querySelector<HTMLButtonElement>('.reader-knowledge-paging button:last-child')!.click();
  assert.equal(root.querySelector('[data-knowledge-heading]')!.textContent,'第4章');
  select.focus();assert.equal(select.options.length,452);select.value=headings[402].id;
  select.dispatchEvent(new h.dom.window.Event('change'));await tick();select.blur();
  assert.equal(select.value,headings[402].id);assert.equal(select.options.length,2);
  assert.equal(root.querySelector('[data-knowledge-heading][aria-current]')!.textContent,'第402章');
  root.querySelector<HTMLButtonElement>('[data-reader-guide-move]')!.click();await tick();
  assert.equal(root.querySelector('[data-reader-panel=guide] [data-knowledge-heading][aria-current]')!.textContent,'第402章');
  assert.equal(root.querySelectorAll('[data-knowledge-heading]').length,10);
  select.focus();assert.equal(select.value,headings[402].id);assert.equal(select.options.length,452);select.blur();
  const toggle=root.querySelector<HTMLButtonElement>('[data-reader-notes-outline-toggle]')!;
  toggle.click();await tick();assert.equal(notes().length,451);
  toggle.click();await tick();assert.equal(notes().length,0);
 }finally{h.feature.dispose();h.dom.window.close();}
});
test('a note relationship changed during navigation cannot route a chapter to a second matching note',async()=>{
 const h=harness();
 try{
  await h.feature.openWorkspace(workspace().workspaceId);await tick();h.editors.forEach(row=>row.options.after?.(row.editor as any));await tick();
  const root=h.customs[0].element;
  root.querySelector<HTMLButtonElement>('[data-knowledge-heading]')!.click();await tick();
  h.library.notesOutline=async()=>['note001','note002'].map(id=>({id:'20261115090000-'+id,sourceHeadingId:'20261115090000-head001',text:'第一章'}));
  root.querySelector<HTMLButtonElement>('[data-knowledge-note]')!.click();await tick();
  assert.equal(root.querySelector('[data-knowledge-note]'),null);
  assert.equal((h.data.get('reader-v1-ui-'+workspace().workspaceId) as any).notesChapterId,null);
 }finally{h.feature.dispose();h.dom.window.close();}
});
test('the reading ruler cancels cleanly, commits only once on release and leaves no listeners after dispose',async()=>{
 const {bindReadingDivider}=await import('../src/reader/reading-divider.ts');
 const dom=new JSDOM('<div></div>',{pretendToBeVisual:true}),win=dom.window,el=win.document.querySelector('div')!;
 const values:number[]=[];
 const cleanup=bindReadingDivider(el,()=>({value:55,min:32,max:68,step:1,unit:'%',pixelsPerUnit:10,commit:v=>values.push(v)}));
 const emit=(event:string,clientX:number)=>{
  const pointer=new win.MouseEvent(event,{clientX,button:0}) as unknown as PointerEvent;
  if(event==='pointerdown')el.onpointerdown!(pointer);else win.dispatchEvent(pointer);
 };
 try{
  emit('pointerdown',100);for(let i=0;i<200;i++)emit('pointermove',i);
  await new Promise<void>(r=>win.requestAnimationFrame(()=>r()));
  assert.equal(el.dataset.readerSizing,'65%');assert.deepEqual(values,[]);
  win.dispatchEvent(new win.KeyboardEvent('keydown',{key:'Escape'}));emit('pointerup',150);
  assert.equal(el.dataset.readerSizing,undefined);assert.equal(el.style.transform,'');assert.deepEqual(values,[]);
  emit('pointerdown',100);emit('pointermove',160);emit('pointerup',300);assert.deepEqual(values,[68]);
  emit('pointerdown',100);emit('pointercancel',80);emit('pointerup',60);assert.deepEqual(values,[68]);
  emit('pointerdown',100);cleanup();emit('pointerup',50);assert.deepEqual(values,[68]);
 }finally{cleanup();win.close();}
});
test('unknown notes-view preference is preserved without changing prior three-column and map preferences',async()=>{
 const h=harness();
 try{
  const malformed={schemaVersion:2,enabled:true,ratio:54};h.data.set('reader-v1-note-view',malformed);
  const {ReaderUiStore}=await import('../src/reader/ui-state.ts');const store=new ReaderUiStore(h.storage);
  await assert.rejects(store.ready(),/布局数据/);assert.deepEqual(h.data.get('reader-v1-note-view'),malformed);
  assert.ok(!h.data.has('reader-v1-view'));assert.ok(!h.data.has('reader-v1-layout'));
 }finally{h.feature.dispose();h.dom.window.close();}
});

test('a folded guide opens fully in its own column and restores the compact preference above notes',async t=>{
 const h=harness();t.after(()=>{h.feature.dispose();h.dom.window.close();});
 await h.feature.openWorkspace(workspace().workspaceId);await tick();
 const root=h.customs[0].element;
 const button=(name:string)=>root.querySelector<HTMLButtonElement>('[data-'+name+']')!;
 const move=button('reader-guide-move'),fold=button('notes-fold'),panel=button('notes-guide-panel');
 const toggle=async()=>{move.click();await tick();assert.equal(h.dom.window.document.activeElement,move);};
 assert.ok(fold.hidden);await toggle();
 fold.click();assert.ok(!panel.hasAttribute('open'));
 await toggle();assert.ok(fold.hidden&&panel.hasAttribute('open'));
 await toggle();assert.ok(!fold.hidden&&!panel.hasAttribute('open'));
 const ai=button('reader-tab=ai');
 ai.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'Home',bubbles:true}));
 assert.equal(h.dom.window.document.activeElement,ai,'skip hidden tab when docked above notes');
});

test('unexpected docking preferences do not block the editors or overwrite a newer format',async t=>{
 const h=harness();t.after(()=>{h.feature.dispose();h.dom.window.close();});
 const id=workspace().workspaceId,key='reader-v1-guide-view-article-'+id;
 const future={schemaVersion:2,view:'columns'};h.data.set(key,future);
 await h.feature.openWorkspace(id);await tick();
 const root=h.customs[0].element;
 root.querySelector<HTMLButtonElement>('[data-reader-guide-move]')!.click();await tick();
 assert.deepEqual(h.data.get(key),future);
 assert.ok(root.querySelector('.reader-notes [data-reader-notes-guide]'));
 assert.equal(root.querySelector<HTMLElement>('[data-reader-storage-status]')!.hidden,false);
 assert.equal(h.customs[0].editors.length,2);
});

test('compact is available directly in the notes header for 75 empty headings, including unnumbered and legacy titles',async()=>{
  const headings=Array.from({length:75},(_,i)=>({id:'source'+i,text:'第'+(i+1)+'章',parentId:null,level:1}));
  const h=harness({sourceOutline:async()=>headings,
    notesOutline:async()=>headings.map((s,i)=>({id:'note'+i,text:i%2?s.text:'44. '+s.text,sourceHeadingId:s.id,level:2,emptySection:true}))});
  try{
    await h.feature.openWorkspace(workspace().workspaceId);await tick();
    const root=h.customs[0].element;
    const compact=root.querySelector<HTMLButtonElement>('.reader-note-header [data-reader-note-compact]')!;
    assert.equal(compact.hidden,false);assert.equal(compact.textContent,'精简');
    compact.click();await tick();
    assert.equal(compact.getAttribute('aria-expanded'),'true');
    const menu=root.querySelector<HTMLElement>('[data-reader-notes-heading-list]')!;
    assert.match(menu.textContent!,/还没有写过的章节/);
    assert.equal(menu.querySelectorAll('[data-reader-notes-heading]').length,0);
    menu.querySelector<HTMLButtonElement>('[data-note-scope=all]')!.click();
    assert.equal(menu.querySelectorAll('[data-reader-notes-heading]').length,75);
    compact.click();await tick();
    assert.equal(menu.querySelectorAll('[data-reader-notes-heading]').length,0);
    compact.click();await tick();
    assert.equal(root.querySelector<HTMLElement>('[data-reader-notes-outline-list]')!.hidden,true);
    assert.equal(h.editors.length,2);
  }finally{h.feature.dispose();h.dom.window.close();}
});

test('a preview is read-only, creation flushes the editor, and the new chapter anchor follows the first level',async()=>{
  const a='20261115090000-head001',b='20261115090000-head002';
  const outline=[{id:a,parentId:null,level:1,text:'第一章'},{id:b,parentId:a,level:2,text:'1.1 第一个例子'}];
  let writes=0,flushed=false,chosen=false;
  const h=harness({
    sourceOutline:async()=>outline,
    notesOutline:async()=>[{id:'20261115090000-note001',text:'第一章',sourceHeadingId:a}],
    createNotebook:async(w,plan,isCurrent)=>{
      assert.equal(flushed,true);assert.equal(isCurrent(),true);
      assert.deepEqual(plan.lines,[{text:'第一章',level:1,sourceId:a}]);
      writes++;
      return {title:plan.title,kind:plan.kind,documentId:linkedNote};
    },
    setNoteSelection:async(w,id)=>{assert.equal(id,linkedNote);chosen=true;return {...w,linkedNotesDocumentId:linkedNote};},
    noteSelection:async()=>chosen?{documentId:linkedNote,title:'章节手记',linked:true,defaultTitle:'默认',notebookKind:'outline'}:
      {documentId:notes,title:'默认',linked:false,defaultTitle:'默认'},
    ensureSectionNote:async()=>{throw Error('unexpected');}
  });
  try{
    await h.feature.openWorkspace(workspace().workspaceId);await tick();
    const root=h.customs[0].element;
    const click=async(s:string)=>{root.querySelector<HTMLButtonElement>(s)!.click();await tick();};
    h.editors[1].editor.flushPendingTransactions=async()=>{flushed=true;};
    await click('[data-reader-notebook-new]');
    assert.equal(root.querySelectorAll('[data-nb-kind]').length,4);
    await click('[data-nb-kind=template]');
    await click('[data-nb-cancel]');
    assert.equal(writes,0);assert.equal(h.editors.length,2);
    await click('[data-reader-notebook-new]');
    await click('[data-nb-create]');
    assert.equal(writes,1);assert.equal(h.editors[0].destroyed,0);
    const select=root.querySelector<HTMLSelectElement>('[data-reader-source-outline]')!;
    select.value=b;select.dispatchEvent(new h.dom.window.Event('change'));await tick();
    assert.equal(root.querySelector('[data-reader-section-note]')!.textContent,'本章笔记');
    assert.equal(root.querySelector('[data-reader-note-title]')!.textContent,'章节手记');
  }finally{h.feature.dispose();h.dom.window.close();}
});

test('closing a reader retires only owned editor content and releases styles after the last tab',async()=>{
  const h=harness();
  const styles=()=>h.dom.window.document.querySelectorAll('style[data-reader-style]').length;
  try{
    await h.feature.openWorkspace(workspace().workspaceId);await tick();
    const first=h.editors.slice();
    await h.feature.openWorkspace(workspace('2').workspaceId);await tick();
    const others=h.editors.slice(first.length);
    assert.equal(first.length,2);assert.equal(others.length,2);
    const bodies=h.editors.map(row=>{
      const el=row.editor.protyle.contentElement!;
      const body=el.ownerDocument.createElement('div');
      body.className='protyle-wysiwyg';body.textContent='尚在编辑的文字';el.append(body);
      row.options.after?.(row.editor as any);
      return body;
    });
    await tick();h.close(h.customs[0]);await tick();
    assert.equal(styles(),1);
    for(const row of first){assert.equal(row.destroyed,1);row.options.after?.(row.editor as any);}
    assert.ok(bodies.slice(0,2).every(el=>!el.textContent));
    assert.ok(bodies.slice(2).every(el=>el.isConnected&&el.textContent==='尚在编辑的文字'));
    assert.ok(others.every(row=>!row.destroyed));
    h.close(h.customs[1]);await tick();
    assert.equal(styles(),0);
    await h.feature.open();await tick();assert.equal(styles(),1);
  }finally{h.feature.dispose();h.dom.window.close();}
});

test('a native tab detaches immediately and retires its editor chrome off the tab close stack',async()=>{
  const h=harness();
  try{
    await h.feature.openWorkspace(workspace().workspaceId);await tick();
    const [sourceEditor,noteEditor]=h.editors;
    const retained=h.editors.map(row=>{
      const editor=row.editor,{element,contentElement}=editor.protyle;
      element.classList.add('protyle');
      editor.protyle.getInstance=()=>editor as ReturnType<typeof editor.protyle.getInstance>;
      const body=element.ownerDocument.createElement('div');
      body.className='protyle-wysiwyg';body.textContent='未关闭前要保留';
      contentElement!.append(body);
      const toolbar=element.ownerDocument.createElement('div');
      toolbar.className='protyle-toolbar';toolbar.innerHTML='<button>编辑</button>';
      element.append(toolbar);
      const table=element.ownerDocument.createElement('div');
      table.className='protyle-table-control';table.innerHTML='<button><svg></svg></button>';
      const iconParent=table.firstElementChild!;
      element.append(table);
      const destroy=editor.destroy;
      editor.destroy=()=>{
        assert.equal(body.textContent,'未关闭前要保留');
        // The native SDK may remove a toolbar, or hand it off to another owner.
        if(row===sourceEditor)toolbar.remove();else element.ownerDocument.body.append(toolbar);
        destroy();
      };
      row.options.after?.(editor as any);
      const scroll=element.ownerDocument.createElement('div');
      scroll.className='protyle-scroll';element.append(scroll);
      return {element,toolbar,body,iconParent,scroll};
    });
    let commit!:()=>void;
    noteEditor.editor.flushPendingTransactions=()=>new Promise<void>(resolve=>{commit=resolve;});
    await tick();h.close(h.customs[0]);
    assert.deepEqual(h.customs[0].editors,[]);
    assert.ok(retained.every(part=>!part.element.parentNode));
    assert.equal(sourceEditor.destroyed,0);
    await Promise.resolve();
    assert.equal(noteEditor.destroyed,0);
    assert.equal(retained[1].body.textContent,'未关闭前要保留');
    commit();await tick();
    assert.ok(retained.every(part=>!part.body.textContent));
    assert.equal(retained[0].toolbar.childElementCount,0);
    assert.ok(retained.every(part=>!part.iconParent.childElementCount));
    assert.ok(retained.every(part=>part.scroll.parentElement===part.element));
    assert.equal(retained[1].toolbar.textContent,'编辑');
    sourceEditor.options.after?.(sourceEditor.editor as any);
    h.feature.dispose();
    assert.equal(sourceEditor.destroyed,1);assert.equal(noteEditor.destroyed,1);
  }finally{h.feature.dispose();h.dom.window.close();}
});

async function mountedForInactivity(){
  const h=harness();
  await h.feature.openWorkspace(workspace().workspaceId);await tick();
  const tab=h.customs[0];
  const view=(h.feature as any).views.get(tab);
  for(const row of h.editors)row.options.after?.(row.editor as any);
  await tick();
  const visible=(on:boolean)=>{tab.element.hidden=!on;view.resize();};
  const expire=()=>Promise.all(['source','notes'].map(side=>view.parkEditor(side,view.visibilityEpoch)));
  return {h,tab,view,visible,expire,finish(){h.feature.dispose();h.dom.window.close();}};
}
test('a hidden Reader releases settled editors once, ignores late callbacks and resumes its own anchor',async()=>{
  const {h,tab,view,visible,expire,finish}=await mountedForInactivity();
  try{
    const old=h.editors.slice();
    const sourceBlock='20261115090000-head001';
    const checked:string[]=[];
    h.library.verifySourceBlock=async(root,block)=>{checked.push(root+':'+block);};
    view.ui.sourcePosition={blockId:sourceBlock,offset:7,scrollTop:55};
    visible(false);
    await view.prepareNavigation();
    assert.equal(view.ui.sourcePosition.scrollTop,55);
    await expire();await expire();
    assert.deepEqual(tab.editors,[]);
    for(const row of old){row.options.after?.(row.editor as any);assert.equal(row.destroyed,1);}
    visible(true);view.resize();await tick();
    assert.ok(checked.includes(source+':'+sourceBlock));
    assert.equal(h.editors.length,4);
    const restored=h.editors.slice(2).find(row=>row.options.rootId===source);
    assert.ok(restored);assert.equal(restored.options.blockId,sourceBlock);
    assert.notEqual(restored.editor.protyle.element,old[0].editor.protyle.element);
    for(const row of h.editors.slice(2))row.options.after?.(row.editor as any);
    await tick();
    assert.equal(tab.editors.length,2);
    assert.equal(tab.element.querySelectorAll('[data-reader-native]').length,2);
  }finally{finish();}
});
test('a quick return cancels a pending release and a failed flush or a user edit retains the original editor',async()=>{
  const {h,tab,visible,expire,finish}=await mountedForInactivity();
  try{
    const [book,note]=h.editors;
    let saved!:()=>void;
    book.editor.flushPendingTransactions=()=>new Promise<void>(resolve=>{saved=resolve;});
    note.editor.protyle.contentElement!.dispatchEvent(new h.dom.window.Event('compositionstart',{bubbles:true}));
    visible(false);await expire();assert.equal(tab.editors.length,2);
    visible(true);
    note.editor.protyle.contentElement!.dispatchEvent(new h.dom.window.Event('compositionend',{bubbles:true}));
    visible(false);
    const pending=expire();
    visible(true);saved();await pending;
    assert.equal(tab.editors.length,2);
    book.editor.flushPendingTransactions=async()=>{throw Error('not saved');};
    visible(false);await expire();
    assert.equal(tab.editors.length,2);
    book.editor.flushPendingTransactions=async()=>{};
    await expire();
    assert.deepEqual(tab.editors,[note.editor]);assert.equal(note.destroyed,0);
    assert.equal(book.destroyed,1);
  }finally{finish();}
});
test('never mount a moved anchor and never resurrect a closed Reader during a pending wake',async()=>{
  const {h,tab,view,visible,expire,finish}=await mountedForInactivity();
  try{
    view.ui.sourcePosition={blockId:'20261115090000-head001',offset:1,scrollTop:12};
    visible(false);await expire();
    h.library.verifySourceBlock=async()=>{throw Error('moved');};
    visible(true);await tick();
    assert.equal(h.editors.slice(2).find(row=>row.options.rootId===source)?.options.blockId,source);
    for(const row of h.editors.slice(2))row.options.after?.(row.editor as any);
    await tick();visible(false);await expire();
    let checked!:()=>void;
    h.library.verifySourceBlock=()=>new Promise<void>(resolve=>{checked=resolve;});
    visible(true);
    const atClose=h.editors.length;
    h.close(tab);checked();await tick();
    assert.equal(h.editors.length,atClose);
    assert.equal(h.editors.filter(row=>row.options.rootId===source).length,2);
    assert.equal(tab.editors.length,0);
  }finally{finish();}
});

test('native toolbar uploads and undo history keep even an otherwise clean tab alive',async()=>{
  const {h,tab,visible,expire,finish}=await mountedForInactivity();
  try{
    const [book,note]=h.editors;
    book.editor.isUploading=()=>true;
    const undo={undoStack:[],redoStack:[{}]};
    (note.editor.protyle as any).undo=undo;
    visible(false);await expire();
    assert.equal(tab.editors.length,2);
    book.editor.isUploading=()=>false;
    undo.redoStack.length=0;
    await expire();
    assert.equal(tab.editors.length,0);
  }finally{finish();}
});

test('a shared notebook that cannot be verified stays unloaded until successful retry',async()=>{
  const {h,tab,visible,expire,finish}=await mountedForInactivity();
  try{
    visible(false);await expire();
    const load=h.library.loadWorkspace;
    h.library.noteSelection=async w=>({documentId:w.notesDocumentId,linked:false,defaultTitle:'阅读笔记',title:'阅读笔记'});
    h.library.loadWorkspace=async()=>{throw Error('offline');};
    visible(true);await tick();
    assert.equal(tab.editors.length,1);
    assert.equal(h.editors[2].options.blockId,source);
    h.library.loadWorkspace=load;
    const retry=tab.element.querySelector<HTMLButtonElement>('[data-reader-notes-editor] button')!;
    assert.equal(retry.textContent,'重新打开笔记');retry.click();await tick();
    assert.equal(h.editors.length,4);
    assert.equal(h.editors[3].options.blockId,notes);
  }finally{finish();}
});

test('a pending scroll and an editor loaded under a hidden tab wait for visible geometry',async()=>{
  const {h,tab,view,visible,expire,finish}=await mountedForInactivity();
  try{
    const scroller=h.editors[0].editor.protyle.contentElement!;
    scroller.scrollTop=71;
    scroller.dispatchEvent(new h.dom.window.Event('scroll'));
    visible(false);await view.prepareNavigation();
    assert.ok(view.slots.source.unmeasured);
    await expire();assert.equal(tab.editors.length,1);
    visible(true);await tick();
    assert.ok(view.pendingScroll.has('source'));
    view.ui.notesPosition={blockId:null,offset:0,scrollTop:230};
    const note=h.editors[2];
    visible(false);
    note.options.after?.(note.editor as any);
    await tick();assert.equal(note.editor.protyle.contentElement!.scrollTop,0);
    visible(true);
    assert.equal(note.editor.protyle.contentElement!.scrollTop,230);
  }finally{finish();}
});


test('standalone Reader splits share layout only while displaying the same workspace',async t=>{
  const h=harness();t.after(()=>{h.feature.dispose();h.dom.window.close();});
  await h.feature.openWorkspace(workspace().workspaceId);await h.feature.openWorkspace(workspace('2').workspaceId);await tick();
  const [first,second]=h.customs;
  const panel=h.dom.window.document.createElement('div');h.dom.window.document.body.append(panel);
  const split=h.restore(panel,first.data,first.type);await tick();
  first.element.querySelector<HTMLButtonElement>('[data-reader-view="source-notes"]')!.click();await tick();
  assert.equal(split.element.dataset.readerView,'source-notes');
  assert.equal(second.element.dataset.readerView,'three-column');
  h.close(first);
  split.element.querySelector<HTMLButtonElement>('[data-reader-swap="0"]')!.click();await tick();
  assert.equal(split.element.querySelector<HTMLElement>('[data-reader-columns]')!.dataset.readerOrder,'notes source');
  assert.equal(second.element.querySelector<HTMLElement>('[data-reader-columns]')!.dataset.readerOrder,'source notes tools');
  h.close(split);await tick();
  const restored=h.dom.window.document.createElement('div');h.dom.window.document.body.append(restored);
  h.restore(restored,first.data,first.type);await tick();
  assert.equal(restored.dataset.readerView,'source-notes');
  assert.equal(restored.querySelector<HTMLElement>('[data-reader-columns]')!.dataset.readerOrder,'notes source');
  assert.equal(h.data.has('reader-v1-layout-article-'+workspace('2').workspaceId),false);
});

test('shelf restores a standalone linked note when the host returns the Reader Custom directly',async()=>{
  const h=noteChoiceHarness(linkedNote);
  try{
    const {workspaceId}=workspace();
    await h.feature.reopenShelfReading({sourceId:source,workspaceId},()=>true);
    assert.deepEqual(h.editors.map(row=>row.options.rootId),[source,linkedNote]);
    assert.deepEqual(h.writes,[]);
  }finally{h.feature.dispose();h.dom.window.close();}
});

test('核对保存状态先等待编辑器，提交失败和新增输入都不能报告核对成功',async()=>{
 const h=harness();
 try{
  await h.feature.openWorkspace(workspace().workspaceId);await tick();
  const root=h.customs[0].element,editor=h.editors[1].editor;
  const button=root.querySelector<HTMLButtonElement>('[data-reader-verify]')!;
  const status=()=>root.querySelector('[data-reader-status]')!.textContent!;
  let reads=0,release!:()=>void;
  h.library.verifySaved=async()=>{reads++;return {source:'原文',notes:'笔记'};};
  editor.flushPendingTransactions=async()=>{throw Error('无法提交修改');};
  button.click();await tick();
  assert.equal(reads,0);assert.match(status(),/无法提交修改/);assert.equal(button.disabled,false);
  editor.flushPendingTransactions=()=>new Promise<void>(r=>{release=r;});
  button.click();button.click();await tick();
  assert.equal(reads,0);assert.equal(button.disabled,true);
  release();await tick();assert.equal(reads,1);assert.match(status(),/已核对/);
  editor.flushPendingTransactions=async()=>{};
  h.library.verifySaved=async()=>{
   editor.protyle.contentElement!.dispatchEvent(new h.dom.window.Event('input',{bubbles:true}));
   return {source:'旧原文',notes:'旧笔记'};
  };
  button.click();await tick();
  assert.match(status(),/新输入/);assert.doesNotMatch(status(),/已核对/);
  assert.equal(button.disabled,false);
 }finally{h.feature.dispose();h.dom.window.close();}
});

test('笔记选择等待提交时又有编辑，不写入旧选择或替换笔记',async()=>{
 const h=noteChoiceHarness();
 try{
  await h.feature.openWorkspace(workspace().workspaceId);await tick();
  const root=h.customs[0].element,note=h.editors[1];
  let finish!:()=>void;
  note.editor.flushPendingTransactions=()=>new Promise<void>(r=>{finish=r;});
  root.querySelector<HTMLButtonElement>('[data-reader-note-picker]')!.click();await tick();
  root.querySelector<HTMLButtonElement>('[data-reader-note-result="'+linkedNote+'"]')!.click();
  root.querySelector<HTMLButtonElement>('[data-reader-note-confirm]')!.click();await tick();
  note.editor.protyle.contentElement!.dispatchEvent(new h.dom.window.Event('input',{bubbles:true}));
  finish();await tick();
  assert.deepEqual(h.writes,[]);assert.equal(note.destroyed,0);
  assert.match(root.querySelector('[data-reader-note-status]')!.textContent!,/新输入/);
  note.editor.flushPendingTransactions=async()=>{};
 }finally{h.feature.dispose();h.dom.window.close();}
});

test('选中未加载笔记章节时中文输入尚未结束，不重建编辑器或改写阅读位置',async()=>{
 const h=harness({notesOutline:async()=>[{id:'20261115090000-note002',sourceHeadingId:null,text:'第二章'}]});
 try{
  await h.feature.openWorkspace(workspace().workspaceId);await tick();
  h.editors.forEach(row=>row.options.after?.(row.editor as any));await tick();
  const root=h.customs[0].element,body=h.editors[1].editor.protyle.contentElement!;
  root.querySelector<HTMLButtonElement>('[data-reader-notes-outline-toggle]')!.click();await tick();
  body.dispatchEvent(new h.dom.window.Event('compositionstart',{bubbles:true}));
  root.querySelector<HTMLButtonElement>('[data-reader-notes-heading]')!.click();await tick();
  assert.equal(h.editors.length,2);assert.equal(h.editors[1].destroyed,0);
  assert.match(root.querySelector('[data-reader-status]')!.textContent!,/中文输入/);
  assert.ok(!(h.data.get('reader-v1-ui-'+workspace().workspaceId) as any)?.notesChapterId);
  body.dispatchEvent(new h.dom.window.Event('compositionend',{bubbles:true}));
  root.querySelector<HTMLButtonElement>('[data-reader-notes-heading]')!.click();await tick();
  assert.equal(h.editors.length,3);assert.equal(h.editors[1].destroyed,1);
 }finally{h.feature.dispose();h.dom.window.close();}
});

test('切换章节最后一次提交失败不提前写入章节，可直接重试',async()=>{
 const h=harness({notesOutline:async()=>[{id:'20261115090000-note002',sourceHeadingId:null,text:'第二章'}]});
 try{
  await h.feature.openWorkspace(workspace().workspaceId);await tick();
  h.editors.forEach(row=>row.options.after?.(row.editor as any));await tick();
  const root=h.customs[0].element;
  root.querySelector<HTMLButtonElement>('[data-reader-notes-outline-toggle]')!.click();await tick();
  let flushes=0;
  h.editors[1].editor.flushPendingTransactions=async()=>{if(++flushes===2)throw Error('笔记未写入');};
  const go=()=>root.querySelector<HTMLButtonElement>('[data-reader-notes-heading]')!.click();
  go();await tick();
  assert.equal(h.editors.length,2);
  assert.match(root.querySelector('[data-reader-status]')!.textContent!,/笔记未写入/);
  const saved=()=>(h.data.get('reader-v1-ui-'+workspace().workspaceId) as any)?.notesChapterId;
  assert.ok(!saved());
  go();await tick();assert.equal(saved(),'20261115090000-note002');
 }finally{h.feature.dispose();h.dom.window.close();}
});
