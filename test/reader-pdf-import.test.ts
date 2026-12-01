import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { ReaderPdfImports, parsePdfImport } from '../src/reader/pdf-import.ts';
import { ReaderWorkContext } from '../src/reader/work-context.ts';
import { ReaderWorkReading } from '../src/reader/work-reading.ts';
import type { ReaderWorkspace } from '../src/reader/contracts.ts';
import type { ReaderPdfAttachment } from '../src/reader/pdf-attachment.ts';
import { isPendingPrimaryPdf } from '../src/reader/pdf-attachment.ts';
import { READER_ATTRS as A } from '../src/reader/types.ts';
import { fixture, notebook, source as workId } from './helpers/reader-native-fixture.ts';
import { nativePdf } from './helpers/reader-pdf-fixture.ts';

const otherWork = '20261201000000-work002';
const pdf = (name = '原版.pdf', contents = 'first') =>
  new File(['%PDF-1.7\n% ', contents, '\n%%EOF\n'], name, {type:'application/pdf'});
const current = () => true;

function setup(h=fixture()) {
  const {kernel, storage, makeId} = h.options;
  h.docs.get(workId)!.attrs['custom-ai-work-v0'] = '1';
  h.docs.set(otherWork, {id:otherWork, notebookId:notebook, path:'/'+otherWork+'.sy',
    attrs:{id:otherWork, type:'doc', title:'另一工作区', 'custom-ai-work-v0':'1'}});
  const formal = new Set([workId, otherWork]), references=new Map<string,string[]>();
  const context = new ReaderWorkContext({
    store:{listWorks:async()=>[...formal], listTasks:async()=>[]},
    service:{
      readWork:async id => formal.has(id) ? {id, title:'项目', goal:'', status:'active'} : null,
      listExternalDocuments:async id=>references.get(id)??[], linkExternalDocument:async()=>{throw Error('unexpected reference');},
    },
    host:{
      getAttrs:async id=>h.docs.get(id)?.attrs??{}, getDocumentPath:async id=>h.docs.get(id)?.path??null,
      getDocumentTitle:async id=>h.docs.get(id)?.attrs.title??'',
      listDescendantDocuments:async id=>[...h.docs.values()].filter(d=>d.path.startsWith('/'+id+'/')).map(d=>d.id),
    },
    taskReader:{getTask:async()=>{throw Error('unexpected task');}}, taskLinks:{list:async()=>[]},
  });
  const reader = h.library(), reading = new ReaderWorkReading({storage, context, library:reader, withWriter:async(_id, run)=>run()});
  const attachments = new Map<string, ReaderPdfAttachment>();
  const library = {bindPdfAttachment:async (workspace:ReaderWorkspace, file:File) => {
    const source = workspace.sourceDocumentId, existing = attachments.get(source);
    if (existing) return existing;
    const result = {sourceDocumentId:source, attachmentDocumentId:makeId(), fileName:file.name,
      assetPath:'assets/test-20261201000000-file001.pdf', primary:true};
    attachments.set(source, result);
    return result;
  }};
  const options = {storage, context, kernel, makeId, prepare:reading.open.bind(reading), library};
  const imports = () => new ReaderPdfImports(options);
  const journal = () => {
    const pair = [...h.disk.entries()].find(([key])=>key.startsWith('reader-pdf-import-v1-'));
    assert.ok(pair);
    const [,w,digest] = /^reader-pdf-import-v1-(\d{14}-[a-z0-9]{7})-([0-9a-f]{64})$/.exec(pair[0])!;
    return {key:pair[0], entry:parsePdfImport(pair[1], w, digest)};
  };
  return {...h, options, formal, references, reader, reading, attachments, imports, journal};
}

function useNativeSourceIndex(h: ReturnType<typeof setup>) {
  const kernel=h.options.kernel, call=kernel.call.bind(kernel);
  kernel.call=async(path,body)=>{
    const sql=String(body?.stmt);
    if (path!=='/api/query/sql'||!(/custom-hermes-reader-pdf-|with recursive ancestors/.test(sql))) return call(path,body);
    const db=new DatabaseSync(':memory:');
    try {
      db.exec('create table blocks(id text primary key,root_id text,type text,box text,path text); create table attributes(block_id text,name text,value text); create index block_attrs on attributes(block_id,name)');
      const putBlock=db.prepare('insert into blocks values(?,?,?,?,?)'), putAttr=db.prepare('insert into attributes values(?,?,?)');
      for (const doc of h.docs.values()) {
        putBlock.run(doc.id,doc.id,'d',doc.notebookId,doc.path);
        for (const [key,value] of Object.entries(doc.attrs)) putAttr.run(doc.id,key,value);
      }
      for (const block of h.blocks.values()) {
        const doc=h.docs.get(block.root)!;
        putBlock.run(block.id,block.root,block.type,doc.notebookId,doc.path);
        for (const [key,value] of Object.entries(block.attrs)) putAttr.run(block.id,key,value);
      }
      return db.prepare(sql).all();
    } finally {db.close();}
  };
}

