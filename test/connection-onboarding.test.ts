import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {SettingsDialog} from '../src/work/settings-dialog.ts';
import {BridgeInspectionError} from '../src/work/connection-settings.ts';
import {fixture,tick} from './shared-ui-fixture.ts';
const checkedAt='2026-10-22T12:34:56.000Z';
const studio={id:'fictional-studio',kind:'studio',state:'ready',profile:'private-profile',installId:null,displayName:'private-title'};
const result=(extra:any={})=>({url:'http://127.0.0.1:8782',message:'fictional-token private-path',bridgeAuthenticated:true,hermesReady:true,connections:[studio],selectedConnectionId:studio.id,saveOutcome:'not-requested',evidence:{checkedAt,code:'ok',reads:[{attempt:1,step:'health',httpStatus:200},{attempt:1,step:'connections',httpStatus:200}],companion:{schemaVersion:1,bridgeVersion:'0.3.9',capabilities:['hermes-connection-inspection-v1','private-title'],private:'fictional-token'}},...extra});
function ui(options:any={}){
 const dom=new JSDOM('<body><button id="source">设置</button></body>'),doc=dom.window.document;let requests=0,writes=0,copied='';
 Object.defineProperty(dom.window.navigator,'clipboard',{configurable:true,value:{writeText:async(text:string)=>{copied=text;}}});
 const actions={bridgeUrl:()=> 'http://127.0.0.1:8782',bridgeStatus:()=>'',save:async()=>{writes++;},pluginVersion:()=> '0.3.9',confirmedKind:()=>null,connections:()=>[],inspectBridge:async()=>{requests++;return result();},...options};
 const view=new SettingsDialog(doc,actions);doc.querySelector<HTMLButtonElement>('#source')!.focus();view.open(doc.querySelector('#source')!,'hermes');
 const click=(action:string)=>{const button=doc.querySelector<HTMLButtonElement>(`[data-settings-action="${action}"]`);assert.ok(button,`action ${action}`);button.click();};
 return {dom,doc,view,click,requests:()=>requests,writes:()=>writes,copied:()=>copied,close:()=>{view.dispose();dom.window.close();}};
}
test('single connection card allows Hermes without Work or EKKO; later returns focus and writes nothing',async()=>{
 const f=ui();try{
  assert.equal(f.doc.querySelectorAll('[data-connection-card]').length,1);
  assert.equal(f.doc.querySelectorAll('[data-connection-step]').length,1);
  const pairing=f.doc.querySelector<HTMLDetailsElement>('[data-connection-step="pairing"]')!;assert.equal(pairing.open,true);
  assert.doesNotMatch(f.doc.querySelector('[data-settings-pane="hermes"]')!.textContent||'',/先整理 Work/);
  assert.match(f.doc.querySelector('[data-hermes-results-label]')!.textContent||'',/尚未检测/);
  await f.click('detect-bridge');await tick();assert.equal(pairing.open,false);pairing.open=true;assert.ok(f.doc.querySelector('[data-setting="bridgeToken"]'));
  f.click('later');assert.equal(f.doc.querySelector('.sac-settings-overlay'),null);assert.equal(f.doc.activeElement?.id,'source');assert.equal(f.writes(),0);
 }finally{f.close();}
});
// Removing an auxiliary fold, or moving a required control/status into it, must break this contract.
function shownOutsideFold(element:Element):boolean{
 for(let node:Element|null=element;node;node=node.parentElement){
  if(node.hasAttribute('hidden'))return false;
  if(node.parentElement?.matches('details:not([open])')&&node.tagName!=='SUMMARY')return false;
 }
 return true;
}
test('maintenance and diagnostics start folded while candidate and confirmation stay visible after inspection',()=>{
 const f=ui({lastInspection:()=>result()});try{
  for(const kind of ['maintenance','diagnostics']){
   const help=f.doc.querySelector<HTMLDetailsElement>(`details[data-settings-help="${kind}"]`);
   assert.ok(help,`${kind} has a native labeled fold`);assert.equal(help.open,false);assert.ok(help.querySelector('summary')!.textContent!.trim());
  }
  for(const selector of ['[data-settings-action="detect-bridge"]','[data-setting="hermesConnection"]','[data-bridge-status]','[data-settings-action="confirm-bridge"]'])assert.equal(shownOutsideFold(f.doc.querySelector(selector)!),true,selector);
  for(const selector of ['[data-hermes-results]','[data-hermes-results-label]','[data-last-check]','[data-settings-action="view-diagnostic"]'])assert.equal(shownOutsideFold(f.doc.querySelector(selector)!),false,selector);
  assert.equal(shownOutsideFold(f.doc.querySelector('[data-companion-info]')!),false);
 }finally{f.close();}
});
test('opening auxiliary help preserves candidates and evidence, and keyboard exit remains reachable',async()=>{
 const f=ui();try{
  const token=f.doc.querySelector<HTMLInputElement>('[data-setting="bridgeToken"]')!;token.value='fictional-unsaved-token';
  const select=f.doc.querySelector<HTMLSelectElement>('[data-setting="hermesConnection"]')!,candidate=select.value,label=f.doc.querySelector('[data-hermes-results-label]')!.textContent;
  const helpers=[...f.doc.querySelectorAll<HTMLDetailsElement>('[data-settings-help]')];assert.equal(helpers.length,2);
  for(const help of helpers){help.querySelector<HTMLElement>('summary')!.click();assert.equal(help.open,true);help.querySelector<HTMLElement>('summary')!.click();assert.equal(help.open,false);}
  await tick();assert.equal(f.requests(),0);assert.equal(f.writes(),0);assert.equal(token.value,'fictional-unsaved-token');assert.equal(select.value,candidate);assert.equal(f.doc.querySelector('[data-hermes-results-label]')!.textContent,label);
  const later=f.doc.querySelector<HTMLButtonElement>('[data-settings-action="later"]')!,close=f.doc.querySelector<HTMLButtonElement>('[data-settings-action="close"]')!;
  later.focus();later.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));assert.equal(f.doc.activeElement,close);
  close.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true}));assert.equal(f.doc.activeElement,later);
 }finally{f.close();}
});
test('failed inspections and unknown saves remain outside auxiliary help and EKKO expiry remains visible',async()=>{
 for(const options of [
  {inspectBridge:async()=>{throw new BridgeInspectionError({checkedAt,code:'health_unreachable',reads:[],companion:null});}},
  {connectBridge:async()=>{throw Object.assign(Error('fictional-private'),{saveOutcome:'unknown'});}}
 ]){
  const f=ui(options);try{f.click('connectBridge' in options?'confirm-bridge':'detect-bridge');await tick();
   for(const selector of ['[data-bridge-status]','[data-settings-error]'])assert.equal(shownOutsideFold(f.doc.querySelector(selector)!),true,selector);
   const help=f.doc.querySelector<HTMLDetailsElement>('[data-settings-help="diagnostics"]');assert.ok(help);assert.equal(help.open,false);
  }finally{f.close();}
 }
 const f=ui({checkEkko:async()=>({id:'fictional',deviceId:'fictional',accountUserId:7,accountName:'虚构账户',state:'auth_failed',authorization:{source:'app-login-record',expiresAt:1}})});
 try{f.click('ekko');await tick();assert.equal(shownOutsideFold(f.doc.querySelector('[data-ekko-status]')!),true);assert.equal(shownOutsideFold(f.doc.querySelector('[data-ekko-authorization]')!),true);}finally{f.close();}
});
test('preview and copy use exactly the same whitelist with no requests or writes',async()=>{
 const f=ui();try{f.click('detect-bridge');await tick();const before=f.requests();f.click('view-diagnostic');const preview=f.doc.querySelector('[data-diagnostic-preview]')!.textContent!;const report=JSON.parse(preview);
  assert.equal(report.pluginVersion,'0.3.9');assert.equal(report.checkedAt,checkedAt);assert.equal(report.freshness,'current');assert.deepEqual(report.services,[{kind:'studio',state:'ready'}]);assert.deepEqual(report.companion.capabilities,['hermes-connection-inspection-v1']);
  assert.doesNotMatch(preview,/fictional-token|private-profile|private-title|private-path/);assert.doesNotMatch(f.doc.querySelector('[data-settings-pane="hermes"]')!.textContent||'',/fictional-token|private-profile|private-title|private-path/);
  f.click('copy-diagnostic');await tick();assert.equal(f.copied(),preview);assert.equal(f.requests(),before);assert.equal(f.writes(),0);
 }finally{f.close();}
});
for(const meta of [null,{schemaVersion:1,bridgeVersion:'fictional-token',capabilities:[]},{schemaVersion:1,bridgeVersion:'1.2.3\n',capabilities:[]},{schemaVersion:1,bridgeVersion:'1.2.3+'+'a'.repeat(59),capabilities:[]},{schemaVersion:1,bridgeVersion:'1.2.3',capabilities:['x'.repeat(65)]},{schemaVersion:1,bridgeVersion:'1.2.3',capabilities:Array(17).fill('unknown')},{schemaVersion:2,bridgeVersion:'1.2.3',capabilities:[]}])test(`unrecognized companion ${JSON.stringify(meta)} preserves reading and drops display/diagnostic metadata`,async()=>{
 const r=result();r.evidence.companion=meta as any;const f=ui({inspectBridge:async()=>r});try{f.click('detect-bridge');await tick();assert.match(f.doc.querySelector('[data-companion-info]')!.textContent||'',/配套未提供可识别的能力信息/);f.click('view-diagnostic');const p=JSON.parse(f.doc.querySelector('[data-diagnostic-preview]')!.textContent!);assert.equal(p.companion,null);assert.equal(p.completed,true);assert.equal(p.services[0].state,'ready');assert.doesNotMatch(f.doc.querySelector('[data-settings-pane="hermes"]')!.textContent||'',/fictional-token|强制升级/);}finally{f.close();}
});
test('previous inspection keeps its actual time when reopened or candidates change; missing history stays unknown',async()=>{
 const previous=result();const f=ui({lastInspection:()=>previous});try{
  assert.match(f.doc.querySelector('[data-hermes-results-label]')!.textContent||'',/上次检测/);assert.match(f.doc.querySelector('[data-hermes-results-label]')!.textContent||'',new RegExp(checkedAt));f.click('view-diagnostic');assert.equal(JSON.parse(f.doc.querySelector('[data-diagnostic-preview]')!.textContent!).freshness,'previous');
  f.click('detect-bridge');await tick();const token=f.doc.querySelector<HTMLInputElement>('[data-setting="bridgeToken"]')!;token.value='fictional-draft';token.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));assert.match(f.doc.querySelector('[data-hermes-results-label]')!.textContent||'',/上次检测/);
  f.view.close();f.view.open(f.doc.querySelector('#source')!,'hermes');assert.doesNotMatch(f.doc.querySelector('[data-hermes-results-label]')!.textContent||'',/本次/);
 }finally{f.close();}
 const unknown=ui();try{unknown.click('view-diagnostic');const p=JSON.parse(unknown.doc.querySelector('[data-diagnostic-preview]')!.textContent!);assert.equal(p.checkedAt,null);assert.equal(p.freshness,'unconfirmed');}finally{unknown.close();}
});
test('inspection error keeps safe HTTP evidence and unknown services; other errors never expose raw messages',async()=>{
 for(const error of [new BridgeInspectionError({checkedAt,code:'health_unreachable',reads:[{attempt:1,step:'health',httpStatus:null}],companion:null}),Error('fictional-token private-path private-title')]){
  const f=ui({lastInspection:()=>result(),inspectBridge:async()=>{throw error;}});try{f.click('detect-bridge');await tick();assert.equal(f.doc.querySelector('[data-settings-error]')!.hasAttribute('hidden'),false);f.click('view-diagnostic');const text=f.doc.querySelector('[data-diagnostic-preview]')!.textContent!,p=JSON.parse(text);assert.deepEqual(p.services,[]);assert.equal(p.checkedAt,error instanceof BridgeInspectionError?checkedAt:null);assert.equal(p.code,error instanceof BridgeInspectionError?'health_unreachable':null);assert.doesNotMatch(text+f.doc.querySelector('[data-settings-error]')!.textContent,/fictional-token|private-path|private-title/);}finally{f.close();}
 }
});
test('failed clipboard offers manual selection and preserves inspection',async()=>{
 const f=ui();try{Object.defineProperty(f.dom.window.navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('fictional-token');}}});f.click('detect-bridge');await tick();f.click('view-diagnostic');const preview=f.doc.querySelector<HTMLElement>('[data-diagnostic-preview]')!,before=preview.textContent,label=f.doc.querySelector('[data-hermes-results-label]')!.textContent;f.click('copy-diagnostic');await tick();assert.match(f.doc.querySelector('[data-diagnostic-status]')!.textContent||'',/手动选择.*复制/);assert.equal(preview.textContent,before);assert.equal(f.doc.querySelector('[data-hermes-results-label]')!.textContent,label);assert.ok(preview.tabIndex>=0);}finally{f.close();}
});
for(const state of ['connected','auth_failed','expired'])test(`EKKO ${state} explains recorded expiry without treating it as live authentication`,async()=>{
 const now=Date.now(),expiresAt=Math.floor(now/1000)+(state==='expired'?-1:3*86400);
 const f=ui({checkEkko:async()=>({id:'fictional-account',deviceId:'fictional-device',accountUserId:7,accountName:'虚构账户',state:state==='connected'?'connected':'auth_failed',authorization:{source:'app-login-record',expiresAt}})});try{f.click('ekko');await tick();const status=f.doc.querySelector('[data-ekko-status]')!.textContent!,record=f.doc.querySelector('[data-ekko-authorization]')!.textContent!;assert.match(record,/签发记录/);assert.match(record,/核对时间/);if(state==='expired'){assert.match(status,/已过期，本次未验证服务认证/);assert.doesNotMatch(status,/已核对连接/);}else if(state==='auth_failed'){assert.match(status,/拒绝|暂不可用/);assert.doesNotMatch(status,/已核对连接/);}else assert.match(record,/七天|7 天/);assert.match(record,/不代表实时认证/);}finally{f.close();}
});
test('connect-first settings open on real controls without a maintenance or expiry prompt',async()=>{
 const f=ui({checkEkko:async()=>null});try{
  assert.equal(f.doc.querySelector('[data-settings-action^="help-"],[data-connection-help]'),null);
  assert.equal(shownOutsideFold(f.doc.querySelector('[data-setting="bridgeToken"]')!),true);
  assert.equal(shownOutsideFold(f.doc.querySelector('[data-settings-action="change-bridge"]')!),false);
  assert.equal(f.requests(),0);assert.equal(f.writes(),0);
  f.click('ekko');await tick();
  assert.equal(shownOutsideFold(f.doc.querySelector('[data-settings-action="pair-ekko"]')!),true);
  assert.equal(shownOutsideFold(f.doc.querySelector('[data-ekko-authorization]')!),false);
 }finally{f.close();}
});
test('actual plugin supplies manifest version and remembers read-only inspection as previous on reopen',async()=>{
 const f=await fixture({confirmed:false}),fetchBefore=globalThis.fetch;try{let requests=0,writes=0;globalThis.fetch=async u=>{requests++;return Response.json(String(u).endsWith('/health')?{ok:true,service:'siyuan-ai-collab-bridge'}:{data:[studio],meta:result().evidence.companion});};f.p.workHost.listNotebooks=async()=>[];const save=f.p.saveData.bind(f.p);f.p.saveData=async(k:string,v:any)=>{writes++;return save(k,v);};f.p.openSettings(f.root,'hermes');f.doc.querySelector<HTMLButtonElement>('[data-settings-action="detect-bridge"]')!.click();await tick();f.p.settingsDialog.close();f.p.openSettings(f.root,'hermes');assert.match(f.doc.querySelector('[data-hermes-results-label]')!.textContent||'',/上次检测/);let copied='';Object.defineProperty(f.dom.window.navigator,'clipboard',{value:{writeText:async(value:string)=>{copied=value;}}});f.doc.querySelector<HTMLButtonElement>('[data-settings-action="view-diagnostic"]')!.click();const text=f.doc.querySelector('[data-diagnostic-preview]')!.textContent!,p=JSON.parse(text);assert.equal(p.pluginVersion,JSON.parse(readFileSync(new URL('../plugin.json',import.meta.url),'utf8')).version);assert.equal(p.freshness,'previous');assert.ok(p.checkedAt);f.doc.querySelector<HTMLButtonElement>('[data-settings-action="copy-diagnostic"]')!.click();await tick();assert.equal(copied,text);assert.doesNotMatch(text,/fictional-token|private-profile|private-title|private-path/);assert.equal(requests,2);assert.equal(writes,0);}finally{globalThis.fetch=fetchBefore;f.close();}
});
test('write-unknown errors clear prior service evidence and expose only fixed save outcome',async()=>{
 const f=ui({lastInspection:()=>result(),connectBridge:async()=>{throw Object.assign(Error('fictional-token private-path'),{saveOutcome:'unknown'});}});try{f.click('confirm-bridge');await tick();f.click('view-diagnostic');const text=f.doc.querySelector('[data-diagnostic-preview]')!.textContent!,p=JSON.parse(text);assert.equal(p.saveOutcome,'unknown');assert.equal(p.checkedAt,null);assert.equal(p.bridgeAuthenticated,null);assert.equal(p.completed,false);assert.deepEqual(p.services,[]);assert.match(f.doc.querySelector('[data-bridge-status]')!.textContent||'',/保存结果未知/);assert.doesNotMatch(text+f.doc.querySelector('[data-settings-error]')!.textContent,/fictional-token|private-path/);}finally{f.close();}
});
test('fresh opening does not imply an attempted save or uncertain write',()=>{
 const f=ui();try{assert.match(f.doc.querySelector('[data-bridge-status]')!.textContent||'',/尚未检测/);assert.doesNotMatch(f.doc.querySelector('[data-bridge-status]')!.textContent||'',/保存结果未知/);}finally{f.close();}
});
test('preview versions and capabilities are safe even when plugin and companion report hostile strings',async()=>{
 for(const pluginVersion of ['fictional-token','0.3.9\n','0.3.9\u2028']){
  const f=ui({pluginVersion:()=>pluginVersion});try{f.click('detect-bridge');await tick();f.click('view-diagnostic');const text=f.doc.querySelector('[data-diagnostic-preview]')!.textContent!;assert.equal(JSON.parse(text).pluginVersion,null);f.click('copy-diagnostic');await tick();assert.equal(f.copied(),text);assert.doesNotMatch(text,/fictional-token|private-profile|private-title|private-path/);}finally{f.close();}
 }
});

