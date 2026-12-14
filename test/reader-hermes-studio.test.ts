import {HermesBridgeClient} from '../src/bridge.ts';
import {readReadingModelCatalog} from '../src/reader/generation-catalog.ts';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {createServer, type Server} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test, {type TestContext} from 'node:test';
// @ts-expect-error Native Node bridge has a runtime-only entry point.
import {createBridgeServer} from '../scripts/bridge.mjs';
import {CAP, WORK, SOURCE, OTHER, close, hash, listen, send} from './helpers/reader-a2a-fixture.ts';

const media='application/vnd.hermes-workbench.reader-generation+json';
const path='/api/ekko-studio/models/v1';
const article='The school measured attendance for two terms.';
const output='{"title":"Attendance","root":{"text":"Two terms","children":[]}}';
const model='test-provider/learning-model';
const jwt=(subject:string,expiry:number)=>{
  const parts=[{alg:'HS256',typ:'JWT'},{sub:subject,username:'fixture',type:'access',aud:'hermes-studio',iat:1,exp:expiry}];
  return parts.map(p=>Buffer.from(JSON.stringify(p)).toString('base64url')).join('.')+'.synthetic-signature';
};
const entry=(id:string,callable=true)=>({id,object:'model',created:0,owned_by:'test-provider',api_mode:'chat_completions',
  responses_supported:callable,type:'model',display_name:'learning-model',created_at:'1970-01-01T00:00:00Z'});

async function lab(t:TestContext) {
  const folder=await mkdtemp(join(tmpdir(),'reader-studio-'));
  const state={models:[entry(model),entry('other-provider/learning-model'),entry('private/disabled',false)],listing:200,completion:200,
    model,output,token:jwt('18',1951000000),userId:18,deviceId:'studio-fixture-device'};
  const calls:{path:string;auth:string|undefined;body:any}[]=[];
  const service=createServer(async(req,res)=>{
    const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(chunk);
    const text=Buffer.concat(chunks).toString();
    calls.push({path:req.url!,auth:req.headers.authorization,body:text?JSON.parse(text):null});
    if(req.headers.authorization!=='Bearer '+state.token)return send(res,{error:state.token},401);
    if(req.url==='/api/auth/me')return send(res,{user:{id:state.userId,username:'fixture'}});
    if(req.url==='/api/devices/link-info')return send(res,{device_id:state.deviceId});
    if(req.url===path+'/models')return send(res,{object:'list',has_more:false,first_id:state.models[0]?.id??null,
      last_id:state.models.at(-1)?.id??null,data:state.models},state.listing);
    if(req.url===path+'/chat/completions'){
      if(state.completion===0){req.socket.destroy();return;}
      return send(res,{object:'chat.completion',id:'c-123',model:state.model,
        choices:[{index:0,finish_reason:'stop',message:{role:'assistant',content:state.output}}]},state.completion);
    }
    send(res,{error:'unexpected native route'},404);
  });
  const studioBase=await listen(service),bridges:Server[]=[];
  const restart=async(capability=CAP)=>{
    const {server}=createBridgeServer({capability,studioBase,tokenProvider:()=>state.token,
      bindingsFile:join(folder,'bindings.json'),connections:{connections:[
        {id:'studio-default',kind:'studio',profile:'default'}]}});
    bridges.push(server);const bridgeUrl=await listen(server);
    return async(route='/reader/map-agents',body?:Record<string,unknown>,work=WORK,accept=media)=>{
      const response=await fetch(bridgeUrl+route,{method:body?'POST':'GET',headers:{Accept:accept,
        'Content-Type':'application/json','X-Siyuan-Collab-Token':capability,'X-Siyuan-Document-Root':work},
        ...(body?{body:JSON.stringify(body)}:{})});
      return {status:response.status,value:await response.json() as any};
    };
  };
  const call=await restart();
  t.after(async()=>{for(const bridge of bridges)await close(bridge);await close(service);await rm(folder,{recursive:true,force:true});});
  async function selected(){
    const result=await call(),agent=result.value.data?.agents.find((row:any)=>row.name.includes(model));
    assert.ok(agent,'connected Studio model should be selectable');return agent;
  }
  const keys=(agent:any)=>({agentId:agent.agentId,agentIdentity:agent.identity,connectionId:'reader-hermes',
    sourceId:SOURCE,sourceDigest:hash(article),operationId:randomUUID()});
  return {state,folder,calls,call,restart,selected,keys};
}

