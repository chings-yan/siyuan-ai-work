import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {createServer, type Server, type ServerResponse} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test, {type TestContext} from 'node:test';
// @ts-expect-error The Bridge HTTP handler is a native Node module.
import {createReaderRunRoutes} from '../scripts/reader-map-a2a.mjs';
// @ts-expect-error Production ACL helper is native ESM.
import {restrictPrivatePath} from '../scripts/bridge-private-file.mjs';
import {mapPrompt, reviewPrompt} from '../scripts/reader-map-a2a-protocol.mjs';
import {readGenerationCatalog} from '../src/reader/work-map-types.ts';
import {BridgeError,createBridgeClient} from '../src/bridge.ts';
import {CAP, WORK, SOURCE, OTHER, BEARER, hash, listen, close, send, setup, TITLE, TEXT, OUTPUT} from './helpers/reader-a2a-fixture.ts';

const media='application/vnd.hermes-workbench.reader-model-api+json';
const providersMedia='application/vnd.hermes-workbench.reader-model-providers+json';
const connectionId='reader-model-api';
const agentId='reader-api';
const model='example/custom-model';
const apiKey='private-synthetic-model-key';
const title='合成资料标题';
const text='A synthetic article with a private statement.';
const notes='A reader note from this article alone.';
const focus='Check the evidence';
const output='{"title":"合成结果","value":"'+'文'.repeat(6000)+'"}';
const catalog='/reader/map-agents';
const maps='/reader/map-runs';
const reviews='/reader/review-runs';
test('a legacy Hermes map submission keeps the original Unicode prompt bytes on the wire',async t=>{
  const h=await setup(t), request=await h.bridge('reader');
  const agent=(await request(catalog)).body.data.agents[0];
  const text='原有正文\u2028另一行\u0085末行';
  const body={operationId:randomUUID(),sourceId:SOURCE,sourceTitle:TITLE,text,sourceDigest:hash(text),
    agentId:agent.agentId,agentIdentity:agent.identity};
  assert.equal((await request(maps,body)).body.data.state,'complete');
  const sent=h.calls.find(call=>call.rpc?.method==='SendMessage');
  assert.equal(sent?.rpc?.params.message.parts[0].text,mapPrompt(TITLE,text));
});

function completion() {
  return {id:'chatcmpl-synthetic.1',object:'chat.completion',model,created:1700000000,choices:[
    {index:0,finish_reason:'stop',message:{role:'assistant',content:output}}]};
}
function keys(identity:string) {
  return {connectionId,agentId,agentIdentity:identity,sourceId:SOURCE,sourceDigest:hash(text),operationId:randomUUID()};
}
async function modelEndpoint(t:TestContext) {
  const calls:{path:string;method:string;headers:Record<string,unknown>;body:any}[]=[];
  const service={reply:(res:ServerResponse,_request:{model:string})=>send(res,completion())};
  const server=createServer(async(req,res)=>{
    const chunks:Buffer[]=[];
    for await(const bytes of req)chunks.push(Buffer.from(bytes));
    const str=Buffer.concat(chunks).toString();
    calls.push({method:req.method!,path:req.url!,headers:req.headers,body:str?JSON.parse(str):null});
    service.reply(res,calls.at(-1)!.body);
  });
  const base=await listen(server);
  t.after(()=>close(server));
  return {base,calls,service};
}
type Profile={baseUrl:string;model:string;apiKey:string;revision:number};
async function fixture(t:TestContext) {
  const directory=await mkdtemp(join(tmpdir(),'reader-model-completions-'));
  const {base,calls,service}=await modelEndpoint(t), bridges:Server[]=[];
  const config={value:{baseUrl:base+'/v1',model,apiKey,revision:1} as Profile|null};
  t.after(async()=>{for(const b of bridges)await close(b);await rm(directory,{recursive:true,force:true});});
  if(process.platform==='win32')await restrictPrivatePath(directory,true);
  async function start(env:Record<string,string>={},capability=CAP,timeout=3000) {
    const run=createReaderRunRoutes({directory,capability,timeoutMs:100,apiTimeoutMs:timeout,env,fetchImpl:fetch,
      apiSettings:{readProfiles:async()=>config.value?[{
        id:'legacy',name:'原有服务',baseUrl:config.value.baseUrl,models:[config.value.model],
        apiKey:config.value.apiKey,legacyModel:config.value.model}]:[]}});
    const http=createServer(async(req,res)=>{
      await run(req,new URL(req.url!,'http://localhost'),req.headers['x-siyuan-document-root'],(status:number,value:unknown)=>send(res,value,status));
    });
    bridges.push(http);const url=await listen(http);
    return async(path:string,body?:Record<string,unknown>,work=WORK,accept=media)=>{
      const response=await fetch(url+path,{method:body?'POST':'GET',headers:{Accept:accept,'Content-Type':'application/json','X-Siyuan-Document-Root':work},
        ...(body?{body:JSON.stringify(body)}:{})});
      return {status:response.status,body:await response.json() as any};
    };
  }
  const call=await start();
  async function apiAgent() {
    const reply=await call(catalog);assert.equal(reply.status,200);
    const agent=reply.body.data.agents.find((a:any)=>a.connectionId===connectionId);
    assert.ok(agent,'configured API agent must appear in the reading catalog');
    return agent;
  }
  return {directory,calls,service,base,config,call,start,apiAgent};
}