function settingsAction(f:Awaited<ReturnType<typeof fixture>>,action:string){f.doc.querySelector<HTMLButtonElement>(`[data-settings-action="${action}"]`)!.click();}
function settingsDiagnostic(f:Awaited<ReturnType<typeof fixture>>){settingsAction(f,'view-diagnostic');return JSON.parse(f.doc.querySelector('[data-diagnostic-preview]')!.textContent!);}
function assertUnknownWrite(f:Awaited<ReturnType<typeof fixture>>,hasNewRead=false){
 const diagnostic=settingsDiagnostic(f);
 assert.match(f.doc.querySelector('[data-bridge-status]')!.textContent||'',/保存结果未知.*不要重复提交/);
 assert.equal(diagnostic.saveOutcome,'unknown');
 if(!hasNewRead){assert.equal(diagnostic.checkedAt,null);assert.equal(diagnostic.bridgeAuthenticated,null);assert.deepEqual(diagnostic.services,[]);assert.equal(f.doc.querySelector('[data-hermes-results]')!.children.length,0);}
 assert.doesNotMatch(f.doc.querySelector('[data-bridge-status]')!.textContent||'',/fictional-disk-result-unknown/);
 return diagnostic;
}
for(const failure of ['write-throws','readback-throws'] as const)test(`actual ${failure} remains unknown after reopen and read-only checks until explicit verified confirmation`,async()=>{
 const f=await fixture(),fetchBefore=globalThis.fetch;
 try{
  let requests=0,writes=0,failed=false;const views=structuredClone(f.p.connectionViews),formal=structuredClone(await f.p.loadData('work-formal-v2')),save=f.p.saveData.bind(f.p),load=f.p.loadData.bind(f.p);
  globalThis.fetch=async url=>{requests++;return Response.json(String(url).endsWith('/health')?{ok:true,service:'siyuan-ai-collab-bridge'}:{data:views});};f.p.workHost.listNotebooks=async()=>[];
  f.p.openSettings(f.root,'hermes');settingsAction(f,'detect-bridge');await tick();
  f.p.saveData=async(key:string,value:any)=>{if(key==='settings')writes++;await save(key,value);if(key==='settings'&&failure==='write-throws'&&!failed){failed=true;throw Error('fictional-disk-result-unknown');}};
  f.p.loadData=async(key:string)=>{if(key==='settings'&&failure==='readback-throws'&&writes&&!failed){failed=true;throw Error('fictional-disk-result-unknown');}return load(key);};
  const settings=structuredClone(await load('settings'));settingsAction(f,'confirm-bridge');await tick();
  assert.equal(writes,1);assert.deepEqual(await load('settings'),settings,'write stays committed and is never rolled back');assertUnknownWrite(f);assert.deepEqual(f.p.connectionViews,views);assert.equal(f.input.value,'原 Chat 草稿');
  const beforeReopen=requests;f.p.settingsDialog.close();f.p.openSettings(f.root,'hermes');await tick();assertUnknownWrite(f);assert.equal(requests,beforeReopen);assert.equal(writes,1,'reopening never retries');
  settingsAction(f,'detect-bridge');await tick();const read=assertUnknownWrite(f,true);assert.equal(read.services.length,1);assert.ok(read.checkedAt);assert.equal(writes,1,'new read-only evidence cannot resolve an unknown write');
  f.p.settingsDialog.close();f.p.openSettings(f.root,'hermes');await tick();assertUnknownWrite(f,true);
  settingsAction(f,'confirm-bridge');await tick();const confirmed=settingsDiagnostic(f);assert.equal(writes,2);assert.equal(confirmed.saveOutcome,'saved');assert.ok(confirmed.checkedAt);assert.doesNotMatch(f.doc.querySelector('[data-bridge-status]')!.textContent||'',/保存结果未知/);
  f.p.settingsDialog.close();f.p.openSettings(f.root,'hermes');await tick();assert.equal(settingsDiagnostic(f).saveOutcome,'saved');assert.deepEqual(await load('work-formal-v2'),formal);assert.equal(f.input.value,'原 Chat 草稿');
 }finally{globalThis.fetch=fetchBefore;f.close();}
});
for(const invalidation of ['page','candidate'] as const)test(`actual unknown write survives ${invalidation} invalidation without current-page evidence`,async()=>{
 const f=await fixture(),fetchBefore=globalThis.fetch;let release!:()=>void;
 try{
  let entered!:()=>void;const started=new Promise<void>(resolve=>entered=resolve),wait=new Promise<void>(resolve=>release=resolve),views=structuredClone(f.p.connectionViews),save=f.p.saveData.bind(f.p);let writes=0;
  globalThis.fetch=async url=>Response.json(String(url).endsWith('/health')?{ok:true,service:'siyuan-ai-collab-bridge'}:{data:views});f.p.workHost.listNotebooks=async()=>[];
  f.p.saveData=async(key:string,value:any)=>{if(key==='settings'){writes++;await save(key,value);entered();await wait;throw Error('fictional-disk-result-unknown');}return save(key,value);};
  f.p.openSettings(f.root,'hermes');settingsAction(f,'confirm-bridge');await started;
  if(invalidation==='candidate'){const input=f.doc.querySelector<HTMLInputElement>('[data-setting="bridgeToken"]')!;input.value='fictional-new-candidate';input.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));}else{f.p.settingsDialog.dispose();f.p.openSettings(f.root,'hermes');}
  release();await tick();f.p.settingsDialog.dispose();f.p.openSettings(f.root,'hermes');await tick();assertUnknownWrite(f);assert.equal(writes,1);assert.deepEqual(f.p.connectionViews,views);assert.equal(f.input.value,'原 Chat 草稿');
 }finally{release?.();globalThis.fetch=fetchBefore;f.close();}
});
for(const invalidation of ['page','candidate'] as const)test(`actual late ${invalidation} inspection cannot replace a newer verified saved report`,async()=>{
 const f=await fixture(),fetchBefore=globalThis.fetch;let release!:()=>void;
 try{
  let entered!:()=>void;const started=new Promise<void>(resolve=>entered=resolve),wait=new Promise<void>(resolve=>release=resolve),views=structuredClone(f.p.connectionViews);let delayed=true;
  globalThis.fetch=async url=>{if(String(url).endsWith('/health')&&delayed){delayed=false;entered();await wait;}return Response.json(String(url).endsWith('/health')?{ok:true,service:'siyuan-ai-collab-bridge'}:{data:views});};f.p.workHost.listNotebooks=async()=>[];
  f.p.openSettings(f.root,'hermes');settingsAction(f,'detect-bridge');await started;
  if(invalidation==='candidate'){const input=f.doc.querySelector<HTMLInputElement>('[data-setting="bridgeToken"]')!;input.value='fictional-later-candidate';input.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));}
  f.p.settingsDialog.dispose();f.p.openSettings(f.root,'hermes');settingsAction(f,'confirm-bridge');await tick();const before=settingsDiagnostic(f);assert.equal(before.saveOutcome,'saved');
  release();await tick();f.p.settingsDialog.close();f.p.openSettings(f.root,'hermes');const after=settingsDiagnostic(f);assert.equal(after.saveOutcome,'saved');assert.equal(after.checkedAt,before.checkedAt);assert.equal(after.freshness,'previous');assert.equal(after.services.length,1);assert.doesNotMatch(f.doc.querySelector('[data-bridge-status]')!.textContent||'',/保存结果未知/);
 }finally{release?.();globalThis.fetch=fetchBefore;f.close();}
});
test('late unknown from an old committed scope restore cannot overwrite a newer verified confirmation',async()=>{
 const f=await fixture(),fetchBefore=globalThis.fetch;let release!:()=>void;
 try{
  let entered!:()=>void;const started=new Promise<void>(resolve=>entered=resolve),wait=new Promise<void>(resolve=>release=resolve),list=f.p.workStore.listChats.bind(f.p.workStore),views=structuredClone(f.p.connectionViews);let delayed=true;
  f.p.workStore.listChats=async(id:string)=>{if(delayed){delayed=false;entered();await wait;}return list(id);};
  globalThis.fetch=async url=>Response.json(String(url).endsWith('/health')?{ok:true,service:'siyuan-ai-collab-bridge'}:{data:views});f.p.workHost.listNotebooks=async()=>[];
  f.p.openSettings(f.root,'hermes');f.doc.querySelector<HTMLInputElement>('[data-setting="bridgeToken"]')!.value='fictional-committed-private-scope';settingsAction(f,'confirm-bridge');await started;
  assert.equal((await f.p.loadData('settings')).bridgeToken,'fictional-committed-private-scope');f.p.settingsDialog.dispose();f.p.openSettings(f.root,'hermes');settingsAction(f,'confirm-bridge');await tick();const before=settingsDiagnostic(f);assert.equal(before.saveOutcome,'saved');
  release();await tick();f.p.settingsDialog.close();f.p.openSettings(f.root,'hermes');const after=settingsDiagnostic(f);assert.equal(after.saveOutcome,'saved');assert.equal(after.checkedAt,before.checkedAt);assert.doesNotMatch(f.doc.querySelector('[data-bridge-status]')!.textContent||'',/保存结果未知/);
 }finally{release?.();globalThis.fetch=fetchBefore;f.close();}
});
test('a newer blocked check cannot erase the older pending write when it later becomes unknown',async()=>{
 const f=await fixture(),fetchBefore=globalThis.fetch;let release!:()=>void;
 try{
  let entered!:()=>void;const started=new Promise<void>(resolve=>entered=resolve),wait=new Promise<void>(resolve=>release=resolve),save=f.p.saveData.bind(f.p),views=structuredClone(f.p.connectionViews);let writes=0;
  globalThis.fetch=async url=>Response.json(String(url).endsWith('/health')?{ok:true,service:'siyuan-ai-collab-bridge'}:{data:views});f.p.workHost.listNotebooks=async()=>[];
  f.p.saveData=async(key:string,value:any)=>{await save(key,value);if(key==='settings'){writes++;entered();await wait;throw Error('fictional-disk-result-unknown');}};
  f.p.openSettings(f.root,'hermes');settingsAction(f,'confirm-bridge');await started;f.p.settingsDialog.dispose();f.p.openSettings(f.root,'hermes');settingsAction(f,'detect-bridge');await tick();assert.equal(f.p.settingsDialog.isBusy,false);
  release();await tick();f.p.settingsDialog.close();f.p.openSettings(f.root,'hermes');await tick();assertUnknownWrite(f);assert.equal(writes,1);assert.deepEqual(f.p.connectionViews,views);
 }finally{release?.();globalThis.fetch=fetchBefore;f.close();}
});

