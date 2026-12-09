import test from 'node:test';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {mkdtemp,readFile,writeFile,readdir,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
// @ts-expect-error runtime packaging helper
import {prepareDistribution} from '../scripts/package.mjs';
import {createServer} from 'node:http';
import {once} from 'node:events';

async function fixture(t:any){
 const home=await mkdtemp(join(tmpdir(),'hermes-desktop-'));
 const server=createServer();server.listen(0,'127.0.0.1');await once(server,'listening');
 const port=(server.address() as any).port;await new Promise<void>(r=>server.close(()=>r()));
 const workers:any[]=[];
 t.after(async()=>{for(const child of workers)if(child.exitCode===null){child.kill('SIGTERM');await once(child,'exit');}await rm(home,{recursive:true,force:true});});
 const start=async(mode='connect',token='',extra:Record<string,string>={},script:string|URL=new URL('../scripts/desktop-bridge.mjs',import.meta.url))=>{
  const child=fork(script,[],{silent:true,execArgv:[],env:{PATH:process.env.PATH,HOME:home,USERPROFILE:home,SystemRoot:process.env.SystemRoot,LOCALAPPDATA:home,SIYUAN_BRIDGE_DATA_DIR:join(home,'state'),SIYUAN_BRIDGE_PORT:String(port),...extra}});
  workers.push(child);let logs='';child.stdout?.on('data',b=>logs+=b);child.stderr?.on('data',b=>logs+=b);
  const messages:any[]=[];
  const result=await new Promise<any>(resolve=>{
   const timer=setTimeout(()=>resolve({type:'timeout'}),15000);
   child.on('message',(msg:any)=>{messages.push(msg);if(msg.type==='ready'||msg.type==='error'||msg.type==='skipped'){clearTimeout(timer);resolve(msg);}});
   child.on('exit',code=>{clearTimeout(timer);resolve({type:'exit',code});});
   child.send({mode,token,parentPid:process.pid,expectedUrl:`http://127.0.0.1:${port}`},()=>{});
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