test('an explicit API profile works alongside an unavailable Hermes discovery and exposes only its destination host and model',async t=>{
  const f=await fixture(t), agent=await f.apiAgent();
  assert.match(agent.identity,/^[a-f0-9]{64}$/);
  assert.deepEqual(agent,{connectionId,agentId,installId:null,profile:model,name:'API · '+new URL(f.base).host,identity:agent.identity});
  assert.deepEqual(f.calls,[]);
  const down=await f.start({HERMES_READER_A2A_URL:'invalid synthetic URL',HERMES_READER_A2A_AGENTS:'reader',HERMES_READER_A2A_TOKEN:BEARER});
  assert.deepEqual((await down(catalog)).body.data.agents,[agent]);
  f.config.value!.apiKey='changed-synthetic-model-key';
  assert.equal((await f.apiAgent()).identity,agent.identity);
  f.config.value!.baseUrl+='/different-prefix';
  assert.notEqual((await f.apiAgent()).identity,agent.identity);
  const changed=(await f.apiAgent()).identity;
  f.config.value!.model='other-configured-model';
  assert.notEqual((await f.apiAgent()).identity,changed);
});

for (const version of [3, 4, 5] as const) test('review v' + version + ' posts two separate messages, then writes a private verifiable result recoverable without another upstream call',async t=>{
  const f=await fixture(t), agent=await f.apiAgent();
  const withNotes=version!==4;
  const ids={...keys(agent.identity),reviewVersion:version,...(withNotes?{notesDigest:hash(notes)}:{})};
  const body={...ids,sourceTitle:title,text,...(withNotes?{notesText:notes}:{})};
  const first=await f.call(reviews,body);
  assert.equal(first.status,200);const receipt=first.body.data;
  assert.equal(receipt.state,'complete');assert.equal(receipt.output,output);assert.equal(receipt.taskId,'chatcmpl-synthetic.1');
  assert.equal(receipt.workId,WORK);assert.equal(receipt.reviewVersion,version);assert.equal(receipt.notesDigest,withNotes?hash(notes):undefined);assert.ok(Number.isFinite(Date.parse(receipt.generatedAt)));
  assert.deepEqual(receipt.agent,{agentId,connectionId,installId:null,profile:model});
  assert.deepEqual(f.calls.map(c=>[c.method,c.path]),[['POST','/v1/chat/completions']]);
  const [{headers,body:request}]=f.calls;
  assert.equal(headers.authorization,'Bearer '+apiKey);
  assert.equal(headers['x-siyuan-collab-token'],undefined);assert.equal(headers['a2a-version'],undefined);
  assert.deepEqual(Object.keys(request).sort(),['messages','model','stream']);assert.equal(request.model,model);assert.equal(request.stream,false);
  assert.deepEqual(request.messages.map((m:any)=>m.role),['system','user']);
  assert.ok(!request.messages[0].content.includes(text)&&!request.messages[0].content.includes(notes));
  const material=JSON.parse(request.messages[1].content);
  assert.equal(material.title,title);assert.equal(material.passages[0].text,text);assert.deepEqual(material.notes,withNotes?[{id:'N1',text:notes}]:undefined);
  assert.equal(request.messages[0].content+'\n'+request.messages[1].content,reviewPrompt(title,text,version,withNotes?notes:undefined));
  const encoded=JSON.stringify(request);for(const privateValue of [CAP,apiKey,WORK,SOURCE,ids.operationId,ids.sourceDigest])assert.ok(!encoded.includes(privateValue));
  const restart=await f.start();assert.deepEqual((await restart(reviews+'/inspect',ids)).body,first.body);
  assert.deepEqual((await restart(reviews,body)).body,first.body);assert.equal(f.calls.length,1);
  const relabelled={...ids,reviewVersion:version===3?5:version===5?3:2};
  assert.equal((await restart(reviews+'/inspect',relabelled)).status,403);
  const files=await readdir(f.directory);
  let saved='';
  for(const name of files)saved+=await readFile(join(f.directory,name),'utf8');
  for(const privateValue of [CAP,apiKey,BEARER,text,notes,title,f.base])assert.ok(!saved.includes(privateValue));
  const resultPath=files.find(n=>n.endsWith('.api-result.json'))!;
  const path=join(f.directory,resultPath);const stored=JSON.parse(await readFile(path,'utf8'));
  stored.output='changed by a different writer';await writeFile(path,JSON.stringify(stored));
  const tampered=await restart(reviews+'/inspect',ids);assert.ok(tampered.status>=400);assert.equal(tampered.body.data,undefined);
  assert.equal(f.calls.length,1);
});

