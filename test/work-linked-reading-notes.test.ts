import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {WorkCatalog, WorkMaterials} from '../src/work/catalog.ts';
import {WorkPage} from '../src/work/page.ts';
import type {ReaderOutlineMap} from '../src/reader/contracts.ts';
import type {ReaderPdfAttachment} from '../src/reader/pdf-attachment.ts';

const workId = '20261201000000-work001';
const referenceId = '20261201000000-source2';
const notesId = '20261201000000-mylog01';
const otherId = '20261201000000-mylog02';
const firstMap = '20261201000000-map0001';
const secondMap = '20261201000000-map0002';
type Note = {id: string; title: string; linked?: true; unavailable?: string};

function outline(sourceDocumentId: string, mapDocumentId: string): ReaderOutlineMap {
  return {schemaVersion:1, kind:'outline', sourceDocumentId, mapDocumentId, title:'原文大纲', workspaceId:null,
    scope:{kind:'full-document'}, sourceSnapshotDigest:'0'.repeat(64), generatedBy:null,
    tree:{id:'root', text:'大纲', children:[], sourceRefs:[]}};
}

function fixture() {
  const members = new Map([[workId,'调研'], [referenceId,'采访'], [notesId,'研究手记']]);
  const entry: Note = {id:notesId, title:'研究手记', linked:true};
  const notes = new Map([[workId,entry], [referenceId,entry]]);
  const tasks = new Set<string>();
  const pdfs = new Map<string,ReaderPdfAttachment>();
  const outlines = new Map([[workId,outline(workId,firstMap)], [referenceId,outline(referenceId,secondMap)]]);
  const readableDocuments = async (ids:string[]) => new Set(ids.filter(id=>members.has(id)||id===otherId));
  const disk = new Map<string,unknown>([['work-material-kinds-v1-'+workId,
    {schemaVersion:1, workId, classes:{[notesId]:'appendix'}}]]);
  const materials = new WorkMaterials({
    storage:{loadData:async key=>structuredClone(disk.get(key)), saveData:async (key,data)=>{disk.set(key,structuredClone(data));}},
    context:{assertReviewSource:async (id,doc)=>{
      assert.equal(id,workId);assert.ok(members.has(doc),'source belongs to this Work');
      return {documentId:doc, title:members.get(doc)!, kind:doc===workId?'root':doc===referenceId?'reference':'child', taskIds:[]};
    }},
    inventory:{readableDocuments, sourcesWithReaderRecords:async ids=>new Set(ids.filter(id=>notes.has(id)))},
    library:{listWorkMaps:async()=>[], loadWorkMap:async()=>assert.fail('No AI maps in this Work'),readPdfAttachment:async id=>pdfs.get(id)??null,
      sharedMaterials:async id=>({note:notes.get(id)!, outline:outlines.get(id)!})},
    withWriter:async (_work,update)=>update()
  });
  const catalog = new WorkCatalog({
    store:{listWorks:async()=>[workId], getResume:async()=>null, listChats:async()=>[],
      listTasks:async()=>[...tasks].map(taskId=>({workId,taskId,connectionId:'siyuan-native-local'}))},
    service:{readWork:async id=>({id, title:'调研', status:'active', goal:''}), listExternalDocuments:async()=>[referenceId]},
    host:{getDocumentPath:async id=>'/'+id+'.sy', getDocumentTitle:async id=>members.get(id)!, listDescendantDocuments:async()=>[notesId]},
     taskReader:{listRecent:async()=>({kind:'found',value:[]}),
      getTask:async id=>tasks.has(id)?{kind:'found',value:{id,title:'核对手记',documentId:notesId,completed:false,createdAt:'2026-12-01',projectId:null}}:{kind:'missing'}},
    materials, readableDocuments
  });
  const list = async () => (await catalog.load(workId,true)).works[0].materials!.value!;
  return {materials, catalog, list, notes, pdfs, tasks};
}

test('two source articles can share one existing Work appendix without changing its category, reading actions, or either outline',async()=>{
  const f=fixture(), listing=await f.list();
  const original=listing.items.find(item=>item.id===notesId&&!item.derived);
  assert.ok(original,'the native Work member is still listed');
  assert.deepEqual([original.kind,original.category,original.sourceState,original.readerEligible,original.classifiable],
    ['child','appendix','verified',true,true]);
  const notes=listing.items.filter(item=>item.derived?.role==='reader-notes');
  assert.deepEqual(notes.map(note=>[note.id,note.category,note.kind,note.derived!.sourceDocumentId,note.derived!.sourceTitle]),[
    [notesId,'note','root',workId,'调研'],[notesId,'note','external',referenceId,'采访']
  ]);
  assert.ok(notes.every(note=>!note.classifiable&&!note.readerEligible));
  assert.deepEqual(listing.items.filter(row=>row.category==='map').map(row=>row.id),[firstMap,secondMap]);
  assert.deepEqual(listing.issues,[]);
});

test('an unavailable external note keeps its source outline, and a stale Work note button cannot resolve that target',async()=>{
  const f=fixture();
  const outside:Note={id:otherId,title:'访谈笔记',linked:true};
  f.notes.set(referenceId,outside);
  const old=(await f.list()).items.find(row=>row.id===otherId)!;
  assert.equal(old.derived?.sourceDocumentId,referenceId);
  assert.equal(await f.materials.resolve(workId,old,()=>true),null);
  f.notes.set(referenceId,{...outside,unavailable:'已选笔记已删除，请重新选择'});
  const listing=await f.list();
  assert.equal(listing.items.some(row=>row.id===otherId),false);
  assert.ok(listing.items.some(row=>row.id===secondMap));
  assert.ok(listing.items.some(row=>row.derived?.sourceDocumentId===workId&&row.category==='note'));
  assert.match(listing.issues.join(' '),/采访.*已选笔记已删除/);
  await assert.rejects(f.materials.resolve(workId,old,()=>true));
});