const serve={id:'fictional-serve',kind:'serve',state:'ready',profile:'private-serve-profile',installId:'fictional-install',displayName:'private-serve-title'};
const card=(f:ReturnType<typeof ui>)=>f.doc.querySelector<HTMLElement>('[data-connection-card]')!;
const primaryActions=(f:ReturnType<typeof ui>)=>[...card(f).querySelectorAll<HTMLButtonElement>('button.sac-settings-primary')].filter(shownOutsideFold).map(button=>button.textContent);
test('connect-first Studio retry works before choosing a target, and only confirmation saves it',async()=>{
 let recovered=false,savedId='',checks=0,saves=0;
 const denied={...studio,state:'auth_failed'};
 const f=ui({pairingPresent:()=>true,currentConnection:()=>savedId,inspectBridge:async()=>{
  checks++;return recovered?result():result({connections:[{...serve,state:'auth_missing'},denied],selectedConnectionId:undefined,hermesReady:false});
 },connectBridge:async(input:any)=>{saves++;savedId=input.connectionId;return result({saveOutcome:'saved'});}});
 try{
  f.click('detect-bridge');await tick();
  const step=card(f).querySelector<HTMLElement>('[data-connection-next]')!;
  assert.ok(step);assert.equal(shownOutsideFold(step),true);assert.match(step.textContent||'',/Studio.*应用连接/);
  assert.doesNotMatch(step.textContent||'',/过期|到期|配对凭证|查看.*说明/);
  assert.deepEqual(primaryActions(f),['重新检查']);assert.equal(shownOutsideFold(f.doc.querySelector('[data-setting="bridgeToken"]')!),false);
  for(const selector of ['[data-setting="hermesConnection"]','[data-settings-action="confirm-bridge"]'])assert.equal(shownOutsideFold(card(f).querySelector(selector)!),false,selector);
  recovered=true;f.click('detect-bridge');await tick();
  assert.deepEqual(primaryActions(f),['使用此连接']);assert.equal(shownOutsideFold(step),false);assert.equal(saves,0);
  f.click('confirm-bridge');await tick();
  assert.equal(saves,1);assert.equal(checks,2);assert.equal(savedId,studio.id);
  assert.match(card(f).querySelector('[data-bridge-status]')!.textContent||'',/已连接.*会话读取正常/);
  assert.deepEqual(primaryActions(f),['检查连接']);
 }finally{f.close();}
});
test('connect-first pairing retry shows the masked field, then a service choice without a maintenance detour',async()=>{
 let checks=0;
 const f=ui({pairingPresent:()=>true,inspectBridge:async(input:any)=>{
  checks++;return input.token?result():result({bridgeAuthenticated:false,connections:undefined,evidence:{...result().evidence,code:'pairing_rejected'}});
 }});
 try{
  f.click('detect-bridge');await tick();
  const field=f.doc.querySelector<HTMLInputElement>('[data-setting="bridgeToken"]')!;
  assert.ok(shownOutsideFold(field));assert.equal(field.type,'password');assert.deepEqual(primaryActions(f),['重新检查']);
  field.value='synthetic-replacement';field.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  f.click('detect-bridge');await tick();assert.equal(checks,2);assert.equal(f.writes(),0);
  assert.deepEqual(primaryActions(f),['使用此连接']);assert.equal(shownOutsideFold(field),false);
 }finally{f.close();}
});
test('connect-first setup names the packaged commands for the current platform',()=>{
 const f=ui();try{
  for(const [agent,prepare,start] of [['Windows NT 10.0','prepare-bridge.cmd','start-bridge.cmd'],['Linux','node scripts/pair.mjs','node scripts/bridge-supervisor.mjs']]){
   f.view.close();Object.defineProperty(f.dom.window.navigator,'userAgent',{value:agent,configurable:true});
   f.view.open(f.doc.querySelector('#source')!,'hermes');
   const step=card(f).querySelector<HTMLElement>('[data-pairing-instruction]')!;
   assert.ok(shownOutsideFold(step));assert.ok(step.textContent?.includes(prepare));assert.ok(step.textContent?.includes(start));
  }
  assert.equal(f.requests(),0);assert.equal(f.writes(),0);
 }finally{f.close();}
});
test('saved Studio reading remains the main result while unused Serve lacks authorization',async()=>{
 const previous=result({connections:[{...serve,state:'auth_missing'},studio]});
 const f=ui({pairingPresent:()=>true,currentConnection:()=>studio.id,confirmedKind:()=> 'studio',lastInspection:()=>previous,inspectBridge:async()=>previous});try{
  assert.ok(card(f));assert.match(card(f).textContent||'',/当前连接：Hermes Studio/);assert.match(card(f).textContent||'',/上次.*会话读取正常/);
  assert.doesNotMatch(card(f).textContent||'',/缺少服务授权|private-|fictional-token|fictional-serve/);
  assert.equal(shownOutsideFold(f.doc.querySelector('[data-setting="hermesConnection"]')!),false);
  assert.equal(shownOutsideFold(f.doc.querySelector('[data-setting="bridgeToken"]')!),false);
  assert.equal(shownOutsideFold(f.doc.querySelector('[data-settings-action="confirm-bridge"]')!),false);
  assert.match(f.doc.querySelector('[data-hermes-results]')!.textContent||'',/缺少服务授权/);
  f.click('detect-bridge');await tick();assert.match(card(f).textContent||'',/已连接.*会话读取正常/);assert.match(f.doc.querySelector('[data-last-check]')!.textContent||'',new RegExp(checkedAt));assert.equal(f.writes(),0);
 }finally{f.close();}
});
test('cached saved reading without a timestamp never claims a current online connection',()=>{
 const f=ui({pairingPresent:()=>true,currentConnection:()=>studio.id,connections:()=>[studio]});try{assert.ok(card(f));assert.match(card(f).textContent||'',/上次.*会话读取正常/);assert.match(f.doc.querySelector('[data-last-check]')!.textContent||'',/时间未知|尚未检查/);assert.doesNotMatch(card(f).textContent||'',/已连接/);}finally{f.close();}
});
test('paired but unchecked setup hides credentials; first use shows preparation without an unknown write',()=>{
 for(const paired of [false,true]){const f=ui({pairingPresent:()=>paired});try{
  assert.ok(card(f));assert.match(card(f).textContent||'',/尚未连接|尚未检测/);assert.equal(shownOutsideFold(f.doc.querySelector('[data-setting="bridgeToken"]')!),!paired);
  assert.equal(f.doc.querySelector('[data-settings-action="detect-bridge"]')!.textContent,'检查本机 Hermes');assert.doesNotMatch(card(f).textContent||'',/保存结果未知/);
 }finally{f.close();}}
});
test('pairing rejection expands only pairing preparation while service denial keeps pairing hidden',async()=>{
 for(const code of ['pairing_rejected','health_unreachable','ok']){
  const failure=result({bridgeAuthenticated:code==='ok',hermesReady:false,connections:code==='ok'?[{...studio,state:'auth_failed'}]:undefined,evidence:{...result().evidence,code}});
  const f=ui({pairingPresent:()=>true,currentConnection:()=>studio.id,confirmedKind:()=> 'studio',inspectBridge:async()=>failure});try{
   f.click('detect-bridge');await tick();assert.ok(card(f));const status=card(f).textContent||'';
   assert.equal(shownOutsideFold(f.doc.querySelector('[data-setting="bridgeToken"]')!),code==='pairing_rejected');
   if(code==='ok'){assert.match(status,/拒绝了授权/);assert.match(status,/Studio.*应用连接/);assert.doesNotMatch(status,/重新配对|维护说明/);}
   if(code==='health_unreachable'){assert.match(status,/本机连接组件未响应/);assert.match(status,/start-bridge\.cmd|bridge-supervisor\.mjs/);}
   if(code==='pairing_rejected')assert.match(status,/配对凭据被拒绝/);
  }finally{f.close();}
 }
});
test('changing candidate keeps the exact saved target and exposes short choices and an explicit commit',async()=>{
 const previous=result({connections:[serve,studio]});const f=ui({pairingPresent:()=>true,currentConnection:()=>studio.id,lastInspection:()=>previous});try{
  f.click('change-bridge');const select=f.doc.querySelector<HTMLSelectElement>('[data-setting="hermesConnection"]')!;assert.equal(f.doc.activeElement,select);assert.equal(shownOutsideFold(select),true);
  select.value=serve.id;select.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  assert.match(card(f).querySelector('[data-current-service]')!.textContent||'',/Hermes Studio/);assert.doesNotMatch(card(f).querySelector('[data-current-service]')!.textContent||'',/Hermes 服务/);
  assert.equal(shownOutsideFold(f.doc.querySelector('[data-settings-action="confirm-bridge"]')!),true);
  assert.equal(f.doc.querySelector('[data-settings-action="confirm-bridge"]')!.textContent,'使用此连接');
  assert.doesNotMatch(select.textContent||'',/已通过认证|请配置|原选择.*请核对/);assert.equal(f.requests(),0);assert.equal(f.writes(),0);
  const maintenance=f.doc.querySelector<HTMLDetailsElement>('[data-settings-help="maintenance"]')!;assert.equal(maintenance.open,false);
 }finally{f.close();}
});
test('missing saved target and multiple unconfirmed targets never impersonate an arbitrary ready service',async()=>{
 for(const saved of ['', 'fictional-missing']){
  const r=result({connections:[serve,studio],requiresSelection:true,selectedConnectionId:undefined});const f=ui({pairingPresent:()=>true,currentConnection:()=>saved,inspectBridge:async()=>r});try{
   f.click('detect-bridge');await tick();assert.ok(card(f));assert.doesNotMatch(card(f).querySelector('[data-bridge-status]')!.textContent||'',/已连接/);
   assert.match(card(f).textContent||'',saved?/当前连接未找到/:/尚未连接/);assert.equal(shownOutsideFold(f.doc.querySelector('[data-setting="hermesConnection"]')!),true);
   assert.equal(shownOutsideFold(f.doc.querySelector('[data-settings-action="confirm-bridge"]')!),false);
  }finally{f.close();}
 }
});
test('partial Studio reading and missing sharing capability preserve current readiness with a short notice',async()=>{
 const r=result({connections:[{...studio,readWarning:'studio_sessions_unresolved'}]});const f=ui({pairingPresent:()=>true,currentConnection:()=>studio.id,inspectBridge:async()=>r});try{
  f.click('detect-bridge');await tick();assert.ok(card(f));assert.match(card(f).textContent||'',/已连接.*会话读取正常/);assert.match(card(f).textContent||'',/部分会话.*不可关联/);
  assert.doesNotMatch(card(f).textContent||'',/hermes-shared-session|0\.3\.9|HTTP|强制升级/);assert.match(f.doc.querySelector('[data-companion-info]')!.textContent||'',/多文档共享.*更新/);
 }finally{f.close();}
});
test('unknown write stays the main warning after successful reads and a candidate change',async()=>{
 const f=ui({pairingPresent:()=>true,currentConnection:()=>studio.id,lastSaveOutcome:()=> 'unknown',lastInspection:()=>result()});try{
  assert.ok(card(f));assert.match(card(f).querySelector('[data-bridge-status]')!.textContent||'',/保存结果未知.*不要重复提交/);
  f.click('detect-bridge');await tick();f.click('change-bridge');assert.match(card(f).querySelector('[data-bridge-status]')!.textContent||'',/保存结果未知.*不要重复提交/);assert.equal(f.writes(),0);
 }finally{f.close();}
});
test('single card close and reopen returns focus, clears draft credentials and resets folded maintenance',()=>{
 const f=ui({pairingPresent:()=>true,currentConnection:()=>studio.id,lastInspection:()=>result()});try{
  f.click('change-bridge');const maintenance=f.doc.querySelector<HTMLDetailsElement>('[data-settings-help="maintenance"]')!;maintenance.open=true;
  const field=f.doc.querySelector<HTMLInputElement>('[data-setting="bridgeToken"]')!;field.value='fictional-draft-secret';
  f.doc.querySelector<HTMLElement>('[data-settings-action="close"]')!.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  assert.equal(f.doc.activeElement?.id,'source');assert.equal(f.doc.querySelector('[data-connection-card]'),null);
  f.view.open(f.doc.querySelector('#source')!,'hermes');assert.ok(card(f));assert.equal(f.doc.querySelector<HTMLDetailsElement>('[data-settings-help="maintenance"]')!.open,false);assert.equal(f.doc.querySelector<HTMLInputElement>('[data-setting="bridgeToken"]')!.value,'');assert.equal(shownOutsideFold(f.doc.querySelector('[data-setting="hermesConnection"]')!),false);assert.equal(f.writes(),0);
 }finally{f.close();}
});