test('concurrent API map submissions share one claim and credentials, origin, work, source, focus, and purpose scope it',async t=>{
  const f=await fixture(t);const ids={...keys((await f.apiAgent()).identity),qualityVersion:2,focusDigest:hash(focus)};
  const body={...ids,sourceTitle:title,text,focus};
  const concurrent=await Promise.all([f.call(maps,body),f.call(maps,body),f.call(maps,body)]);
  assert.ok(concurrent.every(r=>r.status===200));assert.equal(f.calls.length,1);
  const complete=await f.call(maps+'/inspect',ids);assert.equal(complete.body.data.state,'complete');
  assert.equal(JSON.parse(f.calls[0].body.messages[1].content).focus,focus);
  const wrongBodies=[{...ids,sourceId:OTHER},{...ids,sourceDigest:hash('other')},{...ids,focusDigest:hash('other')}];
  for(const wrong of wrongBodies)assert.equal((await f.call(maps+'/inspect',wrong)).status,403);
  assert.equal((await f.call(maps+'/inspect',ids,OTHER)).status,403);
  const otherPair=await f.start({},'another-private-capability-'.repeat(3));
  assert.equal((await otherPair(maps+'/inspect',ids)).status,403);
  const {qualityVersion,focusDigest,...review}=ids;assert.equal((await f.call(reviews+'/inspect',{...review,reviewVersion:2})).status,403);
  const {connectionId:ignored,...hermes}=ids;assert.notEqual((await f.call(maps+'/inspect',hermes)).status,200);
  const initial=f.config.value!;f.config.value={...initial,apiKey:'new-api-key'};assert.equal((await f.call(maps+'/inspect',ids)).status,403);
  f.config.value={...initial,baseUrl:f.base+'/different'};assert.notEqual((await f.call(maps+'/inspect',ids)).status,200);
  f.config.value=null;assert.notEqual((await f.call(maps+'/inspect',ids)).status,200);
  assert.equal(f.calls.length,1);
});

test('automatic API maps send only the selected chapter or excerpt and recover the matching scope',async t=>{
  const f=await fixture(t),agent=await f.apiAgent();
  for(const sourceKind of ['chapter','selection']){
    const excerpt=sourceKind==='selection'?'月'.repeat(60000):'短章节。';
    const ids={...keys(agent.identity),sourceDigest:hash(excerpt),qualityVersion:2,focusDigest:hash(''),sourceKind,scopeDigest:hash(sourceKind+'-location')};
    const body={...ids,sourceTitle:title,text:excerpt,focus:''},long=excerpt.padEnd(60001,'字');
    assert.equal((await f.call(maps,{...body,text:long,sourceDigest:hash(long)})).status,413);
    const result=await f.call(maps,body);
    assert.equal(result.status,200);assert.equal(result.body.data.sourceKind,sourceKind);assert.equal(result.body.data.scopeDigest,ids.scopeDigest);
    const messages=f.calls.at(-1)!.body.messages;
    const material=JSON.parse(messages[1].content);
    assert.deepEqual(Object.keys(material).sort(),['passages','title']);
    assert.equal(material.title,title);
    assert.equal(material.passages.map((p:{text:string})=>p.text).join(''),excerpt);
    assert.match(messages[0].content,sourceKind==='chapter'?/仅.*原文章节/:/仅.*原文选段/);
    assert.match(messages[0].content,/自行提炼|自动提炼/);
    assert.doesNotMatch(messages[0].content,/\bfocus\b|通读全文/);
    const restart=await f.start();
    assert.equal((await restart(maps+'/inspect',{...ids,sourceKind:sourceKind==='chapter'?'selection':'chapter'})).status,403);
    assert.deepEqual((await restart(maps+'/inspect',ids)).body,result.body);
  }
  assert.equal(f.calls.length,2);
});

