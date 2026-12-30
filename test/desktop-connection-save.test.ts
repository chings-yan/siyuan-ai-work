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

const pairedService={id:'serve-local',kind:'serve',profile:'default',installId:'fictional-install',displayName:'Synthetic Serve',state:'ready'};
const healthy=()=>Response.json({ok:true,service:'siyuan-ai-collab-bridge'});
const refused=()=>Response.json({error:{code:'unauthorized'}},{status:401});
test('one automatic click does not submit the same rejected pairing three times or change the active connection',async()=>{
 const f=await fixture(),previousFetch=globalThis.fetch;
 try{
  const before=structuredClone(await f.p.loadData('settings')),version=f.p.chatConnectionVersion;
  let probes=0;
  globalThis.fetch=async u=>{if(String(u).endsWith('/health'))return healthy();probes++;return refused();};
  f.p.desktopBridge.ensure=async()=>({url:f.p.bridgeUrl,token:f.p.bridgeToken,started:false});
  const report=await f.p.autoConnectDesktop({url:f.p.bridgeUrl,token:'',detect:false},()=>true,()=>{});
  assert.equal(probes,1);
  assert.equal(report.evidence.code,'pairing_conflict');
  assert.equal(report.saveOutcome,'failed');
  assert.equal(f.p.lastSettingsInspection,report);
  assert.equal(f.p.chatConnectionVersion,version);
  assert.deepEqual(f.data.get('settings'),before);
 }finally{globalThis.fetch=previousFetch;f.close();}
});
test('a different rejected local pairing is checked once and never replaces the saved one',async()=>{
 const f=await fixture(),previousFetch=globalThis.fetch;
 try{
  const before=structuredClone(await f.p.loadData('settings'));let probes=0;
  globalThis.fetch=async u=>{if(String(u).endsWith('/health'))return healthy();probes++;return refused();};
  f.p.desktopBridge.ensure=async()=>({url:f.p.bridgeUrl,token:'c'.repeat(64),started:false});
  const report=await f.p.autoConnectDesktop({url:f.p.bridgeUrl,token:'',detect:false},()=>true,()=>{});
  assert.equal(probes,2);
  assert.equal(report.evidence.code,'pairing_conflict');
  assert.deepEqual(f.data.get('settings'),before);
 }finally{globalThis.fetch=previousFetch;f.close();}
});
test('automatic action honors an explicit replacement, validates it first and preserves the selected service',async()=>{
 const f=await fixture(),previousFetch=globalThis.fetch;
 try{
  const before=structuredClone(await f.p.loadData('settings')),replacement='c'.repeat(64);
  let allowed=true,probes=0;
  globalThis.fetch=async(u,opts)=>{
   if(String(u).endsWith('/health'))return healthy();
   probes++;
   return allowed&&new Headers(opts?.headers).get('X-Siyuan-Collab-Token')===replacement?Response.json({data:[studio,pairedService]}):refused();
  };
  f.p.desktopBridge.ensure=async()=>{throw Error('an explicit input must not bootstrap another pairing');};
  const run=(token:string)=>f.p.autoConnectDesktop({url:f.p.bridgeUrl,token,detect:false},()=>true,()=>{});
  const report=await run(replacement);assert.equal(report.saveOutcome,'saved');assert.equal(probes,2);
  assert.deepEqual(f.data.get('settings'),{...before,bridgeToken:replacement});
  allowed=false;
  const rejected=await run('e'.repeat(64));assert.equal(rejected.saveOutcome,'failed');
  assert.equal(probes,3);assert.deepEqual(f.data.get('settings'),{...before,bridgeToken:replacement});
 }finally{globalThis.fetch=previousFetch;f.close();}
});
test('an explicit Bridge origin refusal is not a reason to replace a pairing or launch another service',async()=>{
 const f=await fixture(),previousFetch=globalThis.fetch;
 try{
  const original=structuredClone(await f.p.loadData('settings'));
  globalThis.fetch=async u=>String(u).endsWith('/health')?healthy():Response.json({error:{code:'origin_denied'}},{status:403});
  f.p.desktopBridge.ensure=async()=>{throw Error('origin mismatch must not bootstrap');};
  const report=await f.p.autoConnectDesktop({url:f.p.bridgeUrl,token:'',detect:false},()=>true,()=>{});
  assert.equal(report.evidence.code,'origin_denied');assert.equal(report.saveOutcome,'failed');
  assert.deepEqual(f.data.get('settings'),original);
 }finally{globalThis.fetch=previousFetch;f.close();}
});