test('actual plugin distinguishes stored pairing from startup preference without echoing credentials',async()=>{
 for(const paired of [true,false]){const f=await fixture({confirmed:false});try{
  if(!paired)f.p.bridgeToken='';f.p.workHost.listNotebooks=async()=>[];let writes=0;f.p.saveData=async()=>{writes++;};
  f.p.openSettings(f.root,'hermes');await tick();const card=f.doc.querySelector('[data-connection-card]')!;assert.ok(card);
  assert.equal(shownOutsideFold(card.querySelector('[data-current-service]')!),false);assert.match(card.querySelector('[data-bridge-status]')!.textContent||'',/尚未连接/);assert.doesNotMatch(card.querySelector('[data-bridge-status]')!.textContent||'',/已连接/);
  const input=f.doc.querySelector<HTMLInputElement>('[data-setting="bridgeToken"]')!;assert.equal(shownOutsideFold(input),!paired);assert.equal(input.value,'');assert.doesNotMatch(f.doc.body.innerHTML,/fictional-token/);assert.equal(f.input.value,'原 Chat 草稿');assert.equal(writes,0);
 }finally{f.p.settingsDialog?.dispose();f.close();}}
});
test('a different candidate address cannot rename or verify the saved service',async()=>{
 const different=result({url:'http://127.0.0.1:8789',connections:[{...studio,id:serve.id}]});
 const f=ui({pairingPresent:()=>true,currentConnection:()=>serve.id,confirmedKind:()=> 'serve',connections:()=>[serve],inspectBridge:async()=>different});try{
  f.click('change-bridge');const url=f.doc.querySelector<HTMLInputElement>('[data-setting="baseUrl"]')!;url.value=different.url;url.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));f.click('check-bridge');await tick();
  assert.equal(card(f).querySelector('[data-current-service]')!.textContent,'当前连接：Hermes 服务');assert.doesNotMatch(card(f).querySelector('[data-bridge-status]')!.textContent||'',/已连接/);assert.match(card(f).textContent||'',/候选地址/);assert.equal(f.writes(),0);
 }finally{f.close();}
});
test('short service options retain offline meaning and keep full fixed advice in maintenance',()=>{
 const f=ui({connections:()=>[{...serve,state:'offline'},studio]});try{
  const select=f.doc.querySelector<HTMLSelectElement>('[data-setting="hermesConnection"]')!;assert.match(select.options[1].textContent||'',/Hermes 服务.*未连接/);assert.doesNotMatch(select.textContent||'',/可能未运行|请启动后|核验|已通过认证/);assert.match(f.doc.querySelector('[data-hermes-results]')!.textContent||'',/可能未运行或不可达，请启动后重试/);
 }finally{f.close();}
});

