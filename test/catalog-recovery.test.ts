import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,W} from './shared-ui-fixture.ts';
import {createBridgeClient,DEFAULT_BRIDGE_URL} from '../src/bridge.ts';
import {PRIVATE_DESKTOP_URL} from '../src/work/desktop-bridge.ts';
import {connectionFailureMessage} from '../src/status.ts';
import {ReconnectController} from '../src/reconnect.ts';

const ready={id:'serve-local',kind:'serve',profile:'default',installId:'fixture',displayName:'Hermes',state:'ready'};
const offline=()=>new TypeError('fetch failed');

test('a transport error is explained without a raw exception or a false diagnosis of Hermes',()=>{
 for(const cause of [offline(),new TypeError('Failed to fetch'),new Error('NetworkError when attempting to fetch resource.')]){
  assert.match(connectionFailureMessage(cause),/连接中断|本机连接|连接组件/);
  assert.doesNotMatch(connectionFailureMessage(cause),/fetch|NetworkError|未启动/);
 }
});

test('recovery backs off, sleeps after five retries and starts a fresh bounded cycle on demand',async()=>{
 const jobs:{fn:()=>void;delay:number}[]=[];
 let reads=0;
 const controller=new ReconnectController({hasToken:()=>true,refresh:async()=>{reads++;throw offline();},onFailure(){},onSuccess(){},
  scheduler:{set(fn,delay){jobs.push({fn,delay});return fn;},clear(){}}});
 await controller.refreshNow();
 for(let i=0;i<5;i++){jobs[i].fn();await new Promise(r=>setImmediate(r));}
 assert.equal(reads,6);
 assert.equal(jobs.length,5);
 assert.ok(jobs.every((job,i)=>i===0||job.delay>jobs[i-1].delay));
 await controller.refreshNow();
 assert.equal(jobs.length,6);assert.equal(jobs[5].delay,jobs[0].delay);controller.unload();
});

for(const privateRoute of [false,true])test('lost '+(privateRoute?'private':'default')+' listener resumes with original ownership and re-reads connections only',async t=>{
 const f=await fixture();t.after(()=>f.close());
 const calls:string[]=[],modes:unknown[]=[];
 const id='1'.repeat(64);
 if(privateRoute){f.p.bridgeUrl=PRIVATE_DESKTOP_URL;f.p.privateDesktop={id,sourceUrl:DEFAULT_BRIDGE_URL,sourceToken:'unrelated'};}
 const url=f.p.bridgeUrl,token=f.p.bridgeToken,settings=structuredClone(f.data.get('settings'));
 f.p.threads=[];f.p.activeThreadId='';
 f.p.desktopBridge={available:()=>true,ensure:async(...args:any[])=>{
  modes.push(args.slice(0,3));return {url,token,started:true,...(privateRoute?{recoveryId:id}:{})};
 }};
 t.mock.method(globalThis,'fetch',async(input:string,init:RequestInit)=>{
  calls.push(input);assert.equal(init.method??'GET','GET');
  assert.equal(new Headers(init.headers).get('X-Siyuan-Collab-Token'),token);
  if(calls.length===1)throw offline();
  return Response.json({data:[ready]});
 });
 assert.equal(await f.p.syncHermesSessions(),true);
 assert.deepEqual(modes,[[DEFAULT_BRIDGE_URL,privateRoute?'restore':'resume',privateRoute?id:token]]);
 assert.deepEqual(calls,[url+'/connections',url+'/connections']);
 assert.deepEqual(f.data.get('settings'),settings);assert.equal(f.p.bridgeUrl,url);assert.equal(f.p.bridgeToken,token);
});

for(const condition of ['custom','wrong-owner','busy','changing','unloaded','unverified','unknown-write','denied','aborted'])test('no retry or switch for '+condition,async t=>{
 const f=await fixture();t.after(()=>f.close());
 f.p.threads=[];f.p.activeThreadId='';
 if(condition==='custom')f.p.bridgeUrl='http://127.0.0.1:8898';
 if(condition==='unknown-write')f.p.lastSettingsSaveOutcome='unknown';
 if(condition==='busy')f.p.settingsDialog={isBusy:true,dispose(){}};
 let starts=0,reads=0;
 f.p.desktopBridge={available:()=>true,ensure:async()=>{
  starts++;
  const token=f.p.bridgeToken;
  if(condition==='changing')f.p.bridgeToken='updated';
  if(condition==='unloaded')f.p.disposed=true;
  if(condition==='unverified')return null;
  return {url:f.p.bridgeUrl,token:condition==='wrong-owner'?'wrong':token,started:true};
 }};
 t.mock.method(globalThis,'fetch',async()=>{
  reads++;
  if(condition==='denied')return Response.json({error:{code:'origin_denied'}},{status:403});
  if(condition==='aborted')throw new DOMException('Stopped','AbortError');
  throw offline();
 });
 assert.equal(await f.p.syncHermesSessions().catch(()=>false),false);
 assert.equal(reads,1);assert.equal(starts,['wrong-owner','changing','unloaded','unverified'].includes(condition)?1:0);
});