test('timeouts, broken responses, redirects, and server errors remain uncertain on duplicate submit and after restart',async t=>{
  const f=await fixture(t);const agent=await f.apiAgent();const short=await f.start({},CAP,160);
  for(const respond of [(res:ServerResponse)=>{res.destroy();},(res:ServerResponse)=>{send(res,{error:apiKey},500);},
    (res:ServerResponse)=>{res.writeHead(307,{Location:f.base+'/forbidden'});res.end();},
    (res:ServerResponse)=>{res.writeHead(200,{'Content-Type':'application/json'});res.write('{');}]){
    f.service.reply=respond;const ids=keys(agent.identity);const body={...ids,sourceTitle:title,text};
    const before=f.calls.length;const sent=await short(maps,body);assert.equal(sent.status,200);
    assert.equal(sent.body.data.state,'pending');assert.equal(sent.body.data.taskId,null);
    assert.deepEqual((await (await f.start())(maps+'/inspect',ids)).body,sent.body);
    assert.deepEqual((await short(maps,body)).body,sent.body);
    assert.equal(f.calls.length,before+1);
  }
});

test('only one bounded, text-only final completion is accepted; a confirmed refusal remains redacted and inspectable',async t=>{
  const f=await fixture(t), agent=await f.apiAgent();
  const cases:[(res:ServerResponse)=>void,string][]=[
    [res=>send(res,{error:apiKey},401),'reader_api_auth'],
    [res=>send(res,{error:apiKey},422),'reader_api_rejected'],
  ];
  for(const edit of [
    (c:any)=>c.id='../secret',(c:any)=>c.id=apiKey,(c:any)=>c.model='unrelated-model',(c:any)=>c.object='chat.completion.chunk',
    (c:any)=>c.choices.push(c.choices[0]),(c:any)=>c.choices[0].index=1,(c:any)=>c.choices[0].finish_reason='length',
    (c:any)=>c.choices[0].message.role='tool',(c:any)=>c.choices[0].message.tool_calls=[{id:'id1'}],
    (c:any)=>c.choices[0].message.function_call={name:'f'},(c:any)=>c.choices[0].message.refusal='cannot',
    (c:any)=>c.choices[0].message.content=[{type:'text',text:'not a string'}],(c:any)=>c.choices[0].message.content=apiKey,
    (c:any)=>c.choices[0].message.content='x'.repeat(131073),(c:any)=>c.pad='x'.repeat(524288),
  ])cases.push([res=>{const c=completion();edit(c);send(res,c);},'reader_api_unverified']);
  for(const [respond,code] of cases) {
    const ids=keys(agent.identity);const body={...ids,sourceTitle:title,text};f.service.reply=respond;
    const before=f.calls.length;const refused=await f.call(maps,body);
    assert.equal(refused.body.error?.code,code);assert.equal(refused.body.data,undefined);assert.ok(!JSON.stringify(refused.body).includes(apiKey));
    assert.deepEqual((await f.call(maps+'/inspect',ids)).body,refused.body);
    assert.deepEqual((await f.call(maps,body)).body,refused.body);assert.equal(f.calls.length,before+1);
  }
});

test('orphaned API result, unrecognized routing, or sensitive material cannot create a new charge',async t=>{
  const f=await fixture(t), agent=await f.apiAgent();
  const ids=keys(agent.identity),body={...ids,sourceTitle:title,text};
  for(const changed of [{connectionId:'hermes-a2a-local'},{connectionId:'remote-api'},{agentId:'other'},{extra:'target'},{baseUrl:f.base},{apiKey}]){
    assert.ok((await f.call(maps,{...body,...changed})).status>=400);
  }
  for(const secret of [CAP,apiKey]){
    assert.ok((await f.call(maps,{...body,text:secret,sourceDigest:hash(secret)})).status>=400);
  }
  assert.equal(f.calls.length,0);
  assert.equal((await f.call(maps,body)).body.data.state,'complete');
  await rm(join(f.directory,hash(ids.operationId)+'.intent.json'));
  assert.equal((await f.call(maps,body)).body.error.code,'reader_map_storage');
  assert.equal(f.calls.length,1);
});

test('legacy Accept headers keep the Hermes-only catalog and vendor negotiation opts in to the extra private profile',async t=>{
  const f=await fixture(t);
  for(const oldAccept of ['*/*','application/json',media+';q=0',media+';q=0.000',media+'.v2']) {
    const old=await f.call(catalog,undefined,WORK,oldAccept);
    assert.deepEqual(old.body.data.agents,[]);
  }
  assert.equal((await f.call(catalog,undefined,WORK,'application/json, '+media+';q=0.8')).body.data.agents[0].connectionId,connectionId);
  const broken=await f.start({HERMES_READER_A2A_URL:'invalid synthetic URL',HERMES_READER_A2A_AGENTS:'reader'});
  assert.equal((await broken(catalog,undefined,WORK,'application/json')).body.error.code,'reader_map_config_invalid');
});