test('explicit legacy destination stays selectable for original single-document associations',async()=>{
 for(const state of ['ready','configured']){
  const legacy={...studio,id:'fictional-legacy',kind:'legacy-api',state},r=result({connections:[legacy],selectedConnectionId:undefined,hermesReady:false});
  const f=ui({pairingPresent:()=>true,inspectBridge:async()=>r});try{
   f.click('detect-bridge');await tick();const select=f.doc.querySelector<HTMLSelectElement>('[data-setting="hermesConnection"]')!;select.value=legacy.id;select.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
   assert.equal(shownOutsideFold(f.doc.querySelector('[data-settings-action="confirm-bridge"]')!),true);assert.match(card(f).querySelector('[data-candidate-status]')!.textContent||'',/仅可关联旧会话|只可关联旧会话/);assert.doesNotMatch(card(f).querySelector('[data-bridge-status]')!.textContent||'',/已连接/);
  }finally{f.close();}
 }
});

test('maintenance only opens the card confirmation; checking stays read-only and only Use writes',async()=>{
 let writes=0,checks=0;
 const f=ui({pairingPresent:()=>true,lastInspection:()=>result(),inspectBridge:async()=>{checks++;return result();},connectBridge:async()=>{writes++;return result({saveOutcome:'saved'});}});try{
  f.doc.querySelector<HTMLDetailsElement>('[data-settings-help="maintenance"]')!.open=true;
  const entry=f.doc.querySelector<HTMLButtonElement>('[data-settings-action="prepare-bridge"],[data-settings-action="save"]')!;assert.ok(entry);entry.click();await tick();
  assert.equal(writes,0,'maintenance must not commit before Use this connection');assert.equal(checks,0);assert.equal(f.doc.querySelector('[data-settings-action="save"]'),null);
  const confirm=f.doc.querySelector<HTMLButtonElement>('[data-settings-action="confirm-bridge"]')!;assert.equal(confirm.textContent,'使用此连接');assert.equal(shownOutsideFold(confirm),true);assert.equal(f.doc.activeElement,confirm);
  f.click('check-bridge');await tick();assert.equal(checks,1);assert.equal(writes,0);f.click('confirm-bridge');await tick();assert.equal(writes,1);
 }finally{f.close();}
});
test('authenticated inspection with no selectable service offers truthful Bridge-only confirmation in the card',async()=>{
 for(const views of [[],[{...studio,state:'offline'}]]){
  const written:any[]=[];
  const inspected=result({connections:views,selectedConnectionId:undefined,hermesReady:false});
  const f=ui({pairingPresent:()=>true,currentConnection:()=> 'fictional-original-target',inspectBridge:async()=>inspected,connectBridge:async(input:any)=>{written.push(input);return {...inspected,saveOutcome:'bridge-only'};}});try{
   f.click('detect-bridge');await tick();const confirm=f.doc.querySelector<HTMLButtonElement>('[data-settings-action="confirm-bridge"]')!;
   assert.equal(shownOutsideFold(confirm),false);f.doc.querySelector<HTMLDetailsElement>('[data-settings-help="maintenance"]')!.open=true;f.click('prepare-bridge');
   assert.equal(shownOutsideFold(f.doc.querySelector('[data-setting="hermesConnection"]')!),false);
   assert.equal(shownOutsideFold(confirm),true);assert.equal(confirm.textContent,'仅保存 Bridge 配对');assert.match(f.doc.querySelector('[data-candidate-status]')!.textContent||'',/保留.*目标/);assert.equal(written.length,0);
   confirm.click();await tick();assert.equal(written.length,1);assert.equal(written[0].bridgeOnly,true);assert.doesNotMatch(f.doc.querySelector('[data-bridge-status]')!.textContent||'',/已连接/);
  }finally{f.close();}
 }
});
test('maintenance cannot offer Bridge-only confirmation without authenticated reading or instead of choosing ready services',async()=>{
 for(const inspected of [null,result({bridgeAuthenticated:false,connections:undefined,evidence:{...result().evidence,code:'pairing_rejected'}}),result({connections:[serve,studio],selectedConnectionId:undefined,requiresSelection:true})]){
  const f=ui({pairingPresent:()=>true,lastInspection:()=>inspected});try{
   const entry=f.doc.querySelector<HTMLButtonElement>('[data-settings-action="prepare-bridge"]');assert.ok(entry);entry.click();
   const confirm=f.doc.querySelector<HTMLButtonElement>('[data-settings-action="confirm-bridge"]')!;assert.equal(shownOutsideFold(confirm),false);assert.equal(f.writes(),0);assert.equal(f.requests(),0);
   if(!inspected)assert.match(f.doc.querySelector('[data-candidate-status]')!.textContent||'',/检查连接/);
  }finally{f.close();}
 }
});

