import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';

async function adapter() {
  // @ts-expect-error -- the Bridge runtime is a plain Node ESM module.
  const module = await import('../scripts/chat-codex.mjs').catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    return {};
  });
  assert.equal(typeof module.createCodexChatRuntime, 'function', 'the local Codex text runtime must be available');
  return module.createCodexChatRuntime;
}

// A real child exchanges newline-delimited app-server frames. Only the official binary is replaced.
const fixtureSource = String.raw`
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
const dir = dirname(fileURLToPath(import.meta.url));
const flags = process.argv.slice(2), opts = {};
for (let n = 0; n < flags.length; n++) {
  if (flags[n] !== '-c') continue;
  const s = flags[++n], idx = s.indexOf('=');
  try { opts[s.slice(0, idx)] = JSON.parse(s.slice(idx + 1)); } catch {}
}
const record = data => appendFileSync(join(dir, 'trace'), JSON.stringify(data) + '\n');
const emit = obj => process.stdout.write(JSON.stringify(obj) + '\n');
const notify = (method, params) => emit({method,params});
let ownerReads = 0;
for await (const line of createInterface({input:process.stdin})) {
  const {id,method,params} = JSON.parse(line);
  const state = JSON.parse(readFileSync(join(dir,'setup'), 'utf8'));
  const answer = result => emit({id,result});
  const fail = () => emit({id,error:{code:-32600,message:'synthetic-private-diagnostic'}});
  record({method,params,cwd:process.cwd()});
  if (state.failAt === method) {process.stderr.write('synthetic-private-diagnostic'); fail(); continue;}
  if (state.hangAt === method) continue;
  if (method === 'initialize' && state.oldExit) process.exit(2);
  if (method === 'initialize') {answer({userAgent:'hermes_workbench/'+(state.version||'0.173.0')+' (test)' }); continue;}
  if (method === 'initialized') continue;
  if (method === 'config/read') {
    const features = {};
    for (const [k,v] of Object.entries(opts)) if (k.startsWith('features.')) features[k.slice(9)]=v;
    const effective={...opts,features,mcp_servers:{},...state.config};
    for (const k of ['otel','history','analytics']) effective[k]=state.config?.[k]||Object.fromEntries(Object.entries(opts).filter(([id])=>id.startsWith(k+'.')).map(([id,v])=>[id.slice(k.length+1),v]));
    if (!state.managedMcp) {
      for (const [name,server] of Object.entries(effective.mcp_servers)) {
        if (opts['mcp_servers.'+name+'.enabled']===false) server.enabled=false;
      }
    }
    answer({config:effective,origins:{}});continue;
  }
  if (method === 'getAuthStatus') {
    if (params.includeToken !== false || params.refreshToken !== false) {fail();continue;}
    answer({authMethod:state.authMode||'chatgpt',authToken:null,requiresOpenaiAuth:true});continue;
  }
  if (method === 'account/read') {
    ++ownerReads;
    const owner = state.changeAt && ownerReads >= state.changeAt ? 'switched' : state.owner || 'one';
    const account = state.auth === 'none' ? null : state.auth === 'apiKey' ? {type:'apiKey'} : {type:'chatgpt',email:owner+'@example.invalid',planType:'plus'};
    answer({account,requiresOpenaiAuth:true,userId:state.missingUser ? null : 'synthetic-user-'+owner,workspaceRouting:state.missingWorkspace ? null : {chatgptAccountId:'synthetic-account-'+(state.space||'one'),backendOrigin:'https://chatgpt.com',accountRoutingOverride:'NO_CONSTRAINT'}});continue;
  }
  if (method === 'model/list') {
    const rows = [{id:'model-alpha',model:'model-alpha',displayName:'Alpha',hidden:false,inputModalities:['text'],isDefault:true,...state.modelDetails},
      {id:'hidden',model:'hidden',displayName:'Hidden',hidden:true,inputModalities:['text']},
      {id:'image-only',model:'image-only',displayName:'Images',hidden:false,inputModalities:['image']}];
    answer({data:params.cursor ? [{id:'model-beta',model:'model-beta',displayName:'Beta',hidden:false,inputModalities:['text']}] : rows,nextCursor:params.cursor ? null : 'next'});continue;
  }
  if (method === 'thread/sample/cancel') {answer({});continue;}
  if (method === 'thread/start') {
    answer({thread:{id:'seed-thread',ephemeral:false,environments:[],turns:[],parentThreadId:null,forkedFromId:null},cwd:process.cwd(),instructionSources:[],sandbox:{type:'readOnly',networkAccess:false},approvalPolicy:'never',model:params.model,reasoningEffort:state.readback??params.config?.model_reasoning_effort,modelProvider:state.wrongProvider?'other':'openai',serviceTier:'default'});continue;
  }
  if (method === 'thread/compact/start') {
    // Notification may arrive before the acknowledgement.
    notify('turn/completed',{threadId:'seed-thread',turn:{id:'local-compaction',items:[],status:'completed',error:null}});
    answer({});continue;
  }
  if (method === 'thread/sample') {
    if (state.partial) {notify('thread/sample/textDelta',{requestId:id,delta:'partial'});process.exit(0);}
    if (state.tool) {answer({sourceTurnId:'local-compaction',responseId:'synthetic-id',text:null});continue;}
    if (state.approve) {emit({id:'acquire',method:'item/commandExecution/requestApproval',params:{}});continue;}
    if (state.oversize) {process.stdout.write('x'.repeat(3*1024*1024));continue;}
    if (state.accountEvent) notify('account/updated',{authMode:'apiKey',reason:null});
    answer({sourceTurnId:state.wrongTurn?'other':'local-compaction',responseId:'synthetic-id',text:state.output??'本机模型回答'});continue;
  }
  if (method === 'thread/delete') {answer({});continue;}
  fail();
}
`;
type Any = Record<string, any>;