test('conflict card offers an in-place file choice without pasting a credential, then restores normal controls',async()=>{
 const f=await fixture(),previousFetch=globalThis.fetch;
 try{
  const before=structuredClone(await f.p.loadData('settings')),replacement='c'.repeat(64);
  const q=(selector:string)=>f.doc.querySelector<HTMLElement>(selector)!;
  const action=(key:string)=>q('[data-settings-action="'+key+'"]');
  const settle=async()=>{for(let i=0;i<60&&f.p.settingsDialog.isBusy;i++)await new Promise(r=>setTimeout(r,8));assert.ok(!f.p.settingsDialog.isBusy);};
  let reads=0;
  globalThis.fetch=async(u,opts)=>{
   if(String(u).endsWith('/health'))return healthy();
   if(!String(u).endsWith('/connections'))return Response.json({code:0,data:{notebooks:[]}});
   reads++;
   return new Headers(opts?.headers).get('X-Siyuan-Collab-Token')===replacement?Response.json({data:[pairedService]}):refused();
  };
  f.p.desktopBridge.available=()=>true;
  f.p.desktopBridge.ensure=async()=>({url:f.p.bridgeUrl,token:f.p.bridgeToken,started:false});
  f.p.openSettings(f.root,'hermes');
  action('auto-connect').click();await settle();
  assert.doesNotMatch(q('[data-bridge-status]').textContent!,/点击「自动连接」|请核对后重试/);
  assert.equal(action('change-bridge').hidden,true);
  assert.equal(action('detect-bridge').hidden,true);
  assert.ok(!action('choose-pairing').closest('[hidden]'));
  assert.ok(!q('[data-connection-next]').hidden);
  assert.deepEqual(f.data.get('settings'),before);
  const fileInput=q('[data-bridge-pairing-file]') as HTMLInputElement;
  const select=async(contents:string)=>{
   action('choose-pairing').click();
   Object.defineProperty(fileInput,'files',{configurable:true,value:[new File([contents],'bridge-token')]});
   fileInput.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));await settle();
  };
  await select('not a bridge pairing');assert.equal(reads,1);
  assert.ok(!q('[data-settings-error]').hidden);assert.deepEqual(f.data.get('settings'),before);
  await select(replacement+'\n');
  assert.equal(reads,3);
  assert.deepEqual(f.data.get('settings'),{...before,bridgeToken:replacement});
  assert.ok(action('choose-pairing').closest('[hidden]'));assert.equal(action('detect-bridge').hidden,false);
  assert.ok(!q('[data-connection-card]').innerHTML.includes(replacement));
  action('view-diagnostic').click();
  assert.ok(!q('[data-diagnostic-preview]').textContent!.includes(replacement));
  assert.equal((q('[data-setting="bridgeToken"]') as HTMLInputElement).value,'');
 }finally{f.p.settingsDialog?.dispose();globalThis.fetch=previousFetch;f.close();}
});
test('manual pairing remains editable on a desktop after an automatic refusal',async()=>{
 const f=await fixture(),previousFetch=globalThis.fetch;
 try{
  f.p.desktopBridge.available=()=>true;
  f.p.desktopBridge.ensure=async()=>({url:f.p.bridgeUrl,token:f.p.bridgeToken,started:false});
  globalThis.fetch=async u=>String(u).endsWith('/health')?healthy():refused();
  f.p.openSettings(f.root,'hermes');
  const click=(key:string)=>f.doc.querySelector<HTMLButtonElement>('[data-settings-action="'+key+'"]')!.click();
  click('auto-connect');
  for(let i=0;i<60&&f.p.settingsDialog.isBusy;i++)await new Promise(r=>setTimeout(r,8));
  click('edit-pairing');
  const field=f.doc.querySelector<HTMLInputElement>('[data-setting="bridgeToken"]')!;
  field.value='a';field.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  assert.equal(field.closest('details')!.open,true);assert.equal(field.closest('details')!.hidden,false);
 }finally{f.p.settingsDialog?.dispose();globalThis.fetch=previousFetch;f.close();}
});
test('a running Bridge that uses its own pairing file is recoverable even without a local default',async()=>{
 const f=await fixture(),previousFetch=globalThis.fetch;
 try{
  f.p.desktopBridge.available=()=>true;
  f.p.desktopBridge.ensure=async()=>{throw Object.assign(Error('synthetic file not present'),{code:'pairing_file'});};
  globalThis.fetch=async u=>String(u).endsWith('/health')?healthy():refused();
  f.p.openSettings(f.root,'hermes');
  f.doc.querySelector<HTMLButtonElement>('[data-settings-action="auto-connect"]')!.click();
  for(let i=0;i<60&&f.p.settingsDialog.isBusy;i++)await new Promise(r=>setTimeout(r,8));
  assert.ok(!f.doc.querySelector('[data-settings-action="choose-pairing"]')!.closest('[hidden]'));
  assert.equal((await f.p.loadData('settings')).bridgeToken,'fictional-token');
 }finally{f.p.settingsDialog?.dispose();globalThis.fetch=previousFetch;f.close();}
});
test('a Bridge that comes up during recovery gets a fresh check even with the same pairing',async()=>{
 const f=await fixture(),previousFetch=globalThis.fetch;
 try{
  let started=false;
  globalThis.fetch=async u=>String(u).endsWith('/health')?healthy():started?Response.json({data:[pairedService]}):refused();
  f.p.desktopBridge.ensure=async()=>{started=true;return {url:f.p.bridgeUrl,token:f.p.bridgeToken,started:true};};
  const report=await f.p.autoConnectDesktop({url:f.p.bridgeUrl,token:'',detect:false},()=>true,()=>{});
  assert.equal(report.saveOutcome,'saved');assert.ok(report.bridgeAuthenticated);assert.ok(report.hermesReady);
 }finally{globalThis.fetch=previousFetch;f.close();}
});

