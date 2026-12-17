import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture, notebook, operationA, source, type Block} from './helpers/reader-native-fixture.ts';

const linkedId = '20261115000000-exnote1';
const linkedAttr = 'custom-hermes-reader-linked-notes-id';
const marker = 'custom-hermes-reader-template-key';
type Native = ReturnType<typeof fixture>;

function addNoteBlock(f:Native,id:string,content:string,level?:number) {
  const type = level ? 'h' : 'p';
  const block:Block = {id,root:linkedId,type,content,markdown:content,attrs:{id}};
  if (level) { block.subType='h'+level; block.markdown='#'.repeat(level)+' '+content; }
  f.blocks.set(id,block);
}
function nativeDocument(f:Native,id:string) {
  return [...f.blocks.values()].filter(b=>b.root===id);
}
async function workspaceWithNote() {
  const f=fixture('outline'), library=f.library();
  const workspace=await library.createWorkspace(source,'合成记录',operationA);
  f.docs.set(linkedId,{id:linkedId,notebookId:notebook,path:'/'+linkedId+'.sy',attrs:{id:linkedId,type:'doc',title:'我的合成笔记'}});
  const selection=f.docs.get(workspace.notesDocumentId)!.attrs;
  selection[linkedAttr]=linkedId;
  return {f,library,workspace,selection,linked:{...workspace,linkedNotesDocumentId:linkedId}};
}

test('the selected native heading includes its deeper levels and stops at the next peer in the linked note', async () => {
  const {f,library,workspace,linked}=await workspaceWithNote();
  const chosen='20261115000000-goal001', peer='20261115000000-peer001';
  addNoteBlock(f,'20261115000000-out0001','范围',1);
  addNoteBlock(f,chosen,'这一节',4);
  addNoteBlock(f,'20261115000000-dep0001','子标题',6);
  addNoteBlock(f,'20261115000000-txt0001','我原来的想法。');
  addNoteBlock(f,peer,'同级下一节',4);
  const canonical=structuredClone(nativeDocument(f,workspace.notesDocumentId));
  await library.insertTemplate(linked,chosen);
  await f.library().insertTemplate(linked,chosen);
  const after=nativeDocument(f,linkedId);
  assert.deepEqual(after.map(b=>b.attrs[marker] ?? b.content),[
    '范围','这一节','子标题','我原来的想法。','core','understanding','quotes','同级下一节',
  ]);
  assert.ok(after.filter(b=>b.attrs[marker]).every(b=>b.type==='p'));
  assert.deepEqual(nativeDocument(f,workspace.notesDocumentId),canonical);
});

test('a linked note without headings takes explicit repeated insertions at its end and keeps its original body', async () => {
  const {f,library,linked}=await workspaceWithNote();
  addNoteBlock(f,'20261115000000-txt0001','我已有的文字。');
  await library.insertTemplate(linked,linkedId);
  await f.library().insertTemplate(linked,linkedId);
  const after=nativeDocument(f,linkedId);
  assert.deepEqual(after.map(b=>b.attrs[marker] ?? b.content),['我已有的文字。','core','understanding','quotes']);
  assert.ok(after.every(b=>b.type==='p'));
  addNoteBlock(f,'20261115000000-new0001','后来新增的标题',1);
  await assert.rejects(library.insertTemplate(linked,linkedId),/章节|标题/);
  assert.equal(nativeDocument(f,linkedId).length,5);
});

test('writing prompts to a large existing note cannot exceed the native readback block limit', async () => {
  const {f,library,linked}=await workspaceWithNote();
  for (let i=0;i<4998;i++) addNoteBlock(f,'20261201000000-'+String(i).padStart(7,'0'),'');
  await assert.rejects(library.insertTemplate(linked,linkedId));
  assert.equal(nativeDocument(f,linkedId).length,4998);
  assert.equal(f.disk.has('reader-v1-template-'+linkedId+'-'+linkedId),false);
});

test('a changed active note or dismissed view after preparation cancels the native write', async () => {
  for (const change of ['article selection','view'] as const) {
    const {f,library,workspace,selection}=await workspaceWithNote();
    delete selection[linkedAttr];
    const [heading]=await library.notesOutline(workspace);
    let current=true;
    const saveData=f.options.storage.saveData;
    f.options.storage.saveData=async(key,value)=>{
      await saveData(key,value);
      if (key.startsWith('reader-v1-template-') && (value as {state:string}).state==='pending') {
        if (change==='article selection') selection[linkedAttr]=linkedId;
        else current=false;
      }
    };
    await assert.rejects(library.insertTemplate(workspace,heading.id,()=>current));
    assert.equal([...f.blocks.values()].filter(b=>b.attrs[marker]).length,0);
    delete selection[linkedAttr];
    current=true;
    f.options.storage.saveData=saveData;
    await f.library().insertTemplate(workspace,heading.id,()=>current);
    assert.equal(nativeDocument(f,workspace.notesDocumentId).filter(b=>b.attrs[marker]).length,3);
  }
});

test('recovering a lost receipt leaves the journal pending when another view switches notes during verification', async () => {
  const {f,library,workspace,selection}=await workspaceWithNote();
  delete selection[linkedAttr];
  const [heading]=await library.notesOutline(workspace);
  const call=f.options.kernel.call;
  let writes=0;
  f.options.kernel.call=async(path,body)=>{
    if (path!=='/api/block/insertBlock') return call(path,body);
    writes++;
    await call(path,body);
    throw Error('回执丢失');
  };
  await assert.rejects(library.insertTemplate(workspace,heading.id),/回执/);
  const key='reader-v1-template-'+workspace.notesDocumentId+'-'+heading.id;
  const pending=structuredClone(f.disk.get(key));
  assert.equal((pending as {state:string}).state,'pending');
  f.options.kernel.call=async(path,body)=>{
    const value=await call(path,body);
    if (path==='/api/attr/batchGetBlockAttrs') selection[linkedAttr]=linkedId;
    if (path==='/api/block/insertBlock') writes++;
    return value;
  };
  await assert.rejects(f.library().insertTemplate(workspace,heading.id));
  assert.deepEqual(f.disk.get(key),pending);
  assert.equal(writes,1);
});