test('adding a PDF creates an ordinary Work child and preserves its original notes on a concurrent or renamed reimport', async () => {
  const h=setup(), file=pdf();
  const [source, replay] = await Promise.all([h.imports().add(workId,file,current),h.imports().add(workId,file,current)]);
  assert.equal(replay,source);
  const origin=h.docs.get(source)!;
  assert.equal(origin.path,`/${workId}/${source}.sy`);
  assert.equal(origin.attrs.title,'原版.pdf');
  assert.equal(origin.attrs['custom-hermes-reader-pdf-primary'],source);
  for (const attr of Object.values(A)) assert.equal(Object.hasOwn(origin.attrs,attr),false);
  assert.deepEqual((await h.options.context.load(workId)).materials.map(m=>m.documentId),[workId,source]);
  const entry=h.journal().entry;
  assert.equal(entry.state,'ready');
  const notes=h.docs.get(entry.notesDocumentId!)!;
  assert.equal(notes.attrs[A.source],source);
  const note=[...h.blocks.values()].find(b=>b.root===notes.id)!;
  note.content=note.markdown='我写的笔记';
  const count=h.state.createCalls;
  assert.equal(await h.imports().add(workId,pdf('改过名字.pdf'),current),source);
  assert.equal(h.state.createCalls,count);
  assert.equal(note.markdown,'我写的笔记');
  assert.equal(h.journal().entry.notesDocumentId,notes.id);
  assert.equal(h.attachments.size,1);
});

test('different bytes sharing a filename and different Work owners have independent sources and notes', async () => {
  const h=setup(), imports=h.imports(), file=pdf();
  const first=await imports.add(workId,file,current);
  const second=await imports.add(workId,pdf('原版.pdf','second'),current);
  const third=await imports.add(otherWork,file,current);
  assert.equal(new Set([first,second,third]).size,3);
  const notes=[...h.docs.values()].filter(d=>d.attrs[A.role]==='reader-notes');
  assert.deepEqual(new Set(notes.map(d=>d.attrs[A.source])),new Set([first,second,third]));
  assert.equal(h.docs.get(third)!.path,`/${otherWork}/${third}.sy`);
  assert.equal(h.attachments.size,3);
});

test('distinct concurrent imports share the final Work inventory slot and an existing source still reopens at capacity', async () => {
  const h=setup();
  for (let i=0;i<499;i++) {
    const id='20261201000000-doc'+String(i).padStart(4,'0');
    h.docs.set(id,{id,notebookId:notebook,path:`/${workId}/${id}.sy`,attrs:{id,type:'doc',title:'资料 '+i}});
  }
  useNativeSourceIndex(h);
  const files=[pdf('第一份.pdf','one'),pdf('第二份.pdf','two')];
  const outcomes=await Promise.allSettled(files.map(file=>h.imports().add(workId,file,current)));
  const added=outcomes.findIndex(o=>o.status==='fulfilled'), full=outcomes.findIndex(o=>o.status==='rejected');
  assert.ok(added>=0 && full>=0);
  assert.match((outcomes[full] as PromiseRejectedResult).reason.message,/500/);
  const source=(outcomes[added] as PromiseFulfilledResult<string>).value;
  const count=h.state.createCalls;
  assert.equal(await h.imports().add(workId,files[added],current),source);
  assert.equal(h.state.createCalls,count);
  assert.equal([...h.disk.keys()].filter(k=>k.startsWith('reader-pdf-import-v1-')).length,1);
});

test('formal Work membership, host support and a valid PDF are checked before reserving or creating a source', async () => {
  const h=setup();
  h.formal.delete(workId);
  await assert.rejects(h.imports().add(workId,pdf(),current));
  h.formal.add(workId);
  await assert.rejects(h.imports().add(workId,new File(['hello'],'hello.pdf',{type:'application/pdf'}),current));
  h.state.version='3.8.9';
  await assert.rejects(h.imports().add(workId,pdf(),current));
  assert.equal(h.disk.size,0);
  assert.equal(h.state.createCalls,0);
});

