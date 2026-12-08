import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import test, {type TestContext} from 'node:test';
// @ts-expect-error Runtime-only Bridge entry.
import {createBridgeServer} from '../scripts/bridge.mjs';
import {CAP, WORK, close, listen, send} from './helpers/reader-a2a-fixture.ts';
import {readReadingModelCatalog} from '../src/reader/generation-catalog.ts';
import {ReaderGenerationModelService} from '../src/reader/generation-model-service.ts';
import {resolveReadingModel} from '../src/reader/generation-model.ts';

const models='/api/ekko-studio/models/v1/models';
const token='synthetic-reader-connection-credential';
const media='application/vnd.hermes-workbench.reader-generation+json';
const catalog={object:'list',has_more:false,data:[{id:'fixture/model',object:'model',owned_by:'fixture',
  api_mode:'chat_completions',responses_supported:true}]};

async function lab(t:TestContext, options:Record<string,unknown>={}) {
  const folder=await mkdtemp(join(tmpdir(),'reader-connection-'));
  const requests:{path:string;method:string}[]=[];
  const state={delays:{} as Record<string,number>,statuses:{} as Record<string,number>,invalid:new Set<string>()};
  const upstream=createServer(async(req,res)=>{
    const path=req.url!;
    requests.push({path,method:req.method!});
    if(state.delays[path])await delay(state.delays[path]);
    if(res.destroyed)return;
    const status=state.statuses[path]??200;
    if(status!==200)return send(res,{error:token,privatePath:'C:/private/config.json'},status);
    if(state.invalid.has(path)){res.writeHead(200,{'Content-Type':'text/html'});res.end(token);return;}
    if(path===models)return send(res,catalog);
    if(path==='/api/auth/me')return send(res,{user:{id:123}});
    if(path==='/api/devices/link-info')return send(res,{device_id:'synthetic-device'});
    if(path==='/api/studio/sessions'||path==='/api/studio/sessions/hermes?offset=0&limit=1')return send(res,{sessions:[]});
    send(res,{},404);
  });
  const studioBase=await listen(upstream);
  const {server}=createBridgeServer({capability:CAP,studioBase,tokenProvider:()=>token,
    bindingsFile:join(folder,'bindings.json'),connections:{connections:[{id:'studio-default',kind:'studio',profile:'default'}]},
    probeTimeoutMs:100,modelDiscoveryTimeoutMs:1000,...options});
  const bridge=await listen(server);
  t.after(async()=>{await close(server);await close(upstream);await rm(folder,{recursive:true,force:true});});
  const call=async(path='/reader/map-agents')=>{
    const response=await fetch(bridge+path,{headers:{Accept:media,'X-Siyuan-Collab-Token':CAP,'X-Siyuan-Document-Root':WORK}});
    assert.equal(response.status,200);return (await response.json() as any).data;
  };
  return {state,requests,call,studioBase};
}

test('chat health can be ready while Reader discovery needs its separate model deadline',async t=>{
  const f=await lab(t);
  f.state.delays[models]=250;
  assert.equal((await f.call('/connections'))[0].state,'ready');
  const result=await f.call();
  assert.equal(result.sources.hermes,'ready','healthy but slower catalog must not inherit the short chat probe deadline');
  assert.equal(result.agents.length,1);
  assert.ok(f.requests.every(row=>row.method==='GET'),'checking availability must not invoke inference or create chats');
});

test('independent model and identity reads share one bounded discovery, without serial network waits',async t=>{
  const f=await lab(t,{probeTimeoutMs:800,modelDiscoveryTimeoutMs:800});
  for(const path of [models,'/api/auth/me','/api/devices/link-info'])f.state.delays[path]=450;
  assert.equal((await f.call()).sources.hermes,'ready');
});

test('a genuine catalog deadline is reported at the slow stage; healthy chat cannot unlock generation',async t=>{
  const f=await lab(t,{probeTimeoutMs:100,modelDiscoveryTimeoutMs:100});
  f.state.delays[models]=250;
  const result=await f.call(),diagnostic=result.diagnostics?.hermes[0];
  assert.equal(result.sources.hermes,'unreachable');assert.deepEqual(result.agents,[]);
  assert.equal(diagnostic?.kind,'studio');assert.equal(diagnostic?.timeoutMs,100);
  assert.equal(diagnostic?.checks.find((row:any)=>row.stage==='models')?.code,'timeout');
  assert.equal(diagnostic?.checks.find((row:any)=>row.stage==='account')?.code,'ok');
  assert.equal(diagnostic?.checks.find((row:any)=>row.stage==='device')?.code,'ok');
});