const privateUrl='http://127.0.0.1:18782';
const ownedHelper={url:privateUrl,token:'9'.repeat(64),recoveryId:'8'.repeat(64),started:true};
for(const scenario of ['ready','stale','offline','lost-before-save','not-local','manual'] as const)test('desktop pairing recovery: '+scenario,async()=>{
 const f=await fixture(),previousFetch=globalThis.fetch;
 try{
  const before=structuredClone(await f.p.loadData('settings')),work=structuredClone(await f.p.loadData('work-formal-v2'));
  const original=f.p.bridgeToken,originalUrl=f.p.bridgeUrl;
  let valid=true,run=0,reads=0;
  f.p.desktopBridge.available=()=>true;
  f.p.desktopBridge.ensure=async(url:string,mode:string)=>{
   if(mode==='recover'){
    assert.equal(url,originalUrl);run++;
    if(scenario==='stale')valid=false;
    return scenario==='not-local'?{...ownedHelper,url:'http://127.0.0.1:8123'}:ownedHelper;
   }
   if(mode==='restore')return {...ownedHelper,started:false};
   return {url:originalUrl,token:original,started:false};
  };
  globalThis.fetch=async(u,init)=>{
   const url=new URL(String(u),'http://127.0.0.1:6806');
   if(url.pathname==='/health')return healthy();
   if(url.pathname!=='/connections')return Response.json({code:0,data:{notebooks:[]}});
   const supplied=new Headers(init?.headers).get('X-Siyuan-Collab-Token');
   if(url.origin===originalUrl){assert.notEqual(supplied,ownedHelper.token);return refused();}
   assert.equal(url.origin,privateUrl);assert.equal(supplied,ownedHelper.token);
   reads++;
   return Response.json({data:[(scenario==='offline'||scenario==='lost-before-save'&&reads===2)?{...pairedService,state:'offline'}:pairedService]});
  };
  const action=f.p.autoConnectDesktop({url:originalUrl,token:scenario==='manual'?'b'.repeat(64):'',detect:false},()=>valid,()=>{});
  if(scenario==='stale')await assert.rejects(action,(e:any)=>e.saveOutcome==='stale');
  else{
   const report=await action;
   if(scenario==='ready'){
    assert.equal(report.saveOutcome,'saved');assert.equal(report.bridgeAuthenticated,true);
    assert.equal(f.p.bridgeUrl,privateUrl);assert.equal(f.p.bridgeToken,ownedHelper.token);
    const saved:any=await f.p.loadData('settings');
    assert.equal(saved.bridgeToken,before?.bridgeToken);
    assert.equal(saved.bridgeUrl,before?.bridgeUrl);
    assert.equal(saved.desktopRecoveryId,ownedHelper.recoveryId);
    assert.ok(!JSON.stringify(saved).includes(ownedHelper.token));
    assert.equal(reads,2);
   }else assert.equal(report.saveOutcome,'failed');
  }
  assert.equal(run,scenario==='manual'?0:1);
  if(scenario!=='ready'){
   assert.deepEqual(f.data.get('settings'),before);
   assert.equal(f.p.bridgeToken,original);assert.equal(f.p.bridgeUrl,originalUrl);
  }
  assert.deepEqual(f.data.get('work-formal-v2'),work);
 }finally{globalThis.fetch=previousFetch;f.close();}
});

