import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {fixture,link,W,tick} from './shared-ui-fixture.ts';
const source={connectionId:'serve-local',kind:'serve' as const,profile:'default',storedSessionId:'same-remote',installId:'fictional-install'};
const data=(patch:any={})=>({schemaVersion:1,source,revision:'a'.repeat(64),state:'ready',current:{modelKey:'a',model:'A',provider:'P',reasoningEffort:'high',reasoningEffortWire:null,modelDefault:false,reasoningDefault:false},models:[{key:'a',model:'A',provider:'P',label:'<img src=x>',reasoningEfforts:['low','high']},{key:'b',model:'B',provider:'P',label:'B',reasoningEfforts:['low']}],canSetModel:true,canSetReasoning:true,reasoningMode:'native',reasoningOptions:['','low','high'],...patch});
const gate=()=>{let release!:(v:any)=>void;const promise=new Promise<any>(r=>release=r);return {promise,release};};
const context=(key='a')=>({key,visible:true,target:{bridgeUrl:'http://127.0.0.1:8782',capabilityToken:'synthetic',documentRootId:W,route:{kind:'v2' as const,chatId:key},source},notice:''});
async function component(){const m=await import('../src/session-model-controls.ts').catch(()=>null);assert.ok(m,'native session controls must exist');return m!;}
async function panel(){const m=await component(),dom=new JSDOM('<body><div id="host"></div><textarea>draft</textarea></body>');let value=data(),writes:any[]=[],busy=false,blocked=false;let readGate:ReturnType<typeof gate>|undefined,writeGate:ReturnType<typeof gate>|undefined;const host=dom.window.document.querySelector<HTMLElement>('#host')!;const p=new m.SessionModelControls(host,{read:async()=>{await readGate?.promise;return value;},update:async(_target:any,revision:string,change:any)=>{writes.push({revision,change});return await writeGate?.promise??value;},blocked:()=>blocked,onBusy:(v:boolean)=>busy=v,onSaved:()=>{}});return {p,dom,host,writes,get busy(){return busy;},set value(v:any){value=v;},set blocked(v:boolean){blocked=v;},set readGate(v:any){readGate=v;},set writeGate(v:any){writeGate=v;},close(){p.dispose();dom.window.close();}};}
const select=(host:HTMLElement,name:string)=>host.querySelector<HTMLSelectElement>(`[data-model-${name}]`)!;
function choose(host:HTMLElement,name:string,value:string){const el=select(host,name);el.value=value;el.dispatchEvent(new el.ownerDocument.defaultView!.Event('change',{bubbles:true}));}
test('component renders safe native choices, verified model reset and requested/wire distinction',async()=>{const f=await panel();try{f.p.setContext(context());await tick();assert.equal(f.host.querySelector('img'),null);assert.match(f.host.textContent!,/<img src=x>/);assert.equal(select(f.host,'reasoning').value,'high');f.value=data({revision:'b'.repeat(64),current:{...data().current,modelKey:'b',model:'B',reasoningEffort:'low'}});choose(f.host,'model','b');await tick();assert.equal(f.writes.length,1);assert.equal(select(f.host,'reasoning').value,'low');assert.match(f.host.textContent!,/已保存/);f.value=data({reasoningMode:'requested',current:{...data().current,reasoningEffort:'ultra',reasoningEffortWire:'high'},reasoningOptions:['','high','ultra']});await f.p.refresh();assert.match(f.host.textContent!,/请求等级/);assert.match(f.host.textContent!,/high/);assert.match(f.host.textContent!,/服务默认/);}finally{f.close();}});
test('component readonly unknown/default is explicit and unsupported controls alone disable',async()=>{const f=await panel();try{f.value=data({current:{...data().current,modelKey:null,model:'Stored',reasoningEffort:null},canSetModel:false,reasoningMode:'unavailable',canSetReasoning:false,reasoningOptions:null,state:'unsupported'});f.p.setContext(context());await tick();assert.match(select(f.host,'model').textContent!,/Stored/);assert.match(select(f.host,'reasoning').textContent!,/未知/);assert.equal(select(f.host,'model').disabled,true);assert.equal(f.host.querySelector<HTMLButtonElement>('[data-model-refresh]')!.disabled,false);f.value=data({canSetModel:false});await f.p.refresh();assert.equal(select(f.host,'model').disabled,true);assert.equal(select(f.host,'reasoning').disabled,false);}finally{f.close();}});
test('save locks and blocked generation preserve editable draft and require explicit refresh after uncertainty',async()=>{const f=await panel();try{f.p.setContext(context());await tick();f.blocked=true;f.p.updateLocks();assert.equal(select(f.host,'model').disabled,true);f.blocked=false;f.p.updateLocks();const g=gate();f.writeGate=g;choose(f.host,'model','b');assert.equal(f.busy,true);assert.equal(select(f.host,'reasoning').disabled,true);assert.equal(f.dom.window.document.querySelector('textarea')!.disabled,false);g.release(Promise.reject(Object.assign(Error('SECRET'),{code:'model_settings_write_unknown'})));await tick();assert.equal(f.busy,false);assert.match(f.host.textContent!,/结果.*确认/);assert.doesNotMatch(f.host.textContent!,/SECRET/);choose(f.host,'reasoning','low');await tick();assert.equal(f.writes.length,1);await f.p.refresh();assert.equal(select(f.host,'reasoning').disabled,false);}finally{f.close();}});
test('late reads and changes cannot cross thread or disposed controls',async()=>{const f=await panel();try{const old=gate();f.readGate=old;f.p.setContext(context('old'));f.readGate=undefined;f.value=data({current:{...data().current,model:'New',modelKey:null}});f.p.setContext(context('new'));await tick();old.release(data());await tick();assert.match(select(f.host,'model').textContent!,/New/);const g=gate();f.writeGate=g;choose(f.host,'model','b');f.p.setContext({...context('third'),visible:false,target:null});g.release(data());await tick();assert.equal(f.host.hidden,true);f.p.dispose();assert.equal(f.busy,false);}finally{f.close();}});
async function rootFixture(){const f=await fixture();const original=fetch,calls:any[]=[];let registryMode='valid',registryId='studio-original',state=data(),writeError=false,readGate:ReturnType<typeof gate>|undefined,writeGate:ReturnType<typeof gate>|undefined;globalThis.fetch=async(raw,init={})=>{const u=new URL(String(raw));calls.push({url:u,method:init.method||'GET',body:init.body,signal:init.signal,headers:init.headers});if(u.pathname==='/connections')return Response.json({data:registryMode==='ambiguous'?[{id:registryId,kind:'studio',profile:'default'},{id:'another-studio',kind:'studio',profile:'default'}]:[{id:registryId,kind:'studio',profile:'default',installId:null,state:'ready'}],meta:{schemaVersion:1,bridgeVersion:null,capabilities:registryMode==='missing'?[]:['hermes-session-model-settings-v1']}});if(!u.pathname.endsWith('/model-settings'))throw Error('unexpected synthetic request');if(init.method==='POST'){await writeGate?.promise;if(writeError)throw Error('synthetic write result unknown');const c=JSON.parse(String(init.body)).change;state=data({source:state.source,revision:'b'.repeat(64),current:{...state.current,modelKey:c.kind==='model'?c.value:state.current.modelKey,reasoningEffort:'low'}});}else await readGate?.promise;return Response.json({settings:state});};f.p.connectionOk=true;f.p.companionEvidence={url:f.p.bridgeUrl,token:f.p.bridgeToken,metadata:{schemaVersion:1,bridgeVersion:null,capabilities:['hermes-session-model-settings-v1']}};const a=link('model-a');await f.p.workStore.linkChat(a);f.p.threads=[f.p.threadFromLink(a)];f.p.activeThreadId=a.chatId;f.p.activateDraft();await tick();return {...f,calls,get registryMode(){return registryMode;},set registryMode(value:string){registryMode=value;},get registryId(){return registryId;},set registryId(value:string){registryId=value;},get state(){return state;},set state(v:any){state=v;},get writeError(){return writeError;},set writeError(value:boolean){writeError=value;},get readGate(){return readGate;},set readGate(v:any){readGate=v;},get writeGate(){return writeGate;},set writeGate(v:any){writeGate=v;},close(){f.close();globalThis.fetch=original;}};}
test('actual Main mounts two active controls, refreshes same source after save and preserves composer cursor/draft',async()=>{const f=await rootFixture();try{const area=f.root.querySelector<HTMLElement>('[data-model-settings]');assert.ok(area,'root controls must be mounted');const second=f.doc.createElement('div');f.doc.body.append(second);f.p.render(second);await tick();f.input.value='保留草稿与选区';f.input.focus();f.input.setSelectionRange(2,5);const before=f.calls.length;choose(f.root,'model','b');await tick();await tick();assert.equal(f.calls.filter(c=>c.method==='POST').length,1);assert.ok(f.calls.length>=before+2,'other active control requires authoritative read');assert.equal(select(second,'reasoning').value,'low');assert.equal(f.root.querySelector('[data-composer] textarea'),f.input);assert.equal(f.input.value,'保留草稿与选区');assert.equal(f.input.selectionStart,2);assert.equal(f.input.selectionEnd,5);}finally{f.close();}});
test('actual Main settings save blocks normal send, generation/pending disable changes and EKKO hides section',async()=>{const f=await rootFixture();try{const g=gate();f.writeGate=g;choose(f.root,'model','b');assert.equal(f.p.chatBusy(),true);f.input.value='不能抢先发送';await f.p.send(f.root);assert.equal(f.calls.some(c=>c.url.pathname.includes('stream')),false);g.release(null);await tick();f.p.setGenerating(f.root,true);assert.equal(select(f.root,'model').disabled,true);f.p.setGenerating(f.root,false);f.p.activeDraft.pending={kind:'unknown',message:'待核对'};f.p.renderStatus(f.root);assert.equal(select(f.root,'model').disabled,true);f.root.querySelector<HTMLElement>('.hwb-chat')!.dataset.surface='ekko';f.p.renderThreads(f.root);assert.equal(f.root.querySelector<HTMLElement>('[data-model-settings]')!.hidden,true);}finally{f.close();}});
test('actual Main local new thread performs zero remote create/settings operations and legacy-api never guesses Studio',async()=>{const f=await rootFixture();try{f.calls.length=0;f.p.threads[0]={...f.p.threads[0],state:'pending',storedSessionId:undefined,hermesSessionId:undefined};f.p.activateDraft();await tick();assert.equal(f.calls.length,0);assert.match(f.root.querySelector('[data-model-settings]')!.textContent!,/服务默认/);f.p.threads[0]={...f.p.threads[0],adapter:'legacy-api',state:'ready',storedSessionId:'same-remote'};f.p.activateDraft();await tick();assert.equal(f.calls.length,0);}finally{f.close();}});
test('actual Main legacy reads original Bridge evidence and rejects mismatched response source after navigation',async()=>{const f=await rootFixture();try{f.calls.length=0;const original='http://127.0.0.1:8899';f.p.threads[0]={...f.p.threads[0],adapter:'studio',profile:'default',installId:undefined,connectionId:original,legacyBridgeUrl:original};f.state=data({source:{connectionId:'studio-original',kind:'studio',profile:'default',storedSessionId:'same-remote',installId:null}});f.p.activateDraft();await tick();await tick();assert.deepEqual(f.calls.map(c=>c.url.origin),[original,original]);assert.equal(f.calls[0].url.pathname,'/connections');assert.equal(f.calls[1].url.pathname,'/sessions/same-remote/model-settings');assert.equal(f.p.bridgeUrl,'http://127.0.0.1:8782');const g=gate();f.readGate=g;f.p.modelControls.get(f.root).refresh();await tick();f.setDocument('20261008120001-bbbbbbb');f.state=data({current:{...data().current,model:'LATE',modelKey:null}});g.release(null);await tick();assert.doesNotMatch(f.root.querySelector('[data-model-settings]')!.textContent!,/LATE/);}finally{f.close();}});
for(const code of ['confirmation_required','deferred','revision_conflict','timeout','write_unknown','readback_failed','source_mismatch'])test('component '+code+' keeps fixed feedback and allows no second write before explicit read',async()=>{const f=await panel();try{f.p.setContext(context());await tick();const g=gate();f.writeGate=g;choose(f.host,'model','b');g.release(Promise.reject(Object.assign(Error('SECRET http://private.invalid'),{code:'model_settings_'+code})));await tick();assert.equal(f.writes.length,1);assert.doesNotMatch(f.host.textContent!,/SECRET|private\.invalid/);assert.equal(select(f.host,'model').disabled,true);choose(f.host,'reasoning','low');await tick();assert.equal(f.writes.length,1);await f.p.refresh();assert.equal(select(f.host,'model').disabled,false);}finally{f.close();}});
test('actual Main capability evidence is bound to exact URL/token and does not infer version',async()=>{const f=await rootFixture();try{for(const patch of [{token:'changed'},{url:'http://127.0.0.1:8898'},{metadata:{schemaVersion:1,bridgeVersion:'99.0.0',capabilities:[]}}]){f.p.companionEvidence={url:f.p.bridgeUrl,token:f.p.bridgeToken,metadata:{schemaVersion:1,bridgeVersion:null,capabilities:['hermes-session-model-settings-v1']},...patch};f.calls.length=0;f.p.renderConnection(f.root);await tick();assert.equal(f.calls.length,0);assert.match(f.root.querySelector('[data-model-settings]')!.textContent!,/升级配套/);assert.equal(f.input.disabled,false);}}finally{f.close();}});
test('actual Main revisiting same remote in another document refreshes authority and retains separate drafts/context',async()=>{const f=await rootFixture();try{const secondDoc='20261008120001-bbbbbbb',a=f.p.threads[0],b={...f.p.threadFromLink({...link('doc-b'),workId:W,documentRootId:secondDoc}),documentRootId:secondDoc};f.p.loadThreadMessages=async()=>{};f.input.value='文档A草稿';f.input.dispatchEvent(new f.dom.window.Event('input'));const firstDraft=f.p.activeDraft;firstDraft.context={mode:'selection'};f.setDocument(secondDoc);f.p.threads=[b];f.p.activeThreadId=b.id;f.p.activateDraft();await tick();assert.equal(f.input.value,'');f.input.value='文档B草稿';f.input.dispatchEvent(new f.dom.window.Event('input'));const other=f.p.activeDraft;const reads=f.calls.length;f.setDocument(W);f.p.threads=[a];f.p.activeThreadId=a.id;f.p.activateDraft();await tick();assert.ok(f.calls.length>reads);assert.equal(f.input.value,'文档A草稿');assert.equal(f.p.activeDraft,firstDraft);assert.equal(other.text,'文档B草稿');assert.deepEqual(firstDraft.context,{mode:'selection'});}finally{f.close();}});
test('actual Main late read on profile/connection change is ignored and disposed saves preserve an explicit-refresh barrier',async()=>{const f=await rootFixture();try{const g=gate();f.readGate=g;const reading=f.p.modelControls.get(f.root).refresh();await tick();f.p.threads[0].profile='changed';f.p.renderConnection(f.root);g.release(null);await reading;assert.doesNotMatch(f.root.querySelector('[data-model-settings]')!.textContent!,/已保存/);f.readGate=undefined;f.p.threads[0].profile='default';f.p.renderConnection(f.root);await tick();const write=gate();f.writeGate=write;choose(f.root,'model','b');await tick();f.p.disposeChatView(f.root);write.release(null);await tick();f.p.render(f.root);await tick();assert.equal(select(f.root,'model').disabled,true,'a remounted view must not clear uncertain write with an automatic read');assert.match(f.root.querySelector('[data-model-settings]')!.textContent!,/尚未确认|只读刷新/);f.root.querySelector<HTMLButtonElement>('[data-model-refresh]')!.click();await tick();assert.equal(select(f.root,'model').disabled,false);}finally{f.close();}});
test('component does not claim saved when returned current value disagrees with the selection',async()=>{const f=await panel();try{f.p.setContext(context());await tick();choose(f.host,'model','b');await tick();assert.equal(f.writes.length,1);assert.doesNotMatch(f.host.textContent!,/已保存/);assert.match(f.host.textContent!,/无法确认|尚未确认/);assert.equal(select(f.host,'model').disabled,true);}finally{f.close();}});
test('component has explicit unknown current values before the first remote read completes',async()=>{const f=await panel();try{const g=gate();f.readGate=g;f.p.setContext(context());assert.match(select(f.host,'model').textContent!,/未知/);assert.match(select(f.host,'reasoning').textContent!,/未知/);g.release(null);await tick();}finally{f.close();}});
test('new controls keep their own hidden rule under the host section reset and expose native accessible selectors',async()=>{const f=await rootFixture();try{const {CSS}=await import('../src/styles.ts');const style=f.doc.createElement('style');style.textContent='section{display:block}'+CSS;f.doc.head.append(style);const section=f.root.querySelector<HTMLElement>('[data-model-settings]')!;assert.equal(select(f.root,'model').getAttribute('aria-label'),'会话模型');assert.equal(select(f.root,'reasoning').getAttribute('aria-label'),'会话思考等级');const model=select(f.root,'model');model.focus();model.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));assert.equal(f.doc.activeElement,model);assert.equal(f.calls.filter(c=>c.method==='POST').length,0,'keyboard focus alone does not change settings');f.root.querySelector<HTMLElement>('.hwb-chat')!.dataset.surface='ekko';f.p.renderConnection(f.root);assert.equal(f.dom.window.getComputedStyle(section).display,'none');assert.match(CSS,/\.hwb-chat \.sac-model-settings\[hidden\]\{display:none\}/);assert.ok(CSS.includes('.sac-reference-chips[hidden]{display:none}'));assert.ok(CSS.includes('.sac-thinking-indicator[hidden]{display:none}'));}finally{f.close();}});
for(const order of ['during','before'] as const)test('I1 actual Main shared unknown barrier rejects an explicit GET started '+order+' POST',async()=>{
 const f=await rootFixture();const staleRead=gate(),write=gate();let reading:Promise<void>|undefined;
 try{
  const second=f.doc.createElement('div');f.doc.body.append(second);f.p.render(second);await tick();
  const a=f.p.modelControls.get(f.root),b=f.p.modelControls.get(second);
  if(order==='before'){f.readGate=staleRead;reading=b.refresh();await tick();}
  f.writeGate=write;f.writeError=true;choose(f.root,'model','b');await tick();assert.equal(f.calls.filter(c=>c.method==='POST').length,1);
  if(order==='during'){reading=b.refresh();await reading;assert.equal(f.p.unverifiedModelSettings.size,1,'a GET during the POST cannot retire its barrier');}
  write.release(null);await tick();if(order==='before'){staleRead.release(null);await reading;}f.readGate=undefined;
  assert.equal(select(f.root,'model').disabled,true);assert.equal(select(second,'model').disabled,true);assert.equal(f.p.unverifiedModelSettings.size,1);
  choose(second,'model','b');await tick();assert.equal(f.calls.filter(c=>c.method==='POST').length,1,'the other view cannot submit another mutation');
  f.p.disposeChatView(f.root);f.p.render(f.root);await tick();assert.equal(select(f.root,'model').disabled,true,'automatic remount GET must preserve unknown');
  await b.refresh();assert.equal(f.p.unverifiedModelSettings.size,0);assert.equal(select(second,'model').disabled,false);
  await f.p.modelControls.get(f.root).refresh();assert.equal(select(f.root,'model').disabled,false);
 }finally{staleRead.release(null);write.release(null);await reading;f.close();}
});
test('I1 actual Main write generations isolate other remote sources and verified saves refresh their active views',async()=>{
 const f=await rootFixture();try{
  const second=f.doc.createElement('div');f.doc.body.append(second);f.p.render(second);await tick();
  f.writeError=true;choose(f.root,'model','b');await tick();assert.equal(f.p.unverifiedModelSettings.size,1);const original=f.p.threads[0];
  const other={...original,id:'other-source',storedSessionId:'different-remote',hermesSessionId:'different-remote'};f.p.threads=[original,other];f.p.activeThreadId=other.id;f.state=data({source:{...source,storedSessionId:'different-remote'}});f.p.activateDraft();await tick();
  assert.equal(select(second,'model').disabled,false);await f.p.modelControls.get(second).refresh();assert.equal(f.p.unverifiedModelSettings.size,1,'another identity cannot acknowledge the original write');
  f.writeError=false;const reads=f.calls.filter(c=>c.method==='GET').length;choose(second,'model','b');await tick();await tick();assert.equal(select(f.root,'reasoning').value,'low');assert.ok(f.calls.filter(c=>c.method==='GET').length>reads);assert.equal(f.p.unverifiedModelSettings.size,1,'verified save affects only its own identity');
  f.p.activeThreadId=original.id;f.state=data();f.p.activateDraft();await tick();assert.equal(select(f.root,'model').disabled,true);assert.equal(select(second,'model').disabled,true);await f.p.modelControls.get(second).refresh();assert.equal(f.p.unverifiedModelSettings.size,0);assert.equal(select(second,'model').disabled,false);
 }finally{f.close();}
});

