import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
// @ts-expect-error Node companion
import * as native from '../scripts/hermes-native-channel.mjs';
// @ts-expect-error Node companion
import {localHermesGateway} from '../scripts/hermes-local-gateway.mjs';
import {automaticHermes,validatedConnections} from '../src/work/connection-settings.ts';
import {buildConnectionDiagnostic} from '../src/work/connection-report.ts';
import {fixture} from './shared-ui-fixture.ts';

const windows=(files:string[],overrides:Record<string,string>={},userHome?:string)=>{
 const env={LOCALAPPDATA:'C:/User/Local',Path:'C:/App;D:/工具/bin;.;C:/ignored',...overrides};
 const paths=(s:string)=>s.replaceAll('\\','/').toLowerCase();
 return native.installedHermes(env,{platform:'win32',home:'C:/User',cwd:'C:/ignored',
  readUserHome:async()=>userHome, executable:(s:string)=>s, isFile:(s:string)=>files.some(path=>paths(s)===paths(path)),
  isDirectory:(s:string)=>files.some(path=>paths(path).startsWith(paths(s)+'/'))});
};

test('Windows uses the live desktop home for a custom install even with an older PATH entry',async()=>{
 const options=await windows(['C:/User/Local/hermes/bin/hermes.exe','E:/阅读 资料/hermes-agent/.hermes/bin/hermes.exe'],{},'E:/阅读 资料');
 assert.deepEqual(options?.[0],{path:'E:\\阅读 资料\\hermes-agent\\.hermes\\bin\\hermes.exe',home:'E:\\阅读 资料'});
});
test('Windows respects an explicit home and installation, ignores the GUI executable, CWD and relative directories',async()=>{
 const paths=await windows(['C:/App/Hermes.exe','C:/App/resources/app.asar','C:/ignored/hermes.cmd','hermes.exe',
   'F:/app/venv/Scripts/hermes.exe','D:/工具/bin/hermes.cmd'],
   {HERMES_HOME:'D:/工具/profiles/default',HERMES_INSTALL_DIR:'F:/app'},'E:/other');
 assert.deepEqual(paths?.map((c:any)=>c.home),['D:\\工具','D:\\工具']);
 assert.deepEqual(paths?.map((c:any)=>c.path).sort(),['D:\\工具\\bin\\hermes.cmd','F:\\app\\venv\\Scripts\\hermes.exe']);
});
test('a Windows home explicitly cleared by the caller never reads a different profile from the registry',async()=>{
 const options=await windows(['C:/User/Local/hermes/bin/hermes.cmd','E:/wrong/bin/hermes.exe'],{HERMES_HOME:''},'E:/wrong');
 assert.deepEqual(options,[{home:'C:\\User\\Local\\hermes',path:'C:\\User\\Local\\hermes\\bin\\hermes.cmd'}]);
});

const store={name:'NousResearchInc.HermesAgent',publisher:'CN=EE6D86E4-606F-4E38-B940-AD7248C9D519',
 signature:'Store',status:'Ok',development:false,declaresCli:true,family:'NousResearchInc.HermesAgent_sznbd6dv1j3v4'};
const bundle={...store,name:'NousResearch.HermesBundled',signature:'Enterprise',
 family:'NousResearch.HermesBundled_e60prshbsznhj',
 publisher:'CN=Nous Research Inc., O=Nous Research Inc., L=Austin, S=Texas, C=US'};
const storeAlias='C:\\Local\\Microsoft\\WindowsApps\\NousResearchInc.HermesAgent_sznbd6dv1j3v4\\hermes.exe';
const bundleAlias='C:\\Local\\Microsoft\\WindowsApps\\NousResearch.HermesBundled_e60prshbsznhj\\hermes.exe';
const packaged=(rows:unknown[],overrides:Record<string,unknown>={})=>native.installedHermes(
 {LOCALAPPDATA:'C:\\Local',HERMES_HOME:'E:\\资料',Path:''},
 {platform:'win32',home:'C:\\User',cwd:'C:\\App',readWindowsPackages:async()=>rows,
  isFile:()=>false,isDirectory:()=>false,aliasPresent:async(s:string)=>s===storeAlias||s===bundleAlias,
  executable:(s:string)=>s,...overrides});

