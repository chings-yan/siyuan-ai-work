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

const providersRoute='/reader/api-providers';
const secondKey='synthetic-second-private-value';
const alternate='https://another.example.test/v1';
type ProviderSummary={id:string;name:string;baseUrl:string;keyPresent:boolean;models:{model:string;identity:string}[]};
type ProviderList={revision:number;providers:ProviderSummary[]};

async function providerCall(f:Awaited<ReturnType<typeof fixture>>, input?:unknown):Promise<ProviderList> {
  const response=await f.raw(input,{},providersRoute);
  assert.equal(response.status,200);
  const body=await response.json();
  assert.deepEqual(Object.keys(body),['data']);
  return body.data;
}
const providerInput=(expectedRevision:number, name='Second provider', baseUrl=alternate)=>({
  action:'save',expectedRevision,name,baseUrl,models:['common','other-model'],apiKey:secondKey,
});

test('the paired provider catalog reads an untouched legacy installation and preserves its original identity',async t=>{
  const f=await fixture(t);
  assert.deepEqual(await providerCall(f),{revision:0,providers:[]});
  assert.deepEqual(await readdir(f.dir),[]);
  for(const [headers,status] of [[{'x-siyuan-collab-token':''},401],[{origin:'https://denied.example.test'},403]] as const){
    for(const body of [undefined,providerInput(0)]) assert.equal((await f.raw(body,headers as Record<string,string>,providersRoute)).status,status);
  }
  assert.equal((await f.raw(undefined,{},providersRoute+'?more=1')).status,400);
  await f.client.saveReaderApiSettings({expectedRevision:0,baseUrl:endpoint,model:'common',apiKey:secret});
  const dir=join(f.dir,'reader-api'),file=join(dir,'profile.json');
  const before=await readFile(file),entries=await readdir(dir);
  const projected=await providerCall(f);
  assert.deepEqual(projected,{revision:1,providers:[{id:'legacy',name:'API · api.example.test',baseUrl:endpoint,keyPresent:true,
    models:[{model:'common',identity:'d04f2c66f433eb453e655a177c4ab35e9d3d7ce255d79b8b58b46e9448d9f5c7'}]}]});
  assert.deepEqual(await readFile(file),before);
  assert.deepEqual(await readdir(dir),entries);
  assert.equal(f.outbound,0);
});

