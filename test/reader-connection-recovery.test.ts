import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer, type Server} from 'node:http';
import {JSDOM} from 'jsdom';
import {BridgeError, type ConnectionView} from '../src/bridge.ts';
import {ReaderAiPanel} from '../src/reader/ai-panel.ts';
import {ReaderAiService} from '../src/reader/ai-service.ts';
import {fixture, S, W} from './helpers/reader-ai-fixture.ts';
// @ts-expect-error Runtime companion exposes its token provider in addition to the legacy declaration.
import {createBridgeServer, loadStudioToken} from '../scripts/bridge.mjs';

const studio:ConnectionView={id:'studio-default',kind:'studio',displayName:'Studio',profile:'default',installId:null,state:'ready'};
const serve:ConnectionView={id:'serve-local',kind:'serve',displayName:'Serve',profile:'default',installId:'synthetic-install',state:'ready'};

async function until(condition:()=>boolean, description:string) {
 const end=Date.now()+3000;
 while(!condition()&&Date.now()<end)await new Promise(r=>setTimeout(r,5));
 assert.ok(condition(),description);
}
function mount(t:TestContext,service:ReaderAiService,openConnectionSettings?:()=>void) {
 const dom=new JSDOM('<main></main>',{pretendToBeVisual:true}),root=dom.window.document.querySelector('main')!;
 const panel=new ReaderAiPanel({element:root,workId:W,service,source:()=>({id:S,title:'合成原文'}),openConnectionSettings});
 t.after(()=>{panel.dispose();service.dispose();dom.window.close();});
 return {panel,dom,root,select:root.querySelector<HTMLSelectElement>('[data-reader-ai-connection]')!,newChat:root.querySelector<HTMLButtonElement>('[data-reader-ai-new]')!};
}
async function listen(t:TestContext,server:Server) {
 await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 t.after(async()=>{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));});
 const address=server.address();assert.ok(address&&typeof address==='object');return 'http://127.0.0.1:'+address.port;
}
test('a Studio refusal is visible by the selector; after the authorized file rotates, returning to Reader restores it with GETs only',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'reader-connection-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 const file=join(directory,'studio-test-token');await writeFile(file,'synthetic-old');
 const upstreamReads:string[]=[],bridgeReads:string[]=[];
 const upstream=createServer((req,res)=>{
  upstreamReads.push(req.method+' '+req.url);
  const ok=req.headers.authorization==='Bearer synthetic-current';
  res.writeHead(ok?200:401,{'Content-Type':'application/json'});res.end(JSON.stringify(ok?{sessions:[]}:{error:'synthetic upstream detail'}));
 });
 const studioBase=await listen(t,upstream);
 const token='synthetic-bridge-capability-'.repeat(3);
 const {server}=createBridgeServer({capability:token,studioBase,bindingsFile:join(directory,'bindings.json'),
  tokenProvider:()=>loadStudioToken({HERMES_STUDIO_TOKEN_FILE:file}),
  connections:{defaultConnectionId:studio.id,connections:[studio]}});
 server.on('request',(req:{method:string;url:string})=>bridgeReads.push(req.method+' '+req.url));
 const bridgeUrl=await listen(t,server);
 const f=await fixture();t.after(()=>f.ai.dispose());
 const ai=new ReaderAiService({...f.serviceOptions,store:f.store,client:undefined,config:()=>({bridgeUrl,capabilityToken:token})});
 // Hold the directory read until the connection-only phase has been verified.
 // Then let the real directory client run and check the exact subsequent request.
 const list=ai.directorySessions.bind(ai);
 let releaseDirectory!:()=>void, directoryFinished=false;
 const gate=new Promise<void>(resolve=>{releaseDirectory=resolve;});
 ai.directorySessions=async (workId,choice)=>{
  await gate;
  const result=await list(workId,choice);
  directoryFinished=true;
  return result;
 };
 let settings=0;
 const ui=mount(t,ai,()=>{settings++;});
 await until(()=>!!ui.root.querySelector('[data-reader-ai-connection-status]')?.textContent,'initial inspection finished');
 const detail=ui.root.querySelector<HTMLElement>('[data-reader-ai-connection-status]');
 assert.match(detail?.textContent??'',/Studio.*授权/s);
 assert.doesNotMatch(detail!.textContent!,/已过期|重新配对|synthetic/);
 assert.equal(ui.newChat.disabled,true);
 const link=ui.root.querySelector<HTMLButtonElement>('[data-reader-ai-settings]')!;
 assert.equal(link.hidden,false);link.click();assert.equal(settings,1);
 await writeFile(file,'synthetic-current');
 ui.dom.window.dispatchEvent(new ui.dom.window.Event('focus'));
 await until(()=>ui.select.value===studio.id&&!ui.newChat.disabled&&bridgeReads.length>=2,'rotated application credential becomes usable after reinspection');
 assert.equal(detail!.textContent,'');assert.equal(link.hidden,true);
 assert.ok(bridgeReads.length>=2&&bridgeReads.every(r=>r==='GET /connections'),JSON.stringify({bridgeReads,upstreamReads}));
 const inspected=bridgeReads.length;
 releaseDirectory();
 await until(()=>directoryFinished,'restored service returned the read-only directory');
 assert.deepEqual(bridgeReads.slice(inspected),['GET /connections/studio-default/sessions']);
 assert.ok(upstreamReads.every(r=>r.startsWith('GET /api/studio/sessions')));
 assert.equal((await ai.state(W)).chats.length,0);
});
test('a temporarily unavailable chosen service stays selected for recovery even when another service is ready',async t=>{
 const f=await fixture();t.after(()=>f.ai.dispose());let rows=[serve,studio],reads=0;
 const ai=new ReaderAiService({...f.serviceOptions,store:f.store,client:(config,root)=>({...f.serviceOptions.client(config,root),listConnections:async()=>{reads++;return {data:rows};}})});
 const ui=mount(t,ai);
 await until(()=>ui.select.options.length===2,'two eligible services');
 ui.select.value=studio.id;ui.select.dispatchEvent(new ui.dom.window.Event('change'));
 rows=[serve,{...studio,state:'offline'}];ui.root.querySelector<HTMLButtonElement>('[data-reader-ai-refresh]')!.click();
 await until(()=>!ui.select.disabled,'refresh finished');
 assert.equal(ui.select.value,'');assert.equal(ui.newChat.disabled,true);
 assert.match(ui.root.querySelector('[data-reader-ai-connection-status]')!.textContent!,/未连接|不可达|未运行/);
 assert.doesNotMatch(ui.root.querySelector('[data-reader-ai-connection-status]')!.textContent!,/授权失效|已过期/);
 const before=reads;rows=[serve,studio];ui.dom.window.dispatchEvent(new ui.dom.window.Event('focus'));
 ui.dom.window.dispatchEvent(new ui.dom.window.Event('focus'));
 await until(()=>ui.select.value===studio.id,'original service restored');
 assert.equal(reads,before+1);
 ui.panel.dispose();ui.dom.window.dispatchEvent(new ui.dom.window.Event('focus'));await new Promise(r=>setImmediate(r));
 assert.equal(reads,before+1);assert.deepEqual(f.creates,[]);assert.deepEqual(f.calls,[]);
});
test('a Bridge pairing denial and a legacy-only catalog have distinct recovery instructions',async t=>{
 const f=await fixture();t.after(()=>f.ai.dispose());let paired=false;
 const ai=new ReaderAiService({...f.serviceOptions,store:f.store,client:(config,root)=>({...f.serviceOptions.client(config,root),listConnections:async()=>{
  if(!paired)throw new BridgeError('synthetic remote text',401,'unauthorized');
  return {data:[{...studio,id:'legacy',kind:'legacy-api' as const}]};
 }})});
 const ui=mount(t,ai);await until(()=>!!ui.root.querySelector('[data-reader-ai-connection-status]')?.textContent,'pairing rejection received');
 const status=ui.root.querySelector('[data-reader-ai-connection-status]');assert.match(status?.textContent??'',/本机配对未通过/);
 assert.doesNotMatch(status!.textContent!,/synthetic|HTTP|Bridge/);paired=true;
 ui.dom.window.dispatchEvent(new ui.dom.window.Event('focus'));await until(()=>status!.textContent!.includes('旧会话'),'legacy service reported');
 assert.equal(ui.newChat.disabled,true);assert.deepEqual(f.creates,[]);
});
test('visible failed panels back off and recover without a click; hiding or disposing the panel cancels its timer',async t=>{
 const f=await fixture();t.after(()=>f.ai.dispose());let live=false,reads=0;
 const ai=new ReaderAiService({...f.serviceOptions,store:f.store,client:(config,root)=>({...f.serviceOptions.client(config,root),listConnections:async()=>{
  reads++;return {data:[{...studio,state:live?'ready':'offline'}]};
 }})});
 const ui=mount(t,ai),timers=new Map<number,{fire:()=>void,delay:number}>();let next=0;
 t.mock.method(ui.dom.window,'setTimeout',(fire:()=>void,delay:number)=>{timers.set(++next,{fire,delay});return next;});
 t.mock.method(ui.dom.window,'clearTimeout',(id?:number)=>{if(id!==undefined)timers.delete(id);});
 await until(()=>timers.size===1,'first background retry scheduled');
 const first=[...timers.values()][0];first.fire();
 await until(()=>timers.size===1&&[...timers.values()][0]!==first,'second retry scheduled');
 assert.ok([...timers.values()][0].delay>first.delay);
 ui.root.hidden=true;ui.panel.visibilityChanged();assert.equal(timers.size,0);
 const before=reads;ui.dom.window.dispatchEvent(new ui.dom.window.Event('focus'));await new Promise(r=>setImmediate(r));
 assert.equal(reads,before);ui.root.hidden=false;ui.panel.visibilityChanged();
 await until(()=>timers.size===1,'foreground recheck failed and rescheduled');
 live=true;[...timers.values()][0].fire();
 await until(()=>ui.select.value===studio.id,'file refreshed without a user click');
 assert.equal(timers.size,0);assert.equal(ui.newChat.disabled,false);
 live=false;ui.root.querySelector<HTMLButtonElement>('[data-reader-ai-refresh]')!.click();
 await until(()=>timers.size===1,'retry after losing the connection again');
 ui.panel.dispose();assert.equal(timers.size,0);assert.deepEqual(f.calls,[]);assert.deepEqual(f.creates,[]);
});
test('losing Studio between selection and a create click shows its current refusal without issuing a chat write',async t=>{
 const f=await fixture();t.after(()=>f.ai.dispose());let ready=true;
 const ai=new ReaderAiService({...f.serviceOptions,store:f.store,client:(config,root)=>({...f.serviceOptions.client(config,root),listConnections:async()=>({data:[{...studio,state:ready?'ready':'auth_failed'}]})})});
 const ui=mount(t,ai);await until(()=>ui.select.value===studio.id,'Studio selected');
 ready=false;ui.newChat.click();
 await until(()=>ui.newChat.disabled&&ui.root.querySelector('[data-reader-ai-connection-status]')!.textContent!.includes('授权'),'actual refusal replaces previous readiness');
 assert.equal((await ai.state(W)).chats.length,0);assert.deepEqual(f.creates,[]);
});
test('a replacement pairing with the same service ID requires a new selection; existing chat and draft keep their identity',async t=>{
 const f=await fixture();const original=await f.ai.create(W,serve.id);await f.ai.draft(W,original.id,'保留这条合成草稿');
 const ui=mount(t,f.ai);await until(()=>ui.newChat.disabled===false,'original catalog loaded');
 f.config={bridgeUrl:'http://127.0.0.1:8782',capabilityToken:'synthetic-second-pairing'};
 ui.dom.window.dispatchEvent(new ui.dom.window.Event('focus'));await until(()=>!ui.select.disabled,'read new pairing');
 assert.equal(ui.select.value,'');assert.equal(ui.newChat.disabled,true);
 assert.match(ui.root.querySelector('[data-reader-ai-connection-status]')!.textContent!,/身份|配对/);
 const state=await f.ai.state(W);assert.equal(state.activeChatId,original.id);assert.equal(state.chats[0].draft,'保留这条合成草稿');
 assert.deepEqual(f.creates,[original.id]);assert.deepEqual(f.calls,[]);
});

