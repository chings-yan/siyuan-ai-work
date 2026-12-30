import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {WorkCatalog, type CatalogDocument} from '../src/work/catalog.ts';
import * as catalogModule from '../src/work/catalog.ts';
import {WorkPage, type WorkPageActions} from '../src/work/page.ts';
import {fixture as nativeFixture, operationA, operationB, source} from './helpers/reader-native-fixture.ts';
import {nativePdf} from './helpers/reader-pdf-fixture.ts';

const A = '20261130000000-work001', B = '20261130000000-work002', DOC = '20261130000000-doc0001';
const managed = '20261130000000-hidden1';
const pdfId = '20261201000000-pdf0001', secondPdf = '20261201000000-pdf0002';
const pdfBinding = (sourceDocumentId:string, attachmentDocumentId=pdfId, primary=false) => ({
  sourceDocumentId, attachmentDocumentId, assetPath:'assets/report-20261201000000-asset01.pdf', fileName:'实地调研.pdf', primary,
});
const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0));
function fixture() {
  const disk = new Map<string,unknown>(), writes: string[] = [], articles = new Map([[A, 'external' as 'external'|'child'], [B, 'child' as 'external'|'child']]);
  const pdfs = new Map<string,ReturnType<typeof pdfBinding>>();
  const names = new Map([[A,'课题甲'],[B,'课题乙'],[DOC,'阅读笔记'],[managed,'技术记录']]);
  const storage = {
    loadData: async (key:string) => structuredClone(disk.get(key)),
    saveData: async (key:string,value:unknown) => {writes.push(key); disk.set(key,structuredClone(value));}
  };
  const context = {assertReviewSource: async (work:string,id:string) => {
    if(!articles.has(work) || (id !== DOC && id !== work))throw Error('文档不属于工作区');
    return {documentId:id,title:names.get(id)!,kind:id === work ? 'root' as const : articles.get(work) === 'child' ? 'child' as const : 'reference' as const,taskIds:[]};
  }};
  const readableDocuments = async (ids:string[]) => new Set(ids.filter(id => id !== managed && names.has(id)));
  const ports = {
    storage, context, inventory: {readableDocuments, sourcesWithReaderRecords: async (ids:string[]) => new Set(ids.filter(id=>pdfs.has(id)))},
    library: {listWorkMaps:async()=>[],sharedMaterials:async()=>null,loadWorkMap:async()=>assert.fail('Unexpected map load'),
      readPdfAttachment:async(id:string)=>pdfs.get(id)??null},
    withWriter: async <T>(_id:string,run:()=>Promise<T>) => run()
  };
  assert.equal(typeof catalogModule.WorkMaterials,'function','Work has a material classifier');
  const build = () => {
    const materials = new catalogModule.WorkMaterials(ports);
    const catalog = new WorkCatalog({
      store:{listWorks:async()=>[...articles.keys()],getResume:async()=>null,listTasks:async()=>[],listChats:async()=>[]},
      host:{getDocumentPath:async id=>'/'+id+'.sy',getDocumentTitle:async id=>names.get(id)!,
        listDescendantDocuments:async work=>articles.get(work)==='child'?[DOC,managed]:[managed]},
      service:{readWork:async id=>({id,title:names.get(id)!,status:'active',goal:''}),listExternalDocuments:async work=>articles.get(work)==='external'?[DOC]:[]},
      taskReader:{listRecent:async()=>({kind:'found',value:[]}),getTask:async()=>({kind:'missing'})},
      readableDocuments,materials
    });
    const load = async (work:string) => (await catalog.load(work,true)).works[0].materials!.value!;
    return {materials,catalog,load};
  };
  return {...build(),build,disk,writes,articles,names,ports,pdfs};
}

test('the same native title and ID may be a note in one Work and an appendix in another, and resetting preserves the other Work',async()=>{
  const f=fixture(),pick=async(work:string)=> (await f.build().load(work)).items.find(row=>row.id===DOC)!;
  const original=await pick(A);assert.equal(original.category,'document');assert.equal(original.kind,'external');
  await f.materials.classify(A,original,'note',()=>true);
  await f.materials.classify(B,await pick(B),'appendix',()=>true);
  f.names.set(DOC,'改名后的思源文档');
  assert.deepEqual([(await pick(A)).category,(await pick(B)).category],['note','appendix']);
  await f.build().materials.classify(A,await pick(A),'document',()=>true);
  assert.deepEqual([(await pick(A)).category,(await pick(B)).category],['document','appendix']);
  assert.equal((await pick(A)).readerEligible,true);
  assert.deepEqual([...new Set(f.writes)].sort(),['work-material-kinds-v1-'+A,'work-material-kinds-v1-'+B]);
});

