import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {ReaderWorkDocuments} from '../src/reader/work-documents.ts';
import {READER_ATTRS} from '../src/reader/types.ts';
const W='20261119000000-work001',BOX='20261119000000-box0001';
function fixture(){
 const db=new DatabaseSync(':memory:');db.exec('create table blocks(id text, root_id text, type text, box text, path text); create table attributes(block_id text,name text,value text)');
 const add=(id:string,path:string)=>db.prepare('insert into blocks values(?,?,?,?,?)').run(id,id,'d',BOX,path);
 add(W,`/${W}.sy`);
 const calls:string[]=[];
 const kernel={read:{readDocument:async()=>{calls.push('readDocument');return {id:W,notebookId:BOX,path:`/${W}.sy`,attrs:{}};}},
  call:async(path:string,body:any)=>{calls.push(path);if(path==='/api/sqlite/flushTransaction')return null;assert.equal(path,'/api/query/sql');return db.prepare(body.stmt).all();}} as any;
 return {db,add,calls,inventory:new ReaderWorkDocuments(kernel)};
}
test('PDF inventory finds only attachment roles belonging to the requested sources in the native index',async()=>{
 const h=fixture();
 try{
  const source='20261201000000-source1',other='20261201000000-source2',pending='20261201000000-primary',note='20261201000000-notes01',pdf='20261201000000-attach1';
  for(const id of [source,other,pending,note,pdf])h.add(id,'/'+id+'.sy');
  const put=h.db.prepare('insert into attributes values(?,?,?)');
  put.run(note,READER_ATTRS.source,other);put.run(note,READER_ATTRS.role,'reader-notes');
  put.run(pdf,READER_ATTRS.source,source);put.run(pdf,READER_ATTRS.role,'reader-attachment');
  put.run(pending,'custom-hermes-reader-pdf-primary',pending);
  assert.deepEqual(await h.inventory.sourcesWithPdfAttachments([other]),new Set());
  assert.deepEqual(await h.inventory.sourcesWithPdfAttachments([source,other,source]),new Set([source]));
  assert.deepEqual(await h.inventory.sourcesWithPdfAttachments([pending]),new Set([pending]));
  assert.deepEqual(await h.inventory.sourcesWithReaderRecords([pending]),new Set([pending]));
 }finally{h.db.close();}
});
test('Reader checks native root, child and external documents in one query and excludes managed subtrees',async()=>{
 const h=fixture();
 try{
  const child='20261119000000-child01',external='20261119000000-extern1',folder='20261119000000-folder1';
  const note='20261119000000-note001',nested='20261119000000-nested1',missing='20261119000000-missing';
  const paragraph='20261119000000-para001',outside='20261119000000-outside';
  h.add(child,`/${W}/${child}.sy`);h.add(external,`/${external}.sy`);h.add(outside,`/${outside}.sy`);
  h.add(folder,`/${W}/${folder}.sy`);h.add(note,`/${W}/${folder}/${note}.sy`);
  h.add(nested,`/${W}/${folder}/${note}/${nested}.sy`);
  const mark=h.db.prepare('insert into attributes values(?,?,?)');
  mark.run(folder,READER_ATTRS.role,'reader-container');mark.run(child,READER_ATTRS.role,'');
  h.db.prepare('insert into blocks values(?,?,?,?,?)').run(paragraph,W,'p',BOX,`/${W}.sy`);
  assert.equal(typeof h.inventory.readableDocuments,'function');
  const eligible=await h.inventory.readableDocuments([W,child,child,external,folder,note,nested,missing,paragraph,"invalid'id"]);
  assert.deepEqual(eligible,new Set([W,child,external]));
  assert.deepEqual(h.calls,['/api/sqlite/flushTransaction','/api/query/sql']);
 }finally{h.db.close();}
});
test('Reader batches large material lists and skips native reads for an empty selection',async()=>{
 const h=fixture();
 try{
  const ids=Array.from({length:550},(_,i)=>'20261119000000-doc'+String(i).padStart(4,'0'));
  for(const id of ids)h.add(id,`/${W}/${id}.sy`);
  assert.equal(typeof h.inventory.readableDocuments,'function');
  assert.deepEqual(await h.inventory.readableDocuments([]),new Set());
  assert.deepEqual(h.calls,[]);
  assert.deepEqual(await h.inventory.readableDocuments(ids),new Set(ids));
  assert.equal(h.calls.filter(path=>path==='/api/sqlite/flushTransaction').length,1);
  const queries=h.calls.filter(path=>path==='/api/query/sql').length;
  assert.ok(queries>1&&queries<=12,`expected a bounded set of SQL queries, got ${queries}`);
 }finally{h.db.close();}
});
test('Reader eligibility requires the ancestors in a document path to exist at that location',async()=>{
 const h=fixture();
 try{
  const parent='20261119000000-parent1',child='20261119000000-child01';
  h.add(child,`/${W}/${parent}/${child}.sy`);
  assert.deepEqual(await h.inventory.readableDocuments([W,child]),new Set([W]));
  h.add(parent,`/${W}/${parent}.sy`);
  assert.deepEqual(await h.inventory.readableDocuments([W,child]),new Set([W,child]));
  h.db.prepare('update blocks set path=? where id=?').run(`/${parent}.sy`,parent);
  assert.deepEqual(await h.inventory.readableDocuments([W,child]),new Set([W]));
 }finally{h.db.close();}
});
test('Reader descendants filter managed subtrees before the material count limit',async()=>{
 const h=fixture();try{for(let i=0;i<198;i++){const id='20261119000000-doc'+String(i).padStart(4,'0');h.add(id,`/${W}/${id}.sy`);}
 const folder='20261119000000-folder1';h.add(folder,`/${W}/${folder}.sy`);h.db.prepare('insert into attributes values(?,?,?)').run(folder,READER_ATTRS.role,'reader-container');
 for(let i=0;i<12;i++){const id='20261119000000-note'+String(i).padStart(3,'0');h.add(id,`/${W}/${folder}/${id}.sy`);}
 const ids=await h.inventory.list(W);assert.equal(ids.length,198);assert.ok(ids.every(id=>id.includes('-doc')));
 }finally{h.db.close();}
});
test('Reader material overflow is refused instead of returning an incomplete inventory',async()=>{
 const h=fixture();try{for(let i=0;i<501;i++){const id='20261119000000-doc'+String(i).padStart(4,'0');h.add(id,`/${W}/${id}.sy`);}await assert.rejects(h.inventory.list(W),/过多/);}finally{h.db.close();}
});