async function aliasFixture(){
 const f=await rootFixture(),studio={connectionId:'studio-default',kind:'studio',profile:'default',storedSessionId:'same-remote',installId:null};
 f.registryId=studio.connectionId;f.p.confirmedConnectionId=studio.connectionId;f.p.connectionViews=[{id:studio.connectionId,kind:'studio',profile:'default',installId:null,displayName:'Synthetic Studio',state:'ready'}];
 const legacy={...link('legacy-alias'),adapter:'studio',connectionId:f.p.bridgeUrl,legacyBridgeUrl:f.p.bridgeUrl,installId:null};
 const v2={...link('v2-alias'),documentRootId:'20261008120001-bbbbbbb',adapter:'studio',connectionId:studio.connectionId,installId:null};
 await f.p.workStore.linkChat(legacy);await f.p.workStore.linkChat(v2);
 const activate=async(binding:any,reset=true)=>{f.setDocument(binding.documentRootId);if(reset)f.state=data({source:studio});f.p.threads=[f.p.threadFromLink(binding)];f.p.activeThreadId=binding.chatId;f.p.activateDraft();await tick();await tick();};
 return {...f,legacy,v2,studio,activate,base:f};
}
for(const direction of ['legacy','v2'] as const)test('A1 actual Main '+direction+' unknown survives proved alias automatic read and keeps independent drafts',async()=>{
 const f=await aliasFixture();try{
  const first=f[direction],other=direction==='legacy'?f.v2:f.legacy;await f.activate(first);
  const originalUrl=f.p.bridgeUrl,originalSelection=f.p.selectedConnectionId,originalToken=f.p.bridgeToken;
  f.input.value='第一文档草稿';f.input.dispatchEvent(new f.dom.window.Event('input'));const firstDraft=f.p.activeDraft;
  f.base.writeError=true;choose(f.root,'model','b');await tick();assert.equal(f.calls.filter(c=>c.method==='POST').length,1);
  await f.activate(other);assert.equal(select(f.root,'model').disabled,true,'automatic read of a proved alias must retain the unknown barrier');
  choose(f.root,'model','b');await tick();assert.equal(f.calls.filter(c=>c.method==='POST').length,1);
  f.input.value='第二文档草稿';f.input.dispatchEvent(new f.dom.window.Event('input'));const otherDraft=f.p.activeDraft;
  await f.p.modelControls.get(f.root).refresh();assert.equal(select(f.root,'model').disabled,false);assert.equal(f.p.unverifiedModelSettings.size,0);
  await f.activate(first);assert.equal(select(f.root,'model').disabled,false);assert.equal(f.input.value,'第一文档草稿');assert.equal(f.p.activeDraft,firstDraft);assert.equal(otherDraft.text,'第二文档草稿');
  assert.equal(f.p.bridgeUrl,originalUrl);assert.equal(f.p.selectedConnectionId,originalSelection);assert.ok(f.calls.every(c=>c.url.origin===originalUrl&&new Headers(c.headers).get('X-Siyuan-Collab-Token')===originalToken));
  assert.ok(f.calls.some(c=>c.url.pathname==='/sessions/same-remote/model-settings'));assert.ok(f.calls.some(c=>c.url.pathname==='/chats/v2-alias/model-settings'));
 }finally{f.close();}
});
for(const order of ['before','during'] as const)test('A1 actual Main read-start snapshot protects newly proved legacy identity '+order+' a V2 write',async()=>{
 const f=await aliasFixture(),pending=gate(),readPending=gate();try{
  await f.activate(f.v2);const options=f.p.modelControls.get(f.root).options;
  const target={bridgeUrl:f.p.bridgeUrl,capabilityToken:f.p.bridgeToken,documentRootId:W,route:{kind:'legacy',bridgeUrl:f.p.bridgeUrl,sessionId:'same-remote'},source:{...f.studio,connectionId:f.p.bridgeUrl}};
  // Exercise Main's actual read/write callbacks and production client; this legacy route has never been read.
  let generation,reading;f.base.readGate=readPending;
  if(order==='before'){generation=options.readGeneration(target);reading=options.read(target,new AbortController().signal);await tick();}
  f.base.writeGate=pending;f.base.writeError=true;choose(f.root,'model','b');await tick();
  if(order==='during'){generation=options.readGeneration(target);reading=options.read(target,new AbortController().signal);await tick();}
  pending.release(null);await tick();readPending.release(null);const settings=await reading;f.base.readGate=undefined;
  assert.equal(options.onVerified({...target,source:settings.source},generation),false,'new proof must not substitute a later generation for the read-start snapshot');
  assert.equal(f.p.unverifiedModelSettings.size,1);assert.equal(select(f.root,'model').disabled,true);
  await f.activate(f.legacy);assert.equal(select(f.root,'model').disabled,true);await f.p.modelControls.get(f.root).refresh();assert.equal(select(f.root,'model').disabled,false);
 }finally{pending.release(null);readPending.release(null);f.close();}
});

