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