test('Reader starts on the same ready connection as the Dock and preserves an explicit change on focus',async t=>{
 const f=await fixture();t.after(()=>f.ai.dispose());
 const local={...serve,id:'hermes-local',installId:'other-install'};
 const ai=new ReaderAiService({...f.serviceOptions,store:f.store,preferredConnection:()=>studio,
  client:(config,root)=>({...f.serviceOptions.client(config,root),listConnections:async()=>({data:[local,studio]})})});
 const ui=mount(t,ai);
 await until(()=>ui.select.options.length===2,'both services loaded');
 assert.equal(ui.select.value,studio.id);
 ui.select.value=local.id;ui.select.dispatchEvent(new ui.dom.window.Event('change'));
 ui.dom.window.dispatchEvent(new ui.dom.window.Event('focus'));
 await until(()=>!ui.select.disabled,'identity rechecked');
 assert.equal(ui.select.value,local.id);
 assert.deepEqual(f.creates,[]);
});

test('an unrelated installation with the same connection ID does not inherit the Dock preference',async t=>{
 const f=await fixture();t.after(()=>f.ai.dispose());
 const local={...serve,id:'hermes-local',installId:'other-install'};
 const ai=new ReaderAiService({...f.serviceOptions,store:f.store,preferredConnection:()=>serve,
  client:(config,root)=>({...f.serviceOptions.client(config,root),listConnections:async()=>({data:[{...serve,installId:'new-install'},local]})})});
 const ui=mount(t,ai);
 await until(()=>ui.select.options.length===2,'both services loaded');
 assert.equal(ui.select.value,local.id);
 assert.deepEqual(f.creates,[]);
});

