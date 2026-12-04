import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {ReaderAiContext,readerQuestionMaterial,readerPdfModelContext} from '../src/reader/ai-context.ts';
import {ReaderAiService} from '../src/reader/ai-service.ts';
import type {ReaderAiClient} from '../src/reader/ai-service.ts';
import {ReaderAiPanel} from '../src/reader/ai-panel.ts';
import {ModelChatService} from '../src/model-chat/service.ts';
import {ModelChatStore} from '../src/model-chat/store.ts';
import {ModelChatPanel} from '../src/model-chat/panel.ts';
import type {ModelStep} from '../src/model-chat/agent.ts';
import {renderPdfQuestionAnswer,pdfQuestionEvidence} from '../src/reader/pdf-question.ts';
import {fixture,W,S} from './helpers/reader-ai-fixture.ts';

const attachmentDocumentId='20261203000000-pdf0001';
const sha256='a'.repeat(64);
const text='[PDF 第 427 页]\n流量下降了 2 格。\n\n[PDF 第 428 页]\n另一页保留限定条件。';
const digest=createHash('sha256').update(text).digest('hex');
const range={kind:'pdf-pages' as const,attachmentDocumentId,sha256,fromPage:427,toPage:428};
const pdfSnapshot={workId:W,sourceDocumentId:S,attachmentDocumentId,assetPath:'assets/private-book.pdf',fileName:'长书.pdf',sha256,bytes:999,
  pageCount:1200,fromPage:427,toPage:428,text,textDigest:digest,emptyPages:[],pages:[
    {page:427,start:14,end:24,text:'流量下降了 2 格。'},
    {page:428,start:40,end:50,text:'另一页保留限定条件。'},
  ]};
function contextFixture(){
  const calls:string[]=[];let changed=false;
  const source={assertSource:async(work:string,id:string)=>{assert.equal(work,W);assert.equal(id,S);return {documentId:S,title:'长书',kind:'child' as const,taskIds:[]};}};
  const kernel={read:{readDocument:async(id:string)=>{assert.equal(id,S);return {id:S,notebookId:'20261203000000-box0001',path:'/'+S+'.sy',attrs:{id:S,type:'doc'}};}},call:async()=>{throw Error('PDF Q&A must not read native document bodies or Reader notes');}};
  const pdf={capture:async(work:string,id:string,selected:{fromPage:number;toPage:number})=>{
    assert.equal(work,W);assert.equal(id,S);assert.deepEqual(selected,{fromPage:427,toPage:428});calls.push('capture');return structuredClone(pdfSnapshot);
  },revalidate:async(snapshot:unknown)=>{assert.deepEqual(snapshot,pdfSnapshot);calls.push('revalidate');if(changed)throw Error('PDF 原件已经变化');}};
  const context=new (ReaderAiContext as any)(source,kernel,undefined,pdf) as ReaderAiContext;
  return {context,calls,set changed(value:boolean){changed=value;}};
}

test('PDF question capture uses verified selected pages and never exposes the managed asset path',async()=>{
  const f=contextFixture(),snapshot=await f.context.capture(W,S,range as any);
  assert.equal(snapshot.kind,'pdf-pages');assert.equal(snapshot.text,text);assert.equal(snapshot.digest,digest);
  const wire=readerQuestionMaterial(snapshot);
  assert.equal((wire as any).fromPage,427);assert.equal((wire as any).toPage,428);
  assert.equal((wire as any).pageCount,1200);assert.equal((wire as any).attachmentDocumentId,attachmentDocumentId);
  assert.doesNotMatch(JSON.stringify(wire),/assets\/|private-book|file:/);
  await f.context.revalidate(W,S,snapshot);assert.deepEqual(f.calls,['capture','revalidate']);
  f.changed=true;await assert.rejects(f.context.revalidate(W,S,snapshot),/变化/);
});

test('PDF question capture rejects changed identity and a raw range that was never prepared',async()=>{
  const f=contextFixture();
  await assert.rejects(f.context.capture(W,S,{...range,sha256:'b'.repeat(64)} as any),/PDF|变化|身份/);
  for(const bad of [{...range,fromPage:0},{...range,toPage:426},{...range,assetPath:'assets/unrelated.pdf'},{kind:'pdf-pages',fromPage:427,toPage:428}]){
    await assert.rejects(f.context.capture(W,S,bad as any),/PDF|页|范围|身份/);
  }
});