test('several model providers survive restarts with distinct identities, redacted credentials and compatible legacy updates',async t=>{
  const f=await fixture(t);
  await f.client.saveReaderApiSettings({expectedRevision:0,baseUrl:endpoint,model:'common',apiKey:secret});
  const initial=await providerCall(f);
  const added=await providerCall(f,providerInput(1));
  assert.equal(added.revision,2);
  const [legacy,second]=added.providers;
  assert.deepEqual(legacy,initial.providers[0]);
  assert.match(second.id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.deepEqual(Object.keys(second).sort(),['baseUrl','id','keyPresent','models','name']);
  assert.deepEqual(second.models.map(m=>m.model),['common','other-model']);
  assert.equal(new Set([...legacy.models,...second.models].map(m=>m.identity)).size,3);
  for(const entry of second.models){assert.deepEqual(Object.keys(entry).sort(),['identity','model']);assert.match(entry.identity,/^[0-9a-f]{64}$/);}
  assert.ok(!JSON.stringify(added).includes(secret)&&!JSON.stringify(added).includes(secondKey));
  const secondServer=await f.start();
  const restart=await fetch(secondServer.base+providersRoute,{headers:{'x-siyuan-collab-token':CAP}});
  assert.deepEqual(await restart.json(),{data:added});
  const next=await providerCall(f,{action:'save',expectedRevision:2,id:second.id,name:'Renamed',baseUrl:alternate,models:['other-model','common']});
  assert.deepEqual(next.providers[1].models,[...second.models].reverse());
  assert.deepEqual(await providerCall(f,{action:'save',expectedRevision:3,id:second.id,name:'Renamed',baseUrl:alternate,models:['other-model','common']}),next);
  const expanded=await providerCall(f,{action:'save',id:'legacy',expectedRevision:3,name:'Original',baseUrl:endpoint,models:['spare','common']});
  assert.deepEqual(expanded.providers[0].models[1],legacy.models[0]);
  assert.equal((await secondServer.client.readerApiSettings()).data.model,'common');
  await secondServer.client.saveReaderApiSettings({expectedRevision:4,baseUrl:endpoint,model:'new-primary'});
  const fromOld=await providerCall(f);
  assert.equal(fromOld.revision,5);
  assert.deepEqual(fromOld.providers[1],next.providers[1]);
  assert.equal(fromOld.providers[0].name,'Original');
  assert.deepEqual(fromOld.providers[0].models.map(m=>m.model),['spare','new-primary']);
  assert.deepEqual(fromOld.providers[0].models[0],expanded.providers[0].models[0]);
  const detached=await providerCall(f,{action:'save',id:'legacy',expectedRevision:5,name:'Original',baseUrl:endpoint,models:['spare']});
  assert.deepEqual(detached.providers[0].models,[expanded.providers[0].models[0]]);
  assert.deepEqual((await f.client.readerApiSettings()).data,empty);
  const changedEndpoint=await providerCall(f,{action:'save',expectedRevision:6,id:second.id,name:'Renamed',baseUrl:alternate+'/prefix',models:['other-model','common'],apiKey:'replacement-private-value'});
  assert.notEqual(changedEndpoint.providers[1].models[0].identity,second.models[1].identity);
  assert.equal(changedEndpoint.providers[1].id,second.id);
  const removed=await providerCall(f,{action:'remove',id:second.id,expectedRevision:7});
  assert.deepEqual(removed,{revision:8,providers:[detached.providers[0]]});
  assert.deepEqual(await providerCall(f,{action:'remove',id:'legacy',expectedRevision:8}),{revision:9,providers:[]});
  const stale=await f.raw(providerInput(0),{},providersRoute);assert.equal(stale.status,409);
  assert.equal(f.outbound,0);
});

test('old clients initialize their own slot in a populated store and never consume another provider credential',async t=>{
  const f=await fixture(t);
  const first=await providerCall(f,providerInput(0));
  assert.deepEqual((await f.client.readerApiSettings()).data,empty);
  await assert.rejects(f.client.saveReaderApiSettings({expectedRevision:0,baseUrl:alternate,model:'old-reader'}));
  await f.client.saveReaderApiSettings({expectedRevision:0,baseUrl:endpoint,model:'old-reader',apiKey:secret});
  const all=await providerCall(f);
  assert.equal(all.revision,2);assert.deepEqual(all.providers[0],first.providers[0]);
  const legacy=all.providers.find(p=>p.id==='legacy')!;
  assert.deepEqual(legacy.models.map(m=>m.model),['old-reader']);
  const invalid=await f.raw({...providerInput(2),id:first.providers[0].id,baseUrl:endpoint,apiKey:secondKey}, {},providersRoute);
  assert.equal(invalid.status,400);
  assert.deepEqual(await providerCall(f),all);
});

test('provider credentials are checked across every old and new public label, model and endpoint before publication',async t=>{
  const f=await fixture(t);
  await f.client.saveReaderApiSettings({expectedRevision:0,baseUrl:endpoint,model:'common',apiKey:secret});
  const state=await providerCall(f,providerInput(1));
  const [legacy,second]=state.providers;
  const edit={action:'save',id:second.id,expectedRevision:2,name:second.name,baseUrl:alternate,models:['common']};
  for(const change of [{name:secret},{models:['new-'+secret]},{baseUrl:alternate+'/'+secret,apiKey:'fresh-synthetic'},
    {name:secondKey,apiKey:'fresh-synthetic'},{apiKey:'common'},{apiKey:CAP},{apiKey:secret},
    {apiKey:secondKey,baseUrl:alternate+'/different-prefix'},{apiKey:'embedded-'+CAP},
    {baseUrl:alternate+'/changed'},{name:legacy.name.toUpperCase()},{name:'hidden\u202Elabel'},
    {models:['common',' common ']},{models:[]},{models:Array.from({length:33},(_,i)=>'m'+i)},{name:'x'.repeat(129)},
    {models:['x'.repeat(129)]},{id:null},{unrecognized:secret}]){
    const res=await f.raw({...edit,...change},{},providersRoute);
    assert.equal(res.status,400,JSON.stringify(Object.keys(change)));
    const reply=await res.text();for(const key of [secret,secondKey,CAP])assert.ok(!reply.includes(key));
  }
  const newKeyInOldLabel='Second provider';
  const failure=await f.raw({action:'save',expectedRevision:2,id:'legacy',baseUrl:endpoint,name:'Legacy',models:['old-reader'],apiKey:newKeyInOldLabel},{},providersRoute);
  assert.equal(failure.status,400);
  const old=await f.raw({expectedRevision:2,baseUrl:endpoint,model:secondKey});
  assert.equal(old.status,400);
  assert.deepEqual(await providerCall(f),state);
  assert.equal(f.outbound,0);
});

test('provider writers enforce the shared revision in independent processes and preserve unknown private schemas',async t=>{
  const f=await fixture(t);
  await f.client.saveReaderApiSettings({expectedRevision:0,baseUrl:endpoint,model:'old-reader',apiKey:secret});
  const initial=await providerCall(f,providerInput(1));
  const dir=join(f.dir,'reader-api'),file=join(dir,'profile.json');
  if(process.platform!=='win32'){assert.equal((await stat(dir)).mode&0o077,0);assert.equal((await stat(file)).mode&0o077,0);}
  const moduleUrl=new URL('../scripts/reader-api-settings.mjs',import.meta.url).href;
  const script=`
    const {createReaderApiSettings}=await import(process.argv[1]);
    const store=createReaderApiSettings(process.argv[2]);
    try{await store[process.argv[3]](JSON.parse(process.argv[4]));process.stdout.write('saved');}
    catch(error){process.stdout.write(error.code);}
  `;
  const oldInput={expectedRevision:2,baseUrl:endpoint,model:'old-change'};
  const newInput={action:'save',expectedRevision:2,id:initial.providers[1].id,baseUrl:alternate,name:'second change',models:['common','other-model']};
  const results=await Promise.all([['saveSettings',oldInput],['updateProviders',newInput]].map(([method,input])=>
    promisify(execFile)(process.execPath,['--input-type=module','-e',script,moduleUrl,dir,method as string,JSON.stringify(input)])));
  assert.deepEqual(results.map(r=>r.stdout).sort(),['reader_api_conflict','saved']);
  assert.equal((await providerCall(f)).revision,3);
  const record=JSON.parse(await readFile(file,'utf8'));
  for(const damaged of [{...record,schemaVersion:301},{...record,unknownField:secret},
    {...record,providers:[...record.providers,record.providers[0]]},
    {...record,providers:record.providers.map((p:any)=>({...p,unknownField:secret}))}]){
    const bytes=JSON.stringify(damaged);await writeFile(file,bytes);
    for(const response of [await f.raw(),await f.raw(oldInput),await f.raw(undefined,{},providersRoute),await f.raw(newInput,{},providersRoute)]){
      assert.equal(response.status,503);assert.ok(!(await response.text()).includes(secret));
    }
    assert.equal(await readFile(file,'utf8'),bytes);
  }
});

test('provider updates refuse credentials copied into public identifiers and preserve the previous private record',async t=>{
  const f=await fixture(t),state=await providerCall(f,providerInput(0));
  const [provider]=state.providers;
  const edit={action:'save',id:provider.id,expectedRevision:1,name:provider.name,baseUrl:provider.baseUrl,models:['common','other-model']};
  for(const apiKey of [provider.id,provider.models[0].identity,provider.models[0].identity.slice(0,32)]){
    const response=await f.raw({...edit,apiKey},{},providersRoute);
    assert.equal(response.status,400);
    assert.ok(!(await response.text()).includes(apiKey));
  }
  assert.deepEqual(await providerCall(f),state);
});

test('full-size model catalogs round-trip in private storage while a seventeenth provider leaves the revision untouched',async t=>{
  const f=await fixture(t);
  const models=Array.from({length:32},(_,i)=>'模型'.repeat(62)+String(i).padStart(4,'0'));
  const localKey='~'.repeat(4096);
  let result:ProviderList={revision:0,providers:[]};
  for(let i=0;i<16;i++){
    result=await providerCall(f,{action:'save',name:'服务 '+i,expectedRevision:i,baseUrl:local,models,apiKey:localKey});
  }
  assert.equal(result.revision,16);assert.equal(result.providers.length,16);
  const identities=result.providers.flatMap(provider=>provider.models.map(entry=>entry.identity));
  assert.equal(new Set(identities).size,512);
  assert.equal((await f.raw({...providerInput(16),name:'Over limit'}, {},providersRoute)).status,400);
  assert.deepEqual(await providerCall(f),result);
  assert.ok((await stat(join(f.dir,'reader-api','profile.json'))).size>16*1024);
  assert.equal(f.outbound,0);
});