test('the fixed block proves a lost create receipt and a later failed upload resumes the same workspace', async () => {
  const h=setup(), file=pdf(), bind=h.options.library.bindPdfAttachment;
  h.state.loseCreate=true;
  h.options.library.bindPdfAttachment=async()=>{throw Error('upload interrupted');};
  await assert.rejects(h.imports().add(workId,file,current),/upload interrupted/);
  const {entry}=h.journal(), count=h.state.createCalls;
  assert.equal(entry.state,'prepared');
  assert.equal(h.blocks.get(entry.proofId)?.root,entry.sourceId);
  assert.ok(entry.workspaceId&&entry.notesDocumentId);
  h.options.library.bindPdfAttachment=bind;
  assert.equal(await h.imports().add(workId,file,current),entry.sourceId);
  assert.equal(h.state.createCalls,count);
  assert.equal(h.journal().entry.notesDocumentId,entry.notesDocumentId);
});

test('a real Reader binding can resume from an attributed attachment before publishing the shared pointer', async () => {
  const native=nativePdf(), h=setup(native), file=pdf(), kernel=h.options.kernel, call=kernel.call.bind(kernel);
  const imports=()=>{
    const library=native.library(), reading=new ReaderWorkReading({storage:h.options.storage, context:h.options.context,
      library, withWriter:async(_work,run)=>run()});
    return new ReaderPdfImports({...h.options,library,prepare:reading.open.bind(reading)});
  };
  let interrupt=true;
  kernel.call=async(path,body)=>{
    const result=await call(path,body);
    if (interrupt && path==='/api/attr/setBlockAttrs' && (body?.attrs as Record<string,string>)[A.role]==='reader-attachment') {
      interrupt=false;
      throw Error('attachment receipt lost');
    }
    return result;
  };
  await assert.rejects(imports().add(workId,file,current),/attachment receipt lost/);
  const {entry}=h.journal();
  assert.equal(entry.state,'prepared');
  const source=await imports().add(workId,pdf('换名原件.pdf'),current);
  assert.equal(source,entry.sourceId);
  const attachment=await native.library().readPdfAttachment(source);
  assert.deepEqual(attachment,{sourceDocumentId:source,attachmentDocumentId:attachment!.attachmentDocumentId,
    fileName:'原版.pdf',assetPath:native.uploads[0],primary:true});
  assert.equal(h.journal().entry.notesDocumentId,entry.notesDocumentId);
  assert.equal(native.uploads.length,1);
  assert.equal([...h.docs.values()].filter(d=>d.attrs[A.role]==='reader-attachment').length,1);
  assert.deepEqual((await h.options.context.load(workId)).materials.map(m=>m.documentId),[workId,source]);
});

test('the article attachment action cannot reserve a different file across either stage of primary source creation', async () => {
  for (const marked of [false,true]) {
    const native=nativePdf(), h=setup(native), file=pdf(), kernel=h.options.kernel, call=kernel.call.bind(kernel);
    useNativeSourceIndex(h);
    const indexed=kernel.call.bind(kernel);
    kernel.call=async(path,body)=>{
      if (!marked && path==='/api/attr/setBlockAttrs' && (body?.attrs as Record<string,string>)['custom-hermes-reader-pdf-primary']) throw Error('interrupted source');
      return indexed(path,body);
    };
    h.options.library.bindPdfAttachment=async()=>{throw Error('interrupted binding');};
    await assert.rejects(h.imports().add(workId,file,current),/interrupted/);
    kernel.call=indexed;
    const {entry}=h.journal(), library=native.library();
    const workspace=await h.reading.open(workId,entry.sourceId,current);
    await assert.rejects(library.readPdfAttachment(entry.sourceId),isPendingPrimaryPdf);
    await assert.rejects(library.bindPdfAttachment(workspace,pdf('other.pdf','other bytes')));
    assert.equal(native.uploads.length,0);
    const result=await new ReaderPdfImports({...h.options,library}).add(workId,file,current);
    assert.equal(result,entry.sourceId);
    assert.equal((await library.readPdfAttachment(result))?.primary,true);
    kernel.call=call;
  }
});

