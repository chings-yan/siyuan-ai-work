import test from 'node:test';
import assert from 'node:assert/strict';
import {nativePdf} from './helpers/reader-pdf-fixture.ts';
import {notebook, operationA, source} from './helpers/reader-native-fixture.ts';

const marker='custom-hermes-reader-pdf-citation';
const linkedId='20261201000000-mynotes';
async function fixture(){
  const f=nativePdf('outline'),library=f.library(),workspace=await library.createWorkspace(source,'阅读',operationA);
  const attachment=await library.bindPdfAttachment(workspace,new File(['%PDF-1.7\n%%EOF'],'观察 [记录](1).pdf',{type:'application/pdf'}));
  const reference={attachment,page:7};
  const blocks=(root:string)=>[...f.blocks.values()].filter(b=>b.root===root);
  f.docs.set(linkedId,{id:linkedId,notebookId:notebook,path:'/'+linkedId+'.sy',attrs:{id:linkedId,type:'doc',title:'我的笔记'}});
  return {...f,library,workspace,reference,blocksFor:blocks,reopen:f.library};
}

test('a verified native PDF reference stays under its selected heading, survives restart and a lost write receipt',async()=>{
  const f=await fixture(),{library:l,workspace:w,reference:r}=f;
  const [first,second]=await l.notesOutline(w),before=f.blocksFor(w.notesDocumentId);
  assert.ok(l.savePdfPageReference,'a selected PDF page can be appended to a native note');
  const original=f.options.kernel.call;let inserts=0;
  f.options.kernel.call=async(path,data)=>{
    const value=await original(path,data);
    if(path==='/api/block/insertBlock'){inserts++;if(inserts===1)throw Error('synthetic lost receipt');}
    return value;
  };
  await l.savePdfPageReference(w,first.id,r,()=>true).catch(()=>{});
  await f.reopen().savePdfPageReference(w,first.id,r,()=>true);
  const notes=f.blocksFor(w.notesDocumentId),saved=notes.find(b=>b.attrs[marker]);
  assert.ok(saved);assert.equal(inserts,1);
  assert.deepEqual(notes.map(b=>b.id),[first.id,saved.id,second.id]);
  assert.deepEqual(notes.filter(b=>b!==saved),before);
  assert.match(saved.markdown,/观察/);assert.match(saved.markdown,/第 7 页/);
  const href=r.attachment.assetPath+'#page=7';
  assert.ok(saved.markdown.includes(']('+href+')'));
  assert.deepEqual(await f.reopen().readPdfPageReference(w,saved.id,href),r);
  for(const wrong of [href.replace('#page=7','#page=8'),'https://external.invalid/'+href,href.replace('assets/','assets/other-')]){
    await assert.rejects(f.reopen().readPdfPageReference(w,saved.id,wrong));
  }
  saved.markdown='[换过的链接](assets/other.pdf#page=7)';
  await assert.rejects(f.reopen().readPdfPageReference(w,saved.id,href));
});

test('a heading-free linked note accepts an append at its end and guards against a stale note, source, section, asset, or page',async()=>{
  const f=await fixture(),{library:l,workspace:w,reference:r}=f;
  const linked=await l.setNoteSelection(w,linkedId);
  assert.ok(l.savePdfPageReference,'the linked note must have a verified append path');
  const first='20261201000000-mytext1';
  f.blocks.set(first,{id:first,root:linkedId,type:'p',content:'自己的正文',markdown:'自己的正文',attrs:{id:first}});
  const save=(scope=linked,section:string|null=null,ref=r,check=()=>true,verify?:()=>Promise<void>)=>
    l.savePdfPageReference(scope,section,ref,check,verify);
  for(const page of [0,-1,2.5,Infinity,Number.MAX_SAFE_INTEGER+1])await assert.rejects(save(linked,null,{...r,page}));
  await assert.rejects(save(w));
  await assert.rejects(save({...linked,sourceDocumentId:linkedId}));
  await assert.rejects(save(linked,first));
  await assert.rejects(save(linked,null,{...r,attachment:{...r.attachment,assetPath:'assets/other.pdf'}}));
  await assert.rejects(save(linked,null,{...r,attachment:{...r.attachment,attachmentDocumentId:linkedId}}));
  await assert.rejects(save(linked,null,r,()=>false));
  await assert.rejects(save(linked,null,r,()=>true,async()=>{throw Error('Work no longer owns source');}));
  assert.deepEqual(f.blocksFor(linkedId).map(b=>b.id),[first]);
  await save();
  const [original,saved]=f.blocksFor(linkedId);assert.equal(original.markdown,'自己的正文');assert.ok(saved.attrs[marker]);
  assert.deepEqual(await l.readPdfPageReference(linked,saved.id,r.attachment.assetPath+'#page=7'),r);
  await l.setNoteSelection(linked,null);
  await assert.rejects(l.readPdfPageReference(w,saved.id,r.attachment.assetPath+'#page=7'));
  assert.equal(f.blocksFor(w.notesDocumentId).filter(b=>b.attrs[marker]).length,0);
});

test('loss of the attachment while the Work membership check is in flight cannot publish a stale page link',async()=>{
  const f=await fixture(),{library,workspace,reference}=f;
  await assert.rejects(library.savePdfPageReference(workspace,null,reference,()=>true,async()=>{
    f.assets.delete(reference.attachment.assetPath);
  }));
  assert.equal(f.blocksFor(workspace.notesDocumentId).some(b=>b.attrs[marker]),false);
});

test('a part citation remains before its child chapter and an H3 citation is saved in that section',async()=>{
 const f=await fixture(),{library,workspace,reference}=f;
 const [parent,child]=f.blocksFor(workspace.notesDocumentId);
 for(const [i,b] of [parent,child].entries()){
   const level=i===0?1:3;
   b.attrs['custom-hermes-reader-note-level']=String(level);b.subType='h'+level;
 }
 await library.savePdfPageReference(workspace,parent.id,reference,()=>true);
 await library.savePdfPageReference(workspace,child.id,{...reference,page:8},()=>true);
 const notes=f.blocksFor(workspace.notesDocumentId);
 assert.deepEqual(notes.map(b=>b.type),['h','p','h','p']);
 assert.equal(notes[0].id,parent.id);assert.equal(notes[2].id,child.id);
 assert.match(notes[1].markdown,/#page=7/);assert.match(notes[3].markdown,/#page=8/);
});