test('stale origin, stale category, detached action and an invalid classification record preserve the existing data',async()=>{
  const f=fixture(),original=(await f.load(A)).items.find(row=>row.id===DOC)!;
  await f.materials.classify(A,original,'note',()=>true);
  const stored=structuredClone([...f.disk]);
  await assert.rejects(f.materials.classify(A,original,'appendix',()=>true));
  const note=(await f.load(A)).items.find(row=>row.id===DOC)!;
  f.articles.set(A,'child');
  await assert.rejects(f.materials.classify(A,note,'appendix',()=>true));
  f.articles.set(A,'external');
  await assert.rejects(f.materials.classify(A,note,'appendix',()=>false));
  assert.deepEqual([...f.disk],stored);assert.equal(f.writes.length,1);
  const key='work-material-kinds-v1-'+A,corrupt={schemaVersion:1,workId:B,classes:{[DOC]:'note'}};
  f.disk.set(key,corrupt);
  await assert.rejects(f.materials.classify(A,note,'appendix',()=>true));
  assert.deepEqual(f.disk.get(key),corrupt);assert.equal(f.writes.length,1);
});

test('material page classifies a referenced native document on one committed selection and retains its existing reading action',async()=>{
  const f=fixture(),dom=new JSDOM('<main></main>',{pretendToBeVisual:true});
  const root=dom.window.document.querySelector('main')!,effects:string[]=[];
  const page=new WorkPage(root,{context:null,catalog:f.catalog,actions:{enter:async()=>{},resume:async()=>{},task:async()=>{},create:async()=>{},linkDocument:async()=>{},
    openDocument:async()=>{effects.push('editor');},openReader:async()=>{effects.push('reader');},openMaterial:async()=>{effects.push('read article');},
    classifyMaterial:(...args)=>f.materials.classify(...args)}});
  try {
    page.show({kind:'detail',workId:A,section:'documents'});await page.refresh();
    assert.deepEqual([...root.querySelectorAll<HTMLElement>('[data-material-category]')].map(group=>group.dataset.materialCategory),['document']);
    const row=()=>root.querySelector<HTMLElement>('[data-material-id="'+DOC+'"]')!;
    assert.ok(row());assert.match(row().textContent!,/引用/);
    assert.equal(root.querySelector('[data-material-id="'+managed+'"]'),null);
    const input=row().querySelector<HTMLSelectElement>('select[data-material-class]')!;
    assert.equal(input.closest('details'),null);
    assert.equal(row().querySelector('button[data-page-action=classify-material]'),null);
    assert.equal(root.querySelector('[data-material-id="'+A+'"] [data-material-class]'),null);
    assert.match(input.getAttribute('aria-label')!,/阅读笔记.*分类/);
    assert.equal(input.value,'document');
    input.focus();input.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
    input.value='appendix';input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
    await tick();assert.equal(f.writes.length,0);
    input.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
    input.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
    await tick();await tick();
    assert.equal(row().closest<HTMLElement>('[data-material-category]')?.dataset.materialCategory,'appendix');
    assert.ok(row().querySelector('[data-page-action="read-material"]'));
    assert.deepEqual(effects,[]);assert.equal(f.writes.length,1);
    assert.match(root.querySelector('[data-material-category="appendix"]')!.textContent!,/思源文档|PDF/);
  } finally {page.dispose();dom.window.close();}
});

test('分类保存失败恢复原值，切换项目或刷新后旧的请求不能写入或抢走焦点',async()=>{
  const f=fixture(),dom=new JSDOM('<main></main>',{pretendToBeVisual:true});
  const root=dom.window.document.querySelector('main')!;
  let resume!:()=>void, attempts=0;
  const page=new WorkPage(root,{context:null,catalog:f.catalog,actions:{
    enter:async()=>{},resume:async()=>{},create:async()=>{},linkDocument:async()=>{},openDocument:async()=>{},
    classifyMaterial:async(work,row,next,current)=>{
      attempts++;
      await new Promise<void>(resolve=>{resume=resolve;});
      if(attempts===1)throw Error('分类未保存，请重试');
      await f.materials.classify(work,row,next,current);
    }}});
  const field=()=>root.querySelector<HTMLSelectElement>('[data-material-class]')!;
  const move=()=>{
    const input=field();input.value='note';
    input.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
    assert.equal(input.disabled,true);
  };
  try {
    page.show({kind:'detail',workId:A,section:'documents'});await page.refresh();
    move();resume();await tick();
    assert.equal(field().value,'document');
    assert.equal(field().disabled,false);
    assert.match(root.textContent!,/分类未保存/);
    move();await page.refresh();resume();await tick();
    assert.equal(field().value,'document');assert.equal(f.writes.length,0);
    move();page.show({kind:'detail',workId:B,section:'documents'});await page.refresh();
    field().focus();resume();await tick();
    assert.equal(field().value,'document');assert.equal(f.writes.length,0);
    assert.equal(field().disabled,false);
    assert.equal(root.querySelector('[data-workspace-screen]')?.getAttribute('data-workspace-screen'),B);
  } finally {page.dispose();dom.window.close();}
});