async function setup(t: TestContext, config: Any = {}, windows = false) {
  const create = await adapter();
  const root = await mkdtemp(join(tmpdir(), 'wb-codex-stdio-'));
  t.after(() => rm(root, {recursive:true,force:true}));
  const bin = join(root, 'bin');
  await mkdir(bin);
  // Match the selected host loader for both the direct and the npm fixture.
  const winBinary = windows || process.platform === 'win32';
  let native = join(bin, winBinary ? 'codex.exe' : 'codex');
  if (windows) {
    const pkg = join(bin,'node_modules','@openai','codex');
    const vendor = join(pkg,'node_modules','@openai','codex-win32-x64','vendor','x86_64-pc-windows-msvc','bin');
    await mkdir(vendor,{recursive:true});
    await writeFile(join(pkg,'package.json'),JSON.stringify({name:'@openai/codex',bin:{codex:'bin/codex.js'}}));
    await writeFile(join(pkg,'node_modules','@openai','codex-win32-x64','package.json'),JSON.stringify({name:'@openai/codex',version:(config.version||'0.173.0')+'-win32-x64'}));
    await writeFile(join(bin,'codex.cmd'),'exit 93');
    native = join(vendor,'codex.exe');
  }
  await writeFile(native, winBinary ? 'MZfixture' : '\x7fELFfixture', {mode:0o700});
  const file = join(root,'app-server.mjs'), stateFile=join(root,'setup'), log=join(root,'trace');
  await writeFile(file,fixtureSource); await writeFile(stateFile,JSON.stringify(config)); await writeFile(log,'');
  const invocations: Any[] = [];
  const env = {PATH:bin,HOME:root,USERPROFILE:root,CODEX_HOME:join(root,'codex-home'),OPENAI_API_KEY:'unused-synthetic',CODEX_API_KEY:'unused-synthetic',NODE_OPTIONS:'unused-synthetic',OPENAI_BASE_URL:'https://synthetic.invalid'};
  const options = {env,platform:windows?'win32':process.platform,arch:'x64',identityKey:'synthetic-bridge-one',
    spawnImpl(exe: string, args: string[], opts: Any) {
      invocations.push({exe,args,opts});
      return spawn(process.execPath,[file,...args],opts);
    }};
  const runtime=create(options);
  return {runtime,options,invocations,native,create,change:(v:Any)=>writeFile(stateFile,JSON.stringify(v)),
    async trace():Promise<Any[]> {return (await readFile(log,'utf8')).trim().split('\n').filter(Boolean).map(x=>JSON.parse(x));}};
}
const messages:{role:'user'|'assistant';content:string}[] = [{role:'user',content:'第一问'},{role:'assistant',content:'先前回答'},{role:'user',content:'基于上一轮回答'}];
const system = '控制器指令及工作台工具协议';
const turn = (target:any)=>({target,system,messages});
const errorCode = (code:string) => (e:any) => e.code===code && Number.isInteger(e.status) && !e.message.includes('private-diagnostic');

test('catalog exposes visible text models bound to the Bridge, account, and workspace',async t=>{
  const f=await setup(t);
  const cat=await f.runtime.catalog();
  assert.deepEqual(cat.choices.map((x:any)=>[x.kind,x.model]),[['codex','model-alpha'],['codex','model-beta']]);
  const [choice]=cat.choices; assert.match(choice.identity,/^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(cat).includes('synthetic-user')&&!JSON.stringify(cat).includes('@example.invalid'));
  assert.equal((await f.create(f.options).catalog()).choices[0].identity,choice.identity);
  assert.notEqual((await f.create({...f.options,identityKey:'synthetic-bridge-two'}).catalog()).choices[0].identity,choice.identity);
  await f.change({space:'two'});
  await assert.rejects(f.runtime.complete(turn(choice)),errorCode('chat_codex_target'));
  assert.ok(!(await f.trace()).some(x=>x.method==='thread/start'));
});