test('contradictory managed and ordinary identities cannot open an ambiguous note and leave both independent outlines available',async()=>{
  const f=fixture();
  f.notes.set(workId,{id:otherId,title:'通用手记',linked:true});
  f.notes.set(referenceId,{id:otherId,title:'自动阅读笔记'});
  const listing=await f.list();
  assert.deepEqual(listing.items.filter(row=>row.id===otherId),[]);
  assert.ok(listing.issues.length);
  assert.deepEqual(listing.items.filter(row=>row.category==='map').map(row=>row.id),[firstMap,secondMap]);
});

test('an ambiguous PDF attachment cannot displace an ordinary linked note or the source it would have replaced',async()=>{
  const f=fixture();
  f.notes.set(workId,{id:otherId,title:'独立手记',linked:true});
  f.pdfs.set(referenceId,{sourceDocumentId:referenceId,attachmentDocumentId:otherId,fileName:'采访.pdf',assetPath:'assets/report.pdf',primary:true});
  const listing=await f.list();
  assert.ok(listing.items.some(row=>row.id===referenceId&&!row.derived));
  assert.deepEqual(listing.items.filter(row=>row.id===otherId).map(row=>row.category),['note']);
  assert.match(listing.issues.join(' '),/采访.*PDF/);
});

async function openMaterials(f:ReturnType<typeof fixture>, documentId?:string) {
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true});
  const root=dom.window.document.querySelector('main')!, opened:string[][]=[];
  const page=new WorkPage(root,{context:null, catalog:f.catalog, actions:{
    enter:async()=>{}, resume:async()=>{}, task:async()=>{}, create:async()=>{}, linkDocument:async()=>{}, openReader:async()=>{},
    resolveMaterial:(...args)=>f.materials.resolve(...args), classifyMaterial:(...args)=>f.materials.classify(...args),
    openDocument:async (_work,id)=>{opened.push(['editor',id]);}, openMaterial:async (_work,id)=>{opened.push(['reader',id]);},
    openSharedNote:async (id,current)=>{if(current())opened.push(['note',id]);}
  }});
  page.show({kind:'detail',workId,section:'documents',documentId});await page.refresh();
  const relation=(source:string)=>root.querySelector<HTMLElement>('[data-material-role="reader-notes"][data-source-document-id="'+source+'"]')!;
  const member=()=>root.querySelector<HTMLElement>('[data-material-id="'+notesId+'"]:not([data-material-role])')!;
  const click=async (row:HTMLElement,action:string)=>{
    const button=row.querySelector<HTMLButtonElement>('[data-page-action="'+action+'"]');
    assert.ok(button,'the visible row offers '+action);button.click();
    await new Promise<void>(resolve=>setTimeout(resolve,0));
  };
  return {root, opened, page, relation, member, click, close:()=>{page.dispose();dom.window.close();}};
}

test('each Notes row opens the selected native target using the clicked source, even when another source shares the same target',async()=>{
  const f=fixture(), v=await openMaterials(f);
  try{
    assert.equal(v.relation(workId).closest('section')?.getAttribute('aria-label'),'本项目的资料');
    assert.equal(v.relation(referenceId).closest('section')?.getAttribute('aria-label'),'已引用的资料');
    await v.click(v.relation(referenceId),'open-derived');
    assert.deepEqual(v.opened,[['note',notesId]]);
    f.notes.set(referenceId,{id:otherId,title:'访谈笔记',linked:true});
    await v.click(v.relation(referenceId),'open-derived');
    assert.match(v.root.querySelector('[data-page-notice]')?.textContent??'',/已变化/);
    await v.click(v.relation(workId),'open-derived');
    await v.page.refresh();await v.click(v.relation(referenceId),'open-derived');
    assert.deepEqual(v.opened,[['note',notesId],['note',notesId],['note',otherId]]);
  }finally{v.close();}
});

test('a document route, editor, Reader and classification all keep targeting the ordinary Work member when its notes appear earlier on the page',async()=>{
  const f=fixture(), v=await openMaterials(f,notesId);
  try{
    const original=v.member();
    assert.deepEqual([...v.root.querySelectorAll('article[aria-current="true"]')],[original]);
    assert.equal(v.root.ownerDocument.activeElement,original);
    await v.click(original,'document');await v.click(original,'read-material');
    assert.deepEqual(v.opened,[['editor',notesId],['reader',notesId]]);
    original.querySelector<HTMLSelectElement>('[data-material-class]')!.value='note';
    original.querySelector('[data-material-class]')!.dispatchEvent(new v.root.ownerDocument.defaultView!.Event('change',{bubbles:true}));
    await new Promise<void>(resolve=>setTimeout(resolve,0));
    assert.equal(v.member().closest<HTMLElement>('[data-material-category]')?.dataset.materialCategory,'note');
    assert.equal(v.root.ownerDocument.activeElement,v.member());
    assert.equal(v.root.querySelectorAll('[data-material-category="note"] [data-material-id="'+notesId+'"]').length,3);
  }finally{v.close();}
});

test('returning from a removed task puts focus on the ordinary member that owned its link',async()=>{
  const f=fixture();f.tasks.add('review');
  const v=await openMaterials(f);
  try{
    await v.click(v.member(),'material-task');
    assert.equal(v.root.ownerDocument.activeElement?.getAttribute('data-linked-task-id'),'review');
    f.tasks.clear();await v.page.refresh();
    await v.click(v.root,'back');
    assert.equal(v.root.ownerDocument.activeElement,v.member());
  }finally{v.close();}
});
