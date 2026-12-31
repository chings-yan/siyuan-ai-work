import {restoreReadingAnchor} from '../src/reader/reading-position.ts';
import {pluginIdentity} from '../src/plugin-identity.ts';
import {ReaderAiTasks} from '../src/reader/ai-tasks.ts';
import {ReadingSidebars} from '../src/reader/sidebar.ts';
import {fixture as aiFixture} from './helpers/reader-ai-fixture.ts';
import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {ReaderFeature,type ReaderCustom,type ReaderFeatureOptions} from '../src/reader/feature.ts';
import type {ModelChatMountContext} from '../src/model-chat/contracts.ts';
import {ReaderAiContext} from '../src/reader/ai-context.ts';
import type {ReaderKernelPort} from '../src/reader/kernel.ts';
import {ReaderWorkMaterials} from '../src/reader/work-materials.ts';
import type {ReaderLibraryPort,ReaderWorkspace} from '../src/reader/contracts.ts';
import type {ReaderWorkActions,ReaderWorkContextPort,ReaderWorkScope} from '../src/reader/work-context.ts';
import type {ReaderEditor,ReaderProtyleOptions} from '../src/reader/workspace.ts';
import {WorkPage} from '../src/work/page.ts';
import {projectFocus,WorkFocusTimer} from '../src/work/focus-timer.ts';
import type {CatalogWork} from '../src/work/catalog.ts';
const W='20261119000000-work001',V='20261119000000-work002',A='20261119000000-source1',B='20261119000000-source2',X='20261119000000-extern1';
const tick=async()=>{for(let i=0;i<24;i++)await new Promise<void>(resolve=>setImmediate(resolve));};
function fixture(ai?:ReaderFeatureOptions['ai'],workActions:ReaderWorkActions & Pick<ReaderFeatureOptions,'onReadingActivity'|'onShelfReading'|'bookShelf'|'openShelf'|'taskLabels'|'sidebars'|'openWorkTodos'|'pdfSources'|'focusTimer'|'openModelChat'|'readModelAnswer'>={},generationSettings=false,taskIntegration=true){
 const dom=new JSDOM('<html><head></head><body></body></html>',{pretendToBeVisual:true}),data=new Map<string,unknown>(),native=new Map<string,ReaderWorkspace>(),operations=new Map<string,ReaderWorkspace>();
 const measure=dom.window.HTMLElement.prototype.getBoundingClientRect;
 dom.window.HTMLElement.prototype.getBoundingClientRect=function(){
  if(this.matches('[data-reader-pdf-pages]')&&!this.closest('[hidden],.fn__none'))return dom.window.DOMRect.fromRect({width:445,height:779});
  return measure.call(this);
 };
 const scopes=new Map<string,ReaderWorkScope>([W,V].map((id,i)=>[id,{work:{id,title:i?'合成工作乙':'合成工作甲',goal:'完成研究',status:'active'},materials:[{documentId:id,title:'主文档',kind:'root',taskIds:[]},{documentId:A,title:'内部 A',kind:'child',taskIds:['task-1']},{documentId:B,title:'内部 B',kind:'child',taskIds:[]}],tasks:[{id:'task-1',title:'任务一',available:true,completed:false}],issues:[]} ]));
 let globalSearches=0,referenceWrites=0,legacyAiReads=0,manage=0;
 const context:ReaderWorkContextPort={taskIntegration,list:async()=>[...scopes.values()].map(s=>({id:s.work.id,title:s.work.title,goal:s.work.goal,internalCount:3,referenceCount:s.materials.filter(m=>m.kind==='reference').length,taskCount:1})),load:async id=>structuredClone(scopes.get(id)!),assertSource:async(w,id)=>{const row=scopes.get(w)?.materials.find(m=>m.documentId===id);if(!row)throw Error('资料不属于当前项目');return structuredClone(row);},reference:async(w,id,current)=>{assert.ok(current());referenceWrites++;scopes.get(w)!.materials.push({documentId:id,title:'明确引用的外部文档',kind:'reference',taskIds:[]});}};
 const library:ReaderLibraryPort={inspectOutlineMap:async()=>{throw Error('outline inspection not provided by this fixture');},refreshOutlineMap:async()=>{throw Error('outline update not provided by this fixture');},version:async()=> '3.8.10',searchSources:async()=>{globalSearches++;return {items:[{documentId:X,title:'外部候选',path:'/合成/外部候选'}],hasMore:false};},source:async id=>({sourceDocumentId:id,title:'资料 '+id,workspaces:[...native.values()].filter(w=>w.sourceDocumentId===id)}),recent:async()=>[...native.values()],createWorkspace:async(id,title,op)=>{let w=operations.get(op);if(w)return structuredClone(w);w={schemaVersion:1,workspaceId:'20261119000000-read'+String(native.size+1).padStart(3,'0'),sourceDocumentId:id,sourceTitle:id===A?'内部 A':id===B?'内部 B':id===X?'引用资料':'主文档',notesDocumentId:'20261119000000-note'+(id===A?'001':id===B?'002':id===X?'003':id===W?'004':'005'),containerId:'20261119000000-fold001',outlineMapDocumentId:'20261119000000-map0001',title,defaultAgent:null,state:'ready'};native.set(w.workspaceId,w);operations.set(op,w);return structuredClone(w);},loadWorkspace:async id=>structuredClone(native.get(id)!),sourceOutline:async()=>[],notesOutline:async()=>[{id:'20261119000000-head001',text:'全文',sourceHeadingId:null}],insertTemplate:async()=>{},loadOutlineMap:async w=>({schemaVersion:1,mapDocumentId:w.outlineMapDocumentId,kind:'outline',sourceDocumentId:w.sourceDocumentId,workspaceId:null,title:'原文大纲',scope:{kind:'full-document'},sourceSnapshotDigest:'digest',tree:{id:w.sourceDocumentId,text:'全文',sourceRefs:[],children:[]},generatedBy:null}),listAiMaps:async()=>{legacyAiReads++;return [];},loadAiMap:async()=>{throw Error('legacy AI must not be adopted');},verifySourceBlock:async()=>{},verifySaved:async()=>({source:'合成原文',notes:'合成笔记'})};
 const storage={loadData:async(k:string)=>structuredClone(data.get(k)),saveData:async(k:string,v:unknown)=>{data.set(k,structuredClone(v));}};
 const previousLocks=Object.getOwnPropertyDescriptor(globalThis.navigator,'locks');Object.defineProperty(globalThis.navigator,'locks',{configurable:true,value:{request:async(_name:unknown,opts:unknown,run?:(lock:object)=>unknown)=>typeof opts==='function'?opts({}):run!({})}});
 const customs:ReaderCustom[]=[],opens:any[]=[],editors:{root:string;editor:ReaderEditor;destroyed:number}[]=[];let registration:any;
 const commands:{langKey:string;langText:string;callback:()=>void}[]=[],buttons:{id:string;title:string;callback:()=>void}[]=[];
 const plugin:any={name:'siyuan-ai-collab',models:{},app:{},addCommand:(c:typeof commands[number])=>commands.push(c),addTopBar:(b:typeof buttons[number])=>buttons.push(b),addTab:(r:any)=>{registration=r;return plugin.models[plugin.name+r.type]=({tab,data}:any)=>{const c={element:tab.panelElement,tab,data,type:plugin.name+r.type,editors:[]};r.init.call(c);return c;};}};
 const restore=(saved:ReaderCustom['data']):ReaderCustom=>{const element=dom.window.document.createElement('div');dom.window.document.body.append(element);const c=plugin.models[':hermes-reader:v1:siyuan-ai-collab']({tab:{panelElement:element,updateTitle:()=>{}},data:structuredClone(saved)});customs.push(c);return c;};
 const sdk={openTab:async(o:any)=>{opens.push(o);return (customs.find(c=>c.element.isConnected&&JSON.stringify(c.data)===JSON.stringify(o.custom.data))??restore(o.custom.data)).tab;},createProtyle:(el:HTMLElement,options:ReaderProtyleOptions)=>{
  el.innerHTML='<div class="protyle-content"></div>';const row={root:options.rootId!,editor:undefined as unknown as ReaderEditor,destroyed:0};row.editor={protyle:{element:el,contentElement:el.firstElementChild},destroy:()=>{row.destroyed++;},resize:()=>{},reload:()=>{},flushPendingTransactions:async()=>{}} as unknown as ReaderEditor;editors.push(row);queueMicrotask(()=>options.after?.(row.editor as any));return row.editor;
 }};
 if(generationSettings)Object.assign(library,{
  listWorkMaps:async()=>[],loadWorkMap:async()=>{throw Error('没有已保存导图');},saveWorkMap:async()=>{throw Error('设置不应保存导图');}
 });
 const feature=new ReaderFeature({ai,plugin,sdk,library,storage,workContext:context,...workActions,listGenerationWorks:generationSettings?()=>context.list():undefined,manageWorks:()=>{manage++;},currentDocumentId:()=>A,document:dom.window.document});
 const active=(id:string)=>customs.find(c=>(c.data as any).workId===id&&c.element.isConnected)!;
 const click=(root:HTMLElement,selector:string)=>{const button=root.querySelector<HTMLButtonElement>(selector);assert.ok(button,selector);button.click();};
 const openReading=async(workId:string,sourceId:string=workId)=>{
  await feature.openWork(workId);await tick();
  const reader=active(workId);
  click(reader.element,`[data-reader-work-material="${sourceId}"]`);await tick();
  assert.equal(reader.editors.length,2);
  return reader;
 };
 const close=(c:ReaderCustom)=>{registration.destroy.call(c);c.element.remove();};
 const dispose=()=>{feature.dispose();dom.window.close();if(previousLocks)Object.defineProperty(globalThis.navigator,'locks',previousLocks);else delete (globalThis.navigator as any).locks;};
 return {dom,feature,commands,buttons,customs,opens,editors,native,context,library,storage,data,scopes,active,click,openReading,close,restore,dispose,sdk,get searches(){return globalSearches;},get writes(){return referenceWrites;},get legacyAiReads(){return legacyAiReads;},get manage(){return manage;}};
}
function focusFixture(t:TestContext){
 t.mock.timers.enable({apis:['Date','setInterval'],now:Date.UTC(2026,11,3,9)});
 const files=new Map<string,unknown>();
 const timer=new WorkFocusTimer({pluginName:'reader-focus-test',hasWork:async id=>id===W||id===V,
  withWriter:async(_name,write)=>write(),
  storage:{loadData:key=>structuredClone(files.get(key)),saveData:(key,value)=>{files.set(key,structuredClone(value));}}});
 const h=fixture(undefined,{focusTimer:timer});
 t.after(()=>{h.dispose();timer.dispose();});
 const focusState=async(id:string)=>projectFocus(await timer.read(),Date.now(),id);
 return {...h,timer,focusState};
}

function modelMounts(){
 const views:{host:HTMLElement;context:ModelChatMountContext;disposed:boolean;share:string}[]=[];
 const openModelChat:NonNullable<ReaderFeatureOptions['openModelChat']>=(host,context)=>{
  const view={host,context,disposed:false,share:'none'};
  views.push(view);
  return {dispose(){view.disposed=true;},updateShares(){},selectShare(id){view.share=id;return true;}};
 };
 return {views,openModelChat};
}

test('Reader model sessions open from reading Q&A with Hermes unavailable and keep their Work identity across article changes',async t=>{
 const {views,openModelChat}=modelMounts(),h=fixture(undefined,{openModelChat});
 t.after(h.dispose);
 const reader=await h.openReading(W,A),editors=[...reader.editors],root=reader.element;
 const trigger=root.querySelector<HTMLButtonElement>('[data-reader-chat-mode="model"]');
 assert.ok(trigger,'reading Q&A offers ordinary model sessions without Hermes');
 assert.ok(root.querySelector('[data-reader-panel="ai"]')?.contains(trigger));
 assert.equal(trigger.textContent?.trim(),'模型对话');
 assert.match(trigger.title,/服务商/);
 assert.equal(views.length,0,'opening an article does not mount a model service');
 trigger.click();await tick();
 const first=views[0];assert.ok(first?.host.isConnected);
 assert.deepEqual(first.context.scope,{kind:'reader',id:W});
 assert.equal(first.context.current(),true);
 assert.deepEqual(reader.editors,editors);
 h.click(root,'[data-reader-select-source]');await tick();
 assert.equal(first.context.current(),false,'no old source may dispatch while changing material');
 h.click(root,`[data-reader-work-material="${B}"]`);await tick();
 assert.equal(first.context.current(),false);assert.equal(first.disposed,true);
 const next=views.at(-1)!;assert.notEqual(next,first);
 assert.equal(next.context.current(),true);assert.deepEqual(next.context.scope,{kind:'reader',id:W});
 assert.equal(next.context.sourceDocumentId?.(),B);
 assert.equal(next.context.shares.find(s=>s.id==='selection')!.available!(),false);
 const other=await h.openReading(V,A);h.click(other.element,'[data-reader-chat-mode="model"]');await tick();
 assert.deepEqual(views.at(-1)?.context.scope,{kind:'reader',id:V});
 h.close(reader);assert.equal(next.disposed,true);assert.equal(next.context.current(),false);
 const restored=h.restore({workspaceId:null,workId:W});await tick();
 h.click(restored.element,'[data-reader-chat-mode="model"]');await tick();
 assert.deepEqual(views.at(-1)?.context.scope,{kind:'reader',id:W});
 const standalone=h.restore({workspaceId:[...h.native.values()].find(w=>w.sourceDocumentId===B)!.workspaceId});
 await tick();assert.equal(standalone.element.querySelector('[data-reader-chat-mode="model"]'),null);
});

test('Reader model sharing captures one checked article or native source selection and cancels stale material before dispatch',async t=>{
 const {views,openModelChat}=modelMounts(),ai=await aiFixture();
 ai.config={bridgeUrl:'http://127.0.0.1:8782',capabilityToken:''};
 const raw=new Map([[A,'只读合成文章甲。'],[B,'只读合成文章乙。']]);
 const blockId='20261119000000-para001',kernelReads:string[]=[];
 const markup=(text:string)=>`<div data-node-id="${blockId}" data-type="NodeParagraph"><div contenteditable="true">${text}</div></div>`;
 const kernel={read:{readDocument:async(id:string)=>{
  kernelReads.push(id);assert.ok(raw.has(id),'never read the note document');
  return {id,notebookId:W,path:`/${W}/${id}.sy`,attrs:{}};
 }},call:async(path:string,body:Record<string,unknown>)=>{
  if(path.endsWith('/getBlockKramdown'))return {id:body.id,kramdown:raw.get(String(body.id))};
  assert.equal(body.id,blockId);
  if(path.endsWith('/getBlockDOM'))return {id:blockId,dom:markup(raw.get(A)!)};
  if(path.endsWith('/getBlockInfo'))return {rootID:A,box:W,path:`/${W}/${A}.sy`};
  throw Error('unexpected native call');
 }} as unknown as ReaderKernelPort;
 const h=fixture(ai.serviceOptions,{openModelChat});t.after(h.dispose);
 const heading='20261119000000-head001';
 h.library.sourceOutline=async()=>[{id:heading,text:'第一章 潮位',parentId:null,level:1}];
 const native=new ReaderAiContext(h.context,kernel,h.dom.window.document);
 Object.assign(ai.serviceOptions.context,{capture:native.capture.bind(native),revalidate:native.revalidate.bind(native)});
 const reader=await h.openReading(W,A),root=reader.element,doc=root.ownerDocument;
 const editors=[...reader.editors],source=editors[0],note=editors[1];
 let sourceFlushes=0,noteFlushes=0;source.flushPendingTransactions=async()=>{sourceFlushes++;};note.flushPendingTransactions=async()=>{noteFlushes++;};
 h.click(root,'[data-reader-chat-mode="model"]');await tick();
 const view=views.at(-1)!;
 assert.equal(kernelReads.length,0);
 function select(side:'source'|'notes',text:string){
  const editor=root.querySelector('[data-reader-'+side+'-editor] .protyle-content')!;
  editor.innerHTML='<div class="protyle-wysiwyg"><div data-type="NodeHeading" data-node-id="'+heading+'"></div>'+markup(text)+'</div>';
  const range=doc.createRange();range.selectNodeContents(editor.querySelector('[contenteditable]')!);
  const selection=doc.getSelection()!;selection.removeAllRanges();selection.addRange(range);
  doc.dispatchEvent(new h.dom.window.Event('selectionchange'));
 }
 select('notes','绝不外发的合成读书笔记。');
 await assert.rejects(view.context.prepare('selection'));
 select('source',raw.get(A)!);
 h.click(root,'[data-reader-use-selection]');await tick();
 assert.equal(view.share,'selection');
 const selection=view.context.shares.find(s=>s.id==='selection')!;
 assert.match(selection.label,/只读合成文章甲.*第一章 潮位/);
 const excerpt=await view.context.prepare('selection');
 assert.equal(excerpt.text,'只读合成文章甲。');assert.equal(excerpt.sourceDocumentId,A);
 await excerpt.revalidate!();
 select('notes','另一段笔记。');
 assert.doesNotMatch(selection.label,/合成文章甲/);
 assert.equal(selection.available!(),false);
 await assert.rejects(excerpt.revalidate!());await assert.rejects(view.context.prepare('selection'));
 const article=await view.context.prepare('document');
 assert.equal(article.text,'只读合成文章甲。');assert.equal(article.sourceDocumentId,A);
 assert.ok(sourceFlushes>0);assert.equal(noteFlushes,0);
 await article.revalidate!();
 const readingKey='reader-work-v1-'+W,reading=h.data.get(readingKey) as {bindings:Record<string,{workspaceId:string}>};
 const rebound=structuredClone(reading);rebound.bindings[A].workspaceId='20261119000000-read999';h.data.set(readingKey,rebound);
 await assert.rejects(article.revalidate!());h.data.set(readingKey,reading);
 raw.set(A,'已编辑的文章。');await assert.rejects(article.revalidate!());
 const latest=await view.context.prepare('document');
 h.click(root,'[data-reader-chat-mode="hermes"]');await tick();
 await assert.rejects(latest.revalidate!());
 assert.deepEqual(reader.editors,editors);
 assert.ok(root.querySelector('[data-reader-ai-connection]'));
 assert.ok(root.querySelector('[data-reader-ai-scope]'));
 select('source',raw.get(A)!);h.click(root,'[data-reader-use-selection]');await tick();
 const label=root.querySelector('[data-reader-ai-source]')!;
 assert.match(label.textContent!,/第一章 潮位.*已编辑的文章/);
 select('notes','不要发送笔记');
 assert.doesNotMatch(label.textContent!,/已编辑的文章|不要发送笔记/);
 assert.match(label.textContent!,/选中一段/);
});

test('Reader previews a locally confirmed model answer from this article and verifies the same session at adoption',async t=>{
 const {views,openModelChat}=modelMounts();
 const chatId='10000000-0000-4000-8000-000000000001',messageId='20000000-0000-4000-8000-000000000002-assistant';
 const answer={workId:W,chatId,sessionId:chatId,messageId,content:'一条合成模型答复。'};
 const reads:string[]=[],writes:unknown[]=[];
 const h=fixture(undefined,{openModelChat,readModelAnswer:async(scope,chat,msg,id)=>{
  assert.deepEqual(scope,{kind:'reader',id:W});assert.equal(chat,chatId);assert.equal(msg,messageId);assert.equal(id,A);reads.push(id);return {...answer};
 }});t.after(h.dispose);
 h.library.saveAnswerToChapter=async(workspace,heading,record,current)=>{
  assert.ok(current());writes.push([workspace.sourceDocumentId,heading,record]);
 };
 const reader=await h.openReading(W,A);h.click(reader.element,'[data-reader-chat-mode="model"]');await tick();
 const scope=views.at(-1)!.context;
 assert.ok(scope.adopt);
 let selected=true;
 await scope.adopt(chatId,messageId,answer.content,()=>selected);
 const dialog=reader.element.querySelector<HTMLElement>('[data-reader-adopt-dialog]')!;
 assert.equal(dialog.querySelector('[data-reader-adopt-preview]')?.textContent,'摘自模型阅读问答\n一条合成模型答复。');
 assert.equal(writes.length,0);
 const chooser=dialog.querySelector('select')!,confirm=dialog.querySelector<HTMLButtonElement>('[data-reader-adopt-confirm]')!;
 chooser.value='20261119000000-head001';chooser.dispatchEvent(new h.dom.window.Event('change'));
 selected=false;confirm.click();await tick();assert.equal(writes.length,0);
 selected=true;confirm.click();await tick();
 assert.ok(reads.length>=2);assert.deepEqual(writes,[[A,'20261119000000-head001',{...answer,origin:'model'}]]);
});

test('Reader PDF questions can use a model without reading an attachment, source placeholder, or notes',async t=>{
 const {views,openModelChat}=modelMounts(),h=fixture(undefined,{openModelChat});t.after(h.dispose);
 h.library.readPdfAttachment=async id=>({sourceDocumentId:id,attachmentDocumentId:'20261201000000-attach1',
  fileName:'合成手册.pdf',assetPath:'assets/synthetic-manual.pdf',primary:true});
 await h.feature.openWorkSource(W,A,undefined,undefined,'pdf');await tick();
 const reader=h.active(W),tools=reader.element.querySelector<HTMLElement>('[data-reader-pdf-tools]')!;
 assert.equal(tools.hidden,false);assert.equal(views.length,0);
 h.click(tools,'[data-reader-pdf-model]');await tick();
 const pdf=views.at(-1)!.context;
 assert.deepEqual(pdf.scope,{kind:'reader',id:W});
 assert.equal(pdf.current(),true);assert.deepEqual(pdf.shares,[]);
 assert.equal(pdf.sourceDocumentId?.()??null,null);
 assert.equal(pdf.adopt,undefined);
 await assert.rejects(pdf.prepare('document'),/PDF/);await assert.rejects(pdf.prepare('selection'),/PDF/);
 h.click(reader.element,'[data-reader-tab="maps"]');await tick();assert.equal(pdf.current(),false);
 assert.equal(tools.querySelector<HTMLElement>('[data-reader-pdf-questions]')?.hidden,true);
});

test('Reader keeps a failed model draft on the original material and notifies a still-mounted session when its Q&A pane returns',async t=>{
 let fail=true,disposals=0;const visibility:boolean[]=[];
 const h=fixture(undefined,{openModelChat:(host,context)=>{
  const input=host.ownerDocument.createElement('textarea');host.append(input);
  return {flushDraft:async()=>{if(fail)throw Error('合成草稿暂不能保存');},dispose(){disposals++;},
   visibilityChanged:()=>{visibility.push(context.current());}};
 }});t.after(h.dispose);
 const reader=await h.openReading(W,A),root=reader.element,editors=[...reader.editors];
 h.click(root,'[data-reader-chat-mode="model"]');await tick();
 const input=root.querySelector<HTMLTextAreaElement>('[data-reader-model-chat] textarea')!;
 input.value='待保存的问题';
 await assert.rejects(h.feature.openWorkSource(W,B),/合成草稿暂不能保存/);
 assert.equal(input.isConnected,true);assert.equal(input.value,'待保存的问题');
 assert.deepEqual(reader.editors,editors);assert.equal(disposals,0);
 h.click(root,'[data-reader-chat-mode="hermes"]');await tick();
 assert.equal(root.querySelector('[data-reader-chat-mode="model"]')?.getAttribute('aria-pressed'),'true');
 h.click(root,'[data-reader-tab="materials"]');await tick();
 assert.equal(visibility.at(-1),false);
 h.click(root,'[data-reader-tab="ai"]');await tick();assert.equal(visibility.at(-1),true);
 fail=false;await h.feature.openWorkSource(W,B);await tick();
 assert.equal(disposals,1);assert.equal(input.isConnected,false);
});

test('Reader rejects a workspace that changes its native source between formal Work selection and editor mounting',async t=>{
 const {views,openModelChat}=modelMounts(),h=fixture(undefined,{openModelChat});t.after(h.dispose);
 const load=h.library.loadWorkspace;
 h.library.loadWorkspace=async(id,operation)=>{
  const workspace=await load(id,operation);
  return operation?workspace:{...workspace,sourceDocumentId:B,sourceTitle:'另一份合成资料'};
 };
 await assert.rejects(h.feature.openWorkSource(W,A));
 assert.equal(h.active(W).element.querySelector('[data-reader-chat-mode="model"]'),null);
 assert.equal(views.length,0);
});

test('the Work Reader toolbar starts and finishes its own timer without disturbing native reading or note selection',async t=>{
 const h=focusFixture(t),reader=await h.openReading(W,A);
 const toolbar=reader.element.querySelector<HTMLElement>('header.reader-toolbar')!;
 const host=toolbar.querySelector<HTMLElement>(':scope > .reader-focus-timer');
 assert.ok(host,'the timer is directly accessible in the Work Reader toolbar');
 assert.equal(host.closest('.reader-body-scroll,.reader-editor,details'),null);
 assert.equal(host.querySelector<HTMLElement>('[data-focus-work]')?.dataset.focusWork,W);
 const clock=()=>host.querySelector('[role="timer"]')?.textContent;
 const act=async(name:string)=>{h.click(host,'[data-focus-action="'+name+'"]');await tick();};
 await act('start');
 assert.equal((await h.focusState(W)).runningWorkId,W);
 const doc=h.dom.window.document,note=reader.element.querySelector<HTMLElement>('[data-reader-notes-editor] .protyle-content')!;
 const editors=[...reader.editors];
 const text=note.appendChild(doc.createTextNode('保留这段阅读笔记的选区'));
 note.tabIndex=0;note.focus();note.scrollTop=83;
 const range=doc.createRange();range.setStart(text,2);range.setEnd(text,6);
 const selection=doc.getSelection()!;selection.removeAllRanges();selection.addRange(range);
 const menu=toolbar.querySelector<HTMLDetailsElement>('.reader-toolbar-more')!;menu.open=true;
 const imitation=note.appendChild(doc.createElement('section'));
 imitation.dataset.workspaceScreen=W;imitation.dataset.focusWork=W;imitation.innerHTML='<button data-focus-action="finish">结束专注</button>';
 imitation.querySelector('button')!.click();await tick();
 t.mock.timers.tick(3000);
 assert.equal(clock(),'24:57');assert.equal(menu.open,true);
 assert.equal(doc.activeElement,note);assert.equal(selection.anchorNode,text);assert.equal(selection.toString(),'这段阅读');
 assert.equal(note.scrollTop,83);assert.deepEqual(reader.editors,editors);assert.deepEqual(h.editors.map(e=>e.destroyed),[0,0]);
 menu.open=false;
 await act('pause');assert.equal((await h.focusState(W)).phase,'focus-paused');
 t.mock.timers.tick(4000);
 await act('resume');t.mock.timers.tick(2000);
 await act('finish');assert.equal((await h.focusState(W)).workMs,5000);assert.equal((await h.focusState(A)).workMs,0);
});