test('a Windows Store install appearing after startup works without a PATH alias, keeping the selected home',async()=>{
 const rows:unknown[]=[];
 assert.deepEqual(await packaged(rows),[]);
 rows.push(store);
 assert.deepEqual(await packaged(rows),[{path:storeAlias,home:'E:\\资料'}]);
});
test('the signed standalone MSIX supplies only its declared native Hermes launcher',async()=>{
 assert.deepEqual(await packaged([bundle]),[{path:bundleAlias,home:'E:\\资料'}]);
 assert.deepEqual(await packaged([bundle,{...store,running:true}]),[{path:storeAlias,home:'E:\\资料'}]);
 assert.deepEqual(await packaged([{...store,running:true,publisher:'other'},bundle]),[{path:bundleAlias,home:'E:\\资料'}]);
 await assert.rejects(packaged([bundle,{...store,running:true}],{aliasPresent:async(s:string)=>s===bundleAlias}),
   {localIssue:'package_alias_missing'});
 await assert.rejects(packaged([bundle],{cwd:bundleAlias.slice(0,-11)}),{localIssue:'package_alias_missing'});
 await assert.rejects(packaged([bundle],{aliasPresent:async()=>false}),{localIssue:'package_alias_missing'});
});
test('unverified Windows packages, remote locations and unrelated desktop apps are never launched',async()=>{
 for(const change of [{publisher:'CN=Other'},{signature:'None'},{name:'NousResearch.HermesLight'},
   {status:'Disabled'},{development:true},{declaresCli:false},{family:'\\\\server\\other'},
   {family:'NousResearchInc.HermesAgent_..\\other'},{family:bundle.family},{name:'NousResearch.HermesBundled'}]){
  assert.deepEqual(await packaged([{...store,...change}],{aliasPresent:async()=>true}),[]);
 }
 assert.deepEqual(await packaged([null,{}]),[]);
});
test('a shared WindowsApps executable on PATH cannot replace the package alias, even if it looks executable',async()=>{
 const paths=await native.installedHermes({LOCALAPPDATA:'C:\\Local',HERMES_HOME:'E:\\资料',
  Path:'C:\\Local\\Microsoft\\WindowsApps'}, {platform:'win32',home:'C:\\User',cwd:'C:\\App',
  readWindowsPackages:async()=>[store],executable:(s:string)=>s,isDirectory:()=>false,
  isFile:(s:string)=>s==='C:\\Local\\Microsoft\\WindowsApps\\hermes.exe',aliasPresent:async()=>true});
 assert.deepEqual(paths,[{path:storeAlias,home:'E:\\资料'}]);
});
test('a working launcher takes priority and failure to query the Store stays recoverable',async()=>{
 let reads=0;
 const readWindowsPackages=async()=>{reads++;throw Error('Package API unavailable');};
 const path='E:\\资料\\bin\\hermes.exe';
 assert.deepEqual(await packaged([],{readWindowsPackages,isFile:(s:string)=>s===path}),[{path,home:'E:\\资料'}]);
 assert.equal(reads,0);
 const gateway=localHermesGateway({channel:native.discoverChannel(()=>packaged([],{readWindowsPackages}))});
 try {
  const result=await gateway.probe();
  assert.deepEqual(result,{state:'offline',localIssue:'package_query_failed'});
  assert.equal(validatedConnections([{...local,...result,installId:null}])[0].localIssue,'package_query_failed');
 } finally {gateway.close();}
 assert.equal(reads,1);
});

test('the same Bridge sees a later launcher and its replacement without exposing CLI details', {skip:process.platform==='win32'},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'siyuan-client-')),bin=join(dir,'bin');
 const env=process.env;
 process.env={HOME:dir,HERMES_HOME:dir,PATH:''};
 const gateway=localHermesGateway();
 try{
  assert.ok(gateway,'the installed launcher must not be frozen when the Bridge starts');
  assert.deepEqual(await gateway.probe(),{state:'offline',localIssue:'launcher_missing'});
  await mkdir(bin);
  const publish=async(reason:string)=>writeFile(join(bin,'hermes'),'#!'+process.execPath+'\n'+
    'console.log(JSON.stringify({type:"error",error:{reason_code:'+JSON.stringify(reason)+',message:"PRIVATE-REASON"}}));\n',{mode:0o700});
  await publish('gateway_elevated');
  assert.deepEqual(await gateway.probe(),{state:'auth_failed',localIssue:'gateway_elevated'});
  await publish('gateway_other_session');
  assert.deepEqual(await gateway.probe(),{state:'auth_failed',localIssue:'gateway_other_session'});
  await publish('any-private-value');
  assert.deepEqual(await gateway.probe(),{state:'offline',localIssue:'gateway_offline'});
 }finally{process.env=env;gateway?.close();await rm(dir,{recursive:true,force:true});}
});