test('reopening private Hermes settings refreshes only the active address and never saves',async()=>{
 const f=await fixture(),previousFetch=globalThis.fetch;
 try{
  const base=f.p.bridgeUrl,before=structuredClone(await f.p.loadData('settings'));
  f.p.privateDesktop={sourceUrl:base,sourceToken:f.p.bridgeToken,id:ownedHelper.recoveryId};
  f.p.bridgeUrl=privateUrl;f.p.bridgeToken=ownedHelper.token;f.p.desktopBridge.available=()=>true;
  const calls:string[]=[];
  let refuse=false;
  globalThis.fetch=async(u,opts)=>{
   const url=new URL(String(u),'http://127.0.0.1:6806');
   if(url.pathname==='/health')return healthy();
   if(url.pathname!=='/connections')return Response.json({code:0,data:{notebooks:[]}});
   const supplied=new Headers(opts?.headers).get('X-Siyuan-Collab-Token');
   if(supplied===ownedHelper.token)calls.push(url.origin);
   return refuse?refused():Response.json({data:[pairedService]});
  };
  f.p.openSettings(f.root,'hermes');
  for(let i=0;i<80&&f.p.settingsDialog.isBusy;i++)await new Promise(r=>setTimeout(r,8));
  assert.deepEqual(calls,[privateUrl]);
  assert.match(f.doc.querySelector('[data-bridge-status]')!.textContent!,/已连接/);
  refuse=true;
  await f.p.inspectSettingsCandidate({url:privateUrl,token:'',detect:true},()=>true);
  await f.p.inspectSettingsCandidate({url:base,token:'',detect:false},()=>true);
  assert.deepEqual(calls,[privateUrl,privateUrl]);
  assert.deepEqual(f.data.get('settings'),before);
 }finally{f.p.settingsDialog?.dispose();globalThis.fetch=previousFetch;f.close();}
});

