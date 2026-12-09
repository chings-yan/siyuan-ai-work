import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,link,W} from './shared-ui-fixture.ts';
const studio={id:'studio-default',kind:'studio',profile:'default',installId:null,displayName:'Synthetic Studio',state:'ready'};
for(const scenario of ['one','several','saved-offline'] as const)test(`automatic setup saves verified pairing but preserves service choice: ${scenario}`,async()=>{
 const f=await fixture({confirmed:scenario==='saved-offline'}),previousFetch=globalThis.fetch;
 try{
  const beforePreference=f.p.confirmedConnectionId;
  const services=scenario==='one'?[studio]:[studio,{id:'serve-local',kind:'serve',profile:'default',installId:'synthetic',displayName:'Synthetic Serve',state:scenario==='several'?'ready':'offline'}];
  globalThis.fetch=async(u,init)=>String(u).endsWith('/health')?Response.json({ok:true,service:'siyuan-ai-collab-bridge'}):new Headers(init?.headers).get('X-Siyuan-Collab-Token')==='b'.repeat(64)?Response.json({data:services}):Response.json({error:'unauthorized'},{status:401});
  f.p.desktopBridge.ensure=async()=>({url:'http://127.0.0.1:8782',token:'b'.repeat(64),started:true});
  await f.p.workStore.linkChat(link('automatic-original'));
  await f.p.workStore.setPending({id:'automatic-pending',kind:'chat',workId:W,state:'unknown',details:'synthetic pending',updatedAt:'2026-12-09'});
  const relations=structuredClone(await f.p.loadData('work-formal-v2')),pending=await f.p.workStore.listPending();
  const originalDraft=f.p.activeDraft;
  const result=await f.p.autoConnectDesktop({url:f.p.bridgeUrl,detect:false},()=>true,()=>{});
  assert.equal(result.saveOutcome,scenario==='one'?'saved':'bridge-only');
  assert.equal(f.p.confirmedConnectionId,scenario==='one'?studio.id:beforePreference);
  assert.equal((await f.p.loadData('settings')).bridgeToken,'b'.repeat(64));
  assert.deepEqual(await f.p.loadData('work-formal-v2'),relations);
  assert.deepEqual(await f.p.workStore.listPending(),pending);
  assert.equal(originalDraft.text,'原 Chat 草稿');
 }finally{globalThis.fetch=previousFetch;f.close();}
});
test('automatic setup may finish after closing settings but cannot save stale configuration',async()=>{
 const f=await fixture({confirmed:false});
 try{
  let current=true;
  f.p.desktopBridge.ensure=async()=>{current=false;return {url:'http://127.0.0.1:8782',token:'b'.repeat(64),started:true};};
  const before=structuredClone(await f.p.loadData('settings'));
  await assert.rejects(f.p.autoConnectDesktop({url:f.p.bridgeUrl,detect:false},()=>current,()=>{}),(e:any)=>e.saveOutcome==='stale');
  assert.deepEqual(await f.p.loadData('settings'),before);
 }finally{f.close();}
});
test('an authenticated existing Bridge is reused even when its token comes from an external deployment',async()=>{
 const f=await fixture({confirmed:false}),previousFetch=globalThis.fetch;
 try{
  globalThis.fetch=async u=>Response.json(String(u).endsWith('/health')?{ok:true,service:'siyuan-ai-collab-bridge'}:{data:[studio]});
  f.p.desktopBridge.ensure=async()=>{throw Error('An existing authenticated deployment must not require local bootstrap or its credential file');};
  const originalToken=f.p.bridgeToken;
  const result=await f.p.autoConnectDesktop({url:f.p.bridgeUrl,detect:false},()=>true,()=>{});
  assert.equal(result.saveOutcome,'saved');
  assert.equal((await f.p.loadData('settings')).bridgeToken,originalToken);
  assert.equal(f.p.confirmedConnectionId,studio.id);
 }finally{globalThis.fetch=previousFetch;f.close();}
});
