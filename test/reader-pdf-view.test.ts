import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {ReaderWorkspaceView, type ReaderEditor, type ReaderWorkspaceOptions} from '../src/reader/workspace.ts';
import type {ReaderLibraryPort, ReaderWorkspace} from '../src/reader/contracts.ts';
import type {ReaderPdfAttachment} from '../src/reader/pdf-attachment.ts';
import {ReaderUiStore} from '../src/reader/ui-state.ts';
import {fixture as nativeFixture, source, operationA, operationB} from './helpers/reader-native-fixture.ts';
import {nativePdf} from './helpers/reader-pdf-fixture.ts';
import {fixture as aiFixture, W} from './helpers/reader-ai-fixture.ts';

const attachment: ReaderPdfAttachment = {
  sourceDocumentId:source, attachmentDocumentId:'20261115000000-pdf0001',
  fileName:'合成研究样本.pdf', assetPath:'assets/sample-20261115000000-file001.pdf',
};
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const settle=async()=>{await tick();await tick();};
function deferred<T>() {
  let resolve!: (value:T)=>void;
  const promise=new Promise<T>(done=>{resolve=done;});
  return {promise,resolve};
}
async function fixture(record:ReaderPdfAttachment|null=attachment,lab=nativeFixture()) {
  const dom=new JSDOM('<body></body>',{url:'http://localhost:6806/stage/build/desktop/',pretendToBeVisual:true});
  const viewport={width:445,height:779},measure=dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.HTMLElement.prototype.getBoundingClientRect=function(){
    return this.hasAttribute('data-reader-pdf-pages')?new dom.window.DOMRect(0,0,viewport.width,viewport.height):measure.call(this);
  };
  const library:ReaderLibraryPort=lab.library();
  const workspace=await library.createWorkspace(source,'合成阅读空间',operationA);
  const store=new ReaderUiStore(lab.options.storage);
  let current=true;
  library.readPdfAttachment=async sourceId=>{assert.equal(sourceId,source);return record;};
  library.bindPdfAttachment=async(w,file,active)=>{
    assert.equal(w.sourceDocumentId,source);assert.ok(active?.());
    assert.equal(record,null);record={...attachment,fileName:file.name};return record;
  };
  const views:ReaderWorkspaceView[]=[];
  function mount(w:ReaderWorkspace=workspace,extra:Partial<ReaderWorkspaceOptions>={}) {
    const doc=dom.window.document,root=doc.createElement('div');doc.body.append(root);
    const owner={element:root,editors:[] as ReaderEditor[]};
    const view=new ReaderWorkspaceView({custom:owner,workspaceId:w.workspaceId,store,library,
      openPicker:()=>{},createWorkspace:(id,title)=>library.createWorkspace(id,title,operationB),
      pendingCreation:async()=>null,resumeCreation:async()=>w,openWorkspace:async()=>{},onError:error=>{throw error;},
      createProtyle:(host,options)=>{
        const scroller=doc.createElement('div'),content=doc.createElement('div');
        scroller.className='protyle-content';content.setAttribute('contenteditable','true');
        content.textContent=options.rootId===source?'合成原文':'合成笔记';scroller.append(content);host.append(scroller);
        const editor={protyle:{element:host,contentElement:scroller},resize(){},reload(){},destroy(){scroller.remove();}} as unknown as ReaderEditor;
        queueMicrotask(()=>options.after?.(editor as never));return editor;
      },workContext:{workId:W,title:'合成 Work',taskTitle:'全部任务',rightTab:'ai',mapMode:'outline',materials:[],chooseSource(){},chooseWork(){},chooseTask(){},selectSource:async()=>{},onUiChange(){},isCurrentSource:()=>current},...extra});
    views.push(view);
    const q=<T extends HTMLElement=HTMLElement>(selector:string)=>root.querySelector<T>(selector)!;
    return {root,view,q,owner};
  }
  return {dom,library,store,workspace,mount,viewport,setCurrent(value:boolean){current=value;},close(){views.forEach(view=>view.dispose());dom.window.close();}};
}