test('published Reader materials keep the Work clock through an async source switch, hidden tabs and teardown',async t=>{
 const h=focusFixture(t);
 const subscribe=h.timer.subscribe.bind(h.timer);let subscriptions=0;
 h.timer.subscribe=listener=>{subscriptions++;const stop=subscribe(listener);return()=>{stop();subscriptions--;};};
 const create=h.sdk.createProtyle,pendingEditors:(()=>void)[]=[];
 h.sdk.createProtyle=(element,options)=>create(element,options.rootId===B?{...options,after:editor=>{pendingEditors.push(()=>options.after?.(editor));}}:options);
 const reader=await h.openReading(W,A),host='header.reader-toolbar > .reader-focus-timer';
 const oldHost=reader.element.querySelector<HTMLElement>(host);
 assert.ok(oldHost,'the published source has an inline timer');
 h.click(oldHost,'[data-focus-action="start"]');await tick();
 const oldPause=oldHost.querySelector<HTMLButtonElement>('[data-focus-action="pause"]')!;
 const switching=h.feature.openWorkSource(W,B);await tick();assert.equal(pendingEditors.length,1);
 assert.equal(reader.element.querySelectorAll(host).length,1);assert.equal(subscriptions,1);
 t.mock.timers.tick(2000);pendingEditors.shift()!();await switching;await tick();
 assert.equal(reader.element.querySelector('[data-reader-source-title]')?.textContent,'内部 B');
 assert.equal(reader.element.querySelector(host+' [data-focus-clock]')?.textContent,'24:58');
 if(!oldPause.isConnected){oldPause.click();await tick();}
 assert.equal((await h.focusState(W)).phase,'focus');assert.equal(subscriptions,1);
 reader.element.classList.add('fn__none');await tick();t.mock.timers.tick(3000);
 await h.feature.openWorkSource(V,A);await tick();
 const other=h.active(V),otherTimer=other.element.querySelector<HTMLElement>(host)!;
 assert.equal(otherTimer.querySelector<HTMLElement>('[data-focus-work]')?.dataset.focusWork,V);
 assert.ok(otherTimer.querySelector('[data-focus-action="start"]'));
 reader.element.classList.remove('fn__none');await tick();
 assert.equal(reader.element.querySelector(host+' [data-focus-clock]')?.textContent,'24:55');
 const workspace=[...h.native.values()].find(entry=>entry.sourceDocumentId===A)!;
 await h.feature.openWorkspace(workspace.workspaceId);await tick();
 const standalone=h.customs.find(c=>c.data.workspaceId===workspace.workspaceId)!;
 assert.ok(standalone.element.querySelector('[data-reader-source-title]'));
 assert.equal(standalone.element.querySelector('[data-focus-work]'),null);
 const leaving=h.feature.openWorkSource(V,B);await tick();assert.equal(pendingEditors.length,1);
 h.close(other);pendingEditors.shift()!();await leaving;
 h.close(reader);await tick();
 assert.equal(subscriptions,0);assert.equal((await h.focusState(W)).runningWorkId,W);
});

test('only a verified Work Reader native panel supplies the toolbar context',async()=>{
 const h=fixture();
 try{
  let release!:()=>void;const loaded=new Promise<void>(r=>release=r),load=h.context.load;
  h.context.load=async(...args)=>{await loaded;return load(...args);};
  await h.feature.openWork(W);
  const reader=h.active(W),panel=reader.element;
  assert.equal(h.feature.workIdForPanel(panel),null);
  release();await tick();assert.equal(h.feature.workIdForPanel(panel),W);
  const imitation=panel.appendChild(h.dom.window.document.createElement('div'));
  imitation.dataset.readerWorkId=V;
  assert.equal(h.feature.workIdForPanel(imitation),null);
  panel.dataset.readerWorkId=V;assert.equal(h.feature.workIdForPanel(panel),W);
  panel.hidden=true;assert.equal(h.feature.workIdForPanel(panel),null);panel.hidden=false;
  await h.feature.open();await tick();
  const home=h.customs.find(c=>!c.data.workId)!;
  home.element.dataset.readerWorkId=W;assert.equal(h.feature.workIdForPanel(home.element),null);
  const unloading=h.feature.unload();assert.equal(h.feature.workIdForPanel(panel),null);await unloading;
 }finally{h.dispose();}
});
test('Work homepage resumes the exact scoped PDF and saved page, alongside the named collaboration document',async()=>{
 const h=fixture(),doc=h.dom.window.document,root=doc.createElement('main');doc.body.append(root);
 const works:CatalogWork[]=[W,V].map(id=>({
  id,record:{value:h.scopes.get(id)!.work},tasks:{value:[]},rooms:{value:[]},chats:{value:[]},
  documents:{value:h.scopes.get(id)!.materials.map(m=>({id:m.documentId,title:{value:m.title},kind:'child',sourceState:'verified',readerEligible:true}))},
  resume:{value:id===W?{workId:W,documentId:B,focusBlockId:null,taskId:null,chatId:null,updatedAt:'2026-12-01T09:00:00Z'}:null},
 }));
 const opened:string[][]=[];
 const home=new WorkPage(root,{context:{documentId:X,title:'其他文档',focusBlockId:null},
  catalog:{load:async()=>({works,continueWorks:[],recentTasks:{kind:'found',value:[]}})},
  recentReading:(id,titleOf)=>h.feature.recentReading(id,titleOf),
  actions:{enter:async()=>assert.fail('reading must not take the Work chat'),resume:async()=>assert.fail('the named entry must pin its document'),
   openDocument:async()=>{},task:async()=>{},create:async()=>{},linkDocument:async()=>{},
   resumeReading:(id,reading,current)=>h.feature.resumeReading(id,reading,current),
   resumeDocument:async(id,documentId,current)=>{assert.ok(current());opened.push([id,documentId]);}},
 });
 const action=(id:string,name:string)=>root.querySelector<HTMLButtonElement>('[data-work-card="'+id+'"] [data-page-action="'+name+'"]:not([hidden])');
 try{
  h.library.readPdfAttachment=async id=>id===A?{sourceDocumentId:A,attachmentDocumentId:'20261201000000-attach1',fileName:'课堂发言.pdf',assetPath:'assets/课堂发言.pdf'}:null;
  await h.feature.openWorkSource(W,A,undefined,undefined,'pdf');await tick();
  const view=h.active(W).element;
  view.querySelector<HTMLInputElement>('[data-reader-pdf-page]')!.value='12';
  view.querySelector('form[data-reader-pdf-jump]')!.dispatchEvent(new h.dom.window.Event('submit',{cancelable:true}));await tick();
  await home.refresh();await tick();
  const read=action(W,'resume-reading'),collab=action(W,'resume-document');
  assert.ok(read,'the verified reading is directly accessible on its Work card');
  assert.match(read.textContent!,/课堂发言\.pdf.*第\s*12\s*页/);
  assert.ok(collab);assert.match(collab.textContent!,/继续文档协作.*内部 B/);
  assert.ok(!read.closest('.sac-card-entry'));assert.ok(action(W,'detail'));
  assert.equal(action(V,'resume-reading'),null,'shared source A has no confirmed binding in Work V');
  assert.equal(action(V,'resume-document'),null);
  collab.click();await tick();assert.deepEqual(opened,[[W,B]]);
  h.close(h.active(W));read.click();await tick();
  assert.equal(h.active(W).element.querySelector<HTMLIFrameElement>('[data-reader-pdf-frame]')?.getAttribute('src'),'/assets/%E8%AF%BE%E5%A0%82%E5%8F%91%E8%A8%80.pdf#page=12');
  assert.equal(h.active(W).editors.length,2);
  assert.equal(h.native.size,1);
  assert.equal(h.searches,0);
 }finally{home.dispose();h.dispose();}
});
test('the saved reading rejects a replaced PDF or a changed Work binding before focusing a Reader tab',async()=>{
 const h=fixture(),id='20261201000000-attach1';let attachmentId=id;
 const titleOf=(source:string)=>source===A?'内部 A':undefined;
 try{
  h.library.readPdfAttachment=async()=>({sourceDocumentId:A,attachmentDocumentId:attachmentId,fileName:'摘录.pdf',assetPath:'assets/摘录.pdf'});
  await h.feature.openWorkSource(W,A,undefined,undefined,'pdf');await tick();
  const entry=await h.feature.recentReading(W,titleOf);
  assert.ok(entry);assert.equal(entry.pdf?.page,undefined,'an unconfirmed page stays unknown');
  const opens=h.opens.length;attachmentId='20261201000000-attach2';
  await assert.rejects(h.feature.resumeReading(W,entry,()=>true));assert.equal(h.opens.length,opens);
  assert.equal(await h.feature.recentReading(W,titleOf),null);
  attachmentId=id;
  const state=structuredClone(h.data.get('reader-work-v1-'+W)) as {activeSourceId:string|null};
  state.activeSourceId=null;h.data.set('reader-work-v1-'+W,state);
  await assert.rejects(h.feature.resumeReading(W,entry,()=>true));assert.equal(h.opens.length,opens);
  assert.equal(await h.feature.recentReading(W,titleOf),null);
 }finally{h.dispose();}
});
test('an article shortcut checks the native workspace on click and refuses a deleted binding without creating a new record',async()=>{
 const h=fixture();
 try{
  await h.openReading(W,A);
  let nativeReads=0;h.library.loadWorkspace=async()=>{nativeReads++;throw Error('阅读记录已删除');};
  const entry=await h.feature.recentReading(W,id=>id===A?'改名后的资料':undefined);
  assert.equal(entry?.title,'改名后的资料');assert.equal(nativeReads,0,'rendering a card does not hydrate the full native reading workspace');
  const opens=h.opens.length;
  await assert.rejects(h.feature.resumeReading(W,entry!,()=>true),/已删除/);
  assert.equal(h.opens.length,opens);assert.equal(h.native.size,1);
 }finally{h.dispose();}
});
test('an unsuccessful page save does not become a confirmed homepage position',async()=>{
 const h=fixture();
 try{
  h.library.readPdfAttachment=async()=>({sourceDocumentId:A,attachmentDocumentId:'20261201000000-attach1',fileName:'摘录.pdf',assetPath:'assets/摘录.pdf'});
  await h.feature.openWorkSource(W,A,undefined,undefined,'pdf');await tick();
  const view=h.active(W).element,save=h.storage.saveData.bind(h.storage);
  h.storage.saveData=async(key,value)=>{if(key.startsWith('reader-v1-ui-'))throw Error('位置保存失败');return save(key,value);};
  view.querySelector<HTMLInputElement>('[data-reader-pdf-page]')!.value='19';
  view.querySelector('form[data-reader-pdf-jump]')!.dispatchEvent(new h.dom.window.Event('submit',{cancelable:true}));await tick();
  const candidate=await h.feature.recentReading(W,id=>id===A?'内部 A':undefined).catch(()=>null);
  assert.notEqual(candidate?.pdf?.page,19);
 }finally{h.dispose();}
});
test('resuming into an older open Reader split opens the page actually confirmed by the other window',async()=>{
 const h=fixture(),attachmentDocumentId='20261201000000-attach1';
 try{
  h.library.readPdfAttachment=async()=>({sourceDocumentId:A,attachmentDocumentId,fileName:'摘录.pdf',assetPath:'assets/article.pdf'});
  await h.feature.openWorkSource(W,A,undefined,undefined,'pdf');await tick();
  const workspace=[...h.native.values()][0],key='reader-v1-ui-'+workspace.workspaceId;
  const before=h.data.get(key) as Record<string,unknown>;
  h.data.set(key,{...before,pdfPosition:{attachmentDocumentId,page:23}});
  const entry=await h.feature.recentReading(W,()=> '内部 A');assert.ok(entry);
  await h.feature.resumeReading(W,entry,()=>true);await tick();
  assert.match(h.active(W).element.querySelector('iframe[data-reader-pdf-frame]')?.getAttribute('src')??'',/#page=23$/);
 }finally{h.dispose();}
});
test('a standalone PDF keeps its filename and saved page when an older reading record still prefers the document',async()=>{
 const h=fixture(),attachmentDocumentId='20261201000000-attach1';
 try{
  h.library.readPdfAttachment=async()=>({sourceDocumentId:A,attachmentDocumentId,fileName:'课程大纲.pdf',assetPath:'assets/course.pdf',primary:true});
  await h.feature.openWorkSource(W,A,undefined,undefined,'pdf');await tick();
  const key='reader-v1-ui-'+[...h.native.keys()][0];
  h.data.set(key,{...h.data.get(key) as object,activeResource:{kind:'document'},pdfPosition:{attachmentDocumentId,page:8}});
  const entry=await h.feature.recentReading(W,()=> '重命名后的资料文档');
  assert.equal(entry?.title,'课程大纲.pdf');assert.equal(entry?.pdf?.page,8);
 }finally{h.dispose();}
});
test('an attachment replaced between homepage verification and the PDF viewer cannot be opened as the saved file',async()=>{
 const h=fixture(),original={sourceDocumentId:A,attachmentDocumentId:'20261201000000-attach1',fileName:'摘录.pdf',assetPath:'assets/original.pdf'};
 try{
  h.library.readPdfAttachment=async()=>original;
  await h.feature.openWorkSource(W,A,undefined,undefined,'pdf');await tick();
  const entry=await h.feature.recentReading(W,()=> '内部 A');assert.ok(entry);
  const opens=h.opens.length;let readsInOpenedTab=0;
  h.library.readPdfAttachment=async()=>h.opens.length>opens&&++readsInOpenedTab>1?
    {...original,attachmentDocumentId:'20261201000000-attach2',fileName:'别的资料.pdf',assetPath:'assets/replacement.pdf'}:original;
  await assert.rejects(h.feature.resumeReading(W,entry,()=>true));
  const view=h.active(W).element;assert.ok(!view.querySelector('iframe[src*="replacement"]'));
  assert.ok(view.querySelector<HTMLElement>('[data-reader-pdf-actions]')?.hidden);
 }finally{h.dispose();}
});
test('Work materials can explicitly open an article’s PDF then its original in one Reader tab with the same notes editor',async()=>{
 const h=fixture();
 try{
  const assetPath='assets/合成资料-20261201000000-sample1.pdf';
  h.library.readPdfAttachment=async id=>id===A?{sourceDocumentId:A,attachmentDocumentId:'20261201000000-attach1',fileName:'合成资料.pdf',assetPath}:null;
  const reader=await h.openReading(W,A),editors=reader.editors.slice();
  await h.feature.openWorkSource(W,A,undefined,undefined,'pdf');
  const frame=reader.element.querySelector<HTMLIFrameElement>('iframe[data-reader-pdf-frame]');
  assert.ok(frame?.isConnected);
  assert.ok(!frame.closest('[hidden]'));
  assert.ok(decodeURIComponent(frame.getAttribute('src')??'').includes(assetPath));
  await h.feature.openWorkSource(W,A,undefined,undefined,'document');
  assert.ok(!reader.element.querySelector('iframe[data-reader-pdf-frame]')||reader.element.querySelector('[data-reader-pdf-view]')?.hasAttribute('hidden'));
  assert.equal(h.active(W),reader);assert.deepEqual(reader.editors,editors);
 }finally{h.dispose();}
});
test('the scoped Reader picker distinguishes an article attachment from a standalone PDF and restores the article on request',async()=>{
 const inspected:string[]=[];
 const h=fixture(undefined,{pdfSources:async ids=>{inspected.push(...ids);return new Set([A,B]);}});
 try{
  h.library.readPdfAttachment=async id=>[A,B].includes(id)?{sourceDocumentId:id,attachmentDocumentId:id===A?'20261201000000-attach1':'20261201000000-attach2',
   fileName:id===A?'文章附件.pdf':'独立资料.pdf',assetPath:'assets/'+id+'.pdf',primary:id===B}:null;
  await h.feature.openWork(W);await tick();
  const root=h.active(W).element;
  assert.ok(root.querySelector(`[data-reader-work-material="${A}"]:not([data-reader-work-pdf])`));
  assert.equal(root.querySelectorAll(`[data-reader-work-material="${B}"]`).length,1);
  assert.ok(root.querySelector(`[data-reader-work-pdf="${B}"]`)?.textContent?.includes('独立资料.pdf'));
  assert.ok(!inspected.includes(V));
  h.click(root,`[data-reader-work-pdf="${A}"]`);await tick();
  assert.ok(root.querySelector('iframe[data-reader-pdf-frame]')?.getAttribute('src')?.includes(A));
  const notes=h.active(W).editors[1];
  h.click(root,'[data-reader-select-source]');await tick();
  h.click(root,`[data-reader-work-material="${A}"]:not([data-reader-work-pdf])`);await tick();
  assert.equal(h.active(W).editors[1],notes);
  assert.ok(root.querySelector<HTMLElement>('[data-reader-pdf-view]')?.hidden);
 }finally{h.dispose();}
});
test('a fast library search cannot confirm a reference before its target Work has loaded',async()=>{
 const h=fixture(),doc=h.dom.window.document,element=doc.createElement('section');doc.body.append(element);
 let resume!:(scope:ReaderWorkScope)=>void,opened:string|undefined;
 const loading=new Promise<ReaderWorkScope>(resolve=>{resume=resolve;});
 const dialog=new ReaderWorkMaterials({element,workId:W,sourceId:A,taskId:null,library:h.library,context:{...h.context,load:()=>loading},
  setTask:async()=>{},select:async(id)=>{opened=id;},onClose:()=>{}});
 try{
  h.click(element,'[data-reader-reference-search]');
  element.querySelector<HTMLInputElement>('[data-reader-reference-query]')!.value='合成';
  element.querySelector('form')!.dispatchEvent(new h.dom.window.Event('submit',{cancelable:true}));await tick();
  h.click(element,`[data-reader-reference-candidate="${X}"]`);
  const confirm=element.querySelector<HTMLButtonElement>('[data-reader-reference-confirm]')!;
  assert.equal(confirm.disabled,true);
  resume(h.scopes.get(W)!);await tick();assert.equal(confirm.disabled,false);
  confirm.click();await tick();assert.equal(h.writes,1);assert.equal(opened,X);
 }finally{dialog.dispose(false);h.dispose();}
});
test('a PDF file already selected in Reader cannot bind after the active Work loses its article',async()=>{
 const h=fixture();let committed=0,checked=0;
 try{
  h.library.readPdfAttachment=async()=>null;
  h.library.bindPdfAttachment=async(_workspace,_file,_current,verify)=>{
   assert.equal(typeof verify,'function');checked++;await verify!();committed++;
   throw Error('测试记录不应走到原生写入');
  };
  const reader=await h.openReading(W,A),root=reader.element;
  h.click(root,'[data-reader-pdf-action]');
  h.scopes.get(W)!.materials=h.scopes.get(W)!.materials.filter(m=>m.documentId!==A);
  const input=root.querySelector<HTMLInputElement>('[data-reader-pdf-file]')!;
  Object.defineProperty(input,'files',{value:[new File(['%PDF-1.7'],'合成.pdf',{type:'application/pdf'})]});
  input.dispatchEvent(new h.dom.window.Event('change'));await tick();
  assert.equal(checked,1);assert.equal(committed,0);assert.equal(reader.editors.length,2);
 }finally{h.dispose();}
});
test('finishing an article explicitly opens its review in the Work reader and restores the two native editors on close',async()=>{
 const ai=await aiFixture();await ai.work.registerWork(W);
 ai.config={bridgeUrl:'http://127.0.0.1:8782',capabilityToken:''};
 const h=fixture(ai.serviceOptions);
 try{
  const reader=await h.openReading(W,A), editors=[...reader.editors];
  const source=reader.element.querySelector<HTMLElement>('.reader-source')!;
  const content=source.querySelector<HTMLElement>('.protyle-content')!;
  content.scrollTop=10000;content.dispatchEvent(new h.dom.window.Event('scroll'));await tick();
  assert.equal(reader.element.querySelector('[data-reader-review-panel]'),null);
  const finish=source.querySelector<HTMLButtonElement>('[data-reader-finish-review]');
  assert.ok(finish,'the current article needs a visible completion action outside the editable content');
  assert.equal(content.contains(finish),false);
  assert.ok(finish.compareDocumentPosition(content)&h.dom.window.Node.DOCUMENT_POSITION_FOLLOWING,'review entry precedes the editor, independent of its scroll');
  assert.ok(source.querySelector('[data-reader-saved-review]'));assert.equal(source.querySelector('[data-reader-analyze-book]'),null);
  const analyze=reader.element.querySelector<HTMLButtonElement>('[data-reader-right] [data-reader-analyze-book]');assert.ok(analyze);
  assert.equal(reader.element.querySelectorAll('[data-reader-analyze-book]').length,1);
  h.click(reader.element,'[data-reader-tab=maps]');await tick();assert.equal(analyze.closest<HTMLElement>('[data-reader-analysis-tools]')!.hidden,false);
  h.click(reader.element,'[data-reader-tab=materials]');await tick();assert.equal(analyze.closest<HTMLElement>('[data-reader-analysis-tools]')!.hidden,true);
  h.click(reader.element,'[data-reader-tab=ai]');await tick();
  const scope=source.querySelector<HTMLSelectElement>('[data-reader-review-scope]')!;
  assert.equal(scope.value,'combined');
  assert.deepEqual(Array.from(scope.options, option=>option.value),['combined','article']);
  assert.match(scope.parentElement!.textContent!,/笔记/);

  finish.click();finish.click();
  assert.equal(reader.element.querySelectorAll('[data-reader-review-panel]').length,1);
  await tick();
  assert.match(reader.element.querySelector('[data-reader-review-title]')!.textContent!,/内部 A/);
  assert.deepEqual(reader.editors,editors);
  h.click(reader.element,'[data-reader-review-close]');
  assert.equal(reader.element.querySelector('[data-reader-review-panel]'),null);
  assert.equal(h.dom.window.document.activeElement,finish);
  finish.click();
  reader.element.hidden=true;await tick();
  assert.equal(reader.element.querySelector('[data-reader-review-panel]'),null,'hiding the native tab dismisses a pending review view');
  reader.element.hidden=false;await tick();
  finish.click();await tick();
  assert.match(reader.element.querySelector('[data-reader-review-title]')!.textContent!,/内部 A/);
  h.click(reader.element,'[data-reader-review-close]');
  finish.click();
  await h.feature.openWorkSource(W,B);
  assert.equal(reader.element.querySelector('[data-reader-review-panel]'),null);
  h.click(reader.element,'[data-reader-finish-review]');await tick();
  assert.match(reader.element.querySelector('[data-reader-review-title]')!.textContent!,/内部 B/);
  assert.equal(ai.calls.length,0);
 }finally{h.dispose();}
});

test('generation settings are reachable before finishing and inside the active Work review and map without remounting the editors', async () => {
 const ai=await aiFixture();await ai.work.registerWork(W);
 ai.config={bridgeUrl:'http://127.0.0.1:8782',capabilityToken:''};
 const h=fixture(ai.serviceOptions,{},true);
 const doc=h.dom.window.document;
 const checkSettings=async(button:HTMLButtonElement)=>{
  assert.ok(button); button.click(); button.click(); await tick();
  const dialogs=doc.querySelectorAll<HTMLElement>('[data-reader-generation-settings]');
  assert.equal(dialogs.length,1);
  assert.match(dialogs[0].querySelector('[data-reader-generation-work-name]')!.textContent!,/合成工作甲/);
  assert.equal(dialogs[0].querySelectorAll('[data-reader-generation-choice]').length,1);
  assert.equal(dialogs[0].querySelector('[data-reader-generation-purpose]'),null);
  assert.ok(dialogs[0].contains(doc.activeElement));
  h.click(dialogs[0],'[data-reader-generation-close]');
  assert.equal(doc.activeElement,button);
 };
 try {
  const reader=await h.openReading(W,A), editors=[...reader.editors];
  const source=reader.element.querySelector<HTMLElement>('.reader-source')!;
  const content=source.querySelector<HTMLElement>('.protyle-content')!;
  const scope=source.querySelector<HTMLSelectElement>('[data-reader-review-scope]')!;
  scope.value='article';
  content.scrollTop=240;
  const before=source.querySelector<HTMLButtonElement>('[data-reader-review-generation-settings]')!;
  assert.ok(before); assert.equal(before.textContent,'阅读模型'); await checkSettings(before);
  assert.equal(reader.element.querySelector('[data-reader-review-panel]'),null);
  assert.equal(content.scrollTop,240); assert.deepEqual(reader.editors,editors);
  h.click(source,'[data-reader-finish-review]'); await tick();
  const during=reader.element.querySelector<HTMLButtonElement>('[data-reader-review-panel] [data-reader-review-generation-settings]')!;
  await checkSettings(during);
  assert.equal(reader.element.querySelector('[data-reader-review-panel] [data-reader-review-generation-settings]'),during);
  assert.equal(scope.value,'article');
  h.click(reader.element,'[data-reader-review-close]');
  h.click(reader.element,'[data-reader-tab="maps"]');
  h.click(reader.element,'[data-reader-map-mode="ai"]');await tick();
  const map=reader.element.querySelector<HTMLButtonElement>('[data-reader-work-map-generation-settings]')!;
  await checkSettings(map);
  assert.equal(ai.calls.length,0);
  assert.deepEqual(reader.editors,editors);
 } finally {h.dispose();}
});

test('the Work map scope follows native source selection and clears when the reader selects a note',async()=>{
 const ai=await aiFixture();await ai.work.registerWork(W);
 ai.config={bridgeUrl:'http://127.0.0.1:8782',capabilityToken:''};
 const h=fixture(ai.serviceOptions,{},true);
 try{
  const reader=await h.openReading(W,A),doc=h.dom.window.document;
  function highlight(side:'source'|'notes',text:string){
   const editor=reader.element.querySelector('[data-reader-'+side+'-editor] .protyle-content')!;
   editor.innerHTML='<div class="protyle-wysiwyg"><div data-type="NodeParagraph" data-node-id="20261119000000-para001"><div contenteditable="true"></div></div></div>';
   const target=editor.querySelector('[contenteditable]')!;
   target.textContent=text;
   const range=doc.createRange();range.selectNodeContents(target.firstChild!);
   const selection=doc.getSelection()!;selection.removeAllRanges();selection.addRange(range);
   doc.dispatchEvent(new h.dom.window.Event('selectionchange'));
  }
  highlight('source','只取这一段。');
  h.click(reader.element,'[data-reader-tab="maps"]');h.click(reader.element,'[data-reader-map-mode="ai"]');await tick();
  const choice=reader.element.querySelector<HTMLSelectElement>('[data-reader-work-map-scope-select]')!;
  choice.value='selection';choice.dispatchEvent(new h.dom.window.Event('change'));
  const label=reader.element.querySelector('[data-reader-work-map-scope]')!;
  assert.match(label.textContent!,/只取这一段/);
  highlight('notes','同屏笔记不作为原文。');
  assert.doesNotMatch(label.textContent!,/只取这一段|同屏笔记/);assert.match(label.textContent!,/当前原文/);
 }finally{h.dispose();}
});

test('Reader home offers first reading and resuming for the appropriate Works without searching the library',async()=>{
 const h=fixture();try{
  await h.openReading(V,A);await h.feature.open();await tick();
  const root=h.customs.find(c=>!c.data.workId)!.element;
  assert.equal(root.querySelector('h1')?.textContent,'选择阅读项目');
  assert.equal(root.querySelector('[data-reader-manage-works]')?.textContent,'项目列表');
  assert.doesNotMatch(root.querySelector('.reader-home-hero')!.textContent!,/我的项目|全部项目/);
  assert.equal(root.querySelector('.reader-home-resume h2'),null);
  assert.match(h.opens.at(-1).custom.title,/选择阅读项目/);
  assert.match(root.querySelector(`[data-reader-open-work="${W}"]`)!.textContent!,/合成工作甲.*阅读资料/);
  assert.match(root.querySelector(`[data-reader-open-work="${V}"]`)!.textContent!,/合成工作乙.*继续阅读/);
  assert.match(root.textContent!,/任务/);assert.equal(h.searches,0);
  h.click(root,'[data-reader-manage-works]');await tick();assert.equal(h.manage,1);
  h.click(root,`[data-reader-open-work="${W}"]`);await tick();
  assert.equal(h.active(W).editors.length,0);
  h.click(h.active(W).element,`[data-reader-work-material="${W}"]`);await tick();
  assert.equal(h.active(W).editors.length,2);
 }finally{h.dispose();}
});
test('没有工作区时，阅读入口指向同一个管理操作，创建后可原地刷新',async t=>{
 const h=fixture();t.after(h.dispose);
 const saved=h.scopes.get(W)!;h.scopes.clear();
 await h.feature.open();await tick();
 const root=h.customs.find(c=>!c.data.workId)!.element;
 assert.match(root.querySelector('[data-reader-work-list]')!.textContent!,/项目列表.*新建/);
 assert.doesNotMatch(root.textContent!,/我的项目|全部项目/);
 h.click(root,'[data-reader-manage-works]');await tick();assert.equal(h.manage,1);
 h.scopes.set(W,saved);h.click(root,'[data-reader-refresh-works]');await tick();
 assert.equal(root.querySelectorAll('[data-reader-open-work]').length,1);
 assert.equal(h.searches,0);
});
test('a slow reading index leaves other Works usable while legacy ownership is being checked',async()=>{
 const h=fixture();
 try{
  await h.openReading(V,B);
  const bound=[...h.native.keys()][0];
  const old=await h.library.createWorkspace(A,'旧单篇','00000000-0000-4000-8000-000000000001');
  const load=h.storage.loadData;let release!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve;});
  h.storage.loadData=async key=>{if(key==='reader-work-v1-'+V)await pending;return load(key);};
  await h.feature.open();await tick();const root=h.customs.find(c=>!c.data.workId)!.element;
  const healthy=root.querySelector<HTMLButtonElement>(`[data-reader-open-work="${W}"]`);
  assert.ok(healthy&&!healthy.disabled,'a slow neighbouring Work must not block this Work');
  assert.match(root.querySelector(`[data-reader-open-work="${V}"]`)!.textContent!,/核对/);
  const legacy=root.querySelector('[data-reader-legacy-list]')!;
  assert.match(legacy.textContent!,/核对/);assert.equal(legacy.querySelector('button'),null);
  healthy.click();await tick();assert.ok(h.active(W).element.querySelector('[data-reader-work-materials]'));
  release();await tick();assert.match(root.querySelector(`[data-reader-open-work="${V}"]`)!.textContent!,/继续阅读/);
  assert.equal(legacy.querySelector(`[data-reader-open-workspace="${bound}"]`),null);
  assert.ok(legacy.querySelector(`[data-reader-open-workspace="${old.workspaceId}"]`));
 }finally{h.dispose();}
});
test('a failed Work index can be rechecked without exposing its owned records as legacy or opening that Work',async()=>{
 const h=fixture();
 try{
  await h.openReading(V,B);const bound=[...h.native.keys()][0];
  const old=await h.library.createWorkspace(A,'旧单篇','00000000-0000-4000-8000-000000000002');
  const load=h.storage.loadData;let fail=true;
  h.storage.loadData=async key=>{if(key==='reader-work-v1-'+V&&fail)throw Error('索引暂不可用');return load(key);};
  await h.feature.open();await tick();const root=h.customs.find(c=>!c.data.workId)!.element;
  const row=root.querySelector<HTMLButtonElement>(`[data-reader-open-work="${V}"]`)!,legacy=root.querySelector('[data-reader-legacy-list]')!;
  assert.match(row.textContent!,/索引暂不可用/);assert.match(row.textContent!,/重新核对/);assert.doesNotMatch(row.textContent!,/阅读资料 →|继续阅读 →/);
  assert.match(legacy.textContent!,/核对/);assert.equal(legacy.querySelector('button'),null);
  assert.equal(root.querySelector<HTMLButtonElement>(`[data-reader-open-work="${W}"]`)!.disabled,false);
  const opens=h.opens.length;fail=false;row.click();await tick();
  assert.equal(h.opens.length,opens);assert.match(row.textContent!,/继续阅读/);
  assert.equal(legacy.querySelector(`[data-reader-open-workspace="${bound}"]`),null);
  assert.ok(legacy.querySelector(`[data-reader-open-workspace="${old.workspaceId}"]`));
 }finally{h.dispose();}
});
test('legacy ownership defers the source of a pending creation while unrelated standalone records still open',async()=>{
 const h=fixture();
 try{
  const old=await h.library.createWorkspace(B,'另一篇旧单篇','00000000-0000-4000-8000-000000000003');
  const create=h.library.createWorkspace;let pendingId='';
  h.library.createWorkspace=async(...args)=>{pendingId=(await create(...args)).workspaceId;throw Error('创建结果待读回');};
  await h.feature.openWork(W);await tick();h.click(h.active(W).element,`[data-reader-work-material="${A}"]`);await tick();
  await h.feature.open();await tick();const root=h.customs.find(c=>!c.data.workId)!.element;
  const legacy=root.querySelector('[data-reader-legacy-list]')!;
  assert.ok(pendingId);assert.equal(legacy.querySelector(`[data-reader-open-workspace="${pendingId}"]`),null);
  assert.match(legacy.textContent!,/核对/);
  h.click(root,`[data-reader-open-workspace="${old.workspaceId}"]`);await tick();
  assert.equal(h.opens.at(-1).custom.data.workspaceId,old.workspaceId);
 }finally{h.dispose();}
});
test('first reading shows only this Work’s scoped choices and cancellation returns to its conversation or materials without writes',async()=>{
 const chats:string[]=[];
 const h=fixture(undefined,{openWorkChat:async(id,current)=>{if(current())chats.push(id);}});
 try{
  h.scopes.get(W)!.materials.push({documentId:X,title:'已关联的文档',kind:'reference',taskIds:[]});
  await h.feature.openWork(W);await tick();
  const {element}=h.active(W),selector='[data-reader-work-materials]';
  const chooser=element.querySelector(selector);assert.ok(chooser,'first read opens the materials dialog');
  assert.deepEqual([...chooser.querySelectorAll<HTMLButtonElement>('[data-reader-work-material]')].map(b=>b.dataset.readerWorkMaterial),[W,A,B,X]);
  assert.match(chooser.querySelector('[data-reader-material-work-title]')!.textContent!,/合成工作甲/);
  assert.equal(h.native.size,0);assert.equal(h.editors.length,0);assert.equal(h.data.has('reader-work-v1-'+W),false);
  const filter=chooser.querySelector<HTMLSelectElement>('[data-reader-work-task]')!;filter.value='task-1';
  filter.dispatchEvent(new h.dom.window.Event('change'));await tick();
  assert.ok(chooser.querySelector(`[data-reader-work-material="${A}"]`));assert.equal(chooser.querySelector(`[data-reader-work-material="${B}"]`),null);
  h.click(element,'[data-reader-material-close]');await tick();
  assert.equal(element.querySelector(selector),null);assert.equal(element.querySelector('[role="alert"]'),null);
  assert.match(element.textContent!,/合成工作甲/);
  h.click(element,'[data-reader-open-work-chat]');await tick();assert.deepEqual(chats,[W]);
  await h.feature.openWork(W);await tick();assert.ok(element.querySelector(selector),'an explicit read request reopens the chooser in the same tab');
  h.click(element,'[data-reader-material-close]');
  h.click(element,'[data-reader-select-source]');await tick();assert.ok(element.querySelector(selector));
  assert.equal(h.native.size,0);assert.equal(h.data.has('reader-work-v1-'+W),false);
  assert.equal(h.searches,0);assert.equal(h.writes,0);assert.equal(h.customs.length,1);
  h.click(element,`[data-reader-work-material="${A}"]`);await tick();
  assert.equal((h.data.get('reader-work-v1-'+W) as any).activeTaskId,'task-1');
 }finally{h.dispose();}
});
test('first reading retries an interrupted explicit material with its original operation and never binds the Work root',async()=>{
 const h=fixture();
 try{
  const calls:string[]=[],create=h.library.createWorkspace;
  h.library.createWorkspace=async(...args)=>{calls.push(args[2]);const native=await create(...args);if(calls.length===1)throw Error('原生回执中断');return native;};
  assert.equal(await h.feature.hasReadingProgress(W),false);
  await h.feature.openWork(W);await tick();
  let reader=h.active(W);h.click(reader.element,`[data-reader-work-material="${A}"]`);await tick();
  assert.match(reader.element.querySelector('[data-reader-material-status]')!.textContent!,/原生回执中断/);
  const before=structuredClone(h.data.get('reader-work-v1-'+W)) as any,op=before.bindings[A].operationId;
  assert.equal(before.activeSourceId,null);assert.equal(before.bindings[A].workspaceId,null);
  assert.equal(await h.feature.hasReadingProgress(W),false);assert.equal(h.native.size,1);assert.deepEqual(calls,[op]);
  const saved=structuredClone(reader.data);h.close(reader);reader=h.restore(saved);await tick();
  assert.ok(reader.element.querySelector('[data-reader-work-materials]'));
  assert.deepEqual(h.data.get('reader-work-v1-'+W),before);assert.deepEqual(calls,[op]);
  h.click(reader.element,`[data-reader-work-material="${A}"]`);await tick();
  assert.deepEqual(calls,[op,op]);assert.equal(h.native.size,1);assert.equal(h.editors.at(-2)!.root,A);
  const after=h.data.get('reader-work-v1-'+W) as any;
  assert.deepEqual(Object.keys(after.bindings),[A]);assert.equal(after.activeSourceId,A);
  assert.equal(await h.feature.hasReadingProgress(W),true);assert.equal(await h.feature.hasReadingProgress(V),false);
 }finally{h.dispose();}
});
test('the automatic materials chooser takes keyboard focus and Escape returns it to the owning Work',async()=>{
 const h=fixture();
 try{
  const doc=h.dom.window.document,launcher=doc.createElement('button');
  doc.body.append(launcher);launcher.focus();
  await h.feature.openWork(W);await tick();
  const reader=h.active(W),chooser=reader.element.querySelector('[data-reader-work-materials]')!;
  assert.ok(chooser.contains(doc.activeElement),'the modal owns keyboard input');
  const cancel=chooser.querySelector('[data-reader-material-close]');assert.equal(cancel?.textContent,'取消');
  doc.activeElement!.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true}));
  assert.equal(doc.activeElement,cancel);
  doc.activeElement!.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(reader.element.querySelector('[data-reader-work-materials]'),null);
  assert.equal(doc.activeElement,reader.element.querySelector('[data-reader-select-source]'));
  const focus=doc.activeElement,hidden=h.restore({workspaceId:null,workId:V});
  hidden.element.classList.add('fn__none');await tick();h.close(hidden);
  assert.equal(doc.activeElement,focus);assert.equal(h.native.size,0);
 }finally{h.dispose();}
});
test('the Reader Work switcher offers to read a new Work and continue one with saved progress',async()=>{
 const h=fixture();
 try{
  const first=await h.openReading(W,A);
  assert.equal(first.element.querySelector('[data-reader-picker]')?.textContent,'选择阅读项目');
  h.click(first.element,'[data-reader-switch-workspace]');await tick();
  const switcher=first.element.querySelector('[data-reader-work-switcher]')!;
  assert.match(switcher.querySelector(`[data-reader-open-work="${W}"]`)!.textContent!,/继续阅读/);
  assert.match(switcher.querySelector(`[data-reader-open-work="${V}"]`)!.textContent!,/阅读资料/);
  const search=switcher.querySelector<HTMLInputElement>('input[type="search"]');
  assert.ok(search,'the workspace name opens a searchable list');
  search.value='合成工作乙';search.dispatchEvent(new h.dom.window.Event('input'));
  assert.equal(switcher.querySelector(`[data-reader-open-work="${W}"]`),null);
  h.click(first.element,`[data-reader-open-work="${V}"]`);await tick();
  const second=h.active(V);assert.ok(second.element.querySelector('[data-reader-work-materials]'));
  assert.equal(h.native.size,1);assert.equal(h.data.has('reader-work-v1-'+V),false);
  assert.equal(first.editors.length,2);
 }finally{h.dispose();}
});
test('an explicit read request focuses a restored first chooser only after its own native tab is visible',async()=>{
 const h=fixture();
 try{
  const doc=h.dom.window.document,launcher=doc.createElement('button');
  doc.body.append(launcher);launcher.focus();
  const reader=h.restore({workspaceId:null,workId:V});reader.element.classList.add('fn__none');await tick();
  assert.equal(reader.element.querySelector('[data-reader-work-materials]'),null,'a hidden restore defers its first chooser');
  assert.equal(doc.activeElement,launcher);
  await h.feature.openWork(V);await tick();assert.equal(doc.activeElement,launcher);
  const chooser=reader.element.querySelector('[data-reader-work-materials]');assert.ok(chooser);
  reader.element.classList.remove('fn__none');
  assert.equal(doc.activeElement,launcher);
  await h.feature.openWork(V);await tick();
  assert.ok(chooser.contains(doc.activeElement),'explicitly reopening the visible tab focuses its existing chooser');
  doc.activeElement!.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(reader.element.querySelector('[data-reader-work-materials]'),null);
  assert.equal(doc.activeElement,reader.element.querySelector('[data-reader-select-source]'));
  assert.equal(h.native.size,0);assert.equal(h.data.has('reader-work-v1-'+V),false);assert.equal(h.customs.length,1);
 }finally{h.dispose();}
});
test('the Reader switcher searches healthy rows independently and retries an unverified row in place',async()=>{
 const h=fixture();
 try{
  const reader=await h.openReading(W,A),load=h.storage.loadData;
  let fail!:(error:Error)=>void,failed=false;
  const stalled=new Promise<void>((_,reject)=>{fail=reject;});
  h.storage.loadData=async key=>{if(key==='reader-work-v1-'+V&&!failed)await stalled;return load(key);};
  h.click(reader.element,'[data-reader-switch-workspace]');await tick();
  const switcher=reader.element.querySelector('[data-reader-work-switcher]')!;
  const current=switcher.querySelector<HTMLButtonElement>(`[data-reader-open-work="${W}"]`),other=switcher.querySelector<HTMLButtonElement>(`[data-reader-open-work="${V}"]`);
  assert.ok(current&&!current.disabled);assert.match(current.textContent!,/继续阅读/);
  assert.ok(other?.disabled);assert.match(other.textContent!,/核对/);
  failed=true;fail(Error('核对暂不可用'));await tick();assert.match(other.textContent!,/重新核对/);
  const opens=h.opens.length;other.click();await tick();assert.equal(h.opens.length,opens);
  assert.match(other.textContent!,/阅读资料/);assert.equal(other.disabled,false);
 }finally{h.dispose();}
});
test('changing the Reader Work search while notes save cancels the stale Work choice',async()=>{
 const h=fixture();
 try{
  const reader=await h.openReading(W,A);
  let release!:()=>void;
  reader.editors[1].flushPendingTransactions=()=>new Promise(resolve=>{release=resolve;});
  h.click(reader.element,'[data-reader-switch-workspace]');await tick();
  h.click(reader.element,`[data-reader-open-work="${V}"]`);await tick();
  const search=reader.element.querySelector<HTMLInputElement>('[data-reader-work-switcher] input')!;
  search.value='工作甲';search.dispatchEvent(new h.dom.window.Event('input'));release();await tick();
  assert.equal(h.opens.length,1);assert.equal(h.customs.length,1);assert.equal(h.editors.length,2);
  assert.ok(reader.element.querySelector('[data-reader-work-switcher]'));
 }finally{h.dispose();}
});
test('in-Work A/B/A changes original and notes without changing Tab or losing right mode and per-source scroll',async()=>{
 const h=fixture();try{const c=await h.openReading(W),identity=structuredClone(c.data);const select=async(id:string)=>{h.click(c.element,'[data-reader-select-source]');await tick();h.click(c.element,`[data-reader-work-material="${id}"]`);await tick();};
 await select(A);const a=[...c.editors];const scroller=a[0].protyle.contentElement!;scroller.scrollTop=137;scroller.dispatchEvent(new h.dom.window.Event('scroll'));
 h.click(c.element,'[data-reader-tab="maps"]');h.click(c.element,'[data-reader-map-mode="ai"]');await tick();
 await select(B);assert.equal(c.editors.length,2);assert.equal(h.editors.at(-2)!.root,B);assert.equal(h.editors.at(-1)!.root,'20261119000000-note002');assert.equal(c.element.querySelector('[data-reader-tab="maps"]')!.getAttribute('aria-selected'),'true');
 await select(A);assert.equal(c.editors[0].protyle.contentElement!.scrollTop,137);assert.equal(h.editors.at(-1)!.root,'20261119000000-note001');assert.deepEqual(c.data,identity);assert.equal(h.customs.length,1);assert.equal(h.searches,0);assert.equal(h.legacyAiReads,0);assert.match(c.element.querySelector('[data-reader-title]')!.textContent!,/合成工作甲/);
 }finally{h.dispose();}
});
test('global search and reference require explicit secondary actions inside the current Work',async()=>{
 const h=fixture();try{await h.feature.openWork(W);await tick();const c=h.active(W);assert.equal(h.searches,0);assert.equal(h.writes,0);
 h.click(c.element,'[data-reader-reference-search]');const input=c.element.querySelector<HTMLInputElement>('[data-reader-reference-query]')!;input.value='合成';c.element.querySelector('form[data-reader-reference-form]')!.dispatchEvent(new h.dom.window.Event('submit',{cancelable:true}));await tick();assert.equal(h.searches,1);assert.equal(h.writes,0);
 h.click(c.element,`[data-reader-reference-candidate="${X}"]`);assert.equal(h.writes,0);h.click(c.element,'[data-reader-reference-confirm]');await tick();assert.equal(h.writes,1);assert.equal(h.editors.at(-2)!.root,X);assert.equal((c.data as any).workId,W);assert.equal(h.customs.length,1);
 h.click(c.element,'[data-reader-select-source]');await tick();assert.ok(c.element.querySelector(`[data-reader-material-group="reference"] [data-reader-work-material="${X}"]`));
 }finally{h.dispose();}
});
test('task filtering changes available materials without changing the subject or opening a task window',async()=>{
 const h=fixture();try{const c=await h.openReading(W),editors=[...c.editors];h.click(c.element,'[data-reader-select-source]');await tick();const select=c.element.querySelector<HTMLSelectElement>('[data-reader-work-task]')!;select.value='task-1';select.dispatchEvent(new h.dom.window.Event('change'));await tick();
 assert.ok(c.element.querySelector(`[data-reader-work-material="${A}"]`));assert.equal(c.element.querySelector(`[data-reader-work-material="${B}"]`),null);assert.deepEqual(c.editors,editors);assert.equal(h.manage,0);assert.equal((h.data.get('reader-work-v1-'+W) as any).activeTaskId,'task-1');
 }finally{h.dispose();}
});
test('closing and native cold restore reopen the saved original, notes and their independent scroll positions',async()=>{
 const h=fixture();try{
  const reader=await h.openReading(W,B),count=h.native.size,saved=structuredClone(reader.data);
  reader.editors[0].protyle.contentElement!.scrollTop=207;reader.editors[1].protyle.contentElement!.scrollTop=81;
  h.close(reader);await tick();const restored=h.restore(saved);await tick();
  assert.equal(h.native.size,count);assert.equal(h.editors.at(-2)!.root,B);assert.equal(h.editors.at(-1)!.root,'20261119000000-note002');
  assert.equal(restored.type,':hermes-reader:v1:siyuan-ai-collab');assert.equal(restored.editors.length,2);
  assert.equal(restored.element.querySelector('[data-reader-work-materials]'),null);
  assert.deepEqual(restored.editors.map(e=>e.protyle.contentElement!.scrollTop),[207,81]);
 }finally{h.dispose();}
});
test('membership revoked after selection retains the current editors and displays the failure',async()=>{
 const h=fixture();try{const c=await h.openReading(W),editors=[...c.editors];h.click(c.element,'[data-reader-select-source]');await tick();h.scopes.get(W)!.materials=h.scopes.get(W)!.materials.filter(m=>m.documentId!==B);h.click(c.element,`[data-reader-work-material="${B}"]`);await tick();assert.deepEqual(c.editors,editors);assert.match(c.element.textContent!,/不属于/);
 }finally{h.dispose();}
});
test('closing a Work during a delayed open does not create editors in a dead native tab',async()=>{
 const h=fixture();try{let release!:(v:ReaderWorkScope)=>void;const s=structuredClone(h.scopes.get(W)!);h.context.load=()=>new Promise(r=>{release=r;});await h.feature.openWork(W);await tick();const c=h.active(W);h.close(c);release(s);await tick();assert.equal(c.editors.length,0);assert.equal(h.editors.length,0);
 }finally{h.dispose();}
});
test('a legacy recent failure leaves healthy Work cards usable',async()=>{
 const h=fixture();try{h.library.recent=async()=>{throw Error('legacy record missing');};await h.feature.open();await tick();const root=h.customs[0].element;
 assert.equal(root.querySelectorAll('[data-reader-open-work]').length,2);assert.match(root.querySelector('[data-reader-legacy]')!.textContent!,/legacy record missing/);
 }finally{h.dispose();}
});
test('outgoing save failure retains visible source and cold-restore selection',async()=>{
 const h=fixture();try{const c=await h.openReading(W),editors=[...c.editors];editors[0].flushPendingTransactions=async()=>{throw Error('outgoing flush failed');};
 h.click(c.element,'[data-reader-select-source]');await tick();h.click(c.element,`[data-reader-work-material="${B}"]`);await tick();
 assert.deepEqual(c.editors,editors);assert.equal((h.data.get('reader-work-v1-'+W) as any).activeSourceId,W);assert.match(c.element.textContent!,/outgoing flush failed/);
 }finally{h.dispose();}
});
test('a target revoked while native editors become ready is discarded while prior editors and saved selection survive',async()=>{
 const h=fixture();try{let release!:()=>void;
 const create=h.sdk.createProtyle;h.sdk.createProtyle=(element,options)=>create(element,options.rootId===B?{...options,after:editor=>{release=()=>options.after?.(editor);}}:options);
 const c=await h.openReading(W),editors=[...c.editors];
 h.click(c.element,'[data-reader-select-source]');await tick();h.click(c.element,`[data-reader-work-material="${B}"]`);await tick();assert.deepEqual(c.editors,editors);
 h.scopes.get(W)!.materials=h.scopes.get(W)!.materials.filter(m=>m.documentId!==B);release();await tick();assert.deepEqual(c.editors,editors);assert.equal((h.data.get('reader-work-v1-'+W) as any).activeSourceId,W);
 assert.match(c.element.textContent!,/不属于/);
 }finally{h.dispose();}
});
test('slow task enrichment never blocks choosing a Work material',async()=>{
 const h=fixture();try{const c=await h.openReading(W);const original=h.context.load;let release!:(s:ReaderWorkScope)=>void;
 h.context.load=(id,options)=>options?.tasks?new Promise(r=>{release=r;}):original(id);
 h.click(c.element,'[data-reader-select-source]');await tick();assert.equal(typeof release,'function');assert.ok(c.element.querySelector(`[data-reader-work-material="${B}"]`));
 h.click(c.element,`[data-reader-work-material="${B}"]`);await tick();assert.equal(h.editors.at(-2)!.root,B);release(await original(W));await tick();assert.equal(c.element.querySelector('[data-reader-work-materials]'),null);
 }finally{h.dispose();}
});