const local={id:'hermes-local',kind:'serve' as const,profile:'default',displayName:'本机',state:'ready',installId:'test-owner'};
const original={...local,id:'serve-local',state:'auth_missing',installId:null};
test('an unconfigured default Serve cannot mask verified local Hermes, explicit denials and non-default profiles stay pinned',()=>{
 assert.equal(automaticHermes([original,local],original.id)?.id,'hermes-local');
 for(const change of [{state:'auth_failed'},{state:'ready'},{state:'install_changed'},{profile:'other'},{id:'another'}]){
  const saved={...original,...change};assert.equal(automaticHermes([saved,local],saved.id),undefined);
 }
});
test('only the fixed local reason is allowed in the service view and diagnostic',()=>{
 const view={...local,state:'offline',installId:null,localIssue:'launcher_missing'};
 const list=validatedConnections([view,{...original,localIssue:'gateway_elevated'}]) as any[];
 assert.equal(list[0].localIssue,'launcher_missing');
 assert.equal(list[1].localIssue,undefined);
 for(const issue of ['private-value','__proto__',{},null]){
  const raw=validatedConnections([{...view,localIssue:issue}]);
  assert.ok(!('localIssue' in raw[0]));
 }
 assert.ok(!('localIssue' in validatedConnections([{...local,localIssue:'launcher_missing'}])[0]));
});

const privateUrl='http://127.0.0.1:18782';
const helper={url:privateUrl,token:'9'.repeat(64),recoveryId:'8'.repeat(64),started:true};
async function recoveryFixture(primary=original){
 const f=await fixture(),previous=globalThis.fetch;
 let status:any={...local,state:'offline',installId:null,localIssue:'launcher_missing'};
 const before=structuredClone(f.data.get('settings'));
 f.p.desktopBridge.available=()=>true;
 f.p.desktopBridge.ensure=async(url:string,mode:string,id?:string)=>{
   if(mode==='restore')assert.equal(id,helper.recoveryId);
   return mode==='connect'?{url,token:f.p.bridgeToken,started:false}:helper;
 };
 globalThis.fetch=async(u,options)=>{
   const url=new URL(String(u),'http://127.0.0.1:6806');
   if(url.pathname==='/health')return Response.json({ok:true,service:'siyuan-ai-collab-bridge'});
   if(url.pathname!=='/connections')return Response.json({code:0,data:{notebooks:[]}});
   if(url.origin!==privateUrl)return Response.json({error:{code:'forbidden'}},{status:401});
   assert.equal(new Headers(options?.headers).get('X-Siyuan-Collab-Token'),helper.token);
   return Response.json({data:[primary,status]});
 };
 const attempt=()=>f.p.autoConnectDesktop({url:f.p.bridgeUrl,token:'',detect:false},()=>true,()=>{});
 return {...f,before,attempt,update:(s:any)=>status=s,close(){
   clearTimeout(f.p.desktopRetry);f.p.settingsDialog?.dispose();globalThis.fetch=previous;f.close();
 }};
}
test('a rejected original pairing does not erase the reason for waiting or request another pairing file',async()=>{
 const f=await recoveryFixture();
 try{
  const report=await f.attempt();
  assert.equal(report.evidence.code,'recovery_offline');
  assert.deepEqual(f.data.get('settings'),f.before);
  f.p.openSettings(f.root,'hermes');
  const card=()=>f.doc.querySelector('[data-bridge-status]')!.textContent!;
  assert.match(card(),/未找到.*Hermes/);
  assert.match(card(),/命令行|命令入口/);
  assert.match(f.doc.querySelector('[data-connection-next]')!.textContent!,/应用执行别名.*自动连接|自动连接.*应用执行别名/);
  assert.equal(f.doc.querySelector<HTMLButtonElement>('[data-settings-action="choose-pairing"]')!.hidden,true);
  const summary=buildConnectionDiagnostic(report,{pluginVersion:'0.4.13',freshness:'current',candidateKind:null,confirmedKind:'serve',saveOutcome:'failed'});
  assert.match(JSON.stringify(summary),/launcher_missing/);
  assert.doesNotMatch(JSON.stringify(summary),/test-owner|18782|99999999/);
  f.update({...local,state:'auth_failed',installId:null,localIssue:'gateway_elevated'});
  f.doc.querySelector<HTMLButtonElement>('[data-settings-action="auto-connect"]')!.click();
  await wait(()=>!f.p.settingsDialog.isBusy);
  assert.match(card(),/管理员/);
  assert.doesNotMatch(card(),/等待|已连接/);
  assert.deepEqual(f.data.get('settings'),f.before);
 }finally{f.close();}
});
async function wait(check:()=>boolean){
 for(let i=0;!check()&&i<90;i++)await new Promise(resolve=>setTimeout(resolve,8));
 assert.ok(check());
}
test('returning to SiYuan after the retry window restores only the proven private route and preserves the original preference',async()=>{
 const f=await recoveryFixture();
 try{
  const report=await f.attempt();
  assert.equal(report.evidence.code,'recovery_offline');
  clearTimeout(f.p.desktopRetry); // no outstanding startup retry
  f.p.openSettings(f.root,'hermes');f.update(local);f.p.lastLocalRead=0;
  f.p.checkLocalOwner();
  await wait(()=>f.p.bridgeUrl===privateUrl&&!f.p.startingLocal);
  assert.deepEqual(f.data.get('settings'),{...f.before as object,desktopRecoveryId:helper.recoveryId});
  assert.equal(f.p.checkSelectedConnection().id,local.id);
  assert.match(f.doc.querySelector('[data-bridge-status]')!.textContent!,/已连接/);
 }finally{f.close();}
});