const unusedDefault=[
 {id:'serve-local',kind:'serve',state:'auth_missing',profile:'default',installId:null,displayName:'private-title'},
 {id:'studio-default',kind:'studio',state:'auth_missing',profile:'default',installId:null,displayName:'private-title'},
 {id:'legacy-api',kind:'legacy-api',state:'auth_missing',profile:'default',installId:null,displayName:'private-title'}
];
const missingLauncher={...unusedDefault[0],id:'hermes-local',kind:'serve' as const,state:'offline',localIssue:'launcher_missing' as const};
const localCheck=(connections:unknown[],bridgeVersion='0.4.31')=>result({
  connections,selectedConnectionId:undefined,hermesReady:false,
  evidence:{...result().evidence,companion:{schemaVersion:1,bridgeVersion,capabilities:['hermes-shared-session-v1']}}
});
test('only older official builds missing the local launcher suggest restarting the desktop Bridge',async()=>{
 const {outdatedLocalBridge}=await import('../src/work/connection-settings.ts');
 for(const [version,current,expected] of [
  ['0.4.31','0.4.59',true],['0.3.99','0.4.52',true],['0.4.52','0.4.58',false],['0.4.52','0.4.100',true],
  ['0.4.31','0.4.51',false],['0.4.59','0.4.59',false],['0.4.58','0.4.59',true],
  [null,'0.4.59',false],['0.4.31-draft','0.4.59',false],['0.4.31','unknown',false],['0.4.59','0.5.0',false]
 ] as const)assert.equal(outdatedLocalBridge([missingLauncher],version,current),expected);
 for(const override of [{id:'serve-local'},{state:'ready'},{state:'auth_failed'},{localIssue:'package_alias_missing' as const},{kind:'studio' as const}]){
   assert.equal(outdatedLocalBridge([{...missingLauncher,...override}],'0.4.31','0.4.59'),false);
 }
});
test('outdated Bridge instructions take precedence over unselected credentials and preserve exact diagnostic evidence',async()=>{
 let bridge='0.4.31';
 const f=ui({pluginVersion:()=> '0.4.58',pairingPresent:()=>true,autoConnectBridge:async()=>{throw Error('unexpected write');},
   inspectBridge:async()=>localCheck([...unusedDefault,missingLauncher],bridge)});
 try{
  f.click('detect-bridge');await tick();
  const status=f.doc.querySelector('[data-bridge-status]')!,next=f.doc.querySelector<HTMLElement>('[data-connection-next]')!;
  assert.match(status.textContent!,/旧版|版本较旧/);
  assert.ok(shownOutsideFold(next));assert.match(next.textContent!,/托盘.*退出思源.*自动连接/);
  const results=f.doc.querySelector('[data-hermes-results]')!;
  assert.equal(results.children.length,2);
  assert.match(results.firstElementChild!.textContent!,/本机 Hermes.*命令行.*托盘/);
  assert.match(results.lastElementChild!.textContent!,/可选.*无需/);
  assert.doesNotMatch(results.textContent!,/缺少服务授权|private-title|应用执行别名/);
  const details=f.doc.querySelector('[data-settings-help="diagnostics"]')!.textContent!;
  assert.match(details,/0\.4\.58/);assert.match(details,/0\.4\.31/);
  assert.equal(details.split(checkedAt).length,2);
  assert.deepEqual(primaryActions(f),['重新检查']);
  f.click('view-diagnostic');
  const summary=JSON.parse(f.doc.querySelector('[data-diagnostic-preview]')!.textContent!);
  assert.deepEqual(summary.services.map((s:any)=>s.state),['auth_missing','auth_missing','auth_missing','offline']);
  assert.equal(summary.localIssue,'launcher_missing');
  bridge='0.4.58';f.click('detect-bridge');await tick();
  assert.match(status.textContent!,/命令行/);assert.doesNotMatch(results.textContent!,/托盘|点击「自动连接」|点「自动连接」/);
  assert.equal(f.writes(),0);
 }finally{f.close();}
});
test('an explicit service, custom profile or rejected authorization remains visible alongside local failure',async()=>{
 for(const selected of ['studio-default','custom-serve','']){
  const connections=[{...unusedDefault[0],profile:'personal'}, {...unusedDefault[1],state:selected?'auth_missing':'auth_failed'},
   {...unusedDefault[0],id:'custom-serve'},unusedDefault[2],missingLauncher];
  const f=ui({pluginVersion:()=> '0.4.58',currentConnection:()=>selected,autoConnectBridge:async()=>{},
   inspectBridge:async()=>localCheck(connections)});
  try{
   f.click('detect-bridge');await tick();
   const results=f.doc.querySelector('[data-hermes-results]')!,status=f.doc.querySelector('[data-bridge-status]')!;
   assert.equal(results.children.length,selected==='custom-serve'?4:5);
   assert.equal(results.textContent!.match(/缺少服务授权/g)?.length,selected==='studio-default'?3:2);
   assert.match(status.textContent!,selected?/缺少服务授权/:/拒绝/);
   assert.match(results.textContent!,/托盘/);
   assert.doesNotMatch(results.textContent!,/private-title|custom-serve|personal/);
  }finally{f.close();}
 }
});

