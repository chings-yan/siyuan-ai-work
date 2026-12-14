import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {JSDOM} from 'jsdom';
// @ts-expect-error -- Node companion.
import {createBridgeServer} from '../scripts/bridge.mjs';
import {SettingsDialog} from '../src/work/settings-dialog.ts';
import {inspectLocalBridge} from '../src/work/connection-settings.ts';
import {fixture,tick} from './shared-ui-fixture.ts';

const CAP='c'.repeat(64);
const studio={id:'studio-default',kind:'studio',profile:'default',displayName:'private',installId:null,state:'offline'};
const local={id:'hermes-local',kind:'serve',displayName:'private',profile:'default',installId:'test-install',state:'ready'};
const check={bridgeUrl:'http://127.0.0.1:8782',capabilityToken:CAP,selectedConnectionId:studio.id};
const inspector=(data:any[])=>inspectLocalBridge(check,async url=>Response.json(String(url).endsWith('/health')?{ok:true,service:'siyuan-ai-collab-bridge'}:{data}));

test('local Hermes is an independent verified route when the Studio port refuses connections',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'hermes-local-test-'));
 const calls:string[]=[];
 const localGateway={connection:{id:local.id,kind:'serve',profile:'default'},probe:async()=>({state:'ready',installId:local.installId})};
 const {server}=createBridgeServer({capability:CAP,localGateway,bindingsFile:join(dir,'fake.json'),studioToken:'synthetic',
  fetchImpl:async(url:URL)=>{calls.push(String(url));throw Object.assign(new Error('private'),{cause:{code:'ECONNREFUSED'}});}});
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{await new Promise<void>(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true});});
 const found=await inspectLocalBridge({...check,bridgeUrl:'http://127.0.0.1:'+server.address().port});
 assert.equal(found.connections?.find(v=>v.id===local.id)?.state,'ready');
 assert.equal(found.connections?.find(v=>v.id===studio.id)?.state,'offline');
 assert.equal((found.connections?.find(v=>v.id===studio.id) as any).studioIssue,'connection_refused');
 assert.deepEqual(calls,['http://127.0.0.1:8748/api/studio/sessions']);
 assert.deepEqual(await readdir(dir),[]);assert.doesNotMatch(JSON.stringify(found),/private|synthetic/);
});
test('verified local route is automatic for new chats only and never changes a stored preference',async()=>{
 const f=await fixture();const before=globalThis.fetch;
 try{
  f.p.confirmedConnectionId=studio.id;f.p.selectedConnectionId=studio.id;f.p.threads=[];f.p.activeThreadId='';
  const saved=structuredClone(await f.p.loadData('settings'));
  globalThis.fetch=async()=>Response.json({data:[studio,local]});
  assert.equal(await f.p.syncHermesSessions(),true);assert.equal(f.p.checkSelectedConnection().id,local.id);
  assert.equal(f.p.confirmedConnectionId,studio.id);assert.deepEqual(await f.p.loadData('settings'),saved);
  f.p.threads=[{id:'old',state:'ready',connectionId:studio.id,adapter:'studio',profile:'default'}];f.p.activeThreadId='old';
  assert.equal(f.p.currentConnectionReady(),false);
  f.p.activeThreadId='';globalThis.fetch=async()=>Response.json({data:[{...studio,state:'ready'},local]});
  await f.p.syncHermesSessions();assert.equal(f.p.checkSelectedConnection().id,studio.id);
  f.p.selectedConnectionId='';f.p.confirmedConnectionId=undefined;f.p.connectionViews=[local];
  assert.equal(f.p.checkSelectedConnection().id,local.id);
  for(const row of [{...local,state:'offline'},{...local,id:'another'},{...local,profile:'other'},{...local,installId:null}]){
   f.p.connectionViews=[row];assert.throws(()=>f.p.checkSelectedConnection());
  }
 }finally{globalThis.fetch=before;f.close();}
});
test('settings separate an active local gateway from original Studio and hide setup after successful pairing',async()=>{
 const dom=new JSDOM('<body><button>设置</button></body>'),doc=dom.window.document;
 let rows:any[]=[studio,local],writes=0;
 const dialog=new SettingsDialog(doc,{bridgeUrl:()=>check.bridgeUrl,bridgeStatus:()=>'',save:async()=>{writes++;},connections:()=>[],
  pairingPresent:()=>true,currentConnection:()=>studio.id,inspectBridge:()=>inspector(rows),autoConnectBridge:async()=>{throw Error('unexpected');}});
 try{
  dialog.open(doc.querySelector('button')!,'hermes');
  const refresh=async()=>{doc.querySelector<HTMLButtonElement>('[data-settings-action="detect-bridge"]')!.click();await tick();};
  const card=()=>{const c=doc.querySelector('[data-connection-card]')!.cloneNode(true) as HTMLElement;c.querySelectorAll('[hidden],details').forEach(x=>x.remove());return c.textContent||'';};
  await refresh();assert.match(card(),/本机 Hermes.*已连接/);assert.match(card(),/新对话/);assert.match(card(),/Studio/);
  assert.doesNotMatch(card(),/自动准备|请先打开 Hermes|private/);
  rows=[{...studio,studioIssue:'timeout'}];await refresh();assert.match(card(),/超时/);assert.doesNotMatch(card(),/已连接|请启动后/);
  rows=[studio];await refresh();assert.match(card(),/Studio/);assert.match(card(),/网页版/);
  rows=[{...studio,state:'ready'},local];await refresh();assert.match(card(),/会话读取正常/);assert.doesNotMatch(card(),/超时|暂不可用/);
  assert.equal(writes,0);
 }finally{dialog.dispose();dom.window.close();}
});