test('uses only the Codex-owned text sample on a new empty local seed with sanitized process environment',async t=>{
  const f=await setup(t); const {choices}=await f.runtime.catalog();
  assert.equal(await f.runtime.complete(turn(choices[1])),'本机模型回答');
  const frames=await f.trace(), methods=frames.map(f=>f.method);
  assert.ok(frames.some(f=>f.method==='getAuthStatus' && f.params.includeToken===false));
  assert.ok(!methods.some(m=>['turn/start','thread/resume','thread/fork','thread/list','command/exec'].includes(m)));
  assert.equal(methods.filter(m=>m==='thread/sample').length,1);
  const start=frames.find(x=>x.method==='thread/start')!;
  assert.deepEqual(start.params.environments,[]);assert.equal(start.params.approvalPolicy,'never');
  assert.equal(start.params.modelProvider,'openai');assert.equal(start.params.model,'model-beta');
  assert.equal(start.params.sandbox,'read-only');assert.equal(start.cwd,start.params.cwd);
  assert.ok(!JSON.stringify(start).includes(system)); assert.ok(!JSON.stringify(start).includes('第一问'));
  const sample=frames.find(x=>x.method==='thread/sample')!;
  assert.equal(start.params.config,undefined);assert.equal(sample.params.effort,undefined);
  assert.equal(sample.params.threadId,'seed-thread');assert.equal(sample.params.expectedTurnId,'local-compaction');
  assert.deepEqual(JSON.parse(sample.params.prompt),{system,messages});
  assert.equal(sample.params.disableMcp,true);assert.equal(methods.at(-1),'thread/delete');
  assert.equal(f.invocations.at(-1)?.exe,f.native);
  const launch=f.invocations.at(-1)!;
  for(const setting of ['otel.exporter="none"','otel.trace_exporter="none"','otel.metrics_exporter="none"','history.persistence="none"']){
    assert.ok(launch.args.includes(setting),'missing local transcript protection '+setting);
  }
  const popts=launch.opts;
  assert.equal(popts.shell,false);
  for (const key of ['OPENAI_API_KEY','CODEX_API_KEY','OPENAI_BASE_URL','NODE_OPTIONS']) assert.equal(popts.env[key],undefined);
  await assert.rejects(access(start.cwd));
});

test('Windows npm installs use the packaged native executable without evaluating the command shim',async t=>{
  const f=await setup(t,{},true);assert.ok((await f.runtime.catalog()).choices.length);
  assert.equal(f.invocations[0].exe,f.native);assert.equal(f.invocations[0].opts.shell,false);
});

test('0.180.0 accepts the checked Windows npm layout and keeps the isolated sample and workspace checks',async t=>{
  const version='0.180.0';
  const f=await setup(t,{version},true);
  const catalog=await f.runtime.catalog();
  assert.equal(catalog.choices.length,2);
  assert.equal(catalog.issue,undefined);
  assert.equal(f.invocations[0].exe,f.native);
  const target=catalog.choices[0];
  assert.equal(await f.runtime.complete(turn(target)),'本机模型回答');
  await f.change({version,space:'two'});
  await assert.rejects(f.runtime.complete(turn(target)),errorCode('chat_codex_target'));
  await f.change({version,config:{web_search:'live'}});
  assert.equal((await f.runtime.catalog()).issue,'chat_codex_unsupported');
  const frames=await f.trace();
  assert.equal(frames.filter(x=>x.method==='thread/start').length,1);
  const samples=frames.filter(x=>x.method==='thread/sample');
  assert.equal(samples.length,1);
  assert.equal(samples[0].params.disableMcp,true);
  assert.equal(samples[0].params.stream??false,false);
  assert.ok(!frames.some(x=>x.method==='turn/start'));
});

test('catalog distinguishes missing login, unsupported versions and unavailable binary with safe issue codes',async t=>{
  const f=await setup(t,{version:'0.180.0',auth:'none'});
  assert.equal((await f.runtime.catalog()).issue,'chat_codex_login');
  for(const version of ['0.180.0-alpha.1','0.180.01','0.180.1','0.179.0','0.181.0','0.173.0-rc.1']){
    await f.change({version});
    const result=await f.runtime.catalog();
    assert.deepEqual(result.choices,[]);
    assert.equal(result.issue,'chat_codex_unsupported');
    assert.match(result.notice,/0\.180\.0/);
  }
  const broken=f.create({...f.options,spawnImpl:()=>{throw Object.assign(Error('private detail'),{code:'private code'});}});
  const result=await broken.catalog();
  assert.equal(result.issue,'chat_codex_unavailable');
  assert.doesNotMatch(JSON.stringify(result),/private/);
  assert.ok(!(await f.trace()).some(x=>x.method==='thread/start'));
});

test('unavailable binary, incompatible CLI, external tools and non-ChatGPT accounts produce actionable static notices',async t=>{
  const f=await setup(t);
  for(const config of [{version:'0.159.0-alpha.3'},{auth:'apiKey'},{auth:'none'},{config:{web_search:'live'}},{config:{otel:{exporter:'statsig'}}},{config:{mcp_servers:{untrusted:{enabled:true}}},managedMcp:true},{failAt:'model/list'}]){
    await f.change(config);const c=await f.runtime.catalog();assert.deepEqual(c.choices,[]);assert.ok(c.notice);assert.doesNotMatch(c.notice,/synthetic-private/);
  }
  for(const authMode of ['agentIdentity','personalAccessToken','chatgptAuthTokens']){
    await f.change({authMode});const catalog=await f.runtime.catalog(); assert.deepEqual(catalog.choices,[]);assert.match(catalog.notice,/codex login/);
  }
  await f.change({oldExit:true});assert.match((await f.runtime.catalog()).notice,/0\.173\.0/);
  const missing=await f.create({...f.options,env:{PATH:''}}).catalog();
  assert.deepEqual(missing.choices,[]);assert.match(missing.notice,/Codex/);
  assert.ok(!(await f.trace()).some(f=>f.method==='thread/start'));
});