for(const scenario of ['verified','changed'] as const)test('a verified alternative after a denied preference needs one explicit choice and a stable identity: '+scenario,async()=>{
 const f=await recoveryFixture({...original,state:'auth_failed'});
 try{
  f.update(local);
  const report=await f.attempt();
  assert.equal(report.saveOutcome,'failed');
  assert.deepEqual(f.data.get('settings'),f.before);
  f.p.openSettings(f.root,'hermes');
  const button=f.doc.querySelector<HTMLButtonElement>('[data-settings-action="auto-connect"]')!;
  assert.equal(button.textContent,'使用本机 Hermes');
  assert.doesNotMatch(f.doc.querySelector('[data-bridge-status]')!.textContent!,/等待|已连接/);
  if(scenario==='changed')f.update({...local,installId:'different-owner'});
  button.click();
  await wait(()=>!f.p.settingsDialog.isBusy);
  if(scenario==='verified'){
   assert.equal(f.p.bridgeUrl,privateUrl);
   assert.equal(f.p.confirmedConnectionId,local.id);
   assert.deepEqual(f.data.get('settings'),{...f.before as object,hermesConnectionId:local.id,desktopRecoveryId:helper.recoveryId});
  }else{
   assert.deepEqual(f.data.get('settings'),f.before);
   assert.notEqual(f.p.bridgeUrl,privateUrl);
  }
 }finally{f.close();}
});

test('a protocol or authorization error returned by a live Hermes gateway is not labelled as offline',async()=>{
 for(const [failure,expected] of [['unsupported','protocol'],['auth_failed','authorization'],['source_mismatch','profile_mismatch']]){
  const gateway=localHermesGateway({channel:{
    grant:async()=>{throw Object.assign(new Error('private'),{settingsFailure:failure});},close(){}
  }});
  try{
   const result=await gateway.probe();
   assert.equal(result.localIssue,expected);
   assert.notEqual(result.state,'offline');
   assert.doesNotMatch(JSON.stringify(result),/private/);
  }finally{gateway.close();}
 }
});

test('a dead first launcher can fall through to another official launcher without switching homes',{skip:process.platform==='win32'},async()=>{
 const folder=await mkdtemp(join(tmpdir(),'siyuan-broker-'));
 const dead=join(folder,'dead'),good=join(folder,'peer');
 const channel=native.discoverChannel(async()=>[{path:dead,home:folder},{path:good,home:folder}]);
 try{
  await writeFile(dead,'#!/bin/sh\nexit 2\n',{mode:0o700});
  await writeFile(good,'#!'+process.execPath+'\n'+
   'console.log(JSON.stringify({type:"error",error:{reason_code:process.env.HERMES_HOME===process.cwd()?"authorization":"profile_mismatch"}}));\n',{mode:0o700});
  await assert.rejects(channel.grant('interactive'),(e:any)=>e.localIssue==='authorization');
 }finally{channel.close();await rm(folder,{recursive:true,force:true});}
});