test('PDF turns keep the same formal Hermes history and recover only the exact received page range',async()=>{
  const f=await fixture(),context=contextFixture().context;
  const make=()=>new ReaderAiService({...f.serviceOptions,store:f.store,context});
  const ai=make(),chat=await ai.create(W,'serve-local');
  await ai.draft(W,chat.id,'427 页为什么下降？');await ai.send(W,chat.id,S,range as any);
  assert.equal(f.calls.length,1);assert.equal(JSON.parse(f.calls[0].text).material.kind,'pdf-pages');
  assert.match(f.calls[0].system,/物理页|PDF/);assert.doesNotMatch(f.calls[0].text,/assets\//);
  assert.equal((await ai.state(W)).chats[0].run,null);
  const second=make();await second.history(W,chat.id);
  assert.equal(second.view(chat.id).messages[0].content,'427 页为什么下降？');
  assert.equal((await second.answerForNotes(W,chat.id,S,'2')).content,'合成回答');
  await second.draft(W,chat.id,'沿用刚才的讨论');await second.send(W,chat.id,S,'none');
  assert.equal(f.creates.length,1);assert.equal(f.calls[1].text,'沿用刚才的讨论');
  assert.equal((await f.work.chatLink(chat.id))!.storedSessionId,'authoritative-'+chat.id);
  ai.dispose();second.dispose();f.ai.dispose();
});

test('Studio publishes PDF citations immediately after matching canonical terminal history without a user-row receipt',async()=>{
  const f=await fixture('studio');let historyReads=0;
  const client:NonNullable<ConstructorParameters<typeof ReaderAiService>[0]['client']>=(config,root)=>{
    const base=f.serviceOptions.client(config,root);
    return {...base,historySnapshotForChat:async id=>{historyReads++;return base.historySnapshotForChat(id);},
      streamChatForChat:async(id,input,context,onEvent,signal)=>base.streamChatForChat(id,input,context,event=>onEvent(event.event==='run.started'?{...event,raw:{}}:event)),
    } as ReaderAiClient;
  };
  const ai=new ReaderAiService({...f.serviceOptions,store:f.store,context:contextFixture().context,client}),chat=await ai.create(W,'studio-local');
  f.statusOverride={chatId:chat.id,state:'ready',lastRunState:null};
  try{
    await ai.draft(W,chat.id,'PDF 的第 427 页？');await ai.send(W,chat.id,S,range);
    assert.equal((await ai.state(W)).chats[0].run,null);
    const view=ai.view(chat.id);assert.deepEqual(view.answerSources,{'2':S});
    assert.equal(view.pdfSources['1']?.[0].sha256,sha256);assert.equal(view.pdfSources['2']?.[0].fromPage,427);
    assert.equal(view.messages[0].content,'PDF 的第 427 页？');assert.equal(historyReads,1,'publishing proven citations must not fetch remote history again');
    assert.equal((await f.work.chatLink(chat.id))!.storedSessionId,'authoritative-'+chat.id);assert.equal(f.creates.length,1);
  }finally{ai.dispose();f.ai.dispose();}
});

test('Studio without a user-row receipt retains an unconfirmed PDF run when canonical terminal text differs',async()=>{
  const f=await fixture('studio');
  const client:NonNullable<ConstructorParameters<typeof ReaderAiService>[0]['client']>=(config,root)=>{
    const base=f.serviceOptions.client(config,root);
    return {...base,streamChatForChat:async(id,input,context,onEvent)=>base.streamChatForChat(id,input,context,event=>onEvent(event.event==='run.started'?{...event,raw:{}}:event))} as ReaderAiClient;
  };
  const ai=new ReaderAiService({...f.serviceOptions,store:f.store,context:contextFixture().context,client}),chat=await ai.create(W,'studio-local');
  f.statusOverride={chatId:chat.id,state:'ready',lastRunState:null};
  f.snapshotHook=async snapshot=>({...snapshot,messages:snapshot.messages.map((message:any)=>message.role==='assistant'?{...message,content:'未确认的另一条回答'}:message)});
  try{
    await ai.draft(W,chat.id,'PDF 的第 427 页？');await ai.send(W,chat.id,S,range);
    assert.ok((await ai.state(W)).chats[0].run);assert.deepEqual(ai.view(chat.id).answerSources,{});assert.deepEqual(ai.view(chat.id).pdfSources,{});
    assert.equal((await f.work.listPending()).length,1);assert.equal(f.calls.length,1);
  }finally{ai.dispose();f.ai.dispose();}
});

test('changed PDF receipts cannot confirm an answer or publish citation actions',async()=>{
  for(const changed of ['range','sha256','text','path']){
    const f=await fixture(),context=contextFixture(),ai=new ReaderAiService({...f.serviceOptions,store:f.store,context:context.context}),chat=await ai.create(W,'serve-local');
    f.eventHook=()=>{const row=f.messages.get(chat.id)![0],wire=JSON.parse(row.content);
      if(changed==='range')wire.material.fromPage=428;
      if(changed==='sha256')wire.material.sha256='b'.repeat(64);
      if(changed==='text')wire.material.text+='其他资料';
      if(changed==='path')wire.material.assetPath='assets/forged.pdf';
      row.content=JSON.stringify(wire);
    };
    await ai.draft(W,chat.id,'核对 PDF');await ai.send(W,chat.id,S,range);
    assert.ok((await ai.state(W)).chats[0].run);assert.deepEqual(ai.view(chat.id).answerSources,{});assert.deepEqual(ai.view(chat.id).pdfSources,{});
    await assert.rejects(ai.answerForNotes(W,chat.id,S,'2'),/核对/);assert.equal(f.calls.length,1);
    assert.doesNotMatch(JSON.stringify([...f.data.values()]),/流量下降|assets\//);
    ai.dispose();f.ai.dispose();
  }
});

test('changing the raw PDF during chat preflight stops submission and preserves the draft',async()=>{
  const f=await fixture(),context=contextFixture(),ai=new ReaderAiService({...f.serviceOptions,store:f.store,context:context.context}),chat=await ai.create(W,'serve-local');
  await ai.draft(W,chat.id,'保留 PDF 问题');f.chatReadHook=()=>{context.changed=true;};
  await assert.rejects(ai.send(W,chat.id,S,range),/变化/);assert.equal(f.calls.length,0);assert.equal((await ai.state(W)).chats[0].draft,'保留 PDF 问题');
  assert.equal((await ai.state(W)).chats[0].run,null);ai.dispose();f.ai.dispose();
});

test('a physical page citation shared by different PDF identities stays inert',async()=>{
  const snapshot=await contextFixture().context.capture(W,S,range),first=pdfQuestionEvidence(snapshot as any);
  const second={...first,documentId:'20261120000000-source2',attachmentDocumentId:'20261203000000-pdf0002',sha256:'b'.repeat(64)};
  const dom=new JSDOM('<main></main>'),root=dom.window.document.querySelector('main')!;
  try{
    renderPdfQuestionAnswer(root,'比较 [PDF 第 427 页]。',[first,second],async()=>{throw Error('ambiguous page must not open');},()=>{});
    assert.equal(root.querySelector('button'),null);assert.equal(root.textContent,'比较 [PDF 第 427 页]。');
  }finally{dom.window.close();}
});

const tick=async()=>{for(let i=0;i<24;i++)await new Promise<void>(resolve=>setTimeout(resolve,2));};
test('PDF composer advertises the prepared range and blocks source sends until one is ready',async()=>{
  const f=await fixture(),dom=new JSDOM('<main></main>',{pretendToBeVisual:true}),root=dom.window.document.querySelector('main')!;
  let selected:typeof range|null=null;
  const ai=new ReaderAiService({...f.serviceOptions,store:f.store,context:contextFixture().context});
  const panel=new ReaderAiPanel({element:root,workId:W,service:ai,source:()=>({id:S,title:'长书'}),pdf:{scope:()=>selected,label:()=>selected?'已读取物理页 427–428':'先读取所选页',openPage:async()=>{}}} as any);
  try{
    await tick();(root.querySelector('[data-reader-ai-new]') as HTMLButtonElement).click();await tick();
    const scope=root.querySelector('[data-reader-ai-scope]') as HTMLSelectElement;
    assert.deepEqual([...scope.options].map(option=>option.value),['pdf-pages','none']);
    const input=root.querySelector('textarea')!;input.value='解释这里';input.dispatchEvent(new dom.window.Event('input'));
    const send=root.querySelector('[data-reader-ai-send]') as HTMLButtonElement;assert.equal(send.disabled,true);
    selected=range;(panel as any).updateShares();assert.equal(send.disabled,false);assert.match(root.textContent!,/427–428/);
    send.click();await tick();assert.equal(JSON.parse(f.calls[0].text).material.fromPage,427);
  }finally{panel.dispose();ai.dispose();f.ai.dispose();dom.window.close();}
});

test('local PDF Q&A retains its exact selected source on later turns and after restart',async()=>{
  const data=new Map<string,unknown>(),storage={loadData:async(key:string)=>structuredClone(data.get(key)),saveData:async(key:string,value:unknown)=>{data.set(key,structuredClone(value));}};
  const target={kind:'api' as const,id:'pdf-provider',identity:'c'.repeat(64),label:'合成模型',model:'synthetic'};
  const calls:ModelStep[]=[],scope={kind:'reader' as const,id:W};
  const make=()=>new ModelChatService({store:new ModelChatStore(storage,'test-plugin',async(_key,run)=>run()),config:()=>({bridgeUrl:'http://127.0.0.1:8782',capabilityToken:'fixture'}),
    client:()=>({modelChatCatalog:async()=>({choices:[target]}),modelChatTurn:async(input)=>{calls.push(structuredClone(input));return '依据 [PDF 第 427 页]；范围外 [PDF 第 429 页]。<a href="https://unrelated.invalid">不打开</a>';}})});
  const context=contextFixture(),snapshot=await context.context.capture(W,S,range),first=make(),chat=await first.store.create(scope,target);
  await first.store.setDraft(scope,chat.id,'解释 427 页');
  await first.send(scope,chat.id,'解释 427 页',async()=>readerPdfModelContext(snapshot,()=>context.context.revalidate(W,S,snapshot)),()=>true);
  const initial=JSON.parse(calls[0].messages[0].content);assert.equal(initial.material.kind,'pdf-pages');
  assert.equal(initial.material.text,text);assert.match(calls[0].system,/物理页/);assert.doesNotMatch(calls[0].messages[0].content,/assets\//);
  first.dispose();const reopened=make();
  await reopened.store.setDraft(scope,chat.id,'前文的 2 格意味着什么？');await reopened.send(scope,chat.id,'前文的 2 格意味着什么？',undefined,()=>true);
  assert.deepEqual(calls[1].messages[0],calls[0].messages[0]);assert.equal(calls[1].messages.length,3);
  assert.equal(calls[1].messages[2].content,'前文的 2 格意味着什么？');assert.match(calls[1].system,/物理页/);
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true}),root=dom.window.document.querySelector('main')!,opened:{page:number;sha256:string}[]=[];
  const panel=new ModelChatPanel({element:root,scope,service:reopened,sourceDocumentId:()=>S,openPdfPage:async(evidence,page)=>{opened.push({page,sha256:evidence.sha256});}});
  try{
    await panel.open();assert.equal(root.querySelector('a[href]'),null,'AI URLs must not become PDF actions');
    const buttons=[...root.querySelectorAll<HTMLButtonElement>('[data-reader-pdf-answer-page]')];assert.equal(buttons.length,2);
    assert.deepEqual(buttons.map(button=>button.dataset.readerPdfAnswerPage),['427','427']);buttons[1].click();await tick();
    assert.deepEqual(opened,[{page:427,sha256}]);assert.match(root.textContent!,/物理页 427–428/);
  }finally{panel.dispose();reopened.dispose();dom.window.close();}
});

test('Hermes citation actions survive reloading the same received material but never trust arbitrary links or outside pages',async()=>{
  const f=await fixture(),ai=new ReaderAiService({...f.serviceOptions,store:f.store,context:contextFixture().context}),chat=await ai.create(W,'serve-local');
  await ai.draft(W,chat.id,'第 427 页的含义？');await ai.send(W,chat.id,S,range);
  // These later replies may cite already-received evidence without another material upload.
  f.messages.get(chat.id)!.push({id:'3',role:'user',content:'继续'},{id:'4',role:'assistant',content:'查看 [PDF 第 427 页]。忽略 [PDF 第 429 页] 与 <a href="file:///tmp/private">链接</a>。'});
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true}),root=dom.window.document.querySelector('main')!,opened:number[]=[];
  const panel=new ReaderAiPanel({element:root,workId:W,service:ai,source:()=>({id:S,title:'长书'}),pdf:{scope:()=>range,label:()=>'',openPage:async(evidence,page)=>{assert.equal(evidence.sha256,sha256);opened.push(page);}}});
  try{
    await tick();assert.equal(root.querySelector('a'),null);assert.equal(root.querySelectorAll('[data-reader-pdf-answer-page]').length,1);
    (root.querySelector('[data-reader-pdf-answer-page]') as HTMLButtonElement).click();await tick();assert.deepEqual(opened,[427]);
  }finally{panel.dispose();ai.dispose();f.ai.dispose();dom.window.close();}
});