test('shared Reader results resolve fixed IDs without creating a Work binding and refuse conflicting notes and misbound outlines',async()=>{
  const f=nativeFixture(),lib=f.library(),w=await lib.createWorkspace(source,'阅读',operationA);
  const diskBefore=structuredClone([...f.disk]),creates=f.state.createCalls;
  const note=f.docs.get(w.notesDocumentId)!;note.attrs.title='手工改名';note.path='/'+note.id+'.sy';
  assert.equal(typeof lib.sharedMaterials,'function','the library can inspect shared document-level outputs');
  const found=await lib.sharedMaterials(source);
  assert.equal(found?.note.id,w.notesDocumentId);assert.equal(found?.note.title,'手工改名');
  assert.equal(found?.outline?.mapDocumentId,w.outlineMapDocumentId);
  const map=f.docs.get(w.outlineMapDocumentId)!,block=f.blocks.get(map.attrs['custom-hermes-reader-payload-block-id'])!;
  block.markdown=block.markdown.replace(w.outlineMapDocumentId,managed);
  const damaged=await lib.sharedMaterials(source);
  assert.equal(damaged?.note.id,w.notesDocumentId);assert.equal(damaged?.outline,null);assert.ok(damaged?.issue);
  f.docs.set(managed,{...structuredClone(note),id:managed,attrs:{...note.attrs,id:managed}});
  await assert.rejects(lib.sharedMaterials(source));
  assert.equal(f.state.createCalls,creates);assert.deepEqual([...f.disk],diskBefore);
});

test('derived rows open the verified note or the selected map tree without invoking the original-article actions',async()=>{
  const f=nativeFixture(),lib=f.library(),workspace=await lib.createWorkspace(source,'阅读',operationA);
  const map=await lib.loadOutlineMap(workspace);
  const ordinary:CatalogDocument={id:source,title:{value:'文章'},kind:'external',sourceState:'verified',readerEligible:true};
  const base={workId:A,kind:'external' as const,classifiable:false,readerEligible:false,sourceState:'excluded' as const};
  const rows:import('../src/work/materials.ts').CatalogMaterial[]=[
    {...base,id:workspace.notesDocumentId,title:{value:'记录'},category:'note',derived:{role:'reader-notes',sourceDocumentId:source,sourceTitle:'文章'}},
    {...base,id:workspace.outlineMapDocumentId,title:{value:'大纲'},category:'map',derived:{role:'reader-outline-map',sourceDocumentId:source,sourceTitle:'文章'}}
  ];
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true}),root=dom.window.document.querySelector('main')!;
  const native:string[]=[],effects:string[]=[];
  const catalog={load:async()=>({works:[{id:A,record:{value:{id:A,title:'工作区',status:'active' as const,goal:''}},resume:{value:null},tasks:{value:[]},rooms:{value:[]},chats:{value:[]},documents:{value:[ordinary]},materials:{value:{items:rows,issues:[]}}}],continueWorks:[],recentTasks:{kind:'found' as const,value:[]}})};
  const page=new WorkPage(root,{context:null,catalog,actions:{enter:async()=>{},resume:async()=>{},task:async()=>{},create:async()=>{},linkDocument:async()=>{},
    openDocument:async()=>{effects.push('ordinary');},openReader:async()=>{effects.push('reader');},openMaterial:async()=>{effects.push('article');},
    resolveMaterial:async(_id,row)=>row.derived?.role==='reader-outline-map'?map:null,
    openSharedNote:async(id,current)=>{assert.equal(current(),true);native.push(id);}
  }});
  try{
    page.show({kind:'detail',workId:A,section:'documents'});await page.refresh();
    for(const row of rows){
      const article=root.querySelector('[data-material-id="'+row.id+'"]')!;
      assert.ok(article);assert.equal(article.querySelector('[data-page-action="document"],[data-page-action="read-material"],[data-material-class]'),null);
      const open=article.querySelector<HTMLButtonElement>('[data-page-action="open-derived"]')!;open.click();await tick();
    }
    const dialog=root.querySelector<HTMLDialogElement>('dialog[data-work-material-map="'+map.mapDocumentId+'"]');
    assert.ok(dialog);assert.ok(dialog.querySelector('[data-material-map-canvas]'));assert.match(dialog.textContent!,/第一章/);
    const close=dialog.querySelector<HTMLButtonElement>('[data-material-map-close]')!;close.click();
    assert.equal(dialog.isConnected,false);assert.deepEqual(native,[workspace.notesDocumentId]);assert.deepEqual(effects,[]);
  }finally{page.dispose();dom.window.close();}
});