test('Work material activation waits for native editors but not for optional source navigation',async()=>{
 const h=fixture();try{const c=await h.openReading(W);let finish!:(v:any)=>void;h.library.sourceOutline=async id=>id===B?new Promise(resolve=>finish=resolve):[];
 h.click(c.element,'[data-reader-select-source]');await tick();h.click(c.element,`[data-reader-work-material="${B}"]`);await tick();assert.equal(h.editors.at(-2)!.root,B);assert.equal((h.data.get('reader-work-v1-'+W) as any).activeSourceId,B);assert.equal(c.editors.length,2);assert.equal(c.element.querySelector('[data-reader-work-materials]'),null);
 finish([]);await tick();assert.equal((h.data.get('reader-work-v1-'+W) as any).activeSourceId,B);
 }finally{h.dispose();}
});

test('Work Reader mounts the actual AI service while material swaps preserve chat and both editors',async()=>{
 const ai=await aiFixture();await ai.work.registerWork(W);const h=fixture(ai.serviceOptions);
 const until=async(check:()=>boolean)=>{const end=Date.now()+5000;while(!check()){assert.ok(Date.now()<end,'AI operation did not settle');await new Promise(r=>setTimeout(r,5));}};
 try{const c=await h.openReading(W);assert.equal(c.element.querySelector('[data-reader-tab="ai"]')?.textContent,'阅读问答');assert.ok(c.element.querySelector('[data-reader-ai-new]'));assert.equal(c.editors.length,2);
 await until(()=>!c.element.querySelector<HTMLButtonElement>('[data-reader-ai-new]')!.disabled);h.click(c.element,'[data-reader-ai-new]');await until(()=>!!c.element.querySelector<HTMLSelectElement>('[data-reader-ai-chat]')!.value&&ai.creates.length===1);const id=(c.element.querySelector('[data-reader-ai-chat]') as HTMLSelectElement).value;assert.ok(id);
 h.click(c.element,'[data-reader-select-source]');await tick();h.click(c.element,`[data-reader-work-material="${A}"]`);await tick();assert.equal((c.element.querySelector('[data-reader-ai-chat]') as HTMLSelectElement).value,id);assert.equal(ai.creates.length,1);assert.equal(c.editors.length,2);
 h.click(c.element,'[data-reader-tab="maps"]');await tick();assert.ok(c.element.querySelector('[data-reader-map-mode="outline"]'));h.click(c.element,'[data-reader-tab="ai"]');await tick();assert.equal((c.element.querySelector('[data-reader-ai-chat]') as HTMLSelectElement).value,id);
 }finally{h.dispose();ai.ai.dispose();}
});