test('revoking the Work while streaming the PDF leaves the existing upload resumable without publishing an attachment', async () => {
  const native=nativePdf(), h=setup(native), file=pdf(), options={...h.options,library:h.reader};
  native.pdfState.afterUpload=()=>{h.formal.delete(workId);};
  await assert.rejects(new ReaderPdfImports(options).add(workId,file,current));
  const {entry}=h.journal();
  assert.equal(entry.state,'prepared');
  assert.equal(native.uploads.length,1);
  assert.equal([...h.docs.values()].some(d=>d.attrs[A.role]==='reader-attachment'),false);
  h.formal.add(workId);native.pdfState.afterUpload=()=>{};
  assert.equal(await new ReaderPdfImports(options).add(workId,file,current),entry.sourceId);
  assert.equal(native.uploads.length,1);
});

test('an unrelated child with the planned ID and same title never receives PDF metadata', async () => {
  const h=setup(), {kernel}=h.options, call=kernel.call.bind(kernel), file=pdf();
  kernel.call=async(path,body)=>{if(path==='/api/filetree/createDocByParent')throw Error('offline');return call(path,body);};
  await assert.rejects(h.imports().add(workId,file,current));
  const {entry}=h.journal();
  const attrs={id:entry.sourceId,type:'doc',title:file.name,'custom-user':'原有资料'};
  h.docs.set(entry.sourceId,{id:entry.sourceId,notebookId:notebook,path:`/${workId}/${entry.sourceId}.sy`,attrs:{...attrs}});
  kernel.call=call;
  await assert.rejects(h.imports().add(workId,file,current));
  assert.deepEqual(h.docs.get(entry.sourceId)!.attrs,attrs);
  assert.equal(h.attachments.size,0);
});

test('a stale Work after preparation cannot accept an upload and a moved or deleted source cannot be recreated', async () => {
  const h=setup(), prepare=h.options.prepare, file=pdf();
  h.options.prepare=async(...args)=>{const workspace=await prepare(...args);h.formal.delete(workId);return workspace;};
  await assert.rejects(h.imports().add(workId,file,current));
  assert.equal(h.attachments.size,0);
  h.options.prepare=prepare;h.formal.add(workId);
  const source=await h.imports().add(workId,file,current), doc=h.docs.get(source)!, count=h.state.createCalls;
  doc.path=`/${otherWork}/${source}.sy`;
  await assert.rejects(h.imports().add(workId,file,current));
  h.docs.delete(source);
  await assert.rejects(h.imports().add(workId,file,current));
  assert.equal(h.state.createCalls,count);
});

test('losing formal ownership while journaling a prepared workspace prevents the binary upload', async () => {
  const h=setup(), storage=h.options.storage, save=storage.saveData.bind(storage);
  storage.saveData=async(key,value)=>{
    await save(key,value);
    if (key.startsWith('reader-pdf-import-v1-') && (value as {state:string}).state==='prepared') h.formal.delete(workId);
  };
  await assert.rejects(h.imports().add(workId,pdf(),current));
  assert.equal(h.attachments.size,0);
});

test('an indexed native source with a missing private journal is recovered only from its original marked block', async () => {
  const h=setup(), file=pdf(), source=await h.imports().add(workId,file,current);
  const {key,entry}=h.journal(), count=h.state.createCalls;
  h.blocks.get(entry.proofId)!.markdown='原件的编者按';
  useNativeSourceIndex(h);
  h.disk.delete(key);
  assert.equal(await h.imports().add(workId,file,current),source);
  assert.equal(h.journal().entry.proofId,entry.proofId);
  assert.equal(h.journal().entry.notesDocumentId,entry.notesDocumentId);
  h.disk.delete(key);
  h.blocks.get(entry.proofId)!.root=otherWork;
  await assert.rejects(h.imports().add(workId,file,current));
  assert.equal(h.disk.has(key),false);
  assert.equal(h.state.createCalls,count);
});

test('moving an unfinished import paragraph into an ordinary article cannot make that article a PDF', async () => {
  const h=setup(), kernel=h.options.kernel, call=kernel.call.bind(kernel), file=pdf();
  const article='20261201000000-article';
  const attrs={id:article,type:'doc',title:'我的文章','custom-tag':'我的批注'};
  h.docs.set(article,{id:article,notebookId:notebook,path:`/${workId}/${article}.sy`,attrs:{...attrs}});
  kernel.call=async(path,body)=>{if(path==='/api/attr/setBlockAttrs')throw Error('offline');return call(path,body);};
  await assert.rejects(h.imports().add(workId,file,current));
  const {key,entry}=h.journal();
  h.disk.delete(key);
  h.blocks.get(entry.proofId)!.root=article;
  kernel.call=call;
  useNativeSourceIndex(h);
  await assert.rejects(h.imports().add(workId,file,current));
  assert.deepEqual(h.docs.get(article)!.attrs,attrs);
  assert.equal(h.attachments.size,0);
  assert.equal(h.disk.has(key),false);
});