test('per-process overrides disable existing local MCP entries without editing Codex settings',async t=>{
  const f=await setup(t,{config:{mcp_servers:{'existing-local':{enabled:true}}}});
  const cat=await f.runtime.catalog();assert.equal(cat.choices.length,2);
  assert.ok(f.invocations.some(call=>call.args.includes('mcp_servers.existing-local.enabled=false')));
  assert.ok(!(await f.trace()).some(f=>['thread/start','config/value/write','config/batchWrite'].includes(f.method)));
});

test('rejects owner changes, route substitutions, tool responses, bad receipts and incomplete output',async t=>{
  const f=await setup(t);const target=(await f.runtime.catalog()).choices[0];
  for (const [cfg,code] of [
    [{missingUser:true},'chat_codex_login'],[{missingWorkspace:true},'chat_codex_login'],[{owner:'two'},'chat_codex_target'],[{wrongProvider:true},'chat_codex_target'],[{changeAt:2},'chat_codex_target'],
    [{accountEvent:true},'chat_codex_target'],[{tool:true},'chat_codex_incomplete'],[{partial:true},'chat_codex_incomplete'],
    [{wrongTurn:true},'chat_codex_incomplete'],[{approve:true},'chat_codex_unsupported'],[{oversize:true},'chat_codex_incomplete']
  ] as const){
    await f.change(cfg);await assert.rejects(f.runtime.complete(turn(target)),errorCode(code));
  }
  assert.ok(!(await f.trace()).some(x=>x.method==='turn/start'));
});

test('rejects invalid history before launching and cancels or times out an in-flight RPC',async t=>{
  const f=await setup(t); const target=(await f.runtime.catalog()).choices[0];const count=f.invocations.length;
  for(const m of [[],[{role:'system',content:'no'}],[{role:'user',content:' '.repeat(64)}],[{role:'user',content:'x'.repeat(600000)}]]){
    await assert.rejects(f.runtime.complete({...turn(target),messages:m}),errorCode('chat_codex_input'));
  }
  assert.equal(f.invocations.length,count);
  await f.change({hangAt:'thread/sample'});const controller=new AbortController();
  const pending=f.runtime.complete({...turn(target),signal:controller.signal});
  for(let n=0; n<150&&!((await f.trace()).some(x=>x.method==='thread/sample'));n++)await new Promise(r=>setTimeout(r,10));
  assert.ok((await f.trace()).some(x=>x.method==='thread/sample'));controller.abort();
  await assert.rejects(pending,errorCode('chat_codex_interrupted'));
  assert.ok((await f.trace()).some(x=>x.method==='thread/delete'));
  await f.change({hangAt:'initialize'});
  const short=f.create({...f.options,timeoutMs:200});
  await assert.rejects(short.complete(turn(target)),errorCode('chat_codex_timeout'));
});

// @ts-expect-error Bridge is Node ESM.
import {createBridgeServer} from '../scripts/bridge.mjs';
import {createBridgeClient} from '../src/bridge.ts';
import {CAP,WORK,SOURCE,OTHER,hash,listen,close,TITLE,TEXT,OUTPUT} from './helpers/reader-a2a-fixture.ts';
import {readReadingModelCatalog} from '../src/reader/generation-catalog.ts';
import {readerRunSource} from '../src/reader/work-map-types.ts';
import {randomUUID} from 'node:crypto';

async function reading(t:TestContext){
 const f=await setup(t,{version:'0.180.0',output:OUTPUT},true);
 const dir=await mkdtemp(join(tmpdir(),'reading-codex-'));
 const {server}=createBridgeServer({capability:CAP,bindingsFile:join(dir,'bindings.json'),
  connections:{connections:[]},codexRuntime:f.runtime,fetchImpl:()=>assert.fail('no route fallback')});
 const bridgeUrl=await listen(server);
 t.after(async()=>{await close(server);await rm(dir,{recursive:true,force:true});});
 const client=(id=WORK,signal?:AbortSignal)=>createBridgeClient({bridgeUrl,capabilityToken:CAP,signal},id);
 const c=client();
 const catalog=async(fresh=false)=>readReadingModelCatalog((await c.mapAgents(fresh,true) as any).data);
 const key=(agent:any)=>({operationId:randomUUID(),sourceId:SOURCE,sourceDigest:hash(TEXT),
   agentId:agent.agentId,agentIdentity:agent.identity,...readerRunSource(agent)});
 return {...f,client,c,catalog,key,bridgeUrl};
}

