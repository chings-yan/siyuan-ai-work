import test from 'node:test';
import assert from 'node:assert/strict';
import {ModelChatService} from '../src/model-chat/service.ts';
import {ModelChatStore} from '../src/model-chat/store.ts';
import {HermesBridgeClient,BridgeError} from '../src/bridge.ts';
import type {ModelStep} from '../src/model-chat/agent.ts';

const scope={kind:'reader' as const,id:'20261201000000-abcdefg'}, doc='20261201000001-abcdefg';
const target={kind:'api' as const,id:'test-api',identity:'a'.repeat(64),label:'合成服务',model:'mock'};
function setup(turn:(input:ModelStep)=>Promise<string>){
 const state=new Map<string,unknown>();
 const store=new ModelChatStore({loadData:async k=>structuredClone(state.get(k)),saveData:async(k,v)=>{state.set(k,structuredClone(v));}},'test-plugin',async(_key,run)=>run());
 const config={bridgeUrl:'http://127.0.0.1:8782',capabilityToken:'fixture'};
 const service=new ModelChatService({store,config:()=>config,client:()=>({modelChatCatalog:async()=>({choices:[target]}),modelChatTurn:turn})});
 return {service,store,config};
}

test('ordinary chat with Hermes off preserves two turns and verifies the answer source',async()=>{
 const calls:ModelStep[]=[];const {service,store}=setup(async input=>{calls.push(input);return '答'+calls.length;});
 const chat=await store.create(scope,target);
 for(const ask of ['一','二']){
  await store.setDraft(scope,chat.id,ask);
  await service.send(scope,chat.id,ask,async()=>({title:'文章',text:'合成正文',sourceDocumentId:doc}),()=>true);
 }
 assert.deepEqual(calls[1].messages.slice(0,2),[{role:'user',content:'一'},{role:'assistant',content:'答1'}]);
 const saved=(await store.read(scope)).chats[0];assert.equal(saved.messages.length,4);
 assert.equal((await service.answer(scope,chat.id,saved.messages[1].id,doc)).content,'答1');
 await assert.rejects(service.answer({...scope,kind:'work'},chat.id,saved.messages[1].id,doc));
 await assert.rejects(service.answer(scope,chat.id,saved.messages[1].id,scope.id));service.dispose();
});
test('switching pairing during material preparation prevents dispatch and retains draft',async()=>{
 let calls=0;const {service,store,config}=setup(async()=>{calls++;return '答';});
 const chat=await store.create(scope,target);await store.setDraft(scope,chat.id,'一');
 await assert.rejects(service.send(scope,chat.id,'一',async()=>{config.capabilityToken='other';return {title:'',text:'',sourceDocumentId:null};},()=>true));
 assert.equal(calls,0);assert.equal((await store.read(scope)).chats[0].draft,'一');service.dispose();
});
test('transport uncertainty preserves local question for explicit recovery only',async()=>{
 let calls=0;const {service,store}=setup(async()=>{calls++;throw Error('no response');});const chat=await store.create(scope,target);await store.setDraft(scope,chat.id,'问');
 await assert.rejects(service.send(scope,chat.id,'问',undefined,()=>true));
 const saved=(await store.read(scope)).chats[0];assert.equal(saved.pending?.state,'unknown');assert.equal(saved.messages.length,0);
 await assert.rejects(service.send(scope,chat.id,'问',undefined,()=>true));assert.equal(calls,1);service.dispose();
});
test('paired local model catalog needs no native document and reports older bridge safely',async()=>{
 const prev=globalThis.fetch;let ok=false;
 globalThis.fetch=async(input,init)=>{const h=new Headers(init?.headers);assert.equal(h.get('x-siyuan-collab-token'),'fixture');assert.equal(h.get('x-siyuan-document-root'),null);
  assert.equal(String(input),'http://localhost:8782/model-chat/catalog');return ok?Response.json({data:{choices:[target]}}):Response.json({error:{message:'private diagnostic'}},{status:404});};
 try{const cli=new HermesBridgeClient({bridgeUrl:'http://localhost:8782',capabilityToken:'fixture'});
 await assert.rejects(cli.modelChatCatalog('api'),(e:unknown)=>e instanceof BridgeError&&e.code==='model_chat_unsupported'&&!e.message.includes('private'));
 ok=true;assert.deepEqual((await cli.modelChatCatalog('api')).choices,[target]);}finally{globalThis.fetch=prev;}
});

test('a rejected local answer can be recovered without holding a send lease',async()=>{
 const {service,store}=setup(async()=>'答');const chat=await store.create(scope,target);await store.setDraft(scope,chat.id,'问');
 const previous=store.complete.bind(store);store.complete=async()=>{throw Error('answer validation failed');};
 await assert.rejects(service.send(scope,chat.id,'问',undefined,()=>true),/validation/);
 const saved=(await store.read(scope)).chats[0];assert.notEqual(saved.pending?.state,'sending');
 await store.recover(scope,chat.id,saved.pending!.id);store.complete=previous;
 await service.send(scope,chat.id,'问',undefined,()=>true);assert.equal((await store.read(scope)).chats[0].messages.length,2);service.dispose();
});
test('global activity exposes no prompts and old controls cannot stop the next turn',async()=>{
 const {service,store}=setup(async()=> '答');
 const chat=await store.create(scope,target);
 await store.setDraft(scope,chat.id,'secret');
 const first=service.send(scope,chat.id,'secret',undefined,()=>true);
 const [old]=service.running();
 assert.equal(old.kind,'reader');
 assert.deepEqual(Object.keys(old).sort(),['id','kind','stop','title']);
 await first;assert.equal(service.running().length,0);
 await store.setDraft(scope,chat.id,'more');
 const second=service.send(scope,chat.id,'more',undefined,()=>true);
 assert.notEqual(service.running()[0].id,old.id);
 old.stop();await second;
 await store.setDraft(scope,chat.id,'stop');
 const third=service.send(scope,chat.id,'stop',undefined,()=>true);
 service.running()[0].stop();
 await assert.rejects(third);
 assert.equal(service.running().length,0);service.dispose();
});