test('the same Work hierarchy may move notebooks together but a source in a different notebook cannot be reused', async () => {
  const h=setup(), file=pdf(), source=await h.imports().add(workId,file,current), next='20261201000000-notebk2';
  const count=h.state.createCalls;
  h.docs.get(workId)!.notebookId=next;
  await assert.rejects(h.imports().add(workId,file,current));
  for (const doc of h.docs.values()) if (doc.path.startsWith('/'+workId+'/')) doc.notebookId=next;
  assert.equal(await h.imports().add(workId,file,current),source);
  assert.equal(h.state.createCalls,count);
});

test('reorganized PDF sources keep their original attachment and notes for the owner and its referencing Work', async () => {
  const native=nativePdf(), h=setup(native), file=pdf(), library=h.reader, options={...h.options,library};
  useNativeSourceIndex(h);
  const source=await new ReaderPdfImports(options).add(workId,file,current), {entry}=h.journal();
  const attachment=await library.readPdfAttachment(source);
  const folder='20261201000000-folder1', shape={id:folder,type:'doc',title:'资料夹'};
  const folderDoc={id:folder,notebookId:notebook,path:`/${workId}/${folder}.sy`,attrs:{...shape} as Record<string,string>};
  h.docs.set(folder,folderDoc);
  for (const d of h.docs.values()) if (d.id===source||d.path.startsWith(`/${workId}/${source}/`)) {
    d.path=d.path.replace('/'+workId+'/',`/${workId}/${folder}/`);
  }
  assert.deepEqual(await library.readPdfAttachment(source),attachment);
  assert.equal(await new ReaderPdfImports(options).add(workId,file,current),source);
  h.references.set(otherWork,[source]);
  assert.equal((await h.options.context.assertSource(otherWork,source)).kind,'reference');
  const referenced=await h.reading.open(otherWork,source,current);
  assert.notEqual(referenced.workspaceId,entry.workspaceId);
  assert.equal(referenced.notesDocumentId,entry.notesDocumentId);
  assert.deepEqual(await library.readPdfAttachment(referenced.sourceDocumentId),attachment);
  assert.equal(native.uploads.length,1);
  folderDoc.attrs[A.role]='reader-container';
  await assert.rejects(library.readPdfAttachment(source));
  await assert.rejects(new ReaderPdfImports(options).add(workId,file,current));
  delete folderDoc.attrs[A.role];h.docs.delete(folder);
  await assert.rejects(library.readPdfAttachment(source));
});

test('a changed primary marker, notes identity or incomplete attachment receipt cannot complete an import', async () => {
  const h=setup(), file=pdf(), prepare=h.options.prepare, bind=h.options.library.bindPdfAttachment;
  h.options.library.bindPdfAttachment=async(...args)=>({...await bind(...args),primary:false});
  await assert.rejects(h.imports().add(workId,file,current));
  const {entry}=h.journal();
  assert.equal(entry.state,'prepared');
  h.options.library.bindPdfAttachment=bind;
  h.options.prepare=async(...args)=>({...await prepare(...args),notesDocumentId:otherWork});
  await assert.rejects(h.imports().add(workId,file,current));
  assert.equal(h.journal().entry.notesDocumentId,entry.notesDocumentId);
  h.options.prepare=prepare;
  const attrs=h.docs.get(entry.sourceId)!.attrs;
  attrs['custom-hermes-reader-pdf-primary']=otherWork;
  await assert.rejects(h.imports().add(workId,file,current));
  assert.equal(attrs['custom-hermes-reader-pdf-primary'],otherWork);
  assert.equal(h.journal().entry.state,'prepared');
});

test('corrupt journals and failed journal readbacks stop before any native creation', async () => {
  const h=setup(), {storage}=h.options, save=storage.saveData.bind(storage), file=pdf();
  storage.saveData=async(key,value)=>save(key,{...value as Record<string,unknown>,operationId:'corrupt'});
  await assert.rejects(h.imports().add(workId,file,current));
  assert.equal(h.state.createCalls,0);
  const before=structuredClone(h.disk);
  storage.saveData=save;
  await assert.rejects(h.imports().add(workId,file,current));
  assert.deepEqual(h.disk,before);
});