test('catalog recovery is limited to transport failure on known read endpoints, with exactly one retry',async t=>{
 let starts=0,reads=0;
 const config={bridgeUrl:DEFAULT_BRIDGE_URL,capabilityToken:'fictional',resumeCatalog:async()=>{starts++;return true;}};
 const client=createBridgeClient(config,W);
 t.mock.method(globalThis,'fetch',async()=>{reads++;throw offline();});
 await assert.rejects(client.documentAgents());assert.equal(starts,1);assert.equal(reads,2);
 await assert.rejects(client.startDocumentRun({} as any));assert.equal(starts,1);assert.equal(reads,3);
 await assert.rejects(client.inspectDocumentRun({} as any));assert.equal(starts,1);assert.equal(reads,4);
 await assert.rejects(client.listConnections());assert.equal(starts,2);assert.equal(reads,6);
});

test('no second read after abort during recovery',async t=>{
 const controller=new AbortController();
 let starts=0,reads=0;
 const config={bridgeUrl:DEFAULT_BRIDGE_URL,capabilityToken:'fictional',signal:controller.signal,resumeCatalog:async()=>{starts++;controller.abort();return true;}};
 t.mock.method(globalThis,'fetch',async()=>{reads++;throw offline();});
 await assert.rejects(createBridgeClient(config,W).listConnections());
 assert.equal(starts,1);assert.equal(reads,1);
});

test('simultaneous model and session catalog reads share one wake and discard it on a settings change',async t=>{
 const f=await fixture();t.after(()=>f.close());
 let starts=0,reads=0,finish!:()=>void;
 const wait=new Promise<void>(resolve=>{finish=resolve;});
 f.p.desktopBridge={available:()=>true,ensure:async()=>{
  starts++;await wait;
  return {url:DEFAULT_BRIDGE_URL,token:'fictional-token',started:true};
 }};
 t.mock.method(globalThis,'fetch',async()=>{reads++;throw offline();});
 const catalog=createBridgeClient(f.p.catalogConnection(),W);
 const results=Promise.allSettled([catalog.documentAgents(),catalog.listConnections()]);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(starts,1);
 f.p.bridgeToken='different';finish();
 assert.ok((await results).every(r=>r.status==='rejected'));assert.equal(reads,2);
});

test('foreground recovery also runs after a transport failure with an empty catalog',async t=>{
 const f=await fixture();t.after(()=>f.close());
 f.p.connectionViews=[];f.p.connectionOk=false;
 let reads=0;f.p.refreshConnection=()=>{reads++;};
 f.p.checkLocalOwner();assert.equal(reads,1);
 f.p.lastLocalRead=Date.now();f.p.checkLocalOwner();assert.equal(reads,1);
});

for(const status of [200,401])test('interrupted response body keeps HTTP status '+status,async t=>{
 let resumes=0,reads=0;
 const config={bridgeUrl:DEFAULT_BRIDGE_URL,capabilityToken:'fictional',resumeCatalog:async()=>{resumes++;return true;}};
 t.mock.method(globalThis,'fetch',async()=>{
  reads++;
  if(reads===1)return new Response(new ReadableStream({start(c){c.error(offline());}}),{status});
  return Response.json({data:[ready]});
 });
 const result=createBridgeClient(config,W).listConnections();
 if(status===200){assert.deepEqual((await result).data,[ready]);assert.equal(resumes,1);}
 else {await assert.rejects(result,{status});assert.equal(resumes,0);assert.equal(reads,1);}
});

for(const change of ['none','preference','receipt','primary'])test('private-only cold start uses its saved receipt and respects a new '+change,async t=>{
 const f=await fixture();t.after(()=>{clearTimeout(f.p.desktopRetry);f.close();});
 const id='4'.repeat(64);
 const saved={desktopRecoveryId:id,hermesConnectionId:'serve-local'};
 f.data.set('settings',saved);f.p.bridgeToken='';f.p.confirmedConnectionId=undefined;
 let attempts=0,checks=0;
 f.p.desktopBridge={available:()=>true,ensure:async(url:string,mode:string,key:string)=>{
  attempts++;
  assert.deepEqual([url,mode,key],[DEFAULT_BRIDGE_URL,'restore',id]);
  if(attempts===1)throw Object.assign(Error('timeout'),{code:'timeout'});
  return {url:PRIVATE_DESKTOP_URL,recoveryId:id,token:'private',started:true};
 }};
 f.p.refreshConnection=async()=>{checks++;};
 await f.p.restoreConnectionSettings();
 assert.equal(attempts,1);assert.equal(checks,0);
 if(change==='preference')f.data.set('settings',{...saved,hermesConnectionId:'studio-default'});
 if(change==='receipt')f.data.set('settings',{...saved,desktopRecoveryId:'5'.repeat(64)});
 if(change==='primary')f.data.set('settings',{...saved,bridgeToken:'new-choice'});
 await f.p.resumePrivateStartup();
 assert.equal(attempts,change==='none'?2:1);
 assert.equal(checks,change==='none'?1:0);
 if(change==='none'){
  assert.equal(f.p.bridgeUrl,PRIVATE_DESKTOP_URL);assert.equal(f.p.bridgeToken,'private');
  assert.deepEqual(f.data.get('settings'),saved);
 }
});