test('negotiated catalog discovers callable Studio routes with the paired service credential, without opening chats',async t=>{
  const f=await lab(t);
  for(const old of ['application/json','application/vnd.hermes-workbench.reader-model-providers+json',media+';q=0']){
    const {value}=await f.call(undefined,undefined,WORK,old);
    assert.deepEqual(value.data.agents,[]);assert.equal(value.data.sources,undefined);
  }
  assert.equal(f.calls.length,0);
  const {value}=await f.call();
  assert.deepEqual(value.data.sources,{hermes:'ready',api:'unconfigured'});
  assert.equal(value.data.agents.length,2);
  const [first,second]=value.data.agents;
  assert.deepEqual(first,{connectionId:'reader-hermes',agentId:'hermes-studio-'+first.identity.slice(0,32),
    profile:'default',installId:null,name:'Hermes Studio · '+model,identity:first.identity});
  assert.notEqual(first.identity,second.identity);
  assert.deepEqual(f.calls.map(c=>c.path).sort(),['/api/auth/me','/api/devices/link-info',path+'/models'].sort());
  assert.ok(f.calls.every(c=>c.auth==='Bearer '+f.state.token&&c.body===null));
  f.state.token=jwt('18',1951999999);assert.equal((await f.selected()).identity,first.identity);
  f.state.userId=19;f.state.token=jwt('19',1951999999);assert.notEqual((await f.selected()).identity,first.identity);
  f.state.userId=18;f.state.deviceId='reinstalled-device';assert.notEqual((await f.selected()).identity,first.identity);
});
test('negotiated reading effort is bound to the model choice, sent on the request and recovered without a second generation',async t=>{
 const f=await lab(t),accept='application/vnd.hermes-workbench.reader-reasoning+json, '+media;
 const rows=(await f.call(undefined,undefined,WORK,accept)).value.data.agents;
 const normal=rows.find((a:any)=>a.name==='Hermes Studio · '+model),high=rows.find((a:any)=>a.reasoning?.modelIdentity===normal.identity&&a.reasoning.effort==='high');
 assert.ok(high,'the reading catalog must offer explicit effort choices');assert.notEqual(high.identity,normal.identity);
 const keys=f.keys(high),body={...keys,sourceTitle:'Synthetic study',text:article};
 const result=await f.call('/reader/map-runs',body);
 assert.equal(result.value.data?.state,'complete');assert.equal(f.calls.find(c=>c.body)?.body.reasoning_effort,'high');
 const count=f.calls.length;assert.deepEqual((await f.call('/reader/map-runs/inspect',keys)).value,result.value);assert.equal(f.calls.length,count);
 assert.equal((await f.call('/reader/map-runs',{...body,agentId:normal.agentId,agentIdentity:normal.identity})).status,403);
 assert.equal(f.calls.filter(c=>c.body).length,1);
});

test('a Studio map sends only selected material to the advertised model and recovers its signed result offline without replay',async t=>{
  const f=await lab(t),a=await f.selected(),keys={...f.keys(a),qualityVersion:2,focusDigest:hash('')};
  const body={...keys,sourceTitle:'Attendance study',text:article,focus:''};
  const response=await Promise.all([f.call('/reader/map-runs',body),f.call('/reader/map-runs',body)]);
  const complete=response.map(r=>r.value.data).find(r=>r?.state==='complete');
  assert.equal(complete?.output,output);assert.equal(complete.taskId,'c-123');
  assert.deepEqual(complete.agent,{connectionId:'reader-hermes',agentId:a.agentId,profile:'default',installId:null});
  const posts=f.calls.filter(r=>r.body);
  assert.equal(posts.length,1);assert.equal(posts[0].path,path+'/chat/completions');
  const payload=posts[0].body;
  assert.deepEqual(Object.keys(payload).sort(),['messages','model','stream']);assert.equal(payload.model,model);assert.equal(payload.stream,false);
  assert.deepEqual(payload.messages.map((m:any)=>m.role),['system','user']);
  assert.ok(!payload.messages[0].content.includes(article));
  assert.deepEqual(JSON.parse(payload.messages[1].content),{title:'Attendance study',passages:[{id:'P1',text:article}]});
  f.state.listing=503;
  const n=f.calls.length,restarted=await f.restart();
  assert.deepEqual((await restarted('/reader/map-runs/inspect',keys)).value.data,complete);
  assert.deepEqual((await restarted('/reader/map-runs',body)).value.data,complete);
  assert.equal((await restarted('/reader/map-runs/inspect',keys,OTHER)).value.error.code,'reader_map_scope');
  assert.equal(f.calls.length,n);
  const directory=join(f.folder,'reader-map-runs'),files=await readdir(directory);
  for(const file of files){
    const data=await readFile(join(directory,file),'utf8');
    assert.ok(!data.includes(article)&&!data.includes(f.state.token)&&!data.includes(CAP));
  }
  const result=files.find(file=>file.endsWith('result.json'))!;
  const sealed=JSON.parse(await readFile(join(directory,result),'utf8'));sealed.output='{"forged":true}';
  await writeFile(join(directory,result),JSON.stringify(sealed));
  assert.equal((await restarted('/reader/map-runs/inspect',keys)).value.error.code,'reader_map_storage');
});