test('a moved article during classification acknowledgement restores its original class without dropping an unrelated concurrent edit',async()=>{
  const f=fixture(),key='work-material-kinds-v1-'+A,other='20261130000000-other01';
  const row=(await f.load(A)).items.find(item=>item.id===DOC)!;
  await f.materials.classify(A,row,'note',()=>true);
  const note=(await f.load(A)).items.find(item=>item.id===DOC)!;
  const verify=f.ports.context.assertReviewSource;
  let checks=0;
  f.ports.context.assertReviewSource=async(work,id)=>{
    if(++checks===2){
      const latest=f.disk.get(key) as {schemaVersion:number;workId:string;classes:Record<string,string>};
      f.disk.set(key,{...latest,classes:{...latest.classes,[other]:'appendix'}});
      throw Error('已解除引用');
    }
    return verify(work,id);
  };
  await assert.rejects(f.materials.classify(A,note,'appendix',()=>true));
  assert.deepEqual(f.disk.get(key),{schemaVersion:1,workId:A,classes:{[DOC]:'note',[other]:'appendix'}});
});

test('renaming a native outline updates its material name and keeps the same saved map identity',async()=>{
  const f=nativeFixture(),lib=f.library(),w=await lib.createWorkspace(source,'阅读',operationA);
  f.docs.get(w.outlineMapDocumentId)!.attrs.title='手工改名的章节图';
  const result=await lib.sharedMaterials(source);
  assert.equal(result?.outlineTitle,'手工改名的章节图');assert.equal(result?.outline?.mapDocumentId,w.outlineMapDocumentId);
});

test('material index reports real counts and its keyboard-accessible action focuses the existing group without changing scope',async()=>{
  const f=fixture(),doc=(await f.load(A)).items.find(item=>item.id===DOC)!;
  await f.materials.classify(A,doc,'note',()=>true);
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true}),root=dom.window.document.querySelector('main')!;
  const page=new WorkPage(root,{context:null,catalog:f.catalog,actions:{enter:async()=>{},resume:async()=>{},task:async()=>{},create:async()=>{},linkDocument:async()=>{},openDocument:async()=>{}}});
  try{
    page.show({kind:'detail',workId:A,section:'documents'});await page.refresh();
    const buttons=[...root.querySelectorAll<HTMLButtonElement>('nav[data-material-index] button')];
    assert.deepEqual(buttons.map(b=>[b.dataset.materialTarget,b.disabled,b.textContent?.trim()]),[
      ['document',false,'文档资料 1'],['note',false,'笔记 1']
    ]);
    buttons[1].focus();buttons[1].click();
    assert.equal(dom.window.document.activeElement,root.querySelector('[data-material-category="note"]'));
    assert.ok(root.querySelector('[data-material-category="document"] [data-material-id="'+A+'"]'));
    assert.equal(f.writes.length,1);
  }finally{page.dispose();dom.window.close();}
});

test('ordinary Work classification remains available when the host version only supports native Work documents',async()=>{
  const f=fixture(),work=new catalogModule.WorkMaterials({...f.ports,canInspectReader:()=>false,library:{
    ...f.ports.library,listWorkMaps:async()=>{throw Error('未达到 Reader 版本');}
  }});
  const listing=await work.list(A,[{id:DOC,kind:'external',title:{value:'文档'},sourceState:'verified',readerEligible:false}]);
  assert.deepEqual(listing.issues,[]);assert.equal(listing.items[0].classifiable,true);assert.equal(listing.items[0].readerEligible,false);
  await work.classify(A,listing.items[0],'note',()=>true);
  assert.equal((await f.load(A)).items.find(item=>item.id===DOC)?.category,'note');
});

test('a Work removed by another frontend cannot expose its private material list or classify through a stale Work scope',async()=>{
  const f=fixture(),doc=(await f.load(A)).items.find(item=>item.id===DOC)!;
  const removed=new catalogModule.WorkMaterials({...f.ports,hasWork:async()=>false});
  await assert.rejects(removed.list(A,[doc]));
  await assert.rejects(removed.classify(A,doc,'note',()=>true));
  assert.equal(f.disk.size,0);
});

