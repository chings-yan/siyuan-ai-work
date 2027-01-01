import {answerNext} from './helpers/decision.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {MapAnnotationsPanel} from '../src/reader/map-annotations-panel.ts';
import {drainLocal} from '../src/work/local-journal.ts';
import {annotatedMap,type MapNote} from '../src/reader/map-annotations.ts';
import {readerMapsMarkup} from '../src/reader/maps-panel.ts';
import type {ReaderMapEditing} from '../src/reader/mindmap.ts';
import type {CanvasPresentation} from '../src/reader/map-canvas-state.ts';
import type {SavedWorkMap,WorkMapPort} from '../src/reader/work-map-types.ts';
import type {ReaderTreeNode} from '../src/reader/contracts.ts';
const workId='20261211000000-work001',sourceId='20261211000000-sour001',mapId='20261211000000-maps001';
const map:SavedWorkMap={schemaVersion:1,kind:'ai',mapDocumentId:mapId,sourceDocumentId:sourceId,workspaceId:'20261211000000-read001',workId,title:'合成 AI 图',sourceTitle:'合成原文',operationId:'10000000-0000-4000-8000-000000000001',agentIdentity:'a'.repeat(64),sourceSnapshotDigest:'b'.repeat(64),scope:{kind:'full-document'},generatedBy:{agent:{agentId:'x',profile:'default',connectionId:'hermes-a2a-local',installId:null},originChatId:'s',runId:'r',generatedAt:'2026-12-11T00:00:00Z'},tree:{id:'root',text:'核心问题',sourceRefs:[],children:[{id:'n2',text:'原文观点',sourceRefs:[],children:[]}]}};
const tick=async()=>{for(let i=0;i<8;i++)await new Promise<void>(r=>setImmediate(r));};
function fixture(data=new Map<string,unknown>(),allNotes=new Map<string,MapNote[]>()){
 const dom=new JSDOM('<main>'+readerMapsMarkup()+'</main>'),element=dom.window.document.querySelector('main')!;
 let tree:ReaderTreeNode|undefined,editing:ReaderMapEditing|undefined,presentation:CanvasPresentation|undefined,saves=0,fail=false,failDraft=false;
 const storage={loadData:async(k:string)=>structuredClone(data.get(k)),saveData:async(k:string,v:unknown)=>{if(failDraft)throw Error('合成草稿存储失败');data.set(k,structuredClone(v));}};
 const service={load:async()=>structuredClone(map),loadNotes:async(work:string,id:string)=>({workId:work,mapDocumentId:id,sourceDocumentId:sourceId,notes:structuredClone(allNotes.get(id)??[])}),saveNote:async(work:string,id:string,c:any)=>{if(fail)throw Error('合成保存失败');saves++;const notes=[...(allNotes.get(id)??[]).filter(n=>n.id!==c.note.id),structuredClone(c.note)];allNotes.set(id,notes);return {workId:work,mapDocumentId:id,sourceDocumentId:sourceId,notes};}} as unknown as WorkMapPort;
 const panel=new MapAnnotationsPanel({element,workId,sourceId,storage,service,render:(t,e,_focus,p)=>{tree=t;editing=e;presentation=p;},locate:()=>{}});
 const click=(s:string)=>element.querySelector<HTMLButtonElement>(s)!.click();
 const input=(text:string)=>{const el=element.querySelector<HTMLTextAreaElement>('textarea')!;el.value=text;el.dispatchEvent(new dom.window.Event('input'));};
 return {panel,dom,element,storage,data,allNotes,click,input,get tree(){return tree!;},get editing(){return editing!;},get presentation(){return presentation!;},get saves(){return saves;},failSave:()=>{fail=true;},failDraft:()=>{failDraft=true;},close:()=>{panel.dispose();dom.window.close();}};
}