test('Studio reports authenticated empty, unsupported, rejected and invalid catalogs separately',async t=>{
  const f=await lab(t);
  for(const [status,want] of [[401,'unauthorized'],[403,'unauthorized'],[404,'unsupported'],[503,'unreachable']] as const){
    f.state.listing=status;
    const {value}=await f.call();assert.equal(value.data.sources.hermes,want);assert.deepEqual(value.data.agents,[]);
    assert.ok(!JSON.stringify(value).includes(f.state.token));
  }
  f.state.listing=200;f.state.models=[entry('private/disabled',false)];
  assert.equal((await f.call()).value.data.sources.hermes,'empty');
  for(const entries of [[entry(model),entry(model)],[entry(model),entry(f.state.token)],[entry('unqualified-alias')]]){
    f.state.models=entries;const {value}=await f.call();assert.equal(value.data.sources.hermes,'invalid');assert.deepEqual(value.data.agents,[]);
  }
});

test('a broad Studio catalog keeps callable models with distinct qualified routes',async t=>{
  const f=await lab(t);
  f.state.models=Array.from({length:450},(_,i)=>entry('provider-'+i+'/learning-model'));
  const {value}=await f.call();
  assert.equal(value.data.sources.hermes,'ready');
  assert.equal(value.data.agents.length,450);
  assert.equal(new Set(value.data.agents.map((a:any)=>a.identity)).size,450);
});

test('a revoked or changed Studio target cannot replay a request or fall through to another configured source',async t=>{
  const f=await lab(t),agent=await f.selected(),keys=f.keys(agent);
  const body={...keys,sourceTitle:'Attendance study',text:article};
  f.state.models=[entry('other-provider/learning-model')];
  assert.equal((await f.call('/reader/map-runs',body)).value.error.code,'reader_map_agent_changed');
  assert.equal(f.calls.filter(c=>c.body).length,0);
  f.state.models=[entry(model)];
  for(const [status,code] of [[401,'reader_hermes_auth'],[403,'reader_hermes_auth'],[422,'reader_hermes_rejected'],
    [501,'reader_hermes_unsupported'],[200,'reader_hermes_unverified']] as const){
    f.state.completion=status;f.state.model='wrong-model';
    const claim={...keys,operationId:randomUUID()};
    assert.equal((await f.call('/reader/map-runs',{...body,...claim})).value.error?.code,code);
    const n=f.calls.length;
    assert.equal((await f.call('/reader/map-runs/inspect',claim)).value.error?.code,code);
    assert.equal(n,f.calls.length);
  }
  f.state.completion=0;
  const lost=await f.call('/reader/map-runs',body);
  assert.equal(lost.value.data?.state,'pending');assert.equal(lost.value.data.taskId,null);
  const n=f.calls.length;
  assert.equal((await f.call('/reader/map-runs',body)).value.data?.contextId,lost.value.data.contextId);
  assert.equal(f.calls.length,n);
});

test('a Studio review uses only this article and its selected notes',async t=>{
  const f=await lab(t),agent=await f.selected(),notes='Compare the two terms.';
  const result=await f.call('/reader/review-runs',{...f.keys(agent),reviewVersion:5,sourceTitle:'Attendance study',
    text:article,notesText:notes,notesDigest:hash(notes)});
  assert.equal(result.value.data?.state,'complete');
  const post=f.calls.find(c=>c.body);assert.equal(post?.body.messages.length,2);
  const evidence=JSON.parse(post?.body.messages[1].content);
  assert.ok(JSON.stringify(evidence).includes(notes)&&JSON.stringify(evidence).includes(article));
  assert.ok(f.calls.every(c=>c.path.startsWith(path+'/')||c.path==='/api/auth/me'||c.path==='/api/devices/link-info'));
});


