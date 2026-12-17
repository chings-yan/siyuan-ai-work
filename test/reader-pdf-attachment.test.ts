import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ReaderLibrary} from '../src/reader/library.ts';
import {nativePdf} from './helpers/reader-pdf-fixture.ts';
import {notebook, operationA, operationB, source} from './helpers/reader-native-fixture.ts';

const contents='%PDF-1.7\n% synthetic PDF fixture\n%%EOF\n';
const pdf=(name='资料（演示）[2] 100%.PDF',body=contents)=>new File([body],name,{type:'application/pdf'});
const role='custom-hermes-reader-role',owner='custom-hermes-reader-source-id',primary='custom-hermes-reader-pdf-primary';

test('only managed PDF paths have same-origin URLs with independently encoded path segments',async()=>{
  const {pdfAssetUrl}=await import('../src/reader/pdf-attachment.ts');
  assert.equal(pdfAssetUrl('assets/项目 图/示例 (2).PDF'),'/assets/%E9%A1%B9%E7%9B%AE%20%E5%9B%BE/%E7%A4%BA%E4%BE%8B%20%282%29.PDF');
  for(const bad of ['https://external.test/p.pdf','//external.test/p.pdf','C:\\x.pdf','/assets/x.pdf','assets//p.pdf','assets/../p.pdf','assets/./p.pdf','assets/..%2fp.pdf','assets/%252e%252e/p.pdf','assets/x.pdf#page=7','assets/x.pdf?a','assets/x.svg','assets/hi\\a.pdf','assets/\u0000.pdf'])assert.throws(()=>pdfAssetUrl(bad),bad);
});

test('file fingerprint verifies a PDF header and preserves the selected basename',async()=>{
  const {fingerprintPdf}=await import('../src/reader/pdf-attachment.ts');
  const selected=pdf();assert.deepEqual(await fingerprintPdf(selected),{fileName:selected.name,bytes:Buffer.byteLength(contents),sha256:createHash('sha256').update(contents).digest('hex')});
  for(const file of [new File([contents],'image.png'),new File([contents],'C:\\Users\\me\\a.pdf'),new File([contents],'a.pdf',{type:'text/html'}),pdf('a.pdf',''),pdf('a.pdf','sneaky text renamed to a PDF'),pdf('a.pdf','%PDF-corrupt')])await assert.rejects(fingerprintPdf(file));
});

test('one native attachment is shared by two reading records and retained by a visible native asset link',async()=>{
  const f=nativePdf(), lib=f.library(), a=await lib.createWorkspace(source,'第一项',operationA), b=await lib.createWorkspace(source,'第二项',operationB);
  assert.equal(await lib.readPdfAttachment(source),null);
  const file=pdf();
  const [bound,again]=await Promise.all([lib.bindPdfAttachment(a,file),lib.bindPdfAttachment(b,pdf('另一个名称.pdf'))]);
  assert.deepEqual(again,bound);
  assert.deepEqual(bound,{sourceDocumentId:source,attachmentDocumentId:bound.attachmentDocumentId,assetPath:f.uploads[0],fileName:file.name});
  assert.equal(f.uploads.length,1);
  const native=f.docs.get(bound.attachmentDocumentId)!;
  assert.equal(native.path,f.docs.get(a.containerId)!.path.slice(0,-3)+'/'+native.id+'.sy');
  assert.equal(native.attrs[role],'reader-attachment');assert.equal(native.attrs[owner],source);
  assert.equal(native.attrs['custom-hermes-reader-workspace-id'],undefined);assert.equal(native.attrs['custom-hermes-reader-work-id'],undefined);
  assert.deepEqual(await f.options.kernel.call('/api/asset/getDocAssets',{id:native.id}),[bound.assetPath]);
  const sourceBlock=[...f.blocks.values()].find(q=>q.root===a.containerId&&q.type==='c')!;
  assert.equal(JSON.parse(sourceBlock.markdown.split('\n')[1]).attachmentDocumentId,native.id);
  const meta=[...f.blocks.values()].find(q=>q.root===native.id&&q.type==='c')!;
  const stored=JSON.parse(meta.markdown.split('\n')[1]);assert.equal(stored.sha256,createHash('sha256').update(contents).digest('hex'));
  await assert.rejects(lib.bindPdfAttachment(b,pdf(file.name,contents.replace('synthetic','different'))),/替换|其他|不同/);
  native.path='/20261115000000-moved00/'+native.id+'.sy';native.attrs.title='原生重命名';
  assert.deepEqual(await f.library().readPdfAttachment(source),bound);
  assert.deepEqual((await f.library().source(source)).workspaces.map(w=>w.workspaceId).sort(),[a.workspaceId,b.workspaceId].sort());
  f.docs.get(source)!.attrs[primary]=b.workspaceId;
  await assert.rejects(f.library().readPdfAttachment(source));
});

