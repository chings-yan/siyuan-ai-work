import assert from 'node:assert/strict';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import {fixture,source,operationA,h1,h2} from './helpers/reader-native-fixture.ts';
import {outlineLines,mapLines,patternLines,validatePlan,type NotebookPlan} from '../src/reader/notebook.ts';
import {NOTEBOOK_ATTR} from '../src/reader/note-selection.ts';
import {notebookDialog} from '../src/reader/notebook-dialog.ts';
import {notebookMaps} from '../src/reader/notebook-maps.ts';
import {storedPatterns,savePattern} from '../src/reader/notebook-patterns.ts';
import type {ReaderTreeNode} from '../src/reader/contracts.ts';
import type {WorkMapPort} from '../src/reader/work-map-types.ts';

const yes=()=>true;
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const node=(text:string,...children:ReaderTreeNode[]):ReaderTreeNode=>({text,id:text,sourceRefs:[],children});
const tree=node('中心',node('分支一',node('子项',node('原文依据'))),node('分支二'));
async function setup(){
  const f=fixture('outline'),lib=f.library();
  const w=await lib.createWorkspace(source,'原文',operationA);
  const outline=outlineLines(await lib.sourceOutline(source));
  return {f,w,lib,outline};
}
test('top-level outline accepts a flat legacy book, a real native hierarchy and mixed flat H2/H3',async()=>{
  const {outline}=await setup();
  assert.deepEqual(outline,[{level:1,sourceId:h1,text:'第一章'}]);
  const headings=['序言','第一部分 自我','第1章 初识','第2章 辨析','附录'].map((text,i)=>({text,id:'h'+i,parentId:null,level:2}));
  assert.deepEqual(outlineLines(headings).map(h=>h.text),['序言','第一部分 自我','附录']);
  assert.deepEqual(outlineLines([headings[0],{...headings[1],parentId:'h0'},headings[2]]).map(h=>h.text),['序言','第1章 初识']);
});
test('map projections omit the center and levels below the requested depth; no source bindings',()=>{
  assert.deepEqual(mapLines(tree,1),[{level:1,text:'分支一'},{level:1,text:'分支二'}]);
  assert.deepEqual(mapLines(tree,2),[{level:1,text:'分支一'},{level:2,text:'子项'},{level:1,text:'分支二'}]);
  assert.equal(tree.children[0].children[0].children.length,1);
  assert.equal(mapLines(node('中心',node('一行\n二行')),1)[0].text,'一行 二行');
});
test('creating, reopening, switching and restoring all four forms leave the original note and article alone',async()=>{
  const {f,w,lib,outline}=await setup();
  const history=()=>[...f.blocks.values()].filter(b=>[source,w.notesDocumentId].includes(b.root));
  const before=structuredClone(history());
  let current=w;
  const plans:NotebookPlan[]=[
    {title:'我的目录',kind:'outline',lines:outline},{title:'手写',kind:'blank',lines:[]},
    {title:'导图',kind:'map',lines:mapLines(tree,2)},
    {title:'自选',kind:'template',lines:patternLines('我的问题\n## 我的例子\n总结')}
  ];
  for(const [i,plan] of plans.entries()){
    f.state.loseCreate=true;
    const entry=await lib.createNotebook(current,plan,yes);
    assert.equal((await lib.loadWorkspace(w.workspaceId)).linkedNotesDocumentId,current.linkedNotesDocumentId);
    current=await lib.setNoteSelection(current,entry.documentId,yes);
    const selection=await f.library().noteSelection(current);
    assert.equal(selection.notebookKind,plan.kind);
    const headings=await lib.notesOutline(current);
    assert.deepEqual(headings.map(h=>[h.text,h.level,h.sourceHeadingId]),plan.lines.map(l=>[l.text,l.level,l.sourceId??null]));
    const blockList=[...f.blocks.values()].filter(b=>b.root===entry.documentId);
    assert.equal(blockList.filter(b=>b.type==='p').length,plan.lines.length||1);
    assert.equal((await lib.listNotebooks(current)).length,i+1);
    if(plan.kind==='outline'){
      const item=(await lib.sourceOutline(source))[0];
      assert.equal(await lib.ensureSectionNote(current,item,yes),headings[0].id);
      assert.equal(headings[0].emptySection,true);
      blockList[1].content=blockList[1].markdown='我的观察';
      assert.equal((await lib.notesOutline(current))[0].excerpt,'我的观察');
    }
    if(plan.kind==='template'||plan.kind==='map'){
      assert.equal(headings[0].emptySection,true);
      blockList[1].content=blockList[1].markdown='';
      assert.equal((await lib.notesOutline(current))[0].emptySection,true);
      blockList[1].markdown='![图示](assets/example.png)';
      assert.equal((await lib.notesOutline(current))[0].emptySection,undefined);
      blockList[1].markdown='';
      blockList[0].content='我自己写的标题';
      assert.equal((await lib.notesOutline(current))[0].emptySection,undefined);
    }
    if(plan.kind==='blank'){
      const item=(await lib.sourceOutline(source))[1];
      await lib.ensureSectionNote(current,item,yes);
      assert.equal((await lib.notesOutline(current))[0].sourceHeadingId,h2);
    }
  }
  await lib.setNoteSelection(current,null,yes);
  assert.deepEqual(history(),before);
  assert.equal((await lib.noteSelection(w)).documentId,w.notesDocumentId);
});
test('changing the source, stale tabs, fabricated IDs or a stale link cannot create or select a notebook',async()=>{
  const {f,w,lib,outline}=await setup();
  const plan:NotebookPlan={kind:'outline',title:'新笔记',lines:outline};
  const count=f.state.createCalls;
  await assert.rejects(lib.createNotebook(w,plan,()=>false));
  await assert.rejects(lib.createNotebook(w,{...plan,lines:[{...outline[0],sourceId:h2}]},yes));
  f.blocks.get(h1)!.content='标题改了';
  await assert.rejects(lib.createNotebook(w,plan,yes),/目录已变化/);
  assert.equal(f.state.createCalls,count);
  const note=await lib.createNotebook(w,{kind:'blank',title:'新笔记',lines:[]},yes);
  const doc=f.docs.get(note.documentId)!;
  doc.attrs[NOTEBOOK_ATTR]=doc.attrs[NOTEBOOK_ATTR].replace(w.notesDocumentId,source);
  assert.deepEqual(await lib.listNotebooks(w),[]);
  await assert.rejects(lib.setNoteSelection(w,doc.id,yes));
  assert.equal((await lib.noteSelection(w)).linked,false);
});
test('templates are data only; duplicate and invalid lines do not overwrite saved patterns',async()=>{
  const {f}=await setup(),storage=f.options.storage;
  const custom={name:'阅读框架',body:'观察\n## 证据\n实践'};
  await savePattern(storage,custom);
  await assert.rejects(savePattern(storage,{...custom,body:'覆盖'}),/同名/);
  assert.deepEqual(await storedPatterns(storage),[custom]);
  assert.throws(()=>patternLines('### 过深'));
  assert.throws(()=>validatePlan({kind:'template',title:'样例',lines:patternLines('## 孤立二级')}));
  assert.throws(()=>validatePlan({kind:'template',title:'样例',lines:[{level:1,text:'伪造',sourceId:h1}]}));
});
test('notebook maps never fall back to the book outline, even without any AI maps',async()=>{
  const {lib,w}=await setup();
  let reads=0;
  lib.loadOutlineMap=async()=>{reads++;throw Error('unexpected book map');};
  lib.listAiMaps=async()=>[];
  const maps={list:async()=>[],current:async()=>null} as unknown as WorkMapPort;
  for(const workId of ['work',undefined]){
    const entries=await notebookMaps({library:lib,workspace:w,maps,workId,pdf:false});
    assert.deepEqual(entries.items,[]);
  }
  assert.equal(reads,0);
});
test('map input ignores other books, foreign drafts and mismatched PDF scopes and loads only on demand',async()=>{
  const {lib,w}=await setup();
  let read=0;
  const base={workId:'work',workspaceId:w.workspaceId,sourceDocumentId:source,mapDocumentId:'test',title:'合成',tree,generatedBy:{agent:{}}};
  const maps={list:async()=>[base,{...base,sourceDocumentId:'foreign'},{...base,workspaceId:'foreign'}],
    current:async()=>({...base,state:'preview',preview:{...base,sourceDocumentId:'foreign'}}),
    load:async()=>{read++;return {...base,kind:'ai',scope:{kind:'pdf-pages'}};}
  } as unknown as WorkMapPort;
  const result=await notebookMaps({library:lib,workspace:w,maps,workId:'work',pdf:false});
  assert.deepEqual(result.items.map(i=>i.id),['test']);
  assert.equal(read,0);
  await assert.rejects(result.items[0].read(),/不匹配/);
  assert.equal(read,1);
  const pdf=await notebookMaps({library:lib,workspace:w,maps,workId:'work',pdf:true});
  assert.equal(await pdf.items[0].read(),tree);
});
test('use an AI preview or a verified saved AI map, reject disguised outlines and unrelated workspaces',async()=>{
  const {lib,w}=await setup();
  const base={workId:'work',workspaceId:w.workspaceId,sourceDocumentId:source,title:'AI 问题',operationId:'op',tree,generatedBy:{agent:{}}};
  const saved={...base,kind:'ai',mapDocumentId:'saved',scope:{kind:'full-document'}};
  const maps={current:async()=>({...base,state:'preview',preview:base}),list:async()=>[saved],
    load:async()=>saved} as unknown as WorkMapPort;
  const list=await notebookMaps({library:lib,workspace:w,maps,workId:'work',pdf:false});
  assert.deepEqual(list.items.map(i=>i.id),['preview','saved']);
  assert.equal(await list.items[0].read(),tree);
  assert.equal(await list.items[1].read(),tree);
  saved.kind='outline';
  await assert.rejects(list.items[1].read(),/不匹配/);
  lib.listAiMaps=async()=>[saved];
  lib.loadAiMap=async()=>saved as any;
  const legacy=await notebookMaps({library:lib,workspace:w,pdf:false});
  await assert.rejects(legacy.items[0].read(),/不匹配/);
  saved.kind='ai';
  assert.equal(await legacy.items[0].read(),tree);
  saved.workspaceId='other';
  await assert.rejects(legacy.items[0].read(),/不匹配/);
});
test('empty AI source blocks creation, allows a refresh, and opens setup only on request',async t=>{
  const dom=new JSDOM('<body/>');t.after(()=>dom.window.close());
  let setup=0,writes=0,reads=0;
  const dialog=notebookDialog({document:dom.window.document,article:'书',current:'默认',outline:[{text:'目录',level:1,sourceId:h1}],
    maps:async()=>({items:[],warning:++reads===1?'暂时无法读取。':''}),close:()=>{},
    openAiMap:()=>{setup++;},submit:async()=>{writes++;}});
  dom.window.document.body.append(dialog);
  const q=(attr:string)=>dialog.querySelector<HTMLButtonElement>('[data-nb-'+attr+']')!;
  assert.equal(q('kind=map').textContent,'AI 导图');
  q('kind=map').click();await tick();
  assert.equal(q('create').disabled,true);
  assert.match(q('preview').textContent!,/暂时无法读取/);
  q('retry').click();await tick();
  assert.equal(reads,2);
  assert.match(q('preview').textContent!,/没有.*AI 导图/);
  assert.equal(q('preview').textContent!.includes('目录'),false);
  assert.equal(q('create').disabled,true);
  assert.equal(setup,0);
  q('open-map').click();
  assert.equal(setup,1);assert.equal(writes,0);
});
test('the AI canvas uses exactly the visible snapshot without reading the catalog again',async t=>{
  const dom=new JSDOM('<body/>');t.after(()=>dom.window.close());
  let catalogs=0;
  const plans:NotebookPlan[]=[];
  const dialog=notebookDialog({document:dom.window.document,article:'书',current:'原笔记',outline:[],close:()=>{},
    initialMap:{id:'preview',label:'AI 预览 · 我的问题',read:async()=>tree},
    maps:async()=>{catalogs++;return {items:[],warning:''};},submit:async plan=>{plans.push(plan);}});
  dom.window.document.body.append(dialog);await tick();
  const q=(attr:string)=>dialog.querySelector<HTMLButtonElement>('[data-nb-'+attr+']')!;
  assert.equal(q('kind=map').getAttribute('aria-pressed'),'true');
  assert.equal(q('map').hidden,true);
  assert.equal(q('source').textContent,'AI 预览 · 我的问题');
  q('depth="2"').click();q('create').click();await tick();
  assert.equal(catalogs,0);
  assert.deepEqual(plans,[{kind:'map',title:'书 · AI 导图笔记',lines:mapLines(tree,2)}]);
});
test('a pending preview can be refreshed and incompatible PDF material never supplies headings',async t=>{
  const dom=new JSDOM('<body/>');t.after(()=>dom.window.close());
  const {lib,w}=await setup();
  const base={workId:'work',workspaceId:w.workspaceId,sourceDocumentId:source,title:'图',kind:'ai',generatedBy:{agent:{}},tree};
  const doc={...base,mapDocumentId:'doc',scope:{kind:'full-document'}};
  const pdf={...base,mapDocumentId:'pdf',scope:{kind:'pdf-pages'},tree:node('PDF',node('扫描页'))};
  let complete=false;
  const reads:string[]=[];
  const maps={current:async()=>complete?null:{...base,state:'pending'},list:async()=>complete?[doc,pdf]:[],
    load:async(_work:string,id:string)=>{reads.push(id);return id==='doc'?doc:pdf;}} as unknown as WorkMapPort;
  const dialog=notebookDialog({document:dom.window.document,article:'书',current:'原笔记',outline:[],close:()=>{},
    maps:()=>notebookMaps({library:lib,workspace:w,pdf:false,workId:'work',selectedId:'pdf',maps}),
    openAiMap:()=>{},submit:async()=>{}});
  dom.window.document.body.append(dialog);
  const q=(attr:string)=>dialog.querySelector<HTMLButtonElement>('[data-nb-'+attr+']')!;
  q('kind=map').click();await tick();
  assert.equal(q('open-map').textContent,'查看生成进度');
  assert.equal(q('create').disabled,true);
  complete=true;q('retry').click();await tick();
  assert.deepEqual(reads,['pdf','doc']);
  assert.equal(q('preview').textContent,'分支一分支二');
  assert.equal(q('create').disabled,false);
  assert.equal(q('open-map').hidden,true);
});
test('live preview keeps the selected map across races; switch retry reuses the created document',async t=>{
  const dom=new JSDOM('<body/>');t.after(()=>dom.window.close());
  const doc=dom.window.document;
  let unblock!:(t:ReaderTreeNode)=>void,writes=0,attempts=0;
  const dialog=notebookDialog({document:doc,article:'书名',current:'原笔记',outline:[],close:()=>{},
    maps:async()=>({warning:'',items:[
      {id:'a',label:'旧',read:()=>new Promise(resolve=>{unblock=resolve;})},
      {id:'b',label:'新',read:async()=>tree}]}),
    submit:async(plan,created,remember)=>{
      attempts++;
      assert.deepEqual(plan.lines,mapLines(tree,2));
      if(!created){writes++;remember({documentId:'id',kind:plan.kind,title:plan.title});throw Error('切换未完成');}
      assert.equal(created.documentId,'id');
    }});
  doc.body.append(dialog);
  const q=(attr:string)=>dialog.querySelector<HTMLButtonElement>('[data-nb-'+attr+']')!;
  q('kind=map').click();await tick();
  const select=dialog.querySelector('select')!;
  select.value='b';select.dispatchEvent(new dom.window.Event('change'));await tick();
  unblock(node('过期',node('不要用')));await tick();
  q('depth="2"').click();
  assert.equal(q('preview').textContent,'分支一子项分支二');
  q('create').click();q('create').click();await tick();
  assert.equal(q('create').textContent,'切换到新笔记');
  q('create').click();await tick();
  assert.equal(writes,1);assert.equal(attempts,2);
});
