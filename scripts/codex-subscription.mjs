// The browser, OAuth callback and credential store belong to the official
// Codex binary. No auth URL, callback code or token passes through SiYuan.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { pipeline } from 'node:stream/promises';

// Immutable @openai/codex@0.180.0-win32-{x64,arm64} on npm. Pin the compressed
// tarball AND the exact byte range of vendor/<target>/bin/codex.exe. No
// archive paths, links, npm scripts, or other executables are ever installed.
const pins = {
  x64: {
    bytes:173135347, offset:98622976, size:412357936, max:516000000,
    integrity:'d2lvL89PG2IqUOoF66EeGOUP9swhXcXDrjcEUqf0oEwa6jUWbGGpi6pnZWugr4UsqsHNcPgMlA5JnHINRH6g0Q==',
    sha256:'1ced3037c27ab68bd7e53e7ef5801293fea743ec7474b6318d2788c8d0bbf9a2',
  },
  arm64: {
    bytes:160998024, offset:91899904, size:348007728, max:445000000,
    integrity:'Xgm/yL/aXoyP3AGMPKCGf7n0MK6svAjEr9KZCjodbGnhESTLEpxgw13Qotc4swycbqmRVLOTMvArq/jrVOFbcw==',
    sha256:'f2e2da1d579b6e5793345761d3344b82fabd907974ce3bc8e5764f2c80ea6e8b',
  },
};

export async function verifyDownload(response, destination, pin, signal) {
  const length=response.headers.get('content-length');
  if (response.status!==200 || !response.body || length!==null && Number(length)!==pin.bytes) {
    await response.body?.cancel();
    throw Error('Unexpected Codex download');
  }
  const {createGunzip}=await import('node:zlib');
  const archive=createHash('sha512'),binary=createHash('sha256');
  let received=0, position=0;
  async function* checkSize(input) {
    for await (const chunk of input) {
      received+=chunk.length;
      if(received>pin.bytes)throw Error('Codex download too large');
      archive.update(chunk);
      yield chunk;
    }
  }
  async function* selectBinary(input) {
    for await (const chunk of input) {
      const start=Math.max(0,pin.offset-position);
      const end=Math.min(chunk.length,pin.offset+pin.size-position);
      position+=chunk.length;
      if(position>pin.max)throw Error('Unexpected decompressed length');
      if(end>start){
        const piece=chunk.subarray(start,end);
        binary.update(piece);
        yield piece;
      }
    }
  }
  const partial=destination+'.part';
  try {
    await pipeline(response.body,checkSize,createGunzip({chunkSize:65536}),selectBinary,
      createWriteStream(partial,{flags:'wx',mode:0o600}),{signal});
    if(received!==pin.bytes || position<pin.offset+pin.size ||
       archive.digest('base64')!==pin.integrity || binary.digest('hex')!==pin.sha256)
      throw Error('Codex package verification failed');
    signal.throwIfAborted();
    await rename(partial,destination);
  } finally { await rm(partial,{force:true}); }
}

async function directory(path,create=false){
  if(create)await mkdir(path,{recursive:true,mode:0o700});
  try {
    if(!(await lstat(path)).isDirectory())throw Error('Invalid Codex directory');
    return true;
  }catch(error){if(!create&&error.code==='ENOENT')return false;throw error;}
}