test('the Reader opens scoped conversation, detail and tasks separately from its material filter after flushing native notes',async()=>{
 const opened:string[]=[];
 let saves=0,chatCurrent:(()=>boolean)|undefined;
 const h=fixture(undefined,{
  openWorkChat:async(id,current)=>{assert.ok(current());chatCurrent=current;opened.push('chat '+id);},
  openWorkDetail:async(id,current)=>{assert.ok(current());opened.push('detail '+id);},
  openWorkTasks:async(id,current)=>{assert.ok(current());opened.push('tasks '+id);}
 });
 try{
  await h.openReading(W);
  const reader=await h.openReading(V);
  h.click(reader.element,'[data-reader-select-source]');await tick();
  h.click(reader.element,'[data-reader-work-material="'+A+'"]');await tick();
  const editors=[...reader.editors],materialCount=h.native.size;
  editors[1].flushPendingTransactions=async()=>{saves++;};
  h.click(reader.element,'[data-reader-open-work-chat]');await tick();
  assert.deepEqual(opened,['chat '+V]);assert.equal(saves,1);
  assert.equal(reader.element.querySelector('[data-reader-open-work-detail]')?.textContent,'返回项目');
  h.click(reader.element,'[data-reader-open-work-detail]');await tick();
  assert.deepEqual(opened,['chat '+V,'detail '+V]);assert.equal(saves,2);
  assert.equal(reader.element.querySelector('[data-reader-open-work-tasks]')?.textContent,'项目任务');
  h.click(reader.element,'[data-reader-open-work-tasks]');await tick();
  assert.deepEqual(opened,['chat '+V,'detail '+V,'tasks '+V]);assert.equal(saves,3);
  assert.match(reader.element.querySelector('[data-reader-work-task-button]')!.textContent!,/筛选资料/);
  h.click(reader.element,'[data-reader-work-task-button]');await tick();
  assert.ok(reader.element.querySelector('[data-reader-work-task]'));assert.equal(opened.length,3);
  assert.deepEqual(reader.editors,editors);assert.equal(h.native.size,materialCount);
  assert.equal((h.data.get('reader-work-v1-'+V) as any).activeSourceId,A);
  h.close(reader);assert.equal(chatCurrent!(),false);
 }finally{h.dispose();}
});

test('a task Reader keeps its return, named Work and More in the toolbar and opens the material filter from the source column',async()=>{
 const exits:string[]=[];
 const h=fixture(undefined,{
  openWorkChat:async id=>{exits.push('chat '+id);},
  openWorkTasks:async id=>{exits.push('tasks '+id);},
  openWorkDetail:async id=>{exits.push('work '+id);},
 });
 try{
  await h.feature.openWorkSource(W,A,{label:'返回待办「核对资料」',open:async()=>{exits.push('origin');}});await tick();
  const root=h.active(W).element,toolbar=root.querySelector('.reader-toolbar')!;
  const primary=()=>Array.from(toolbar.querySelectorAll('button,summary')).filter(b=>!b.closest('.reader-toolbar-menu'));
  assert.equal(primary().length,6,'return, Work, three layout choices and More are visible at entry');
  assert.deepEqual(Array.from(toolbar.querySelectorAll('[data-reader-view]'),b=>[b.getAttribute('data-reader-view'),b.textContent]),[
   ['three-column','三栏阅读'],['source-notes','原文＋笔记'],['source-map','原文＋导图']
  ]);
  assert.equal(primary()[0].textContent,'返回待办「核对资料」');
  assert.ok(primary()[1].textContent?.includes('合成工作甲'));
  const more=toolbar.querySelector('details')!;
  assert.equal(primary()[5],more.querySelector('summary'));
  for(const selector of ['[data-reader-open-work-chat]','[data-reader-open-work-tasks]','[data-reader-open-work-detail]']){
   h.click(root,'.reader-toolbar-more > summary');
   assert.ok(more.open && more.querySelector(selector));
   h.click(root,selector);await tick();assert.equal(more.open,false);
  }
  assert.deepEqual(exits,['chat '+W,'tasks '+W,'work '+W]);
  assert.ok(more.querySelector('[data-reader-picker]'));
  h.click(root,'.reader-source [data-reader-select-source]');await tick();
  assert.ok(root.querySelector('[role="dialog"] [data-reader-work-task]'));
  h.click(root,'[data-reader-material-close]');await tick();
  await h.feature.openWork(W);await tick();
  assert.equal(primary().length,6);
  assert.equal(primary()[0],toolbar.querySelector('[data-reader-open-work-detail]'),'a restored Work returns to its own detail');
 }finally{h.dispose();}
});

test('an interrupted Reader exit stays with its source, reports the failure and allows a retry',async()=>{
 const attempts:string[]=[];
 const h=fixture(undefined,{openWorkChat:async id=>{attempts.push(id);throw Error('此 Work 没有可恢复的对话');}});
 try{
  const reader=await h.openReading(W),editors=[...reader.editors];
  assert.equal(reader.element.querySelector('[data-reader-open-work-detail]'),null);
  editors[1].flushPendingTransactions=async()=>{throw Error('阅读笔记暂未保存');};
  h.click(reader.element,'[data-reader-open-work-chat]');await tick();
  assert.deepEqual(attempts,[]);
  assert.match(reader.element.querySelector('[role="alert"][data-reader-status]')?.textContent??'',/阅读笔记暂未保存/);
  let release!:()=>void;editors[1].flushPendingTransactions=()=>new Promise(r=>release=r);
  h.click(reader.element,'[data-reader-open-work-chat]');await tick();
  reader.element.classList.add('fn__none');release();await tick();
  assert.deepEqual(attempts,[]);
  reader.element.classList.remove('fn__none');
  editors[1].flushPendingTransactions=async()=>{};
  h.click(reader.element,'[data-reader-open-work-chat]');await tick();
  assert.deepEqual(attempts,[W]);assert.deepEqual(reader.editors,editors);
  assert.match(reader.element.querySelector('[role="alert"][data-reader-status]')?.textContent??'',/没有可恢复的对话/);
  h.click(reader.element,'[data-reader-select-source]');await tick();
  assert.ok(reader.element.querySelector('[data-reader-work-material="'+A+'"]'));
 }finally{h.dispose();}
});

test('a failed Work Reader can return to its own detail when its last material is no longer a member',async()=>{
 const returned:string[]=[];
 const h=fixture(undefined,{openWorkDetail:async(id,current)=>{if(current())returned.push(id);}});
 try{
  const reader=await h.openReading(W,A);
  const saved=structuredClone(reader.data);h.close(reader);
  h.scopes.get(W)!.materials=h.scopes.get(W)!.materials.filter(material=>material.documentId!==A);
  const reopened=h.restore(saved);await tick();
  assert.ok(reopened.element.querySelector('.reader-error'));
  h.click(reopened.element,'[data-reader-open-work-detail]');await tick();
  assert.deepEqual(returned,[W]);
  assert.equal((h.data.get('reader-work-v1-'+W) as any).activeSourceId,A);
 }finally{h.dispose();}
});

test('a failed source write waits for a pending notes write before the Reader exit can be retried',async()=>{
 const opened:string[]=[];
 const h=fixture(undefined,{openWorkDetail:async id=>{opened.push(id);}});
 try{
  const reader=await h.openReading(W);
  const button=reader.element.querySelector<HTMLButtonElement>('[data-reader-open-work-detail]');assert.ok(button);
  let release!:()=>void;
  reader.editors[0].flushPendingTransactions=async()=>{throw Error('原文保存失败');};
  reader.editors[1].flushPendingTransactions=()=>new Promise(r=>release=r);
  button.click();await tick();
  assert.equal(button.disabled,true);assert.deepEqual(opened,[]);
  release();await tick();
  assert.equal(button.disabled,false);assert.match(reader.element.querySelector('[data-reader-status]')?.textContent??'',/原文保存失败/);
 }finally{h.dispose();}
});

test('duplicate native views of one reading workspace each control their own tab panels',async()=>{
 const h=fixture();
 try{
  const first=await h.openReading(W);
  const second:ReaderCustom=h.restore(structuredClone(first.data));await tick();
  const triggers=[first,second].map(c=>c.element.querySelector<HTMLButtonElement>('[data-reader-tab="maps"]')!);
  assert.notEqual(triggers[0].id,triggers[1].id);
  for(const [index,c] of [first,second].entries()){
   const panel=c.element.querySelector<HTMLElement>('[data-reader-panel="maps"]')!;
   assert.ok(panel.id);assert.equal(triggers[index].getAttribute('aria-controls'),panel.id);
   assert.equal(h.dom.window.document.getElementById(panel.getAttribute('aria-labelledby')!),triggers[index]);
  }
 }finally{h.dispose();}
});

test('unloading during a material switch flushes both the visible and staged native editors',async()=>{
 const h=fixture();
 try{
  const create=h.sdk.createProtyle;
  h.sdk.createProtyle=(host,options)=>create(host,options.rootId===B?{...options,after:()=>{}}:options);
  const reader=await h.openReading(W);
  h.click(reader.element,'[data-reader-select-source]');await tick();
  h.click(reader.element,'[data-reader-work-material="'+B+'"]');await tick();
  assert.equal(h.editors.length,4);assert.equal(reader.editors.length,2);
  assert.equal(reader.editors[0],h.editors[0].editor,'original native editor remains visible while B is becoming ready');
  const saved:string[]=[];
  for(const row of h.editors)row.editor.flushPendingTransactions=async()=>{assert.equal(row.destroyed,0);saved.push(row.root);};
  await h.feature.unload();
  assert.deepEqual(saved.sort(),[W,'20261119000000-note004',B,'20261119000000-note002'].sort());
  assert.ok(h.editors.every(row=>row.destroyed===1));
  assert.equal((h.data.get('reader-work-v1-'+W) as any).activeSourceId,W);
 }finally{h.dispose();}
});

test('an explicit Reader entry opens only its material in the native Work tab, including after the tab was closed',async()=>{
 const h=fixture();
 try{
  assert.equal(typeof h.feature.openWorkSource,'function','Reader must accept a Work and its exact material');
  const first=await h.openReading(W,A),saved=structuredClone(first.data);h.close(first);
  const mounted=h.editors.length;
  await h.feature.openWorkSource(W,B,{label:'返回待办「核对资料」',open:async()=>{}});
  const reader=h.active(W);
  assert.deepEqual(h.editors.slice(mounted).map(row=>row.root),[B,'20261119000000-note002']);
  assert.deepEqual(reader.data,saved);assert.deepEqual(reader.data,{workspaceId:null,workId:W});
  assert.equal(reader.element.querySelector('[data-reader-work-materials]'),null);
  assert.equal(reader.element.querySelector('[data-reader-return]')?.textContent,'返回待办「核对资料」');
  const editors=[...reader.editors];
  await h.feature.openWorkSource(W,B,{label:'返回文档协作《资料乙》',open:async()=>{}});
  assert.deepEqual(reader.editors,editors);
  assert.equal(reader.element.querySelector('[data-reader-return]')?.textContent,'返回文档协作《资料乙》');
  const other=await h.openReading(V,B);
  await h.feature.openWorkSource(W,A);
  assert.equal(h.customs.filter(c=>c.element.isConnected).length,2);
  assert.equal(reader.element.querySelector('[data-reader-source-title]')?.textContent,'内部 A');
  assert.equal(other.element.querySelector('[data-reader-source-title]')?.textContent,'内部 B');
  assert.equal(other.element.querySelector('[data-reader-return]'),null);
  assert.equal(reader.element.querySelector('[data-reader-return]'),null);
  assert.deepEqual(reader.data,saved);assert.equal(h.native.size,3);
 }finally{h.dispose();}
});

test('an unlinked explicit material explains how to recover without resuming or changing its Work',async()=>{
 const h=fixture();
 try{
  const reader=await h.openReading(W,A),saved=structuredClone(reader.data);h.close(reader);
  const before=structuredClone(h.data.get('reader-work-v1-'+W)),mounted=h.editors.length;
  let returned=false;
  await assert.rejects(h.feature.openWorkSource(W,X,{label:'返回待办「核对」',open:async current=>{returned=current();}}));
  const failed=h.active(W);
  assert.match(failed.element.querySelector('[role="alert"]')?.textContent??'',/资料/);
  assert.ok(failed.element.querySelector('[data-reader-select-source]'));
  assert.equal(failed.element.querySelector('[data-reader-work-materials]'),null);
  assert.equal(failed.editors.length,0);assert.equal(h.editors.length,mounted);
  assert.deepEqual(h.data.get('reader-work-v1-'+W),before);assert.equal(h.writes,0);assert.equal(h.searches,0);
  h.click(failed.element,'[data-reader-return]');await tick();assert.equal(returned,true);
  await h.feature.openWorkSource(W,A);
  const editors=[...failed.editors];h.scopes.get(W)!.materials=h.scopes.get(W)!.materials.filter(m=>m.documentId!==A);
  await assert.rejects(h.feature.openWorkSource(W,A));
  assert.deepEqual(failed.editors,editors);assert.match(failed.element.querySelector('[role="alert"][data-reader-status]')?.textContent??'',/资料/);
  await assert.rejects(h.feature.openWorkSource(W,'missing-id'));
  assert.deepEqual(failed.data,saved);assert.equal(h.native.size,1);
 }finally{h.dispose();}
});

test('the Reader return action survives material choices, drains edits and expires on a different entry or restore',async()=>{
 const returned:string[]=[];
 const h=fixture(undefined,{openWorkTasks:async(id,current)=>{if(current())returned.push(id);}});
 try{
  const first={label:'返回待办「汇总」',open:async(current:()=>boolean)=>{if(current())returned.push('汇总');}};
  await h.feature.openWorkSource(W,A,first);const reader=h.active(W);
  h.click(reader.element,'[data-reader-select-source]');await tick();
  h.click(reader.element,`[data-reader-work-material="${B}"]`);await tick();
  assert.equal(reader.element.querySelector('[data-reader-return]')?.textContent,first.label);
  let release!:()=>void;const waiting=new Promise<void>(r=>release=r);
  reader.editors[1].flushPendingTransactions=()=>waiting;
  h.click(reader.element,'[data-reader-return]');await tick();assert.equal(returned.length,0);
  await h.feature.openWorkSource(W,B,{label:'返回文档协作《新入口》',open:async current=>{if(current())returned.push('新入口');}});
  release();await tick();assert.deepEqual(returned,[],'a stale return must not run after a new entry');
  reader.editors[0].flushPendingTransactions=async()=>{throw Error('原文保存中断');};
  h.click(reader.element,'[data-reader-return]');await tick();
  assert.deepEqual(returned,[]);assert.match(reader.element.querySelector('[data-reader-status]')?.textContent??'',/原文保存中断/);
  reader.editors[0].flushPendingTransactions=async()=>{};
  h.click(reader.element,'[data-reader-return]');await tick();assert.deepEqual(returned,['新入口']);
  await h.feature.openWork(W);assert.equal(reader.element.querySelector('[data-reader-return]'),null);
  await h.feature.openWorkSource(W,B,first);const saved=structuredClone(reader.data);h.close(reader);
  const restored=h.restore(saved);await tick();assert.equal(restored.element.querySelector('[data-reader-return]'),null);
  h.click(restored.element,'[data-reader-open-work-tasks]');await tick();assert.deepEqual(returned,['新入口',W]);
 }finally{h.dispose();}
});

test('a newer explicit source supersedes a delayed switch and repeated requests share the native creation',async()=>{
 const h=fixture();
 try{
  await h.feature.openWorkSource(W,W);
  const reader=h.active(W),create=h.library.createWorkspace;
  const assigned:string[]=[];let release!:()=>void;const waiting=new Promise<void>(r=>release=r);
  h.library.createWorkspace=async(...args)=>{assigned.push(args[0]);if(args[0]===A)await waiting;return create(...args);};
  const first=h.feature.openWorkSource(W,A,{label:'返回旧入口',open:async()=>{}});
  await tick();assert.deepEqual(assigned,[A]);
  const second=h.feature.openWorkSource(W,B);
  const last=h.feature.openWorkSource(W,B,{label:'返回最新待办',open:async()=>{}});
  release();await Promise.allSettled([first,second,last]);
  assert.deepEqual(assigned,[A,B]);
  assert.equal(h.customs.length,1);assert.equal(h.editors.some(row=>row.root===A),false);
  assert.equal(reader.element.querySelector('[data-reader-source-title]')?.textContent,'内部 B');
  assert.equal(reader.element.querySelector('[data-reader-return]')?.textContent,'返回最新待办');
  assert.equal((h.data.get('reader-work-v1-'+W) as any).activeSourceId,B);
 }finally{h.dispose();}
});

test('the task relationship is verified after the native editors are ready and again for explicit reuse',async()=>{
 const h=fixture();
 try{
  const create=h.sdk.createProtyle;
  let ready!:()=>void,linked=true;
  h.sdk.createProtyle=(element,options)=>create(element,options.rootId===B?{...options,after:editor=>{ready=()=>options.after?.(editor);}}:options);
  const reader=await h.openReading(W,A),editors=[...reader.editors];
  const verify=async()=>{if(!linked)throw Error('待办已解除这份资料的关联');};
  const entry=h.feature.openWorkSource(W,B,undefined,verify);
  await tick();assert.equal(typeof ready,'function');
  linked=false;ready();await assert.rejects(entry,/待办已解除/);
  assert.deepEqual(reader.editors,editors);assert.equal((h.data.get('reader-work-v1-'+W) as any).activeSourceId,A);
  assert.match(reader.element.querySelector('[data-reader-status]')?.textContent??'',/待办已解除/);
  await assert.rejects(h.feature.openWorkSource(W,A,undefined,verify),/待办已解除/);
  assert.deepEqual(reader.editors,editors);
 }finally{h.dispose();}
});

test('return waits for the current Work reading preferences before leaving its editors',async()=>{
 const h=fixture();
 try{
  let returned=false;
  await h.feature.openWorkSource(W,A,{label:'返回待办',open:async current=>{returned=current();}});
  const reader=h.active(W),save=h.storage.saveData;
  let release!:()=>void;const waiting=new Promise<void>(r=>release=r);
  h.storage.saveData=async(key,value)=>{if(key==='reader-work-v1-'+W)await waiting;return save(key,value);};
  h.click(reader.element,'[data-reader-tab="materials"]');await tick();
  h.click(reader.element,'[data-reader-return]');await tick();
  assert.equal(returned,false,'the Work right-tab save is still pending');
  release();await tick();assert.equal(returned,true);
  assert.equal((h.data.get('reader-work-v1-'+W) as any).rightTab,'materials');
 }finally{h.dispose();}
});

test('ordinary re-entry removes an old origin while the failed Work page reloads',async()=>{
 const h=fixture();
 try{
  let returned=false;
  await assert.rejects(h.feature.openWorkSource(W,X,{label:'返回旧待办',open:async current=>{returned=current();}}));
  const reader=h.active(W),old=reader.element.querySelector<HTMLButtonElement>('[data-reader-return]')!;
  let release!:()=>void;const waiting=new Promise<void>(r=>release=r),load=h.context.load;
  h.context.load=async(...args)=>{await waiting;return load(...args);};
  await h.feature.openWork(W);
  assert.equal(reader.element.querySelector('[data-reader-return]'),null);
  old.click();await tick();assert.equal(returned,false);
  release();await tick();assert.ok(reader.element.querySelector('[data-reader-work-materials]'));
 }finally{h.dispose();}
});

test('reopening the Work preserves a first material already chosen from a failed link',async()=>{
 const h=fixture();
 try{
  const create=h.sdk.createProtyle;let ready!:()=>void;
  h.sdk.createProtyle=(element,options)=>create(element,options.rootId===B?{...options,after:editor=>{ready=()=>options.after?.(editor);}}:options);
  await assert.rejects(h.feature.openWorkSource(W,X,{label:'返回旧待办',open:async()=>{}}));
  const reader=h.active(W);h.click(reader.element,'[data-reader-select-source]');await tick();
  h.click(reader.element,`[data-reader-work-material="${B}"]`);await tick();assert.ok(ready);
  await h.feature.openWork(W);ready();await tick();
  assert.equal(reader.element.querySelector('[data-reader-source-title]')?.textContent,'内部 B');
  assert.equal(reader.element.querySelector('[data-reader-return]'),null);
  assert.equal(reader.editors.length,2);assert.equal(h.native.size,1);
 }finally{h.dispose();}
});

test('a task filter still loading in the chooser cannot modify an externally opened material',async()=>{
 const h=fixture();
 try{
  await h.feature.openWork(W);await tick();
  const reader=h.active(W),load=h.context.load;
  let release!:()=>void;const waiting=new Promise<void>(r=>release=r);
  h.context.load=async(id,options)=>{if(options?.tasks)await waiting;return load(id,options);};
  const filter=reader.element.querySelector<HTMLSelectElement>('[data-reader-work-task]')!;
  filter.value='task-1';filter.dispatchEvent(new h.dom.window.Event('change'));await tick();
  await h.feature.openWorkSource(W,B);
  release();await tick();
  const state=h.data.get('reader-work-v1-'+W) as any;
  assert.equal(state.activeSourceId,B);assert.equal(state.activeTaskId,null);
  assert.equal(reader.element.querySelector('[data-reader-work-task-button]')?.textContent,'筛选资料：全部任务');
 }finally{h.dispose();}
});

test('a superseded source cannot publish while SiYuan is still focusing the newer request',async()=>{
 const h=fixture();
 try{
  await h.feature.openWorkSource(W,A);const reader=h.active(W),create=h.library.createWorkspace;
  let finishSource!:()=>void;const sourceWait=new Promise<void>(r=>finishSource=r);
  h.library.createWorkspace=async(...args)=>{if(args[0]===B)await sourceWait;return create(...args);};
  const old=h.feature.openWorkSource(W,B);await tick();
  const open=h.sdk.openTab;let finishFocus!:()=>void;const focusWait=new Promise<void>(r=>finishFocus=r);
  h.sdk.openTab=async options=>{await focusWait;return open(options);};
  const latest=h.feature.openWorkSource(W,X);await tick();finishSource();await old;
  assert.equal(reader.element.querySelector('[data-reader-source-title]')?.textContent,'内部 A');
  assert.equal((h.data.get('reader-work-v1-'+W) as any).activeSourceId,A);
  finishFocus();await assert.rejects(latest);assert.equal(h.writes,0);
 }finally{h.dispose();}
});

test('a pending return cannot reopen its old task while another entry is taking focus',async()=>{
 const h=fixture();
 try{
  let returned=false;
  await h.feature.openWorkSource(W,A,{label:'返回旧待办',open:async current=>{if(current())returned=true;}});
  const reader=h.active(W);let finishSave!:()=>void;
  const saving=new Promise<void>(r=>finishSave=r);reader.editors[1].flushPendingTransactions=()=>saving;
  h.click(reader.element,'[data-reader-return]');await tick();
  const open=h.sdk.openTab;let finishFocus!:()=>void;const focusing=new Promise<void>(r=>finishFocus=r);
  h.sdk.openTab=async options=>{await focusing;return open(options);};
  const latest=h.feature.openWorkSource(W,A,{label:'返回新待办',open:async()=>{}});
  finishSave();await tick();assert.equal(returned,false);
  finishFocus();await latest;
  assert.equal(reader.element.querySelector('[data-reader-return]')?.textContent,'返回新待办');
 }finally{h.dispose();}
});

test('a task revoked during the active-source save rolls back the index and keeps the previous editors',async()=>{
 const h=fixture();
 try{
  const reader=await h.openReading(W,A),editors=[...reader.editors],save=h.storage.saveData;
  let started!:()=>void,finish!:()=>void,linked=true;
  const saving=new Promise<void>(r=>started=r),receipt=new Promise<void>(r=>finish=r);
  h.storage.saveData=async(key,value)=>{
   await save(key,value);
   if(key==='reader-work-v1-'+W&&(value as {activeSourceId:string}).activeSourceId===B){started();await receipt;}
  };
  const opening=h.feature.openWorkSource(W,B,undefined,async()=>{if(!linked)throw Error('待办已移出工作区');});
  await saving;linked=false;finish();
  await assert.rejects(opening,/待办已移出工作区/);
  assert.deepEqual(reader.editors,editors);
  assert.equal((h.data.get('reader-work-v1-'+W) as any).activeSourceId,A);
  assert.equal(reader.element.querySelector('[data-reader-source-title]')?.textContent,'内部 A');
 }finally{h.dispose();}
});

test('retired Reader task controls leave every material accessible and historical filter data intact',async()=>{
 const opened:string[]=[];
 const h=fixture(undefined,{openWorkChat:async id=>{opened.push('chat/'+id);},openWorkDetail:async id=>{opened.push('work/'+id);},
  openWorkTasks:async()=>{throw Error('unexpected task navigation');}},false,false);
 const savedKey='reader-work-v1-'+W;
 h.data.set(savedKey,{schemaVersion:1,workId:W,activeSourceId:null,activeTaskId:'task-1',rightTab:'ai',mapMode:'outline',updatedAt:null,bindings:{}});
 const originalLoad=h.context.load.bind(h.context);let taskReads=0;
 h.context.load=async(id,options)=>{if(options?.tasks)taskReads++;return originalLoad(id,options);};
 try {
  await h.feature.open();await tick();
  const home=h.customs.find(c=>!c.data.workId)!.element;
  assert.match(home.querySelector('[data-reader-open-work]')!.textContent!,/内部资料.*引用资料/);
  assert.doesNotMatch(home.textContent!,/项任务|待办/);
  await h.feature.openWork(W);await tick();
  const root=h.active(W).element;
  const materials=()=>Array.from(root.querySelectorAll<HTMLElement>('[data-reader-work-material]'),el=>el.dataset.readerWorkMaterial);
  assert.deepEqual(materials(),[W,A,B]);assert.equal(root.querySelector('[data-reader-work-task]'),null);
  assert.equal(root.querySelector('[data-reader-open-work-tasks]'),null);
  h.click(root,'[data-reader-work-material="'+B+'"]');await tick();
  assert.equal((h.data.get(savedKey) as {activeTaskId:string}).activeTaskId,'task-1');
  assert.equal(root.querySelector('[data-reader-work-task-button]'),null);assert.equal(root.querySelector('[data-reader-open-work-tasks]'),null);
  h.click(root,'[data-reader-open-work-chat]');await tick();h.click(root,'[data-reader-open-work-detail]');await tick();
  assert.deepEqual(opened,['chat/'+W,'work/'+W]);
  h.click(root,'[data-reader-select-source]');await tick();
  assert.deepEqual(materials(),[W,A,B]);assert.equal(root.querySelector('[data-reader-work-task]'),null);
  assert.equal(taskReads,0);
 } finally {h.dispose();}
});

test('pair guide prepares beside the notes, recovers without changing the layout and quizzes in place',async t=>{
 const h=fixture();t.after(h.dispose);
 let starts=0,notify:(activity:any)=>void=()=>{},state:any;
 const doc={workId:W,sourceDocumentId:A,analysisVersion:2};
 const snapshot={jobId:'j',readyBatches:1,totalBatches:3,complete:false,chapters:[
  {id:'j-1',unit:1,title:'书前资料',ready:true,questions:[]},
  {id:'j-2',unit:2,title:'序言',ready:true,questions:[{question:'为什么要核对？',answer:'先核对原文。',id:'q',support:[]}]},
  {id:'j-3',unit:3,title:'新章',ready:false,questions:[]}]};
 const analysis={subscribeSource:(_:string,__:string,fn:typeof notify)=>{notify=fn;return ()=>{};},study:async()=>structuredClone(snapshot),
  subscribe:()=>()=>{},activity:()=>state,describe:async()=>({id:'j',sections:3,total:4}),
  start:async(d:any,guide:boolean)=>{
   assert.equal(d,doc);assert.ok(guide);starts++;
   state={state:'running',startedAt:1,progress:{phase:'section',completed:1,total:4}};notify(state);
   state={...state,state:'error',error:'Failed to fetch'};notify(state);throw TypeError('Failed to fetch');
  },dispose(){}};
 (h.feature as any).articleWhole={source:{readPreparedDocument:async()=>doc},analysis};
 const c=await h.openReading(W,A),root=c.element,editors=[...c.editors];
 const q=(key:string)=>root.querySelector<HTMLButtonElement>('[data-'+key+']')!;
 h.click(root,'[data-reader-view=source-notes]');await tick();
 const pair=()=>{assert.equal(root.querySelector<HTMLElement>('.hermes-reader')!.dataset.readerView,'source-notes');assert.equal(q('reader-right').hidden,true);assert.deepEqual(c.editors,editors);};
 pair();assert.equal(starts,0);
 q('notes-guide-open').click();q('notes-guide-open').click();await tick();pair();assert.equal(starts,1);
 const guide=q('reader-notes-guide');
 assert.doesNotMatch(guide.textContent!,/Failed to fetch/);assert.match(guide.textContent!,/2\s*\/\s*3/);assert.match(guide.textContent!,/连接|中断|未响应/);
 assert.match(q('notes-guide-open').textContent!,/继续/);
 q('notes-guide-review').click();await tick();pair();
 assert.ok(guide.contains(q('study-question')));assert.match(q('study-question').textContent!,/核对/);
 assert.ok(q('study-answer').hidden);q('study-reveal').click();assert.ok(!q('study-answer').hidden);
 q('study-close').click();await tick();pair();assert.equal(starts,1);assert.ok(!q('study-question'));
});