test('a preview and a foreign map do not duplicate the AI tab with disabled annotation controls',async()=>{
 const h=fixture(),modes=h.element.querySelector<HTMLElement>('.reader-annotation-modes')!;
 try{
  h.panel.preview();
  assert.equal(modes.hidden,true);
  await h.panel.show({...map,sourceDocumentId:'other'});
  assert.equal(modes.hidden,true);
  await h.panel.show(map);
  assert.equal(modes.hidden,false);
  assert.equal(modes.querySelector('[data-map-notes-view=notes]')!.textContent,'图上批注');
 }finally{h.close();}
});
test('AI node sprouts a personal branch, nested thoughts and edits; plain view leaves AI snapshot unchanged',async()=>{
 const h=fixture(),before=JSON.stringify(map);await h.panel.show(map);
 try{
  assert.equal(Boolean(h.editing),false);h.click('[data-map-notes-view=notes]');h.editing.select(map.tree.children[0]);h.click('[data-map-note-add]');h.input('我理解为…');await tick();h.click('[data-map-note-save]');await tick();
  let thought=h.tree.children[0].children[0];assert.equal(thought.text,'我理解为…');assert.equal(h.allNotes.get(mapId)![0].parentId,'n2');assert.ok(h.editing.personalIds!.has(thought.id));
  h.editing.add!(thought);h.input('我的例子');await tick();h.click('[data-map-note-save]');await tick();assert.equal(h.tree.children[0].children[0].children[0].text,'我的例子');
  thought=h.tree.children[0].children[0];h.editing.edit(thought);h.input('修改理解');await tick();h.click('[data-map-note-save]');await tick();assert.equal(h.tree.children[0].children[0].text,'修改理解');
  h.click('[data-map-notes-view=plain]');assert.equal(Boolean(h.editing),false);assert.deepEqual(h.tree,map.tree);assert.equal(JSON.stringify(map),before);
  h.click('[data-map-notes-view=notes]');assert.equal(h.tree.children[0].children[0].text,'修改理解');
 }finally{h.close();}
});

test('draft survives switching maps and reopening, without attaching to the new map',async()=>{
 const data=new Map<string,unknown>(),notes=new Map<string,MapNote[]>();const h=fixture(data,notes);await h.panel.show(map);
 h.click('[data-map-notes-view=notes]');h.editing.add!(map.tree);h.input('尚未完成的想法');await h.panel.flush();
 const other={...map,mapDocumentId:'20261211000000-maps002',operationId:'20000000-0000-4000-8000-000000000001'};await h.panel.show(other);assert.deepEqual(h.tree,other.tree);assert.equal(h.saves,0);h.close();
 const reopen=fixture(data,notes);try{await reopen.panel.show(map);assert.equal(reopen.element.querySelector<HTMLTextAreaElement>('textarea')!.value,'尚未完成的想法');reopen.click('[data-map-note-save]');await tick();assert.equal(notes.get(mapId)?.[0].text,'尚未完成的想法');assert.equal(notes.has(other.mapDocumentId),false);}finally{reopen.close();}
});

test('a second map window can change the view without deleting a fresh draft or replacing it with a different thought',async t=>{
 const data=new Map<string,unknown>(),a=fixture(data),b=fixture(data);
 t.after(a.close);t.after(b.close);
 await Promise.all([a.panel.show(map),b.panel.show(map)]);
 a.click('[data-map-notes-view=notes]');a.editing.add!(map.tree);a.input('先保存的理解');
 await a.panel.flush();
 const key='reader-map-annotations-ui-v1-'+mapId;
 const original=structuredClone(data.get(key));
 b.click('[data-map-notes-view=notes]');await b.panel.flush();
 assert.deepEqual(data.get(key),original);
 b.editing.add!(map.tree.children[0]);b.input('另一个窗口的独立理解');
 await assert.rejects(b.panel.flush(),/其他窗口/);
 assert.deepEqual(data.get(key),original);
 assert.equal(b.element.querySelector('textarea')!.value,'另一个窗口的独立理解');
 assert.equal(b.saves,0);
});

test('a stale map draft cannot commit a branch after another window edits the same text',async t=>{
 const data=new Map<string,unknown>(),a=fixture(data),b=fixture(data);
 t.after(a.close);t.after(b.close);
 await a.panel.show(map);
 a.click('[data-map-notes-view=notes]');a.editing.add!(map.tree);a.input('第一稿');
 await a.panel.flush();await b.panel.show(map);
 a.input('第二稿');await a.panel.flush();
 const before=structuredClone(data);
 b.click('[data-map-note-save]');await tick();
 assert.equal(b.saves,0);
 assert.deepEqual(data,before);
 assert.match(b.element.querySelector('[data-map-note-status]')!.textContent!,/其他窗口/);
 assert.equal(b.element.querySelector('textarea')!.value,'第一稿');
 const discard=answerNext(b.dom.window.document);
 b.click('[data-map-note-discard]');await discard;await b.panel.flush();
 assert.deepEqual(data,before,'discarding a local conflict must not erase the other draft');
 await b.panel.show(map);
 assert.equal(b.element.querySelector('textarea')!.value,'第二稿');
});