test('A1 actual Main verified legacy save refreshes its peer via proved source and V2 reads the shared setting',async()=>{
 const f=await aliasFixture();try{
  await f.activate(f.legacy);const second=f.doc.createElement('div');f.doc.body.append(second);f.p.render(second);await tick();await tick();
  const reads=f.calls.filter(c=>c.method==='GET').length;choose(f.root,'model','b');await tick();await tick();
  assert.equal(f.calls.filter(c=>c.method==='POST').length,1);assert.ok(f.calls.filter(c=>c.method==='GET').length>reads,'proved legacy peer must receive authoritative refresh');
  assert.equal(select(second,'model').value,'b');assert.equal(select(second,'reasoning').value,'low');assert.equal(f.p.unverifiedModelSettings.size,0);
  await f.activate(f.v2,false);assert.equal(select(f.root,'model').value,'b');assert.equal(select(f.root,'reasoning').value,'low');assert.equal(select(f.root,'model').disabled,false);
 }finally{f.close();}
});
for(const mismatch of ['profile','installId','bridgeUrl','token','connectionId'] as const)test('A1 actual Main keeps '+mismatch+' identity separate from an unknown write',async()=>{
 const f=await rootFixture();try{
  f.writeError=true;choose(f.root,'model','b');await tick();const original={...f.p.threads[0]},thread={...original,id:'other-binding'};
  if(mismatch==='profile')thread.profile='other-profile';
  if(mismatch==='installId')thread.installId='other-install';
  if(mismatch==='connectionId')thread.connectionId='serve-another';
  if(mismatch==='bridgeUrl')f.p.bridgeUrl='http://127.0.0.1:8899';
  if(mismatch==='token')f.p.bridgeToken='other-synthetic-scope';
  f.p.companionEvidence={url:f.p.bridgeUrl,token:f.p.bridgeToken,metadata:{schemaVersion:1,bridgeVersion:null,capabilities:['hermes-session-model-settings-v1']}};
  f.state=data({source:{...source,profile:thread.profile,installId:thread.installId,connectionId:thread.connectionId}});f.p.threads=[thread];f.p.activeThreadId=thread.id;f.p.activateDraft();await tick();
  assert.equal(select(f.root,'model').disabled,false);await f.p.modelControls.get(f.root).refresh();assert.equal(f.p.unverifiedModelSettings.size,1,'different identity cannot acknowledge original write');
  assert.equal(f.calls.filter(c=>c.method==='POST').length,1);
 }finally{f.close();}
});
for(const proof of ['missing','ambiguous','changed','mismatch'] as const)test('A1 actual Main legacy '+proof+' proof cannot clear V2 uncertainty',async()=>{
 const f=await aliasFixture();try{
  await f.activate(f.v2);f.base.writeError=true;choose(f.root,'model','b');await tick();
  if(proof==='missing'||proof==='ambiguous')f.base.registryMode=proof;
  if(proof==='changed'||proof==='mismatch')f.base.registryId='other-studio';
  await f.activate(f.legacy);assert.equal(select(f.root,'model').disabled,true);
  if(proof==='changed')f.base.state=data({source:{...f.studio,connectionId:'other-studio'}});
  await f.p.modelControls.get(f.root).refresh();assert.equal(f.p.unverifiedModelSettings.size,1);
  assert.equal(select(f.root,'model').disabled,proof!=='changed','only a fully parsed new identity may become writable');
  await f.activate(f.v2);assert.equal(select(f.root,'model').disabled,true);assert.equal(f.calls.filter(c=>c.method==='POST').length,1);
 }finally{f.close();}
});
for(const scope of ['original URL','authentication'] as const)test('A1 actual Main proved legacy alias in another '+scope+' scope stays independent',async()=>{
 const f=await aliasFixture();try{
  await f.activate(f.v2);f.base.writeError=true;choose(f.root,'model','b');await tick();
  const legacy={...f.legacy};if(scope==='original URL'){legacy.legacyBridgeUrl='http://127.0.0.1:8899';legacy.connectionId=legacy.legacyBridgeUrl;}else f.p.bridgeToken='different-synthetic-scope';
  await f.activate(legacy);assert.equal(select(f.root,'model').disabled,false);await f.p.modelControls.get(f.root).refresh();assert.equal(f.p.unverifiedModelSettings.size,1);
  const last=f.calls.at(-1);assert.equal(last.url.origin,legacy.legacyBridgeUrl);assert.equal(new Headers(last.headers).get('X-Siyuan-Collab-Token'),f.p.bridgeToken);assert.equal(f.calls.filter(c=>c.method==='POST').length,1);
 }finally{f.close();}
});