test('Reader rechecks the same connection after a lost listener even when each snapshot has its own recovery callback',async t=>{
 const f=await fixture();t.after(()=>f.ai.dispose());
 let resumes=0,reads=0;
 const ai=new ReaderAiService({...f.serviceOptions,store:f.store,client:undefined,config:()=>({
  bridgeUrl:'http://127.0.0.1:8782',capabilityToken:'fixture',
  resumeCatalog:async()=>{resumes++;return true;}
 })});
 t.after(()=>ai.dispose());
 t.mock.method(globalThis,'fetch',async()=>{
  reads++;if(reads===1)throw new TypeError('Failed to fetch');
  return Response.json({data:[serve,{...serve,id:'hermes-local',state:'offline',localIssue:'gateway_elevated'}]});
 });
 const catalog=await ai.connectionCatalog(W);
 assert.deepEqual(catalog.choices.map(choice=>choice.id),[serve.id]);
 assert.equal(catalog.unavailable[0].localIssue,'gateway_elevated');
 assert.equal(resumes,1);assert.equal(reads,2);
});

test('explicit authorization failure waits for user action or foreground instead of polling',async t=>{
 const f=await fixture();t.after(()=>f.ai.dispose());let allowed=false;
 const ai=new ReaderAiService({...f.serviceOptions,store:f.store,client:(config,root)=>({...f.serviceOptions.client(config,root),listConnections:async()=>{
  return {data:[{...studio,state:allowed?'ready':'auth_failed'}]};
 }})});
 const ui=mount(t,ai);let timers=0;
 t.mock.method(ui.dom.window,'setTimeout',()=>{timers++;return 1;});
 await until(()=>!!ui.root.querySelector('[data-reader-ai-connection-status]')?.textContent,'denied');
 assert.equal(timers,0);assert.equal(ui.newChat.disabled,true);
 allowed=true;ui.dom.window.dispatchEvent(new ui.dom.window.Event('focus'));
 await until(()=>ui.select.value===studio.id,'rechecked in foreground');
 assert.equal(timers,0);
});

