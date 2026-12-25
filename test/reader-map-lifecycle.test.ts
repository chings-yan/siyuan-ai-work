import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {ReaderMapsPanel,readerMapsMarkup} from '../src/reader/maps-panel.ts';
import {defaultWorkspaceUi} from '../src/reader/ui-state.ts';
import {annotationProjection,annotatedMap,mapNodeIndex,type MapNote} from '../src/reader/map-annotations.ts';
import {recallCards} from '../src/reader/map-review.ts';
import type {ReaderWorkspace,ReaderTreeNode,ReaderLibraryPort,ReaderAiMap,ReaderOutlineStatus} from '../src/reader/contracts.ts';

const workspace:ReaderWorkspace={
  schemaVersion:1,workspaceId:'20261225000000-read001',sourceDocumentId:'20261225000000-doc0001',
  notesDocumentId:'20261225000000-note001',outlineMapDocumentId:'20261225000000-map0001',
  title:'工作区',sourceTitle:'资料',containerId:'20261225000000-fold001',defaultAgent:null,state:'ready'
};
const digest='a'.repeat(64);
const leaf=(id:string):ReaderTreeNode=>({id,text:id,sourceRefs:[{kind:'document',documentId:workspace.sourceDocumentId,digest}],children:[]});
function status():ReaderOutlineStatus{
  return {
    map:{schemaVersion:1,kind:'outline',sourceDocumentId:workspace.sourceDocumentId,generatedBy:null,
      workspaceId:null,title:'目录图',scope:{kind:'full-document'},sourceSnapshotDigest:digest,
      mapDocumentId:workspace.outlineMapDocumentId,tree:{...leaf('书'),children:[leaf('序言'),leaf('第一章')]}},
    headings:[{id:'chapter',text:'第一章',level:1,parentId:null}],
    currentSnapshotDigest:digest,payloadDigest:'b'.repeat(64),stale:false,pendingRequest:null
  };
}
function aiMap(title:string):ReaderAiMap{
  return {...status().map,kind:'ai',workspaceId:workspace.workspaceId,mapDocumentId:'20261225000000-map0002',title,
    tree:{...leaf('主题'),children:[leaf(title)]},generatedBy:{agent:{connectionId:'reader-hermes',profile:'default',agentId:'test',installId:null},
    runId:'run',originChatId:'session',generatedAt:'2026-12-25T00:00:00Z'}};
}
function mount(library:Partial<ReaderLibraryPort>,mode:'outline'|'ai'='outline'){
  const dom=new JSDOM('<main>'+readerMapsMarkup()+'</main>'),element=dom.window.document.querySelector('main')!;
  const state=defaultWorkspaceUi(workspace.workspaceId);
  state.rightTab='maps';state.mapMode=mode;
  const jumps:string[]=[],published:string[]=[];
  const panel=new ReaderMapsPanel({element,workspace,state:()=>state,persist:patch=>Object.assign(state,patch),
    locate:ref=>{jumps.push(ref.documentId);},library:library as ReaderLibraryPort,
    beginOutlineCheck:()=>headings=>{published.push(...headings.map(h=>h.text));return true;}});
  return {panel,element,jumps,published,state,close:()=>{panel.dispose();dom.window.close();}};
}
const settled=()=>new Promise<void>(resolve=>setImmediate(resolve));
test('a verified outline reads the saved tree once and retains only refresh metadata',async()=>{
  const calls:string[]=[];
  const h=mount({loadOutlineMap:async()=>{calls.push('read');return status().map;},
    inspectOutlineMap:async()=>{calls.push('inspect');return status();}});
  try{
    await settled();
    assert.deepEqual(calls,['inspect']);
    assert.deepEqual(h.published,['第一章']);
    assert.equal(h.state.activeMapDocumentId,workspace.outlineMapDocumentId);
    const retained=()=>Object.keys((h.panel as unknown as {outline:object}).outline).sort();
    assert.deepEqual(retained(),['currentSnapshotDigest','payloadDigest','pendingRequest','stale']);
    h.element.querySelector<HTMLButtonElement>('[data-reader-map-view=reading]')!.click();
    h.element.querySelector<HTMLButtonElement>('[data-reader-map-node-evidence="第一章"]')!.click();
    await settled();
    assert.deepEqual(calls,['inspect','inspect']);
    assert.equal(h.jumps.length,1);
    assert.ok(!retained().includes('map'));
  }finally{h.close();}
});
test('the saved outline is a read-only fallback after a failed freshness check',async()=>{
  const calls:string[]=[];
  const h=mount({loadOutlineMap:async()=>{calls.push('read');return status().map;},
    inspectOutlineMap:async()=>{calls.push('inspect');throw Error('offline');}});
  try{
    await settled();
    assert.deepEqual(calls,['inspect','read']);
    assert.equal(h.published.length,0);
    assert.equal(h.state.activeMapDocumentId,workspace.outlineMapDocumentId);
    assert.equal(h.element.querySelector<HTMLButtonElement>('[data-reader-outline-update]')!.disabled,true);
    assert.match(h.element.querySelector('[data-reader-outline-state]')!.textContent!,/offline/);
  }finally{h.close();}
});
test('a hidden map result skips canvas creation until visible and still offers branch evidence',async()=>{
  let title='先前结果';
  const h=mount({listAiMaps:async()=>[aiMap(title)],loadAiMap:async()=>aiMap(title)},'ai');
  const worlds=()=>h.element.querySelectorAll('.reader-canvas-world');
  const click=(selector:string)=>h.element.querySelector<HTMLButtonElement>(selector)!.click();
  try{
    h.panel.suspend();await settled();
    assert.equal(worlds().length,0);
    h.panel.resize();assert.equal(worlds().length,1);
    click('[data-reader-map-view=reading]');
    title='新结果';h.panel.refresh();await settled();
    assert.equal(worlds().length,0);
    click('[data-reader-map-node-evidence="新结果"]');
    assert.deepEqual(h.jumps,[workspace.sourceDocumentId]);
    click('[data-reader-map-view=graph]');
    assert.equal(worlds().length,1);
    assert.match(worlds()[0].textContent!,/新结果/);
    assert.doesNotMatch(worlds()[0].textContent!,/先前结果/);
    h.panel.resize();assert.equal(worlds().length,1);
    assert.ok(h.element.querySelector('[data-reader-canvas-tool=palette]'));
  }finally{h.close();}
});
test('large read-only map projections share untouched nodes and evidence, with isolated nested notes',()=>{
  const tree={...leaf('book'),children:Array.from({length:180},(_,i)=>leaf('node'+i))};
  const source={...aiMap('book'),tree,workId:'work',operationId:'op'};
  const original=structuredClone(tree);
  const plain=annotationProjection(source,[]);
  assert.equal(plain.tree,tree);
  const first:MapNote={id:'note-40000000-0000-4000-8000-000000000001',parentId:'node5',revision:1,text:'想法'};
  const second={...first,id:'note-40000000-0000-4000-8000-000000000002',parentId:first.id,text:'补充'};
  const notes=[second,first],projection=annotationProjection(source,notes);
  assert.equal(tree.children.filter((node,i)=>node===projection.tree.children[i]).length,179);
  assert.equal(tree.children[5].sourceRefs,projection.tree.children[5].sourceRefs);
  assert.equal(projection.nodes.get('node5')!.children[0].children[0].text,'补充');
  const fresh=mapNodeIndex(projection.tree);
  for(const [id,node] of fresh)assert.equal(projection.nodes.get(id),node);
  assert.deepEqual(recallCards(source,{...source,notes},[second.id]),[{id:second.id,subject:'想法',personal:true,answer:'补充'}]);
  const exported=annotatedMap(source,notes);
  assert.deepEqual(exported,projection.tree);
  exported.children[0].sourceRefs.length=0;
  assert.deepEqual(tree,original);
  assert.throws(()=>annotationProjection(source,[{...first,parentId:'orphan'}]));
  assert.throws(()=>annotationProjection(source,[first,first]));
  assert.throws(()=>annotationProjection(source,[{...first,parentId:second.id},second]));
});