test('会话刷新图标保留键盘名称，读取期间禁用，模型和思考显示完整悬浮提示',async()=>{
 const f=await panel();
 try{
  const refresh=f.host.querySelector<HTMLButtonElement>('[data-model-refresh]')!;
  const icon=refresh.querySelector('svg');
  assert.equal(refresh.getAttribute('aria-label'),'刷新会话模型和思考强度');
  assert.equal(refresh.title,refresh.getAttribute('aria-label'));
  assert.equal(icon?.getAttribute('aria-hidden'),'true');
  f.p.setContext({...context(),target:null});assert.equal(refresh.disabled,true);
  f.p.setContext(context('online'));await tick();
  assert.equal(select(f.host,'model').title,select(f.host,'model').selectedOptions[0].textContent);
  assert.equal(select(f.host,'reasoning').title,'高');
  const delay=gate();f.readGate=delay;refresh.click();
  assert.equal(refresh.getAttribute('aria-busy'),'true');assert.equal(refresh.disabled,true);
  delay.release(undefined);await tick();
  assert.equal(refresh.hasAttribute('aria-busy'),false);assert.equal(refresh.disabled,false);
  assert.equal(refresh.querySelector('svg'),icon);assert.equal(f.writes.length,0);
 }finally{f.close();}
});

test('会话模型说明立即保存，读取前和不可调整时隐藏思考强度，失效后不复用旧选项',async()=>{
 const f=await panel();
 try{
  const reasoning=select(f.host,'reasoning');
  f.p.setContext(context());
  assert.ok(reasoning.closest('label')!.hidden);
  await tick();assert.ok(!reasoning.closest('label')!.hidden);
  assert.match(f.host.textContent!,/当前会话.*立即保存/);
  f.value=data({canSetReasoning:false,reasoningMode:'unavailable',reasoningOptions:null});
  await f.p.refresh();assert.ok(reasoning.closest('label')!.hidden);assert.ok(reasoning.disabled);
  choose(f.host,'reasoning','high');assert.equal(f.writes.length,0);
  f.value=data({current:{...data().current,reasoningEffort:'ultra'}});
  await f.p.refresh();assert.ok(!reasoning.closest('label')!.hidden);
  assert.deepEqual(Array.from(reasoning.options).filter(o=>!o.disabled).map(o=>o.value),['','low','high']);
  assert.ok(reasoning.selectedOptions[0].disabled);
 }finally{f.close();}
});