test('late Hermes startup completes recovery without another button press or a changed target',async()=>{
 const f=await fixture(),previousFetch=globalThis.fetch;
 try{
  const before=structuredClone(await f.p.loadData('settings')),modes:string[]=[];
  let online=false;
  f.p.desktopBridge.available=()=>true;
  f.p.desktopBridge.ensure=async(url:string,mode:string,id?:string)=>{
   modes.push(mode);
   if(mode==='restore')assert.equal(id,ownedHelper.recoveryId);
   return mode==='connect'?{url,token:f.p.bridgeToken,started:false}:ownedHelper;
  };
  globalThis.fetch=async u=>{
   if(String(u).endsWith('/health'))return healthy();
   if(!String(u).endsWith('/connections'))return Response.json({code:0,data:{notebooks:[]}});
   if(!String(u).startsWith(privateUrl))return refused();
   return Response.json({data:[{...pairedService,state:online?'ready':'offline'}]});
  };
  const first=await f.p.autoConnectDesktop({url:f.p.bridgeUrl,token:'',detect:false},()=>true,()=>{});
  assert.equal(first.evidence?.code,'recovery_offline');
  assert.deepEqual(f.data.get('settings'),before);
  f.p.openSettings(f.root,'hermes');
  online=true;
  for(let i=0;i<100&&f.p.bridgeUrl!==privateUrl;i++)await new Promise(r=>setTimeout(r,50));
  assert.equal(f.p.bridgeUrl,privateUrl);
  assert.equal((await f.p.loadData('settings')).desktopRecoveryId,ownedHelper.recoveryId);
  assert.deepEqual(modes,['connect','recover','restore']);
  assert.match(f.doc.querySelector('[data-bridge-status]')!.textContent!,/已连接/);
  assert.doesNotMatch(f.doc.querySelector('[data-bridge-status]')!.textContent!,/未保存|未连接|上次结果/);
 }finally{f.p.settingsDialog?.dispose();globalThis.fetch=previousFetch;f.close();}
});

test('recovered desktop keeps original-address legacy chats dormant until the original scope is back',async()=>{
 const f=await fixture(),previousFetch=globalThis.fetch;
 try{
  const base=f.p.bridgeUrl,token=f.p.bridgeToken;
  const old={...link('legacy-thread','history','studio-default'),adapter:'studio' as const,installId:null,legacyBridgeUrl:base};
  await f.p.workStore.linkChat(old);
  await f.p.workStore.linkChat({chatId:'legacy-unconfirmed',workId:W,documentRootId:W,connectionId:base,title:'未确认'});
  const before=structuredClone(f.data.get('work-formal-v2')),other:string[]=[];
  f.p.privateDesktop={sourceUrl:base,sourceToken:token,id:ownedHelper.recoveryId};
  f.p.bridgeUrl=privateUrl;f.p.bridgeToken=ownedHelper.token;
  globalThis.fetch=async (u,opts)=>{
   const url=new URL(String(u),'http://127.0.0.1:6806');
   if(url.origin!==privateUrl&&new Headers(opts?.headers).get('X-Siyuan-Collab-Token')===ownedHelper.token)other.push(url.pathname);
   return refused();
  };
  await f.p.onWorkChanged(W);
  assert.deepEqual(other,[]);
  assert.equal(f.p.threads.find((t:any)=>t.id===old.chatId)?.adapter,'unresolved');
  assert.equal(f.p.threadFromLink({...old,legacyBridgeUrl:undefined,connectionId:base}).adapter,'unresolved');
  assert.deepEqual(f.data.get('work-formal-v2'),before);
  f.p.privateDesktop=undefined;f.p.bridgeUrl=base;f.p.bridgeToken=token;
  assert.equal(f.p.threadFromLink(old).adapter,'studio');
 }finally{globalThis.fetch=previousFetch;f.close();}
});

