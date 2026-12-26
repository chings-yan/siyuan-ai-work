import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {ReaderWorkspaceView,type ReaderEditor,type ReaderEditorOwner} from '../src/reader/workspace.ts';
import {ReaderUiStore} from '../src/reader/ui-state.ts';
import {pluginIdentity} from '../src/plugin-identity.ts';
import {fixture,h1,h2,operationA,source} from './helpers/reader-native-fixture.ts';

const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
async function open(t:TestContext,mode?:'opening-hidden'|'late-note'|'native-drag'|'map-first'){
  t.mock.timers.enable({apis:['setTimeout']});
  const dom=new JSDOM('<body><main></main></body>',{pretendToBeVisual:true});
  const doc=dom.window.document,element=doc.querySelector('main')!;
  const lab=fixture(),library=lab.library(),store=new ReaderUiStore(lab.options.storage);
  if(mode==='map-first')await store.setMode('source-map');
  const workspace=await library.createWorkspace(source,'阅读空间',operationA);
  const custom:ReaderEditorOwner={element,editors:[]},roots:string[]=[],destroyed:string[]=[];
  let finishNote=()=>{};
  const dragged:string[]=[];
  const add=doc.addEventListener;
  if(mode==='native-drag')doc.addEventListener('dragend',()=>dragged.push('other tab'),{once:true});
  const view=new ReaderWorkspaceView({custom,workspaceId:workspace.workspaceId,store,library,
    openPicker(){},createWorkspace:async()=>workspace,pendingCreation:async()=>null,
    resumeCreation:async()=>workspace,openWorkspace:async()=>{},onError:error=>{throw error;},
    createProtyle:(host,options)=>{
      const root=options.rootId!;
      roots.push(root);
      const body=doc.createElement('div');host.append(body);
      const editor={protyle:{element:host,contentElement:body},resize(){},reload(){},destroy(){destroyed.push(root);body.remove();}} as unknown as ReaderEditor;
      if(mode==='native-drag'){
        host.className='protyle';
        Object.assign(editor.protyle,{getInstance:()=>editor});
        const n=roots.length;
        // Keep the simulated native function's minified shape across tsx versions.
        const listener=Function('document','bt','Pt','let ot; return ()=>{bt(),ot="",Pt(document)}')(doc,()=>dragged.push('editor '+n),()=>{});
        doc.addEventListener('dragend',listener,{once:true});
      }
      const finish=()=>options.after?.(editor as never);
      if(mode==='late-note'&&roots.length===2)finishNote=finish;
      else queueMicrotask(finish);
      return editor;
    }});
  t.after(()=>{view.dispose();dom.window.close();});
  if(mode==='opening-hidden')element.hidden=true;
  await view.ready;await tick();
  const hide=(hidden:boolean)=>{element.hidden=hidden;view.resize();};
  const expire=async()=>{t.mock.timers.tick(12_001);await tick();};
  const appHidden=(hidden:boolean)=>{
    Object.defineProperties(doc,{hidden:{value:hidden,configurable:true},visibilityState:{value:hidden?'hidden':'visible',configurable:true}});
    doc.dispatchEvent(new dom.window.Event('visibilitychange'));
  };
  const changed=()=>doc.dispatchEvent(new dom.window.CustomEvent(pluginIdentity().key+'-reader-note-change',{detail:source}));
  return {view,custom,store,doc,dom,dragged,add,roots,destroyed,library,workspace,hide,expire,appHidden,changed,finishNote};
}

test('an open request finishing behind another tab still releases both clean editors after grace',async t=>{
  const h=await open(t,'opening-hidden');
  assert.equal(h.custom.editors.length,2);
  await h.expire();
  assert.equal(h.custom.editors.length,0);
  h.hide(false);await tick();
  assert.equal(h.custom.editors.length,2);
  assert.equal(h.roots.length,4);
});

test('minimizing keeps the foreground tab warm, but a later tab hide starts its own grace period',async t=>{
  const h=await open(t);
  h.appHidden(true);await h.expire();
  assert.equal(h.custom.editors.length,2);
  h.hide(true);await h.expire();
  assert.equal(h.custom.editors.length,0);
  h.appHidden(false);await tick();
  assert.equal(h.custom.editors.length,0);
  h.hide(false);await tick();
  assert.equal(h.custom.editors.length,2);
});