test('the old API catalog never projects a credential into the synthesized destination name',async t=>{
  const f=await fixture(t);
  f.config.value!.apiKey='API';
  const old=await f.call(catalog,undefined,WORK,media);
  assert.equal(old.body.data,undefined);
  assert.equal(old.body.error.code,'reader_api_config');
  assert.equal(f.calls.length,0);
});

async function catalogAt(base:string,accept:string) {
  const reply=await fetch(base+catalog,{headers:{Accept:accept,'X-Siyuan-Collab-Token':CAP,'X-Siyuan-Document-Root':WORK}});
  assert.equal(reply.status,200);return (await reply.json() as any).data.agents;
}
async function twoProviders(t:TestContext) {
  const hermes=await setup(t),bridge=hermes.call,first=await modelEndpoint(t),second=await modelEndpoint(t);
  const secondKey='private-synthetic-second-token';
  const old=await bridge('/reader/api-settings',{expectedRevision:0,baseUrl:first.base+'/v1',model,apiKey});
  assert.equal(old.status,200);
  let revision=old.body.data.revision;
  const change=async(update:Record<string,unknown>)=>{
    const reply=await bridge('/reader/api-providers',{...update,expectedRevision:revision});
    assert.equal(reply.status,200);revision=reply.body.data.revision;return reply.body.data.providers;
  };
  const primary={id:'legacy',name:'甲服务',baseUrl:first.base+'/v1',models:[model,'extended-model']};
  await change({action:'save',...primary});
  const providers=await change({action:'save',name:'乙服务',baseUrl:second.base+'/other/v1',models:[model],apiKey:secondKey});
  for(const endpoint of [first,second])endpoint.service.reply=(res,request)=>send(res,{...completion(),model:request.model});
  const choices=readGenerationCatalog(await catalogAt(bridge.base,providersMedia+', '+media)).filter(agent=>agent.connectionId===connectionId);
  assert.equal(choices.length,3);
  const find=(name:string,profile:string)=>{
    const found=choices.find(agent=>agent.name===name&&agent.profile===profile);assert.ok(found);
    const provider=providers.find((p:{name:string})=>p.name===name);
    assert.equal(found.identity,provider.models.find((m:{model:string})=>m.model===profile).identity);return found;
  };
  return {bridge,hermes,first,second,primary,secondKey,change,firstModel:find('甲服务',model),otherModel:find('甲服务','extended-model'),secondModel:find('乙服务',model)};
}

test('negotiated catalogs retain the old API slot and bind each new registry entry to its exact provider and model',async t=>{
  const {bridge,first,second,firstModel,otherModel,secondModel}=await twoProviders(t);
  const legacy={agentId,connectionId,profile:model,installId:null,name:'API · '+new URL(first.base).host,
    identity:hash(JSON.stringify([connectionId,first.base+'/v1',model]))};
  const historic=(await bridge(catalog)).body.data.agents;
  assert.equal(historic.length,1);assert.equal(historic[0].connectionId,'hermes-a2a-local');
  for(const accept of [media,providersMedia+';q=0, '+media]){
    assert.deepEqual(await catalogAt(bridge.base,accept),[...historic,legacy]);
  }
  for(const accept of ['application/json',providersMedia+';q=0, '+media+';q=0']){
    assert.deepEqual(await catalogAt(bridge.base,accept),historic);
  }
  assert.equal(firstModel.identity,legacy.identity);
  for(const target of [otherModel,secondModel])assert.equal(target.agentId,'reader-api-'+target.identity.slice(0,32));
  assert.equal(new Set([firstModel.identity,otherModel.identity,secondModel.identity]).size,3);
  assert.equal(first.calls.length,0);assert.equal(second.calls.length,0);
});

