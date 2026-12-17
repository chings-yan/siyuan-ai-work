import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {fixture,operationA,source,type Block} from './helpers/reader-native-fixture.ts';
import {epubMarkdown} from '../src/reader/epub.ts';

const titles=['书前资料','序言','第一部分 观察','第1章 起点','第一节 视角','第2章 路线','第二部分 比较','第3章 选择','附录A','2024. 年表'];
const expected=[1,1,1,2,3,2,1,2,1,1];
const ids=titles.map((_,i)=>'20261214000000-head00'+i);
function book(){
 const f=fixture('outline');f.blocks.clear();
 titles.forEach((content,i)=>f.blocks.set(ids[i],{id:ids[i],root:source,type:'h',subType:'h1',content,markdown:'# '+content,attrs:{id:ids[i]}}));
 return f;
}
test('flat EPUB navigation groups parts, chapters and sections, then exits at back matter',()=>{
 const chapters=titles.map(title=>({path:'a',title,navigationLevel:1,parts:[]}));
 const md=epubMarkdown({chapters,title:'样书',authors:[],sha256:'',bytes:0,fileName:'a.epub',images:[]},new Map());
 assert.deepEqual(md.split('\n').filter(Boolean),titles.map((s,i)=>'#'.repeat(expected[i])+' '+s));
 assert.ok(chapters.every(c=>c.navigationLevel===1));
});
test('new note has native part, chapter and section levels; a parent prompt cannot slip under its child',async()=>{
 const f=book(),lib=f.library(),w=await lib.createWorkspace(source,'样书',operationA);
 const hs=await lib.notesOutline(w),rows=()=>[...f.blocks.values()].filter(b=>b.root===w.notesDocumentId);
 assert.deepEqual(rows().map(h=>h.subType),expected.map(n=>'h'+n));
 assert.deepEqual(hs.map(h=>h.text),titles);assert.deepEqual(hs.map(h=>h.sourceHeadingId),ids);
 for(const i of [2,3,4])await lib.insertTemplate(w,hs[i].id);
 for(const i of [2,3,4]){
  const between=rows().slice(rows().findIndex(b=>b.id===hs[i].id)+1,rows().findIndex(b=>b.id===hs[i+1].id));
  assert.deepEqual(between.map(b=>b.type),['p','p','p']);
 }
 assert.deepEqual((await lib.notesOutline(w)).map(h=>h.level),expected);
});
test('true nested outlines win over words in headings and note depth stays shallow',async()=>{
 const f=book(),call=f.options.kernel.call;
 const node=(i:number,blocks:object[]=[])=>({id:ids[i],subType:'h'+(i+1),blocks});
 f.options.kernel.call=async(path,arg)=>path==='/api/outline/getDocOutline'?[node(0,[node(1,[node(2,[node(3)])])])]:call(path,arg);
 const lib=f.library(),w=await lib.createWorkspace(source,'嵌套',operationA);
 assert.deepEqual((await lib.notesOutline(w)).map(h=>h.level),[1,2,3,3]);
});