test('same-file retry recovers a committed upload, document, or source record after lost acknowledgement',async()=>{
  for(const phase of ['upload','create','attrs','before-pointer','pointer']){
    const f=nativePdf(), lib=f.library(), w=await lib.createWorkspace(source,'阅读',operationA);
    if(phase==='upload')f.pdfState.lostUpload=true;
    if(phase==='create')f.state.loseCreate=true;
    if(phase==='attrs')f.state.loseAttrs=true;
    if(phase==='pointer')f.pdfState.lostUpdate=3;
    if(phase==='before-pointer'){
      const call=f.options.kernel.call;let updates=0;
      f.options.kernel.call=(path,body)=>path==='/api/block/updateBlock'&&++updates===3?Promise.reject(Error('source receipt unavailable')):call(path,body);
    }
    await assert.rejects(lib.bindPdfAttachment(w,pdf()),/receipt|回执/);
    const reopened=f.library();
    assert.equal((await reopened.loadWorkspace(w.workspaceId)).notesDocumentId,w.notesDocumentId,phase);
    assert.equal((await reopened.sharedMaterials(source))?.note.id,w.notesDocumentId,phase);
    await assert.rejects(f.library().bindPdfAttachment(w,pdf('资料（演示）[2] 100%.PDF',contents.replace('synthetic','different'))),/替换|其他|不同/);
    const recovered=await f.library().bindPdfAttachment(w,pdf('重试同一内容.pdf'));
    assert.equal(recovered.fileName,'资料（演示）[2] 100%.PDF');assert.equal(f.uploads.length,1,phase);
    assert.equal([...f.docs.values()].filter(d=>d.attrs[role]==='reader-attachment').length,1,phase);
    assert.equal(f.state.createCalls,5,phase);
    assert.deepEqual(await f.library().readPdfAttachment(source),recovered);
  }
});

test('while one library holds the native writer another window cannot submit a second upload',async()=>{
  const f=nativePdf(), a=await f.library().createWorkspace(source,'一',operationA), b=await f.library().createWorkspace(source,'二',operationB);
  let signalEntry!:()=>void,signalResume!:()=>void;
  const entered=new Promise<void>(resolve=>{signalEntry=resolve;}),resume=new Promise<void>(resolve=>{signalResume=resolve;});
  const upload=f.options.kernel.uploadPdf!;
  f.options.kernel.uploadPdf=async(...args)=>{signalEntry();await resume;return upload(...args);};
  const one=new ReaderLibrary({...f.options,withWriter:undefined}),two=new ReaderLibrary({...f.options,withWriter:undefined});
  const writing=one.bindPdfAttachment(a,pdf());
  try{
    await entered;
    await assert.rejects(two.bindPdfAttachment(b,pdf('同名.pdf',contents.replace('synthetic','different'))),/窗口|锁/);
  }finally{signalResume();}
  assert.deepEqual(await writing,await two.bindPdfAttachment(b,pdf()));
  assert.equal(f.uploads.length,1);
});

test('a primary material with an interrupted direct import can only receive the originally registered PDF',async()=>{
  const {isPendingPrimaryPdf,isUnavailablePrimaryPdf}=await import('../src/reader/pdf-attachment.ts');
  const f=nativePdf(), lib=f.library(), workId='20261201000000-pdfwork', proofId='20261201000000-pdfmark';
  const attrs={[primary]:source,'custom-hermes-reader-pdf-work':workId,'custom-hermes-reader-pdf-proof':proofId,
    'custom-hermes-reader-pdf-operation':operationB,'custom-hermes-reader-pdf-sha256':createHash('sha256').update(contents).digest('hex')};
  f.docs.set(workId,{id:workId,notebookId:notebook,path:'/'+workId+'.sy',attrs:{id:workId,type:'doc',title:'原工作区','custom-ai-work-v0':'1'}});
  const root=f.docs.get(source)!;Object.assign(root.attrs,attrs);root.path='/'+workId+'/'+source+'.sy';
  f.blocks.set(proofId,{id:proofId,root:source,type:'p',content:'PDF 原件',markdown:'PDF 原件',attrs:{id:proofId,...attrs}});
  await assert.rejects(lib.readPdfAttachment(source),isPendingPrimaryPdf);
  const w=await lib.createWorkspace(source,'重新进入',operationA),selected=pdf();
  await assert.rejects(lib.readPdfAttachment(source),isPendingPrimaryPdf);
  await assert.rejects(lib.bindPdfAttachment(w,pdf(selected.name,contents.replace('synthetic','different'))));
  assert.equal(f.uploads.length,0);
  const saved=await lib.bindPdfAttachment(w,selected);assert.equal(saved.primary,true);
  assert.deepEqual(await lib.readPdfAttachment(source),saved);
  const file=f.assets.get(saved.assetPath)!;f.assets.delete(saved.assetPath);
  await assert.rejects(lib.readPdfAttachment(source),error=>isUnavailablePrimaryPdf(error)&&!isPendingPrimaryPdf(error));
  await assert.rejects(lib.bindPdfAttachment(w,selected));assert.equal(f.uploads.length,1);
  f.assets.set(saved.assetPath,file);
  f.blocks.get(proofId)!.attrs['custom-hermes-reader-pdf-sha256']='f'.repeat(64);
  await assert.rejects(lib.readPdfAttachment(source));await assert.rejects(lib.bindPdfAttachment(w,selected));
  assert.equal(f.uploads.length,1);
});