test('an existing article binds its one selected PDF from the left and keeps the actual notes and document editor',async()=>{
  const h=await fixture(null);
  try {
    const {view,q,owner}=h.mount();await view.ready;await settle();
    const bind=q<HTMLButtonElement>('.reader-source [data-reader-pdf-action]');
    assert.ok(bind,'a plain article must offer PDF binding directly in the reader');assert.match(bind.textContent!,/绑定 PDF/);
    const sourceEditor=owner.editors[0],notesEditor=owner.editors[1];
    const sourceScroll=sourceEditor.protyle.contentElement!,note=notesEditor.protyle.contentElement!.firstElementChild!;
    sourceScroll.scrollTop=237;note.textContent='切换前刚输入的合成笔记';
    const file=new h.dom.window.File(['%PDF-1.7\n%%EOF'],'本篇样本.pdf',{type:'application/pdf'});
    const input=q<HTMLInputElement>('[data-reader-pdf-file]');bind.click();Object.defineProperty(input,'files',{value:[file]});
    input.dispatchEvent(new h.dom.window.Event('change'));await settle();
    assert.equal(q('[data-reader-source-editor]').hidden,true);
    const frame=q<HTMLIFrameElement>('.reader-source iframe[data-reader-pdf-frame]');
    assert.equal(frame.getAttribute('src'),'/assets/sample-20261115000000-file001.pdf');
    assert.match(frame.title,/本篇样本\.pdf/);assert.equal(q('[data-reader-source-title]').textContent,'本篇样本.pdf');
    assert.equal(q('[data-reader-notes-editor]').hidden,false);assert.equal(note.textContent,'切换前刚输入的合成笔记');
    assert.deepEqual(owner.editors,[sourceEditor,notesEditor]);
    assert.match(q('[data-reader-pdf-card]').textContent!,/本篇样本\.pdf/);
    q<HTMLButtonElement>('[data-reader-show-document]').click();await settle();
    assert.equal(q('[data-reader-source-editor]').hidden,false);assert.equal(sourceScroll.scrollTop,237);
    assert.equal(q('[data-reader-source-title]').textContent,'合成原文');
    assert.match(bind.textContent!,/查看 PDF 原页/);
    q<HTMLButtonElement>('[data-reader-pdf-card]').click();await settle();assert.equal(q('[data-reader-pdf-frame]'),frame);
    assert.equal(q('[data-reader-pdf-view]').hidden,false);assert.deepEqual(owner.editors,[sourceEditor,notesEditor]);
  }finally{h.close();}
});