test('slow native note ready after grace is released once, without resetting the timer on layout',async t=>{
  const h=await open(t,'late-note');
  h.hide(true);t.mock.timers.tick(11_000);h.view.resize();
  t.mock.timers.tick(1_001);await tick();
  assert.deepEqual(h.destroyed,[source]);
  h.finishNote();await tick();
  assert.deepEqual(h.destroyed,[source,h.workspace.notesDocumentId]);
  assert.equal(h.custom.editors.length,0);
  h.hide(false);await tick();
  assert.equal(h.custom.editors.length,2);
});

test('shared note changes while hidden only reload the latest verified note on return',async t=>{
  const h=await open(t);
  const linked='20261115000000-link001';
  let reads=0;
  h.library.loadWorkspace=async()=>{reads++;return {...h.workspace,linkedNotesDocumentId:linked};};
  h.library.noteSelection=async()=>({documentId:linked,linked:true,title:'新笔记',defaultTitle:'默认'});
  h.library.notesOutline=async()=>[];
  h.hide(true);
  h.changed();await tick();h.changed();await tick();
  assert.equal(reads,0);
  assert.equal(h.roots.length,2);
  h.hide(false);await tick();
  assert.equal(reads,1);
  assert.deepEqual(h.roots,[source,h.workspace.notesDocumentId,linked]);
  assert.deepEqual(h.destroyed,[h.workspace.notesDocumentId]);
});

test('chapter navigation reuses the editor if native scrolling loads the target during the save',async t=>{
  const h=await open(t);
  const editor=h.custom.editors[0],scroller=editor.protyle.contentElement!;
  let saves=0;
  editor.flushPendingTransactions=async()=>{
    if(++saves===2){
      const block=h.doc.createElement('div');block.dataset.nodeId=h2;
      block.getBoundingClientRect=()=>({top:170,bottom:186}) as DOMRect;
      scroller.append(block);
    }
  };
  const select=h.doc.querySelector<HTMLSelectElement>('[data-reader-source-outline]')!;
  select.value=h2;select.dispatchEvent(new h.dom.window.Event('change'));await tick();
  assert.equal(saves,2);
  assert.equal(h.roots.filter(id=>id===source).length,1);
  assert.ok(h.custom.editors.includes(editor));
  assert.equal(scroller.scrollTop,170);
});

test('a missing block still mounts a fresh editor after the save',async t=>{
  const h=await open(t);
  const select=h.doc.querySelector<HTMLSelectElement>('[data-reader-source-outline]')!;
  select.value=h1;select.dispatchEvent(new h.dom.window.Event('change'));await tick();
  assert.equal(h.roots.filter(id=>id===source).length,2);
  assert.equal(h.destroyed.filter(id=>id===source).length,1);
});

test('a note check that resolves after hiding cannot mount a stale linked editor',async t=>{
  const h=await open(t);
  const linked='20261115000000-link001';
  let resume!:()=>void,reads=0;
  const pending=new Promise<void>(resolve=>{resume=resolve;});
  h.library.loadWorkspace=async()=>{
    if(++reads>1)return h.workspace;
    await pending;
    return {...h.workspace,linkedNotesDocumentId:linked};
  };
  h.library.noteSelection=async w=>({documentId:w.linkedNotesDocumentId??w.notesDocumentId,linked:!!w.linkedNotesDocumentId,title:'笔记',defaultTitle:'默认'});
  h.changed();await tick();
  assert.equal(reads,1);
  h.hide(true);resume();await tick();
  assert.equal(h.roots.length,2);
  h.hide(false);await tick();
  assert.equal(reads,2);
  assert.deepEqual(h.destroyed,[]);
});

test('a superseded map reference cannot scroll a newly arrived block or replace the editor',async t=>{
  const h=await open(t);
  const editor=h.custom.editors[0],scroller=editor.protyle.contentElement!;
  let current=true,release!:()=>void;
  editor.flushPendingTransactions=()=>new Promise<void>(resolve=>{release=resolve;});
  const jumping=h.view['locateReference']({kind:'block',documentId:source,blockId:h1,digest:'a'.repeat(64)},()=>current);
  await tick();current=false;
  const block=h.doc.createElement('div');block.dataset.nodeId=h1;
  block.getBoundingClientRect=()=>({top:180,bottom:198}) as DOMRect;
  scroller.append(block);
  release();await jumping;
  assert.equal(scroller.scrollTop,0);
  assert.equal(h.roots.length,2);
});