test('the material inventory discovers attributed sources in one batch and excludes unmarked native payload roots and their children',async()=>{
  const h=fixture();
  try{
    const src='20261119000000-source1',partial='20261119000000-partial',payload='20261119000000-payload',leaf='20261119000000-child02';
    h.add(src,'/'+src+'.sy');h.add(partial,'/'+W+'/'+partial+'.sy');h.add(leaf,'/'+W+'/'+partial+'/'+leaf+'.sy');
    h.db.prepare('insert into blocks values(?,?,?,?,?)').run(payload,partial,'c',BOX,'/'+W+'/'+partial+'.sy');
    const mark=h.db.prepare('insert into attributes values(?,?,?)');mark.run(payload,'custom-hermes-reader-payload','reader-source-v1');
    const note='20261119000000-notes01';h.add(note,'/'+note+'.sy');
    mark.run(note,READER_ATTRS.source,src);mark.run(note,READER_ATTRS.role,'reader-notes');
    assert.equal(typeof h.inventory.sourcesWithReaderRecords,'function');
    assert.deepEqual(await h.inventory.sourcesWithReaderRecords([src,W,src]),new Set([src]));
    assert.deepEqual(await h.inventory.readableDocuments([W,src,note,partial,leaf]),new Set([W,src]));
  }finally{h.db.close();}
});

test('an older Work kernel can still prove ordinary document IDs via its native index without enabling Reader',async()=>{
  const h=fixture(),other='20261119000000-other01',hidden='20261119000000-hidden1';
  try{
    h.add(other,'/'+W+'/'+other+'.sy');h.add(hidden,'/'+W+'/'+hidden+'.sy');
    h.db.prepare('insert into attributes values(?,?,?)').run(hidden,READER_ATTRS.role,'reader-workspace');
    const nativeIndex=async(path:string,body?:Record<string,unknown>)=>path==='/api/sqlite/flushTransaction'?null:h.db.prepare(String(body?.stmt)).all();
    const old=new ReaderWorkDocuments({call:async()=>{throw Error('旧内核没有 Reader 的 SQL 完整性信封');},read:{} as any});
    assert.deepEqual(await old.readableDocuments([W,other,hidden],nativeIndex),new Set([W,other]));
  }finally{h.db.close();}
});

test('selected titles share one ancestor-checked query, inventory still accepts id-only documents',async()=>{
 const h=fixture();
 try{
  assert.equal((await h.inventory.readableDocuments([W])).size,1);
  h.db.exec("alter table blocks add column content text;update blocks set content='工作区'");
  h.calls.length=0;
  const rows=await h.inventory.readablePaths([W,W]);
  assert.deepEqual(rows.get(W),{path:'/'+W+'.sy',box:BOX,title:'工作区'});
  assert.deepEqual(h.calls,['/api/sqlite/flushTransaction','/api/query/sql']);
 }finally{h.db.close();}
});

test('书架在查询标题时核对主书标记，无需逐项目加载详情',async()=>{
 const h=fixture();
 try{
  h.db.exec("alter table blocks add column content text;update blocks set content='阅读'");
  h.db.prepare('insert into attributes values(?,?,?)').run(W,'custom-ai-work-book-source',W);
  const rows=await h.inventory.readablePaths([W],undefined,'shelf');
  assert.equal(rows.get(W)?.bookSourceId,W);
  assert.deepEqual(h.calls,['/api/sqlite/flushTransaction','/api/query/sql']);
  assert.equal((await h.inventory.readablePaths([W])).get(W)?.bookSourceId,undefined);
 }finally{h.db.close();}
});