test('first desktop start pairs the default Bridge without a button and never replaces a saved pairing',async()=>{
 const f=await fixture({confirmed:false}),before=globalThis.fetch,modes:string[]=[];
 try{
  f.p.bridgeToken='';f.p.desktopBridge.available=()=>true;
  f.p.desktopBridge.ensure=async(url:string,mode:string)=>{modes.push(mode);return {url,token:CAP,started:true};};
  globalThis.fetch=async url=>Response.json(String(url).endsWith('/health')?{ok:true,service:'siyuan-ai-collab-bridge'}:{data:[local]});
  await f.p.restoreConnectionSettings();
  assert.deepEqual(modes,['connect']);
  assert.equal(f.p.confirmedConnectionId,local.id);
  assert.equal((await f.p.loadData('settings')).bridgeToken,CAP);
  await f.p.restoreConnectionSettings();assert.deepEqual(modes,['connect','resume']);
  f.data.set('settings',{bridgeUrl:'http://127.0.0.1:8794',hermesConnectionId:studio.id});
  await f.p.restoreConnectionSettings();assert.deepEqual(modes,['connect','resume']);
 }finally{globalThis.fetch=before;f.close();}
});

test('desktop settings follow live local connection recovery even when opened before Hermes',async()=>{
 const f=await fixture(),before=globalThis.fetch;
 try{
  f.p.desktopBridge.available=()=>true;f.p.workHost.listNotebooks=async()=>[];f.p.activeThreadId='';f.p.threads=[];
  f.p.selectedConnectionId=studio.id;f.p.confirmedConnectionId=studio.id;
  f.p.connectionViews=[studio];
  globalThis.fetch=async()=>Response.json({data:[studio,local]});
  f.p.openSettings(f.root,'hermes');await f.p.syncHermesSessions();await tick();
  assert.match(f.doc.querySelector('[data-bridge-status]')!.textContent||'',/本机 Hermes.*已连接/);
  assert.equal(f.p.confirmedConnectionId,studio.id);
 }finally{f.p.settingsDialog?.dispose();globalThis.fetch=before;f.close();}
});