test('unused-asset cleanup before a native attachment exists resumes the original IDs and selected bytes',async()=>{
  const f=nativePdf(), lib=f.library(), w=await lib.createWorkspace(source,'阅读',operationA);
  f.pdfState.lostUpdate=2;
  await assert.rejects(lib.bindPdfAttachment(w,pdf()),/receipt/);
  const sourceBlock=[...f.blocks.values()].find(b=>b.root===w.containerId&&b.type==='c')!;
  const record=()=>JSON.parse(f.blocks.get(sourceBlock.id)!.markdown.split('\n')[1]);
  const before=record().pdfBinding;
  assert.equal(before.assetPath,f.uploads[0]);assert.equal(f.docs.has(before.attachmentDocumentId),false);
  f.assets.delete(before.assetPath);
  // Native search may briefly still advertise a file that the raw-asset endpoint confirms is gone.
  const call=f.options.kernel.call;
  f.options.kernel.call=async(path,body)=>path==='/api/search/searchAsset'?
    [{path:before.assetPath,hName:'<mark>'+body?.k+'</mark>.pdf',updated:0},...await call(path,body) as object[]]:call(path,body);
  await assert.rejects(lib.bindPdfAttachment(w,pdf('同名.pdf',contents.replace('synthetic','different'))));assert.equal(f.uploads.length,1);
  const result=await lib.bindPdfAttachment(w,pdf('内容相同.pdf'));
  assert.equal(f.uploads.length,2);assert.notEqual(result.assetPath,before.assetPath);assert.equal(result.assetPath,f.uploads[1]);
  assert.deepEqual(record().pdfBinding,{...before,assetPath:result.assetPath});assert.equal(result.attachmentDocumentId,before.attachmentDocumentId);
  assert.deepEqual(await lib.readPdfAttachment(source),result);
});

test('a pre-existing native document, ambiguous raw read, or content mismatch never authorizes a recovery upload',async()=>{
  for(const reason of ['document','unavailable','different']){
    const f=nativePdf(), lib=f.library(), w=await lib.createWorkspace(source,'阅读',operationA);
    if(reason==='document')f.state.loseCreate=true;else f.pdfState.lostUpdate=2;
    await assert.rejects(lib.bindPdfAttachment(w,pdf()),/receipt/);
    if(reason==='different')f.pdfState.wrongBytes=true;else f.assets.clear();
    if(reason==='unavailable')f.pdfState.rawStatus=503;
    await assert.rejects(lib.bindPdfAttachment(w,pdf()));
    assert.equal(f.uploads.length,1,reason);
    assert.equal(await lib.readPdfAttachment(source),null,reason);
  }
});

test('Work scope must still authorize the source before reservation, transfer and publication',async()=>{
  for(const revokedAt of ['reserve','upload','publish']){
    const f=nativePdf(), lib=f.library(), w=await lib.createWorkspace(source,'阅读',operationA);
    const container=[...f.blocks.values()].find(b=>b.root===w.containerId&&b.type==='c')!;
    const stored=()=>JSON.parse(f.blocks.get(container.id)!.markdown.split('\n')[1]);
    const verify=async()=>{
      const registered=[...f.docs.values()].some(d=>d.attrs[role]==='reader-attachment');
      if(revokedAt==='reserve'||revokedAt==='upload'&&stored().pdfBinding||revokedAt==='publish'&&registered)throw Error('membership revoked');
    };
    await assert.rejects(lib.bindPdfAttachment(w,pdf(),()=>true,verify),/membership revoked/);
    assert.equal(stored().attachmentDocumentId,null);
    if(revokedAt==='reserve')assert.equal(stored().pdfBinding,undefined);
    if(revokedAt==='publish')assert.equal(f.uploads.length,1);else assert.equal(f.uploads.length,0);
  }
});