test('a working selected Studio is unaffected when the unused local launcher is missing on an older Bridge',async()=>{
 const selected={...unusedDefault[1],state:'ready'};
 const f=ui({pluginVersion:()=> '0.4.59',currentConnection:()=>selected.id,autoConnectBridge:async()=>{},
   inspectBridge:async()=>localCheck([unusedDefault[0],selected,unusedDefault[2],missingLauncher],'0.4.58')});
 try{
  f.click('detect-bridge');await tick();
  assert.match(f.doc.querySelector('[data-bridge-status]')!.textContent!,/已连接/);
  assert.doesNotMatch(f.doc.querySelector('[data-settings-pane="hermes"]')!.textContent!,/退出思源|缺少服务授权凭证/);
  assert.match(f.doc.querySelector('[data-hermes-results]')!.textContent!,/当前服务不受影响/);
 }finally{f.close();}
});

test('the untouched Serve preference keeps its authorization status while showing how to recover the local launcher',async()=>{
 const f=ui({pluginVersion:()=> '0.4.59',currentConnection:()=> 'serve-local',autoConnectBridge:async()=>{},
   inspectBridge:async()=>localCheck([...unusedDefault,missingLauncher])});
 try{
  f.click('detect-bridge');await tick();
  assert.match(f.doc.querySelector('[data-bridge-status]')!.textContent!,/版本较旧/);
  assert.match(f.doc.querySelector('[data-current-service]')!.textContent!,/缺少服务授权.*保留/);
  assert.match(f.doc.querySelector('[data-connection-next]')!.textContent!,/退出思源/);
  assert.equal(f.writes(),0);
 }finally{f.close();}
});

