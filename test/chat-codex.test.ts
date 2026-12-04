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
    const rows = [{id:'model-alpha',model:'model-alpha',displayName:'Alpha',hidden:false,inputModalities:['text'],isDefault:true},
      {id:'hidden',model:'hidden',displayName:'Hidden',hidden:true,inputModalities:['text']},
      {id:'image-only',model:'image-only',displayName:'Images',hidden:false,inputModalities:['image']}];
    answer({data:params.cursor ? [{id:'model-beta',model:'model-beta',displayName:'Beta',hidden:false,inputModalities:['text']}] : rows,nextCursor:params.cursor ? null : 'next'});continue;
  }
  if (method === 'thread/sample/cancel') {answer({});continue;}
  if (method === 'thread/start') {
    answer({thread:{id:'seed-thread',ephemeral:false,environments:[],turns:[],parentThreadId:null,forkedFromId:null},cwd:process.cwd(),instructionSources:[],sandbox:{type:'readOnly',networkAccess:false},approvalPolicy:'never',model:params.model,modelProvider:state.wrongProvider?'other':'openai',serviceTier:'default'});continue;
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
    answer({sourceTurnId:state.wrongTurn?'other':'local-compaction',responseId:'synthetic-id',text:'本机模型回答'});continue;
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
  let native = join(bin, 'codex');
  if (windows) {
    const pkg = join(bin,'node_modules','@openai','codex');
    const vendor = join(pkg,'node_modules','@openai','codex-win32-x64','vendor','x86_64-pc-windows-msvc','bin');
    await mkdir(vendor,{recursive:true});
    await writeFile(join(pkg,'package.json'),JSON.stringify({name:'@openai/codex',bin:{codex:'bin/codex.js'}}));
    await writeFile(join(pkg,'node_modules','@openai','codex-win32-x64','package.json'),JSON.stringify({name:'@openai/codex',version:'0.173.0-win32-x64'}));
    await writeFile(join(bin,'codex.cmd'),'exit 93');
    native = join(vendor,'codex.exe');
  }
  await writeFile(native, windows ? 'MZfixture' : '\x7fELFfixture', {mode:0o700});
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
const messages = [{role:'user',content:'第一问'},{role:'assistant',content:'先前回答'},{role:'user',content:'基于上一轮回答'}];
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
