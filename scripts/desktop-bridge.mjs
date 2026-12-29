// Desktop-only bootstrap. Secrets travel over the parent IPC channel, never argv,
// environment, stdout, the DOM, or the package. The existing Bridge owns all data.
import {readFile,open,lstat,rename,unlink} from 'node:fs/promises';
import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {spawn} from 'node:child_process';
import {Worker, parentPort, workerData, resourceLimits} from 'node:worker_threads';
import {get} from 'node:http';
import {createServer} from 'node:net';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadBridgeEnvironment,inlineBridgeCapability,resolveBridgeConfig,defaultProjectRoot} from './bridge-config.mjs';
import {setupBridgeToken,preparePrivateParent} from './pair.mjs';
import {verifyPrivatePath,restrictPrivatePath} from './bridge-private-file.mjs';
import {runSupervisor,supervisorLaunch} from './bridge-supervisor.mjs';

const fail=code=>Object.assign(new Error(code),{setupCode:code});
const digest=token=>createHash('sha256').update(token).digest('hex');
// Only this fixed entry point accepts the desktop worker protocol. A helper
// imported inside a service worker has no access to its parent's pairing IPC.
const desktopPort=workerData?.role==='siyuan-desktop-supervisor-v1'?parentPort:null;
const control=desktopPort&&workerData.control;
const send=message=>{
 if(desktopPort)desktopPort.postMessage(message);
 else if(process.connected)process.send(message,()=>{});
};
async function health(url,proofToken,requireLogin=false){
 try{
  const nonce=proofToken?randomBytes(32).toString('hex'):'';
  // A resident supervisor only needs this small loopback probe. Use the
  // built-in HTTP client without redirects, proxies or a keep-alive pool.
  const response=await new Promise((resolve,reject)=>{
   get(url+'/health',{agent:false,signal:AbortSignal.timeout(1200),
    headers:nonce?{'X-Siyuan-Desktop-Challenge':nonce}:{}},resolve).on('error',reject);
  });
  let text='';
  response.setEncoding('utf8');
  for await(const chunk of response){
   if(text.length+chunk.length>4096)throw fail('port_occupied');
   text+=chunk;
  }
  const body=JSON.parse(text);
  if(response.statusCode<200||response.statusCode>=300||body?.ok!==true||body?.service!=='siyuan-ai-collab-bridge')throw fail('port_occupied');
  if(proofToken){
   if(requireLogin&&response.headers['x-siyuan-desktop-login']!=='1')throw fail('port_occupied');
   const proof=response.headers['x-siyuan-desktop-proof']||'';
   const expected=createHmac('sha256',proofToken).update('desktop-health-v1:'+nonce).digest();
   if(!/^[a-f0-9]{64}$/.test(proof)||!timingSafeEqual(expected,Buffer.from(proof,'hex')))throw fail('port_occupied');
  }
  return true;
 }catch(error){
  if(error?.code==='ECONNREFUSED')return false;
  throw fail(error?.setupCode||'port_occupied');
 }
}
async function readToken(path,privateRoute=false){
 let token=privateRoute?null:inlineBridgeCapability();
 if(!token){
  try{await verifyPrivatePath(path,false);token=(await readFile(path,'utf8')).trim();}
  catch{throw fail('pairing_file');}
 }
 if(!/^[a-f0-9]{64,}$/.test(token)||token.length>4096)throw fail('pairing_file');
 return token;
}
async function owned(marker,token){
 try{
  await verifyPrivatePath(marker,false);
  const value=JSON.parse(await readFile(marker,'utf8'));
  return value?.version===1&&value.tokenSHA256===digest(token);
 }catch(error){if(error?.code==='ENOENT')return false;throw fail('ownership_file');}
}
// Windows can reserve an otherwise idle port. Confirm we can actually bind.
// The service must still prove ownership once it has bound the port itself.
const reserve=(port,host='127.0.0.1')=>new Promise((resolve,reject)=>{
  const probe=createServer(socket=>socket.destroy());
  probe.once('error',reject);
  probe.listen({host,port,exclusive:true},()=>{
   const endpoint=probe.address().port;
   probe.close(()=>resolve(endpoint));
  });
 });
