import test from 'node:test';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {mkdtemp,readFile,writeFile,readdir,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
// @ts-expect-error runtime packaging helper
import {prepareDistribution} from '../scripts/package.mjs';
// @ts-expect-error Bridge permission helpers are shipped as native ESM.
import {restrictPrivatePath} from '../scripts/bridge-private-file.mjs';
import {createServer} from 'node:http';
import {once} from 'node:events';

async function fixture(t:any){
 const home=await mkdtemp(join(tmpdir(),'hermes-desktop-'));
 const server=createServer();server.listen(0,'127.0.0.1');await once(server,'listening');
 const port=(server.address() as any).port;await new Promise<void>(r=>server.close(()=>r()));
 const workers:any[]=[];
 t.after(async()=>{
  // After an explicit SIGTERM the child can have a signalCode but no exitCode.
  // Guard against waiting for a second exit event during fixture cleanup.
  for(const child of workers)if(child.exitCode===null&&child.signalCode===null){
   const exited=once(child,'exit');
   child.kill('SIGTERM');
   await exited;
  }
  await rm(home,{recursive:true,force:true});
 });
 const start=async(mode='connect',token='',extra:Record<string,string>={},script:string|URL=new URL('../scripts/desktop-bridge.mjs',import.meta.url),input:Record<string,unknown>={})=>{
  const child=fork(script,[],{silent:true,execArgv:[],env:{PATH:process.env.PATH,HOME:home,USERPROFILE:home,SystemRoot:process.env.SystemRoot,LOCALAPPDATA:home,SIYUAN_BRIDGE_DATA_DIR:join(home,'state'),SIYUAN_BRIDGE_PORT:String(port),...extra}});
  workers.push(child);let logs='';child.stdout?.on('data',b=>logs+=b);child.stderr?.on('data',b=>logs+=b);
  const messages:any[]=[];
  const result=await new Promise<any>(resolve=>{
   const timer=setTimeout(()=>resolve({type:'timeout'}),15000);
   child.on('message',(msg:any)=>{messages.push(msg);if(msg.type==='ready'||msg.type==='error'||msg.type==='skipped'){clearTimeout(timer);resolve(msg);}});
   child.on('exit',code=>{clearTimeout(timer);resolve({type:'exit',code});});
   child.send({mode,token,parentPid:process.pid,expectedUrl:`http://127.0.0.1:${port}`,...input},()=>{});
  });
  return {child,result,messages,logs:()=>logs};
 };
 return {home,port,start};
}
test('desktop setup starts the real Bridge service and reuses pairing without changing pending data',async t=>{
 const f=await fixture(t),a=await f.start();
 assert.equal(a.result.type,'ready','automatic setup must return a verified running Bridge');
 assert.equal(a.result.url,`http://127.0.0.1:${f.port}`);
 assert.match(a.result.token,/^[a-f0-9]{64}$/);
 assert.equal((await (await fetch(a.result.url+'/health')).json()).service,'siyuan-ai-collab-bridge');
 const token=await readFile(join(f.home,'state','bridge-token'));
 await writeFile(join(f.home,'state','pending-unknown.json'),'synthetic unresolved record');
 const b=await f.start();assert.equal(b.result.type,'ready');assert.equal(b.result.started,false);
 assert.equal(b.result.token,a.result.token);
 assert.deepEqual(await readFile(join(f.home,'state','bridge-token')),token);
 assert.equal(await readFile(join(f.home,'state','pending-unknown.json'),'utf8'),'synthetic unresolved record');
 assert.doesNotMatch(a.logs()+b.logs(),new RegExp(a.result.token));
});
test('the plugin embeds an executable companion; importing bundled helpers cannot prepare files on resume',async t=>{
 const f=await fixture(t);
 const distribution=await prepareDistribution(fileURLToPath(new URL('..',import.meta.url)));
 assert.ok(distribution.plugin.has('bridge/scripts/desktop-bridge.mjs'));
 for(const [path,bytes] of distribution.companion){
  assert.deepEqual(distribution.plugin.get('bridge/'+path),bytes);
  const target=join(f.home,'plugin','bridge',path);await mkdir(dirname(target),{recursive:true});await writeFile(target,bytes);
 }
 const script=join(f.home,'plugin','bridge','scripts','desktop-bridge.mjs');
 const skipped=await f.start('resume','a'.repeat(64),{},script);
 assert.equal(skipped.result.type,'skipped');
 assert.deepEqual(await readdir(f.home),['plugin'],'no CLI entry point may run just because it was bundled');
 const connected=await f.start('connect','',{},script);
 assert.equal(connected.result.type,'ready');
 assert.equal((await (await fetch(connected.result.url+'/health')).json()).ok,true);
});
test('startup resume never prepares a different computer or an unowned Bridge',async t=>{
 const f=await fixture(t),a=await f.start('resume','a'.repeat(64));
 assert.equal(a.result.type,'skipped');assert.deepEqual(await readdir(f.home),[]);
});
test('occupied port refuses automatic setup without creating private state',async t=>{
 const f=await fixture(t),server=createServer((_q,r)=>{r.setHeader('Content-Type','application/json');r.end('{"ok":true,"service":"unrelated"}');});
 server.listen(f.port,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const a=await f.start();assert.equal(a.result.type,'error');assert.equal(a.result.code,'port_occupied');
 assert.deepEqual(await readdir(f.home),[]);
});
test('resume restarts only the locally owned pairing and never overwrites corrupted credentials',async t=>{
 const f=await fixture(t),a=await f.start();assert.equal(a.result.type,'ready');
 const marker=await readFile(join(f.home,'state','desktop-owner-v1.json'));
 a.child.kill('SIGTERM');await once(a.child,'exit');
 const rejected=await f.start('resume','d'.repeat(64));assert.equal(rejected.result.type,'skipped');
 const resumed=await f.start('resume',a.result.token);assert.equal(resumed.result.type,'ready');assert.equal(resumed.result.started,true);
 assert.equal(resumed.result.token,a.result.token);assert.deepEqual(await readFile(join(f.home,'state','desktop-owner-v1.json')),marker);
 resumed.child.kill('SIGTERM');await once(resumed.child,'exit');
 await writeFile(join(f.home,'state','bridge-token'),'corrupt synthetic token');
 const broken=await f.start();assert.equal(broken.result.type,'error');assert.equal(broken.result.code,'pairing_file');
 assert.equal(await readFile(join(f.home,'state','bridge-token'),'utf8'),'corrupt synthetic token');
 assert.deepEqual(await readFile(join(f.home,'state','desktop-owner-v1.json')),marker);
});
test('environment with a different endpoint cannot silently start another Bridge',async t=>{
 const f=await fixture(t),a=await f.start('connect','',{SIYUAN_BRIDGE_PORT:String(f.port===65535?f.port-1:f.port+1)});
 assert.equal(a.result.type,'error');assert.equal(a.result.code,'custom_address');
 assert.deepEqual(await readdir(f.home),[]);
});

test('desktop bootstrap pairs with the running Bridge configuration even when the default file is stale',async t=>{
 const f=await fixture(t),file=join(f.home,'state','bridge-token');
 await mkdir(dirname(file),{mode:0o700});
 const stale='a'.repeat(64),configured='d'.repeat(64);
 await writeFile(file,stale,{mode:0o600});
 if(process.platform==='win32'){await restrictPrivatePath(dirname(file),true);await restrictPrivatePath(file,false);}
 const env={SIYUAN_BRIDGE_TOKEN:configured};
 const a=await f.start('connect','',env);
 assert.equal(a.result.type,'ready');
 const auth=async(token:string)=>fetch(a.result.url+'/connections',{headers:{'X-Siyuan-Collab-Token':token}});
 assert.equal((await auth(stale)).status,401);
 assert.equal((await auth(a.result.token)).status,200,'helper pairing must work on /connections');
 assert.equal(await readFile(file,'utf8'),stale);
 const b=await f.start('connect','',env);
 assert.equal(b.result.started,false);
 assert.equal((await auth(b.result.token)).status,200);
 assert.ok(![a.logs(),b.logs()].some(s=>s.includes(stale)||s.includes(configured)));
 a.child.kill('SIGTERM');await once(a.child,'exit');
 const resumed=await f.start('resume',configured,env);
 assert.equal(resumed.result.type,'ready');
 assert.equal((await auth(resumed.result.token)).status,200);
});

test('inline pairing does not create an unrelated credential and explicit file selection still wins',async t=>{
 const f=await fixture(t),env={SIYUAN_BRIDGE_TOKEN:'e'.repeat(64)};
 const a=await f.start('connect','',env);
 assert.equal(a.result.type,'ready');
 assert.ok(a.result.token===env.SIYUAN_BRIDGE_TOKEN);
 assert.ok(!(await readdir(join(f.home,'state'))).includes('bridge-token'));
 const second=await fixture(t),explicit=join(second.home,'explicit');
 await writeFile(explicit,'f'.repeat(64),{mode:0o600});
 if(process.platform==='win32'){
  await restrictPrivatePath(second.home,true);
  await restrictPrivatePath(explicit,false);
 }
 const b=await second.start('connect','',{...env,SIYUAN_BRIDGE_TOKEN_FILE:explicit});
 assert.equal(b.result.type,'ready');
 assert.ok(b.result.token==='f'.repeat(64));
 assert.equal((await fetch(b.result.url+'/connections',{headers:{'X-Siyuan-Collab-Token':b.result.token}})).status,200);
});

test('a pre-receipt desktop may recognize an existing local pairing but never starts it on resume',async t=>{
 const f=await fixture(t);
 const token='d'.repeat(64),dir=join(f.home,'state');
 await mkdir(dir,{mode:0o700});await writeFile(join(dir,'bridge-token'),token,{mode:0o600});
 if(process.platform==='win32'){await restrictPrivatePath(dir,true);await restrictPrivatePath(join(dir,'bridge-token'),false);}
 assert.equal((await f.start('resume',token)).result.type,'skipped');
 const server=createServer((_req,res)=>res.end(JSON.stringify({ok:true,service:'siyuan-ai-collab-bridge'})));
 server.listen(f.port,'127.0.0.1');await once(server,'listening');
 try{
  assert.equal((await f.start('resume','c'.repeat(64))).result.type,'skipped');
  const found=await f.start('resume',token);
  assert.equal(found.result.type,'ready');assert.equal(found.result.started,false);
  assert.deepEqual(await readdir(dir),['bridge-token']);
 }finally{server.close();}
});
test('private desktop recovery authenticates its own listener and leaves the running Bridge untouched',async t=>{
 const f=await fixture(t);
 const a=await f.start('connect','',{SIYUAN_BRIDGE_TOKEN:'f'.repeat(64)});
 assert.equal(a.result.type,'ready');
 const before=await readFile(join(f.home,'state','desktop-owner-v1.json'),'utf8');
 const ignored=await f.start('restore','c'.repeat(64));
 assert.equal(ignored.result.type,'skipped');
 const recovered=await f.start('recover','',{SIYUAN_BRIDGE_TOKEN:'a'.repeat(64)});
 assert.equal(recovered.result.type,'ready');assert.equal(recovered.result.started,true);
 assert.equal(recovered.result.url,'http://127.0.0.1:18782');
 assert.notEqual(recovered.result.token,'a'.repeat(64));assert.notEqual(recovered.result.token,a.result.token);
 assert.match(recovered.result.recoveryId,/^[0-9a-f]{64}$/);
 const check=async(r:any)=>fetch(r.url+'/connections',{headers:{'X-Siyuan-Collab-Token':r.token}});
 assert.equal((await check(recovered.result)).status,200);
 assert.equal((await check(a.result)).status,200);
 const other=await f.start('restore','c'.repeat(64));
 assert.equal(other.result.type,'skipped');
 const reuse=await f.start('restore',recovered.result.recoveryId);
 assert.equal(reuse.result.token,recovered.result.token);
 assert.equal(reuse.result.started,false);
 assert.equal(await readFile(join(f.home,'state','desktop-owner-v1.json'),'utf8'),before);
 assert.ok(!recovered.logs().includes(recovered.result.token));
 recovered.child.kill('SIGTERM');await once(recovered.child,'exit');
 const headers:any[]=[];
 const otherListener=createServer((req,res)=>{
  headers.push(req.headers);
  res.end(JSON.stringify({ok:true,service:'siyuan-ai-collab-bridge'}));
 });
 otherListener.listen(18782,'127.0.0.1');await once(otherListener,'listening');
 try{
  assert.equal((await f.start('restore',recovered.result.recoveryId)).result.code,'port_occupied');
  assert.ok(headers.length>0);
  assert.ok(headers.every(h=>!h['x-siyuan-collab-token']));
  assert.ok(!JSON.stringify(headers).includes(recovered.result.token));
 }finally{await new Promise<void>(r=>otherListener.close(()=>r()));}
 const again=await f.start('restore',recovered.result.recoveryId);
 assert.equal(again.result.started,true);assert.equal(again.result.token,recovered.result.token);
 assert.equal((await check(a.result)).status,200);
});

for (const scenario of ['redirect', 'oversize', 'stalled-body'] as const) {
 test('desktop health probe rejects '+scenario+' without pairing or starting a second listener',async t=>{
  const f=await fixture(t);
  const paths:string[]=[];
  const server=createServer((req,res)=>{
   paths.push(req.url!);
   const healthy=JSON.stringify({ok:true,service:'siyuan-ai-collab-bridge'});
   if(scenario==='redirect'&&req.url==='/health')res.writeHead(302,{Location:'/other'});
   if(scenario==='oversize')res.write(' '.repeat(8192));
   if(scenario==='stalled-body'){res.write('{');return;}
   res.end(healthy);
  });
  server.listen(f.port,'127.0.0.1');await once(server,'listening');
  try{
   const {result}=await f.start('connect','',{SIYUAN_BRIDGE_TOKEN:'a'.repeat(64)});
   assert.deepEqual(result,{type:'error',code:'port_occupied'});
   assert.deepEqual(paths,['/health']);
   assert.deepEqual(await readdir(f.home),[]);
  }finally{
   server.closeAllConnections();
   await new Promise<void>(resolve=>server.close(()=>resolve()));
  }
 });
}

test('Windows workers use the main process case-insensitive profile and path choices',async()=>{
 // @ts-expect-error JS desktop bootstrap
 const {desktopEnvironment}=await import('../scripts/desktop-bridge.mjs');
 const mixed={Path:'search',SystemRoot:'win',PATH:'chosen',siyuan_bridge_token:'private',USERPROFILE:'home'};
 const env=desktopEnvironment(mixed,'win32');
 assert.equal(env.SYSTEMROOT,'win');assert.equal(env.PATH,'chosen');
 assert.equal(env.SIYUAN_BRIDGE_TOKEN,'private');
 delete env.SIYUAN_BRIDGE_TOKEN;
 assert.ok(!Object.keys(env).some(k=>k.toLowerCase()==='siyuan_bridge_token'));
 assert.deepEqual(desktopEnvironment(mixed,'linux'),mixed);
 assert.equal(mixed.siyuan_bridge_token,'private');
});

test('首次启动读取机器自己的监听配置，再次启动复用已验证的地址',async t=>{
 const f=await fixture(t);
 const options={SIYUAN_BRIDGE_PORT:String(f.port)};
 const first=await f.start('connect','',options,undefined,{initial:true,expectedUrl:'http://127.0.0.1:8782'});
 assert.equal(first.result.type,'ready');assert.equal(first.result.url,'http://127.0.0.1:'+f.port);
 const again=await f.start('connect','',options,undefined,{initial:true,expectedUrl:'http://127.0.0.1:8782'});
 assert.equal(again.result.token,first.result.token);
 assert.equal(again.result.started,false);
});

test('首次启动遇到两个被占用的地址，使用系统分配的端口，重开后仍识别原配对',async t=>{
 const f=await fixture(t),headers:any[]=[];
 const listeners=[];
 // The second fixed port can already belong to a real service on the test machine.
 try{
 for(const port of [f.port,18782]){
  const server=createServer((req,res)=>{
   headers.push(req.headers);
   res.end(JSON.stringify({ok:true,service:'siyuan-ai-collab-bridge'}));
  });
  server.listen(port,'127.0.0.1');await once(server,'listening');listeners.push(server);
 }
  const opts={initial:true,expectedUrl:'http://127.0.0.1:8782'};
  const first=await f.start('connect','',{SIYUAN_BRIDGE_TOKEN:'b'.repeat(64)},undefined,opts);
  assert.equal(first.result.type,'ready');assert.ok(first.result.started);
  assert.ok(first.result.allocated);assert.match(first.result.recoveryId,/^[a-f0-9]{64}$/);
  const address=new URL(first.result.url);
  assert.equal(address.hostname,'127.0.0.1');
  assert.ok(![18782,f.port].includes(Number(address.port)));
  assert.equal((await fetch(first.result.url+'/connections',{headers:{'X-Siyuan-Collab-Token':first.result.token}})).status,200);
  assert.notEqual(first.result.token,'b'.repeat(64));
  first.child.kill('SIGTERM');await once(first.child,'exit');
  const restored=await f.start('restore',first.result.recoveryId,{},undefined,{expectedUrl:opts.expectedUrl});
  assert.equal(restored.result.url,first.result.url);assert.equal(restored.result.token,first.result.token);
  assert.ok(headers.length>0&&headers.every(h=>!h['x-siyuan-collab-token']));
  assert.ok(!JSON.stringify(headers).includes(first.result.token));
 }finally{for(const server of listeners)server.close();}
});

test('已保存的旧连接可位于其他本机端口，修复和恢复都不向它发送配对信息',async t=>{
 const f=await fixture(t);
 const observed:string[]=[];
 const prior=createServer((req,res)=>{
  assert.equal(req.headers['x-siyuan-collab-token'],undefined);
  observed.push(String(req.url));res.end(JSON.stringify({ok:true,service:'siyuan-ai-collab-bridge'}));
 });
 prior.listen(0,'127.0.0.1');await once(prior,'listening');t.after(()=>prior.close());
 const expectedUrl='http://127.0.0.1:'+(prior.address() as {port:number}).port;
 const launch=(mode:string,token='',url=expectedUrl)=>f.start(mode,token,{},undefined,{expectedUrl:url});
 assert.equal((await launch('connect')).result.code,'custom_address');
 assert.equal((await launch('recover','','http://example.com:54421')).result.code,'custom_address');
 const {result}=await launch('recover');assert.equal(result.type,'ready');
 assert.notEqual(result.url,expectedUrl);
 assert.equal((await launch('restore',result.recoveryId)).result.token,result.token);
 assert.deepEqual(observed,['/health']);
});

test('upgrade rebinds only a verified private pairing when its old port is busy and preserves the first address',async t=>{
 const f=await fixture(t);
 const primary=await f.start('connect','',{SIYUAN_BRIDGE_TOKEN:'b'.repeat(64)});
 assert.equal(primary.result.type,'ready');
 const initial=await f.start('recover');
 assert.equal(initial.result.type,'ready');
 const {recoveryId,token,url}=initial.result;
 const path=join(f.home,'state','desktop-private-v1','desktop-owner-v1.json');
 const stop=async(child:any)=>{child.kill('SIGTERM');await once(child,'exit');};
 await stop(initial.child);
 const seen:any[]=[];
 const occupy=async(url:string)=>{
  const server=createServer((req,res)=>{
   seen.push({path:req.url,token:req.headers['x-siyuan-collab-token']});
   res.end('{"ok":true,"service":"siyuan-ai-collab-bridge"}');
  });
  server.listen(Number(new URL(url).port),'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 };
 await occupy(url);
 const before=await readFile(path,'utf8');
 const wrong=await f.start('restore','0'.repeat(64),{},undefined,{allowRebind:true});
 assert.equal(wrong.result.type,'skipped');assert.equal(await readFile(path,'utf8'),before);
 const migrated=await f.start('restore',recoveryId,{},undefined,{allowRebind:true});
 assert.equal(migrated.result.type,'ready');assert.notEqual(migrated.result.url,url);
 assert.equal(migrated.result.pairingOrigin,url);
 assert.equal(migrated.result.token,token);assert.equal(migrated.result.recoveryId,recoveryId);
 const receipt=JSON.parse(await readFile(path,'utf8'));
 assert.equal(receipt.loopbackPort,Number(new URL(migrated.result.url).port));
 assert.equal(receipt.originPort,Number(new URL(url).port));
 assert.equal((await fetch(migrated.result.url+'/connections',{headers:{'X-Siyuan-Collab-Token':token}})).status,200);
 const again=await f.start('restore',recoveryId);
 assert.equal(again.result.started,false);assert.equal(again.result.pairingOrigin,url);
 await stop(migrated.child);
 await occupy(migrated.result.url);
 const repair=await f.start('recover');
 assert.equal(repair.result.type,'ready');assert.equal(repair.result.pairingOrigin,url);
 assert.equal(repair.result.token,token);assert.equal(repair.result.recoveryId,recoveryId);
 assert.ok(seen.length>0&&seen.every(r=>r.path==='/health'&&!r.token));
});