import {ReaderGenerationModelService} from '../src/reader/generation-model-service.ts';
import {resolveReadingModel} from '../src/reader/generation-model.ts';
import {readReadingModelCatalog} from '../src/reader/generation-catalog.ts';
test('the verified native reader is usable by default without an implicit settings write or changing a saved model',async()=>{
 const work='20261214000000-aaaaaaa',session={pairing:'bridge:'+'1'.repeat(64)},storage=new Map<string,any>();
 const agent={agentId:'hermes-serve-'+'2'.repeat(32),connectionId:'reader-hermes',identity:'2'.repeat(64),profile:'default',name:'本机 Hermes',installId:'a'};
 const other={...agent,agentId:'hermes-studio-'+'3'.repeat(32),identity:'3'.repeat(64),installId:null,name:'Studio'};
 const data:any={agents:[agent],sources:{hermes:'ready',api:'unconfigured'},localAgentIdentity:agent.identity};
 const service=new ReaderGenerationModelService({
  work:async()=>{},assertSession:()=>{},session:async()=>session,
  storage:{loadData:async k=>storage.get(k),saveData:async(k,v)=>{storage.set(k,structuredClone(v));}},
  withWriter:async(_k,fn)=>fn(),catalog:async()=>readReadingModelCatalog(data),
 });
 const selected=await resolveReadingModel(service,work,'题卡');assert.deepEqual(selected.agent,agent);
 await service.checkGeneration(work,session,agent);assert.equal(storage.size,0);
 assert.deepEqual(await service.preferredAgent(work),agent,'document analysis can use the same verified model');
 data.localAgentIdentity='4'.repeat(64);
 assert.equal((await resolveReadingModel(service,work,'导图')).agent,null);
 data.localAgentIdentity=agent.identity;data.agents=[agent,other];
 const choices=await service.agents(work);await service.setPreferredAgent(work,choices[1]);
 data.agents=[agent];const prior=JSON.stringify([...storage]);
 const result=await resolveReadingModel(service,work,'导图');assert.equal(result.agent,null);
 assert.equal(JSON.stringify([...storage]),prior);
});

import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
// @ts-expect-error -- Node companion.
import {nativeChannel,nativeEndpoint} from '../scripts/hermes-native-channel.mjs';
const hello={type:'hello',protocol:1,endpoint:{runtime_protocol:1,profile_id:'owner',instance_id:'instance',
  capabilities:['session-authority-v1'],api_origin:'http://127.0.0.1:9120'}};
test('gateway discovery rejects redirects, credentials, nonlocal addresses and missing owner capabilities',()=>{
 assert.equal(nativeEndpoint(hello).origin,hello.endpoint.api_origin);
 for(const api_origin of ['http://127.0.0.1:9120@invalid.example','http://localhost:1234','http://192.0.2.1:9120',
   'http://127.0.0.1:9120/?token=removed','http://127.0.0.1:9120/api','http://127.0.0.1:99999']){
  assert.throws(()=>nativeEndpoint({...hello,endpoint:{...hello.endpoint,api_origin}}));
 }
 assert.throws(()=>nativeEndpoint({...hello,endpoint:{...hello.endpoint,capabilities:[]}}));
});
test('a stopped owner drops its CLI lease as offline, then a new owner issues fresh isolated one-use grants',async()=>{
 let starts=0;
 const channel=nativeChannel('synthetic',()=>{
  const child=Object.assign(new EventEmitter(),{stdout:new PassThrough(),stdin:new PassThrough(),exitCode:0});
  const number=++starts;
  const line=(obj:unknown)=>child.stdout.write(JSON.stringify(obj)+'\n');
  queueMicrotask(()=>line({...hello,endpoint:{...hello.endpoint,instance_id:'owner-'+number}}));
  child.stdin.on('data',raw=>{
   const {id}=JSON.parse(String(raw));queueMicrotask(()=>line(number===1?
    {id,ok:false,error:{code:'ticket_unavailable',message:'private'}}:{id,ok:true,ticket:'synthetic-ticket-'+id}));
  });
  return child;
 });
 try{
  await assert.rejects(channel.grant('interactive'),(e:any)=>e.localState==='offline'&&!e.message.includes('private'));
  const [a,b]=await Promise.all([channel.grant('interactive'),channel.grant('native-http')]);
  assert.equal(starts,2);assert.notEqual(a.ticket,b.ticket);
  await assert.rejects(channel.grant('native-http',{...a.endpoint,instance:'owner-1'}));
 }finally{channel.close();}
});
test('waiting for the local owner after pairing never asks the user to manually retry',async()=>{
 const dom=new JSDOM('<body><button>设置</button></body>'),doc=dom.window.document;
 const dialog=new SettingsDialog(doc,{bridgeUrl:()=>check.bridgeUrl,bridgeStatus:()=>'',save:async()=>{},connections:()=>[],
  pairingPresent:()=>true,currentConnection:()=>'',inspectBridge:()=>inspector([{...local,state:'offline',installId:null}]),autoConnectBridge:async()=>{throw Error('unexpected');}});
 try{
  dialog.open(doc.querySelector('button')!,'hermes');
  doc.querySelector<HTMLButtonElement>('[data-settings-action="detect-bridge"]')!.click();await tick();
  const text=doc.querySelector('[data-bridge-status]')!.textContent!;
  assert.match(text,/自动/);assert.doesNotMatch(text,/点击|重新检查|已连接/);
 }finally{dialog.dispose();dom.window.close();}
});