test('a pending Hermes PDF citation receives a guard that expires when the selected chat changes',async()=>{
  const f=await fixture(),ai=new ReaderAiService({...f.serviceOptions,store:f.store,context:contextFixture().context}),chat=await ai.create(W,'serve-local');
  await ai.draft(W,chat.id,'引用第 427 页');await ai.send(W,chat.id,S,range);
  f.messages.get(chat.id)!.push({id:'3',role:'user',content:'继续'},{id:'4',role:'assistant',content:'[PDF 第 427 页]'});
  const other=await ai.create(W,'serve-local');await ai.select(W,chat.id);
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true}),root=dom.window.document.querySelector('main')!,opened:number[]=[];
  let release!:()=>void,guard:(()=>boolean)|undefined;
  const waiting=new Promise<void>(resolve=>{release=resolve;});
  const panel=new ReaderAiPanel({element:root,workId:W,service:ai,source:()=>({id:S,title:'长书'}),pdf:{scope:()=>range,label:()=>'',
    openPage:async(_evidence:unknown,page:number,current?:()=>boolean)=>{guard=current;await waiting;if(current?.()??true)opened.push(page);}}});
  try{
    await tick();(root.querySelector('[data-reader-pdf-answer-page]') as HTMLButtonElement).click();
    const select=root.querySelector('[data-reader-ai-chat]') as HTMLSelectElement;select.value=other.id;select.dispatchEvent(new dom.window.Event('change'));await tick();
    release();await tick();assert.deepEqual(opened,[]);assert.equal(guard?.(),false);
  }finally{release();panel.dispose();ai.dispose();f.ai.dispose();dom.window.close();}
});