test('no stale PATH launcher or unrelated current directory can be used after a registry read returns a relative home',async()=>{
 const cmds=await windows(['C:/User/Local/hermes/bin/hermes.exe','C:/ignored/hermes.exe'],{},'../other');
 assert.deepEqual(cmds,[]);
});
test('a gateway rejecting local access cannot be silently retried on a different client', {skip:process.platform==='win32'},async()=>{
 const folder=await mkdtemp(join(tmpdir(),'siyuan-broker-'));
 const denied=join(folder,'denied'),wrong=join(folder,'wrong');
 const channel=native.discoverChannel(async()=>[{path:denied,home:folder},{path:wrong,home:folder}]);
 try{
  await writeFile(denied,'#!'+process.execPath+'\nconsole.log(JSON.stringify({type:"error",error:{reason_code:"authorization"}}));\n',{mode:0o700});
  await assert.rejects(channel.grant('interactive'),(e:any)=>e.localIssue==='authorization');
 }finally{channel.close();await rm(folder,{recursive:true,force:true});}
});

test('a system shell or client timeout does not allow an unrecognised local reason to leave the Bridge',async()=>{
 const gateway=localHermesGateway({channel:{
   grant:async()=>{throw Object.assign(new Error('private'),{localIssue:'private-value'});},close(){}
 }});
 try{assert.deepEqual(await gateway.probe(),{state:'offline',localIssue:'gateway_read'});}finally{gateway.close();}
});

test('Hermes startup verdicts distinguish a runtime update, different profile and a slow control service from a closed gateway', {skip:process.platform==='win32'},async()=>{
 const folder=await mkdtemp(join(tmpdir(),'siyuan-gateway-'));
 const client=join(folder,'hermes');
 const gateway=localHermesGateway({launcher:client});
 try{
  for(const [code,reason_code,state,localIssue] of [
   ['incompatible','runtime_protocol','incompatible','protocol'],
   ['inaccessible','profile_runs_elsewhere','auth_failed','profile_mismatch'],
   ['inaccessible','control_timeout','offline','timeout'],
   ['starting',null,'offline','gateway_offline'],
   ['absent',null,'offline','gateway_offline']
  ]){
   const event={type:'error',error:{code,reason_code,message:'private diagnostic'}};
   await writeFile(client,'#!'+process.execPath+'\nconsole.log('+JSON.stringify(JSON.stringify(event))+');\n',{mode:0o700});
   assert.deepEqual(await gateway.probe(),{state,localIssue});
  }
 }finally{gateway.close();await rm(folder,{recursive:true,force:true});}
});

test('an old paired Bridge missing the launcher gives one restart instruction without a redundant save and resumes on upgrade',async()=>{
 const f=await fixture({confirmed:false}),previous=globalThis.fetch;
 let reads=0,updated=false;
 const before=structuredClone(f.data.get('settings'));
 f.p.threads=[];f.p.activeThreadId='';
 globalThis.fetch=async u=>{
  const path=new URL(String(u),'http://127.0.0.1:6806').pathname;
  if(path==='/health')return Response.json({ok:true,service:'siyuan-ai-collab-bridge'});
  if(path!=='/connections')return Response.json({code:0,data:{notebooks:[]}});
  reads++;
  return Response.json({data:[original,updated?local:{...local,state:'offline',installId:null,localIssue:'launcher_missing'}],
   meta:{schemaVersion:1,bridgeVersion:updated?'0.4.59':'0.4.31',capabilities:[]}});
 };
 try{
  await assert.rejects(f.p.syncHermesSessions(),{code:'local_bridge_outdated',status:409,message:/完全退出思源/});
  assert.equal(reads,1);
  assert.equal(f.p.unavailableService(original,true).code,'service_unavailable');
  const report=await f.p.autoConnectDesktop({url:f.p.bridgeUrl,token:'',detect:false},()=>true,()=>{});
  assert.equal(reads,2);assert.equal(report.saveOutcome,'not-requested');
  assert.equal(report.hermesReady,false);assert.deepEqual(f.data.get('settings'),before);
  updated=true;
  assert.equal(await f.p.syncHermesSessions(),true);assert.equal(reads,3);
 }finally{globalThis.fetch=previous;f.close();}
});
