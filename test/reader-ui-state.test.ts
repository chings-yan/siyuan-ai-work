import test from 'node:test';
import assert from 'node:assert/strict';
import { ReaderUiStore, readerGeometry } from '../src/reader/ui-state.ts';

const storage = () => {
  const data = new Map<string, unknown>();
  return { data, loadData: async (key:string) => structuredClone(data.get(key)), saveData: async (key:string,value:unknown) => {data.set(key,structuredClone(value));} };
};
test('expanded map preserves normal 430 width through reload and narrow windows',async()=>{
  const disk=storage(),store=new ReaderUiStore(disk);
  await store.ready();await store.updateLayout({rightWidth:430,mapExpanded:true});
  assert.equal(readerGeometry(store.layout,'maps',1500).rightWidth,680);
  assert.equal(readerGeometry(store.layout,'ai',1500).rightWidth,430);
  assert.equal(readerGeometry(store.layout,'materials',1500).rightWidth,430);
  const narrow=readerGeometry(store.layout,'maps',596);
  assert.equal(narrow.contentWidth,596,'a previously expanded map must fit the actual Reader pane');
  assert.equal(narrow.rightWidth,60);
  assert.ok(narrow.sourceWidth>=240 && narrow.notesWidth>=240,'both native texts remain readable beside the rail');
  assert.equal(store.layout.rightWidth,430);
  const restored=new ReaderUiStore(disk);await restored.ready();
  assert.equal(restored.layout.mapExpanded,true);await restored.updateLayout({mapExpanded:false});
  assert.equal(readerGeometry(restored.layout,'maps',1500).rightWidth,430);
});
test('each Workspace retains independent scroll anchors and explicit chapters',async()=>{
  const disk=storage(),store=new ReaderUiStore(disk);await store.ready();
  await store.loadWorkspace('20261115090000-work001');await store.loadWorkspace('20261115090000-work002');
  await store.updateWorkspace('20261115090000-work001',{sourceChapterId:'20261115090000-head001',sourcePosition:{blockId:'20261115090000-block01',offset:18,scrollTop:540}});
  await store.updateWorkspace('20261115090000-work001',{notesPosition:{blockId:null,offset:0,scrollTop:120}});
  const one=await new ReaderUiStore(disk).loadWorkspace('20261115090000-work001'),two=await store.loadWorkspace('20261115090000-work002');
  assert.equal(one.sourceChapterId,'20261115090000-head001');assert.equal(one.notesChapterId,null);
  assert.equal(one.notesPosition.scrollTop,120);assert.equal(one.sourcePosition.scrollTop,540);
  assert.equal(two.sourcePosition.scrollTop,0);assert.equal(two.sourceChapterId,null);
});
test('serialized writes preserve latest state and failed reads/writes never become saved defaults',async()=>{
  const disk=storage();let release!:()=>void;const blocker=new Promise<void>(resolve=>release=resolve);let calls=0;
  const store=new ReaderUiStore({...disk,saveData:async(key,value)=>{if(++calls===1)await blocker;await disk.saveData(key,value);}});await store.ready();
  const first=store.updateLayout({rightWidth:420}),second=store.updateLayout({rightWidth:470});release();await Promise.all([first,second]);
  assert.equal((disk.data.get('reader-v1-layout') as {rightWidth:number}).rightWidth,470);
  const broken=new ReaderUiStore({loadData:()=>{throw Error('disk unavailable');},saveData:()=>assert.fail('must not overwrite unread state')});
  await assert.rejects(broken.ready(),/disk unavailable/);await assert.rejects(broken.updateLayout({rightWidth:480}));
  const fail=new ReaderUiStore({...disk,saveData:()=>{throw Error('readback mismatch');}});await fail.ready();
  await assert.rejects(fail.updateLayout({rightWidth:500}),/readback mismatch/);await assert.rejects(fail.flush(),/readback mismatch/);
});
test('formal layout and Workspace storage reject unrelated payload fields and mismatched identity',async()=>{
  const disk=storage();disk.data.set('reader-v1-layout',{schemaVersion:1,leftRatio:53,rightWidth:360,rightCollapsed:false,notesOutlineCollapsed:true,mapExpanded:false,notes:'must never enter layout'});
  await assert.rejects(new ReaderUiStore(disk).ready());
  disk.data.delete('reader-v1-layout');const store=new ReaderUiStore(disk);const one=await store.loadWorkspace('20261115090000-work001');disk.data.set('reader-v1-ui-20261115090000-work002',one);
  await assert.rejects(new ReaderUiStore(disk).loadWorkspace('20261115090000-work002'));
});
test('legacy Workspace state gains independent map mode without losing anchors or the normal width',async()=>{
  const disk=storage(),original=new ReaderUiStore(disk),id='20261115090000-work001';
  const old:any=await original.loadWorkspace(id);delete old.mapMode;delete old.activeAiMapDocumentId;old.sourcePosition.scrollTop=280;old.activeMapDocumentId='20261115090000-map0001';disk.data.set('reader-v1-ui-'+id,old);
  const next=await new ReaderUiStore(disk).loadWorkspace(id);assert.equal(next.mapMode,'outline');assert.equal(next.activeAiMapDocumentId,null);assert.equal(next.sourcePosition.scrollTop,280);assert.equal(next.activeMapDocumentId,old.activeMapDocumentId);
  const store=new ReaderUiStore(disk);await store.updateWorkspace(id,{mapMode:'ai',activeAiMapDocumentId:'20261115090000-aimap01'});
  const restored=await new ReaderUiStore(disk).loadWorkspace(id);assert.equal(restored.mapMode,'ai');assert.equal(restored.activeAiMapDocumentId,'20261115090000-aimap01');assert.equal(restored.activeMapDocumentId,old.activeMapDocumentId);
  assert.equal((await store.loadWorkspace('20261115090000-work002')).mapMode,'outline');
});

