import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import * as contracts from '../src/reader/contracts.ts';
import {fixture, notebook, operationA, operationB, source} from './helpers/reader-native-fixture.ts';

const external = '20261201000000-extnote';
const second = '20261201000000-another';
const binding = 'custom-hermes-reader-linked-notes-id';
type NativeFixture = ReturnType<typeof fixture>;

function ordinary(f:NativeFixture, id = external) {
  const doc = {id,notebookId:notebook,path:'/'+id+'.sy',attrs:{id,type:'doc',title:'合成手写笔记'} as Record<string,string>};
  f.docs.set(id,doc);
  return doc;
}

async function article() {
  const f = fixture(), library = f.library();
  const workspace = await library.createWorkspace(source,'合成阅读',operationA);
  assert.equal(typeof library.setNoteSelection,'function','the native library can select an existing note');
  return {f,library,workspace};
}

test('linking an existing note changes only one native attribute and every workspace for the article sees it', async () => {
  const {f,library,workspace} = await article();
  const other = await library.createWorkspace(source,'另一工作区',operationB);
  const note = ordinary(f), canonical = f.docs.get(workspace.notesDocumentId)!;
  canonical.attrs.title = '原有默认笔记';
  canonical.attrs['custom-user-label'] = '保存';
  assert.deepEqual(await library.noteSelection(workspace),{
    documentId:canonical.id,title:'原有默认笔记',defaultTitle:'原有默认笔记',linked:false,
  });
  const originalDocs = structuredClone([...f.docs]), originalBlocks = structuredClone([...f.blocks]);
  const writes:unknown[] = [];
  const call = f.options.kernel.call;
  f.options.kernel.call = async (path,body) => {
    if (path==='/api/attr/setBlockAttrs') writes.push(structuredClone(body));
    return call(path,body);
  };
  const linked = await library.setNoteSelection(workspace,external);
  assert.equal(linked.notesDocumentId,canonical.id);
  assert.equal(linked.linkedNotesDocumentId,note.id);
  assert.equal(contracts.readerNoteId(linked),note.id);
  assert.deepEqual({...canonical.attrs,[binding]:undefined},{...originalDocs.find(([id])=>id===canonical.id)![1].attrs,[binding]:undefined});
  assert.deepEqual(await f.library().noteSelection(linked),{
    documentId:external,title:'合成手写笔记',defaultTitle:'原有默认笔记',linked:true,
  });
  note.attrs.title = '用户改名';
  assert.equal((await library.noteSelection(linked)).title,'用户改名');
  note.attrs.title = '合成手写笔记';
  assert.deepEqual((await library.sharedMaterials(source))?.note,{id:external,title:'合成手写笔记',linked:true});
  const reopened = await f.library().loadWorkspace(other.workspaceId);
  assert.equal(reopened.notesDocumentId,canonical.id);
  assert.equal(reopened.linkedNotesDocumentId,external);
  const restored = await library.setNoteSelection(reopened,null);
  assert.equal(contracts.readerNoteId(restored),canonical.id);
  assert.equal((await library.loadWorkspace(workspace.workspaceId)).linkedNotesDocumentId,undefined);
  assert.deepEqual(writes,[{id:canonical.id,attrs:{[binding]:external}},{id:canonical.id,attrs:{[binding]:''}}]);
  assert.deepEqual([...f.docs].filter(([id])=>id!==canonical.id),originalDocs.filter(([id])=>id!==canonical.id));
  assert.deepEqual([...f.blocks],originalBlocks);
});

test('a missing selected document leaves the original and its outline readable and allows explicit reset', async () => {
  const {f,library,workspace} = await article();
  ordinary(f);
  const linked = await library.setNoteSelection(workspace,external);
  f.docs.delete(external);
  const readDocument = f.options.kernel.read.readDocument;
  let selectedReads = 0;
  f.options.kernel.read.readDocument = async id => {
    if (id===external) selectedReads++;
    return readDocument(id);
  };
  const loaded = await f.library().loadWorkspace(workspace.workspaceId);
  assert.equal(loaded.linkedNotesDocumentId,external);
  assert.equal(selectedReads,0);
  const selection = await library.noteSelection(loaded);
  assert.equal(selection.documentId,external);
  assert.equal(selection.linked,true);
  assert.ok(selection.unavailable);
  const shared = await library.sharedMaterials(source);
  assert.equal(shared?.outline?.mapDocumentId,workspace.outlineMapDocumentId);
  assert.ok(shared?.note.unavailable);
  await assert.rejects(library.notesOutline(linked));
  await assert.rejects(library.verifySaved(linked));
  const restored = await library.setNoteSelection(loaded,null);
  assert.equal((await library.noteSelection(restored)).documentId,workspace.notesDocumentId);
});