test('native shared PDF metadata still resolves when the container has only its version-one attachment pointer',async()=>{
  const f=nativePdf(), lib=f.library(), w=await lib.createWorkspace(source,'阅读',operationA), bound=await lib.bindPdfAttachment(w,pdf());
  const container=[...f.blocks.values()].find(b=>b.root===w.containerId&&b.type==='c')!;
  const record=JSON.parse(container.markdown.split('\n')[1]);delete record.pdfBinding;
  container.markdown='```json\n'+JSON.stringify(record)+'\n```';
  f.disk.clear();
  assert.deepEqual(await f.library().readPdfAttachment(source),bound);
  assert.deepEqual(await f.library().bindPdfAttachment(w,pdf('副本.pdf')),bound);
  assert.equal(f.uploads.length,1);
});

test('an invalid optional PDF receipt leaves the source and its shared notes available',async()=>{
  const f=nativePdf(), lib=f.library(), w=await lib.createWorkspace(source,'阅读',operationA);
  await lib.bindPdfAttachment(w,pdf());
  const container=[...f.blocks.values()].find(b=>b.root===w.containerId&&b.type==='c')!;
  const record=JSON.parse(container.markdown.split('\n')[1]);record.pdfBinding.assetPath='file:///invalid.pdf';
  container.markdown='```json\n'+JSON.stringify(record)+'\n```';
  await assert.rejects(lib.readPdfAttachment(source));
  await assert.rejects(lib.bindPdfAttachment(w,pdf()));
  assert.equal((await lib.loadWorkspace(w.workspaceId)).notesDocumentId,w.notesDocumentId);
  assert.deepEqual((await lib.notesOutline(w)).map(h=>h.text),['随手记']);
});

test('retry uses the exact operation filename in the native path even when highlighted search labels look identical',async()=>{
  const f=nativePdf(), lib=f.library(), w=await lib.createWorkspace(source,'阅读',operationA);
  f.pdfState.lostUpload=true;
  await assert.rejects(lib.bindPdfAttachment(w,pdf()),/receipt/);
  const call=f.options.kernel.call;
  f.options.kernel.call=async(path,body)=>{
    if(path==='/api/search/searchAsset')return [{path:'assets/wrong-20261201000000-file001.pdf',hName:'<mark>'+body?.k+'</mark>',updated:1}];
    return call(path,body);
  };
  await assert.rejects(f.library().bindPdfAttachment(w,pdf()),/资源名/);
  assert.equal(f.uploads.length,1);assert.equal(f.state.createCalls,4);
});

test('an unsafe receipt, changed served bytes, or stale selection never commits an attachment',async()=>{
  for(const scenario of ['receipt','bytes','stale']){
    const f=nativePdf(), lib=f.library(), w=await lib.createWorkspace(source,'阅读',operationA);
    let current=true;
    if(scenario==='receipt')f.pdfState.wrongReceipt='https://invalid.test/original.pdf';
    if(scenario==='bytes')f.pdfState.wrongBytes=true;
    if(scenario==='stale')f.pdfState.afterUpload=()=>{current=false;};
    await assert.rejects(lib.bindPdfAttachment(w,pdf(),()=>current));
    assert.equal(f.state.createCalls,4,scenario);
    assert.equal(await f.library().readPdfAttachment(source),null);
  }
});

test('existing binding fails closed on moved proof blocks, deleted native links or foreign ownership',async()=>{
  const foreign='20261115000000-other00';
  for(const scenario of ['removed','moved','owner','duplicate','work','missing-asset']){
    const f=nativePdf(), lib=f.library(), w=await lib.createWorkspace(source,'阅读',operationA);
    const bound=await lib.bindPdfAttachment(w,pdf()),native=f.docs.get(bound.attachmentDocumentId)!;
    const link=[...f.blocks.values()].find(b=>b.root===native.id&&b.type==='p')!;
    if(scenario==='removed')link.markdown='已删除链接';
    if(scenario==='moved')link.root=w.notesDocumentId;
    if(scenario==='owner')native.attrs[owner]=foreign;
    if(scenario==='duplicate')f.docs.set(foreign,{...native,id:foreign,notebookId:notebook,attrs:{...native.attrs,id:foreign}});
    if(scenario==='work')native.attrs['custom-hermes-reader-work-id']=foreign;
    if(scenario==='missing-asset')f.assets.clear();
    await assert.rejects(lib.readPdfAttachment(source));
    await assert.rejects(lib.bindPdfAttachment(w,pdf('另一份.pdf')));
    assert.equal(f.uploads.length,1,scenario);
  }
});