test('a role observed against two different source IDs in a changing inventory never appears as the first article’s note',async()=>{
  const f=fixture(),work=new catalogModule.WorkMaterials({...f.ports,inventory:{...f.ports.inventory,sourcesWithReaderRecords:async()=>new Set([A,DOC])},
    library:{...f.ports.library,sharedMaterials:async()=>({note:{id:managed,title:'同名笔记'},outline:null})}});
  const rows=await work.list(A,[
    {id:A,kind:'root',title:{value:'工作区原文'},sourceState:'verified'},
    {id:DOC,kind:'external',title:{value:'引用原文'},sourceState:'verified'}
  ]);
  assert.equal(rows.items.some(row=>row.id===managed),false);
  assert.ok(rows.issues.length);
});

test('PDF catalog entries use the verified attachment and preserve a bound article’s Work-specific appendix category',async()=>{
  const f=fixture(),article=(await f.load(A)).items.find(row=>row.id===DOC)!;
  await f.materials.classify(A,article,'appendix',()=>true);
  f.pdfs.set(DOC,pdfBinding(DOC));
  let listing=await f.load(A);
  const pdf=listing.items.find(row=>row.category==='pdf');
  assert.ok(pdf,'the bound PDF is its own material');
  assert.equal(pdf.id,pdfId);assert.equal(pdf.title.value,'实地调研.pdf');
  assert.equal(pdf.derived?.sourceDocumentId,DOC);assert.equal(pdf.classifiable,false);
  assert.equal(listing.items.find(row=>row.id===DOC)?.category,'appendix');
  assert.equal((await f.load(B)).items.find(row=>row.id===DOC)?.category,'document');
  f.pdfs.set(DOC,pdfBinding(DOC,pdfId,true));
  listing=await f.load(A);
  assert.deepEqual(listing.items.map(row=>[row.id,row.category]),[[A,'document'],[pdfId,'pdf']]);
  assert.equal(f.writes.length,1);
});

test('PDF opening rechecks Work membership, the current file binding and standalone identity',async()=>{
  const f=fixture(),binding=pdfBinding(DOC);
  f.pdfs.set(DOC,binding);
  const pdf=(await f.load(A)).items.find(row=>row.category==='pdf');
  assert.ok(pdf);
  assert.equal(await f.materials.resolve(A,pdf,()=>true),null);
  for (const replacement of [{...binding,assetPath:'assets/replaced.pdf'},{...binding,attachmentDocumentId:secondPdf},
    {...binding,sourceDocumentId:B},{...binding,primary:true}]) {
    f.pdfs.set(DOC,replacement);
    await assert.rejects(f.materials.resolve(A,pdf,()=>true));
  }
  f.pdfs.delete(DOC);await assert.rejects(f.materials.resolve(A,pdf,()=>true));
  f.pdfs.set(DOC,binding);
  let visible=true;
  f.ports.library.readPdfAttachment=async id=>{visible=false;return f.pdfs.get(id)??null;};
  await assert.rejects(f.materials.resolve(A,pdf,()=>visible));
  f.articles.delete(A);await assert.rejects(f.materials.resolve(A,pdf,()=>true));
});

test('ambiguous PDF identities leave ordinary articles and verified shared notes available',async()=>{
  const f=fixture(),docs:CatalogDocument[]=[
    {id:A,kind:'root',sourceState:'verified',title:{value:'主文档'}},
    {id:DOC,kind:'external',sourceState:'verified',title:{value:'引用原文'}},
  ];
  f.pdfs.set(A,pdfBinding(A,pdfId,true));f.pdfs.set(DOC,pdfBinding(DOC,pdfId,true));
  const materials=new catalogModule.WorkMaterials({...f.ports,library:{...f.ports.library,
    sharedMaterials:async id=>id===DOC?{note:{id:managed,title:'阅读笔记'},outline:null}:null}});
  for (const conflicting of [pdfId,A,managed]) {
    f.pdfs.set(DOC,pdfBinding(DOC,conflicting,true));
    f.pdfs.set(A,pdfBinding(A,conflicting,true));
    const listing=await materials.list(A,docs);
    assert.deepEqual(listing.items.map(row=>[row.id,row.category]),[[A,'document'],[DOC,'document'],[managed,'note']]);
    assert.ok(listing.issues.length,'the unverified PDF is explained in the catalog');
  }
});