test('parking releases only the two retired native drag handlers, without dispatching dragend',async t=>{
  const h=await open(t,'native-drag');
  h.hide(true);await h.expire();
  assert.equal(h.custom.editors.length,0);
  assert.deepEqual(h.dragged,[]);
  h.hide(false);await tick();
  assert.equal(h.custom.editors.length,2);
  assert.equal(h.doc.addEventListener,h.add);
  assert.equal(Object.hasOwn(h.doc,'addEventListener'),false);
  h.doc.dispatchEvent(new h.dom.window.Event('dragend'));
  assert.deepEqual(h.dragged,['other tab','editor 3','editor 4']);
  h.view.dispose();await tick();
  h.doc.dispatchEvent(new h.dom.window.Event('dragend'));
  assert.equal(h.dragged.length,3);
});

test('opening directly in map mode defers notes and checks their current binding before the first reveal',async t=>{
  const h=await open(t,'map-first');
  assert.deepEqual(h.roots,[source]);
  const linked='20261115000000-link001';
  h.library.loadWorkspace=async()=>({...h.workspace,linkedNotesDocumentId:linked});
  h.library.noteSelection=async()=>({documentId:linked,linked:true,title:'外部笔记',defaultTitle:'默认'});
  h.library.notesOutline=async()=>[];
  await h.store.setMode('source-notes');await tick();
  assert.deepEqual(h.roots,[source,linked]);
  assert.deepEqual(h.destroyed,[]);
});

test('map view keeps notes across quick toggles then parks only the clean hidden editor',async t=>{
  const h=await open(t);
  const original=h.custom.editors[0];
  await h.store.setMode('source-map');t.mock.timers.tick(11000);
  await h.store.setMode('source-notes');await h.expire();
  assert.deepEqual(h.destroyed,[]);
  await h.store.setMode('source-map');await h.expire();
  assert.deepEqual(h.destroyed,[h.workspace.notesDocumentId]);
  assert.deepEqual(h.custom.editors,[original]);
  h.changed();await tick();
  assert.equal(h.roots.length,2);
  await h.store.setMode('three-column');await tick();
  assert.deepEqual(h.roots,[source,h.workspace.notesDocumentId,h.workspace.notesDocumentId]);
  assert.equal(h.custom.editors[0],original);
});

test('map view never parks notes with undo history, ongoing uploads or an unsuccessful flush',async t=>{
  const h=await open(t);
  const editor=h.custom.editors[1];
  for(const reason of ['undo','upload','failed']){
    editor.isUploading=()=>reason==='upload';
    Object.assign(editor.protyle,{undo:{undoStack:reason==='undo'?[{}]:[],redoStack:[]}});
    editor.flushPendingTransactions=async()=>{if(reason==='failed')throw Error('failed');};
    await h.store.setMode('source-map');await h.expire();
    assert.ok(h.custom.editors.includes(editor));
    await h.store.setMode('three-column');await tick();
  }
  assert.deepEqual(h.destroyed,[]);
});

test('revealing notes while parking awaits a transaction keeps the original editor',async t=>{
  const h=await open(t), editor=h.custom.editors[1];
  let resume!:()=>void;
  editor.flushPendingTransactions=()=>new Promise<void>(resolve=>{resume=resolve;});
  await h.store.setMode('source-map');await h.expire();
  assert.ok(resume);
  await h.store.setMode('three-column');resume();await tick();
  assert.deepEqual(h.destroyed,[]);
  assert.equal(h.custom.editors[1],editor);
});

test('one native resize per visible editor per frame, cancelled when hidden or disposed',async t=>{
  const h=await open(t),win=h.dom.window;
  await new Promise<void>(resolve=>win.requestAnimationFrame(()=>resolve()));
  const frames=new Map<number,FrameRequestCallback>();
  let id=0;
  win.requestAnimationFrame=cb=>{frames.set(++id,cb);return id;};
  win.cancelAnimationFrame=n=>{frames.delete(n);};
  const paint=()=>{for(const [n,cb] of frames){frames.delete(n);cb(0);}};
  Object.defineProperties(h.custom.element,{clientWidth:{value:1024},clientHeight:{value:768}});
  const counts=[0,0];
  h.custom.editors.forEach((editor,i)=>editor.resize=()=>{counts[i]++;});
  h.view.resize();h.view.resize();h.view.resize();
  assert.deepEqual(counts,[0,0]);
  paint();assert.deepEqual(counts,[1,1]);
  h.view.resize();h.hide(true);paint();
  assert.deepEqual(counts,[1,1]);
  h.hide(false);paint();assert.deepEqual(counts,[2,2]);
  h.view.resize();h.view.dispose();
  assert.equal(frames.size,0);
});
