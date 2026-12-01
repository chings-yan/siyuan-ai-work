import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {createServer, type Server, type ServerResponse} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test, {type TestContext} from 'node:test';
// @ts-expect-error The Bridge HTTP handler is a native Node module.
import {createReaderRunRoutes} from '../scripts/reader-map-a2a.mjs';
import {mapPrompt} from '../scripts/reader-map-a2a-protocol.mjs';
import {CAP, WORK, SOURCE, OTHER, BEARER, hash, listen, close, send, setup, TITLE, TEXT, OUTPUT} from './helpers/reader-a2a-fixture.ts';

const media='application/vnd.hermes-workbench.reader-model-api+json';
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
type Profile={baseUrl:string;model:string;apiKey:string;revision:number};
async function fixture(t:TestContext) {
  const directory=await mkdtemp(join(tmpdir(),'reader-model-completions-'));
  const calls:{path:string;method:string;headers:Record<string,unknown>;body:any}[]=[];
  const service={reply:(res:ServerResponse)=>send(res,completion())};
  const server=createServer(async(req,res)=>{
    const chunks:Buffer[]=[];
    for await(const bytes of req)chunks.push(Buffer.from(bytes));
    const str=Buffer.concat(chunks).toString();
    calls.push({method:req.method!,path:req.url!,headers:req.headers,body:str?JSON.parse(str):null});
    service.reply(res);
  });
  const base=await listen(server), bridges:Server[]=[];
  const config={value:{baseUrl:base+'/v1',model,apiKey,revision:1} as Profile|null};
  t.after(async()=>{for(const b of bridges)await close(b);await close(server);await rm(directory,{recursive:true,force:true});});
  async function start(env:Record<string,string>={},capability=CAP,timeout=3000) {
    const run=createReaderRunRoutes({directory,capability,timeoutMs:100,apiTimeoutMs:timeout,env,fetchImpl:fetch,
      apiSettings:{readProfile:async()=>config.value}});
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

test('a selected notes review posts two separate messages, then writes a private verifiable result recoverable without another upstream call',async t=>{
  const f=await fixture(t), agent=await f.apiAgent();
  const ids={...keys(agent.identity),reviewVersion:3,notesDigest:hash(notes)};
  const body={...ids,sourceTitle:title,text,notesText:notes};
  const first=await f.call(reviews,body);
  assert.equal(first.status,200);const receipt=first.body.data;
  assert.equal(receipt.state,'complete');assert.equal(receipt.output,output);assert.equal(receipt.taskId,'chatcmpl-synthetic.1');
  assert.equal(receipt.workId,WORK);assert.equal(receipt.notesDigest,hash(notes));assert.ok(Number.isFinite(Date.parse(receipt.generatedAt)));
  assert.deepEqual(receipt.agent,{agentId,connectionId,installId:null,profile:model});
  assert.deepEqual(f.calls.map(c=>[c.method,c.path]),[['POST','/v1/chat/completions']]);
  const [{headers,body:request}]=f.calls;
  assert.equal(headers.authorization,'Bearer '+apiKey);
  assert.equal(headers['x-siyuan-collab-token'],undefined);assert.equal(headers['a2a-version'],undefined);
  assert.deepEqual(Object.keys(request).sort(),['messages','model','stream']);assert.equal(request.model,model);assert.equal(request.stream,false);
  assert.deepEqual(request.messages.map((m:any)=>m.role),['system','user']);
  assert.ok(!request.messages[0].content.includes(text)&&!request.messages[0].content.includes(notes));
  const material=JSON.parse(request.messages[1].content);
  assert.equal(material.title,title);assert.equal(material.passages[0].text,text);assert.equal(material.notes[0].text,notes);
  const encoded=JSON.stringify(request);for(const privateValue of [CAP,apiKey,WORK,SOURCE,ids.operationId,ids.sourceDigest])assert.ok(!encoded.includes(privateValue));
  const restart=await f.start();assert.deepEqual((await restart(reviews+'/inspect',ids)).body,first.body);
  assert.deepEqual((await restart(reviews,body)).body,first.body);assert.equal(f.calls.length,1);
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