test('PDF-free Reader articles keep their notes without loading PDF metadata, and a missing index falls back to verified native bindings',async()=>{
  const f=fixture(),read:string[]=[];
  f.pdfs.set(DOC,pdfBinding(DOC));
  let indexAvailable=true;
  const work=new catalogModule.WorkMaterials({...f.ports,inventory:{...f.ports.inventory,
    sourcesWithReaderRecords:async()=>new Set([A,DOC]),
    sourcesWithPdfAttachments:async()=>{if(!indexAvailable)throw Error('索引暂不可读');return new Set([DOC]);},
  },library:{...f.ports.library,sharedMaterials:async id=>id===A?{note:{id:managed,title:'研究笔记'},outline:null}:null,
    readPdfAttachment:async id=>{read.push(id);return f.pdfs.get(id)??null;}}});
  const docs:CatalogDocument[]=[{id:A,kind:'root',sourceState:'verified',title:{value:'课题'}},
    {id:DOC,kind:'external',sourceState:'verified',title:{value:'采访'}}];
  let result=await work.list(A,docs);
  assert.deepEqual(read,[DOC]);assert.deepEqual(result.issues,[]);
  assert.deepEqual(result.items.map(item=>item.id),[A,DOC,managed,pdfId]);
  indexAvailable=false;read.length=0;
  result=await work.list(A,docs);
  assert.deepEqual(read,[A,DOC]);assert.deepEqual(result.issues,[]);
  assert.deepEqual(result.items.map(item=>item.id),[A,DOC,managed,pdfId]);
});

test('a standalone PDF keeps its notes and reports the recovery for its actual import or native resource state',async()=>{
  const native=nativePdf(),library=native.library(),f=fixture();
  const root=native.docs.get(source)!,fileName='实地调研.pdf',proofId='20261201000000-proof01';
  const bytes='%PDF-1.7\n% sample\n%%EOF\n';
  const proof={'custom-hermes-reader-pdf-primary':source,'custom-hermes-reader-pdf-work':A,'custom-hermes-reader-pdf-proof':proofId,
    'custom-hermes-reader-pdf-operation':operationB,'custom-hermes-reader-pdf-sha256':createHash('sha256').update(bytes).digest('hex')};
  native.docs.set(A,{id:A,notebookId:root.notebookId,path:'/'+A+'.sy',attrs:{id:A,type:'doc',title:'课题','custom-ai-work-v0':'1'}});
  root.path='/'+A+'/'+source+'.sy';Object.assign(root.attrs,proof,{title:fileName});
  native.blocks.set(proofId,{id:proofId,root:source,type:'p',content:'PDF 原件',markdown:'PDF 原件',attrs:{id:proofId,...proof}});
  const workspace=await library.createWorkspace(source,'研究',operationA);
  const materials=new catalogModule.WorkMaterials({...f.ports,inventory:{...f.ports.inventory,
    sourcesWithReaderRecords:async()=>new Set([source,DOC]),sourcesWithPdfAttachments:async()=>new Set([source,DOC])},
    library:{...f.ports.library,sharedMaterials:async id=>id===source?library.sharedMaterials(id):null,
      readPdfAttachment:async id=>{if(id===source)return library.readPdfAttachment(id);throw Error('附件不可读取');}}});
  const docs:CatalogDocument[]=[
    {id:source,kind:'child',sourceState:'verified',readerEligible:true,title:{value:fileName}},
    {id:DOC,kind:'external',sourceState:'verified',readerEligible:true,title:{value:'访谈记录'}},
  ];
  let listing=await materials.list(A,docs);
  assert.equal(listing.items.some(item=>item.id===source||item.category==='pdf'),false,'the pending source has no readable or classifiable row');
  assert.equal(listing.items.find(item=>item.id===workspace.notesDocumentId)?.category,'note');
  const article=listing.items.find(item=>item.id===DOC);assert.ok(article?.readerEligible&&article.classifiable);
  assert.match(listing.issues.find(message=>message.includes(fileName))??'',/资料 → 添加 PDF.*同一.*文件/);
  assert.doesNotMatch(listing.issues.find(message=>message.includes('访谈记录'))??'',/重新选择|添加 PDF/);

  const saved=await library.bindPdfAttachment(workspace,new File([bytes],fileName,{type:'application/pdf'}));
  native.assets.delete(saved.assetPath);
  const nativeMessage=await library.readPdfAttachment(source).then(()=>assert.fail('the native PDF is missing'),(error:Error)=>error.message);
  listing=await materials.list(A,docs);
  assert.equal(listing.items.some(item=>item.id===source||item.category==='pdf'),false,'a damaged published PDF cannot expose its backing document');
  assert.ok(listing.items.some(item=>item.id===workspace.notesDocumentId));
  const repair=listing.issues.find(message=>message.includes(fileName))??'';
  assert.ok(repair.includes(nativeMessage));assert.doesNotMatch(repair,/资料 → 添加 PDF/);
});