test('two loopback providers with the same model receive only their selected map or card materials and their own credential',async t=>{
  const {bridge,hermes,first,second,secondKey,firstModel,otherModel,secondModel}=await twoProviders(t);
  const requests=[
    {agent:firstModel,path:maps,withNotes:false},{agent:otherModel,path:reviews,withNotes:true},{agent:secondModel,path:reviews,withNotes:false}
  ];
  for(const [index,{agent,path,withNotes}] of requests.entries()){
    const article='material for selection '+index;
    const ids={...keys(agent.identity),agentId:agent.agentId,sourceDigest:hash(article),
      ...(path===reviews?{reviewVersion:withNotes?5:4,...(withNotes?{notesDigest:hash(notes)}:{})}:{})};
    const body={...ids,sourceTitle:title,text:article,...(withNotes?{notesText:notes}:{})};
    const result=await bridge(path,body);
    assert.equal(result.status,200);assert.equal(result.body.data.state,'complete');
    assert.deepEqual(result.body.data.agent,{agentId:agent.agentId,connectionId,profile:agent.profile,installId:null});
    assert.deepEqual((await (await hermes.bridge())(path+'/inspect',ids)).body,result.body);
    assert.deepEqual((await bridge(path,body)).body,result.body);
    const request=(index===2?second:first).calls.at(-1)!;
    assert.equal(request.path,index===2?'/other/v1/chat/completions':'/v1/chat/completions');
    assert.equal(request.method,'POST');assert.equal(request.body.model,agent.profile);
    assert.equal(request.headers.authorization,'Bearer '+(index===2?secondKey:apiKey));
    assert.deepEqual(request.body.messages.map((m:any)=>m.role),['system','user']);
    assert.ok(!request.body.messages[0].content.includes(article));
    assert.ok(request.body.messages[1].content.includes(article));
    assert.equal(request.body.messages[1].content.includes(notes),withNotes);
    for(const secret of [CAP,BEARER,index===2?apiKey:secondKey])assert.ok(!JSON.stringify(request).includes(secret));
  }
  const ids={...keys(secondModel.identity),agentId:secondModel.agentId};
  for(const forbidden of [{agentId:otherModel.agentId},{agentIdentity:otherModel.identity},{connectionId:undefined},{agentId:'reader-api-unrecognized'},
    {text:apiKey,sourceDigest:hash(apiKey)},{text:secondKey,sourceDigest:hash(secondKey)}]){
    assert.ok((await bridge(maps,{...ids,text,sourceTitle:title,...forbidden})).status>=400);
  }
  assert.equal(first.calls.length,2);assert.equal(second.calls.length,1);
  assert.ok(hermes.calls.every(call=>!call.rpc&&call.auth==='Bearer '+BEARER));
  second.service.reply=res=>{
    const answer=completion();answer.choices[0].message.content=JSON.stringify({title:apiKey});send(res,answer);
  };
  const rejected=await bridge(maps,{...ids,text,sourceTitle:title});
  assert.equal(rejected.body.error.code,'reader_api_unverified');
  assert.ok(!JSON.stringify(rejected.body).includes(apiKey));
  assert.deepEqual((await bridge(maps+'/inspect',ids)).body,rejected.body);
  assert.equal(second.calls.length,2);
  second.service.reply=res=>send(res,{message:secondKey},403);
  const revoked={...ids,operationId:randomUUID()};
  const denied=await bridge(maps,{...revoked,text,sourceTitle:title});
  assert.equal(denied.body.error.code,'reader_api_auth');
  assert.ok(!JSON.stringify(denied.body).includes(secondKey));
  assert.deepEqual((await bridge(maps+'/inspect',revoked)).body,denied.body);
  assert.equal(first.calls.length,2);assert.equal(second.calls.length,3);
  assert.equal(hermes.tasks.length,0);
});

test('a removed model can reconcile its recorded API operation under the original provider without submitting again',async t=>{
  const {bridge,hermes,first,primary,change,otherModel}=await twoProviders(t);
  const ids={...keys(otherModel.identity),agentId:otherModel.agentId};
  const body={...ids,sourceTitle:title,text};
  const original=await bridge(maps,body);assert.equal(original.body.data.state,'complete');
  const remaining={...primary,name:'甲服务新名称',models:[model]};
  await change({action:'save',...remaining});
  const restart=await hermes.bridge();
  assert.deepEqual((await restart(maps+'/inspect',ids)).body,original.body);
  assert.deepEqual((await restart(maps,body)).body,original.body);
  assert.ok((await restart(maps,{...body,operationId:randomUUID()})).status>=400);
  await change({action:'save',...remaining,apiKey:'replaced-synthetic-key'});
  assert.equal((await restart(maps+'/inspect',ids)).status,403);
  await change({action:'save',...remaining,baseUrl:first.base+'/moved',apiKey:''});
  assert.ok((await restart(maps+'/inspect',ids)).status>=400);
  await change({action:'remove',id:primary.id});
  assert.ok((await restart(maps,body)).status>=400);
  assert.equal(first.calls.length,1);
});