test('flush includes a position update still waiting for its initial storage read',async()=>{
  const key='20261115090000-work001',disk=storage();
  let finish!:()=>void,settled=false;
  const deferred=new Promise<void>(resolve=>{finish=resolve;});
  const store=new ReaderUiStore({...disk,loadData:async name=>{if(name.endsWith(key))await deferred;return disk.loadData(name);}});
  const writing=store.updateWorkspace(key,{sourcePosition:{blockId:null,offset:0,scrollTop:54}});
  const drain=store.flush().then(()=>{settled=true;});
  await new Promise<void>(resolve=>setImmediate(resolve));
  try {assert.equal(settled,false,'an in-flight update must hold the flush open even before its physical write is queued');}
  finally {finish();await Promise.all([writing,drain]);}
  assert.equal((await new ReaderUiStore(disk).loadWorkspace(key)).sourcePosition.scrollTop,54);
});

test('layout is local to a Work or standalone workspace, using legacy values only until first adjustment',async()=>{
  const disk=storage(),owner=new ReaderUiStore(disk),a='20261115090000-work001',b='20261115090000-work002';
  const old={schemaVersion:1,leftRatio:50,rightWidth:410,rightCollapsed:false,notesOutlineCollapsed:true,mapExpanded:false};
  disk.data.set('reader-v1-layout',old);
  disk.data.set('reader-v1-view',{schemaVersion:1,mode:'source-map',sourceMapRatio:48});
  disk.data.set('reader-v1-note-view',{schemaVersion:1,enabled:false,ratio:51});
  const legacy=structuredClone(disk.data);
  const first=owner.forLayout('work',a),second=owner.forLayout('work',b),article=owner.forLayout('article',a);
  await Promise.all([first.ready(),second.ready(),article.ready()]);
  assert.deepEqual(disk.data,legacy);
  let changes=0;second.subscribe(()=>changes++);
  assert.equal(first.mode,'source-map');assert.equal(first.view.sourceMapRatio,48);
  assert.equal(first.readingWindowOwner,second.readingWindowOwner);
  await first.updateOrder(['tools','source']);
  await first.updateView({sourceMapRatio:61});
  await first.setMode('three-column');
  await first.updateLayout({rightWidth:432,leftRatio:60,rightCollapsed:true,mapExpanded:true});
  await first.updateOrder(['notes','tools','source']);
  await first.setMode('source-notes');
  await first.updateNotesRatio(62);
  await first.updateOrder(['notes','source']);
  assert.equal(changes,0);
  for(const untouched of [article,second]){
    assert.equal(untouched.mode,'source-map');assert.equal(untouched.notesView.ratio,51);
    assert.deepEqual(untouched.layout,old);assert.deepEqual(untouched.order,['source','tools']);
  }
  await article.updateView({sourceMapRatio:33});
  for(const [key,value] of legacy)assert.deepEqual(disk.data.get(key),value);
  assert.equal(disk.data.size,legacy.size+2);
  const restored=new ReaderUiStore(disk).forLayout('work',a);await restored.ready();
  assert.equal(restored.mode,'source-notes');assert.equal(restored.notesView.ratio,62);
  assert.deepEqual(restored.order,['notes','source']);
  await restored.resetArrangement();
  assert.equal(restored.notesView.ratio,55);assert.deepEqual(restored.order,['source','notes']);
  await restored.setMode('source-map');
  assert.equal(restored.view.sourceMapRatio,61);assert.deepEqual(restored.order,['tools','source']);
  await restored.resetArrangement();
  assert.equal(restored.view.sourceMapRatio,42);assert.deepEqual(restored.order,['source','tools']);
  await restored.setMode('three-column');
  assert.deepEqual(restored.order,['notes','tools','source']);
  assert.deepEqual(restored.layout,{...old,rightWidth:432,leftRatio:60,rightCollapsed:true,mapExpanded:true});
  await restored.resetArrangement();
  const again=owner.forLayout('work',a);await again.ready();
  assert.deepEqual(again.layout,{...old,leftRatio:53,rightWidth:360});
  assert.deepEqual(again.order,['source','notes','tools']);
  assert.equal(article.view.sourceMapRatio,33);
});