test('the same attachment remembers an explicit page and material separately for each workspace',async()=>{
  const h=await fixture();
  try {
    const one=h.mount();await one.view.ready;await settle();
    assert.ok(one.q('[data-reader-pdf-view]'),'room for an inline attachment is available on the source column');
    assert.equal(one.q('[data-reader-pdf-view]').hidden,true);
    await one.view.showPdf();one.q<HTMLInputElement>('[data-reader-pdf-page]').value='3';
    one.q('[data-reader-pdf-jump]').dispatchEvent(new h.dom.window.Event('submit',{cancelable:true}));await settle();
    assert.match(one.q<HTMLIFrameElement>('iframe').src,/#page=3$/);
    one.view.dispose();await h.store.flush();
    const reopened=h.mount();await reopened.view.ready;await settle();
    assert.equal(reopened.q('[data-reader-pdf-view]').hidden,false);assert.match(reopened.q<HTMLIFrameElement>('iframe').src,/#page=3$/);
    const second=await h.library.createWorkspace(source,'另一合成空间',operationB);
    const other=h.mount(second);await other.view.ready;await settle();assert.equal(other.q('[data-reader-pdf-view]').hidden,true);
    await other.view.showPdf();assert.doesNotMatch(other.q<HTMLIFrameElement>('iframe').src,/#page=3/);
    await reopened.view.showDocument();reopened.view.dispose();await h.store.flush();
    const back=h.mount();await back.view.ready;await settle();assert.equal(back.q('[data-reader-pdf-view]').hidden,true);
    await back.view.showPdf();assert.match(back.q<HTMLIFrameElement>('iframe').src,/#page=3$/);
  }finally{h.close();}
});

test('only a confirmed PDF page can be cited, and a normal click on the saved note link restores it in a reopened Reader',async()=>{
  const lab=nativePdf('outline'),h=await fixture(attachment,lab);
  try {
    const one=h.mount();await one.view.ready;await settle();await one.view.showPdf();
    const cite=one.q<HTMLButtonElement>('[data-reader-pdf-cite]'),input=one.q<HTMLInputElement>('[data-reader-pdf-page]');
    assert.ok(cite,'the PDF toolbar exposes a note citation action');assert.equal(cite.disabled,true);
    input.value='4';input.dispatchEvent(new h.dom.window.Event('input'));assert.equal(cite.disabled,true);
    one.q('[data-reader-pdf-jump]').dispatchEvent(new h.dom.window.Event('submit',{cancelable:true}));await settle();
    assert.equal(cite.disabled,false);assert.match(cite.textContent!,/4/);
    const editor=one.q('[data-reader-notes-editor]');
    editor.dispatchEvent(new h.dom.window.Event('compositionstart'));assert.equal(cite.disabled,true);
    editor.dispatchEvent(new h.dom.window.Event('compositionend'));assert.equal(cite.disabled,false);
    input.value='5';input.dispatchEvent(new h.dom.window.Event('input'));assert.equal(cite.disabled,true);
    input.value='4';input.dispatchEvent(new h.dom.window.Event('input'));
    one.q<HTMLButtonElement>('[data-reader-notes-outline-toggle]').click();await settle();
    const heading=one.q<HTMLButtonElement>('[data-reader-notes-heading]');heading.click();await settle();
    assert.equal(cite.disabled,false,cite.title);assert.match(cite.title,/第一章/);
    cite.click();await settle();
    const notes=[...lab.blocks.values()].filter(b=>b.root===h.workspace.notesDocumentId);
    const saved=notes[1],attr='custom-hermes-reader-pdf-citation';
    assert.equal(notes[0].id,heading.dataset.readerNotesHeading);assert.ok(saved.attrs[attr],
      [cite.textContent,cite.title,one.q('[data-reader-status]').textContent,notes.map(b=>b.markdown)].join(' / '));
    assert.ok(saved.markdown.includes(']('+attachment.assetPath+'#page=4)'));
    input.value='9';one.q('[data-reader-pdf-jump]').dispatchEvent(new h.dom.window.Event('submit',{cancelable:true}));
    await one.view.showDocument();one.view.dispose();await h.store.flush();
    h.library.notesOutline=async()=>{throw Error('章节目录暂时不可用');};
    const reopened=h.mount();await reopened.view.ready;await settle();assert.equal(reopened.q('[data-reader-pdf-view]').hidden,true);
    // Protyle exposes native paragraph IAL on the block and inline links as data-type=a spans.
    const doc=h.dom.window.document,row=doc.createElement('div'),link=doc.createElement('span');
    row.dataset.nodeId=saved.id;row.setAttribute(attr,saved.attrs[attr]);
    link.dataset.type='a';link.dataset.href=attachment.assetPath+'#page=4';link.textContent='合成研究样本.pdf · 第 4 页';
    row.append(link);reopened.q('[data-reader-notes-editor] .protyle-content').append(row);
    const click=()=>link.dispatchEvent(new h.dom.window.MouseEvent('click',{bubbles:true,cancelable:true}));
    link.dataset.href='assets/other.pdf#page=4';assert.equal(click(),false);await settle();
    assert.equal(reopened.q('[data-reader-pdf-view]').hidden,true);
    link.dataset.href=attachment.assetPath+'#page=4';assert.equal(click(),false);await settle();
    assert.equal(reopened.q('[data-reader-pdf-view]').hidden,false);assert.equal(reopened.q('[data-reader-source-editor]').hidden,true);
    assert.equal(reopened.q<HTMLIFrameElement>('iframe').getAttribute('src'),'/'+attachment.assetPath+'#page=4');
    assert.equal(row.isConnected,true);
  }finally{h.close();}
});

test('a PDF citation waiting for native edits to flush loses write authority when its source changes',async()=>{
  const lab=nativePdf(),h=await fixture(attachment,lab);
  try {
    const {view,q,owner}=h.mount();await view.ready;await settle();await view.showPdf();
    q<HTMLInputElement>('[data-reader-pdf-page]').value='2';
    q('[data-reader-pdf-jump]').dispatchEvent(new h.dom.window.Event('submit',{cancelable:true}));
    const button=q<HTMLButtonElement>('[data-reader-pdf-cite]');assert.ok(button);
    const flushing=deferred<void>();owner.editors[1].flushPendingTransactions=()=>flushing.promise;
    button.click();h.setCurrent(false);flushing.resolve();await settle();
    assert.equal([...lab.blocks.values()].some(b=>b.attrs['custom-hermes-reader-pdf-citation']),false);
  }finally{h.close();}
});

test('a standalone PDF exposes its original and notes, including through an obsolete document preference',async()=>{
  const h=await fixture({...attachment,primary:true}),ai=await aiFixture();await ai.work.registerWork(W);
  let catalogs=0,mapReads=0;ai.ai.connectionCatalog=async()=>{catalogs++;return {choices:[],unavailable:[]};};
  const load=h.library.loadOutlineMap.bind(h.library);h.library.loadOutlineMap=async w=>{mapReads++;return load(w);};
  await h.store.updateWorkspace(h.workspace.workspaceId,{activeResource:{kind:'document'}});
  try {
    const {view,q,owner}=h.mount(h.workspace,{ai:ai.ai});await view.ready;await settle();
    assert.ok(q<HTMLIFrameElement>('iframe[data-reader-pdf-frame]'),'a new PDF-first anchor opens the original');
    assert.equal(q('[data-reader-source-editor]').hidden,true);assert.equal(q('[data-reader-panel="ai"]').hidden,true);assert.equal(catalogs,0);
    q<HTMLButtonElement>('[data-reader-tab="maps"]').click();await settle();
    assert.equal(q('[data-reader-panel="maps"]').hidden,true);assert.equal(mapReads,0);
    assert.match(q('[data-reader-pdf-tools]').textContent!,/PDF/);assert.equal(q('[data-reader-pdf-tools]').hidden,false);
    assert.equal(q('[data-reader-notes-editor]').hidden,false);assert.equal(owner.editors[1].protyle.contentElement!.textContent,'合成笔记');
    assert.ok(q('[data-reader-show-document]').closest('[hidden]'));
    assert.ok(q('[data-reader-material-current]').hidden);assert.ok(q('[data-reader-tool-document]').hidden);
    await view.showDocument();await settle();assert.equal(q('[data-reader-source-editor]').hidden,true);assert.equal(mapReads,0);
    view.dispose();await h.store.flush();const again=h.mount();await again.view.ready;await settle();
    assert.equal(again.q('[data-reader-pdf-view]').hidden,false);
  }finally{h.close();}
});

test('a browser that reports embedded PDF disabled offers the native asset and its manually saved page',async()=>{
  const h=await fixture();Object.defineProperty(h.dom.window.navigator,'pdfViewerEnabled',{value:false});
  const opened:{path:string;page?:number}[]=[];
  try {
    const {view,q}=h.mount(h.workspace,{openNativePdf:async(path,page)=>{opened.push({path,page});}});await view.ready;await settle();
    assert.ok(q('[data-reader-pdf-action]'),'PDF choice remains available with a native fallback');await view.showPdf();
    assert.equal(q('iframe[data-reader-pdf-frame]'),null);assert.match(q('[data-reader-pdf-view]').textContent!,/预览/);
    q<HTMLInputElement>('[data-reader-pdf-page]').value='2';q('[data-reader-pdf-jump]').dispatchEvent(new h.dom.window.Event('submit',{cancelable:true}));
    q<HTMLButtonElement>('[data-reader-pdf-native]').click();await settle();assert.deepEqual(opened,[{path:attachment.assetPath,page:2}]);
    assert.equal(q('[data-reader-notes-editor]').hidden,false);
  }finally{h.close();}
});

test('a slow explicit PDF read cannot reverse a newer document choice',async()=>{
  const h=await fixture();
  try {
    const {view,q}=h.mount();await view.ready;await settle();assert.ok(q('[data-reader-pdf-action]'));
    const delayed=deferred<ReaderPdfAttachment|null>();h.library.readPdfAttachment=()=>delayed.promise;
    const opening=view.showPdf();await tick();await view.showDocument();delayed.resolve(attachment);await opening;
    assert.equal(q('[data-reader-source-editor]').hidden,false);assert.equal(q('[data-reader-pdf-view]').hidden,true);
  }finally{h.close();}
});

test('file binding and native callbacks lose authority when the Work source changes or the view closes',async()=>{
  const h=await fixture(null);const bound=deferred<ReaderPdfAttachment>();let live:(()=>boolean)|undefined;
  h.library.bindPdfAttachment=async(_workspace,_file,current)=>{live=current;return bound.promise;};
  try {
    const {view,q}=h.mount();await view.ready;await settle();assert.ok(q('[data-reader-pdf-action]'));
    q<HTMLButtonElement>('[data-reader-pdf-action]').click();
    const input=q<HTMLInputElement>('[data-reader-pdf-file]');Object.defineProperty(input,'files',{value:[new h.dom.window.File(['%PDF-1.7'],'test.pdf',{type:'application/pdf'})]});input.dispatchEvent(new h.dom.window.Event('change'));await settle();
    assert.ok(live?.());h.setCurrent(false);assert.equal(live?.(),false);
    view.dispose();bound.resolve(attachment);await settle();assert.equal(q('iframe'),null);
  }finally{h.close();}
});


test('an explicit cold PDF entry previews the selected attachment in staging without changing the saved article choice or touching Bridge',async()=>{
  const h=await fixture(),ai=await aiFixture();await ai.work.registerWork(W);
  let catalogs=0;ai.ai.connectionCatalog=async()=>{catalogs++;return {choices:[],unavailable:[]};};
  await h.store.updateWorkspace(h.workspace.workspaceId,{activeResource:{kind:'document'}});
  try {
    const {view,q}=h.mount(h.workspace,{initialMaterial:'pdf',ai:ai.ai});await view.ready;await settle();
    assert.ok(q('iframe[data-reader-pdf-frame]'),'PDF intent is respected before the Work view publishes');
    assert.equal(q('[data-reader-panel="ai"]').hidden,true);assert.equal(catalogs,0);
    view.dispose();await h.store.flush();
    assert.deepEqual((await h.store.loadWorkspace(h.workspace.workspaceId)).activeResource,{kind:'document'});
  }finally{h.close();}
});

test('failed native saves leave the open article and notes editable before a PDF switch',async()=>{
  const h=await fixture();
  try {
    const {view,q,owner}=h.mount();await view.ready;await settle();
    const text=owner.editors[1].protyle.contentElement!.firstElementChild!;
    text.textContent='本篇待保存笔记';owner.editors[1].flushPendingTransactions=async()=>{throw Error('合成保存失败');};
    await assert.rejects(view.showPdf(),/合成保存失败/);
    assert.equal(q('[data-reader-source-editor]').hidden,false);assert.equal(q('[data-reader-pdf-view]').hidden,true);
    assert.equal(text.textContent,'本篇待保存笔记');
    owner.editors[1].flushPendingTransactions=async()=>{};await view.showPdf();
    assert.equal(q('[data-reader-source-editor]').hidden,true);assert.equal(text.textContent,'本篇待保存笔记');
  }finally{h.close();}
});

test('an explicitly selected PDF that disappears keeps its own recovery surface and leaves an actionable status',async()=>{
  const h=await fixture();
  try {
    const {view,q}=h.mount();await view.ready;await settle();await view.showPdf();
    h.library.readPdfAttachment=async()=>null;
    q<HTMLButtonElement>('[data-reader-pdf-action]').click();await settle();
    assert.match(q('[data-reader-status]').textContent!,/PDF/);
    assert.equal(q('[data-reader-source-editor]').hidden,true);assert.equal(q('[data-reader-pdf-frame]'),null);
    assert.match(q('[data-reader-pdf-notice]').textContent!,/未找到|无法读取/);
    assert.equal(q('[data-reader-pdf-actions]').hidden,true);
    await view.showDocument();assert.equal(q('[data-reader-source-editor]').hidden,false);
  }finally{h.close();}
});

test('Reader attachment writes keep the Work membership verification available to the native writer',async()=>{
  const h=await fixture(null);let checked=0;
  try {
    h.library.bindPdfAttachment=async(_w,file,_current,verify)=>{
      if(!verify)throw Error('缺少工作区归属核验');
      await verify();return {...attachment,fileName:file.name};
    };
    const {view,q}=h.mount(h.workspace,{workContext:{
      workId:W,title:'合成工作区',taskTitle:'全部任务',rightTab:'ai',mapMode:'outline',materials:[],
      chooseSource(){},chooseWork(){},chooseTask(){},selectSource:async()=>{},onUiChange(){},
      verifyPdfScope:async()=>{checked++;throw Error('当前工作区已解除关联');},
    }});
    await view.ready;await settle();q<HTMLButtonElement>('[data-reader-pdf-action]').click();
    const input=q<HTMLInputElement>('[data-reader-pdf-file]');Object.defineProperty(input,'files',{value:[new h.dom.window.File(['%PDF-1.7'],'sample.pdf',{type:'application/pdf'})]});
    input.dispatchEvent(new h.dom.window.Event('change'));await settle();
    assert.equal(checked,1);assert.match(q('[data-reader-status]').textContent!,/解除关联/);
    assert.equal(q('[data-reader-source-editor]').hidden,false);assert.equal(q('[data-reader-pdf-frame]'),null);
  }finally{h.close();}
});

test('simultaneously opened workspaces can discover a verified new attachment from their own materials panel',async()=>{
  const h=await fixture(null);
  try {
    const one=h.mount(),two=h.mount(await h.library.createWorkspace(source,'另一合成空间',operationB));
    await Promise.all([one.view.ready,two.view.ready]);await settle();
    assert.match(two.q('[data-reader-pdf-action]').textContent!,/绑定/);
    one.q<HTMLButtonElement>('[data-reader-pdf-action]').click();
    const input=one.q<HTMLInputElement>('[data-reader-pdf-file]');Object.defineProperty(input,'files',{value:[new h.dom.window.File(['%PDF-1.7'],'shared.pdf',{type:'application/pdf'})]});
    input.dispatchEvent(new h.dom.window.Event('change'));await settle();
    two.q<HTMLButtonElement>('[data-reader-tab="materials"]').click();await settle();
    assert.match(two.q('[data-reader-pdf-card]').textContent!,/shared\.pdf/);
    assert.equal(two.q('[data-reader-pdf-view]').hidden,true);
    two.q<HTMLButtonElement>('[data-reader-pdf-card]').click();await settle();
    assert.match(two.q<HTMLIFrameElement>('[data-reader-pdf-frame]').title,/shared\.pdf/);
  }finally{h.close();}
});

test('failure during an explicit cold PDF lookup leaves a recovery message while preserving shared notes',async()=>{
  const h=await fixture();
  try {
    const delay=deferred<ReaderPdfAttachment|null>();h.library.readPdfAttachment=()=>delay.promise.then(()=>{throw Error('思源资源暂不可用');});
    const {view,q}=h.mount(h.workspace,{initialMaterial:'pdf'});await view.ready;
    const opening=view.showPdf();await tick();delay.resolve(null);await assert.rejects(opening,/资源暂不可用/);
    assert.match(q('[data-reader-pdf-notice]').textContent!,/资源暂不可用/);
    assert.equal(q('[data-reader-notes-editor]').hidden,false);
    assert.equal(q('[data-reader-source-editor]').hidden,true);
  }finally{h.close();}
});


test('a pending standalone import shows how to resume in Work and holds article tools even on an explicit document entry',async()=>{
  const h=await fixture(),ai=await aiFixture();await ai.work.registerWork(W);
  let catalogs=0;ai.ai.connectionCatalog=async()=>{catalogs++;return {choices:[],unavailable:[]};};
  const message='这份 PDF 资料尚未导入完成。请返回工作区的「资料」，点击「添加 PDF」并重新选择同一个文件。';
  h.library.readPdfAttachment=async()=>{throw Object.assign(Error(message),{code:'reader_primary_pdf_pending'});};
  try {
    const {view,q,owner}=h.mount(h.workspace,{initialMaterial:'document',ai:ai.ai});await view.ready;await settle();
    assert.equal(q('[data-reader-source-editor]').hidden,true,'the empty source identity never becomes a readable article');
    assert.equal(q('[data-reader-notes-editor]').hidden,false);assert.equal(q('[data-reader-panel="ai"]').hidden,true);
    assert.equal(catalogs,0);assert.equal(owner.editors[1].protyle.contentElement!.textContent,'合成笔记');
    assert.match(q('[data-reader-pdf-notice]').textContent!,/工作区.*资料.*添加 PDF.*同一个文件/);
    assert.ok(q('[data-reader-material-current]').hidden);assert.ok(q('[data-reader-tool-document]').hidden);
    await view.showDocument();assert.equal(q('[data-reader-source-editor]').hidden,true);
  }finally{h.close();}
});

test('a damaged confirmed standalone keeps its native repair instructions across cold document opens and retry',async()=>{
  const h=await fixture(),ai=await aiFixture();await ai.work.registerWork(W);
  let catalogs=0;ai.ai.connectionCatalog=async()=>{catalogs++;return {choices:[],unavailable:[]};};
  const repair='这份 PDF 原件的思源资源或链接无法核验。请在思源中检查并恢复原附件文件和链接。';
  let repaired=false;
  h.library.readPdfAttachment=async()=>{
    if(repaired)return {...attachment,primary:true};
    throw Object.assign(Error(repair),{code:'reader_primary_pdf_unavailable'});
  };
  try {
    const {view,q,owner}=h.mount(h.workspace,{initialMaterial:'document',ai:ai.ai});await view.ready;await settle();
    assert.equal(q('[data-reader-source-editor]').hidden,true);assert.equal(q('[data-reader-notes-editor]').hidden,false);
    assert.equal(q('[data-reader-pdf-notice]').textContent,repair);assert.equal(q('[data-reader-pdf-card-action]').textContent,repair);
    assert.equal(q('[data-reader-panel="ai"]').hidden,true);assert.equal(catalogs,0);
    assert.equal(q('[data-reader-material-current]').hidden,true);assert.equal(q('[data-reader-tool-document]').hidden,true);
    await view.showDocument();assert.equal(q('[data-reader-source-editor]').hidden,true);
    const notes=owner.editors[1];repaired=true;q<HTMLButtonElement>('[data-reader-pdf-action]').click();await settle();
    assert.equal(q('[data-reader-pdf-notice]').hidden,true);assert.match(q<HTMLIFrameElement>('[data-reader-pdf-frame]').title,/合成研究样本/);
    assert.equal(notes,owner.editors[1]);assert.equal(catalogs,0);
    repaired=false;await assert.rejects(view.showPdf(),/恢复原附件文件和链接/);
    assert.equal(q('[data-reader-pdf-frame]'),null);assert.equal(q('[data-reader-pdf-notice]').textContent,repair);
  }finally{h.close();}
});

test('a cold PDF tab starts its saved page at first visible measured size and retains its live frame on later resizes',async()=>{
  const h=await fixture({...attachment,primary:true});
  const observed=new Map<Element,()=>void>();
  Object.defineProperty(h.dom.window,'ResizeObserver',{value:class {
    constructor(private readonly callback:(entries:{target:Element}[])=>void){}
    observe(target:Element){observed.set(target,()=>this.callback([{target}]));}
    disconnect(){observed.clear();}
  }});
  await h.store.updateWorkspace(h.workspace.workspaceId,{pdfPosition:{attachmentDocumentId:attachment.attachmentDocumentId,page:2}});
  try {
    const {view,root,q}=h.mount();
    root.style.visibility='hidden';await view.ready;await settle();
    assert.equal(q('iframe'),null,'a staged Work view can have dimensions while it is still hidden');
    const pages=q('[data-reader-pdf-pages]');
    h.viewport.width=0;h.viewport.height=0;root.style.visibility='';await settle();
    assert.equal(q('iframe'),null,'a published but unmeasured pane must not start the embedded PDF viewer');
    h.viewport.width=445;observed.get(pages)?.();assert.equal(q('iframe'),null);
    h.viewport.height=779;h.setCurrent(false);observed.get(pages)?.();await settle();
    const frame=q<HTMLIFrameElement>('iframe');
    assert.ok(frame,'a real pane resize starts the viewer independently of an in-flight Work selection');
    assert.match(frame.src,/#page=2$/);
    root.hidden=true;await settle();root.hidden=false;h.viewport.width=520;
    observed.get(pages)?.();view.resize();await settle();assert.equal(q('iframe'),frame);
  }finally{h.close();}
});

test('PDF with a text adapter exposes real map tools and shared page preparation, while notes remain mounted',async()=>{
  const h=await fixture();
  const identity={workId:W,sourceDocumentId:source,attachmentDocumentId:attachment.attachmentDocumentId,assetPath:attachment.assetPath,fileName:attachment.fileName,sha256:'a'.repeat(64),bytes:300,pageCount:8};
  try{
    const one=h.mount(h.workspace,{pdfText:{inspect:async()=>identity,capture:async(_w:string,_s:string,r:any)=>({...identity,...r,text:'[PDF 第 1 页]\n合成内容',textDigest:'b'.repeat(64),pages:[],emptyPages:[]}),revalidate:async()=>{}} as any});
    await one.view.ready;await settle();await one.view.showPdf();await settle();
    one.q<HTMLButtonElement>('[data-reader-tab="maps"]').click();await settle();
    assert.ok(one.q('[data-reader-pdf-ai-range]'),'PDF has a page range selector');
    assert.equal(one.q('[data-reader-panel="maps"]').hidden,false);
    assert.equal(one.q('[data-reader-pdf-tools]').hidden,true,'old unsupported placeholder does not obscure real maps');
    assert.equal(one.q('[data-reader-notes-editor]').hidden,false);
    assert.equal(one.q('[data-reader-outline-tools]').hidden,true,'do not draw the synthetic wrapper outline as the PDF outline');
    await one.view.showDocument();await settle();assert.equal(one.q('[data-reader-pdf-ai-range]'),null);
    assert.equal(one.q('[data-reader-source-editor]').hidden,false);
  }finally{h.close();}
});

test('a saved PDF map citation opens its verified attachment from the ordinary document mode',async()=>{
 const h=await fixture();const sha256='a'.repeat(64);
 try{
  const one=h.mount(h.workspace,{pdfText:{inspect:async()=>({workId:W,...attachment,sha256,bytes:300,pageCount:8}),capture:async()=>{throw Error('synthetic reading paused');},revalidate:async()=>{}} as any});
  await one.view.ready;await settle();assert.equal(one.q('[data-reader-source-editor]').hidden,false);
  const locate=one.view as unknown as {locateReference(ref:unknown,current:()=>boolean):Promise<void>};
  await locate.locateReference({kind:'pdf-page',documentId:source,attachmentDocumentId:attachment.attachmentDocumentId,assetPath:attachment.assetPath,fileDigest:sha256,totalPages:8,page:4,digest:'b'.repeat(64),quote:'合成引文'},()=>true);await settle();
  assert.equal(one.q('[data-reader-pdf-view]').hidden,false);
  assert.equal(one.q<HTMLIFrameElement>('iframe').getAttribute('src'),'/'+attachment.assetPath+'#page=4');
 }finally{h.close();}
});

test('last PDF citation wins while an earlier file check is still running',async()=>{
 const h=await fixture(),first=deferred<any>(),second=deferred<any>();let reads=0,armed=false;
 const identity={workId:W,...attachment,sha256:'a'.repeat(64),bytes:300,pageCount:8};
 try{
  const one=h.mount(h.workspace,{pdfText:{inspect:()=>!armed?Promise.resolve(identity):++reads===1?first.promise:reads===2?second.promise:Promise.resolve(identity),capture:async()=>{throw Error('synthetic paused');},revalidate:async()=>{}} as any});
  await one.view.ready;await settle();await one.view.showPdf();await settle();armed=true;
  const view=one.view as unknown as {openPdfEvidence(evidence:unknown,page:number,current:()=>boolean):Promise<void>};
  const evidence={documentId:source,attachmentDocumentId:attachment.attachmentDocumentId,sha256:identity.sha256,pageCount:8};
  const a=view.openPdfEvidence(evidence,2,()=>true),b=view.openPdfEvidence(evidence,5,()=>true);
  second.resolve(identity);await b;first.resolve(identity);await a;await settle();
  assert.match(one.q<HTMLIFrameElement>('iframe').getAttribute('src')!,/#page=5$/);
 }finally{h.close();}
});

test('PDF citation cannot navigate after its chat guard expires during the final native attachment read',async()=>{
 const h=await fixture(),native=deferred<ReaderPdfAttachment>();let current=true,started=false;
 const identity={workId:W,...attachment,sha256:'a'.repeat(64),bytes:300,pageCount:8};
 try{
  const one=h.mount(h.workspace,{pdfText:{inspect:async()=>identity,capture:async()=>{throw Error('synthetic paused');},revalidate:async()=>{}} as any});
  await one.view.ready;await settle();
  h.library.readPdfAttachment=async()=>{started=true;return native.promise;};
  const view=one.view as unknown as {openPdfEvidence(evidence:unknown,page:number,current:()=>boolean):Promise<void>};
  const navigation=view.openPdfEvidence({documentId:source,attachmentDocumentId:attachment.attachmentDocumentId,sha256:identity.sha256,pageCount:8},4,()=>current);
  await settle();assert.equal(started,true);current=false;native.resolve(attachment);await navigation;await settle();
  assert.equal(one.q('[data-reader-pdf-view]').hidden,true);
 }finally{h.close();}
});

test('the document switch is only offered for an actual alternate view; binding stays available beside the title',async()=>{
 for(const item of [null,attachment]){
  const h=await fixture(item);
  try{
   const {view,q}=h.mount();await view.ready;await settle();
   const original=q('[data-reader-show-document]'),action=q('[data-reader-pdf-action]');
   assert.equal(original.hidden,!item);
   assert.ok(action.closest('.reader-column-header'));assert.equal(action.hidden,false);
   if(item){assert.equal(original.getAttribute('aria-pressed'),'true');assert.equal(action.getAttribute('aria-pressed'),'false');}
   else assert.equal(action.hasAttribute('aria-pressed'),false);
  }finally{h.close();}
 }
});