test('retiring and reassigning the legacy slot preserves a pending operation on its original model identity',async t=>{
  const {bridge,hermes,first,primary,change,firstModel,otherModel}=await twoProviders(t);
  const original={...keys(firstModel.identity),agentId:firstModel.agentId};
  const complete=await bridge(maps,{...original,sourceTitle:title,text});assert.equal(complete.body.data.state,'complete');
  first.service.reply=res=>res.destroy();
  const pending={...keys(otherModel.identity),agentId:otherModel.agentId};
  const body={...pending,sourceTitle:title,text};
  const sent=await bridge(maps,body);assert.equal(sent.body.data.state,'pending');
  await change({action:'save',...primary,models:[model]});
  const revision=(await bridge('/reader/api-settings')).body.data.revision;
  const renamed=await bridge('/reader/api-settings',{expectedRevision:revision,baseUrl:primary.baseUrl,model:otherModel.profile});
  assert.equal(renamed.status,200);
  const restart=await hermes.bridge();
  assert.deepEqual((await restart(maps+'/inspect',original)).body,complete.body);
  assert.deepEqual((await restart(maps+'/inspect',pending)).body,sent.body);
  assert.deepEqual((await restart(maps,body)).body,sent.body);
  assert.equal((await restart(maps,{...body,operationId:randomUUID()})).body.error.code,'reader_api_target_unavailable');
  assert.equal(first.calls.length,2);
});

test('the frontend accepts a full 16-provider catalog and rejects inconsistent API routes',()=>{
  const choices=Array.from({length:512},(_,n)=>{
    const prefix=n.toString(16).padStart(32,'0');
    return {agentId:'reader-api-'+prefix,identity:prefix+'e'.repeat(32),connectionId,profile:'m'+n,name:'Provider',installId:null};
  });
  assert.equal(readGenerationCatalog(choices).length,512);
  for(const change of [{agentId:'reader-api-extra'},{agentId:choices[1].agentId},{identity:'b'.repeat(64)}]){
    assert.throws(()=>readGenerationCatalog([{...choices[0],...change}]));
  }
});

test('the reader client explains API catalog and receipt failures using its own redacted messages',async t=>{
  const cases:[string,number,RegExp][]=[
    ['reader_api_config',503,/API.*配置/],
    ['reader_api_target_unavailable',409,/(移除|不可用|更改)/],
    ['reader_api_auth',422,/(凭证|权限)/],
    ['reader_api_rejected',422,/拒绝/],
    ['reader_api_unverified',409,/(核验|核对)/],
  ];
  let current=cases[0];
  const server=createServer((_req,res)=>send(res,{error:{code:current[0],message:apiKey}},current[1]));
  const base=await listen(server);t.after(()=>close(server));
  const client=createBridgeClient({bridgeUrl:base,capabilityToken:CAP},WORK);
  for(const entry of cases){
    current=entry;
    await assert.rejects(client.inspectMapRun({...keys('a'.repeat(64)),connectionId}),error=>
      error instanceof BridgeError&&error.code===entry[0]&&error.status===entry[1]&&entry[2].test(error.message)&&!error.message.includes(apiKey));
  }
});

