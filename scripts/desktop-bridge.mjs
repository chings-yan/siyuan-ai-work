// Desktop-only bootstrap. Secrets travel over the parent IPC channel, never argv,
// environment, stdout, the DOM, or the package. The existing Bridge owns all data.
import {readFile,open,lstat} from 'node:fs/promises';
import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {spawn} from 'node:child_process';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadBridgeEnvironment,inlineBridgeCapability,resolveBridgeConfig,defaultProjectRoot} from './bridge-config.mjs';
import {setupBridgeToken,preparePrivateParent} from './pair.mjs';
import {verifyPrivatePath,restrictPrivatePath} from './ekko-private-file.mjs';
import {runSupervisor,supervisorLaunch} from './bridge-supervisor.mjs';

const fail=code=>Object.assign(new Error(code),{setupCode:code});
const digest=token=>createHash('sha256').update(token).digest('hex');
const send=message=>{if(process.connected)process.send(message,()=>{});};
async function health(url,proofToken){
 try{
  const nonce=proofToken?randomBytes(32).toString('hex'):'';
  const response=await fetch(url+'/health',{redirect:'error',signal:AbortSignal.timeout(1200),
   headers:nonce?{'X-Siyuan-Desktop-Challenge':nonce}:{}});
  const body=await response.json();
  if(!response.ok||body?.ok!==true||body?.service!=='siyuan-ai-collab-bridge')throw fail('port_occupied');
  if(proofToken){
   const proof=response.headers.get('x-siyuan-desktop-proof')||'';
   const expected=createHmac('sha256',proofToken).update('desktop-health-v1:'+nonce).digest();
   if(!/^[a-f0-9]{64}$/.test(proof)||!timingSafeEqual(expected,Buffer.from(proof,'hex')))throw fail('port_occupied');
  }
  return true;
 }catch(error){
  if(error?.cause?.code==='ECONNREFUSED')return false;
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
async function rememberOwner(marker,token){
 let handle;
 try{handle=await open(marker,'wx',0o600);}
 catch(error){if(error?.code==='EEXIST'&&await owned(marker,token))return;throw fail('ownership_file');}
 try{await restrictPrivatePath(marker,false);await handle.writeFile(JSON.stringify({version:1,tokenSHA256:digest(token)})+'\n');await handle.sync();}
 finally{await handle.close();}
}
async function start(input){
 if(!input||!['connect','resume','recover','restore'].includes(input.mode)||!Number.isSafeInteger(input.parentPid)||input.parentPid<1)throw fail('unsupported');
 if(Number(process.versions.node.split('.')[0])<24)throw fail('runtime');
 const primary=loadBridgeEnvironment();
 const originalUrl=`http://${primary.host==='::1'?'[::1]':primary.host}:${primary.port}`;
 if(input.expectedUrl!==originalUrl)throw fail('custom_address');
 const privateRoute=input.mode==='recover'||input.mode==='restore';
 // A foreign Bridge may still own all of its state and pending requests.
 // Keep every writable path (including lock, bindings and API settings) apart.
 const config=privateRoute?resolveBridgeConfig({
  SIYUAN_BRIDGE_PROJECT_ROOT:defaultProjectRoot,SIYUAN_BRIDGE_DATA_DIR:join(primary.dataRoot,'desktop-private-v1'),
  SIYUAN_BRIDGE_HOST:'127.0.0.1',SIYUAN_BRIDGE_PORT:'18782',HERMES_STUDIO_TOKEN_FILE:primary.studioTokenFile
 }):primary;
 const url=privateRoute?'http://127.0.0.1:18782':originalUrl;
 if(privateRoute&&(primary.host!=='127.0.0.1'||url===originalUrl))throw fail('custom_address');
 if(input.mode==='recover'&&!await health(originalUrl))throw fail('setup_failed');
 const marker=join(config.dataRoot,'desktop-owner-v1.json');
 const ready=(token,started)=>({type:'ready',url,token,started,...(privateRoute?{recoveryId:digest(token)}:{})});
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
 if(await health(url)){
  const token=await readToken(config.tokenFile,privateRoute);
  if(privateRoute&&(!await owned(marker,token)||!await health(url,token)))throw fail('port_occupied');
  return ready(token,false);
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
 const childEnv={...process.env};
 if(privateRoute){
  delete childEnv.SIYUAN_BRIDGE_TOKEN;
  childEnv.SIYUAN_BRIDGE_TOKEN_FILE=config.tokenFile;
 }
 let started=false,stopped=false;
 const supervisor=runSupervisor({config,logger:{},spawnChild:()=>{
  const launch=supervisorLaunch(config,childEnv);started=true;
  if(typeof input.ownerOrigin==='string'&&/^https?:\/\/(?:127\.0\.0\.1|localhost):[1-9]\d{3,4}$/.test(input.ownerOrigin))
   launch.args.push('--desktop-owner',input.ownerOrigin);
  const child=spawn(process.execPath,launch.args,{...launch.options,stdio:'ignore'});
  child.on('error',()=>process.emit('SIGTERM'));
  return child;
 }}).catch(()=>{}).finally(()=>{stopped=true;});
 const stop=()=>{if(started&&!stopped)process.emit('SIGTERM');};
 const deadline=Date.now()+12000;
 try{
  while(!await health(url,privateRoute?token:undefined)){
   if(stopped||Date.now()>deadline)throw fail('start_failed');
   await new Promise(resolve=>setTimeout(resolve,200));
  }
  if(started){
   await rememberOwner(marker,token);
   const parentWatch=setInterval(()=>{
    try{process.kill(input.parentPid,0);}catch(error){if(error?.code==='ESRCH')stop();}
   },2000);
   supervisor.finally(()=>{clearInterval(parentWatch);if(process.connected)process.disconnect();});
  }
  if(privateRoute&&!started&&!await owned(marker,token))throw fail('ownership_file');
  return ready(token,started);
 }catch(error){stop();await supervisor;throw error;}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 // Direct command execution cannot print a credential or start a service.
 if(!process.send)process.exitCode=1;
 else{
  const timer=setTimeout(()=>{process.disconnect();},5000);
  process.once('message',async input=>{
   clearTimeout(timer);
   try{const result=await start(input);send(result);if(!result.started&&process.connected)process.disconnect();}
   catch(error){send({type:'error',code:error?.setupCode||'setup_failed'});if(process.connected)process.disconnect();}
  });
 }
}