test('a pair with no prepared PDF exposes local preparation inline and returns to the same notes without calling AI',async t=>{
 const h=fixture();t.after(h.dispose);
 let starts=0,restores=0;
 h.library.readPdfAttachment=async id=>({sourceDocumentId:id,attachmentDocumentId:'20261201000000-attach1',fileName:'合成手册.pdf',assetPath:'assets/synthetic-manual.pdf',primary:true});
 const pdf={dispose(){},readPreparedDocument:async()=>null,inspect:async()=>({pageCount:40})};
 Object.assign(h.feature,{pdfText:pdf,pdfWhole:{pdf,restore:async()=>{restores++;return null;},analysis:{mayHaveGuide:async()=>false,subscribeSource:()=>()=>{},start:async()=>{starts++;},dispose(){}}}});
 h.data.set('reader-v1-note-view',{schemaVersion:1,enabled:true,ratio:50});
 await h.feature.openWorkSource(W,A,undefined,undefined,'pdf');await tick();
 const reader=h.active(W),root=reader.element;
 h.click(root,'[data-reader-view=source-notes]');await tick();
 const editors=[...reader.editors];
 h.click(root,'[data-notes-guide-open]');await tick();
 const panel=root.querySelector<HTMLElement>('[data-notes-study]')!;assert.ok(panel);
 assert.ok(restores>0);assert.equal(starts,0);
 assert.ok(panel.querySelector('[data-whole-prepare]'));assert.ok(panel.querySelector<HTMLButtonElement>('[data-whole-analyze]')!.disabled);
 h.click(panel,'[data-pdf-guide-back]');await tick();
 assert.equal(root.querySelector<HTMLElement>('.hermes-reader')!.dataset.readerView,'source-notes');
 assert.equal(root.querySelector<HTMLElement>('[data-reader-right]')!.hidden,true);
 assert.equal(root.querySelector('[data-notes-study]'),null);assert.deepEqual(reader.editors,editors);
 h.click(root,'[data-reader-guide-move]');await tick();
 const side=root.querySelector<HTMLElement>('[data-reader-panel=guide]')!;
 assert.equal(side.hidden,false);
 h.click(side,'[data-notes-guide-open]');await tick();
 assert.ok(side.querySelector('[data-notes-study] [data-whole-prepare]'));
 assert.equal(side.querySelector('[data-pdf-guide-back]')?.textContent,'返回导读');
 h.click(side,'[data-pdf-guide-back]');await tick();
 assert.ok(!side.hidden);assert.equal(starts,0);assert.deepEqual(reader.editors,editors);
});

test('reader toolbar changes the reading model in each layout without losing the open page or switching tabs',async()=>{
 const ai=await aiFixture();await ai.work.registerWork(W);
 ai.config={bridgeUrl:'http://127.0.0.1:8782',capabilityToken:''};
 const h=fixture(ai.serviceOptions,{},true);
 try{
  const reader=await h.openReading(W,A),root=reader.element,editors=[...reader.editors],doc=h.dom.window.document;
  const content=root.querySelector<HTMLElement>('.reader-source .protyle-content')!;
  for(const mode of ['source-notes','source-map','three-column']){
    h.click(root,'button[data-reader-view="'+mode+'"]');await tick();content.scrollTop=271;
    const opener=root.querySelector<HTMLButtonElement>('.reader-toolbar > [data-reader-toolbar-model]');
    assert.ok(opener);assert.equal(opener.textContent,'阅读模型');opener.click();await tick();
    assert.match(doc.querySelector('[data-reader-generation-work-name]')!.textContent!,/合成工作甲/);
    h.click(doc.body,'[data-reader-generation-close]');await tick();
    assert.equal(doc.activeElement,opener);assert.equal(content.scrollTop,271);
    assert.equal(root.querySelector('button[data-reader-view="'+mode+'"]')!.getAttribute('aria-pressed'),'true');
    assert.deepEqual(reader.editors,editors);
  }
 }finally{h.dispose();}
});

test('review options dismiss without moving the reader or losing the selected scope',async t=>{
 const ai=await aiFixture();await ai.work.registerWork(W);const h=fixture(ai.serviceOptions);t.after(h.dispose);const c=await h.openReading(W,A);
 const root=c.element,box=root.querySelector<HTMLDetailsElement>('.reader-source-actions details')!;
 const scope=box.querySelector<HTMLSelectElement>('[data-reader-review-scope]')!;
 box.open=true;scope.focus();scope.value='article';
 scope.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
 assert.equal(box.open,false);assert.equal(root.ownerDocument.activeElement,box.querySelector('summary'));
 box.open=true;root.querySelector('[data-reader-notes-editor]')!.dispatchEvent(new h.dom.window.Event('pointerdown',{bubbles:true}));
 assert.equal(box.open,false);assert.equal(scope.value,'article');assert.equal(c.editors.length,2);
});

test('managed notes preview old and new headings before an explicit repair, with no automatic write',async t=>{
 const h=fixture();t.after(h.dispose);let writes=0;
 const sid='20261214000000-hed0011',id='20261214000000-hed0012';
 h.library.sourceOutline=async()=>[{id:sid,text:'序言',parentId:null,level:1}];
 h.library.notesOutline=async()=>[{id,sourceHeadingId:sid,text:writes?'序言':'73. 序言',level:writes?1:2}];
 h.library.previewNoteStructure=async w=>({noteId:w.notesDocumentId,digest:'preview',skipped:0,changes:[{sourceId:sid,id,before:'73. 序言',text:'序言',from:2,level:1}]});
 h.library.applyNoteStructure=async(w,doc,plan,valid)=>{assert.ok(valid());writes++;};
 const root=(await h.openReading(W,A)).element;
 const q=(key:string)=>root.querySelector<HTMLButtonElement>('[data-reader-'+key+']')!;
 assert.equal(q('structure').hidden,false);q('structure').click();await tick();
 assert.match(q('structure-dialog').textContent!,/73. 序言/);assert.equal(writes,0);
 q('structure-cancel').click();assert.equal(writes,0);q('structure').click();await tick();
 q('structure-apply').click();await tick();assert.equal(writes,1);assert.equal(q('structure').hidden,true);
});

test('guide moves as one live view, leaves notes full height and remembers docking separately for each Work',async t=>{
 const h=fixture();t.after(h.dispose);
 let starts=0;
 const doc={workId:W,sourceDocumentId:A,analysisVersion:2};
 const snapshot={jobId:'j',readyBatches:1,totalBatches:1,complete:true,chapters:[
  {id:'j-1',unit:1,title:'序言',ready:true,questions:[{question:'怎么核对原文？',answer:'对照原文。',id:'q',support:[]}]}]};
 const analysis={subscribeSource:()=>()=>{},study:async()=>structuredClone(snapshot),subscribe:()=>()=>{},
  activity:()=>undefined,start:async()=>{starts++;},dispose(){}};
 Object.assign(h.feature,{articleWhole:{source:{readPreparedDocument:async()=>doc},analysis}});
 const reader=await h.openReading(W,A),root=reader.element,editors=[...reader.editors];
 const el=(selector:string)=>root.querySelector<HTMLElement>(selector)!;
 const click=async(selector:string)=>{h.click(root,selector);await tick();};
 const tab=(name:string)=>click('[data-reader-tab='+name+']');
 const view=(name:string)=>click('button[data-reader-view='+name+']');
 const guide=el('[data-reader-notes-guide]'),note=el('[data-reader-notes-editor] .protyle-content');
 const inRight=()=>{
  assert.equal(root.querySelectorAll('[data-reader-notes-guide]').length,1);
  assert.equal(el('.reader-notes [data-reader-notes-guide]'),null);
  assert.ok(el('[data-reader-panel=guide]').contains(guide));
  assert.equal(el('[data-reader-panel=guide]').hidden,false);
  assert.equal(el('[data-reader-tab=guide]').getAttribute('aria-selected'),'true');
  assert.equal(el('[data-reader-analysis-tools]').hidden,true);
 };
 inRight();note.scrollTop=153;
 await click('[data-notes-questions]');await click('[data-notes-guide-question]');
 const answer=el('[data-notes-guide-answer]');assert.ok(answer.hasAttribute('open'));
 await tab('ai');assert.ok(el('[data-reader-panel=guide]').hidden);assert.ok(!el('[data-reader-panel=ai]').hidden);
 assert.equal(el('.reader-notes [data-reader-notes-guide]'),null);
 await tab('guide');inRight();assert.ok(answer.hasAttribute('open'));
 await click('[data-notes-guide-review]');assert.ok(guide.contains(el('[data-study-question]')));
 await click('[data-study-close]');inRight();
 await tab('ai');await click('[data-reader-study-guide-open]');inRight();
 assert.ok(answer.hasAttribute('open'));assert.equal(root.querySelector('[data-reader-study-guide]'),null);
 await click('[data-reader-guide-move]');
 assert.ok(el('.reader-notes').contains(guide));assert.ok(!el('[data-reader-panel=ai]').hidden);
 assert.equal(el('[data-reader-tab=guide]').hidden,true);
 await click('[data-notes-guide-review]');assert.ok(guide.contains(el('[data-study-question]')));
 assert.equal(el('[data-reader-panel=ai]').hidden,false);
 await click('[data-study-close]');
 await tab('materials');await click('[data-reader-collapse]');
 await click('[data-reader-guide-move]');inRight();
 assert.equal(el('[data-reader-collapse]').getAttribute('aria-expanded'),'true');
 await view('source-map');assert.equal(el('[data-reader-panel=maps]').hidden,false);
 await view('source-notes');assert.ok(el('.reader-notes').contains(guide));assert.ok(el('[data-reader-right]').hidden);
 await click('[data-reader-guide-move]');inRight();
 assert.ok(guide.contains(answer)&&answer.hasAttribute('open'));
 assert.deepEqual(reader.editors,editors);assert.equal(note.scrollTop,153);
 assert.equal((h.data.get('reader-work-v1-'+W) as any).rightTab,'materials','the legacy tab remains safe to restore');
 await click('[data-reader-guide-move]');h.close(reader);
 const reopened=h.restore({workspaceId:null,workId:W});await tick();
 assert.ok(reopened.element.querySelector('.reader-notes [data-reader-notes-guide]'));
 assert.equal(reopened.element.querySelector<HTMLElement>('[data-reader-panel=materials]')!.hidden,false);
 const other=await h.openReading(V,A);
 assert.ok(other.element.querySelector('[data-reader-panel=guide] [data-reader-notes-guide]'));
 assert.equal(starts,0);
});

async function journey(t:TestContext,ambiguous=false,models?:ReaderFeatureOptions['ai']){
 const h=fixture(models,{},!!models);t.after(h.dispose);
 const headings=['第1章 起点','6.1 技术','6.2 历史','第2章 转折','7.1 门槛'].map((text,i)=>({
  id:'20261216000000-head00'+i,text,level:i===0||i===3?1:2,
  parentId:i===0||i===3?null:'20261216000000-head00'+(i<3?0:3)
 }));
 const notes=headings.map((e,i)=>({id:'20261216000000-note00'+i,sourceHeadingId:e.id,text:'我的笔记 '+i}));
 if(ambiguous)notes.push({...notes[2],id:'20261216000000-note099'});
 h.library.sourceOutline=async()=>headings;
 h.library.notesOutline=async()=>notes;
 let starts=0;
 const jobId='c'.repeat(64);
 const chapters=headings.map((e,i)=>({id:jobId+'-'+(i+1),title:e.parentId?headings[i<3?0:3].text+' › '+e.text:e.text,unit:i+1,ready:true,questions:[
  {id:'q'+i,question:'为什么考察'+e.text+'？',answer:'概念｜通用技术影响多个行业。\n路径｜'+['开篇','设备改造','成本下降','组织调整','应用扩散'][i]+'先行。',reflection:'换一个场景再想想。',support:[{id:'D'+i,quote:'依据'+i}]}]}));
 const analysis={subscribe:()=>()=>{},subscribeSource:()=>()=>{},study:async()=>structuredClone({jobId,readyBatches:1,totalBatches:1,complete:true,chapters}),
  activity:()=>undefined,start:async()=>{starts++;},dispose(){}};
 Object.assign(h.feature,{articleWhole:{source:{readPreparedDocument:async()=>({workId:W,sourceDocumentId:A,analysisVersion:2})},analysis}});
 const reader=await h.openReading(W,A),root=reader.element;
 const q=(s:string)=>root.querySelector<HTMLButtonElement>(s)!;
 const click=async(s:string)=>{
  h.click(root,s);await tick();
  if(s==='[data-notes-guide-map]'){
   for(let n=0;n<100&&!q('[data-guide-graph] .reader-canvas-world');n++)await new Promise(r=>setTimeout(r,5));
  }
 };
 const step=(where:string)=>click('[data-reading-step="'+where+'"]');
 const select=root.querySelector<HTMLSelectElement>('[data-reader-source-outline]')!;
 const jump=async(i:number)=>{select.value=headings[i].id;select.dispatchEvent(new h.dom.window.Event('change'));await tick();};
 const entry=(key:string)=>q('[data-reader-'+key+']');
 const outline=()=>q('[data-knowledge-outline]').textContent!;
 const note=()=>entry('notes-outline-toggle').textContent!;
 return {h,reader,root,headings,notes,chapters,q,click,step,jump,select,outline,note,starts:()=>starts};
}

test('reading route crosses chapter boundaries, aligns bound notes by ID, and respects independent pins',async t=>{
 const {headings,step,jump,select,outline,note,click,q}=await journey(t);
 const pin=q('[data-reading-pin=notes]');
 assert.equal(pin.textContent,'跟随原文');
 assert.match(q('[data-reader-note-kind]').textContent!,/项目共用/);
 await jump(1);
 assert.match(note(),/我的笔记 1/);
 assert.match(outline(),/设备改造/);
 await click('[data-reading-pin=notes]');await step('next');
 assert.equal(pin.textContent,'已固定');assert.equal(pin.getAttribute('aria-pressed'),'true');
 assert.equal(select.value,headings[2].id);assert.match(outline(),/成本下降/);assert.match(note(),/我的笔记 1/);
 await click('[data-reading-pin=guide]');await click('[data-reading-pin=notes]');
 assert.equal(pin.textContent,'跟随原文');assert.equal(pin.getAttribute('aria-pressed'),'false');
 assert.match(note(),/我的笔记 2/);
 await step('next-chapter');assert.equal(select.value,headings[3].id);
 assert.match(note(),/我的笔记 3/);assert.match(outline(),/成本下降/);
 await click('[data-reading-pin=guide]');assert.match(outline(),/组织调整/);
 await step('next');assert.equal(select.value,headings[4].id);assert.ok(q('[data-reading-step=next]').disabled);
 await step('previous');assert.equal(select.value,headings[3].id);
 await step('previous-chapter');assert.equal(select.value,headings[0].id);assert.ok(q('[data-reading-step=previous]').disabled);
});

test('following skips duplicate note bindings and never tears down an active IME edit',async t=>{
 const {h,step,jump,note,reader,q,select,headings}=await journey(t,true);
 await jump(1);assert.match(note(),/我的笔记 1/);
 await step('next');assert.match(note(),/我的笔记 1/);
 const editor=reader.editors.find(e=>e.protyle.element===q('[data-reader-notes-editor] > [data-reader-native]'));
 q('[data-reader-notes-editor]').dispatchEvent(new h.dom.window.Event('compositionstart'));
 await step('next');
 assert.equal(select.value,headings[3].id);assert.match(note(),/我的笔记 1/);
 assert.ok(editor&&reader.editors.includes(editor));
});

test('guide graph projects existing results by scope, follows the book, and returns with the original layout',async t=>{
 const {reader,step,jump,click,q,starts,outline}=await journey(t);
 await jump(1);
 await click('button[data-reader-view=source-notes]');
 await click('[data-notes-guide-map]');
 const graph=()=>q('[data-guide-graph]').textContent!;
 assert.match(graph(),/设备改造/);assert.doesNotMatch(graph(),/成本下降/);
 await click('[data-graph-scope=chapter]');assert.match(graph(),/成本下降/);assert.doesNotMatch(graph(),/组织调整/);
 await click('[data-graph-scope=book]');assert.match(graph(),/组织调整/);
 await click('[data-graph-scope=section]');await step('next');
 assert.match(graph(),/成本下降/);assert.doesNotMatch(graph(),/设备改造/);
 await click('[data-graph-close]');
 assert.equal(q('[data-guide-graph]'),null);assert.match(outline(),/成本下降/);
 assert.equal(q('button[data-reader-view=source-notes]').getAttribute('aria-pressed'),'true');
 assert.equal(reader.editors.length,2);assert.equal(starts(),0);
});

test('personal guide branches survive closing and widening the graph without entering notes or a model request',async t=>{
 const {jump,click,q,h,starts}=await journey(t);
 await jump(1);await click('[data-notes-guide-map]');
 const map='[data-guide-graph] ';
 await click(map+'[data-map-notes-view=notes]');
 await click(map+'[data-reader-map-add-branch]');
 const field=q(map+'textarea') as unknown as HTMLTextAreaElement;
 field.value='我自己的判断';field.dispatchEvent(new h.dom.window.Event('input'));
 await click(map+'[data-map-note-save]');await click('[data-graph-close]');
 await click('[data-notes-guide-map]');await click('[data-graph-scope=book]');
 assert.match(q('[data-guide-graph]').textContent!,/我自己的判断/);
 assert.doesNotMatch(q('[data-reader-notes-editor]').textContent!,/我自己的判断/);
 assert.equal(starts(),0);
});

test('chapter recap connects verified sections and adjacent questions, compares only the active bound note on demand',async t=>{
 const {headings,notes,jump,click,q,select,starts}=await journey(t);
 await jump(1);
 const editor=q('[data-reader-notes-editor] .protyle-content');
 editor.innerHTML='<div data-node-id="'+notes[1].id+'" data-type="NodeHeading" custom-hermes-reader-source-heading-id="'+headings[1].id+'"></div><div data-type="NodeParagraph"><div contenteditable="true">我的第一个理解</div></div><div data-type="NodeHeading"></div><div data-type="NodeParagraph"><div contenteditable="true">其他节的想法</div></div>';
 await click('[data-knowledge-recap]');
 const seen=new Set<string>();
 for(let i=0;i<3;i++){
   const front=q('[data-study-question]').textContent!;
   assert.doesNotMatch(front,/第2章|门槛/);
   assert.equal(q('[data-study-answer]').textContent,'');
   assert.equal(q('[data-knowledge-compare]'),null);
   seen.add(front);
   await click('[data-study-reveal]');
   const back=q('[data-study-answer]');
   assert.match(back.textContent!,/依据/);
   if(front.includes('技术')){
     await click('[data-knowledge-compare]');
     assert.match(back.textContent!,/我的第一个理解/);
     assert.doesNotMatch(back.textContent!,/其他节的想法/);
   }else assert.equal(q('[data-knowledge-compare]'),null);
   await click(i===0?'[data-study-miss]':'[data-study-known]');
 }
 assert.equal(seen.size,3);
 assert.match(q('[data-study-card]').textContent!,/待巩固 1/);
 await click('[data-study-retry]');
 assert.equal(q('[data-study-question]').textContent,[...seen][0]);
 await click('[data-study-reveal]');await click('[data-study-known]');
 assert.equal(q('[data-study-retry]'),null);
 await click('[data-knowledge-related]');
 assert.equal(select.value,headings[3].id);assert.equal(starts(),0);
});

test('journey follow cancels a late note remount after native note input',async t=>{
 const {notes,jump,h,note,q}=await journey(t);
 await jump(1);
 let finish!:(value:typeof notes)=>void;
 h.library.notesOutline=()=>new Promise(resolve=>{finish=resolve;});
 await jump(2);
 q('[data-reader-notes-editor]').dispatchEvent(new h.dom.window.Event('input'));
 finish(notes);await tick();assert.match(note(),/我的笔记 1/);
});


test('journey starts in reading outline with honest evidence labels and preserves an explicit layout preference',async t=>{
 const {jump,click,q,h}=await journey(t);
 await jump(1);await click('[data-notes-guide-map]');
 const map=()=>q('[data-guide-graph] .reader-map-canvas');
 assert.equal(map().dataset.readerCanvasMode,'outline');
 assert.equal(map().querySelector('[data-reader-canvas-card$="-quote0"] .reader-canvas-card-handle span')?.textContent,'原文依据');
 assert.equal(map().querySelector('[data-reader-canvas-card$="-q0"] .reader-canvas-card-handle span')?.textContent,'核心问题');
 const layout=map().querySelector('select')!;layout.value='tree';layout.dispatchEvent(new h.dom.window.Event('change'));
 await click('[data-graph-close]');await click('[data-notes-guide-map]');
 assert.equal(map().dataset.readerCanvasMode,'tree');
});

test('journey opens deep generation on this section in two panes without sending content',async t=>{
 const ai=await aiFixture();await ai.work.registerWork(W);
 ai.config={bridgeUrl:'http://127.0.0.1:8782',capabilityToken:''};
 const {jump,click,q}=await journey(t,false,ai.serviceOptions);
 await jump(2);await click('[data-reader-view=source-notes]');await click('[data-notes-guide-map]');
 await click('[data-graph-deep]');
 assert.equal(q('[data-guide-graph]'),null);
 assert.equal(q('button[data-reader-view=source-map]').getAttribute('aria-pressed'),'true');
 assert.equal(q('[data-reader-work-map-scope-select]').value,'chapter');
 assert.match(q('[data-reader-work-map-scope]').textContent!,/6.2 历史/);
 assert.equal(ai.calls.length,0);
});

test('journey clears the old editing target before adding a thought to another section',async t=>{
 const {jump,click,q,step,h}=await journey(t);
 await jump(1);await click('[data-notes-guide-map]');
 const map='[data-guide-graph] ';
 await click(map+'[data-map-notes-view=notes]');
 await click(map+'[data-reader-map-add-branch]');
 const text=q(map+'textarea') as unknown as HTMLTextAreaElement;
 text.value='第一节的想法';text.dispatchEvent(new h.dom.window.Event('input'));
 await click(map+'[data-map-note-save]');
 assert.equal(q(map+'.reader-annotation-actions').hidden,false);
 await step('next');
 assert.equal(q(map+'.reader-annotation-actions').hidden,true);
 assert.equal(q(map+'[data-reader-map-add-branch]').dataset.readerMapAddBranch,'section-3');
 await step('previous');
 assert.match(q(map+'.reader-canvas-world').textContent!,/第一节的想法/);
});

test('independent browsing and drawing cards never move the original or write a section; a guide preview targets its own section',async t=>{
 const {h,q,jump,select,click,headings,notes,starts}=await journey(t);
 const created:string[]=[],saved:string[]=[];
 const sectionId='20261216000000-fresh01';
 notes.splice(2,1);
 h.library.ensureSectionNote=async(_,section,current)=>{
   assert.ok(current());created.push(section.id);
   notes.push({id:sectionId,sourceHeadingId:section.id,text:section.text});
   return sectionId;
 };
 h.library.saveGuideNote=async(_,id)=>{saved.push(id);};
 await jump(1);await click('[data-reading-pin=guide]');await click('[data-reading-range=next]');
 assert.equal(select.value,headings[1].id);
 await click('[data-notes-guide-review]');
 assert.ok(q('[data-study-question]'));await click('[data-study-close]');
 assert.deepEqual(created,[]);
 const destination=()=>q('[data-reader-adopt-heading]') as unknown as HTMLSelectElement;
 // Preparing the guide hashes its chapter ID with asynchronous WebCrypto.
 // A fixed number of event loop turns can end before the worker returns.
 const preview=async()=>{
   assert.equal(destination(),null);
   await click('[data-notes-guide-write]');
   const deadline=Date.now()+3000;
   while(!destination()){
     assert.ok(Date.now()<deadline,'guide preview did not open');
     await new Promise(resolve=>setTimeout(resolve,5));
   }
 };
 await preview();
 assert.match(destination().selectedOptions[0].textContent!,/新建本节笔记.*6.2 历史/);
 await click('[data-reader-adopt-cancel]');assert.deepEqual(created,[]);
 await preview();await click('[data-reader-adopt-confirm]');
 assert.deepEqual(created,[headings[2].id]);assert.deepEqual(saved,[sectionId]);
 await preview();
 assert.equal(destination().value,sectionId);
 assert.equal(select.value,headings[1].id);assert.equal(starts(),0);
});

test('old note picker can set aside untouched empty headings without losing renamed headings or reading position',async t=>{
 const {h,q,root,jump,click,headings,notes,select}=await journey(t);
 h.library.notesOutline=async()=>notes.map((n,i)=>({...n,emptySection:i!==2,text:i===3?'我的改名':headings[i].text}));
 await jump(1);await click('[data-reader-notes-outline-toggle]');
 const items=()=>Array.from(root.querySelectorAll('[data-reader-notes-heading]'),e=>e.textContent);
 assert.deepEqual(items(),['6.2 历史','我的改名']);
 await click('[data-note-scope=all]');assert.equal(items().length,5);
 await click('[data-note-scope=compact]');assert.equal(items().length,2);
 assert.equal(select.value,headings[1].id);
 assert.equal(q('[data-reader-notes-editor]').hidden,false);
});

test('a section is created only on a direct click and a pending jump yields to composing or moving to a different chapter',async t=>{
 const {h,root,headings,notes,jump,q,step}=await journey(t);
 let sends=0,finish!:()=>void;
 notes.splice(1,1);
 h.library.ensureSectionNote=async(_,heading,current)=>{
   sends++;assert.equal(heading.id,headings[1].id);assert.ok(current());
   await new Promise<void>(resolve=>{finish=resolve;});
   assert.equal(current(),false);
   return notes[0].id;
 };
 await jump(1);
 const button=q('[data-reader-section-note]'),editor=root.querySelector('[data-reader-notes-editor]')!;
 assert.equal(button.textContent,'记本节');assert.equal(sends,0);
 button.click();button.click();await tick();assert.equal(sends,1);
 editor.dispatchEvent(new h.dom.window.Event('compositionstart'));
 finish();await tick();
 editor.dispatchEvent(new h.dom.window.Event('compositionend'));
 button.click();await tick();assert.equal(sends,2);
 await step('next');finish();await tick();
 assert.match(q('[data-reader-notes-outline-toggle]').textContent!,/我的笔记 2/);
 assert.equal(button.textContent,'本节笔记');
});

