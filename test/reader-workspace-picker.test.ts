import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {ReaderWorkspacePicker} from '../src/reader/workspace-picker.ts';
import type {ReaderWorkspace} from '../src/reader/contracts.ts';
const a='20261119000000-source1',b='20261119000000-source2';
const w=(n='1',source=a):ReaderWorkspace=>({schemaVersion:1,workspaceId:'20261119000000-work00'+n,sourceDocumentId:source,containerId:'20261119000000-fold00'+(source===a?'1':'2'),notesDocumentId:'20261119000000-notes0'+(source===a?'1':'2'),outlineMapDocumentId:'20261119000000-map000'+(source===a?'1':'2'),title:'阅读 '+n,sourceTitle:source===a?'合成资料甲':'合成资料乙',defaultAgent:null,state:'ready'});
const tick=async()=>{for(let i=0;i<16;i++)await new Promise<void>(r=>setImmediate(r));};
function setup(){
 const dom=new JSDOM('<div><button id="trigger">工作区</button></div>',{pretendToBeVisual:true});const root=dom.window.document.querySelector('div')!;root.querySelector<HTMLButtonElement>('button')!.focus();
 const opens:string[]=[],creates:string[]=[];
 const options={element:root,current:w(),library:{source:async(id:string)=>({sourceDocumentId:id,title:'合成资料甲',workspaces:[w(),w('2')]}),recent:async()=>[w('3',b),w('2'),w()],loadWorkspace:async(id:string)=>id===w('3',b).workspaceId?w('3',b):w(id.slice(-1))},create:async(id:string,title:string)=>{creates.push(id+':'+title);return {...w('4'),title};},open:async(id:string)=>{opens.push(id);},pending:async(_id:string):Promise<{sourceId:string;operationId:string;title:string}|null>=>null,resume:async(_id:string,_op:string)=>w('4')};
 const click=(selector:string)=>{const button=root.querySelector<HTMLButtonElement>(selector);assert.ok(button,selector);button.click();};
 return {dom,root,options,opens,creates,click};
}
test('workspace groups distinguish same-source sharing from other sources, current choice does not create',async()=>{
 const h=setup(),p=new ReaderWorkspacePicker(h.options);await tick();
 assert.equal(h.root.querySelectorAll('[data-reader-workspaces-current] [data-reader-workspace-choice]').length,2);
 assert.equal(h.root.querySelectorAll('[data-reader-workspaces-other] [data-reader-workspace-choice]').length,1);
 h.click('[data-reader-workspace-choice="'+w().workspaceId+'"]');await tick();assert.deepEqual(h.opens,[w().workspaceId]);assert.deepEqual(h.creates,[]);assert.equal(h.root.querySelector('[role="dialog"]'),null);assert.equal(h.dom.window.document.activeElement?.id,'trigger');p.dispose();h.dom.window.close();
});
test('a moved or rebound workspace is rejected before opening',async()=>{
 const h=setup();h.options.library.loadWorkspace=async()=>w('3',a);new ReaderWorkspacePicker(h.options);await tick();
 h.click('[data-reader-workspace-choice="'+w('3',b).workspaceId+'"]');await tick();assert.deepEqual(h.opens,[]);assert.match(h.root.querySelector('[role="alert"]')?.textContent??'',/归属/);h.dom.window.close();
});
test('create uses this source and retries only opening after native creation succeeded',async()=>{
 const h=setup();let attempts=0;h.options.open=async id=>{if(++attempts===1)throw Error('tab unavailable');h.opens.push(id);};new ReaderWorkspacePicker(h.options);await tick();
 h.root.querySelector<HTMLInputElement>('[data-reader-new-workspace-name]')!.value='第二遍精读';h.click('[data-reader-new-workspace]');await tick();assert.deepEqual(h.creates,[a+':第二遍精读']);assert.equal(h.opens.length,0);
 h.click('[data-reader-new-workspace]');await tick();assert.equal(h.creates.length,1);assert.deepEqual(h.opens,[w('4').workspaceId]);h.dom.window.close();
});
test('pending creation resumes the same operation after closing and reopening',async()=>{
 const h=setup();let attempts=0;const pending={sourceId:a,title:'未完成的阅读',operationId:'operation-original'};
 h.options.pending=async()=>pending;h.options.resume=async(id,op)=>{assert.equal(id,a);assert.equal(op,pending.operationId);if(++attempts===1)throw Error('receipt lost');return w('4');};
 let p=new ReaderWorkspacePicker(h.options);await tick();h.click('[data-reader-new-workspace]');await tick();p.dispose();p=new ReaderWorkspacePicker(h.options);await tick();h.click('[data-reader-new-workspace]');await tick();
 assert.equal(attempts,2);assert.equal(h.creates.length,0);assert.deepEqual(h.opens,[w('4').workspaceId]);h.dom.window.close();
});
test('one failed inventory does not hide the other; failed pending inventory forbids creation',async()=>{
 const h=setup();h.options.library.recent=async()=>{throw Error('other inventory unavailable');};h.options.pending=async()=>{throw Error('pending inventory unavailable');};new ReaderWorkspacePicker(h.options);await tick();
 assert.equal(h.root.querySelectorAll('[data-reader-workspaces-current] [data-reader-workspace-choice]').length,2);assert.equal(h.root.querySelector<HTMLButtonElement>('[data-reader-new-workspace]')!.disabled,true);
 h.click('[data-reader-workspace-choice="'+w('2').workspaceId+'"]');await tick();assert.deepEqual(h.opens,[w('2').workspaceId]);assert.equal(h.creates.length,0);h.dom.window.close();
});
test('closing during identity validation ignores its late result',async()=>{
 const h=setup();let resolve!:(value:ReaderWorkspace)=>void;h.options.library.loadWorkspace=()=>new Promise(r=>{resolve=r;});const p=new ReaderWorkspacePicker(h.options);await tick();h.click('[data-reader-workspace-choice="'+w('2').workspaceId+'"]');await tick();p.dispose();resolve(w('2'));await tick();assert.equal(h.opens.length,0);assert.equal(h.root.querySelector('[role="dialog"]'),null);h.dom.window.close();
});
for(const changed of [null,{sourceId:a,title:'另一次创建',operationId:'operation-new'}]){
 test('displayed recovery cannot become a new or different operation when its receipt '+(changed?'changes':'completes'),async()=>{
  const h=setup();let receipt:{sourceId:string;title:string;operationId:string}|null={sourceId:a,title:'原创建',operationId:'operation-original'};const resumed:string[]=[];
  h.options.pending=async()=>receipt;h.options.resume=async(_id,op)=>{resumed.push(op);if(receipt?.operationId!==op)throw Error('原创建请求已变化，未发起新建');return w('4');};
  new ReaderWorkspacePicker(h.options);await tick();receipt=changed;h.click('[data-reader-new-workspace]');await tick();
  assert.equal(h.creates.length,0);assert.deepEqual(resumed,['operation-original']);assert.equal(h.opens.length,0);assert.match(h.root.querySelector('[role="alert"]')?.textContent??'',/原创建请求已变化/);h.dom.window.close();
 });
}
test('another source cannot open the mounted notes root even if its inventory agrees',async()=>{
 const h=setup(),cross={...w('3',b),notesDocumentId:w().notesDocumentId};h.options.library.recent=async()=>[cross];h.options.library.loadWorkspace=async()=>cross;new ReaderWorkspacePicker(h.options);await tick();h.click('[data-reader-workspace-choice="'+cross.workspaceId+'"]');await tick();assert.equal(h.opens.length,0);assert.match(h.root.querySelector('[role="alert"]')?.textContent??'',/笔记/);h.dom.window.close();
});
for(const replacement of [[],[{...w(),notesDocumentId:w('3',b).notesDocumentId}]]){
 test('new workspace does not write after current native identity is removed or replaced '+replacement.length,async()=>{
  const h=setup();let reads=0;h.options.library.source=async(id)=>({sourceDocumentId:id,title:'甲',workspaces:++reads===1?[w()]:replacement});new ReaderWorkspacePicker(h.options);await tick();h.click('[data-reader-new-workspace]');await tick();assert.equal(h.creates.length,0);assert.equal(h.opens.length,0);assert.match(h.root.querySelector('[role="alert"]')?.textContent??'',/归属|变化/);h.dom.window.close();
 });
}
test('slow workspace validation keeps keyboard focus inside the modal',async()=>{
 const h=setup();let resolve!:(v:ReaderWorkspace)=>void;h.options.library.loadWorkspace=()=>new Promise(r=>{resolve=r;});const p=new ReaderWorkspacePicker(h.options);await tick();const button=h.root.querySelector<HTMLButtonElement>('[data-reader-workspace-choice="'+w('2').workspaceId+'"]')!;button.focus();button.click();await tick();assert.equal(h.dom.window.document.activeElement,h.root.querySelector('[role="dialog"]'));resolve(w('2'));await tick();p.dispose();h.dom.window.close();
});