// @ts-expect-error -- Node companion.
import {allowedOrigin,authorize,desktopOrigins} from '../scripts/bridge.mjs';
test('SiYuan HTTPS desktop and the single exact origin of an embedded owner still require pairing',()=>{
 assert.equal(allowedOrigin('https://127.0.0.1:6806'),'https://127.0.0.1:6806');
 assert.equal(allowedOrigin('https://localhost:6806'),'https://localhost:6806');
 assert.equal(allowedOrigin('https://127.0.0.1:33061'),null);
 const origin='https://127.0.0.1:33061',origins=desktopOrigins(origin);
 assert.equal(allowedOrigin(origin,origins),origin);
 assert.equal(allowedOrigin('https://127.0.0.1:33062',origins),null);
 assert.equal(allowedOrigin('http://127.0.0.1:33061',origins),null);
 assert.equal(authorize({headers:{origin}},CAP,origins).status,401);
 assert.ok(authorize({headers:{origin,'x-siyuan-collab-token':CAP}},CAP,origins).ok);
 for(const invalid of ['https://127.0.0.1:65536','null','https://0.0.0.0:1024','http://localhost:22','http://127.0.0.1:7777/','https://evil.invalid:6806','*','https://user@localhost:6806']){
   assert.equal(allowedOrigin(invalid,desktopOrigins(invalid)),null);
 }
});

test('first startup retries a pre-write navigation race while the user never has to press connect',async()=>{
 const f=await fixture({confirmed:false}),before=globalThis.fetch;
 let tries=0,writes=0;
 try{
  f.p.bridgeToken='';f.p.desktopBridge.available=()=>true;f.p.workHost.listNotebooks=async()=>[];
  const save=f.p.saveData;f.p.saveData=async(k:string,v:unknown)=>{if(k==='settings')writes++;return save(k,v);};
  f.p.desktopBridge.ensure=async(url:string)=>{
   if(++tries===1)f.setDocument('20261214000000-abccccc');
   return {url,token:CAP,started:true};
  };
  globalThis.fetch=async url=>Response.json(String(url).endsWith('/health')?{ok:true,service:'siyuan-ai-collab-bridge'}:{data:[local]});
  const run=f.p.restoreConnectionSettings().catch((e:Error)=>e);
  await tick();f.p.openSettings(f.root,'hermes');await tick();
  const status=f.doc.querySelector('[data-bridge-status]')!;
  assert.match(status.textContent!,/正在自动/);
  assert.equal(await run,undefined);assert.equal(tries,2);assert.equal(writes,1);
  assert.equal(f.p.confirmedConnectionId,local.id);assert.match(status.textContent!,/本机 Hermes 已连接/);
 }finally{globalThis.fetch=before;f.p.settingsDialog?.dispose();f.close();}
});