test('a PDF Studio map sends only selected physical-page text and keeps its bound local result inspectable',async t=>{
 const f=await lab(t),a=await f.selected();
 const pdfScope={kind:'pdf-pages',attachmentDocumentId:'20261119000000-attach1',assetPath:'assets/book.pdf',fileDigest:'a'.repeat(64),totalPages:100,fromPage:57,toPage:57};
 const quote='Only this physical page is read.',text='[PDF 第 57 页]\n'+quote,pdfPages=[{page:57,start:text.indexOf(quote),end:text.length}];
 const keys={...f.keys(a),sourceDigest:hash(text),qualityVersion:2,focusDigest:hash(''),sourceKind:'pdf-pages',scopeDigest:hash(JSON.stringify([SOURCE,hash(text),pdfScope])),pdfPagesDigest:hash(JSON.stringify(pdfPages))};
 const first=await f.call('/reader/map-runs',{...keys,sourceTitle:'book.pdf',text,focus:'',pdfScope,pdfPages});
 assert.equal(first.status,200);assert.equal(first.value.data.pdfPagesDigest,keys.pdfPagesDigest);
 const posts=f.calls.filter(r=>r.body);assert.equal(posts.length,1);
 assert.deepEqual(JSON.parse(posts[0].body.messages[1].content),{title:'book.pdf',passages:[{id:'P1',text:quote,page:57}]});
 assert.match(posts[0].body.messages[0].content,/物理页.*印刷页码/);
 f.state.listing=503;const before=f.calls.length,restart=await f.restart();
 assert.deepEqual((await restart('/reader/map-runs/inspect',keys)).value,first.value);
 assert.equal((await restart('/reader/map-runs/inspect',{...keys,pdfPagesDigest:hash('foreign')})).status,403);
 assert.equal(f.calls.length,before);
});

test('Studio reasoning choices honor the exact model declaration and an explicit opt out',async t=>{
  const f=await lab(t),accept='application/vnd.hermes-workbench.reader-reasoning+json, '+media;
  Object.assign(f.state.models[0],{capabilities:{reasoning:true,reasoning_efforts:['high','low','high','unknown']}});
  Object.assign(f.state.models[1],{reasoning:false});
  const rows=(await f.call(undefined,undefined,WORK,accept)).value.data.agents;
  assert.deepEqual(rows.flatMap((r:any)=>r.reasoning?[r.reasoning.effort]:[]),['low','high']);
  assert.equal(rows.filter((r:any)=>!r.reasoning).length,2);
});
test('local reading details use the review task and exact provider, never chat effort, and are optional on the wire',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'reader-local-choice-'));
  const task={task:'review',provider:'study',model:'learning',reasoning_effort:'high' as string|null,base_url:''};
  const main={provider:'elsewhere',model:'learning',reasoning_effort:'medium'};
  let reads=0,offline=false;
  const client={close(){},readerRuntime:async()=>({ok:true,profile:'default',provider:'study',model:'learning'}),
    readerModelOptions:async()=>{
      reads++;if(offline)throw Error('optional read failed');
      return {providers:[{slug:'elsewhere',models:['learning'],capabilities:{learning:{reasoning:true,reasoning_efforts:['xhigh']}}},
        {slug:'study',models:['learning'],capabilities:{learning:{reasoning:true,reasoning_efforts:['low','high','low','secret']}}}]};
    }};
  const {server}=createBridgeServer({capability:CAP,bindingsFile:join(folder,'bindings.json'),connections:{connections:[]},
    localGateway:{connection:{id:'hermes-local',kind:'serve',profile:'default'},open:async()=>({
      client,installId:'synthetic',profilePath:'private-test-path',origin:'http://127.0.0.1:9120',
      http:async(url:URL,opts:RequestInit)=>{assert.equal(opts.method,'GET');assert.equal(url.pathname,'/api/model/auxiliary');return Response.json({main,tasks:[task]});}})}});
  t.after(async()=>{await close(server);await rm(folder,{recursive:true,force:true});});
  const bridge=new HermesBridgeClient({bridgeUrl:await listen(server),capabilityToken:CAP,documentRootId:WORK});
  const read=async(details=false)=>{
    const {data}=await bridge.mapAgents(details) as {data:Record<string,unknown>};
    assert.doesNotMatch(JSON.stringify(data),/private-test-path|secret|elsewhere|127.0.0.1|api_key/);
    return readReadingModelCatalog(data);
  };
  const regular=await read();
  assert.ok(regular.localAgentIdentity);assert.equal(reads,0);assert.equal(regular.localModel,undefined);
  const first=await read(true);assert.deepEqual(first.agents,regular.agents);assert.equal(reads,1);
  assert.deepEqual(first.localModel,{route:'pinned',model:'learning',configured:'high',levels:['low','high']});
  task.reasoning_effort=null;offline=true;
  const degraded=await read(true);assert.equal(degraded.localAgentIdentity,regular.localAgentIdentity);
  assert.deepEqual(degraded.localModel,{route:'pinned',model:'learning',configured:null});
  offline=false;task.provider='auto';task.model='';
  const inherited=await read(true);
  assert.deepEqual(inherited.localModel,{route:'auto',model:'learning',configured:null,levels:['xhigh']});
  task.model=CAP;task.reasoning_effort='secret';task.provider='custom';task.base_url='http://private-test-path';
  const hidden=await read(true);assert.ok(hidden.localAgentIdentity);
  assert.doesNotMatch(JSON.stringify(hidden),new RegExp(CAP));assert.equal(hidden.localModel?.model,undefined);
});