function installer(root,arch,fetchImpl){
  const pin=pins[arch],folder=join(root,'0.180.0-'+arch),exe=join(folder,'codex.exe');
  let verified;
  async function check(signal){
    if(!await directory(folder))return false;
    const stat=await lstat(exe,{bigint:true}).catch(error=>{if(error.code!=='ENOENT')throw error;});
    if(!stat||!stat.isFile()||stat.size!==BigInt(pin.size))return false;
    // Recheck the file on first use and after replacement, not once per chapter.
    const stamp=[stat.dev,stat.ino,stat.birthtimeNs,stat.ctimeNs,stat.mtimeNs].join('/');
    if(verified!==stamp){
      const hash=createHash('sha256');
      for await (const chunk of createReadStream(exe,{signal}))hash.update(chunk);
      if(hash.digest('hex')!==pin.sha256)return false;
      verified=stamp;
    }
    return true;
  }
  return async (signal,allowDownload)=>{
    signal.throwIfAborted();
    if(await check(signal))return exe;
    if(!allowDownload)throw Error('Missing verified Codex binary');
    await directory(folder,true);
    const temp=await mkdtemp(join(folder,'download-'));
    try{
      const response=await fetchImpl('https://registry.npmjs.org/@openai/codex/-/codex-0.180.0-win32-'+arch+'.tgz',
        {signal,credentials:'omit',redirect:'error'});
      const file=join(temp,'binary');
      await verifyDownload(response,file,pin,signal);
      signal.throwIfAborted();
      await rename(file,exe);
      return exe;
    }finally{await rm(temp,{recursive:true,force:true,maxRetries:2});}
  };
}

function accountCommand(spawn,file,home,env,action,signal){
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    // Login's stderr can contain a one-time browser link. Never capture it.
    const child=spawn(file,[action,'-c','cli_auth_credentials_store="file"'],{
      env:{...env,CODEX_HOME:home},cwd:home,windowsHide:true,shell:false,stdio:'ignore',
    });
    const abort=()=>child.kill('SIGKILL');
    signal.addEventListener('abort',abort,{once:true});
    const end=code=>{
      signal.removeEventListener('abort',abort);
      if(code===0&&!signal.aborted)resolve();
      else reject(Error('Codex account command did not finish'));
    };
    child.once('error',end);
    child.once('close',end);
    if(signal.aborted)abort();
  });
}

export function createSubscription({env,arch,platform,spawnImpl,fetchImpl=fetch,install}){
  const local=Object.entries(env).find(([key])=>key.toUpperCase()==='LOCALAPPDATA')?.[1];
  if(platform!=='win32'||!Object.hasOwn(pins,arch)||!local||!isAbsolute(local))return;
  const root=join(local,'siyuan-ai-collab','codex-subscription');
  const profile=join(root,'account');
  const executable=install??installer(root,arch,fetchImpl);
  const stamp='.reading-account-v1';
  async function linked(){
    if(!await directory(root)||!await directory(profile))return false;
    const path=join(profile,stamp);
    const stat=await lstat(path);
    if(!stat.isFile()||stat.size!==6||await readFile(path,'utf8')!=='owned\n')
      throw Error('Unrecognized Codex profile');
    return true;
  }
  // Never fall through to a different account when an active installation breaks.
  async function current(signal){
    if(!await linked())return;
    return {file:await executable(signal,false),home:profile};
  }
  async function change(action,signal,childEnv,validate){
    await directory(root,true);
    const file=await executable(signal,action==='prepare');
    signal.throwIfAborted();
    if(action==='prepare')return 'ready';
    const active=await linked();
    if(action==='disconnect'){
      if(active){
        await accountCommand(spawnImpl,file,profile,childEnv,'logout',signal);
        await rm(profile,{recursive:true,force:true,maxRetries:2});
      }
      return 'disconnected';
    }
    // Only publish a login after verifying its ChatGPT owner and reading the
    // model list. Cancellation or refusal leaves the previous selection intact.
    if(active)throw Error('Disconnect the existing subscription first');
    const pending=await mkdtemp(join(root,'login-'));
    try{
      await accountCommand(spawnImpl,file,pending,childEnv,'login',signal);
      await validate({file,home:pending});
      signal.throwIfAborted();
      await writeFile(join(pending,stamp),'owned\n',{flag:'wx',mode:0o600});
      signal.throwIfAborted();
      await rename(pending,profile);
      return 'connected';
    }finally{await rm(pending,{recursive:true,force:true,maxRetries:2});}
  }
  return {current,change,linked};
}