test('immediate teardown drains the final map draft before a new panel opens',async t=>{
 const data=new Map<string,unknown>(),a=fixture(data);
 t.after(a.close);
 await a.panel.show(map);
 a.click('[data-map-notes-view=notes]');a.editing.add!(map.tree);await a.panel.flush();
 let release!:()=>void;
 const waiting=new Promise<void>(resolve=>{release=resolve;});
 const save=a.storage.saveData;
 a.storage.saveData=async(k,v)=>{await waiting;await save(k,v);};
 a.input('　');a.input('　未完成');a.input('　未完成的图上想法');
 a.panel.dispose();
 let drained=false;
 const done=drainLocal(a.storage).then(()=>{drained=true;});
 try{await tick();assert.equal(drained,false);}
 finally{release();await done;}
 const b=fixture(data);t.after(b.close);
 await b.panel.show(map);
 assert.equal(b.element.querySelector('textarea')!.value,'　未完成的图上想法');
 assert.equal(b.saves,0);
});

test('failed native write keeps draft and does not paint an unsaved branch as saved',async()=>{
 const h=fixture();await h.panel.show(map);try{h.click('[data-map-notes-view=notes]');h.editing.add!(map.tree);h.input('不能丢失');await tick();h.failSave();h.click('[data-map-note-save]');await tick();assert.deepEqual(h.tree,map.tree);assert.match(h.element.textContent!,/合成保存失败/);assert.equal(h.element.querySelector<HTMLTextAreaElement>('textarea')!.value,'不能丢失');assert.equal((h.data.get('reader-map-annotations-ui-v1-'+mapId) as any).draft.text,'不能丢失');}finally{h.close();}
});

test('unrecognized draft is not overwritten and a different source cannot receive notes',async()=>{
 const h=fixture();h.data.set('reader-map-annotations-ui-v1-'+mapId,{schemaVersion:99});await h.panel.show(map);try{assert.match(h.element.textContent!,/停止覆盖/);assert.deepEqual(h.data.get('reader-map-annotations-ui-v1-'+mapId),{schemaVersion:99});await h.panel.show({...map,sourceDocumentId:'20261211000000-sour002'});assert.match(h.element.textContent!,/其他资料/);assert.equal(h.saves,0);}finally{h.close();}
});

test('IME composition does not submit; empty draft can be discarded without removing saved notes',async()=>{
 const h=fixture();await h.panel.show(map);try{h.click('[data-map-notes-view=notes]');h.editing.add!(map.tree);h.click('[data-map-note-discard]');assert.equal(h.element.querySelector<HTMLElement>('.reader-annotation-editor')!.hidden,true);h.editing.add!(map.tree);h.input('中文输入');const field=h.element.querySelector('textarea')!;field.dispatchEvent(new h.dom.window.CompositionEvent('compositionstart'));h.click('[data-map-note-save]');assert.equal(h.saves,0);field.dispatchEvent(new h.dom.window.CompositionEvent('compositionend'));await tick();h.click('[data-map-note-save]');await tick();assert.equal(h.saves,1);}finally{h.close();}
});

test('native commit with a lost draft-clear acknowledgement recovers without duplicating the branch',async()=>{
 const h=fixture();const note:MapNote={id:'note-30000000-0000-4000-8000-000000000001',parentId:'root',text:'已保存的想法',revision:1};h.allNotes.set(mapId,[note]);h.data.set('reader-map-annotations-ui-v1-'+mapId,{schemaVersion:1,workId,mapId,operationId:map.operationId,showNotes:true,draft:{id:note.id,parentId:note.parentId,text:note.text,previous:null}});
 try{await h.panel.show(map);await tick();assert.equal((h.data.get('reader-map-annotations-ui-v1-'+mapId) as any).draft,null);assert.equal(h.tree.children.filter(n=>n.id===note.id).length,1);assert.equal(h.saves,0);}finally{h.close();}
});

test('cyclic and orphaned branches are refused instead of being silently dropped',()=>{
 const a:MapNote={id:'note-40000000-0000-4000-8000-000000000001',parentId:'foreign',text:'想法',revision:1};
 assert.throws(()=>annotatedMap(map,[a]));assert.throws(()=>annotatedMap(map,[{...a,parentId:a.id}]));
 const b={...a,id:'note-40000000-0000-4000-8000-000000000002',parentId:a.id};assert.throws(()=>annotatedMap(map,[{...a,parentId:b.id},b]));
});