test('阅读模型按需读取订阅，导读、AI 导图、含笔记题卡使用同一账号和模型，重复请求只读本地回执',async t=>{
 const f=await reading(t);
 await f.c.mapAgents();await f.c.documentAgents();
 assert.equal(f.invocations.length,0);
 const [catalog,again]=await Promise.all([f.catalog(),f.catalog()]);
 const a=catalog.agents[1];
 assert.equal(catalog.sources?.codex,'ready');assert.deepEqual(again,catalog);
 assert.equal(a.connectionId,'reader-codex');assert.equal(a.profile,'model-beta');
 assert.equal(f.invocations.length,1);
 const map=f.key(a),body={...map,text:TEXT,sourceTitle:TITLE};
 const [first,duplicate]=await Promise.all([f.c.startMapRun(body),f.c.startMapRun(body)]);
 const done:any=await f.c.inspectMapRun(map);
 assert.ok([first,duplicate].some(r=>JSON.stringify(r)===JSON.stringify(done)));
 assert.equal(done.data.output,OUTPUT);assert.equal(done.data.agent.profile,'model-beta');
 assert.equal(done.data.agent.connectionId,'reader-codex');
 await assert.rejects(f.client(OTHER).inspectMapRun(map),{code:'reader_map_scope'});
 const notesText='我的推测';
 await f.c.startReviewRun({...f.key(a),reviewVersion:5,notesText,notesDigest:hash(notesText),text:TEXT,sourceTitle:TITLE});
 const documentDigest=hash('article'),text=JSON.stringify({version:2,plan:'outline-v5',kind:'section',documentDigest,totalSections:1,
  outline:[{unit:1,depth:1,title:TITLE}],passages:[{id:'D1',section:TITLE,sectionIndex:1,text:TEXT}]});
 await f.c.startDocumentRun({...f.key(a),documentVersion:2,documentStage:'section',sourceDigest:hash(text),documentDigest,text,sourceTitle:TITLE});
 const trace=await f.trace(),samples=trace.filter(x=>x.method==='thread/sample').map(x=>x.params);
 assert.equal(samples.length,3);
 assert.ok(samples.every(p=>p.model==='model-beta'&&p.disableMcp===true));
 const prompts=samples.map(p=>JSON.parse(p.prompt));
 assert.ok(prompts.every(p=>p.messages.length===1&&p.messages[0].content.includes('雨落下来')));
 assert.deepEqual(prompts.map(p=>p.messages[0].content.includes(notesText)),[false,true,false]);
 assert.equal(new Set(prompts.map(p=>p.system)).size,3);
 assert.equal(trace.filter(x=>x.method==='thread/delete').length,3);
 assert.equal(f.invocations.length,4,'目录只启动一次，每个生成请求再启动一次');
 await f.change({auth:'none'});
 assert.deepEqual(await f.c.inspectMapRun(map),done);
 assert.equal(f.invocations.length,4);
 assert.equal((await f.catalog(true)).sources?.codex,'unauthorized');
});
test('Codex 切换账号、伪造模型和异常文本均拒绝，失败可核对且不补发',async t=>{
 const f=await reading(t),a=(await f.catalog()).agents[0];
 const key=f.key(a),body={...key,text:TEXT,sourceTitle:TITLE};
 await f.change({owner:'another',output:OUTPUT});
 await assert.rejects(f.c.startMapRun(body),{code:'chat_codex_target'});
 await assert.rejects(f.c.inspectMapRun(key),{code:'chat_codex_target'});
 await f.change({output:OUTPUT});
 await assert.rejects(f.c.startMapRun({...body,...f.key(a),codexModel:'model-beta'}),{code:'chat_codex_target'});
 assert.equal((await f.trace()).some(x=>x.method==='thread/sample'),false);
 await assert.rejects(f.c.startMapRun({...body,agentId:'reader-codex-'+ 'f'.repeat(32)}),{code:'reader_map_invalid'});
 for(const output of ['bad json',JSON.stringify({private:CAP})]){
  await f.change({output});
  const bad={...body,...f.key(a)};
  await assert.rejects(f.c.startMapRun(bad),{code:'chat_codex_incomplete'});
  await assert.rejects(f.c.startMapRun(bad),{code:'chat_codex_incomplete'});
 }
 assert.equal((await f.trace()).filter(x=>x.method==='thread/sample').length,2);
});

import {ReaderDocumentAnalysisService} from '../src/reader/document-analysis-service.ts';
import {assembleDocument} from '../src/reader/pdf-document.ts';
import {analysisWorkers} from '../src/reader/analysis-schedule.ts';
import {ReviewService} from '../src/reader/review-service.ts';
import {WorkMapService} from '../src/reader/work-map-service.ts';
import type {ReaderWorkspace} from '../src/reader/contracts.ts';