test('native reads use the selected root, allow all its heading levels, and reject a changed binding', async () => {
  const {f,library,workspace} = await article();
  ordinary(f); ordinary(f,second);
  const linked = await library.setNoteSelection(workspace,external);
  for (const level of [1,2,3,4,5,6]) {
    const id = '20261201000000-header'+level, content = '用户小节 '+level;
    f.blocks.set(id,{id,root:external,type:'h',subType:'h'+level,content,markdown:'#'.repeat(level)+' '+content,
      attrs:{id,'custom-hermes-reader-source-heading-id':second}});
  }
  assert.deepEqual((await library.notesOutline(linked)).map(item=>[item.text,item.sourceHeadingId]),
    [1,2,3,4,5,6].map(level=>['用户小节 '+level,null]));
  const saved = await library.verifySaved(linked);
  assert.match(saved.source,/第一章/);
  assert.match(saved.notes,/用户小节 6/);
  assert.doesNotMatch(saved.notes,/第一章/);
  await assert.rejects(library.notesOutline(workspace));
  await assert.rejects(library.verifySaved({...linked,sourceDocumentId:second}));
  await assert.rejects(library.setNoteSelection(workspace,second));
  const call = f.options.kernel.call;
  f.options.kernel.call = async (path,body) => {
    if (path==='/api/block/getBlockKramdown' && body?.id===external) f.docs.get(workspace.notesDocumentId)!.attrs[binding]=second;
    return call(path,body);
  };
  await assert.rejects(library.verifySaved(linked));
  assert.equal((await library.loadWorkspace(workspace.workspaceId)).linkedNotesDocumentId,second);
});

test('selection requires a current article, a native document ID and an ordinary note with a usable title', async () => {
  const {f,library,workspace} = await article();
  const note = ordinary(f);
  for (const target of [source,workspace.notesDocumentId,workspace.containerId,workspace.outlineMapDocumentId,workspace.workspaceId,
    '20261201000000-missing',' '+external,external+'\n']) {
    await assert.rejects(library.setNoteSelection(workspace,target),target);
  }
  for (const attrs of [{id:source},{type:'p'},{title:' '},{'custom-hermes-reader-role':'reader-ai-map'},
    {'custom-hermes-reader-pdf-primary':external},{'custom-ai-work-v0':'1'},{'custom-ai-work-role':'control'},
    {'custom-bind-reminders':'synthetic-reminder'},{'custom-task-projectid':'synthetic-project'}]) {
    const before = {...note.attrs};
    Object.assign(note.attrs,attrs);
    await assert.rejects(library.setNoteSelection(workspace,external),JSON.stringify(attrs));
    note.attrs=before;
  }
  await assert.rejects(library.setNoteSelection({...workspace,containerId:external},external));
  assert.equal(f.docs.get(workspace.notesDocumentId)!.attrs[binding],undefined);
});

test('a concurrent relink while confirming an external note prevents dispatch of the stale selection', async () => {
  const {f,library,workspace} = await article();
  ordinary(f); ordinary(f,second);
  const canonical = f.docs.get(workspace.notesDocumentId)!;
  const target = f.options.kernel.read.readDocument;
  f.options.kernel.read.readDocument = async id => {
    const doc = await target(id);
    if (id===external) canonical.attrs[binding]=second;
    return doc;
  };
  await assert.rejects(library.setNoteSelection(workspace,external));
  assert.equal(canonical.attrs[binding],second);
});

test('a workspace that loses its native ownership while checking the chosen note cannot change the article binding',async()=>{
  const {f,library,workspace}=await article();
  ordinary(f);
  const get=f.options.kernel.read.readDocument;
  f.options.kernel.read.readDocument=async id=>{
    if(id===external)f.docs.get(workspace.workspaceId)!.attrs['custom-hermes-reader-workspace-id']=second;
    return get(id);
  };
  await assert.rejects(library.setNoteSelection(workspace,external));
  assert.equal(f.docs.get(workspace.notesDocumentId)!.attrs[binding],undefined);
});

test('a link cannot dispatch after the dialog closes during the last binding read', async () => {
  const {f,library,workspace} = await article();
  ordinary(f);
  const target = f.options.kernel.read.readDocument;
  let current = true;
  f.options.kernel.read.readDocument = async id => {
    const doc = await target(id);
    if (id===external) current=false;
    return doc;
  };
  await assert.rejects(library.setNoteSelection(workspace,external,()=>current));
  assert.equal((await library.loadWorkspace(workspace.workspaceId)).linkedNotesDocumentId,undefined);
});

