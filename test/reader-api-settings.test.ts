import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {chmod,mkdtemp,readFile,readdir,rm,stat,symlink,unlink,writeFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {createServer,type Server} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
// @ts-expect-error The companion exposes the HTTP server as a runtime module.
import {createBridgeServer} from '../scripts/bridge.mjs';
import {BridgeError,HermesBridgeClient} from '../src/bridge.ts';
import {CAP,listen,close} from './helpers/reader-a2a-fixture.ts';

const route='/reader/api-settings',endpoint='https://api.example.test/v1';
const local='http://127.0.0.1:11234/v1',secret='synthetic-reader-private-key';
const empty={revision:0,baseUrl:'',model:'',keyPresent:false,configured:false};
async function fixture(t:TestContext) {
  const dir=await mkdtemp(join(tmpdir(),'reader-api-settings-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let outbound=0;
  async function start(){
    const {server}=createBridgeServer({capability:CAP,bindingsFile:join(dir,'bindings.json'),fetchImpl:async()=>{outbound++;throw Error('unexpected outgoing request');}});
    const base=await listen(server as Server);t.after(()=>close(server as Server));
    return {base,client:new HermesBridgeClient({bridgeUrl:base,capabilityToken:CAP})};
  }
  const {base,client}=await start();
  const raw=(body?:unknown,headers:Record<string,string>={},path=route)=>fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-siyuan-collab-token':CAP,...headers},body:body===undefined?undefined:JSON.stringify(body)});
  return {dir,client,base,start,raw,get outbound(){return outbound;}};
}

test('paired Reader API profile works before any Work exists and discloses only its safe summary',async t=>{
  const f=await fixture(t);
  const read=await f.raw();assert.equal(read.status,200);assert.deepEqual(await read.json(),{data:empty});
  assert.deepEqual(await readdir(f.dir),[]);
  for(const body of [undefined,{expectedRevision:0,baseUrl:endpoint,model:'local-chat',apiKey:secret}]){
    assert.equal((await f.raw(body,{'x-siyuan-collab-token':''})).status,401);
    assert.equal((await f.raw(body,{origin:'https://denied.example.test'})).status,403);
  }
  const summary={revision:1,baseUrl:endpoint,model:'org/model:small',keyPresent:true,configured:true};
  assert.deepEqual(await f.client.saveReaderApiSettings({expectedRevision:0,baseUrl:endpoint+'/',model:summary.model,apiKey:secret}),{data:summary});
  assert.deepEqual(await (await f.start()).client.readerApiSettings(),{data:summary});
  const dir=join(f.dir,'reader-api'),file=join(dir,'profile.json');
  if(process.platform!=='win32'){
    assert.equal((await stat(dir)).mode&0o077,0);assert.equal((await stat(file)).mode&0o077,0);
  }
  assert.equal(JSON.parse(await readFile(file,'utf8')).apiKey,secret);
  assert.equal((await f.raw(undefined,{},'/reader/map-agents')).status,403);
  assert.equal(f.outbound,0);
});

test('Reader API revision guards private writes, stale forms and credential reuse across base prefixes',async t=>{
  const f=await fixture(t),other=(await f.start()).client;
  const first={expectedRevision:0,baseUrl:endpoint,model:'m1',apiKey:secret};
  await f.client.saveReaderApiSettings(first);
  const saved=await f.client.saveReaderApiSettings({...first,expectedRevision:1});
  assert.equal(saved.data.revision,1);
  for(const baseUrl of ['https://new.example.test/v1',endpoint+'/tenant',local]){
    await assert.rejects(other.saveReaderApiSettings({expectedRevision:1,baseUrl,model:'m2'}));
  }
  await assert.rejects(other.saveReaderApiSettings({expectedRevision:1,baseUrl:endpoint,model:'m2',apiKey:''}));
  const changes=await Promise.allSettled([f.client,other].map((c,i)=>c.saveReaderApiSettings({expectedRevision:1,baseUrl:endpoint,model:'renamed'+i})));
  assert.equal(changes.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(changes.filter(r=>r.status==='rejected'&&r.reason.status===409).length,1);
  await assert.rejects(f.client.saveReaderApiSettings(first));
  const file=join(f.dir,'reader-api','profile.json');assert.equal(JSON.parse(await readFile(file,'utf8')).apiKey,secret);
  const next=await other.saveReaderApiSettings({expectedRevision:2,baseUrl:local,model:'local-model',apiKey:''});
  assert.deepEqual(next.data,{revision:3,baseUrl:local,model:'local-model',keyPresent:false,configured:true});
  assert.equal(JSON.parse(await readFile(file,'utf8')).apiKey,'');
  assert.equal(f.outbound,0);
});

test('Reader API rejects malformed, nonlocal HTTP and credential-bearing addresses before any write',async t=>{
  const f=await fixture(t);
  const body={expectedRevision:0,baseUrl:endpoint,model:'m1',apiKey:secret};
  for(const baseUrl of ['file:///tmp/file','http://remote.example.test/v1','http://127.0.0.1.example.test/v1',
    'http://2130706433/v1','https://user:password@example.test/v1',endpoint+'?',endpoint+'#',endpoint+'?key='+secret,
    endpoint+'/%2E%2E/private',endpoint+'/../private',endpoint+'/a%2fb',endpoint+'//other']){
    const bad=await f.raw({...body,baseUrl});assert.equal(bad.status,400,baseUrl);assert.ok(!(await bad.text()).includes(secret));
  }
  for(const change of [{apiKey:CAP},{apiKey:'wrong\nheader'},{model:secret},{baseUrl:endpoint+'/'+secret},{apiKey:null},{expectedRevision:-1},{unexpected:secret}]){
    const bad=await f.raw({...body,...change});assert.equal(bad.status,400);assert.ok(!(await bad.text()).includes(secret));
  }
  assert.deepEqual((await f.client.readerApiSettings()).data,empty);assert.equal(f.outbound,0);
  assert.equal((await f.raw(body,{},route+'?extra=1')).status,400);
});

test('Reader API preserves damaged private settings and never returns secret-bearing parser errors',async t=>{
  const f=await fixture(t);await f.client.saveReaderApiSettings({expectedRevision:0,baseUrl:endpoint,model:'m1',apiKey:secret});
  const file=join(f.dir,'reader-api','profile.json'),damaged='bad-json-'+secret;
  await writeFile(file,damaged);
  for(const result of [await f.raw(),await f.raw({expectedRevision:1,baseUrl:endpoint,model:'m2',apiKey:secret})]){
    assert.equal(result.status,503);assert.ok(!(await result.text()).includes(secret));
  }
  assert.equal(await readFile(file,'utf8'),damaged);assert.equal(f.outbound,0);
});

test('Reader API client rejects GET and POST redirects without forwarding credentials or error text',async t=>{
  let calls=0;const target=createServer((_req,res)=>{calls++;res.end('{}');});
  const dest=await listen(target);t.after(()=>close(target));
  const redirect=createServer((_req,res)=>{res.writeHead(307,{Location:dest+'/other'});res.end();});
  const base=await listen(redirect);t.after(()=>close(redirect));
  const client=new HermesBridgeClient({bridgeUrl:base,capabilityToken:CAP});
  const post=()=>client.saveReaderApiSettings({expectedRevision:0,baseUrl:endpoint,model:'m',apiKey:secret});
  for(const run of [()=>client.readerApiSettings(),post])await assert.rejects(run,error=>error instanceof BridgeError&&!String(error).includes(secret));
  assert.equal(calls,0);
});

test('Reader API client discards unexpected response fields, unknown error codes and echoed key material',async t=>{
  let reply:unknown,status=200;
  const server=createServer((_req,res)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(reply));});
  const base=await listen(server);t.after(()=>close(server));
  const client=new HermesBridgeClient({bridgeUrl:base,capabilityToken:CAP});
  const post=()=>client.saveReaderApiSettings({expectedRevision:0,baseUrl:endpoint,model:'m',apiKey:secret});
  const summary={revision:1,configured:true,baseUrl:endpoint,model:'m',keyPresent:true};
  const safe=(e:unknown)=>e instanceof BridgeError&&!String(e).includes(secret)&&e.code!==secret;
  for(const body of [{data:{...summary,apiKey:secret}},{data:summary,debug:secret},{data:{...summary,model:secret}}]){
    reply=body;await assert.rejects(post,safe);
  }
  status=400;reply={error:{code:secret,message:secret}};
  for(const run of [()=>client.readerApiSettings(),post])await assert.rejects(run,safe);
});

test('Reader API rejects nonprivate files and symbolic links while preserving existing values',{skip:process.platform==='win32'},async t=>{
  const f=await fixture(t),input={expectedRevision:0,baseUrl:local,model:'local',apiKey:''};
  await f.client.saveReaderApiSettings(input);
  const file=join(f.dir,'reader-api','profile.json'),bytes=await readFile(file);
  await chmod(file,0o644);
  await assert.rejects(f.client.readerApiSettings());await assert.rejects(f.client.saveReaderApiSettings({...input,expectedRevision:1,model:'changed'}));
  assert.deepEqual(await readFile(file),bytes);
  const other=join(f.dir,'outside');await writeFile(other,secret);
  await unlink(file);await symlink(other,file);
  await assert.rejects(f.client.readerApiSettings());await assert.rejects(f.client.saveReaderApiSettings(input));
  assert.equal(await readFile(other,'utf8'),secret);
});

test('independent Bridge processes accepting the same expected Reader API revision have a single winner',async t=>{
  const f=await fixture(t);
  await f.client.saveReaderApiSettings({expectedRevision:0,baseUrl:local,model:'initial',apiKey:''});
  const moduleUrl=new URL('../scripts/reader-api-settings.mjs',import.meta.url).href;
  const script=[
    'const {createReaderApiSettings}=await import(process.argv[1]);',
    'const store=createReaderApiSettings(process.argv[2]);',
    'try{await store.saveSettings({expectedRevision:1,baseUrl:process.argv[3],model:process.argv[4]});process.stdout.write("saved");}',
    'catch(error){process.stdout.write(error.code);}',
  ].join('');
  const result=await Promise.all(['process-a','process-b'].map(model=>promisify(execFile)(process.execPath,[
    '--input-type=module','-e',script,moduleUrl,join(f.dir,'reader-api'),local,model,
  ])));
  assert.deepEqual(result.map(r=>r.stdout).sort(),['reader_api_conflict','saved']);
  assert.equal((await f.client.readerApiSettings()).data.revision,2);
});