test('layout rejects invalid orders, foreign identities and extra fields without replacing their files',async()=>{
  const disk=storage(),owner=new ReaderUiStore(disk),a='20261115090000-work001';
  assert.throws(()=>owner.forLayout('article','../bad'));
  const store=owner.forLayout('work',a);
  await assert.rejects(store.updateOrder(['notes','notes','source']));
  await assert.rejects(store.updateOrder(['source','tools']));
  assert.equal(disk.data.size,0);
  await store.updateOrder(['tools','notes','source']);
  const [key,valid]=[...disk.data][0] as [string,any];
  for(const bad of [{...valid,scope:'article-'+a},{...valid,notes:'unrelated'},
    {...valid,orders:{...valid.orders,'source-map':['source','notes']}},{...valid,layout:undefined}]){
    disk.data.set(key,bad);
    const restored=owner.forLayout('work',a);
    await assert.rejects(restored.ready());
    await assert.rejects(restored.resetArrangement());
    assert.deepEqual(disk.data.get(key),bad);
  }
});

test('closing a scope drains pending writes and prevents other scopes from replacing its layout',async()=>{
  const disk=storage(),a='20261115090000-work001';
  let release!:()=>void,flushed=false;
  const blocked=new Promise<void>(resolve=>{release=resolve;});
  const owner=new ReaderUiStore({...disk,saveData:async(key,value)=>{
    if(key.endsWith('work-'+a))await blocked;
    await disk.saveData(key,value);
  }});
  const first=owner.forLayout('work',a);
  const one=first.updateLayout({rightWidth:482}),two=first.setMode('source-notes');
  const flush=owner.flush().then(()=>{flushed=true;});
  const reopened=owner.forLayout('work',a),restore=reopened.ready();
  await new Promise<void>(resolve=>setImmediate(resolve));
  try{
    await owner.forLayout('article',a).updateLayout({rightWidth:350});
    assert.equal(flushed,false);
  }finally{release();await Promise.all([one,two,flush,restore]);}
  assert.equal(reopened.layout.rightWidth,482);
  assert.equal(reopened.mode,'source-notes');
});