test('navigation is blocked during composition and failed draft writes, without losing text',async()=>{
 const h=fixture();await h.panel.show(map);try{h.click('[data-map-notes-view=notes]');h.editing.add!(map.tree);h.input('保存前的文字');await tick();const field=h.element.querySelector('textarea')!;field.dispatchEvent(new h.dom.window.CompositionEvent('compositionstart'));await assert.rejects(h.panel.flush(),/中文输入/);field.dispatchEvent(new h.dom.window.CompositionEvent('compositionend'));await tick();h.failDraft();h.input('不可丢失的文字');await tick();await assert.rejects(h.panel.flush(),/草稿存储失败/);assert.equal(field.value,'不可丢失的文字');assert.match(h.element.textContent!,/草稿保存失败/);}finally{h.close();}
});


test('canvas position is shared between plain and annotated views and bound to this exact saved map',async()=>{
 const h=fixture();await h.panel.show(map);
 try{
  const positions={root:{x:120,y:90},n2:{x:600,y:140}},view={x:25,y:15,scale:.8};
  h.presentation.change({positions,view});await h.panel.flush();h.click('[data-map-notes-view=notes]');
  assert.deepEqual(h.presentation.layout.positions,positions);assert.deepEqual(h.presentation.layout.view,view);
  assert.equal(h.saves,0);assert.deepEqual(h.tree,map.tree);
  h.panel.hide();await h.panel.show(map);assert.deepEqual(h.presentation.layout.positions,positions);
  assert.equal((h.data.get('reader-map-views-v1-'+mapId) as any).operationId,map.operationId);
 }finally{h.close();}
});

test('switching saved map layouts retains the legacy free layout, mode and per-view positions after reload',async()=>{
 const data=new Map<string,unknown>();const legacy={schemaVersion:1,workId,mapId,operationId:map.operationId,positions:{root:{x:333,y:77}},view:{x:1,y:2,scale:.7}};data.set('reader-map-canvas-v1-'+mapId,legacy);
 const h=fixture(data);try{await h.panel.show(map);assert.equal(h.presentation.mode,'free');
  h.presentation.selectMode!('tree');h.presentation.change({positions:{root:{x:20,y:40}},view:{x:4,y:6,scale:1}});await h.panel.flush();
  h.presentation.selectMode!('outline');h.presentation.change({positions:{root:{x:0,y:0}},view:null});await h.panel.flush();
  h.presentation.selectMode!('free');assert.deepEqual(h.presentation.layout,legacy);assert.deepEqual(data.get('reader-map-canvas-v1-'+mapId),legacy);
  h.presentation.selectMode!('tree');await h.panel.flush();h.panel.hide();await h.panel.show(map);
  assert.equal(h.presentation.mode,'tree');assert.deepEqual(h.presentation.layout.positions,{root:{x:20,y:40}});
  h.click('[data-map-notes-view=notes]');assert.equal(h.presentation.mode,'tree');
 }finally{h.close();}
});

test('unknown canvas state stays byte-for-byte equivalent and never enables overwriting it',async()=>{
 const h=fixture();const record={schemaVersion:99,positions:{n2:{x:1,y:2}},unknown:'keep'};h.data.set('reader-map-canvas-v1-'+mapId,record);
 try{await h.panel.show(map);assert.match(h.element.textContent!,/原记录已保留/);assert.deepEqual(h.data.get('reader-map-canvas-v1-'+mapId),record);assert.equal(h.saves,0);}finally{h.close();}
});

const choice=(i:number,parentId='n2'):MapNote=>({id:'note-10000000-0000-4000-8000-'+String(i).padStart(12,'0'),parentId,text:'个人想法'+i,revision:1});
const deckKey='reader-map-review-v1-'+mapId;
function reviewFixture(count:number){
 const notes=Array.from({length:count},(_,i)=>choice(i+1));
 const deck={schemaVersion:1,workId,mapDocumentId:mapId,sourceDocumentId:sourceId,operationId:map.operationId,ids:notes.map(note=>note.id)};
 const h=fixture(new Map([[deckKey,deck]]),new Map([[mapId,notes]]));
 const card=h.element.querySelector<HTMLElement>('[data-map-review]')!;
 const open=async()=>{h.click('[data-map-note-deck]');await h.panel.flush();};
 const next=()=>{h.click('[data-map-review-reveal]');h.click('[data-map-review-next]');};
 const locate=async()=>{h.click('[data-map-review-reveal]');h.click('[data-map-review-locate]');await h.panel.flush();};
 return {h,notes,deck,card,open,next,locate};
}

