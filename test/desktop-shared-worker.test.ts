import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {createServer} from 'node:net';
import {once,EventEmitter} from 'node:events';
import {mkdtemp,rm,readFile,writeFile,mkdir,appendFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import * as path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {DesktopBridge} from '../src/work/desktop-bridge.ts';
// @ts-expect-error JS packaging tool
import {prepareDistribution} from '../scripts/package.mjs';

const role='siyuan-desktop-supervisor-v1';
const endpoint='http://127.0.0.1:8782';
test('packaged monitor survives a service restart, is reusable across renderers and keeps the app env and cwd intact',{timeout:45000},async t=>{
 const data=await mkdtemp(path.join(tmpdir(),'reader 工作区 '));
 const root=path.join(data,'bridge'),script=path.join(root,'scripts','desktop-bridge.mjs');
 const workers:Worker[]=[];
 t.after(async()=>{
  await Promise.all(workers.map(w=>w.terminate()));
  await rm(data,{recursive:true,force:true});
 });
 const distribution=await prepareDistribution(fileURLToPath(new URL('..',import.meta.url)));
 for(const [key,bytes] of distribution.companion){
  const target=path.join(root,key);await mkdir(path.dirname(target),{recursive:true});await writeFile(target,bytes);
 }
 // Keep a single deployable service. The compact build must still contain
 // its lazy route factories, which the requests below exercise.
 assert.deepEqual([...distribution.companion.keys()].filter(key=>key.endsWith('.mjs')).sort(),[
  'scripts/bridge-supervisor.mjs','scripts/bridge.mjs','scripts/desktop-bridge.mjs','scripts/hermes-serve-launcher.mjs','scripts/pair.mjs',
 ]);
 // Fault injection occurs only in this temporary copy, after the listener
 // has accepted a request. The monitor must acquire no second pairing.
 const trigger=path.join(data,'restart-once');
 const budgets=path.join(data,'service-heap-limits.jsonl');
 await appendFile(path.join(root,'scripts','bridge.mjs'),'\n'+
  'import {existsSync as testExists,unlinkSync as testUnlink,appendFileSync as testAppend} from "node:fs";'+
  'import {resourceLimits as testLimits} from "node:worker_threads";'+
  'testAppend('+JSON.stringify(budgets)+',JSON.stringify(testLimits)+"\\n");'+
  'const testTrigger='+JSON.stringify(trigger)+';'+
  'setInterval(()=>{if(testExists(testTrigger)){testUnlink(testTrigger);process.exit(7)}},40).unref();\n');
 const server=createServer();server.listen(0,'127.0.0.1');await once(server,'listening');
 const port=String((server.address() as {port:number}).port);
 await new Promise<void>(resolve=>server.close(()=>resolve()));
 const url='http://127.0.0.1:'+port,cwd=process.cwd(),original=process.env.SIYUAN_BRIDGE_PORT;
 const start=(mode:string,token='',extra:Record<string,string>={})=>new Promise<any>((resolve,reject)=>{
  const w=new Worker(script,{execArgv:[],workerData:{role},env:{
   HOME:data,USERPROFILE:data,PATH:process.env.PATH,SYSTEMROOT:process.env.SystemRoot,LOCALAPPDATA:data,
   SIYUAN_BRIDGE_DATA_DIR:'relative/state',SIYUAN_BRIDGE_PORT:port,...extra
  }});
  workers.push(w);
  w.on('message',m=>{if(m?.type!=='progress')resolve(m);});
  w.on('error',reject);w.once('exit',code=>reject(Error('early exit '+code)));
  w.postMessage({mode,token,expectedUrl:url,parentPid:process.pid});
 });
 assert.deepEqual(await start('connect','',{SIYUAN_BRIDGE_PROJECT_ROOT:data}),{type:'standalone'});
 assert.deepEqual(await start('resume','a'.repeat(64)),{type:'skipped'});
 const active=await start('connect');
 assert.equal(active.type,'ready');assert.equal(active.started,true);
 const stored=path.join(root,'relative','state','bridge-token');
 assert.equal((await readFile(stored,'utf8')).trim(),active.token);
 const status=async(token:string)=>(await fetch(url+'/connections',{headers:{'X-Siyuan-Collab-Token':token},signal:AbortSignal.timeout(2000)})).status;
 assert.equal(await status('invalid'),401);assert.equal(await status(active.token),200);
 const catalog=async(token:string)=>fetch(url+'/model-chat/catalog',{headers:{'X-Siyuan-Collab-Token':token},signal:AbortSignal.timeout(5000)});
 assert.equal((await catalog('bad')).status,401);
 for(const response of await Promise.all([catalog(active.token),catalog(active.token)])){
  assert.equal(response.status,200);
  assert.deepEqual((await response.json()).data.choices,[]);
 }
 await writeFile(trigger,'test');
 for(let i=0;i<100;i++){
  if(await readFile(trigger).catch(()=>null)===null)break;
  await delay(50);
 }
 await assert.rejects(readFile(trigger),{code:'ENOENT'});
 let recovered=false;
 for(let i=0;i<100&&!recovered;i++){
  await delay(80);recovered=await status(active.token).then(code=>code===200,()=>false);
 }
 assert.equal(recovered,true);
 const limits=(await readFile(budgets,'utf8')).trim().split('\n').map(row=>JSON.parse(row));
 assert.equal(limits.length,2);
 const monitor=workers.at(-1)!.resourceLimits;
 assert.ok(monitor?.maxYoungGenerationSizeMb);
 const expectedYoung=Math.min(12,monitor.maxYoungGenerationSizeMb);
 for(const limit of limits){
  assert.equal(limit.maxYoungGenerationSizeMb,expectedYoung);
  assert.equal(limit.maxOldGenerationSizeMb,monitor.maxOldGenerationSizeMb);
 }
 const b=await start('resume',active.token);
 assert.equal(b.started,false);assert.equal(b.token,active.token);
 assert.equal(process.cwd(),cwd);assert.equal(process.env.SIYUAN_BRIDGE_PORT,original);
});

for(const kind of ['main','native','unsupported','external','occupied','released','lost'] as const){
 test('desktop startup '+kind+' chooses one owner, releases renderer callbacks, and respects pairing errors',async()=>{
  let workers=0,children=0,mainCalls=0;
  const handles:EventEmitter[]=[];
  const log=()=>{};
  const ready={type:'ready',url:endpoint,token:'f'.repeat(64),started:true};
  class Thread extends EventEmitter{
   constructor(file:string,options:any){
    super();workers++;
    if(kind==='unsupported')throw Error('workers unsupported');
    assert.ok(file.endsWith('desktop-bridge.mjs'));
    assert.deepEqual(options.workerData,{role});
    assert.deepEqual(options.execArgv,[]);
    assert.ok(!JSON.stringify(options).includes(ready.token));
    handles.push(this);
   }
   postMessage(input:any){
    assert.equal(input.parentPid,88);assert.equal(input.token,ready.token);
    queueMicrotask(()=>{
     if(kind==='released'||kind==='lost')this.emit('message',{type:'progress',stage:'starting'});
     if(kind==='lost'){this.emit('exit',1);return;}
     this.emit('message',kind==='external'||kind==='released'?{type:'standalone'}:kind==='occupied'?{type:'error',code:'port_occupied'}:ready);
    });
   }
   unref(){}
  }
  class Child extends EventEmitter{
   connected=true;
   send(input:any,callback:()=>void){callback();queueMicrotask(()=>this.emit('message',ready));}
   disconnect(){this.connected=false;}
   unref(){}
  }
  const remote={process:{pid:88},createFunctionWithReturnValue:()=>log,require:(name:string)=>{
   if(name.endsWith('bridge-supervisor.mjs')&&kind==='main')return {desktopBootstrap:(env:any)=>{
    mainCalls++;
    assert.equal(env.ELECTRON_RUN_AS_NODE,'1');
    return new Thread(path.join(path.dirname(name),'desktop-bridge.mjs'),{workerData:{role},env,execArgv:[]});
   }};
   if(name==='worker_threads')return {Worker:Thread};
   if(name==='child_process')return {spawn:()=>{children++;const child=new Child();handles.push(child);return child;}};
   throw Error('unexpected module');
  }};
  const host:any={siyuan:{config:{system:{workspaceDir:'/workspace-test'}}},require:(name:string)=>({
   process:{versions:{electron:'44',node:'24.7.0'},execPath:'/test',env:{}},path,
   fs:{existsSync:()=>true,lstatSync:()=>({isFile:()=>true})},'@electron/remote':remote
  } as any)[name]};
  const b=new DesktopBridge('test',()=>host);
  const pending=b.ensure(endpoint,'resume',ready.token);
  assert.equal(pending,b.ensure(endpoint,'resume',ready.token));
  if(kind==='occupied')await assert.rejects(pending,{code:'port_occupied'});
  else if(kind==='lost')await assert.rejects(pending,{code:'start_failed'});
  else assert.equal((await pending)?.token,ready.token);
  assert.equal(mainCalls,kind==='main'?1:0);
  assert.equal(workers,1);assert.equal(children,kind==='unsupported'||kind==='external'||kind==='released'?1:0);
  for(const handle of handles){
   assert.equal(handle.listenerCount('message'),0);assert.equal(handle.listenerCount('exit'),0);
   assert.deepEqual(handle.listeners('error'),handle instanceof Thread?[log]:[]);
  }
 });
}

test('main-owned service releases failed pairing, survives restarts and does not pin the app process', {timeout:60000}, async t=>{
 const {execFile}=await import('node:child_process');
 const {promisify}=await import('node:util');
 const root=await mkdtemp(path.join(tmpdir(),'monitor 工作区 '));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const distribution=await prepareDistribution(fileURLToPath(new URL('..',import.meta.url)));
 const state=path.join(root,'state');
 for(const [key,bytes] of distribution.companion){
  if(!key.startsWith('scripts/'))continue;
  const target=path.join(root,key);
  await mkdir(path.dirname(target),{recursive:true});
  // Stop the first bootstrap after its monitored worker starts. Then exercise
  // a real crash and verify neither output stream reaches the main process.
  const injection=key==='scripts/bridge.mjs'?`
   import * as testFs from 'node:fs';
   import {resourceLimits as testLimits} from 'node:worker_threads';
   const entered=${JSON.stringify(path.join(state,'entered'))};
   if(!testFs.existsSync(entered)){
    testFs.writeFileSync(entered,'started');
    await new Promise(resolve=>setTimeout(resolve,10000));
   }
   console.log('discard stdout');
   console.error('discard stderr');
   testFs.appendFileSync(${JSON.stringify(path.join(state,'limits'))},JSON.stringify(testLimits)+'\\n');
   const trigger=${JSON.stringify(path.join(state,'restart'))};
   setInterval(()=>{if(testFs.existsSync(trigger)){testFs.unlinkSync(trigger);process.exit(7);}},40).unref();
  `:'';
  await writeFile(target,injection?Buffer.concat([Buffer.from(injection),bytes]):bytes);
 }
 const fixture=fileURLToPath(new URL('./fixtures/desktop-monitor.mjs',import.meta.url));
 const result=await promisify(execFile)(process.execPath,[fixture,root],{timeout:45000,windowsHide:true});
 assert.equal(result.stdout,'');
 assert.equal(result.stderr,'');
});