test('failed layout writes affect only that Work and a saved layout no longer relies on the legacy files',async()=>{
  const disk=storage(),a='20261115090000-work001',b='20261115090000-work002';
  let attempts=0;
  const owner=new ReaderUiStore({...disk,saveData:async(key,value)=>{
    if(key.endsWith(a)){attempts++;throw Error('readback failed');}
    await disk.saveData(key,value);
  }});
  const one=owner.forLayout('work',a),two=owner.forLayout('work',b);
  await assert.rejects(one.updateOrder(['notes','source','tools']),/readback failed/);
  await assert.rejects(one.updateLayout({rightWidth:520}),/readback failed/);
  assert.equal(attempts,1);
  await two.updateLayout({rightWidth:444});
  await assert.rejects(owner.flush(),/readback failed/);
  disk.data.set('reader-v1-layout',{schemaVersion:999});
  const after=new ReaderUiStore(disk);
  const restored=after.forLayout('work',b);await restored.ready();
  assert.equal(restored.layout.rightWidth,444);
  await assert.rejects(after.forLayout('work',a).ready());
  assert.deepEqual(disk.data.get('reader-v1-layout'),{schemaVersion:999});
});

test('two reading windows merge independent positions and tool choices, then reopen the latest saved chapter',async()=>{
  const disk=storage(),first=new ReaderUiStore(disk),second=new ReaderUiStore(disk);
  const workspace='20261115090000-work001',chapter='20261115090000-head029',pdf='20261115090000-pdf0001';
  const sourcePosition={blockId:'20261115090000-blk0092',offset:-19,scrollTop:2381};
  const notesPosition={blockId:'20261115090000-nt00007',offset:7,scrollTop:115};
  await Promise.all([first.loadWorkspace(workspace),second.loadWorkspace(workspace)]);
  await first.updateWorkspace(workspace,{sourceChapterId:chapter,sourcePosition});
  await second.updateWorkspace(workspace,{activeResource:{kind:'pdf',attachmentDocumentId:pdf},pdfPosition:{attachmentDocumentId:pdf,page:1763}});
  await Promise.all([first.updateWorkspace(workspace,{notesPosition}),second.updateWorkspace(workspace,{rightTab:'maps'})]);
  const saved=await new ReaderUiStore(disk).loadWorkspace(workspace);
  assert.equal(saved.sourceChapterId,chapter);
  assert.deepEqual(saved.sourcePosition,sourcePosition);
  assert.deepEqual(saved.notesPosition,notesPosition);
  assert.equal(saved.pdfPosition?.page,1763);
  assert.equal(saved.rightTab,'maps');
  for(const store of [first,second]){
    assert.deepEqual(await store.loadWorkspace(workspace),saved);
    assert.deepEqual(store.positionIds(workspace),[sourcePosition.blockId,notesPosition.blockId]);
  }
});

test('immediate reopen and shelf reads wait for pending position writes, even before a first read',async()=>{
  const disk=storage(),owner=new ReaderUiStore(disk),workspace='20261115090000-work001';
  const patch={sourcePosition:{blockId:'20261115090000-blk0032',offset:-13,scrollTop:629}};
  const saving=owner.updateWorkspace(workspace,patch);
  const reopening=owner.forLayout('article',workspace).loadWorkspace(workspace);
  const shelf=owner.savedWorkspace(workspace);
  patch.sourcePosition.scrollTop=0;
  const [,active,confirmed]=await Promise.all([saving,reopening,shelf]);
  assert.equal(active.sourcePosition.scrollTop,629);
  assert.deepEqual(confirmed,active);
});

test('a warm window refuses to overwrite a changed, invalid position record',async()=>{
  const disk=storage(),owner=new ReaderUiStore(disk),workspace='20261115090000-work001';
  const key='reader-v1-ui-'+workspace;
  const damaged={...await owner.loadWorkspace(workspace),workspaceId:'20261115090000-work002'};
  disk.data.set(key,structuredClone(damaged));
  await assert.rejects(owner.updateWorkspace(workspace,{rightTab:'maps'}),/阅读位置/);
  assert.deepEqual(disk.data.get(key),damaged);
});