function pdfPage(f:ReturnType<typeof fixture>, actions:Partial<WorkPageActions>={}) {
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true});
  const root=dom.window.document.querySelector('main')!;
  const page=new WorkPage(root,{context:null,catalog:f.catalog,actions:{enter:async()=>{},resume:async()=>{},task:async()=>{},
    create:async()=>{},linkDocument:async()=>{},openDocument:async()=>{},resolveMaterial:(...args)=>f.materials.resolve(...args),...actions}});
  const button=(action:string)=>root.querySelector<HTMLButtonElement>('button[data-page-action="'+action+'"]');
  const fileInput=()=>root.querySelector<HTMLInputElement>('input[type=file][data-work-pdf-file]');
  const choose=(input:HTMLInputElement,file:File|null)=>{
    Object.defineProperty(input,'files',{configurable:true,value:file?[file]:[]});
    input.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
  };
  const show=async(workId:string)=>{page.show({kind:'detail',workId,section:'documents'});await page.refresh();};
  return {dom,root,page,button,fileInput,choose,show,close:()=>{page.dispose();dom.window.close();}};
}

test('a Work PDF group shows its own count and reads the selected source while the article still opens in SiYuan',async()=>{
  const f=fixture(),opened:string[][]=[];
  f.pdfs.set(DOC,pdfBinding(DOC));
  const v=pdfPage(f,{openReader:async()=>{},openMaterial:async(id,doc)=>{opened.push(['article',id,doc]);},
    openDocument:async(id,doc)=>{opened.push(['editor',id,doc]);},openPdfMaterial:async(id,source,current)=>{
      if(current())opened.push(['pdf',id,source]);
    }});
  try{
    await v.show(A);
    const group=v.root.querySelector<HTMLElement>('[data-material-category="pdf"]');
    assert.ok(group,'PDF group is visible');
    assert.match(v.root.querySelector('[data-material-target="pdf"]')!.textContent!,/PDF 资料 1/);
    assert.equal(v.root.querySelector('[data-material-target="appendix"]'),null);
    const pdf=group.querySelector('[data-material-role="reader-pdf"][data-source-document-id="'+DOC+'"]')!;
    assert.match(pdf.textContent!,/实地调研\.pdf/);
    assert.equal(pdf.querySelector('[data-page-action="document"],[data-page-action="read-material"],[data-material-class]'),null);
    const read=pdf.querySelector<HTMLButtonElement>('[data-page-action="read-pdf"]')!;
    assert.equal(read.textContent,'阅读 PDF');read.click();await tick();
    const article=v.root.querySelector('[data-material-id="'+DOC+'"]')!;
    article.querySelector<HTMLButtonElement>('[data-page-action="document"]')!.click();await tick();
    article.querySelector<HTMLButtonElement>('[data-page-action="read-material"]')!.click();await tick();
    f.pdfs.set(DOC,pdfBinding(DOC,secondPdf));
    read.click();await tick();
    assert.deepEqual(opened,[['pdf',A,DOC],['editor',A,DOC],['article',A,DOC]]);
    assert.match(v.root.querySelector('[data-page-notice]')!.textContent!,/变化|刷新|核验/);
  }finally{v.close();}
});

test('Add PDF opens the native file picker, supports cancellation and retries the same file after an import failure',async()=>{
  const f=fixture(),files:File[]=[];
  const v=pdfPage(f,{addPdfMaterial:async(id,file,current)=>{
    assert.equal(id,A);assert.equal(current(),true);files.push(file);
    if(files.length===1)throw Error('写入附件失败');
    f.pdfs.set(DOC,pdfBinding(DOC,pdfId,true));
  }});
  try{
    await v.show(A);
    const add=v.button('add-pdf'),input=v.fileInput();
    assert.ok(add,'the materials toolbar exposes Add PDF');
    assert.ok(add.closest('.sac-material-tools'));assert.equal(add.textContent,'添加 PDF');assert.ok(input);
    assert.deepEqual(input.accept.split(',').sort(),['.pdf','application/pdf']);
    let picks=0;input.addEventListener('click',()=>{picks++;});
    add.click();assert.equal(picks,1);input.dispatchEvent(new v.dom.window.Event('cancel',{bubbles:true}));
    assert.equal(files.length,0);assert.equal(add.disabled,false);
    const invalid=new v.dom.window.File(['data'],'普通文档.txt',{type:'text/plain'});
    v.choose(input,invalid);await tick();
    assert.equal(files.length,0);assert.match(v.root.querySelector('[data-page-notice]')!.textContent!,/PDF/);
    const pdf=new v.dom.window.File(['%PDF-1.4'],'实地调研.PDF',{type:'application/pdf'});
    v.choose(input,pdf);await tick();
    assert.match(v.root.querySelector('[data-page-notice]')!.textContent!,/写入附件失败/);
    const retry=v.button('retry-pdf');assert.ok(retry&&!retry.hidden);retry.click();await tick();await tick();
    assert.deepEqual(files,[pdf,pdf]);
    assert.match(v.root.querySelector('[data-material-target="pdf"]')!.textContent!,/PDF 资料 1/);
    assert.equal(v.button('add-pdf')?.disabled,false);
  }finally{v.close();}
});