test('阅读对话仅显示当前可处理的问题，不堆叠旧服务授权或暴露错误详情',async t=>{
 const f=await fixture();t.after(()=>f.ai.dispose());
 let attempts=0,opened=0;
 const ai=new ReaderAiService({...f.serviceOptions,store:f.store,client:(config,root)=>({...f.serviceOptions.client(config,root),listConnections:async()=>{
   attempts++;
   if(attempts===1)throw new BridgeError('HTTP 401 http://127.0.0.1:8782/secret',401,'bridge_pairing_rejected');
   if(attempts===2)return {data:[{...serve,state:'auth_missing'},{...serve,id:'hermes-local',state:'offline',localIssue:'gateway_offline'},{...studio,state:'auth_failed'}]};
   return {data:[]};
 }})});
 const ui=mount(t,ai,()=>{opened++;});
 const status=()=>ui.root.querySelector('[data-reader-ai-connection-status]')!.textContent!;
 await until(()=>!!status(),'配对结果');
 assert.match(status(),/配对/);
 assert.doesNotMatch(status(),/HTTP|Bridge|127[.]|secret/);
 ui.root.querySelector<HTMLButtonElement>('[data-reader-ai-settings]')!.click();
 assert.equal(opened,1);
 const refresh=ui.root.querySelector<HTMLButtonElement>('[data-reader-ai-refresh]')!;
 refresh.click();
 await until(()=>attempts===2&&!refresh.disabled,'读取本机启动情况');
 assert.match(status(),/打开 Hermes/);
 assert.doesNotMatch(status(),/Studio|授权凭证|Bridge/);
 refresh.click();
 await until(()=>attempts===3&&!refresh.disabled,'目录为空');
 assert.match(status(),/未找到|没有/);
 assert.doesNotMatch(status(),/Bridge/);
 assert.equal(ui.newChat.disabled,true);assert.deepEqual(f.creates,[]);assert.deepEqual(f.calls,[]);
});
