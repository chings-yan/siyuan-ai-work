import assert from 'node:assert/strict';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import {DatabaseSync} from 'node:sqlite';
import {ReaderEpubImports,EPUB_ATTR} from '../src/reader/epub-import.ts';
import {fixture,source as W,notebook} from './helpers/reader-native-fixture.ts';
import {bookFile} from './helpers/reader-epub-fixture.ts';
const dom=new JSDOM('').window.document;
function setup(){
  const f=fixture(),assets=new Map<string,Uint8Array>();f.docs.get(W)!.attrs['custom-ai-work-v0']='1';
  const k=f.options.kernel,call=k.call.bind(k);let uploads=0,loseUpload=false,guard=true;
  k.call=async(path,body)=>{
    if(path==='/api/search/searchAsset')return [...assets.keys()].filter(p=>p.includes(String(body?.k))).map(path=>({path}));
    if(path==='/api/query/sql'&&String(body?.stmt).includes('custom-hermes-epub-')){
      const db=new DatabaseSync(':memory:');try{
        db.exec('create table blocks(id text,root_id text); create table attributes(block_id text,name text,value text)');
        for(const d of f.docs.values()){db.prepare('insert into blocks values(?,?)').run(d.id,d.id);for(const [a,v] of Object.entries(d.attrs))db.prepare('insert into attributes values(?,?,?)').run(d.id,a,v);}
        for(const b of f.blocks.values()){db.prepare('insert into blocks values(?,?)').run(b.id,b.root);for(const [a,v] of Object.entries(b.attrs))db.prepare('insert into attributes values(?,?,?)').run(b.id,a,v);}
        return db.prepare(String(body?.stmt)).all();
      }finally{db.close();}
    }return call(path,body);
  };
  k.uploadAsset=async(id,file,name)=>{assert.equal(id,W);uploads++;const path='assets/'+name;assets.set(path,new Uint8Array(await file.arrayBuffer()));if(loseUpload){loseUpload=false;throw Error('lost upload reply');}return {succMap:{[name]:path},errFiles:[]};};
  k.verifyAsset=async(path,file)=>{assert.deepEqual(assets.get(path),new Uint8Array(await file.arrayBuffer()));};
  const context={assertSource:async(workId:string,id:string)=>{assert.equal(workId,W);assert.equal(id,W);if(!guard)throw Error('scope changed');return {documentId:W,title:'工作区',kind:'root' as const,taskIds:[]};}};
  let chain=Promise.resolve();
  const importer=()=>new ReaderEpubImports({...f.options,context,dom,withWriter:async<T>(_id:string,run:()=>Promise<T>)=>{const result=chain.then(run);chain=result.then(()=>{},()=>{});return result;}});
  return {...f,assets,importer,get uploads(){return uploads;},failUploadOnce(){loseUpload=true;},revoke(){guard=false;}};
}
test('EPUB creates one ordinary Work source, preserves raw assets and reopens it without rewriting reader state or content',async()=>{
  const f=setup(),file=await bookFile();const [id,again]=await Promise.all([f.importer().add(W,file,()=>true),f.importer().add(W,file,()=>true)]);
  assert.equal(id,again);assert.equal(f.state.createCalls,1);assert.equal(f.uploads,2);
  const doc=f.docs.get(id)!;assert.equal(doc.path,`/${W}/${id}.sy`);assert.match(doc.attrs.title,/EPUB/);assert.equal(doc.attrs[EPUB_ATTR.source],id);
  assert.equal(doc.attrs['custom-hermes-reader-pdf-primary'],undefined);assert.equal(doc.attrs['custom-hermes-reader-role'],undefined);
  const saved=structuredClone([...f.disk]);doc.attrs.title='用户改名';
  assert.equal(await f.importer().add(W,file,()=>true),id);assert.equal(doc.attrs.title,'用户改名');assert.deepEqual([...f.disk],saved);
});
test('explicit chapter reimport makes one recoverable copy and leaves the original source, notes and journals byte-for-byte intact',async()=>{
 const f=setup(),file=await bookFile(),original=await f.importer().add(W,file,()=>true);
 const beforeDoc=structuredClone(f.docs.get(original)),beforeDisk=structuredClone([...f.disk]);
 f.disk.set('reader-notes-user-unknown',{text:'User notes must remain',future:true});
 const copy=await f.importer().add(W,file,()=>true,{navigationCopy:true});
 assert.notEqual(copy,original);assert.match(f.docs.get(copy)!.attrs.title,/目录修订/);
 assert.deepEqual(f.docs.get(original),beforeDoc);for(const [k,v] of beforeDisk)assert.deepEqual(f.disk.get(k),v);
 assert.deepEqual(f.disk.get('reader-notes-user-unknown'),{text:'User notes must remain',future:true});
 assert.equal(await f.importer().add(W,file,()=>true,{navigationCopy:true}),copy);assert.equal(f.state.createCalls,2);
 assert.equal(await f.importer().add(W,file,()=>true),original);assert.equal(f.state.updateCalls,0);
 f.disk.delete([...f.disk.keys()].find(k=>k.startsWith('reader-epub-copy-v2-'))!);
 assert.equal(await f.importer().add(W,file,()=>true,{navigationCopy:true}),copy);assert.equal(f.state.createCalls,2);
});
test('an uncertain EPUB upload or document creation resumes the same operation and does not duplicate resources',async()=>{
  const f=setup(),file=await bookFile();f.failUploadOnce();
  await assert.rejects(f.importer().add(W,file,()=>true),/lost upload/);assert.equal(f.uploads,1);assert.equal(f.state.createCalls,0);
  const before=structuredClone([...f.disk][0][1]) as any;f.state.loseCreate=true;
  const id=await f.importer().add(W,file,()=>true);assert.equal(f.uploads,2);assert.equal(id,before.sourceId);assert.equal(f.state.createCalls,1);
});
test('a synced native EPUB source is rediscovered after the private import journal is absent',async()=>{
  const f=setup(),file=await bookFile(),id=await f.importer().add(W,file,()=>true);f.disk.clear();
  assert.equal(await f.importer().add(W,file,()=>true),id);assert.equal(f.state.createCalls,1);assert.equal(f.uploads,2);
});
test('unknown journal fields, missing/moved proof, revoked Work, invalid EPUB and stale view stop without rewriting existing documents',async()=>{
  const f=setup(),file=await bookFile(),id=await f.importer().add(W,file,()=>true),[key,value]=[...f.disk][0];
  f.disk.set(key,{...(value as object),futureRecord:true});const frozen=structuredClone([...f.disk]);
  await assert.rejects(f.importer().add(W,file,()=>true));assert.deepEqual([...f.disk],frozen);f.disk.set(key,value);
  const proof=f.docs.get(id)!.attrs[EPUB_ATTR.proof];f.blocks.get(proof)!.root=W;
  await assert.rejects(f.importer().add(W,file,()=>true));assert.equal(f.state.createCalls,1);
  f.revoke();await assert.rejects(f.importer().add(W,file,()=>true),/scope/);
  await assert.rejects(f.importer().add(W,file,()=>false),/变化/);
  assert.equal(f.uploads,2);assert.equal(f.state.updateCalls,0);
});