test('工作区只选一次 Codex，真实阅读服务从 Bridge 获取带引文的导读、导图预览和可复习题卡',async t=>{
 const f=await reading(t),data=new Map<string,unknown>();
 const ws:ReaderWorkspace={schemaVersion:1,sourceDocumentId:SOURCE,workspaceId:OTHER,title:'阅读',sourceTitle:TITLE,
  containerId:'20261130000000-folder1',notesDocumentId:'20261130000000-notes01',outlineMapDocumentId:'20261130000000-map0001',defaultAgent:null,state:'ready'};
 const quote='甲组把水放在阴凉处。',text=quote+'乙组在阳光下放置同样多的水。三小时后乙组剩余的水较少。';
 const shared={
  storage:{loadData:async(k:string)=>structuredClone(data.get(k)),saveData:async(k:string,v:unknown)=>{data.set(k,structuredClone(v));}},
  config:()=>({bridgeUrl:f.bridgeUrl,capabilityToken:CAP}),checkWork:async()=>{},workspace:async()=>ws,
  withWriter:async<T>(_name:string,run:()=>Promise<T>)=>run(),
  context:{capture:async()=>({kind:'document' as const,documentId:SOURCE,title:TITLE,text,digest:hash(text)}),revalidate:async()=>{}}
 };
 const review=new ReviewService(shared);
 const map=new WorkMapService({...shared,archive:{listWorkMaps:async()=>[],saveWorkMap:async()=>assert.fail(),loadWorkMap:async()=>assert.fail()}});
 const doc=await assembleDocument({workId:WORK,sourceDocumentId:SOURCE,attachmentDocumentId:OTHER,assetPath:'assets/demo.pdf',fileName:'demo.pdf',
  primary:true,sha256:hash('demo'),bytes:100,pageCount:1},[{page:1,text,textDigest:hash(text),method:'text'}]);
 const analysis=new ReaderDocumentAnalysisService({...shared,preferredAgent:id=>map.preferredAgent(id),
  pdf:{readPreparedDocument:async()=>doc,checkDocumentBinding:async()=>{}}});
 t.after(()=>{review.dispose();map.dispose();analysis.dispose();});
 const models=review.generationSettings(),{catalog}=await models.settingsSnapshot(WORK,true),agent=catalog.agents[0];
 await models.setPreferredAgent(WORK,agent);
 assert.equal(analysisWorkers(agent,catalog,['outline-v5']),1);
 const support=[{id:'D1',quote}],question='哪一组放在阴凉处？',answer='甲组被用作对照。';
 await f.change({output:JSON.stringify({version:1,summary:'比较放置条件',claims:[{text:answer,kind:'claim',support}],unresolved:[],
  guides:[{unit:1,questions:[{question,answer,support}]}]})});
 const job=await analysis.analyze(doc,{prepareGuides:true});
 assert.equal(job.state,'complete');assert.equal(job.plan,'outline-v5');
 assert.match(JSON.stringify(await analysis.study(doc)),/哪一组放在阴凉处/);
 const tree={version:2,title:'蒸发',root:{text:'甲组的环境',role:'claim',passage:'P1',quote,children:[]}};
 await f.change({output:JSON.stringify(tree)});
 const [chosen]=await map.agents(WORK);
 const draft=await map.generate(WORK,ws,chosen);
 assert.equal(draft.state,'preview',draft.issue);
 assert.equal((await map.current(WORK))?.preview?.generatedBy.agent.profile,agent.profile);
 const cards=[{kind:'recall',takeaway:'甲组提供阴凉环境下的对照观测。',format:'choice',choices:['甲组','乙组','两组'],correctIndex:0,question,answer,passage:'P1',quote}];
 await f.change({output:JSON.stringify({version:4,cards})});
 const deck=await review.generate(WORK,ws,(await review.agents(WORK))[0]);
 assert.equal(deck.state,'ready');assert.deepEqual((await review.read(WORK,SOURCE))?.cards,cards);
 assert.equal(deck.generatedBy?.agent.connectionId,'reader-codex');
 assert.equal((await analysis.analyze(doc,{prepareGuides:true})).jobId,job.jobId);
 assert.equal((await f.trace()).filter(x=>x.method==='thread/sample').length,3);
 assert.equal(f.invocations.length,5,'初次目录、保存核对和三次生成。重复读取不再启动 CLI');
});

test('中途关闭生成请求会停止 Codex 并回收临时线程，重查同一操作不会再次发送',async t=>{
 const f=await reading(t),a=(await f.catalog()).agents[0],key=f.key(a);
 await f.change({hangAt:'thread/sample'});
 const ctl=new AbortController(),c=f.client(WORK,ctl.signal);
 const stopped=assert.rejects(c.startMapRun({...key,text:TEXT,sourceTitle:TITLE}));
 for(let i=0;i<250&&!(await f.trace()).some(x=>x.method==='thread/sample');i++)await new Promise(r=>setTimeout(r,10));
 assert.ok((await f.trace()).some(x=>x.method==='thread/sample'));
 ctl.abort();await stopped;
 for(let i=0;i<150;i++){
  try{await f.c.inspectMapRun(key);}catch(error){assert.equal((error as Any).code,'chat_codex_interrupted');break;}
  await new Promise(r=>setTimeout(r,20));
 }
 await assert.rejects(f.c.inspectMapRun(key),{code:'chat_codex_interrupted'});
 const trace=await f.trace();
 assert.ok(trace.some(x=>x.method==='thread/delete'));
 assert.equal(trace.filter(x=>x.method==='thread/sample').length,1);
 assert.equal(f.invocations.length,2);
});

test('长中文阅读结果沿用阅读上限，不放宽普通对话限制',async t=>{
 const f=await setup(t),target=(await f.runtime.catalog()).choices[0];
 const text=JSON.stringify({summary:'例'.repeat(27000)});
 await f.change({output:text});
 await assert.rejects(f.runtime.complete(turn(target)),errorCode('chat_codex_incomplete'));
 const args={...target,system,material:'测试长文'};
 assert.equal(await f.runtime.completeReading(args),text);
 await f.change({output:'例'.repeat(45000)});
 await assert.rejects(f.runtime.completeReading(args),errorCode('chat_codex_incomplete'));
});