test('reopening mounts both editors in pages from one verified snapshot, then rechecks before publication',async t=>{
 const h=fixture();t.after(h.dispose);
 const first=await h.openReading(W,A);h.close(first);await tick();
 const actions:string[][]=[],mount=h.sdk.createProtyle;
 h.sdk.createProtyle=(el,options)=>{actions.push(options.action??[]);return mount(el,options);};
 h.library.readPdfAttachment=async()=>null;
 h.library.bindPdfAttachment=async()=>{throw Error('not invoked');};
 let snapshots=0,checks=0;
 const load=h.library.loadWorkspace;
 h.library.openSnapshot=async id=>{
  snapshots++;
  const workspace=await load(id);
  return {workspace,note:{documentId:workspace.notesDocumentId,title:'阅读笔记',defaultTitle:'阅读笔记',linked:false},noPdf:true};
 };
 h.library.loadWorkspace=async(...args)=>{checks++;return load(...args);};
 await h.feature.openWorkSource(W,A);await tick();
 assert.equal(snapshots,1);assert.equal(checks,1);
 assert.deepEqual(actions,[[],[]]);
 const pdf=h.active(W).element.querySelector<HTMLButtonElement>('[data-reader-pdf-action]')!;
 assert.equal(pdf.textContent,'绑定 PDF');
 assert.equal(pdf.disabled,false);
 // A normal window refocus must not fall back to two inventory scans.
 h.library.noteSelection=async()=>{throw Error('unexpected second lookup');};
 h.dom.window.dispatchEvent(new h.dom.window.Event('focus'));await tick();
 assert.equal(snapshots,2);assert.equal(checks,1);
 const reader=h.active(W);h.close(reader);await tick();
 h.library.loadWorkspace=async(...args)=>({...await load(...args),linkedNotesDocumentId:X});
 await assert.rejects(h.feature.openWorkSource(W,A));
 assert.equal(h.active(W).editors.length,0);
});

test('a direct opening delays the full material picker inventory until the materials tab is used',async t=>{
 const h=fixture();t.after(h.dispose);
 const scope=await h.context.load(W);
 let full=0;
 h.context.loadSelection=async()=>({...scope,materials:scope.materials.filter(m=>m.documentId===A)});
 h.context.load=async()=>{full++;return scope;};
 await h.feature.openWorkSource(W,A);await tick();
 const root=h.active(W).element;
 assert.equal(full,0);
 h.click(root,'[data-reader-tab=materials]');await tick();
 assert.equal(full,1);
 assert.equal(root.querySelectorAll('.reader-work-material-overview button').length,scope.materials.length);
});

test('an existing source may prefetch while a work tab opens, but a failed tab never creates a workspace',async t=>{
 const h=fixture();t.after(h.dispose);
 const first=await h.openReading(W,A);h.close(first);await tick();
 let reads=0,creates=0;
 const create=h.library.createWorkspace;
 h.library.createWorkspace=(...a)=>{creates++;return create(...a);};
 h.library.openSnapshot=async id=>{
   reads++;const workspace=await h.library.loadWorkspace(id);
   return {workspace,note:{documentId:workspace.notesDocumentId,title:'笔记',defaultTitle:'笔记',linked:false},noPdf:true};
 };
 h.sdk.openTab=async()=>{await tick();throw Error('tab failed');};
 await assert.rejects(h.feature.openWorkSource(W,A),/tab failed/);
 assert.equal(reads,1);
 await assert.rejects(h.feature.openWorkSource(W,B),/tab failed/);
 assert.equal(creates,0);
});

test('document-start positions use the smaller initial window, a recycled first visible block keeps its identity',async()=>{
 const {readingAnchor}=await import('../src/reader/reading-position.ts');
 const dom=new JSDOM('<section><div class="protyle-wysiwyg"><div data-node-id="'+A+'" data-node-index="0"></div></div></section>');
 const scroller=dom.window.document.querySelector('section')!,first=scroller.querySelector<HTMLElement>('[data-node-id]')!;
 first.getBoundingClientRect=()=>({top:0,bottom:30,height:30} as DOMRect);
 assert.equal(readingAnchor(scroller).anchor.blockId,null);
 first.dataset.nodeIndex='470';
 assert.equal(readingAnchor(scroller).anchor.blockId,A);
 first.dataset.nodeIndex='0';scroller.scrollTop=10;
 assert.equal(readingAnchor(scroller).anchor.blockId,A);
 dom.window.close();
});

test('parallel analysis progress reads only one preview at a time, then refreshes the newest',async t=>{
 const h=fixture();t.after(h.dispose);
 const doc={workId:W,sourceDocumentId:A,analysisVersion:2},pending:(()=>void)[]=[];
 let notify:(a:any,d:typeof doc)=>void=()=>{},reads=0;
 const analysis={subscribeSource:(_:string,__:string,fn:typeof notify)=>{notify=fn;return ()=>{};},mayHaveGuide:async()=>false,
  study:async()=>{reads++;await new Promise<void>(resolve=>pending.push(resolve));return {readyBatches:0,totalBatches:3,complete:false,chapters:[]};},
  subscribe:()=>()=>{},activity:()=>undefined,dispose(){}};
 (h.feature as any).articleWhole={source:{readPreparedDocument:async()=>doc},analysis};
 const c=await h.openReading(W,A);await tick();
 const send=(completed:number)=>notify({state:'running',startedAt:1,progress:{phase:'section',completed,total:6}},doc);
 send(1);send(2);send(3);await tick();
 assert.equal(reads,1);pending.shift()!();await tick();assert.equal(reads,2);
 send(4);h.close(c);pending.shift()!();await tick();assert.equal(reads,2);
});

test('a warm reading window is bounded, disposable, and specific to the verified root and anchor',async t=>{
 const {rememberReadingWindow,takeReadingWindow}=await import('../src/reader/reading-position.ts');
 const dom=new JSDOM('<div class="protyle-wysiwyg"></div>');t.after(()=>dom.window.close());
 const body=dom.window.document.querySelector('div')!,owner={};
 const id=(n:number)=>'20261201110000-b'+String(n).padStart(6,'0');
 for(let i=0;i<120;i++){const node=dom.window.document.createElement('div');node.dataset.nodeId=id(i);body.append(node);}
 rememberReadingWindow(owner,A,body.children[72] as HTMLElement);
 assert.equal(takeReadingWindow({},A,id(72)),undefined);
 assert.equal(takeReadingWindow(owner,B,id(72)),undefined);
 assert.equal(takeReadingWindow(owner,A,id(70)),undefined);
 const range=takeReadingWindow(owner,A,id(72))!;
 assert.deepEqual(range,{rootId:A,startId:id(64),endId:id(96),scrollTop:0});
 assert.equal(takeReadingWindow(owner,A,id(72)),undefined);
 rememberReadingWindow(owner,A,body.children[0] as HTMLElement);
 assert.equal(takeReadingWindow(owner,A,id(0))?.startId,id(0));
});

test('a background Work restores its saved book on reveal, or only the requested book on explicit entry',async t=>{
 const h=fixture();t.after(h.dispose);
 const original=await h.openReading(W,A);
 const data=structuredClone(original.data);
 h.close(original);await tick();
 const versions=h.library.version;
 let checks=0;
 h.library.version=async()=>{checks++;return versions();};
 const restored=h.restore(data);restored.element.classList.add('fn__none');await tick();
 assert.equal(checks,0);assert.equal(restored.editors.length,0);
 restored.element.classList.remove('fn__none');await tick();
 assert.equal(checks,1);assert.equal(restored.editors.length,2);assert.equal(h.editors.at(-2)!.root,A);
 h.close(restored);await tick();
 const before=h.editors.length;
 const target=h.restore(data);target.element.hidden=true;await tick();
 assert.equal(checks,1);assert.equal(target.editors.length,0);
 await h.feature.openWorkSource(W,B);await tick();
 assert.equal(checks,2);assert.equal(target.editors.length,2);
 assert.equal(h.editors.length,before+2);assert.equal(h.editors.at(-2)!.root,B);
 target.element.hidden=false;await tick();
 assert.equal(h.editors.length,before+2);assert.equal(h.active(W),target);
});


test('Reader layout follows a Work across articles and restores independently from another Work reading the same source',async t=>{
 const h=fixture();t.after(h.dispose);
 const one=await h.openReading(W,A),two=await h.openReading(V,A);
 const order=(reader:ReaderCustom)=>reader.element.querySelector<HTMLElement>('[data-reader-columns]')!.dataset.readerOrder;
 const width=(reader:ReaderCustom)=>reader.element.querySelector('[data-reader-divider=right]')!.getAttribute('aria-valuenow');
 h.click(one.element,'[data-reader-view="source-notes"]');await tick();
 h.click(one.element,'[data-reader-swap="0"]');await tick();
 assert.equal(order(one),'notes source');assert.equal(order(two),'source notes tools');
 two.element.querySelector('[data-reader-divider=right]')!.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'ArrowLeft'}));await tick();
 assert.equal(width(two),'380');
 await h.feature.openWorkSource(W,B);await tick();
 assert.equal(order(one),'notes source');
 assert.equal(order(two),'source notes tools');assert.equal(width(two),'380');
 h.close(one);h.close(two);await tick();
 const again=h.restore(one.data),other=h.restore(two.data);await tick();
 assert.equal(order(again),'notes source');assert.equal(order(other),'source notes tools');
 assert.equal(width(other),'380');
 h.click(again.element,'[data-reader-view="three-column"]');await tick();
 assert.equal(width(again),'360');
 for(const key of ['reader-v1-layout','reader-v1-view','reader-v1-note-view'])assert.equal(h.data.has(key),false);
});

test('native Work todos sit beside the workspace and save pending notes without restoring external task controls',async t=>{
 const calls:string[]=[];
 const h=fixture(undefined,{
   openWorkTodos:async(id,current)=>{assert.ok(current());calls.push('todos '+id);},
   openWorkTasks:async()=>{calls.push('unexpected external tasks');}
 },false,false);t.after(h.dispose);
 const reader=await h.openReading(V,A),root=reader.element;
 reader.editors[1].flushPendingTransactions=async()=>{calls.push('save');};
 assert.equal(root.querySelectorAll('[data-reader-open-work-tasks]').length,1);
 assert.equal(root.querySelector('[data-reader-work-task-button]'),null);
 assert.equal(root.querySelector('.reader-toolbar-menu [data-reader-open-work-tasks]'),null);
 const tasks=root.querySelector<HTMLButtonElement>('[data-reader-switch-workspace] + [data-reader-open-work-tasks]')!;
 assert.equal(tasks.textContent,'任务');
 assert.equal(tasks.getAttribute('aria-haspopup'),'dialog');
 tasks.click();await tick();
 assert.deepEqual(calls,['save','todos '+V]);
 h.click(root,'[data-reader-select-source]');await tick();
 assert.equal(root.querySelector('[data-reader-work-task]'),null);
});

function sidebarFixture(t: TestContext, ai?: ReaderFeatureOptions['ai'], openModelChat?: ReaderFeatureOptions['openModelChat'],openWorkTodos?:ReaderFeatureOptions['openWorkTodos']) {
  const sidebars = new ReadingSidebars();
  const h = fixture(ai, {sidebars,openModelChat,openWorkTodos});
  const doc = h.dom.window.document;
  const root = doc.createElement('section'), shell = doc.createElement('section');
  shell.innerHTML = '<header class="sac-header"></header><textarea>原文档的草稿</textarea>';
  root.append(shell);
  doc.body.append(root);
  let panel: HTMLElement | null = null;
  const select = (next: HTMLElement | null) => { panel=next; sidebars.sync(); };
  const toggle = (open: boolean) => { root.hidden=!open; sidebars.sync(); };
  const mount = (next: HTMLElement) => {
    panel=next;
    sidebars.mount({root,shell,foreground:()=>panel,ensureWork:()=>{},changed:()=>{},close:()=>toggle(false)});
  };
  t.after(()=>{sidebars.unmount(root);h.dispose();});
  return {...h, root, shell, select, toggle, mount, sidebars};
}

test('独立阅读侧栏的任务沿用当前工作区，切换工作区后旧请求不打开，两个入口共用保存锁',async t=>{
  const opened:string[]=[];
  const h=sidebarFixture(t,undefined,undefined,async(id,current)=>{assert.ok(current());opened.push(id);});
  const first=await h.openReading(W,A),second=await h.openReading(V,B);
  const entry='.reader-dock-header [data-sidebar-work] + [data-sidebar-todos]';
  h.mount(first.element);
  const old=h.root.querySelector<HTMLButtonElement>(entry)!;
  assert.equal(old.textContent,'任务');
  let release!:()=>void;
  first.editors[1].flushPendingTransactions=()=>new Promise<void>(resolve=>{release=resolve;});
  old.click();await tick();
  h.select(second.element);release();old.click();await tick();
  assert.deepEqual(opened,[]);
  let saves=0;
  second.editors[1].flushPendingTransactions=async()=>{saves++;};
  h.click(h.root,entry);h.click(second.element,'[data-reader-open-work-tasks]');await tick();
  assert.deepEqual(opened,[V]);assert.equal(saves,1);
  h.toggle(false);h.toggle(true);
  assert.equal(h.root.querySelectorAll(entry).length,1);
  second.editors[1].flushPendingTransactions=async()=>{throw Error('未保存的阅读笔记');};
  h.click(h.root,entry);await tick();
  assert.deepEqual(opened,[V]);assert.match(second.element.querySelector('[data-reader-status]')!.textContent!,/未保存的阅读笔记/);
});

test('shared sidebar moves a live Hermes run with its draft, session, material scope and single request', async t=>{
  const ai=await aiFixture();
  await ai.work.registerWork(W);
  const h=sidebarFixture(t,ai.serviceOptions);
  t.after(()=>ai.ai.dispose());
  const reader=await h.openReading(W,A),page=reader.element;
  const until=async (check:()=>boolean) => {
    const end=Date.now()+6000;
    while(!check()){assert.ok(Date.now()<end,'Hermes did not settle');await new Promise(r=>setTimeout(r,5));}
  };
  const start=page.querySelector<HTMLButtonElement>('[data-reader-ai-new]')!;
  await until(()=>!start.disabled);
  start.click();
  const chat=page.querySelector<HTMLSelectElement>('[data-reader-ai-chat]')!;
  const draft=page.querySelector<HTMLTextAreaElement>('[data-reader-ai-draft]')!;
  const send=page.querySelector<HTMLButtonElement>('[data-reader-ai-send]')!;
  const scope=page.querySelector<HTMLSelectElement>('[data-reader-ai-scope]')!;
  const tools=page.querySelector('[data-reader-right]')!;
  await until(()=>!!chat.value&&!draft.disabled);
  const id=chat.value;
  draft.value='请解释原文里的两条路径';
  draft.dispatchEvent(new h.dom.window.Event('input',{bubbles:true}));
  scope.value='none';
  scope.dispatchEvent(new h.dom.window.Event('change'));
  const editors=[...reader.editors];
  h.mount(page);
  assert.equal(h.root.querySelector('[data-reader-right]'),tools);
  assert.equal(h.root.querySelector('[data-reader-ai-draft]'),draft);
  assert.equal(scope.value,'none');
  assert.equal(h.root.querySelector('[data-reader-ai-chat]'),chat);
  assert.equal(chat.value,id);
  assert.equal(draft.value,'请解释原文里的两条路径');
  assert.equal(ai.calls.length,0);
  scope.value='document';
  scope.dispatchEvent(new h.dom.window.Event('change'));
  let finish!:()=>void;
  const held=new Promise<void>(done=>{finish=done;});
  ai.gate=()=>held;
  send.click();
  try {
    await until(()=>!!ai.calls.length);
    for(let i=0;i<12;i++) {
      h.toggle(false);
      assert.equal(page.querySelector('[data-reader-ai-chat]'),chat);
      h.toggle(true);
      assert.equal(h.root.querySelector('[data-reader-ai-send]'),send);
      assert.equal(chat.value,id);
    }
    assert.equal(ai.calls.length,1);
    assert.equal(ai.calls[0].id,id);
    assert.deepEqual(ai.captured,[A]);
    assert.match(ai.calls[0].text,/只有原文/);
    assert.deepEqual(ai.stops,[]);
  } finally {finish();}
  await until(()=>!!h.root.querySelector('[data-reader-ai-history]')?.textContent?.includes('合成回答'));
  assert.equal(ai.creates.length,1);
  assert.equal(ai.calls.length,1);
  assert.deepEqual(reader.editors,editors);
  assert.equal(h.shell.querySelector('textarea')!.value,'原文档的草稿');
  h.sidebars.unmount(h.root);
  assert.equal(page.querySelector('[data-reader-right]'),tools);
  assert.equal(h.root.querySelector('[data-reading-sidebar]'),null);
});

test('shared sidebar preserves the original model panel and editors across every layout and document detour',async t=>{
  const {views,openModelChat}=modelMounts(),h=sidebarFixture(t,undefined,openModelChat);
  const reader=await h.openReading(W,A),page=reader.element;
  h.click(page,'[data-reader-chat-mode=model]');await tick();
  const editors=[...reader.editors],tools=page.querySelector('[data-reader-right]')!;
  const qa=page.querySelector('[data-reader-panel=ai]')!;
  const input=page.ownerDocument.createElement('textarea');
  input.value='未发送的模型问题';views[0].host.append(input);
  h.mount(page);
  const work=h.root.querySelector<HTMLElement>('[data-reading-sidebar]')!;
  assert.equal(work.dataset.work,W);
  assert.equal(work.dataset.source,A);
  assert.equal(h.shell.hidden,true);
  for(const mode of ['source-map','source-notes','three-column']){
    h.click(page,'button[data-reader-view="'+mode+'"]');await tick();
    assert.equal(h.root.querySelector('[data-reader-panel=ai]'),qa);
    assert.equal(page.contains(tools),mode==='source-map');
    assert.ok(views[0].context.current());
    assert.equal(views.length,1);
    assert.equal(views[0].disposed,false);
    assert.equal(input.value,'未发送的模型问题');
    assert.deepEqual(reader.editors,editors);
  }
  h.click(h.root,'[data-sidebar-document]');
  assert.equal(h.shell.hidden,false);
  assert.equal(page.querySelector('[data-reader-right]'),tools);
  assert.equal(h.shell.querySelector('textarea')!.value,'原文档的草稿');
  h.click(h.root,'[data-sidebar-reading]');
  assert.equal(h.root.querySelector('[data-reader-panel=ai]'),qa);
  h.close(reader);
  assert.ok(views[0].disposed);
  assert.equal(h.shell.hidden,false);
  assert.equal(h.root.querySelector('[data-reading-sidebar]'),null);
  assert.ok(!qa.isConnected);
});

test('shared sidebar distinguishes works with the same source, commits only verified changes and rejects copied tab identities',async t=>{
  const {openModelChat}=modelMounts();
  const h=sidebarFixture(t,undefined,openModelChat);
  const first=await h.openReading(W,A),second=await h.openReading(V,A);
  const one=first.element.querySelector('[data-reader-right]')!,two=second.element.querySelector('[data-reader-right]')!;
  h.mount(first.element);
  assert.ok(h.root.contains(one));
  h.select(second.element);
  assert.equal(h.root.querySelector('[data-sidebar-work]')!.textContent,'合成工作乙');
  assert.ok(h.root.contains(two));assert.ok(first.element.contains(one));
  const clone=first.element.cloneNode() as HTMLElement;
  first.element.after(clone);h.select(clone);
  assert.equal(h.shell.hidden,false);assert.ok(second.element.contains(two));
  h.select(first.element);
  await assert.rejects(h.feature.openWorkSource(W,X));
  assert.ok(h.root.contains(one));
  assert.equal(h.root.querySelector<HTMLElement>('[data-reading-sidebar]')!.dataset.source,A);
  await h.feature.openWorkSource(W,B);await tick();
  assert.equal(h.root.querySelector<HTMLElement>('[data-reading-sidebar]')!.dataset.source,B);
  assert.ok(!one.isConnected);
  h.select(null);assert.equal(h.shell.hidden,false);
  assert.equal(h.root.querySelector('[data-reading-sidebar]'),null);
});

test('shared sidebar keeps the directory during the transient narrow frame when SiYuan closes the dock',async t=>{
  const ai=await aiFixture();await ai.work.registerWork(W);
  const h=sidebarFixture(t,ai.serviceOptions);t.after(()=>ai.ai.dispose());
  const reader=await h.openReading(W,A),page=reader.element;
  const stage=page.querySelector<HTMLElement>('[data-reader-workspace]')!;
  const search=stage.querySelector<HTMLInputElement>('[data-reader-ai-search]')!;
  assert.ok(search);
  search.value='未完成的查找';
  h.mount(page);
  let width=905;
  Object.defineProperty(stage,'clientWidth',{configurable:true,get:()=>width});
  h.toggle(false);
  assert.equal(stage.querySelector('[data-reader-ai-search]'),search);
  assert.equal(stage.querySelector<HTMLElement>('[data-reader-panel=ai]')!.hidden,false);
  width=1300;
  h.toggle(true);
  assert.equal(h.root.querySelector('[data-reader-ai-search]'),search);
  assert.equal(search.value,'未完成的查找');
});

test('shared sidebar restores the query after closing the dock and hiding questions in source-notes',async t=>{
  const ai=await aiFixture();await ai.work.registerWork(W);
  const h=sidebarFixture(t,ai.serviceOptions);t.after(()=>ai.ai.dispose());
  const reader=await h.openReading(W,A),page=reader.element;
  h.mount(page);
  const search=()=>h.root.querySelector<HTMLInputElement>('[data-reader-ai-search]');
  const ready=async()=>{
    const end=Date.now()+3000;
    while(!search()||h.root.querySelector<HTMLButtonElement>('[data-reader-ai-refresh]')?.disabled){
      assert.ok(Date.now()<end,'directory did not settle');await tick();
    }
    return search()!;
  };
  const input=await ready();
  input.value='阅读';input.dispatchEvent(new h.dom.window.Event('input'));
  h.toggle(false);
  h.click(page,'button[data-reader-view="source-notes"]');await tick();
  assert.equal(input.isConnected,false);
  h.toggle(true);
  const reopened=await ready();
  assert.notEqual(reopened,input);
  assert.equal(reopened.value,'阅读');
  assert.deepEqual(ai.calls,[]);
});

test('a hidden reading tab skips guide previews, then refreshes the source once on reveal',async t=>{
 const h=fixture();t.after(h.dispose);
 const doc={workId:W,sourceDocumentId:A,analysisVersion:2};
 let notify:(a:any,d:typeof doc)=>void=()=>{},previews=0,checks=0,refreshes=0;
 const snapshot=()=>({readyBatches:0,totalBatches:4,complete:false,chapters:[]});
 const analysis={subscribeSource:(_:string,__:string,fn:typeof notify)=>{notify=fn;return ()=>{};},
  mayHaveGuide:async()=>++checks>1,
  study:async()=>{refreshes++;return snapshot();},
  previewStudy:async()=>{previews++;return snapshot();},
  subscribe:()=>()=>{},activity:()=>undefined,dispose(){}};
 (h.feature as any).articleWhole={source:{readPreparedDocument:async()=>doc},analysis};
 const c=await h.openReading(W,A);await tick();
 const send=(completed:number)=>notify({state:'running',startedAt:1,progress:{phase:'section',completed,total:5}},doc);
 send(1);await tick();assert.equal(previews,1);
 c.element.hidden=true;await tick();
 send(2);send(3);send(4);await tick();
 assert.equal(previews,1);assert.equal(refreshes,0);
 c.element.hidden=false;await tick();
 assert.equal(refreshes,1);assert.equal(previews,1);
});

test('task navigation returns to the original source in its own Work without generation or replacing other Work editors',async t=>{
 const ai=await aiFixture();await ai.work.registerWork(W);await ai.work.registerWork(V);
 const h=fixture(ai.serviceOptions,{},true);t.after(h.dispose);
 const tasks=(h.feature as unknown as {tasks:ReaderAiTasks}).tasks;
 const work=await h.openReading(W,A),workspace=[...h.native.values()].find(ws=>ws.sourceDocumentId===A)!;
 const other=await h.openReading(V,A),otherEditors=[...other.editors];
 const draft={workId:W,sourceDocumentId:A,workspaceId:workspace.workspaceId,sourceTitle:'内部 A',state:'pending' as const,operationId:crypto.randomUUID(),
   agent:{agentId:'agent',profile:'default',name:'合成',installId:null,connectionId:'hermes-a2a-local',identity:'f'.repeat(64)}};
 let updates=0;
 const off=h.feature.observeAiTasks(()=>{updates++;});
 tasks.map(draft);await tick();off();
 assert.equal(updates,1);
 const [task]=h.feature.aiTasks();
 assert.equal(task.workTitle,'合成工作甲');
 await h.feature.openWorkSource(W,B);await tick();
 const active=()=>(h.data.get('reader-work-v1-'+W) as {activeSourceId:string}).activeSourceId;
 assert.equal(active(),B);
 await h.feature.openAiTask(task.id);await tick();
 assert.equal(active(),A);
 assert.equal(work.element.querySelector('[data-reader-map-mode="ai"]')?.getAttribute('aria-selected'),'true');
 assert.deepEqual(other.editors,otherEditors);
 await assert.rejects(h.feature.pauseAiTask(task.id));await assert.rejects(h.feature.resumeAiTask(task.id));
 await h.feature.openWorkSource(W,B);await tick();
 h.scopes.get(W)!.materials=h.scopes.get(W)!.materials.filter(row=>row.documentId!==A);
 await assert.rejects(h.feature.openAiTask(task.id));assert.equal(active(),B);
 assert.deepEqual(other.editors,otherEditors);assert.equal(ai.calls.length,0);
 tasks.discardMap(W,draft.operationId);await tick();
 assert.equal(updates,1);await assert.rejects(h.feature.openAiTask(task.id));
});

test('a Hermes answer task reopens the original Work, source and conversation without a second send',async t=>{
 const ai=await aiFixture();await ai.work.registerWork(W);
 const h=fixture(ai.serviceOptions);t.after(()=>{h.dispose();ai.ai.dispose();});
 const reader=await h.openReading(W,A);
 const service=(h.feature as unknown as {ai:import('../src/reader/ai-service.ts').ReaderAiService}).ai;
 const first=await service.create(W,'serve-local');
 await service.draft(W,first.id,'仅此一次的提问');
 await service.send(W,first.id,A,'document');
 const [task]=h.feature.aiTasks();assert.equal(task.state,'done');
 await service.create(W,'serve-local');
 await h.feature.openWorkSource(W,B);await tick();
 await h.feature.openAiTask(task.id);await tick();
 assert.equal((h.data.get('reader-work-v1-'+W) as {activeSourceId:string}).activeSourceId,A);
 assert.equal(reader.element.querySelector<HTMLSelectElement>('[data-reader-ai-chat]')?.value,first.id);
 assert.match(reader.element.querySelector('[data-reader-ai-history]')?.textContent??'',/合成回答/);
 assert.equal(ai.calls.length,1);
});