test('searching for notes excludes the article and control roots before applying the result limit', async () => {
  const {f,library,workspace}=await article();
  assert.equal(typeof library.searchNotes,'function','notes can be searched without reading candidate bodies');
  const db=new DatabaseSync(':memory:');
  try{
    db.exec('create table blocks(id text,root_id text,type text,content text,hpath text,updated int,box text); create table attributes(block_id text,name text,value text)');
    const insert=db.prepare('insert into blocks values(?,?,?,?,?,?,?)'),attr=db.prepare('insert into attributes values(?,?,?)');
    const add=(id:string,updated=1)=>insert.run(id,id,'d',"手写_'+%",'/合成',updated,notebook);
    add(external); add(source); add(workspace.notesDocumentId);
    for(let i=0;i<30;i++){
      const id='20261201000000-task'+String(i).padStart(3,'0');
      add(id,3);attr.run(id,i%2?'custom-task-projectid':'custom-bind-reminders','synthetic');
    }
    for(const [id,key] of [[second,'custom-ai-work-v0'],[workspace.workspaceId,'custom-hermes-reader-role'],[workspace.outlineMapDocumentId,'custom-hermes-reader-pdf-primary']]){
      add(id,2);attr.run(id,key,'1');
    }
    const call=f.options.kernel.call;
    f.options.kernel.call=async (path,body)=>path==='/api/query/sql'?db.prepare(String(body?.stmt)).all():call(path,body);
    const found=await library.searchNotes(workspace,"_'+%");
    assert.deepEqual(found,{items:[{documentId:external,title:"手写_'+%",path:'/合成'}],hasMore:false});
    assert.ok((await library.searchSources("_'+%")).hasMore);
  }finally{db.close();}
});

for(const operation of ['notesOutline','verifySaved'] as const)test(operation+' rechecks a linked document that gains a Work role during the read',async()=>{
  const {f,library,workspace}=await article(),note=ordinary(f);
  const linked=await library.setNoteSelection(workspace,external),call=f.options.kernel.call;
  f.options.kernel.call=async (path,body)=>{
    const result=await call(path,body);
    if(body?.id===external && path===(operation==='notesOutline'?'/api/block/getChildBlocks':'/api/block/getBlockKramdown'))note.attrs['custom-ai-work-v0']='1';
    return result;
  };
  await assert.rejects(library[operation](linked));
});

test('loading the article captures the note choice after the original and workspace payload finish loading',async()=>{
  const {f,library,workspace}=await article();
  ordinary(f);
  const get=f.options.kernel.read.readDocument,canonical=f.docs.get(workspace.notesDocumentId)!;
  let sourceReads=0;
  f.options.kernel.read.readDocument=async id=>{
    if(id===source && ++sourceReads===2)canonical.attrs[binding]=external;
    return get(id);
  };
  assert.equal((await library.loadWorkspace(workspace.workspaceId)).linkedNotesDocumentId,external);
});

test('仅笔记同名同路径时补上可见笔记本名称，只读取一次列表，失败时保留原路径',async()=>{
  const {f,library,workspace}=await article(),call=f.options.kernel.call;
  const other='20261201000000-book002';
  const rows=[external,second].map((id,i)=>({id,root_id:id,box:i?other:notebook,type:'d',content:'摘录',hpath:'/课程/摘录',reader_role:null}));
  let reads=0,fail=false;
  f.options.kernel.call=async(path,body)=>{
    if(path==='/api/query/sql'){
      assert.match(String(body?.stmt),/b\.box/);
      return rows;
    }
    if(path==='/api/notebook/lsNotebooks'){
      reads++;
      if(fail)throw Error('offline');
      return {notebooks:[{id:notebook,name:'工作'},{id:other,name:'生活'}]};
    }
    return call(path,body);
  };
  const search=async()=>(await library.searchNotes(workspace,'摘录')).items.map(item=>item.path);
  assert.deepEqual(await search(),['工作 /课程/摘录','生活 /课程/摘录']);
  assert.equal(reads,1);
  fail=true;
  assert.deepEqual(await search(),['/课程/摘录','/课程/摘录']);
  rows[1].hpath='/其他/摘录';
  assert.deepEqual(await search(),['/课程/摘录','/其他/摘录']);
  assert.equal(reads,2);
});