test('switching Works invalidates old file selections and imports while allowing the next Work to add its own PDF',async()=>{
  const f=fixture(),seen:string[]=[],opened:string[]=[];
  let release!:()=>void,captured!:()=>boolean;
  const pending=new Promise<void>(resolve=>{release=resolve;});
  const v=pdfPage(f,{addPdfMaterial:async(id,file,current)=>{
    seen.push(id);if(id===A){captured=current;await pending;}
    if(current())opened.push(id+'/'+file.name);
  }});
  try{
    await v.show(A);
    const old=v.fileInput();assert.ok(old,'Work A has a PDF picker');
    const first=new v.dom.window.File(['%PDF-1.7'],'甲.pdf',{type:'application/pdf'});
    v.choose(old,first);v.choose(old,first);
    assert.deepEqual(seen,[A]);assert.equal(captured(),true);
    await v.page.refresh();assert.equal(captured(),true);assert.equal(v.button('add-pdf')?.disabled,true);
    await v.show(B);assert.equal(captured(),false);assert.equal(v.button('add-pdf')?.disabled,false);
    v.choose(old,first);assert.deepEqual(seen,[A]);
    const next=v.fileInput()!;v.choose(next,new v.dom.window.File(['%PDF-1.7'],'乙.pdf',{type:'application/pdf'}));
    release();await tick();await tick();
    assert.deepEqual(seen,[A,B]);assert.deepEqual(opened,[B+'/乙.pdf']);
    assert.doesNotMatch(v.root.textContent!,/甲\.pdf/);
  }finally{release();v.close();}
});

test('hiding the Work during an import guard check clears pending feedback without reporting a saved PDF',async()=>{
  const f=fixture();let release!:()=>void,opened=false;
  const pending=new Promise<void>(resolve=>{release=resolve;});
  const v=pdfPage(f,{addPdfMaterial:async(_id,_file,current)=>{await pending;opened=current();}});
  try{
    await v.show(A);
    const pdf=new v.dom.window.File(['%PDF-1.7'],'会议记录.pdf',{type:'application/pdf'});
    v.choose(v.fileInput()!,pdf);
    v.root.hidden=true;release();await tick();await tick();v.root.hidden=false;
    assert.equal(opened,false);
    assert.doesNotMatch(v.root.textContent!,/已添加《会议记录|正在添加《会议记录/);
    assert.equal(v.button('add-pdf')?.disabled,false);
  }finally{release();v.close();}
});
test('EPUB has a separate native picker and retry entry, and switching Work invalidates an old selection',async()=>{
  const f=fixture(),files:File[]=[],seen:string[]=[];let current!:()=>boolean,release!:()=>void;
  const wait=new Promise<void>(resolve=>{release=resolve;});
  const v=pdfPage(f,{addPdfMaterial:async()=>assert.fail('EPUB must not use PDF importer'),addEpubMaterial:async(id,file,active)=>{files.push(file);seen.push(id);current=active;if(files.length===1)throw Error('尚未确认');await wait;}});
  try{
    await v.show(A);const add=v.button('add-epub')!,input=v.root.querySelector<HTMLInputElement>('[data-work-epub-file]')!;
    assert.equal(add.textContent,'添加 EPUB');assert.match(input.accept,/\.epub/);let picks=0;input.onclick=()=>{picks++;};add.click();assert.equal(picks,1);
    const file=new v.dom.window.File(['synthetic'],'书籍.epub');v.choose(input,file);await tick();
    assert.match(v.root.textContent!,/尚未确认/);assert.equal(v.button('retry-epub')!.hidden,false);
    v.button('retry-epub')!.click();await tick();assert.deepEqual(files,[file,file]);assert.equal(current(),true);
    await v.show(B);assert.equal(current(),false);v.choose(input,file);assert.deepEqual(seen,[A,A]);release();await tick();
    assert.doesNotMatch(v.root.textContent!,/电子书已添加/);
  }finally{release();v.close();}
});

test('阅读返回项目资料时，PDF 附件与原文使用不同的选中行',async t=>{
  const f=fixture();
  f.pdfs.set(DOC,pdfBinding(DOC));
  let rowId:string|undefined;
  const v=pdfPage(f,{openPdfMaterial:async(_work,_source,current,selected)=>{if(current())rowId=selected;}});
  t.after(v.close);
  await v.show(A);
  v.button('read-pdf')!.click();await tick();
  assert.equal(rowId,pdfId);
  const origin=v.page.readerOrigin(rowId,undefined,A);
  v.page.show(origin.route);await tick();
  assert.equal(v.root.querySelector('[aria-current="true"][data-material-id]')?.getAttribute('data-material-id'),pdfId);
});