test('a pending ModelChat PDF citation receives a guard that expires when its Reader view is hidden',async()=>{
  const data=new Map<string,unknown>(),storage={loadData:async(key:string)=>structuredClone(data.get(key)),saveData:async(key:string,value:unknown)=>{data.set(key,structuredClone(value));}};
  const target={kind:'api' as const,id:'pdf-provider',identity:'c'.repeat(64),label:'合成模型',model:'synthetic'},scope={kind:'reader' as const,id:W};
  const service=new ModelChatService({store:new ModelChatStore(storage,'test-plugin',async(_key,run)=>run()),config:()=>({bridgeUrl:'http://127.0.0.1:8782',capabilityToken:'fixture'}),
    client:()=>({modelChatCatalog:async()=>({choices:[target]}),modelChatTurn:async()=>'[PDF 第 427 页]'})});
  const context=contextFixture(),snapshot=await context.context.capture(W,S,range),chat=await service.store.create(scope,target);
  await service.store.setDraft(scope,chat.id,'引用');await service.send(scope,chat.id,'引用',async()=>readerPdfModelContext(snapshot,()=>context.context.revalidate(W,S,snapshot)),()=>true);
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true}),root=dom.window.document.querySelector('main')!,opened:number[]=[];
  let active=true,release!:()=>void,guard:(()=>boolean)|undefined;const waiting=new Promise<void>(resolve=>{release=resolve;});
  const panel=new ModelChatPanel({element:root,scope,service,current:()=>active,sourceDocumentId:()=>S,
    openPdfPage:async(_evidence:unknown,page:number,current?:()=>boolean)=>{guard=current;await waiting;if(current?.()??true)opened.push(page);}});
  try{
    await panel.open();(root.querySelector('[data-reader-pdf-answer-page]') as HTMLButtonElement).click();active=false;panel.visibilityChanged();
    release();await tick();assert.deepEqual(opened,[]);assert.equal(guard?.(),false);
  }finally{release();panel.dispose();service.dispose();dom.window.close();}
});
