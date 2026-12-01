import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {ReaderSourcePicker} from '../src/reader/source-picker.ts';
import type {ReaderWorkspace} from '../src/reader/contracts.ts';
const a='20261118000000-source1',b='20261118000000-source2';
const w=(source=a,n='1'):ReaderWorkspace=>({schemaVersion:1,workspaceId:'20261118000000-work00'+n,sourceDocumentId:source,containerId:'20261118000000-fold00'+n,notesDocumentId:'20261118000000-notes0'+n,outlineMapDocumentId:'20261118000000-map000'+n,title:'工作区'+n,sourceTitle:source===a?'原文甲':'原文乙',defaultAgent:null,state:'ready'});
const tick=async()=>{for(let i=0;i<18;i++)await new Promise<void>(r=>setImmediate(r));};
function setup(sourceRead?: (id:string)=>Promise<any>){
 const dom=new JSDOM('<div class="hermes-reader"></div>',{pretendToBeVisual:true});const root=dom.window.document.querySelector<HTMLElement>('div')!;const opens:string[]=[],creates:string[]=[];
 const library={searchSources:async()=>({items:[{documentId:a,title:'原文甲',path:'/甲'},{documentId:b,title:'原文乙',path:'/乙'}],hasMore:false}),source:sourceRead??(async(id:string)=>({sourceDocumentId:id,title:id===a?'原文甲':'原文乙',workspaces:[w(id,id===a?'1':'2')]}))};
 const picker=new ReaderSourcePicker({element:root,library,current:w(),create:async(id,title)=>{creates.push(id);return {...w(id,'3'),title};},open:async(id)=>{opens.push(id);}});
 return {dom,root,library,picker,opens,creates};
}
test('selecting a source opens its own Workspace without rebinding the current note',async()=>{
 const h=setup();await tick();h.root.querySelector<HTMLButtonElement>(`[data-reader-source-candidate="${b}"]`)!.click();await tick();
 assert.equal(h.root.querySelector(`[data-reader-source-candidate="${b}"]`)!.getAttribute('aria-pressed'),'true');assert.match(h.root.querySelector('[data-reader-source-detail]')!.textContent??'',/原文乙/);
 h.root.querySelector<HTMLButtonElement>('[data-reader-source-confirm]')!.click();await tick();assert.deepEqual(h.opens,[w(b,'2').workspaceId]);assert.deepEqual(h.creates,[]);assert.equal(h.root.querySelector('[role="dialog"]'),null);h.dom.window.close();
});
test('another original cannot share the mounted source notes after a stale native identity changes',async()=>{
 const h=setup(async id=>({sourceDocumentId:id,title:'合成资料',workspaces:[{...w(id,id===a?'1':'2'),notesDocumentId:w().notesDocumentId}]}));await tick();h.root.querySelector<HTMLButtonElement>(`[data-reader-source-candidate="${b}"]`)!.click();await tick();h.root.querySelector<HTMLButtonElement>('[data-reader-source-confirm]')!.click();await tick();assert.equal(h.opens.length,0);assert.match(h.root.querySelector('[data-reader-source-status]')?.textContent??'',/笔记/);h.picker.dispose();h.dom.window.close();
});
test('slow stale selection cannot replace the newly selected original',async()=>{
 let delayed!:(x:any)=>void;const h=setup(async id=>id===b?new Promise(resolve=>{delayed=resolve;}):{sourceDocumentId:a,title:'原文甲',workspaces:[w()]});await tick();
 h.root.querySelector<HTMLButtonElement>(`[data-reader-source-candidate="${b}"]`)!.click();await tick();h.root.querySelector<HTMLButtonElement>(`[data-reader-source-candidate="${a}"]`)!.click();await tick();delayed({sourceDocumentId:b,title:'迟来的乙',workspaces:[w(b,'2')]});await tick();
 assert.match(h.root.querySelector('[data-reader-source-detail]')!.textContent??'',/原文甲/);assert.doesNotMatch(h.root.textContent??'',/迟来的乙/);h.picker.dispose();h.dom.window.close();
});
test('cancel has no writes, and mismatched source response cannot enable confirmation',async()=>{
 const h=setup(async()=>({sourceDocumentId:b,title:'错误归属',workspaces:[w(b,'2')]}));await tick();assert.equal(h.root.querySelector<HTMLButtonElement>('[data-reader-source-confirm]')!.disabled,true);
 h.root.querySelector<HTMLButtonElement>('[data-reader-source-cancel]')!.click();await tick();assert.deepEqual(h.creates,[]);assert.deepEqual(h.opens,[]);assert.equal(h.root.querySelector('[role="dialog"]'),null);h.dom.window.close();
});
test('source without a Workspace needs explicit creation',async()=>{
 const h=setup(async id=>({sourceDocumentId:id,title:'新原文',workspaces:[]}));await tick();h.root.querySelector<HTMLButtonElement>(`[data-reader-source-candidate="${b}"]`)!.click();await tick();assert.deepEqual(h.creates,[]);
 h.root.querySelector<HTMLInputElement>('[data-reader-source-workspace-name]')!.value='精读新资料';h.root.querySelector<HTMLButtonElement>('[data-reader-source-confirm]')!.click();await tick();assert.deepEqual(h.creates,[b]);assert.deepEqual(h.opens,[w(b,'3').workspaceId]);h.dom.window.close();
});