test('第 4 张翻面定位后继续原题，保留轮次，完成后从首张开始，不新增复习存储',async()=>{
 const {h,notes,deck,card,open,next,locate}=reviewFixture(6);
 try{
  await h.panel.show(map);await open();
  next();next();next();h.click('[data-map-review-continue]');await locate();
  assert.equal(h.editing.selectedId,notes[3].id);
  notes[3].text='更新过的分支';notes[3].revision++;
  await open();
  assert.match(card.textContent!,/4 \/ 6/);assert.match(card.textContent!,/更新过的分支/);
  assert.equal(h.dom.window.document.activeElement,card.querySelector('[data-map-review-next]'));
  h.click('[data-map-review-next]');await locate();await open();
  assert.match(card.textContent!,/5 \/ 6.*个人想法5/);
  h.click('[data-map-review-next]');next();
  assert.match(card.textContent!,/回顾了 3 条/);h.click('[data-map-review-done]');
  await open();assert.match(card.textContent!,/1 \/ 6/);assert.doesNotMatch(card.textContent!,/个人想法1/);
  assert.deepEqual(h.data.get(deckKey),deck);
  assert.deepEqual([...h.data.keys()],[deckKey,'reader-map-annotations-ui-v1-'+mapId]);
 }finally{h.close();}
});

test('定位后按分支重新核对题卡，删除分支、主动退出或切换导图不复用旧题',async()=>{
 const {h,notes,deck,card,open,next,locate}=reviewFixture(4);
 try{
  await h.panel.show(map);await open();next();await locate();
  deck.ids=[notes[3].id,notes[2].id,notes[1].id,notes[0].id];
  await open();assert.match(card.textContent!,/3 \/ 4.*个人想法2/);
  h.click('[data-map-review-locate]');notes.splice(1,1);await open();
  assert.match(card.textContent!,/1 \/ 3/);assert.ok(card.querySelector('[data-map-review-reveal]'));
  next();await locate();await open();assert.match(card.textContent!,/2 \/ 3.*个人想法3/);
  h.click('[data-map-review-close]');await open();
  assert.match(card.textContent!,/1 \/ 3/);next();await locate();
  await h.panel.show({...map,mapDocumentId:'20261211000000-maps002'});
  await h.panel.show(map);await open();assert.match(card.textContent!,/1 \/ 3/);
  assert.ok(card.querySelector('[data-map-review-reveal]'));
 }finally{h.close();}
});