// A machine-local receipt keeps the same address across restarts. Never
// derive a listener from a synced URL or search neighbouring services.
async function privatePort(marker,restore){
 try{
  await verifyPrivatePath(marker,false);
  const receipt=JSON.parse(await readFile(marker,'utf8'));
  const port=receipt.loopbackPort??18782;
  const origin=receipt.originPort??port;
  if(receipt.version!==1||![port,origin].every(p=>Number.isInteger(p)&&p>=1024&&p<=65535&&p!==8782))throw fail('ownership_file');
  return {port,origin,receipt};
 }catch(error){
  if(error.code!=='ENOENT')throw fail('ownership_file');
  if(restore)return {port:18782}; // the ownership check will reject a missing receipt
 }
 // Ask the OS for a free port if the preferred address is taken. Verify
 // proof of possession again after binding, before returning any token.
 try{return {port:await reserve(18782)};}
 catch(error){if(error.code!=='EADDRINUSE'&&error.code!=='EACCES')throw error;return {port:await reserve(0)};}
}
async function rememberOwner(marker,token,loopbackPort,originPort){
 let handle;
 try{handle=await open(marker,'wx',0o600);}
 catch(error){if(error?.code==='EEXIST'&&await owned(marker,token))return;throw fail('ownership_file');}
 try{await restrictPrivatePath(marker,false);await handle.writeFile(JSON.stringify({version:1,tokenSHA256:digest(token),...(loopbackPort?{loopbackPort}:{}),...(originPort?{originPort}:{})})+'\n');await handle.sync();}
 finally{await handle.close();}
}
// Called only after the supervisor acquired this store's exclusive lock and
// the newly bound service proved possession. Preserve the identity used by
// existing Reader conversations and pending operations across port changes.
async function moveReceipt(marker,token,previous,loopbackPort){
 const tmp=marker+'.'+randomBytes(12).toString('hex')+'.tmp';
 try{
  await rememberOwner(tmp,token,loopbackPort,previous.origin);
  const current=await privatePort(marker,true);
  if(current.receipt?.tokenSHA256!==digest(token)||current.port!==previous.port||current.origin!==previous.origin)
   throw fail('ownership_file');
  await rename(tmp,marker);
 }finally{await unlink(tmp).catch(()=>{});}
}
// Windows' process.env ignores case on the main thread, but a Worker
// receives a case-sensitive copy. Resolve duplicates before applying the
// private pairing override. In particular SystemRoot and Path are common.
export function desktopEnvironment(env,platform=process.platform){
 if(platform!=='win32')return {...env};
 const result=Object.create(null);
 for(const [key,value] of Object.entries(env)){
  const canonical=key.toUpperCase();
  if(key===canonical||!Object.hasOwn(result,canonical))result[canonical]=value;
 }
 return result;
}
async function start(input){
 if(!input||!['connect','resume','recover','restore'].includes(input.mode)||!Number.isSafeInteger(input.parentPid)||input.parentPid<1)throw fail('unsupported');
 if(Number(process.versions.node.split('.')[0])<24)throw fail('runtime');
 // A main-owned worker shares the host cwd. Resolve the packaged paths the
 // same way as the standalone launcher, without changing the host directory.
 if(desktopPort&&input.parentPid!==process.pid)throw fail('unsupported');
 if(desktopPort&&process.platform==='win32'){
  // Worker env is an isolated, case-sensitive copy even on Windows.
  const canonical=desktopEnvironment(process.env);
  for(const key of Object.keys(process.env))if(key!==key.toUpperCase())delete process.env[key];
  Object.assign(process.env,canonical);
 }
 const primary=loadBridgeEnvironment(process.env,{cwd:desktopPort?defaultProjectRoot:process.cwd()});
 if(desktopPort&&primary.projectRoot!==defaultProjectRoot)return {type:'standalone'};
 const originalUrl=`http://${primary.host==='::1'?'[::1]':primary.host}:${primary.port}`;
 const initial=input.mode==='connect'&&input.initial===true&&input.expectedUrl==='http://127.0.0.1:8782'&&!input.token;
 let privateRoute=input.mode==='recover'||input.mode==='restore';
 // Only a verified user-initiated repair may isolate an existing custom
 // loopback listener. Neither automatic resume nor a typed URL can take it over.
 if(privateRoute){
  if(typeof input.expectedUrl!=='string'||!/^http:\/\/(?:127\.0\.0\.1|\[::1\]):[1-9]\d{0,4}$/.test(input.expectedUrl)||
     +input.expectedUrl.split(':').at(-1)>65535)throw fail('custom_address');
 }else if(input.expectedUrl!==originalUrl&&!initial)throw fail('custom_address');
 if(initial){
  // First contact starts with no plugin credential. A live listener must
  // prove it owns the local file and supports the bundled login flow.
  try{
   if(await health(originalUrl)){
    const token=await readToken(primary.tokenFile);
    if(await health(originalUrl,token,true))return {type:'ready',url:originalUrl,token,started:false};
   }
   await reserve(primary.port,primary.host);
  }catch(error){
   if(!['port_occupied','pairing_file'].includes(error.setupCode)&&!['EADDRINUSE','EACCES'].includes(error.code))throw error;
   privateRoute=true;
  }
 }
 const privateRoot=join(primary.dataRoot,'desktop-private-v1');
 const record=privateRoute?await privatePort(join(privateRoot,'desktop-owner-v1.json'),input.mode==='restore'):null;
 let port=record?.port||0;
 const movingAllowed=record?.receipt&&(input.mode==='recover'||initial||input.mode==='restore'&&input.allowRebind===true);
 // A foreign Bridge may still own all of its state and pending requests.
 // Keep every writable path (including lock, bindings and API settings) apart.
 const config=privateRoute?resolveBridgeConfig({
  SIYUAN_BRIDGE_PROJECT_ROOT:defaultProjectRoot,SIYUAN_BRIDGE_DATA_DIR:privateRoot,
  SIYUAN_BRIDGE_HOST:'127.0.0.1',SIYUAN_BRIDGE_PORT:String(port),HERMES_STUDIO_TOKEN_FILE:primary.studioTokenFile
 }):primary;
 let url=privateRoute?'http://127.0.0.1:'+port:originalUrl;
 if(privateRoute&&(url===originalUrl||url===input.expectedUrl))throw fail('custom_address');
 if(input.mode==='recover'&&!await health(input.expectedUrl))throw fail('setup_failed');
 const marker=join(config.dataRoot,'desktop-owner-v1.json');
 const ready=(token,started)=>({type:'ready',url,token,started,...(privateRoute?{recoveryId:digest(token),...(port!==18782?{allocated:true}:{}),
  ...(record?.origin&&record.origin!==port?{pairingOrigin:'http://127.0.0.1:'+record.origin}:{})}:{})});
 if(input.mode==='restore'){
  if(!/^[a-f0-9]{64}$/.test(input.token||''))return {type:'skipped'};
  try{
   const local=await readToken(config.tokenFile,true);
   if(digest(local)!==input.token||!await owned(marker,local))return {type:'skipped'};
  }catch{return {type:'skipped'};}
 }
 // A synced setting alone cannot start a service. Older versions did not
 // create receipts. Recognize their matching local file only on a live port.
 if(input.mode==='resume'){
  if(typeof input.token!=='string'||!input.token)return {type:'skipped'};
  if(!await owned(marker,input.token)){
   try{await lstat(marker);return {type:'skipped'};}catch(error){if(error?.code!=='ENOENT')return {type:'skipped'};}
   try{
    if(await readToken(config.tokenFile)===input.token&&await health(url))return ready(input.token,false);
   }catch{/* An unverifiable pre-receipt installation stays manual. */}
   return {type:'skipped'};
  }
  if(await readToken(config.tokenFile)!==input.token)return {type:'skipped'};
 }
 send({type:'progress',stage:'checking'});
 try{
  if(await health(url)){
   const token=await readToken(config.tokenFile,privateRoute);
   if(privateRoute&&!await owned(marker,token)||(privateRoute||initial)&&!await health(url,token,initial))throw fail('port_occupied');
   return ready(token,false);
  }
  if(movingAllowed)await reserve(port);
 }catch(error){
  if(!movingAllowed||error.setupCode!=='port_occupied'&&!['EADDRINUSE','EACCES'].includes(error.code))throw error;
  // A stale address alone is not permission to migrate a pairing. Check
  // both local files before asking the OS for a free, private loopback port.
  const local=await readToken(config.tokenFile,true);
  if(record.receipt.tokenSHA256!==digest(local)||!await owned(marker,local))throw fail('ownership_file');
  port=await reserve(0);
  url='http://127.0.0.1:'+port;
  if(port===record.port||port===8782||url===originalUrl||url===input.expectedUrl)throw fail('port_occupied');
  config.port=port;
 }
 send({type:'progress',stage:'pairing'});
 try{
  if(!privateRoute&&inlineBridgeCapability())await preparePrivateParent(marker);
  else if(input.mode!=='restore')await setupBridgeToken({tokenFile:config.tokenFile});
 }catch{throw fail('pairing_file');}
 const token=await readToken(config.tokenFile,privateRoute);
 if(input.mode==='restore'&&digest(token)!==input.token)throw fail('ownership_file');
 // Do not replace a damaged receipt or a different pairing to make setup work.
 try{await lstat(marker);if(!await owned(marker,token))throw fail('ownership_file');}
 catch(error){if(error?.code!=='ENOENT')throw error;}
 send({type:'progress',stage:'starting'});
 const childEnv=desktopEnvironment(process.env);
 if(privateRoute){
  delete childEnv.SIYUAN_BRIDGE_TOKEN;
  childEnv.SIYUAN_BRIDGE_TOKEN_FILE=config.tokenFile;
 }
 // Use only the packaged service in the desktop worker. Config paths are
 // absolute before handoff. A custom project keeps its own process and cwd.
 let threaded=config.projectRoot===defaultProjectRoot&&(!!desktopPort||config.projectRoot===process.cwd());
 let started=false,stopped=false,needsStandalone=false;
 const ownerOrigin=typeof input.ownerOrigin==='string'&&/^https?:\/\/(?:127\.0\.0\.1|localhost):[1-9]\d{3,4}$/.test(input.ownerOrigin)
  ? input.ownerOrigin : undefined;
 // A main-owned monitor receives only the verified launch environment,
 // never the renderer request or its pairing token. Closing this port before
 // commit stops the service and releases its lock even when setup crashes.
 const monitored=()=>new Promise(resolve=>{
  control.on('message',message=>{
   if(message==='started')started=true;
   else {needsStandalone=message==='standalone';resolve();}
  });
  control.once('close',resolve);
  const {options,health}=supervisorLaunch(config,childEnv);
  control.postMessage({lockPath:config.lockPath,env:options.env,health,young:resourceLimits.maxYoungGenerationSizeMb,ownerOrigin});
 });
 const local=()=>runSupervisor({config,logger:{},spawnChild:()=>{
  const launch=supervisorLaunch(config,childEnv);started=true;
  if(ownerOrigin)launch.args.push('--desktop-owner',ownerOrigin);
  if(threaded){
   try{
    const worker=new Worker(launch.args[0],{
     // History pages create many short-lived strings. Collect them sooner
     // in the embedded service without reducing the old-generation budget
     // for live sessions or overriding a smaller host default.
     resourceLimits:desktopPort && resourceLimits.maxYoungGenerationSizeMb>12
      ? {maxYoungGenerationSizeMb:12} : undefined,
     argv:launch.args.slice(1),env:launch.options.env,execArgv:[],stdout:true,stderr:true
    });
    worker.stdout.resume();worker.stderr.resume();
    // A failed thread is retired before the existing backoff/restart loop
    // creates the fallback process. Never run two services against one store.
    // An embedded monitor must never orphan a subprocess if the app exits.
    // Restart its isolated service via the same supervisor/backoff policy.
    const retire=()=>{if(!desktopPort)threaded=false;};
    worker.once('error',retire);
    worker.once('exit',retire);
    return {once:(...args)=>worker.once(...args),killed:false,kill(){
     this.killed=true;
     void worker.terminate().catch(()=>{});
    }};
   }catch(error){
    if(desktopPort){
     // No service handle was created. Complete the transfer only after
     // runSupervisor's finally has released the exclusive store lock.
     needsStandalone=true;
     throw error;
    }
    threaded=false;
   }
  }
  const child=spawn(process.execPath,launch.args,{...launch.options,stdio:'ignore'});
  child.on('error',()=>process.emit('SIGTERM'));
  return child;
 }});
 const supervisor=(control?monitored():local()).catch(()=>{}).finally(()=>{stopped=true;});
 const stop=()=>{if(control)control.postMessage('stop');else if(started&&!stopped)process.emit('SIGTERM');};
 const deadline=Date.now()+12000;
 try{
  while((control&&!started&&!stopped)||!await health(url,privateRoute||initial?token:undefined,initial)){
   if(stopped&&needsStandalone)return {type:'standalone'};
   if(stopped||Date.now()>deadline)throw fail('start_failed');
   await new Promise(resolve=>setTimeout(resolve,200));
  }
  if(started){
   if(record&&record.port!==port)await moveReceipt(marker,token,record,port);
   else await rememberOwner(marker,token,privateRoute&&port!==18782?port:undefined);
   control?.postMessage('commit');
   const parentWatch=desktopPort?undefined:setInterval(()=>{
    try{process.kill(input.parentPid,0);}catch(error){if(error?.code==='ESRCH')stop();}
   },2000);
   supervisor.finally(()=>{clearInterval(parentWatch);if(!desktopPort&&process.connected)process.disconnect();});
  }
  if(privateRoute&&!started&&!await owned(marker,token))throw fail('ownership_file');
  return ready(token,started);
 }catch(error){stop();await supervisor;throw error;}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 // Unref the parent channel after setup. No renderer, connection dialog or
 // parent polling timer is required for a running desktop supervisor.
 if(desktopPort){
  const close=()=>{control?.close();desktopPort.close();};
  const timer=setTimeout(close,5000);
  desktopPort.once('message',async input=>{
   clearTimeout(timer);
   try{send(await start(input));}
   catch(error){send({type:'error',code:error?.setupCode||'setup_failed'});}
   finally{close();}
  });
 }
 // Direct command execution cannot print a credential or start a service.
 else if(!process.send)process.exitCode=1;
 else{
  const timer=setTimeout(()=>{process.disconnect();},5000);
  process.once('message',async input=>{
   clearTimeout(timer);
   try{const result=await start(input);send(result);if(!result.started&&process.connected)process.disconnect();}
   catch(error){send({type:'error',code:error?.setupCode||'setup_failed'});if(process.connected)process.disconnect();}
  });
 }
}