async function legacy(){
 const f=book(),lib=f.library(),w=await lib.createWorkspace(source,'旧笔记',operationA);
 const dom=new JSDOM(''),doc=dom.window.document,rows=[...f.blocks.values()].filter(b=>b.root===w.notesDocumentId);
 const extras=[72,5,61,2,37,24,53,4,13];
 const levelAttr='custom-hermes-reader-note-level';
 for(const [i,row] of rows.entries()){
  if(i<extras.length)row.content=extras[i]+'. '+row.content;
  row.subType='h2';row.markdown='## '+row.content;delete row.attrs[levelAttr];
 }
 rows[5].content='第2章 我的观察';rows[5].markdown='## '+rows[5].content;
 const before=structuredClone(rows),updates:string[][]=[];
 const html=(b:Block)=>{
  const node=doc.createElement('div');node.dataset.nodeId=b.id;node.dataset.type='NodeHeading';
  node.dataset.subtype=node.className=b.subType!;
  for(const [key,value] of Object.entries(b.attrs))if(key!=='id')node.setAttribute(key,value);
  node.innerHTML='<div contenteditable="true"></div><div class="protyle-attr" contenteditable="false"></div>';
  const editable=node.firstElementChild!;
  if(b===rows[4])editable.append(doc.createElement('strong'));(editable.firstElementChild??editable).textContent=b.content;
  return node.outerHTML;
 };
 const call=f.options.kernel.call;
 f.options.kernel.call=async(path,arg)=>{
  if(path==='/api/block/getBlockDOM'&&arg?.id===w.notesDocumentId)return {id:w.notesDocumentId,dom:rows.map(html).join('')};
  if(path==='/api/block/batchUpdateBlock'){
   const items=arg!.blocks as {data:string;id:string}[];updates.push(items.map(i=>i.id));
   for(const {data,id} of items){
    const holder=doc.createElement('template');holder.innerHTML=data;const n=holder.content.firstElementChild!;
    const b=f.blocks.get(id)!;assert.equal(n.getAttribute('data-node-id'),b.id);
    b.subType=n.getAttribute('data-subtype')!;b.content=n.firstElementChild!.textContent!;
    b.attrs[levelAttr]=n.getAttribute(levelAttr)!;b.markdown='#'.repeat(+b.subType.slice(1))+' '+b.content;
   }
   return [];
  }
  return call(path,arg);
 };
 return {f,lib,w,doc,dom,rows,before,updates};
}
test('repair is opt-in and idempotent, skipping edits, rich headings and legitimate numbers',async t=>{
 const {lib,w,doc,dom,rows,before,updates}=await legacy();t.after(()=>dom.window.close());
 const plan=await lib.previewNoteStructure(w,doc);
 assert.deepEqual(rows,before);assert.equal(updates.length,0);
 assert.deepEqual(plan.changes.map(x=>x.text),titles.slice(0,4).concat(titles.slice(6,10)));
 await lib.applyNoteStructure(w,doc,plan,()=>true);
 assert.equal(updates.length,1);
 assert.deepEqual(rows.map(h=>h.id),before.map(h=>h.id));
 assert.deepEqual(rows.slice(4,6),before.slice(4,6));
 assert.deepEqual(rows.slice(0,4).map(h=>[h.content,h.subType]),[['书前资料','h1'],['序言','h1'],['第一部分 观察','h1'],['第1章 起点','h2']]);
 assert.equal(rows.at(-1)!.content,'2024. 年表');
 assert.equal((await lib.previewNoteStructure(w,doc)).changes.length,0);
});
test('stale previews, switched notes and an ordinary linked note cannot update shared headings',async t=>{
 const {lib,w,doc,dom,rows,updates}=await legacy();t.after(()=>dom.window.close());
 const plan=await lib.previewNoteStructure(w,doc);
 await assert.rejects(lib.applyNoteStructure(w,doc,plan,()=>false));
 await assert.rejects(lib.previewNoteStructure({...w,linkedNotesDocumentId:source},doc));
 rows[2].content='我刚编辑的标题';
 await assert.rejects(lib.applyNoteStructure(w,doc,plan,()=>true));
 assert.equal(updates.length,0);
});

test('a legacy H2 kept for rich text or a handwritten title bounds its repaired H1 parent',async t=>{
 const {lib,w,doc,dom,rows}=await legacy();t.after(()=>dom.window.close());
 const plan=await lib.previewNoteStructure(w,doc);
 await lib.applyNoteStructure(w,doc,plan,()=>true);
 const {answerChapter}=await import('../src/reader/answer-note.ts');
 const mixed=[{...rows[2],readerLevel:1},{...rows[5]},rows[6]];
 const section=answerChapter(mixed,rows[2].id);
 assert.equal(section.nextId,rows[5].id);
 assert.equal(section.tailId,rows[2].id);
});

test('flat-book navigation uses the same hierarchy without changing the original document',async()=>{
 const {readingHierarchy}=await import('../src/reader/note-structure.ts');
 const source=titles.map((text,i)=>({id:ids[i],text,level:1,parentId:null}));
 const view=readingHierarchy(source);
 assert.deepEqual(view.map(h=>h.level),expected);
 assert.equal(view[3].parentId,ids[2]);assert.equal(view[4].parentId,ids[3]);
 assert.equal(view[8].parentId,null);assert.equal(readingHierarchy(view),view);
 assert.ok(source.every(h=>!h.parentId&&h.level===1));
});