test('只合并读取中的目录，最后一个订阅者离开才取消，登录失败不缓存',async()=>{
 // @ts-expect-error Bridge is Node ESM.
 const {createReadingCodex}=await import('../scripts/reader-codex.mjs');
 const probes:AbortSignal[]=[];
 const reader=createReadingCodex(async()=>({catalog:({signal}:{signal:AbortSignal})=>{
  probes.push(signal);
  if(probes.length>1)return {issue:'chat_codex_login',choices:[]};
  return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
 }}));
 const a=new AbortController(),b=new AbortController();
 const p1=reader.catalog([],false,a.signal),p2=reader.catalog([],true,b.signal);
 await new Promise(resolve=>setImmediate(resolve));assert.equal(probes.length,1);
 a.abort();assert.equal(probes[0].aborted,false);
 b.abort();assert.equal(probes[0].aborted,true);await Promise.all([p1,p2]);
 for(let i=0;i<2;i++)assert.equal((await reader.catalog([],false,new AbortController().signal)).sources.codex,'unauthorized');
 assert.equal(probes.length,3);
});

test('旧 Bridge 只回传默认目录或混合目录时拒绝作为 Codex 使用',async t=>{
 const {createServer}=await import('node:http');
 const server=createServer((_req,res)=>res.end(JSON.stringify({data:{agents:[],reviewVersions:[4]}})));
 const bridgeUrl=await listen(server);t.after(()=>close(server));
 const c=createBridgeClient({bridgeUrl,capabilityToken:CAP},WORK);
 await assert.rejects(c.mapAgents(false,true),{code:'reader_generation_unsupported'});
 await assert.rejects(c.documentAgents(true),{code:'reader_generation_unsupported'});
 const hermes={name:'example',agentId:'sample',profile:'example',installId:null,connectionId:'hermes-a2a-local',identity:'a'.repeat(64)};
 assert.throws(()=>readReadingModelCatalog({codexVersion:1,agents:[hermes],sources:{codex:'ready'}}),/Codex/);
});

test('订阅连接仅接收配对后的本机操作，不接收下载地址、凭证、文档或模型参数',async t=>{
  const calls:string[]=[];
  const runtime={subscription:async({action}:Any)=>{calls.push(action);return {state:'ready',detail:'private-diagnostic'};}};
  const {server}=createBridgeServer({capability:CAP,codexRuntime:runtime,connections:{connections:[]}});
  const url=await listen(server);t.after(()=>close(server));
  const post=(body:Any,token=CAP,query='')=>fetch(url+'/model-chat/subscription'+query,{
    method:'POST',headers:{'Content-Type':'application/json','X-Siyuan-Collab-Token':token},body:JSON.stringify(body)});
  assert.ok(!(await post({action:'prepare'},'missing')).ok);
  for(const body of [{action:'login',url:'https://example.com'},{action:'login',token:'secret'},{action:'other'},{}])
    assert.ok(!(await post(body)).ok);
  assert.ok(!(await post({action:'login'},CAP,'?cmd=anything')).ok);
  assert.deepEqual(calls,[]);
  const res=await post({action:'prepare'});
  assert.equal(res.status,200);
  assert.deepEqual(await res.json(),{data:{state:'ready'}});
  assert.deepEqual(calls,['prepare']);
});

test('没有 PATH 时仍能通过订阅登录。浏览器和读取模型都使用独立目录，断开后不再使用该目录',async t=>{
 const f=await setup(t,{version:'0.180.0'},true);
 const dir=join(f.options.env.HOME,'isolated');
 const {createSubscription}=await import('../scripts/codex-subscription.mjs' as string);
 const children:Any[]=[];
 const options={...f.options,env:{...f.options.env,LOCALAPPDATA:dir,PATH:'',codex_home:join(dir,'external')},spawnImpl(exe:string,args:string[],opts:Any){
   if(args[0]==='app-server')return f.options.spawnImpl(exe,args,opts);
   children.push({exe,args,opts});return spawn(process.execPath,['-e','process.exit(0)'],opts);
 }};
 const managed=createSubscription({...options,install:async()=>f.native});
 const runtime=f.create({...options,managed});
 const signal=new AbortController().signal;
 assert.equal((await runtime.catalog()).issue,'chat_codex_unavailable');assert.equal(children.length,0);
 assert.deepEqual(await runtime.subscription({action:'prepare',signal}),{state:'ready'});
 assert.equal(children.length,0);
 assert.deepEqual(await runtime.subscription({action:'login',signal}),{state:'connected'});
 assert.equal(children.length,1);
 const {opts,args}=children[0];
 assert.equal(args[0],'login');assert.equal(opts.shell,false);assert.equal(opts.stdio,'ignore');
 assert.ok(opts.env.CODEX_HOME.startsWith(dir));assert.equal(opts.env.codex_home,undefined);assert.equal(opts.env.OPENAI_API_KEY,undefined);
 assert.equal((await runtime.catalog()).managed,true);
 const target=(await runtime.catalog()).choices[0];assert.ok(target);
 await runtime.complete(turn(target));
 assert.ok(f.invocations.every(call=>call.opts.env.CODEX_HOME.startsWith(dir)&&call.opts.env.codex_home===undefined));
 assert.deepEqual(await runtime.subscription({action:'disconnect',signal}),{state:'disconnected'});
 assert.equal(children[1].args[0],'logout');
 // A directory not created by a verified login is never logged out or removed.
 const account=join(dir,'siyuan-ai-collab','codex-subscription','account');
 await mkdir(account);await writeFile(join(account,'keep.txt'),'original');
 await assert.rejects(runtime.subscription({action:'disconnect',signal}),{code:'chat_codex_disconnect'});
 assert.equal(children.length,2);assert.equal(await readFile(join(account,'keep.txt'),'utf8'),'original');
 assert.equal((await runtime.catalog()).issue,'chat_codex_unavailable');
});