test('restored question checks the original reader binding and request without creating records or sending again',async t=>{
 const ai=await aiFixture();await ai.work.registerWork(W);
 const taskLabels=async(ids:string[])=>new Map(ids.map(id=>[id,{title:'可见资料'}]));
 const first=fixture(ai.serviceOptions,{taskLabels});
 await first.openReading(W,A);
 const service=(first.feature as unknown as {ai:import('../src/reader/ai-service.ts').ReaderAiService}).ai;
 const chat=await service.create(W,'serve-local');
 ai.mode='unknown';
 await service.draft(W,chat.id,'测试未确认的请求');
 await service.send(W,chat.id,A,'document');await tick();
 assert.equal(ai.calls.length,1);
 const saved=structuredClone(first.data),docs=structuredClone(first.native);
 first.dispose();
 const h=fixture(ai.serviceOptions,{taskLabels});t.after(()=>{h.dispose();ai.ai.dispose();});
 for(const [k,v] of saved)h.data.set(k,v);
 for(const [k,v] of docs)h.native.set(k,v);
 await h.feature.restoreAiTasks();
 const [task]=h.feature.aiTasks();assert.ok(task.restored);
 assert.equal(h.opens.length,0);assert.equal(h.searches,0);
 const record=h.data.get('reader-work-v1-'+W);
 h.data.delete('reader-work-v1-'+W);
 await assert.rejects(h.feature.openAiTask(task.id));
 assert.equal(h.opens.length,0);assert.equal(h.native.size,docs.size);
 h.data.set('reader-work-v1-'+W,record);
 h.scopes.get(W)!.materials=h.scopes.get(W)!.materials.filter(row=>row.documentId!==A);
 await assert.rejects(h.feature.openAiTask(task.id));assert.equal(h.opens.length,0);
 h.scopes.get(W)!.materials.push({documentId:A,title:'原资料',taskIds:[],kind:'child'});
 await h.feature.openAiTask(task.id);await tick();
 assert.equal(h.opens.length,1);assert.equal(h.native.size,docs.size);assert.equal(ai.calls.length,1);
});

type Activity = Parameters<NonNullable<ReaderFeatureOptions['onReadingActivity']>>[0];
test('reading activity belongs to a visible, published editor root and rolls over on interaction without polling',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date(2026,11,24,23,59).getTime()});
 const events:Activity[]=[],roots:HTMLElement[]=[];
 const h=fixture(undefined,{onReadingActivity:(entry,root)=>{events.push(entry);roots.push(root);throw Error('日志不可用');}});
 t.after(h.dispose);
 await h.feature.openWorkSource(W,A);
 const reader=h.active(W),node=reader.element.querySelector<HTMLElement>('[data-reader-workspace]')!;
 assert.deepEqual(events,[{kind:'reading',sourceId:A,workspaceId:node.dataset.readerWorkspace,workId:W,title:'内部 A',material:'document'}]);
 assert.equal(roots[0],node);assert.ok(node.querySelector('[data-reader-notes-editor]'));
 const interact=()=>node.dispatchEvent(new h.dom.window.Event('pointerdown',{bubbles:true}));
 interact();interact();await tick();assert.equal(events.length,1);
 t.mock.timers.tick(120000);
 node.style.width='75%';await tick();assert.equal(events.length,1,'time and layout alone do not imply reading');
 reader.element.hidden=true;interact();await tick();assert.equal(events.length,1);
 reader.element.hidden=false;await tick();
 interact();interact();assert.equal(events.length,2);
 await assert.rejects(h.feature.openWorkSource(W,B,undefined,async()=>{throw Error('未能核验');}));
 assert.equal(events.length,2,'a staged editor was never selected');
 await h.feature.openWorkSource(W,B);
 assert.deepEqual(events.map(e=>e.sourceId),[A,A,B]);assert.notEqual(roots[2],node);
 t.mock.timers.tick(86400000);interact();assert.equal(events.length,3);
 const other=h.restore({workspaceId:events[0].workspaceId});other.element.hidden=true;
 await tick();assert.equal(events.length,3);
 other.element.hidden=false;await tick();
 assert.equal(events.length,4);assert.equal(roots[3],other.element);assert.equal(events[3].workId,undefined);
});
test('the reading calendar can open a prior article while latest-reading shortcuts stay pinned to the last source',async t=>{
 const events:Activity[]=[];
 const h=fixture(undefined,{onReadingActivity:e=>{events.push(e);}});t.after(h.dispose);
 await h.feature.openWorkSource(W,A);
 const first=events[0],latest=await h.feature.recentReading(W,()=> '内部 A');
 assert.ok(first);assert.ok(latest);
 await h.feature.openWorkSource(W,B);
 await assert.rejects(h.feature.resumeReading(W,latest,()=>true));
 let openedSnapshot=0;
 h.library.openSnapshot=async(id,operation,source)=>{
   ++openedSnapshot;
   const workspace=await h.library.loadWorkspace(id,operation,source);
   return {workspace,note:{documentId:workspace.notesDocumentId,title:'阅读笔记',defaultTitle:'阅读笔记',linked:false},noPdf:true};
 };
 h.library.createWorkspace=async()=>assert.fail('history must never create a reader binding');
 await h.feature.reopenReadingActivity(first,()=>false);
 assert.equal(h.active(W).editors.length,2);assert.equal(events.length,2);
 await h.feature.reopenReadingActivity(first,()=>true);
 assert.deepEqual(events.map(e=>e.sourceId),[A,B,A]);assert.equal(openedSnapshot,1);
 assert.equal((await h.feature.recentReading(W,()=> '资料'))?.sourceId,A);
 const before=h.opens.length,key='reader-work-v1-'+W;
 const state=structuredClone(h.data.get(key)) as {bindings:Record<string,{workspaceId:string|null}>};
 state.bindings[B].workspaceId=null;h.data.set(key,state);
 await assert.rejects(h.feature.reopenReadingActivity(events[1],()=>true));
 await assert.rejects(h.feature.reopenReadingActivity({...first,workId:V},()=>true));
 await assert.rejects(h.feature.reopenReadingActivity({...first,sourceId:B},()=>true));
 await assert.rejects(h.feature.reopenReadingActivity({...first,workId:undefined,sourceId:B},()=>true));
 h.scopes.get(W)!.materials=h.scopes.get(W)!.materials.filter(row=>row.documentId!==A);
 await assert.rejects(h.feature.reopenReadingActivity(first,()=>true));
 assert.equal(h.opens.length,before);assert.equal(h.native.size,2);assert.equal(events.length,3);
});
test('reading history checks PDF identity and switches to the recorded material',async t=>{
 const events:Activity[]=[];
 const h=fixture(undefined,{onReadingActivity:e=>{events.push(e);}});t.after(h.dispose);
 h.library.readPdfAttachment=async id=>id===A?{sourceDocumentId:A,attachmentDocumentId:'20261201000000-attach1',fileName:'资料甲.pdf',assetPath:'assets/a.pdf'}:null;
 await h.feature.openWorkSource(W,A,undefined,undefined,'pdf');await tick();
 assert.equal(events.length,1);assert.equal(events[0].material,'pdf');assert.equal(events[0].title,'资料甲.pdf');
 await h.feature.openWorkSource(W,A,undefined,undefined,'document');await tick();
 assert.deepEqual(events.map(e=>e.material),['pdf','document']);
 await h.feature.openWorkSource(W,B);h.close(h.active(W));
 await h.feature.reopenReadingActivity(events[0],()=>true);await tick();
 assert.equal(events.length,4);assert.equal(events.at(-1)?.material,'pdf');
 h.library.readPdfAttachment=async()=>null;
 const before=h.opens.length;
 await assert.rejects(h.feature.reopenReadingActivity(events[0],()=>true));
 assert.equal(h.opens.length,before);assert.equal(events.length,4);
});

test('calendar reopening cannot recreate a binding lost while the native tab is focusing',async t=>{
 const events:Activity[]=[];
 const h=fixture(undefined,{onReadingActivity:e=>{events.push(e);}});t.after(h.dispose);
 await h.feature.openWorkSource(W,A);await h.feature.openWorkSource(W,B);
 const reader=h.active(W),editors=reader.editors.slice(),focus=h.sdk.openTab;
 const key='reader-work-v1-'+W;
 let creations=0;
 h.library.createWorkspace=async()=>{++creations;throw Error('不应新建笔记');};
 h.sdk.openTab=async options=>{
   const tab=await focus(options),state=structuredClone(h.data.get(key)) as {bindings:Record<string,unknown>};
   delete state.bindings[A];h.data.set(key,state);
   return tab;
 };
 await assert.rejects(h.feature.reopenReadingActivity(events[0],()=>true));
 assert.equal(creations,0);assert.equal(h.native.size,2);
 assert.equal((await h.feature.recentReading(W,()=> '乙'))?.sourceId,B);
 assert.deepEqual(reader.editors,editors);
 assert.deepEqual(events.map(e=>e.sourceId),[A,B]);
});

test('calendar opens an existing article without a Work and waits for its hidden editor before publishing',async t=>{
 const events:Activity[]=[],roots:HTMLElement[]=[];
 const h=fixture(undefined,{onReadingActivity:async(e,node)=>{events.push(e);roots.push(node);throw Error('记录被禁用');}});t.after(h.dispose);
 const {workspaceId}=await h.library.createWorkspace(A,'独立阅读',crypto.randomUUID());
 const entry:Activity={kind:'reading',sourceId:A,workspaceId,title:'原始标题',material:'document'};
 const restored=h.restore({workspaceId});restored.element.hidden=true;
 await h.feature.reopenReadingActivity(entry,()=>true);await tick();
 assert.equal(events.length,0);assert.equal(h.native.size,1);
 restored.element.hidden=false;await tick();assert.equal(events.length,1);
 assert.equal(roots[0],restored.element);assert.deepEqual(events[0],{...entry,title:'内部 A'});
 h.close(restored);await tick();
 await h.feature.reopenReadingActivity(entry,()=>true);await tick();
 assert.equal(events.length,2);assert.notEqual(roots[1],roots[0]);
 assert.equal(h.data.has('reader-work-v1-'+W),false);
});

type ShelfReading = Parameters<NonNullable<ReaderFeatureOptions['onShelfReading']>>[0];
test('shelf reopens a prior book in its own Work with the selected notebook and both reading positions',async t=>{
 const events:ShelfReading[]=[],{views,openModelChat}=modelMounts();
 const h=fixture(undefined,{openModelChat,onShelfReading:entry=>{events.push(entry);}});t.after(h.dispose);
 const reader=await h.openReading(W,A),first=events[0];
 assert.equal(first.sourceId,A);assert.equal(first.workId,W);assert.ok(first.operationId);
 const notebook='20261119000000-book001';
 h.native.get(first.workspaceId)!.linkedNotesDocumentId=notebook;
 h.library.openSnapshot=async(id,operation,source)=>{
   const workspace=await h.library.loadWorkspace(id,operation,source);
   return {workspace,note:{documentId:workspace.linkedNotesDocumentId??workspace.notesDocumentId,
     title:'我的摘录',defaultTitle:'阅读笔记',linked:!!workspace.linkedNotesDocumentId},noPdf:true};
 };
 await h.feature.openWorkSource(W,B);
 await h.feature.openWorkSource(W,A);
 assert.deepEqual(h.editors.filter(e=>!e.destroyed).map(e=>e.root),[A,notebook]);
 reader.editors[0].protyle.contentElement!.scrollTop=315;
 reader.editors[1].protyle.contentElement!.scrollTop=89;
 await h.feature.openWorkSource(W,B);h.close(reader);
 await h.feature.openWorkSource(V,A);
 const other=events.at(-1)!;assert.notEqual(first.workspaceId,other.workspaceId);
 const count=h.native.size;let pdfReads=0;
 h.library.createWorkspace=async()=>assert.fail('shelf must never create documents');
 h.library.readPdfAttachment=async()=>{pdfReads++;return null;};
 await h.feature.reopenShelfReading(first,()=>true);await tick();
 const restored=h.active(W);
 assert.deepEqual(events.at(-1),first);
 assert.deepEqual(restored.editors.map(editor=>h.editors.find(e=>e.editor===editor)?.root),[A,notebook]);
 assert.deepEqual(restored.editors.map(e=>e.protyle.contentElement!.scrollTop),[315,89]);
 assert.equal(restored.element.querySelector('[data-reader-note-title]')?.textContent,'我的摘录');
 assert.equal(h.native.size,count);assert.equal(h.writes,0);assert.equal(h.searches,0);
 assert.equal(pdfReads,0);assert.equal(views.length,0);
});
test('shelf rejects a stale operation, missing binding or moved source, and only the most recent request can activate',async t=>{
 const events:ShelfReading[]=[];
 const h=fixture(undefined,{onShelfReading:entry=>{events.push(entry);}});t.after(h.dispose);
 await h.feature.openWorkSource(W,A);await h.feature.openWorkSource(W,B);
 const [first,second]=events,opens=h.opens.length,reader=h.active(W),editors=reader.editors.slice();
 h.library.createWorkspace=async()=>assert.fail('a stale shelf item is never a creation request');
 await h.feature.reopenShelfReading(first,()=>false);
 await assert.rejects(h.feature.reopenShelfReading({...first,operationId:crypto.randomUUID()},()=>true));
 await assert.rejects(h.feature.reopenShelfReading({...first,sourceId:B},()=>true));
 await assert.rejects(h.feature.reopenShelfReading({...first,workId:V},()=>true));
 const scope=h.scopes.get(W)!,materials=scope.materials;
 scope.materials=materials.filter(m=>m.documentId!==A);
 await assert.rejects(h.feature.reopenShelfReading(first,()=>true));scope.materials=materials;
 assert.equal(h.opens.length,opens);assert.deepEqual(reader.editors,editors);assert.equal(events.length,2);
 let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;}),load=h.library.loadWorkspace;
 h.library.loadWorkspace=async(...args)=>{if(args[0]===first.workspaceId)await gate;return load(...args);};
 const previous=h.feature.reopenShelfReading(first,()=>true);await tick();
 await h.feature.reopenShelfReading(second,()=>true);release();await previous;
 assert.deepEqual(reader.editors,editors);assert.deepEqual(events.map(e=>e.sourceId),[A,B,B]);
 const key='reader-work-v1-'+W,focus=h.sdk.openTab;
 h.sdk.openTab=async options=>{
   const tab=await focus(options),state=structuredClone(h.data.get(key)) as {bindings:Record<string,unknown>};
   delete state.bindings[A];h.data.set(key,state);
   return tab;
 };
 await assert.rejects(h.feature.reopenShelfReading(first,()=>true));
 assert.deepEqual(reader.editors,editors);assert.equal(h.native.size,2);assert.equal(events.length,3);
});
test('shelf follows the saved material and PDF page, and refuses a replacement attachment',async t=>{
 const events:ShelfReading[]=[];
 const h=fixture(undefined,{onShelfReading:entry=>{events.push(entry);}});t.after(h.dispose);
 let attachmentDocumentId='20261201000000-attach1';
 h.library.readPdfAttachment=async id=>id===A?{sourceDocumentId:A,attachmentDocumentId,fileName:'讲义.pdf',assetPath:'assets/a.pdf'}:null;
 await h.feature.openWorkSource(W,A,undefined,undefined,'document');
 const reader=h.active(W),first=events[0];
 h.click(reader.element,'[data-reader-pdf-action]');await tick();
 assert.deepEqual(events.map(e=>e.material),['document','pdf']);
 reader.element.querySelector<HTMLInputElement>('[data-reader-pdf-page]')!.value='28';
 reader.element.querySelector('form[data-reader-pdf-jump]')!.dispatchEvent(new h.dom.window.Event('submit',{cancelable:true}));
 await tick();h.close(reader);await tick();
 h.library.createWorkspace=async()=>assert.fail('no new workspace on resume');
 await h.feature.reopenShelfReading(first,()=>true);await tick();
 assert.equal(events.at(-1)?.title,'讲义.pdf');
 assert.equal(h.active(W).element.querySelector('[data-reader-pdf-frame]')?.getAttribute('src'),'/assets/a.pdf#page=28');
 const opens=h.opens.length;attachmentDocumentId='20261201000000-attach2';
 await assert.rejects(h.feature.reopenShelfReading(first,()=>true));
 assert.equal(h.opens.length,opens);assert.equal(h.native.size,1);
});
test('shelf recency only follows visible publications, including a standalone workspace returning to the foreground',async t=>{
 const events:ShelfReading[]=[];
 const h=fixture(undefined,{onShelfReading:entry=>{events.push(entry);throw Error('书架暂不可用');}});t.after(h.dispose);
 const {workspaceId}=await h.library.createWorkspace(A,'独立阅读',crypto.randomUUID());
 const reader=h.restore({workspaceId});reader.element.hidden=true;
 await h.feature.reopenShelfReading({workspaceId,sourceId:A},()=>true);await tick();
 assert.deepEqual(events,[]);
 reader.element.hidden=false;await tick();
 const original={sourceId:A,workspaceId,title:'内部 A',material:'document'};
 assert.deepEqual(events,[original]);
 reader.element.style.width='70%';await tick();assert.equal(events.length,1);
 reader.element.hidden=true;await tick();reader.element.hidden=false;await tick();
 assert.deepEqual(events,[original,original]);h.close(reader);
 await h.feature.reopenShelfReading({workspaceId,sourceId:A},()=>true);await tick();
 assert.deepEqual(events,[original,original,original]);assert.equal(h.data.has('reader-work-v1-'+W),false);
 await assert.rejects(h.feature.openWorkSource(W,B,undefined,async()=>{throw Error('验证失败');}));
 assert.equal(events.length,3);
});
test('shelf does not record the old article briefly exposed while focusing a background Work tab',async t=>{
 const events:ShelfReading[]=[];
 const h=fixture(undefined,{onShelfReading:e=>{events.push(e);}});t.after(h.dispose);
 await h.feature.openWorkSource(W,A);await h.feature.openWorkSource(W,B);
 const reader=h.active(W),focus=h.sdk.openTab;
 reader.element.hidden=true;await tick();
 h.sdk.openTab=async options=>{
   reader.element.hidden=false;await tick();return focus(options);
 };
 await h.feature.reopenShelfReading(events[0],()=>true);await tick();
 assert.deepEqual(events.map(e=>e.sourceId),[A,B,A]);
});
test('a PDF replaced during shelf tab focus cannot displace the current book and its notes',async t=>{
 const events:ShelfReading[]=[];
 const h=fixture(undefined,{onShelfReading:e=>{events.push(e);}});t.after(h.dispose);
 let attachmentDocumentId='20261201000000-attach1';
 h.library.readPdfAttachment=async id=>id===A?{sourceDocumentId:A,attachmentDocumentId,fileName:'讲义.pdf',assetPath:'assets/a.pdf'}:null;
 await h.feature.openWorkSource(W,A,undefined,undefined,'pdf');
 await h.feature.openWorkSource(W,B,undefined,undefined,'document');
 const reader=h.active(W),editors=reader.editors.slice(),focus=h.sdk.openTab;
 h.sdk.openTab=async options=>{
   const tab=await focus(options);attachmentDocumentId='20261201000000-attach2';return tab;
 };
 await assert.rejects(h.feature.reopenShelfReading(events[0],()=>true),/PDF/);
 assert.equal(reader.editors[0]===editors[0],true,'the current source editor must stay mounted');
 assert.equal(reader.editors[1]===editors[1],true);
 assert.equal((await h.feature.recentReading(W,()=> '乙'))?.sourceId,B);
 assert.deepEqual(events.map(e=>e.sourceId),[A,B]);
});

test('Reader toolbar and command open the shelf under their existing IDs, preserving the explicit Work chooser',async t=>{
 const identity=pluginIdentity('siyuan-ai-collab');
 let visits=0;
 const h=fixture(undefined,{openShelf:async()=>{visits++;}});t.after(h.dispose);
 h.feature.onLayoutReady();h.feature.onLayoutReady();
 assert.equal(h.buttons.length,1);assert.equal(h.commands.length,1);
 const [button]=h.buttons,[command]=h.commands;
 assert.equal(button.id,identity.readerToolbarId);assert.equal(command.langKey,identity.readerCommand);
 assert.equal(button.title,identity.displayName+' · 书架');assert.equal(command.langText,button.title);
 button.callback();command.callback();await tick();
 assert.equal(visits,2);assert.equal(h.opens.length,0);
 await h.feature.open();await tick();
 assert.equal(visits,2);assert.equal(h.opens.length,1);
 assert.deepEqual(h.opens[0].custom.data,{workspaceId:null});
 h.feature.dispose();button.callback();command.callback();await tick();assert.equal(visits,2);
});
test('Reader toolbar and command retain the Work chooser when a shelf is not connected',async t=>{
 const h=fixture();t.after(h.dispose);h.feature.onLayoutReady();
 const [button]=h.buttons,[command]=h.commands;
 assert.match(button.title,/选择阅读项目/);assert.equal(command.langText,button.title);
 button.callback();await tick();command.callback();await tick();
 assert.deepEqual(h.opens.map(o=>o.custom.data),[{workspaceId:null},{workspaceId:null}]);
});

test('return to shelf saves the current book, preserving the separate Work and article pickers',async t=>{
 let visits=0,details=0;
 const h=fixture(undefined,{openShelf:async()=>{visits++;},openWorkDetail:async()=>{details++;}});t.after(h.dispose);
 const reader=await h.openReading(W,A),root=reader.element;
 const picker=root.querySelector<HTMLButtonElement>('.reader-toolbar > [data-reader-picker]')!;
 assert.equal(picker.textContent,'返回书架');assert.equal(picker.title,'返回书架');
 const workspaceId=root.querySelector<HTMLElement>('[data-reader-workspace]')!.dataset.readerWorkspace!;
 reader.editors[0].protyle.contentElement!.scrollTop=237;
 reader.editors[1].flushPendingTransactions=async()=>{throw Error('笔记保存失败');};
 picker.click();await tick();assert.equal(visits,0);
 assert.match(root.querySelector('[data-reader-status]')!.textContent!,/笔记保存失败/);
 reader.editors[1].flushPendingTransactions=async()=>{};
 picker.click();await tick();assert.equal(visits,1);
 assert.equal((await h.feature.savedShelfPosition(workspaceId)).sourcePosition.scrollTop,237);
 h.click(root,'[data-reader-open-work-detail]');await tick();assert.equal(details,1);
 h.click(root,'[data-reader-select-source]');await tick();assert.ok(root.querySelector('[data-reader-work-materials]'));
 h.click(root,'[data-reader-material-close]');
 h.click(root,'[data-reader-switch-workspace]');await tick();assert.ok(root.querySelector('[data-reader-work-switcher]'));
 h.click(root,'[data-reader-work-switch-close]');
 await h.feature.openWorkSource(W,A,{label:'返回任务',open:async()=>{}});await tick();
 assert.equal(root.querySelector('.reader-toolbar > [data-reader-return]')?.textContent,'返回任务');
 assert.equal(root.querySelector('.reader-toolbar-menu [data-reader-picker]')?.textContent,'返回书架');
 const standalone=h.restore({workspaceId}).element;await tick();
 assert.equal(standalone.querySelector('[data-reader-picker]')?.textContent,'返回书架');
 h.click(standalone,'[data-reader-select-source]');await tick();h.click(standalone,'[data-reader-source-cancel]');
 h.click(standalone,'[data-reader-switch-workspace]');await tick();h.click(standalone,'[data-reader-workspace-cancel]');
 assert.equal(visits,1);
 h.click(standalone,'[data-reader-picker]');await tick();assert.equal(visits,2);
 assert.equal(h.native.size,1);
});

test('an empty Work and a failed standalone tab both offer the shelf without losing material selection',async t=>{
 let visits=0;
 const h=fixture(undefined,{openShelf:async()=>{visits++;}});t.after(h.dispose);
 await h.feature.openWork(W);await tick();const root=h.active(W).element;
 h.click(root,'[data-reader-material-close]');
 assert.equal(root.querySelector('[data-reader-picker]')?.textContent,'返回书架');
 h.click(root,'[data-reader-picker]');await tick();assert.equal(visits,1);
 h.click(root,'[data-reader-select-source]');await tick();assert.ok(root.querySelector('[data-reader-work-materials]'));
 h.library.loadWorkspace=async()=>{throw Error('原记录已失效');};
 const broken=h.restore({workspaceId:'20261119000000-lost001'}).element;await tick();
 assert.equal(broken.querySelector('[data-reader-picker]')?.textContent,'返回书架');
 h.click(broken,'[data-reader-picker]');await tick();assert.equal(visits,2);
 assert.equal(h.native.size,0);
});

test('resume stays on the saved paragraph when a restored EPUB tab becomes visible, without undoing a user scroll',()=>{
  let blockY=2027;
  const view={
    clientHeight:774,clientWidth:350,scrollTop:0,
    getBoundingClientRect:()=>({top:0}),
    querySelector:()=>({getBoundingClientRect:()=>({top:blockY-view.scrollTop})}),
  };
  const scroller=view as unknown as HTMLElement;
  const saved={blockId:'20261226000000-example',offset:-18,scrollTop:1629};
  let pending=restoreReadingAnchor(scroller,saved);
  assert.equal(view.scrollTop,2045);
  view.clientWidth=0;blockY=1611;
  pending=restoreReadingAnchor(scroller,pending!,true);
  assert.equal(view.scrollTop,2045);
  view.clientWidth=472;
  pending=restoreReadingAnchor(scroller,pending!,true);
  assert.equal(view.scrollTop,1629);
  view.scrollTop=1719;blockY=1400;
  assert.equal(restoreReadingAnchor(scroller,pending!,true),undefined);
  assert.equal(view.scrollTop,1719);
  assert.equal(restoreReadingAnchor({...view,querySelector:()=>null} as unknown as HTMLElement,saved),undefined);
});

test('资料标题旁直接加入或移出书架，普通阅读不自动加入，交互不反复读书架',async t=>{
 const events:ShelfReading[]=[],changed:ShelfReading[]=[],checks:string[]=[];
 let on=false;
 const h=fixture(undefined,{onShelfReading:entry=>{events.push(entry);},bookShelf:{
  isOnShelf:async source=>{checks.push(source);return on;},
  setOnShelf:async(entry,value)=>{changed.push(entry);on=value;}
 }});t.after(h.dispose);
 const reader=await h.openReading(W,A);
 const editors=[...reader.editors],root=reader.element;
 const mark=root.querySelector<HTMLButtonElement>('.reader-source .reader-column-header [data-reader-shelf-mark]')!;
 assert.ok(mark);
 assert.equal(root.querySelectorAll('[data-reader-shelf-mark]').length,1);
 assert.equal(root.querySelector('.reader-toolbar-more [data-reader-shelf-mark]'),null);
 assert.equal(mark.textContent,'加入书架');
 assert.equal(mark.disabled,false);
 for(let i=0;i<8;i++)root.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{bubbles:true,key:'ArrowDown'}));
 await tick();
 assert.deepEqual(checks,[A]);assert.equal(changed.length,0);
 mark.click();mark.click();await tick();
 assert.equal(on,true);assert.deepEqual(changed,[events[0]]);
 assert.equal(mark.textContent,'移出书架');
 assert.match(mark.title,/保留原文、笔记和阅读进度/);
 mark.click();await tick();
 assert.equal(on,false);assert.equal(changed.length,2);
 assert.equal(mark.textContent,'加入书架');
 assert.deepEqual(reader.editors,editors);
 assert.match(root.querySelector('[data-reader-status]')!.textContent!,/原文、笔记和阅读进度已保留/);
});