for(const scenario of ['ready','custom-port','offline','wrong-version','raced','up-to-date','refused'] as const)
test('explicit old component replacement keeps both pairings apart and is reversible: '+scenario,async()=>{
 const f=await fixture(),previousFetch=globalThis.fetch;
 const {version}=JSON.parse((await import('node:fs')).readFileSync('plugin.json','utf8'));
 try{
  if(scenario==='custom-port'){
   f.p.bridgeUrl='http://127.0.0.1:53812';
   f.data.set('settings',{...f.data.get('settings') as object,bridgeUrl:f.p.bridgeUrl});
  }
  const before=structuredClone(f.data.get('settings')),original=f.p.bridgeUrl,token=f.p.bridgeToken;
  const work=structuredClone(f.data.get('work-formal-v2'));
  let boots=0,reads=0;
  f.p.desktopBridge.available=()=>true;
  f.p.desktopBridge.ensure=async(url:string,mode:string)=>{
   assert.equal(url,original);assert.equal(mode,'recover');boots++;
   return ownedHelper;
  };
  globalThis.fetch=async(u,init)=>{
   const url=new URL(String(u),'http://127.0.0.1:6806');
   if(url.pathname==='/health')return healthy();
   if(url.pathname!=='/connections')return Response.json({code:0,data:{notebooks:[]}});
   const primary=url.origin===original;
   assert.equal(new Headers(init?.headers).get('X-Siyuan-Collab-Token'),primary?token:ownedHelper.token);
   if(!primary){assert.equal(url.origin,privateUrl);reads++;}
   if(primary&&scenario==='refused')return refused();
   const current=primary?scenario==='up-to-date':scenario!=='wrong-version'&&(scenario!=='raced'||reads===1);
   const ready=current&&scenario!=='offline';
   return Response.json({data:[{...pairedService,state:'auth_missing',installId:null},
    {...pairedService,id:'hermes-local',...(!ready?{state:'offline',installId:null,localIssue:current?'gateway_offline':'launcher_missing'}:{})}],
    meta:{schemaVersion:1,bridgeVersion:current?version:'0.4.31',capabilities:[]}});
  };
  const change=(component:string)=>f.p.autoConnectDesktop({url:f.p.bridgeUrl,detect:false,token:'',component},()=>true,()=>{});
  const report=await change('bundled');
  if(['ready','custom-port','offline'].includes(scenario)){
   assert.equal(report.saveOutcome,'bridge-only');
   assert.equal(f.p.bridgeUrl,privateUrl);
   assert.equal(f.p.bridgeToken,ownedHelper.token);
   assert.equal(reads,2);
   assert.deepEqual(f.data.get('settings'),{...before as object,desktopRecoveryId:ownedHelper.recoveryId});
   assert.equal((await change('original')).saveOutcome,'bridge-only');
   assert.equal(f.p.bridgeUrl,original);assert.equal(f.p.bridgeToken,token);
  }else assert.notEqual(report.saveOutcome,'saved');
  assert.equal(boots,['up-to-date','refused'].includes(scenario)?0:1);
  assert.deepEqual(f.data.get('settings'),before);
  assert.deepEqual(f.data.get('work-formal-v2'),work);
 }finally{globalThis.fetch=previousFetch;f.close();}
});

test('首次自动连接能记住系统分配的内置地址，Hermes 稍后启动也不影响订阅登录',async()=>{
 const f=await fixture({confirmed:false}),before=globalThis.fetch;
 const {version}=JSON.parse((await import('node:fs')).readFileSync('plugin.json','utf8'));
 try{
  f.p.bridgeToken='';f.p.desktopBridge.available=()=>true;
  const helper={...ownedHelper,url:'http://127.0.0.1:51193',allocated:true};
  const modes:string[]=[];
  f.p.desktopBridge.ensure=async(_url:string,mode:string,id:string,_progress:unknown,first:boolean)=>{
   modes.push(mode);
   if(mode==='connect')assert.equal(first,true);else assert.equal(id,helper.recoveryId);
   return helper;
  };
  globalThis.fetch=async(u,init)=>{
   const url=new URL(String(u),'http://127.0.0.1:6806');
   if(!['/health','/connections'].includes(url.pathname))return Response.json({code:0,data:{notebooks:[]}});
   assert.equal(url.origin,helper.url);
   if(url.pathname==='/health')return healthy();
   assert.equal(new Headers(init?.headers).get('X-Siyuan-Collab-Token'),helper.token);
   return Response.json({data:[{...pairedService,id:'hermes-local',state:'offline',localIssue:'gateway_offline'}],meta:{schemaVersion:1,bridgeVersion:version,capabilities:[]}});
  };
  await f.p.restoreConnectionSettings();
  assert.deepEqual(f.data.get('settings'),{desktopRecoveryId:helper.recoveryId});
  assert.equal(f.p.bridgeUrl,helper.url);
  await f.p.restoreConnectionSettings();
  assert.deepEqual(modes,['connect','restore']);assert.equal(f.p.bridgeUrl,helper.url);
  assert.equal(f.p.settingsPairing({url:'http://127.0.0.1:8782',token:''}).capabilityToken,'');
 }finally{globalThis.fetch=before;f.close();}
});