test('取消登录会终止子进程，不激活半成品；另一窗口不会并行打开浏览器',async t=>{
 const f=await setup(t,{},true);
 const {createSubscription}=await import('../scripts/codex-subscription.mjs' as string);
 const env={...f.options.env,LOCALAPPDATA:join(f.options.env.HOME,'local'),PATH:''};
 let child:ReturnType<typeof spawn>|undefined;
 const opts={...f.options,env,install:async()=>f.native,spawnImpl:()=>child=spawn(process.execPath,['-e','setInterval(()=>{},500)'])};
 const runtime=f.create({...opts,managed:createSubscription(opts)});
 const ctl=new AbortController(),signal=ctl.signal;
 const login=runtime.subscription({action:'login',signal});
 const done=assert.rejects(login,{code:'chat_codex_interrupted'});
 try {
   for(let i=0;i<100&&!child;i++)await new Promise(resolve=>setTimeout(resolve,10));
   assert.ok(child);
   await assert.rejects(runtime.subscription({action:'login',signal}),{code:'chat_codex_busy'});
 }finally{ctl.abort();await done;child?.kill();}
 assert.equal((await runtime.catalog()).issue,'chat_codex_unavailable');
});

test('只有校验过的固定组件才可用，损坏、缺失和超出限额时不留可执行文件',async t=>{
 const {verifyDownload}=await import('../scripts/codex-subscription.mjs' as string);
 const {createHash}=await import('node:crypto'),{gzipSync}=await import('node:zlib');
 const dir=await mkdtemp(join(tmpdir(),'subscription-test-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const file=join(dir,'codex.exe'),exe=Buffer.from('MZ synthetic binary'),archive=gzipSync(Buffer.concat([Buffer.alloc(60),exe,Buffer.alloc(12)]));
 const pin={offset:60,size:exe.length,max:120,bytes:archive.length,sha256:createHash('sha256').update(exe).digest('hex'),integrity:createHash('sha512').update(archive).digest('base64')};
 const signal=new AbortController().signal;
 for(const bad of [{offset:61},{max:70},{size:80},{bytes:archive.length-1},{integrity:'no'},{sha256:'no'}]){
   await assert.rejects(verifyDownload(new Response(archive),file,{...pin,...bad},signal));
   await assert.rejects(access(file));
 }
 await verifyDownload(new Response(archive),file,pin,signal);
 assert.deepEqual(await readFile(file),exe);
});

test('Codex 目录按模型读取强度，按真实身份复查，在隔离线程和采样中应用同一档',async t=>{
 const f=await reading(t);
 const modelDetails={supportedReasoningEfforts:['low','medium','high','persistent'].map(reasoningEffort=>({reasoningEffort,description:'local metadata'})),defaultReasoningEffort:'low'};
 await f.change({version:'0.180.0',modelDetails});
 const {choices,reasoning}=await f.c.modelChatCatalog('codex');
 const target={...choices[0],reasoningEffort:'persistent'};
 assert.deepEqual(reasoning,{[target.identity]:{efforts:['low','medium','high','persistent'],defaultEffort:'low'}});
 assert.equal(choices[0].reasoningEffort,undefined);
 assert.ok(!JSON.stringify(reasoning).includes('local metadata'));
 assert.equal(await f.c.modelChatTurn(turn(target)),'本机模型回答');
 const frames=await f.trace();
 assert.deepEqual(frames.find(r=>r.method==='thread/start')?.params.config,{model_reasoning_effort:'persistent'});
 assert.equal(frames.find(r=>r.method==='thread/sample')?.params.effort,'persistent');
 assert.ok(!frames.some(r=>r.method==='config/value/write'));
 const fail=()=>assert.rejects(f.c.modelChatTurn(turn(target)),{code:'model_chat_effort'});
 await f.change({modelDetails:{supportedReasoningEfforts:[{reasoningEffort:'low'}]}});
 await fail();
 await f.change({modelDetails:{supportedReasoningEfforts:[{reasoningEffort:'invalid value'}]}});
 assert.equal((await f.c.modelChatCatalog('codex')).reasoning,undefined);
 await fail();
 assert.equal((await f.trace()).filter(r=>r.method==='thread/start').length,1);
 await f.change({modelDetails,readback:'low'});
 await fail();
 const trace=await f.trace();
 assert.equal(trace.filter(r=>r.method==='thread/start').length,2);
 assert.equal(trace.filter(r=>r.method==='thread/sample').length,1);
 assert.equal(trace.at(-1)?.method,'thread/delete');
});