test('decoded credentials in JSON fields and keys never reach saved results or a second provider; non-JSON and ill-formed source are rejected',async t=>{
  const f=await fixture(t);
  const quoteKey='private-synthetic-"quoted"-\\key';
  f.config.value!.apiKey=quoteKey;
  const agent=await f.apiAgent();
  const escapedCap=[...CAP].map(c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0')).join('');
  const encodedKey=JSON.stringify({root:{[quoteKey]:'innocent string'}});
  const encodedValue='{"title":"'+escapedCap+'"}';
  const fence=String.fromCharCode(96).repeat(3);
  for(const material of [encodedKey,encodedValue,fence+'json\n'+encodedKey+'\n'+fence,String.fromCharCode(0xd83d)]){
    const ids=keys(agent.identity), bad={...ids,text:material,sourceTitle:title,sourceDigest:hash(material)};
    const result=await f.call(maps,bad);
    assert.equal(result.body.error?.code,'reader_map_invalid');
  }
  assert.equal(f.calls.length,0);
  for(const generated of [encodedKey,encodedValue,fence+'json\n'+encodedKey+'\n'+fence,'a non-JSON output']){
    const ids=keys(agent.identity);
    f.service.reply=res=>{const c=completion();c.choices[0].message.content=generated;send(res,c);};
    const bad=await f.call(maps,{...ids,sourceTitle:title,text});assert.equal(bad.body.error?.code,'reader_api_unverified');
    assert.deepEqual((await f.call(maps+'/inspect',ids)).body,bad.body);
    const proof=JSON.parse(await readFile(join(f.directory,hash(ids.operationId)+'.api-result.json'),'utf8'));
    assert.equal(proof.output,undefined);
  }
  assert.equal(f.calls.length,4);
});

test('real paired Bridge keeps Hermes receipts available when the API store breaks and never forwards the other credential',async t=>{
  const hermes=await setup(t), api=await fixture(t);
  const helper=await hermes.bridge('reader');
  const historic=(await helper(catalog)).body.data.agents[0];
  const key={operationId:randomUUID(),sourceId:SOURCE,sourceDigest:hash(TEXT),agentId:historic.agentId,agentIdentity:historic.identity};
  const request={...key,sourceTitle:TITLE,text:TEXT};
  const original=await helper(maps,request);assert.equal(original.body.data.output,OUTPUT);
  const configured=await helper('/reader/api-settings',{expectedRevision:0,baseUrl:api.base+'/v1',model,apiKey});
  assert.equal(configured.status,200);
  assert.deepEqual((await helper(catalog)).body.data.agents,[historic]);
  const modern=await fetch(helper.base+catalog,{headers:{Accept:media,'X-Siyuan-Collab-Token':CAP,'X-Siyuan-Document-Root':WORK}});
  const choices=(await modern.json() as any).data.agents;
  assert.equal(choices.length,2);assert.deepEqual(choices[0],historic);assert.equal(choices[1].connectionId,connectionId);
  const selected=keys(choices[1].identity);assert.equal((await helper(maps,{...selected,sourceTitle:title,text})).body.data.output,output);
  assert.equal(api.calls.length,1);assert.equal(api.calls[0].headers.authorization,'Bearer '+apiKey);
  assert.ok(!JSON.stringify(api.calls).includes(BEARER)&&!JSON.stringify(api.calls).includes(CAP));
  assert.ok(hermes.calls.every(c=>c.auth==='Bearer '+BEARER&&!c.bridgeCapability));assert.ok(!JSON.stringify(hermes.calls).includes(apiKey));
  const protect='{"title":"'+[...apiKey].map(c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0')).join('')+'"}';
  const changed=(r:any)=>{r.status.message.parts[0].text=protect;return r;};
  hermes.fixtures.send=changed;hermes.fixtures.get=changed;
  const divulged=await helper(maps,{...request,operationId:randomUUID()});assert.equal(divulged.body.error?.code,'reader_map_unverified');
  hermes.fixtures.send=r=>r;hermes.fixtures.get=r=>r;
  await writeFile(join(hermes.directory,'reader-api','profile.json'),'broken API profile');
  const restarted=await hermes.bridge('reader');
  assert.deepEqual((await restarted(maps+'/inspect',key)).body,original.body);
  assert.deepEqual((await restarted(catalog)).body.data.agents,[historic]);
  assert.equal((await restarted(maps+'/inspect',selected)).body.error.code,'reader_api_config');
});


test('PDF API maps preserve physical-page evidence and recover a signed result without re-sending page text',async t=>{
 const f=await fixture(t),agent=await f.apiAgent();
 const pdfScope={kind:'pdf-pages',attachmentDocumentId:'20261119000000-attach1',assetPath:'assets/book.pdf',fileDigest:'a'.repeat(64),totalPages:100,fromPage:57,toPage:57};
 const quote='Only the selected physical page is provided.',pdfText='[PDF 第 57 页]\n'+quote,pdfPages=[{page:57,start:pdfText.indexOf(quote),end:pdfText.length}];
 const ids={...keys(agent.identity),sourceDigest:hash(pdfText),qualityVersion:2,focusDigest:hash(''),sourceKind:'pdf-pages',scopeDigest:hash(JSON.stringify([SOURCE,hash(pdfText),pdfScope])),pdfPagesDigest:hash(JSON.stringify(pdfPages))};
 const body={...ids,sourceTitle:'book.pdf',text:pdfText,focus:'',pdfScope,pdfPages};
 const result=await f.call(maps,body);assert.equal(result.status,200);assert.equal(result.body.data.pdfPagesDigest,ids.pdfPagesDigest);
 const messages=f.calls[0].body.messages;assert.match(messages[0].content,/物理页.*印刷页码/);
 assert.deepEqual(JSON.parse(messages[1].content),{title:'book.pdf',passages:[{id:'P1',text:quote,page:57}]});
 assert.ok(!JSON.stringify(messages).includes(pdfScope.assetPath));
 const restart=await f.start();assert.deepEqual((await restart(maps+'/inspect',ids)).body,result.body);
 assert.equal((await restart(maps+'/inspect',{...ids,pdfPagesDigest:hash('foreign')})).status,403);
 assert.equal(f.calls.length,1);
 for(const name of await readdir(f.directory))assert.ok(!(await readFile(join(f.directory,name),'utf8')).includes(quote));
});