test('侧栏遇到配对 401 后点重连会核对本机配对，保留会话与其它设置，不发送任何消息',async t=>{
 const f=await fixture();t.after(()=>f.close());
 const old=f.p.bridgeToken,original=f.p.bridgeUrl;
 const saved={...f.data.get('settings') as object,unrelated:'unchanged'};
 f.data.set('settings',saved);
 const calls:string[]=[];
 f.p.desktopBridge.available=()=>true;
 f.p.desktopBridge.ensure=async(url:string,mode:string)=>{
  assert.equal(url,original);calls.push(mode);
  if(mode==='recover')return {...ownedHelper,url:'http://127.0.0.1:37892',allocated:true,pairingOrigin:privateUrl};
  return {url,token:old,started:false};
 };
 const methods:string[]=[];
 t.mock.method(globalThis,'fetch',async(u:string,init?:RequestInit)=>{
  const url=new URL(String(u),'http://127.0.0.1:6806');
  if(url.pathname==='/health')return healthy();
  if(url.pathname!=='/connections')return Response.json({code:0,data:[]});
  methods.push(init?.method??'GET');
  assert.equal(new Headers(init?.headers).get('X-Siyuan-Collab-Token'),url.origin===original?old:ownedHelper.token);
  return url.origin===original?refused():Response.json({data:[pairedService]});
 });
 await assert.rejects(f.p.syncHermesSessions(),(e:any)=>{
  f.p.updateConnectionUI(false,e);
  return e.status===401&&/配对/.test(e.message);
 });
 assert.equal(calls.length,0);
 f.p.refreshConnection=async()=>{};
 await Promise.all([f.p.retryStatus(f.root),f.p.retryHermesConnection()]);
 assert.deepEqual(calls,['connect','recover']);
 assert.deepEqual(f.data.get('settings'),{...saved,desktopRecoveryId:ownedHelper.recoveryId});
 assert.equal(f.p.catalogConnection().pairingOrigin,privateUrl);
 assert.equal(f.p.catalogConnection().bridgeUrl,'http://127.0.0.1:37892');
 assert.ok(methods.every(m=>m==='GET'));
 assert.equal(f.p.connectionOk,true);
});

test('已验证私有记录启动时自动避让旧端口，保留原配对标识，启动无需改写设置',async t=>{
 const f=await fixture();t.after(()=>f.close());
 const saved={desktopRecoveryId:ownedHelper.recoveryId,hermesConnectionId:pairedService.id};
 f.data.set('settings',saved);
 f.p.bridgeToken='';
 const next='http://127.0.0.1:34323';
 f.p.desktopBridge.available=()=>true;
 f.p.desktopBridge.ensure=async(...args:unknown[])=>{
  assert.equal(args[1],'restore');assert.equal(args[2],ownedHelper.recoveryId);assert.equal(args[5],true);
  return {...ownedHelper,url:next,allocated:true,pairingOrigin:privateUrl};
 };
 f.p.refreshConnection=async()=>{};
 await f.p.restoreConnectionSettings();
 assert.equal(f.p.bridgeUrl,next);assert.equal(f.p.bridgeToken,ownedHelper.token);
 assert.equal(f.p.catalogConnection().pairingOrigin,privateUrl);
 assert.deepEqual(f.data.get('settings'),saved);
});

test('未连接时侧栏可直接进入 Hermes 连接，不能重发消息或用重连代替首次设置',async t=>{
 const f=await fixture({confirmed:false});t.after(()=>f.close());
 let opened=0;
 f.p.openSettings=(_root:HTMLElement,pane:string)=>{assert.equal(pane,'hermes');opened++;};
 f.p.retryHermesConnection=()=>assert.fail('不能在未配对时直接重连');
 f.p.bridgeToken='';f.p.updateConnectionUI(false);
 const action=f.root.querySelector<HTMLButtonElement>('[data-action="retry-connection"]')!;
 assert.equal(action.hidden,false);
 assert.equal(action.textContent,'连接 Hermes');
 action.click();assert.equal(opened,1);
 f.p.bridgeToken='fixture';f.p.updateConnectionUI(false,new Error('Failed to fetch'));
 assert.match(action.textContent!,/重连/);
 f.p.updateConnectionUI(true);assert.ok(action.hidden);
});