test('identity service HTTP failure is distinguished from model availability and excludes raw upstream data',async t=>{
  const f=await lab(t);f.state.statuses['/api/devices/link-info']=503;
  const result=await f.call(),diagnostic=result.diagnostics?.hermes[0];
  assert.equal(result.sources.hermes,'unreachable');assert.deepEqual(result.agents,[]);
  assert.equal(diagnostic?.checks.find((row:any)=>row.stage==='models')?.code,'ok');
  const device=diagnostic?.checks.find((row:any)=>row.stage==='device');
  assert.equal(device?.code,'http_error');assert.equal(device?.httpStatus,503);
  const serialized=JSON.stringify(result);
  for(const privateValue of [token,CAP,'privatePath',f.studioBase])assert.ok(!serialized.includes(privateValue));
  assert.ok(f.requests.every(row=>row.method==='GET'));
});

test('refused sockets are distinct from timeouts and do not echo transport errors',async t=>{
  const f=await lab(t,{fetchImpl:async()=>{throw new TypeError('secret '+token,{cause:Object.assign(new Error('private host'),{code:'ECONNREFUSED'})});}});
  const result=await f.call();assert.equal(result.sources.hermes,'unreachable');
  const check=result.diagnostics?.hermes[0]?.checks.find((row:any)=>row.stage==='models');
  assert.equal(check?.code,'connection_refused');
  assert.ok(!JSON.stringify(result).includes(token));assert.ok(!JSON.stringify(result).includes('private host'));
});

test('authorization, unsupported routes and malformed replies remain closed with precise safe stages',async t=>{
  const f=await lab(t);
  for(const [status,code,state] of [[401,'unauthorized','unauthorized'],[404,'unsupported','unsupported']] as const){
    f.state.statuses[models]=status;const result=await f.call();
    assert.equal(result.sources.hermes,state);assert.deepEqual(result.agents,[]);
    const check=result.diagnostics?.hermes[0]?.checks.find((row:any)=>row.stage==='models');
    assert.equal(check?.code,code);assert.equal(check?.httpStatus,status);
  }
  delete f.state.statuses[models];f.state.invalid.add(models);
  const result=await f.call();assert.equal(result.sources.hermes,'invalid');assert.deepEqual(result.agents,[]);
  assert.equal(result.diagnostics?.hermes[0]?.checks.find((row:any)=>row.stage==='models')?.code,'invalid_response');
});

test('restoring the real Bridge catalog after a device failure resumes the exact saved Work model without rewriting it',async t=>{
  const f=await lab(t),storage=new Map<string,unknown>();
  const make=()=>new ReaderGenerationModelService({
    storage:{loadData:async key=>structuredClone(storage.get(key)),saveData:async(key,value)=>{storage.set(key,structuredClone(value));}},
    work:async()=>{},session:async()=>({pairing:'bridge:'+'1'.repeat(64)}),assertSession:()=>{},
    catalog:async()=>readReadingModelCatalog(await f.call()),withWriter:async(_key,run)=>run(),
  });
  const service=make(),chosen=(await service.agents(WORK))[0];
  await service.setPreferredAgent(WORK,chosen);const snapshot=JSON.stringify([...storage]);
  f.state.statuses['/api/devices/link-info']=503;
  const offline=await resolveReadingModel(make(),WORK,'导图');
  assert.equal(offline.agent,null);assert.match(offline.issue,/设备.*503/);
  delete f.state.statuses['/api/devices/link-info'];
  const restored=await resolveReadingModel(make(),WORK,'导图');
  assert.deepEqual(restored.agent,chosen);assert.equal(restored.issue,'');
  assert.equal(JSON.stringify([...storage]),snapshot);
  assert.ok(f.requests.every(row=>row.method==='GET'));
});

test('a verified authorization rejection remains visible when another identity endpoint reaches its deadline',async t=>{
  const f=await lab(t,{probeTimeoutMs:200,modelDiscoveryTimeoutMs:200});
  f.state.statuses[models]=401;f.state.delays['/api/devices/link-info']=400;
  const result=await f.call();
  assert.equal(result.sources.hermes,'unauthorized');assert.deepEqual(result.agents,[]);
  assert.equal(result.diagnostics?.hermes[0]?.checks.find((row:any)=>row.stage==='models')?.code,'unauthorized');
});