test('marked personal branches become offline recall cards bound to this saved graph without duplicating the text',async()=>{
 const set=[choice(1),choice(2,choice(1).id)],h=fixture(new Map(),new Map([[mapId,set]]));
 try{
  await h.panel.show(map);h.click('[data-map-notes-view=notes]');
  h.editing.select(h.tree.children[0].children[0].children[0]);h.click('[data-map-note-mark]');await h.panel.flush();
  const value=h.data.get(deckKey) as any;assert.deepEqual(value.ids,[set[1].id]);assert.equal(JSON.stringify(value).includes('个人想法'),false);
  set[1].text='编辑过的笔记 <img onerror=x>';set[1].revision++;
  await h.panel.show(map);h.click('[data-map-note-deck]');await tick();
  const card=h.element.querySelector<HTMLElement>('[data-map-review]')!;
  assert.equal(card.hidden,false);assert.match(card.textContent!,/个人想法1/);assert.doesNotMatch(card.textContent!,/编辑过/);
  h.click('[data-map-review-reveal]');assert.match(card.textContent!,/编辑过/);assert.equal(card.querySelector('img'),null);
  h.click('[data-map-review-locate]');assert.equal(card.hidden,true);assert.equal(h.editing.selectedId,set[1].id);
  h.click('[data-map-note-mark]');await h.panel.flush();assert.deepEqual((h.data.get(deckKey) as any).ids,[]);assert.equal(h.saves,0);
 }finally{h.close();}
});
test('graph review keeps unknown data intact and does not expose stale cards on a different map',async()=>{
 const h=fixture(new Map([[deckKey,{schemaVersion:9}]]),new Map([[mapId,[choice(1)]]]));
 try{
  await h.panel.show(map);h.click('[data-map-notes-view=notes]');h.editing.select(h.tree.children[0].children[0]);
  h.click('[data-map-note-mark]');await tick();assert.deepEqual(h.data.get(deckKey),{schemaVersion:9});
  assert.equal(h.element.querySelector<HTMLButtonElement>('[data-map-note-deck]')!.hidden,true);
  h.data.delete(deckKey);await h.panel.show(map);h.editing.select(h.tree.children[0].children[0]);h.click('[data-map-note-mark]');await h.panel.flush();
  h.click('[data-map-note-deck]');await h.panel.show({...map,operationId:'other'});await tick();
  assert.equal(h.element.querySelector<HTMLElement>('[data-map-review]')!.hidden,true);assert.equal(h.element.querySelector<HTMLButtonElement>('[data-map-note-deck]')!.hidden,true);
  assert.equal(h.saves,0);
 }finally{h.close();}
});
test('four marked thoughts take two deliberate rounds, opening cards revalidates deleted branches',async()=>{
 const h=fixture(new Map(),new Map([[mapId,[1,2,3,4].map(i=>choice(i))]]));
 try{
  await h.panel.show(map);h.click('[data-map-notes-view=notes]');
  for(const item of h.tree.children[0].children){h.editing.select(item);h.click('[data-map-note-mark]');await h.panel.flush();}
  h.click('[data-map-note-deck]');await tick();
  for(let i=1;i<=3;i++){h.click('[data-map-review-reveal]');assert.match(h.element.querySelector('[data-map-review]')!.textContent!,new RegExp('个人想法'+i));h.click('[data-map-review-next]');}
  assert.match(h.element.querySelector('[data-map-review]')!.textContent!,/本轮完成/);h.click('[data-map-review-continue]');h.click('[data-map-review-reveal]');assert.match(h.element.querySelector('[data-map-review]')!.textContent!,/个人想法4/);
  h.click('[data-map-review-close]');h.allNotes.set(mapId,[]);h.click('[data-map-note-deck]');await tick();
  assert.equal(h.element.querySelector<HTMLElement>('[data-map-review]')!.hidden,true);assert.equal((h.data.get(deckKey) as any).ids.length,4);
 }finally{h.close();}
});


test('a saved thought edit refreshes its projection and a failed mark never fabricates a deck',async()=>{
 const h=fixture(new Map(),new Map([[mapId,[choice(1)]]]));
 try{
  await h.panel.show(map);h.click('[data-map-notes-view=notes]');
  h.editing.edit(h.tree.children[0].children[0]);h.input('新的想法');h.click('[data-map-note-save]');await h.panel.flush();await tick();
  assert.equal(h.tree.children[0].children[0].text,'新的想法');
  h.editing.select(h.tree.children[0].children[0]);h.failDraft();h.click('[data-map-note-mark]');await h.panel.flush();
  assert.equal(h.element.querySelector<HTMLElement>('[data-map-note-deck]')!.hidden,true);assert.equal(h.data.has(deckKey),false);
  assert.match(h.element.querySelector('[data-map-note-status]')!.textContent!,/失败/);
  assert.equal(h.saves,1);
 }finally{h.close();}
});

test('discarding an annotation requires approval for the unchanged draft',async()=>{
 const h=fixture();
 try{
  await h.panel.show(map);h.click('[data-map-notes-view=notes]');h.editing.add!(map.tree);h.input('旧想法');
  const editor=h.element.querySelector<HTMLElement>('.reader-annotation-editor')!;
  const stale=answerNext(h.dom.window.document);h.click('[data-map-note-discard]');h.input('新想法');
  await stale;await tick();assert.equal(editor.hidden,false);assert.equal(editor.querySelector('textarea')!.value,'新想法');
  const accept=answerNext(h.dom.window.document);h.click('[data-map-note-discard]');await accept;await tick();
  assert.equal(editor.hidden,true);
 }finally{h.close();}
});

test('an immediate map refresh cannot pair the cleared draft with a pre-commit branch list',async t=>{
 const h=fixture();t.after(h.close);
 await h.panel.show(map);
 h.click('[data-map-notes-view=notes]');h.editing.add!(map.tree);
 h.input('提交后立即刷新');await h.panel.flush();
 h.click('[data-map-note-save]');
 await h.panel.show(map);
 assert.equal(h.saves,1);
 assert.equal(h.tree.children.at(-1)?.text,'提交后立即刷新');
 assert.equal(h.element.querySelector<HTMLElement>('.reader-annotation-editor')!.hidden,true);
});