test('created Workspace survives failed opening and retry never creates another',async()=>{
 const dom=new JSDOM('<div></div>'),root=dom.window.document.querySelector('div')!;let created=0,opened=0;
 const library={searchSources:async()=>({items:[{documentId:a,title:'甲',path:'/甲'}],hasMore:false}),source:async()=>({sourceDocumentId:a,title:'甲',workspaces:created?[w()]:[]})};
 new ReaderSourcePicker({element:root,library,current:w(),create:async()=>{created++;return w();},open:async()=>{if(++opened===1)throw Error('native tab open failed');}});await tick();
 root.querySelector<HTMLButtonElement>('[data-reader-source-confirm]')!.click();await tick();assert.equal(created,1);
 root.querySelector<HTMLButtonElement>('[data-reader-source-confirm]')!.click();await tick();assert.equal(created,1);assert.equal(opened,2);assert.equal(root.querySelector('[role="dialog"]'),null);dom.window.close();
});
test('newly discovered Workspace requires selection rather than a second create',async()=>{
 let reads=0;const h=setup(async id=>({sourceDocumentId:id,title:'甲',workspaces:++reads===1?[]:[w(id)]}));await tick();
 h.root.querySelector<HTMLButtonElement>('[data-reader-source-confirm]')!.click();await tick();assert.deepEqual(h.creates,[]);assert.deepEqual(h.opens,[]);
 assert.ok(h.root.querySelector('[data-reader-source-workspace]'));h.root.querySelector<HTMLButtonElement>('[data-reader-source-confirm]')!.click();await tick();assert.equal(h.opens.length,1);h.dom.window.close();
});
test('incomplete native roles can only resume an explicitly persisted pending request after picker recreation',async()=>{
 const dom=new JSDOM('<div></div>'),root=dom.window.document.querySelector('div')!;let resumed=0,created=0;
 const pending={sourceId:a,title:'原请求标题',operationId:'8dd5e368-f59a-44c1-9fe1-6f1822b3bd20'};
 const library={searchSources:async()=>({items:[{documentId:a,title:'甲',path:'/甲'}],hasMore:false}),source:async()=>{throw Error('Reader 身份不完整');}};
 const options={element:root,library,current:w(),create:async()=>{created++;return w();},open:async()=>{},pending:async(id:string)=>id===a?pending:null,resume:async(id:string,operationId:string)=>{assert.equal(id,a);assert.equal(operationId,pending.operationId);resumed++;return w();}};
 const first=new ReaderSourcePicker(options);await tick();first.dispose();new ReaderSourcePicker(options);await tick();
 const confirm=root.querySelector<HTMLButtonElement>('[data-reader-source-confirm]')!;assert.equal(confirm.disabled,false);assert.match(confirm.textContent!,/恢复/);confirm.click();await tick();assert.equal(resumed,1);assert.equal(created,0);dom.window.close();
});

test('two Reader source dialogs associate the search label with their own input', () => {
 const dom=new JSDOM('<main></main><aside></aside>'),doc=dom.window.document;
 const library={searchSources:async()=>({items:[],hasMore:false}),source:async()=>({sourceDocumentId:a,title:'合成资料',workspaces:[]})};
 const pickers=[doc.querySelector('main')!,doc.querySelector('aside')!].map(element=>new ReaderSourcePicker({element,library,create:async()=>w(),open:async()=>{}}));
 for(const dialog of doc.querySelectorAll('[role="dialog"]')){
  assert.equal(dialog.querySelector('label')!.control,dialog.querySelector('[data-reader-source-query]'));
 }
 pickers.forEach(p=>p.dispose());dom.window.close();
});