test('书架读取失败原地重试，不误加入，切到 PDF 后使用实际资料和标题',async t=>{
 const writes:[ShelfReading,boolean][]=[];
 let reads=0;
 const h=fixture(undefined,{bookShelf:{
  isOnShelf:async()=>{if(++reads===1)throw Error('暂时不可用');return false;},
  setOnShelf:async(entry,on)=>{writes.push([entry,on]);}
 }});t.after(h.dispose);
 h.library.readPdfAttachment=async id=>id===A?{sourceDocumentId:A,attachmentDocumentId:'20261201000000-attach1',fileName:'课程.pdf',assetPath:'assets/course.pdf'}:null;
 const reader=await h.openReading(W,A);
 const mark=reader.element.querySelector<HTMLButtonElement>('[data-reader-shelf-mark]')!;
 assert.match(mark.textContent!,/重试/);
 mark.click();await tick();
 assert.equal(writes.length,0);assert.equal(mark.textContent,'加入书架');
 await h.feature.openWorkSource(W,A,undefined,undefined,'pdf');await tick();
 mark.click();await tick();
 assert.equal(writes.length,1);
 assert.equal(writes[0][0].material,'pdf');assert.equal(writes[0][0].title,'课程.pdf');
 assert.equal(writes[0][0].sourceId,A);assert.equal(writes[0][1],true);
 h.library.readPdfAttachment=async()=>null;
 reader.element.querySelector<HTMLButtonElement>('[data-reader-pdf-action]')!.click();await tick();
 assert.equal(mark.hidden,true);
 await h.feature.openWorkSource(W,A,undefined,undefined,'document');await tick();
 assert.equal(mark.hidden,false);
});

test('更换资料时旧书架查询结果不触碰新资料，写入失败核对实际状态',async t=>{
 let resolve!:(on:boolean)=>void;
 const writes:string[]=[];
 const h=fixture(undefined,{bookShelf:{
  isOnShelf:async source=>source===A?new Promise<boolean>(r=>{resolve=r;}):false,
  setOnShelf:async entry=>{writes.push(entry.sourceId);throw Error('保存失败');}
 }});t.after(h.dispose);
 const reader=await h.openReading(W,A);
 const mark=()=>reader.element.querySelector<HTMLButtonElement>('[data-reader-shelf-mark]')!;
 const old=mark();
 await h.feature.openWorkSource(W,B);await tick();
 resolve(true);await tick();
 assert.ok(!old.isConnected);
 assert.equal(mark().textContent,'加入书架');
 old.click();mark().click();await tick();
 assert.deepEqual(writes,[B]);
 assert.equal(mark().textContent,'加入书架');
 assert.match(reader.element.querySelector('[data-reader-status]')!.textContent!,/书架.*重试/);
});

test('切回项目要等待中文输入与附件上传结束，保存途中继续输入也应留在阅读页',async()=>{
 const opened:string[]=[];
 const h=fixture(undefined,{openWorkDetail:async id=>{opened.push(id);}});
 try{
  const reader=await h.openReading(W),notes=reader.editors[1],body=notes.protyle.contentElement!;
  const back=()=>h.click(reader.element,'[data-reader-open-work-detail]');
  const status=()=>reader.element.querySelector('[data-reader-status]')!.textContent!;
  const send=(type:string)=>body.dispatchEvent(new h.dom.window.Event(type,{bubbles:true}));
  send('compositionstart');back();await tick();
  assert.deepEqual(opened,[]);assert.match(status(),/中文输入/);
  send('compositionend');notes.isUploading=()=>true;back();await tick();
  assert.deepEqual(opened,[]);assert.match(status(),/上传/);
  notes.isUploading=()=>false;
  let commit!:()=>void;
  notes.flushPendingTransactions=()=>new Promise<void>(resolve=>{commit=resolve;});
  back();await tick();send('input');commit();await tick();
  assert.deepEqual(opened,[]);assert.match(status(),/新输入/);
  assert.equal(reader.editors[1],notes);
  notes.flushPendingTransactions=async()=>{};back();await tick();
  assert.deepEqual(opened,[W]);
 }finally{h.dispose();}
});

test('切换资料确认中新增笔记内容时保留原编辑器和上次阅读记录',async()=>{
 const h=fixture();
 try{
  const reader=await h.openReading(W),old=[...reader.editors];
  const save=h.storage.saveData;
  let caught=false;
  h.storage.saveData=async(key,data)=>{
   await save(key,data);
   if(key==='reader-work-v1-'+W&&(data as any).activeSourceId===B&&!caught){
    caught=true;
    old[1].protyle.contentElement!.dispatchEvent(new h.dom.window.Event('input',{bubbles:true}));
   }
  };
  h.click(reader.element,'[data-reader-select-source]');await tick();
  h.click(reader.element,'[data-reader-work-material="'+B+'"]');await tick();
  assert.ok(caught);
  assert.equal((h.data.get('reader-work-v1-'+W) as any).activeSourceId,W);
  assert.equal(reader.editors[1],old[1]);assert.match(reader.element.textContent!,/新输入/);
 }finally{h.dispose();}
});

test('阅读返回随复用的项目和独立阅读标签刷新，保存失败时不跳转',async t=>{
 const calls:string[]=[],events:ShelfReading[]=[];
 const h=fixture(undefined,{onShelfReading:r=>{events.push(r);},openShelf:async()=>{calls.push('默认书架');}});t.after(h.dispose);
 const reader=await h.openReading(W,A),entry=events[0];
 const origin=(label:string)=>({label,open:async(current:()=>boolean)=>{if(current())calls.push(label);}});
 const back=(root:HTMLElement)=>root.querySelector<HTMLButtonElement>('.reader-toolbar > [data-reader-return],.reader-toolbar > [data-reader-picker]')!;
 await h.feature.reopenShelfReading(entry,()=>true,origin('返回首页'));await tick();
 assert.equal(back(reader.element).textContent,'返回首页');
 await h.feature.openWork(W,origin('返回项目资料'));await tick();
 assert.equal(back(reader.element).textContent,'返回项目资料');
 back(reader.element).click();await tick();assert.deepEqual(calls,['返回项目资料']);
 await h.feature.reopenShelfReading(entry,()=>true,origin('返回书架'));await tick();
 assert.equal(back(reader.element).textContent,'返回书架');
 const {workspaceId}=await h.library.createWorkspace(A,'独立阅读',crypto.randomUUID());
 const single={workspaceId,sourceId:A};
 const tab=h.restore({workspaceId});await tick();
 await h.feature.reopenShelfReading(single,()=>true,origin('返回首页'));await tick();
 assert.equal(back(tab.element).textContent,'返回首页');
 tab.editors[1].flushPendingTransactions=async()=>{throw Error('保存失败');};
 back(tab.element).click();await tick();assert.deepEqual(calls,['返回项目资料']);
 tab.editors[1].flushPendingTransactions=async()=>{};
 back(tab.element).click();await tick();assert.deepEqual(calls,['返回项目资料','返回首页']);
 await h.feature.reopenShelfReading(single,()=>true,origin('返回书架'));await tick();
 back(tab.element).click();await tick();assert.deepEqual(calls,['返回项目资料','返回首页','返回书架']);
});

test('原文翻章及解除固定时，上传附件的笔记保持原编辑器和位置',async t=>{
 const {step,jump,note,reader,q,select,headings,click}=await journey(t);
 await jump(1);
 const editor=reader.editors.find(e=>e.protyle.element===q('[data-reader-notes-editor] > [data-reader-native]'))!;
 let uploading=true;
 editor.isUploading=()=>uploading;
 await step('next');
 assert.equal(select.value,headings[2].id);assert.match(note(),/我的笔记 1/);
 assert.ok(reader.editors.includes(editor));
 await click('[data-reading-pin=notes]');await step('next');
 await click('[data-reading-pin=notes]');
 assert.match(note(),/我的笔记 1/);
 assert.ok(reader.editors.includes(editor));
 uploading=false;
 await click('[data-reading-pin=notes]');await click('[data-reading-pin=notes]');
 assert.match(note(),/我的笔记 3/);
});


test('PDF 页码调整后，模型对话与 Hermes 同步撤下旧页码，重新读取后才允许使用',async t=>{
 const {views,openModelChat}=modelMounts(),ai=await aiFixture();
 const h=fixture(ai.serviceOptions,{openModelChat});t.after(h.dispose);
 const info={workId:W,sourceDocumentId:A,attachmentDocumentId:'20261201000000-attach1',fileName:'合成手册.pdf',assetPath:'assets/synthetic-manual.pdf',sha256:'a'.repeat(64),pageCount:40};
 h.library.readPdfAttachment=async()=>({...info,primary:true});
 Object.assign(h.feature,{pdfText:{dispose(){},inspect:async()=>info,capture:async(_w:string,_s:string,range:{fromPage:number,toPage:number})=>({
   ...info,...range,text:'甲乙',pages:Array.from({length:range.toPage-range.fromPage+1},(_,i)=>({page:range.fromPage+i,text:'甲',start:i,end:i+1}))
 })}});
 await h.feature.openWorkSource(W,A,undefined,undefined,'pdf');await tick();
 const root=h.active(W).element;
 h.click(root,'[data-reader-chat-mode="model"]');await tick();
 const pages=views.at(-1)!.context.shares.find(s=>s.id==='pdf-pages')!;
 const label=root.querySelector('[data-reader-ai-source]')!;
 assert.equal(pages.label,'PDF 第 1 页');assert.equal(pages.label,label.textContent);
 const end=root.querySelector<HTMLInputElement>('[data-reader-pdf-ai-to]')!;
 end.value='2';end.dispatchEvent(new h.dom.window.Event('input'));
 assert.equal(pages.available!(),false);assert.doesNotMatch(pages.label,/第 1 页/);assert.equal(pages.label,label.textContent);
 h.click(root,'[data-reader-pdf-ai-read]');await tick();
 assert.equal(pages.label,'PDF 第 1—2 页');assert.equal(pages.label,label.textContent);
 assert.equal(pages.available!(),true);assert.equal(ai.calls.length,0);
});

test('书架主动添加先核验原文，沿用同一份项目绑定且不虚报已经阅读',async t=>{
 const added:ShelfReading[]=[],seen:ShelfReading[]=[];
 const h=fixture(undefined,{onShelfReading:r=>seen.push(r),bookShelf:{
  isOnShelf:async()=>false,setOnShelf:async(entry,on)=>{if(on)added.push(entry);}
 }});t.after(h.dispose);
 await h.feature.pinWorkBook(W,A,'文档',()=>true);
 await h.feature.pinWorkBook(W,A,'文档',()=>true);
 assert.equal(added.length,2);assert.equal(added[0].workId,W);assert.ok(added[0].operationId);
 assert.equal(added[0].workspaceId,added[1].workspaceId);assert.equal(seen.length,0);
 await assert.rejects(h.feature.pinWorkBook(W,X,'错误资料',()=>true));
 assert.equal(added.length,2);
});

test('阅读项目优先打开主书，另读参考文章后不丢失原书入口与返回位置',async t=>{
 const h=fixture(),doc=h.dom.window.document,root=doc.createElement('main');doc.body.append(root);
 const work=h.scopes.get(W)!.work;
 const works:CatalogWork[]=[{id:W,record:{value:{...work,bookSourceId:A}},tasks:{value:[]},chats:{value:[]},
   documents:{value:[A,B].map(id=>({id,title:{value:id===A?'主书':'参考'},kind:'child',sourceState:'verified',readerEligible:true}))},resume:{value:null}}];
 const opens:string[][]=[];
 const page=new WorkPage(root,{context:null,
   catalog:{load:async()=>({works,continueWorks:[],recentTasks:{kind:'found',value:[]}})},
   shelf:{start:()=>({next:async()=>({books:[],loading:false,more:false})}),open:async()=>{},
    readBook:async(w,d,current)=>{if(current())opens.push([w,d]);},bookPosition:(w,d)=>h.feature.bookPosition(w,d)},
   actions:{enter:async()=>{},resume:async()=>{},openDocument:async()=>{},task:async()=>{},create:async()=>{},linkDocument:async()=>{}}
 });
 t.after(()=>{page.dispose();h.dispose();});
 const button=()=>root.querySelector<HTMLButtonElement>('[data-page-action=read-book]')!;
 await page.refresh();await tick();assert.ok(button());assert.match(button().textContent!,/开始阅读/);
 button().click();await tick();assert.deepEqual(opens,[[W,A]]);
 await h.feature.openWorkSource(W,A);await tick();await h.feature.openWorkSource(W,B);await tick();
 page.show({kind:'detail',workId:W,section:'tasks'});await page.refresh();await tick();
 assert.match(button().textContent!,/继续阅读/);
 assert.match(root.querySelector('[data-book-summary]')!.textContent!,/阅读项目/);
 button().click();await tick();assert.deepEqual(opens.at(-1),[W,A]);
});

test('阅读页选中原文可先预览摘录，保存后从笔记建立当前项目的任务草稿',async t=>{
 const writes:string[]=[],tasks:string[][]=[];
 const h=fixture(undefined,{addReadingTask:async(w,draft,block)=>{tasks.push([w,draft,block]);}});t.after(h.dispose);
 h.library.notesOutline=async()=>[{id:'20261119000000-chap001',text:'第一章',sourceHeadingId:null}];
 h.library.saveReviewResponse=async(_w,_id,answer,current,verify)=>{
   await verify?.();assert.ok(current());writes.push(answer.content);
 };
 const {element:root}=await h.openReading(W,A),doc=root.ownerDocument;
 const field=root.querySelector('[data-reader-source-editor] .protyle-content')!;
 const block='20261119000000-para001',text='先检查实际需要观察的问题。';
 field.innerHTML='<div class="protyle-wysiwyg"><div data-type="NodeParagraph" data-node-id="'+block+'"><div contenteditable="true">'+text+'</div></div></div>';
 const select=()=>{const range=doc.createRange();range.selectNodeContents(field.querySelector('[contenteditable]')!);
  const selection=doc.getSelection()!;selection.removeAllRanges();selection.addRange(range);doc.dispatchEvent(new h.dom.window.Event('selectionchange'));};
 select();const capture='[data-reader-quote]';
 assert.ok(root.querySelector(capture+':not([hidden])'));h.click(root,capture);await tick();
 assert.match(root.querySelector('[data-reader-adopt-preview]')!.textContent!,/检查实际/);
 h.click(root,'[data-reader-adopt-cancel]');assert.equal(writes.length,0);
 select();h.click(root,capture);await tick();h.click(root,'[data-reader-adopt-confirm]');await tick();
 assert.equal(writes.length,1);assert.match(writes[0],/检查实际/);assert.equal(tasks.length,0);
 h.click(root,'[data-reader-note-task]');await tick();assert.deepEqual(tasks,[[W,text,block]]);
 const notes=root.querySelector('[data-reader-notes-editor]')!;
 notes.dispatchEvent(new h.dom.window.Event('input',{bubbles:true}));
 assert.equal(root.querySelector('[data-reader-note-task]'),null);
});
test('阅读页来自项目时保留原返回位置，来自书架时可以直接查看项目',async t=>{
 const h=fixture(undefined,{openWorkDetail:async()=>{}});t.after(h.dispose);
 await h.feature.openWorkSource(W,A,{label:'返回项目任务',projectId:W,open:async()=>{}});await tick();
 const root=h.active(W).element;
 assert.ok(root.querySelector('[data-reader-return]'));assert.equal(root.querySelector('[data-reader-open-work-detail]'),null);
 await h.feature.openWorkSource(W,A,{label:'返回书架',showProject:true,open:async()=>{}});await tick();
 assert.match(root.querySelector('[data-reader-open-work-detail]')!.textContent!,/查看项目/);
 assert.ok(root.querySelector('.reader-toolbar > [data-reader-open-work-detail]'));
});

test('closing a notes-only split preserves the other split’s source anchor and chapter on native restore',async t=>{
 const {h,reader,headings,jump,starts}=await journey(t);
 const saved=structuredClone(reader.data),second=h.restore(saved);
 await tick();
 const workspaceId=[...h.native.keys()][0];
 await jump(3);
 const source=reader.element.querySelector<HTMLElement>('[data-reader-source-editor] .protyle-content')!;
 source.scrollTop=362;
 h.close(reader);
 await tick();
 const position=await h.feature.savedShelfPosition(workspaceId);
 assert.equal(position.sourceChapterId,headings[3].id);
 assert.equal(position.sourcePosition.scrollTop,362);
 second.editors[1].protyle.contentElement!.scrollTop=119;
 h.close(second);
 const reopened=h.restore(saved);
 await tick();
 assert.equal(reopened.element.querySelector<HTMLSelectElement>('[data-reader-source-outline]')!.value,headings[3].id);
 assert.deepEqual(reopened.editors.map(editor=>editor.protyle.contentElement!.scrollTop),[362,119]);
 assert.equal(starts(),0);
});

test('a recycled native page at the same scroll offset updates the chapter by heading ID before close',async t=>{
 const {h,reader,headings,jump,starts}=await journey(t);
 await jump(1);
 const source=reader.element.querySelector<HTMLElement>('[data-reader-source-editor] .protyle-content')!;
 Object.defineProperty(source,'clientHeight',{value:420});
 const heading=headings[3];
 source.innerHTML='<div class="protyle-wysiwyg"><div data-node-index="842" data-type="NodeHeading" data-node-id="'+heading.id+'"></div></div>';
 source.querySelector<HTMLElement>('[data-node-id]')!.getBoundingClientRect=()=>new h.dom.window.DOMRect(0,0,280,40);
 assert.equal(source.scrollTop,0);
 source.dispatchEvent(new h.dom.window.Event('scroll'));
 h.close(reader);
 const saved=await h.feature.savedShelfPosition([...h.native.keys()][0]);
 assert.equal(saved.sourcePosition.blockId,heading.id);
 assert.equal(saved.sourceChapterId,heading.id);
 assert.equal(starts(),0);
});

test('shelf resume pins the original Work, source, notebook and offline review draft through tab replacement',async t=>{
 const ai=await aiFixture();await ai.work.registerWork(W);await ai.work.registerWork(V);
 ai.config={bridgeUrl:'http://127.0.0.1:8782',capabilityToken:''};
 const events:ShelfReading[]=[];
 const h=fixture(ai.serviceOptions,{onShelfReading:e=>{events.push(e);}});t.after(h.dispose);
 const reader=await h.openReading(W,A),first={...events[0],kind:'document' as const};
 const {workspaceId}=first,workspace=h.native.get(workspaceId)!;
 const {StudyJournal,advanceStudy,startStudy}=await import('../src/reader/study-session.ts');
 const article='只有原文 '+A,operationId=crypto.randomUUID();
 const agent={connectionId:'hermes-a2a-local',installId:null,agentId:'reader',profile:'reading'};
 const run:import('../src/reader/review-types.ts').StoredReview={
  state:'ready',workId:W,sourceId:A,workspaceId,sourceTitle:'合成资料',sourceDigest:(await import('node:crypto')).createHash('sha256').update(article).digest('hex'),
  operationId,reviewVersion:4,pairing:'bridge:'+'a'.repeat(64),
  generatedBy:{agent,originChatId:'chat',runId:'run',generatedAt:'2026-01-01T00:00:00.000Z'},agent:{...agent,name:'阅读',identity:'b'.repeat(64)},
  cards:[
   {kind:'recall',format:'choice',question:'哪篇原文？',choices:['甲','乙','丙'],correctIndex:0,takeaway:'区分资料',answer:'甲',passage:'P1',quote:article},
   {kind:'apply',format:'brief',question:'如何查阅这篇合成资料？',takeaway:'复查来源',answer:'回到原文',passage:'P1',quote:article}
  ],ratings:['known',null]};
 const key='reader-work-review-v1-'+W+'-'+A;
 h.data.set(key,{schemaVersion:1,workId:W,sourceId:A,run});
 await new StudyJournal(h.storage,W,workspace,run).save({...advanceStudy(startStudy({...run,ratings:[null,null]},'new')),draft:'切换前的作答原值'});
 await h.feature.openWorkSource(W,B);h.close(reader);
 await h.feature.openWorkSource(V,A);
 const other={...events.at(-1)!,kind:'document' as const};
 assert.deepEqual(await h.feature.savedShelfReviews(other,()=>true),{reviews:[],unavailable:false});
 const {reviews,unavailable}=await h.feature.savedShelfReviews(first,()=>true);
 assert.equal(unavailable,false);assert.equal(reviews[0]?.pending,1);assert.equal(ai.captured.length,0);
 await assert.rejects(h.feature.reopenShelfReading(other,()=>true,undefined,reviews[0]));
 assert.equal(h.active(V).element.querySelector('[data-reader-review-panel]'),null);
 await h.feature.reopenShelfReading(first,()=>true,undefined,reviews[0]);await tick();
 const root=h.active(W).element;
 for(let i=0;i<50&&!root.querySelector('[data-reader-review-panel] textarea');i++)await tick();
 assert.ok(root.querySelector('[data-reader-review-panel] textarea'),root.querySelector('[data-reader-review-panel]')?.textContent??'missing panel');
 assert.equal(root.querySelector<HTMLTextAreaElement>('[data-reader-review-panel] textarea')!.value,'切换前的作答原值');
 h.click(root,'[data-reader-review-close]');await tick();
 assert.deepEqual((await h.feature.savedShelfReviews(first,()=>true)).reviews,reviews);
 assert.equal(ai.calls.length+ai.creates.length,0);
 h.data.delete(key);
 await assert.rejects(h.feature.reopenShelfReading(first,()=>true,undefined,reviews[0]));
 assert.equal(root.querySelector('[data-reader-review-panel]'),null);
});

test('a multi-file EPUB restores the exact repeated heading after a keyboard jump and close before native pagination returns',async t=>{
 const h=fixture();t.after(h.dispose);
 const {bookFile}=await import('./helpers/reader-epub-fixture.ts');
 const {readEpub,epubMarkdown}=await import('../src/reader/epub.ts');
 const file=await bookFile(zip=>{
   const body=(part:string)=>'<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>'+part+'</h1>'+
    Array.from({length:44},(_,i)=>'<h2>小节 '+i+'</h2><p>'+part+'正文 '+i+'</p>').join('')+'</body></html>';
   zip.file('OPS/first.xhtml',body('第一章'));zip.file('OPS/second.xhtml',body('第二章'));
 });
 const doc=h.dom.window.document;
 doc.documentElement.dataset.themeMode='dark';
 const markdown=epubMarkdown(await readEpub(file,doc),new Map());
 let parentId:string|null=null;
 const headings=[...markdown.matchAll(/^(#+) (.+)$/gm)].map(([,level,text],i)=>{
   const id='20261216000000-h'+String(i).padStart(6,'0');
   const heading={id,text,level:level.length,parentId:level.length>1?parentId:null};
   if(level.length===1)parentId=id;
   return heading;
 });
 assert.equal(headings.length,90);
 const target=headings.at(-1)!;
 assert.equal(headings.filter(heading=>heading.text===target.text).length,2);
 h.library.sourceOutline=async()=>structuredClone(headings);
 const mount=h.sdk.createProtyle,opened:string[]=[];
 let finish:(()=>void)|undefined;
 h.sdk.createProtyle=(host,options)=>{
   if(options.rootId===A)opened.push(options.blockId!);
   if(options.blockId!==target.id||finish)return mount(host,options);
   return mount(host,{...options,after:editor=>{finish=()=>options.after?.(editor);}});
 };
 const reader=await h.openReading(W,A),saved=structuredClone(reader.data);
 const select=reader.element.querySelector<HTMLSelectElement>('[data-reader-source-outline]')!;
 assert.equal(select.options.length,1);
 select.focus();assert.equal(select.options.length,91);
 select.value=target.id;select.dispatchEvent(new h.dom.window.Event('change'));await tick();
 assert.ok(finish);
 h.close(reader);
 const next=h.restore(saved);await tick();
 finish();await tick();
 assert.deepEqual(opened,[A,target.id,target.id]);
 assert.equal(next.element.querySelector<HTMLSelectElement>('[data-reader-source-outline]')!.value,target.id);
 assert.equal(next.editors.length,2);
 assert.ok(h.editors.every(e=>e.destroyed===Number(!next.editors.includes(e.editor))));
});

test('repeated narrow PDF and article swaps keep one live frame and release reader listeners and both editors on close',async t=>{
 const h=fixture();t.after(h.dispose);
 const win=h.dom.window,doc=win.document;
 doc.documentElement.dataset.themeMode='dark';
 const tracked=new Set<EventListenerOrEventListenerObject>();
 const monitor=(target:EventTarget,names:string[])=>{
   const add=target.addEventListener.bind(target),remove=target.removeEventListener.bind(target);
   target.addEventListener=(name,fn,options)=>{
     if(fn&&names.includes(name))tracked.add(fn);
     add(name,fn,options);
   };
   target.removeEventListener=(name,fn,options)=>{
     if(fn&&names.includes(name))tracked.delete(fn);
     remove(name,fn,options);
   };
 };
 monitor(doc,['visibilitychange','selectionchange','pointerdown','focusin']);
 monitor(win,['focus','blur']);
 const mount=h.sdk.createProtyle;
 h.sdk.createProtyle=(host,options)=>{
   const editor=mount(host,options);
   monitor(editor.protyle.contentElement!,['scroll']);
   return editor;
 };
 h.library.readPdfAttachment=async id=>id===A?{sourceDocumentId:A,attachmentDocumentId:'20261201000000-attach1',fileName:'长篇讲义.pdf',assetPath:'assets/synthetic.pdf'}:null;
 let count=0;
 for(let i=0;i<3;i++){
   await h.feature.openWorkSource(W,A,undefined,undefined,'pdf');await tick();
   const reader=h.active(W),root=reader.element;
   const workspace=root.querySelector<HTMLElement>('[data-reader-workspace]')!;
   Object.defineProperty(workspace,'clientWidth',{value:460});
   h.click(root,'[data-reader-tab=materials]');await tick();
   assert.equal(workspace.dataset.readerLayout,'compact');
   const page=root.querySelector<HTMLInputElement>('[data-reader-pdf-page]')!;
   if(i)assert.equal(page.value,'451');
   page.value='451';root.querySelector('form[data-reader-pdf-jump]')!.dispatchEvent(new win.Event('submit',{cancelable:true}));
   assert.equal(doc.querySelectorAll('iframe[data-reader-pdf-frame]').length,1);
   assert.equal(root.querySelector('iframe')?.getAttribute('src'),'/assets/synthetic.pdf#page=451');
   await h.feature.openWorkSource(W,B);await tick();
   assert.equal(doc.querySelectorAll('iframe[data-reader-pdf-frame]').length,0);
   if(!i)count=tracked.size;
   assert.ok(count>2);assert.equal(tracked.size,count);
   h.close(reader);await tick();
   assert.equal(tracked.size,0);
   assert.ok(h.editors.every(e=>e.destroyed===1));
 }
});
