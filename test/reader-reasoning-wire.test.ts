import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Runtime-only bridge module.
import {postModelText} from '../scripts/model-api-wire.mjs';
// @ts-expect-error Runtime-only bridge module.
import {readApiCatalog,selectApiAgent} from '../scripts/reader-model-completions.mjs';
for(const protocol of ['openai-chat','openai-responses'])test(`explicit effort reaches ${protocol} without changing prompt or messages`,async()=>{
 let body:any;
 const fetchImpl=async(_url:string,options:any)=>{body=JSON.parse(options.body);return new Response('{}');};
 await postModelText(fetchImpl,{origin:'https://synthetic.example/v1',protocol,reasoningEffort:'high'},'synthetic','instructions',[{role:'user',content:'selected text'}],undefined);
 assert.equal(protocol==='openai-chat'?body.reasoning_effort:body.reasoning?.effort,'high');
 assert.equal(body.model,'synthetic');assert.ok(JSON.stringify(body).includes('selected text'));
 await postModelText(fetchImpl,{origin:'https://synthetic.example/v1',protocol},'synthetic','instructions',[{role:'user',content:'selected text'}],undefined);
 assert.equal(body.reasoning,undefined);assert.equal(body.reasoning_effort,undefined);
});
test('a retired API model retains its explicit effort identity for receipt inspection',async()=>{
 const profiles=[{id:'test',name:'Synthetic',baseUrl:'https://synthetic.example/v1',apiKey:'',models:['one']}];
 const catalog=await readApiCatalog({readProfiles:async()=>profiles},[],true),high=catalog.agents.find((a:any)=>a.reasoning?.effort==='high');
 assert.ok(high);const body={agentId:high.descriptor.agentId,agentIdentity:high.identity};
 profiles[0].models=[];const retired=await readApiCatalog({readProfiles:async()=>profiles},[],true);
 const restored=selectApiAgent(retired,body,{...body,connectionId:'reader-model-api',profile:'one'});
 assert.equal(restored.config.reasoningEffort,'high');assert.equal(restored.identity,high.identity);
});
test('legacy single-provider effort receipts remain bound to the original model after settings choose another model',async()=>{
 const profiles=[{id:'legacy',name:'Synthetic',baseUrl:'https://synthetic.example/v1',apiKey:'',legacyModel:'one',models:['one']}];
 const catalog=await readApiCatalog({readProfiles:async()=>profiles},[],true),high=catalog.agents.find((a:any)=>a.reasoning?.effort==='high');
 const body={agentId:high.descriptor.agentId,agentIdentity:high.identity};
 profiles[0].legacyModel='two';profiles[0].models=['two'];
 const retired=await readApiCatalog({readProfiles:async()=>profiles},[],true);
 const restored=selectApiAgent(retired,body,{...body,connectionId:'reader-model-api',profile:'one'});
 assert.equal(restored.config.reasoningEffort,'high');assert.equal(restored.descriptor.profile,'one');assert.equal(restored.identity,high.identity);
});