test('private recovery keeps the original authorization failure distinct from evidence of an older launcher',async()=>{
 for(const [reason,version,old] of [['launcher_missing','0.4.31',true],['launcher_missing','0.4.59',false],['authorization','0.4.31',false]] as const){
  const previous=localCheck([],version);
  const f=ui({pluginVersion:()=> '0.4.59',currentConnection:()=> 'serve-local',autoConnectBridge:async()=>{},
   lastInspection:()=>({...previous,bridgeAuthenticated:false,saveOutcome:'failed',connections:undefined,
    evidence:{...previous.evidence,code:'recovery_offline',localIssue:reason}})});
  try{
   const status=f.doc.querySelector('[data-bridge-status]')!.textContent!;
   assert.match(status,old?/版本较旧/:reason==='authorization'?/未允许本机访问/:/未找到.*命令行/);
   assert.equal(f.doc.querySelector('[data-connection-next]')!.textContent!.includes('退出思源'),old);
   assert.equal(f.doc.querySelector('[data-settings-help="diagnostics"]')!.textContent!.includes('退出思源'),old);
   assert.equal(f.doc.querySelector('[data-hermes-results]')!.children.length,0);
   f.click('view-diagnostic');
   const summary=JSON.parse(f.doc.querySelector('[data-diagnostic-preview]')!.textContent!);
   assert.equal(summary.bridgeAuthenticated,false);assert.equal(summary.localIssue,reason);
   assert.deepEqual(summary.services,[]);assert.equal(f.writes(),0);
  }finally{f.close();}
 }
});

test('已配对的旧组件缺失入口时只突出切换操作，编辑地址后不再提供切换',async()=>{
 let choice='';
 const f=ui({pluginVersion:()=> '0.4.61',pairingPresent:()=>true,componentChoice:()=> 'bundled',
  currentConnection:()=> 'serve-local',inspectBridge:async()=>localCheck([...unusedDefault,missingLauncher]),
  autoConnectBridge:async(input:any)=>{choice=input.component;return localCheck([...unusedDefault,missingLauncher]);}});
 try{
  f.click('detect-bridge');await tick();
  assert.deepEqual(primaryActions(f),['修复连接']);
  assert.match(f.doc.querySelector('[data-connection-next]')!.textContent!,/原.*保留|保留.*原/);
  assert.doesNotMatch(f.doc.querySelector('[data-hermes-results]')!.textContent!,/退出思源/);
  assert.equal(choice,'');
  f.click('switch-component');await tick();
  assert.equal(choice,'bundled');
  const field=f.doc.querySelector<HTMLInputElement>('[data-setting="baseUrl"]')!;
  field.value='http://127.0.0.1:8900';field.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  assert.equal(shownOutsideFold(f.doc.querySelector('[data-settings-action="switch-component"]')!),false);
 }finally{f.close();}
});
