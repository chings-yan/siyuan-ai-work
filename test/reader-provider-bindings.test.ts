import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
// @ts-expect-error Runtime Bridge module.
import {createReaderApiSettings} from '../scripts/reader-api-settings.mjs';
// @ts-expect-error Runtime Bridge module.
import {apiModelTarget} from '../scripts/reader-api-identity.mjs';
// @ts-expect-error Runtime Bridge module.
import {restrictPrivatePath} from '../scripts/bridge-private-file.mjs';

const baseUrl = 'https://api.example.test/v1';
const loopback = 'http://127.0.0.1:9901/v1';
const id = '00000000-0000-4000-8000-000000000001';
const model = 'example/model';
const pairing = 'synthetic-pairing-only';
const firstKey = 'synthetic-provider-first';
const secondKey = 'synthetic-provider-second';
const protocol = 'anthropic-messages';
const profile = {id, name:'Example', baseUrl, models:[model], apiKey:firstKey};
const input = {action:'save', id, expectedRevision:3, name:'Example', baseUrl, models:[model]};
const fails = (code:string) => (error:unknown) => typeof error === 'object' && error !== null &&
  'code' in error && error.code === code && ![pairing,firstKey,secondKey].some(secret=>String(error).includes(secret));

async function fixture(t:TestContext) {
  const directory = await mkdtemp(join(tmpdir(),'reader-binding-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  await restrictPrivatePath(directory,true);
  const store = createReaderApiSettings(directory,()=>[pairing]);
  return {directory,store,file:join(directory,'profile.json')};
}
async function seed(file:string,bytes:string) {
  await writeFile(file,bytes,{mode:0o600});
  await restrictPrivatePath(file,false);
}

test('the published 0.4.6 identity survives default protocol reads and explicit no-op saves',async t=>{
  const {file,store} = await fixture(t);
  const bytes = JSON.stringify({schemaVersion:2,revision:3,providers:[profile]},null,2);
  await seed(file,bytes);
  const old = {revision:3,providers:[{id,name:'Example',baseUrl,keyPresent:true,models:[
    {model,identity:'0f74926c4bdaca684a9316bd2b2d19df9f3de08061267b1efd0b4a3c73bb8139'},
  ]}]};
  assert.deepEqual(await store.readProviders(),old);
  assert.deepEqual(await store.updateProviders({...input,protocol:'openai-chat'}),old);
  assert.equal(await readFile(file,'utf8'),bytes);
});

test('changing only the wire protocol retires its target and requires explicit credentials for the new binding',async t=>{
  const {file,store} = await fixture(t);
  await seed(file,JSON.stringify({schemaVersion:2,revision:3,providers:[profile]}));
  const old = await store.readProviders();
  await assert.rejects(store.updateProviders({...input,protocol}),fails('reader_api_key_required'));
  await assert.rejects(store.updateProviders({...input,protocol,baseUrl:baseUrl+'/other',apiKey:firstKey}),fails('reader_api_invalid'));
  await assert.rejects(store.updateProviders({...input,id:undefined,protocol,apiKey:secondKey}),fails('reader_api_invalid'));
  const typed = await store.updateProviders({...input,protocol,apiKey:firstKey});
  assert.equal(typed.revision,4);
  assert.equal(typed.providers[0].protocol,protocol);
  assert.notEqual(typed.providers[0].models[0].identity,old.providers[0].models[0].identity);
  const reloaded = await store.readProviders();
  assert.deepEqual(reloaded,typed);
  assert.equal(JSON.parse(await readFile(file,'utf8')).providers[0].protocol,protocol);
  const renamed = await store.updateProviders({...input,name:'Renamed',expectedRevision:4});
  assert.equal(renamed.providers[0].protocol,protocol);
  assert.deepEqual(renamed.providers[0].models,typed.providers[0].models);
  await assert.rejects(store.updateProviders({...input,expectedRevision:5,protocol:'openai-responses'}),fails('reader_api_key_required'));
  const restored = await store.updateProviders({...input,expectedRevision:5,protocol:'openai-chat',apiKey:firstKey});
  assert.deepEqual(restored.providers,old.providers);
  assert.ok(!Object.hasOwn(JSON.parse(await readFile(file,'utf8')).providers[0],'protocol'));
});

test('two protocols at one base can use an explicitly entered project key while other base prefixes and public fields stay separate',async t=>{
  const {file,store} = await fixture(t);
  const body = {action:'save',expectedRevision:0,name:'Chat',baseUrl,models:[model],apiKey:firstKey};
  await store.updateProviders(body);
  const before = await readFile(file);
  const next = {...body,expectedRevision:1,name:'Other',protocol:'openai-responses'};
  for (const patch of [{baseUrl:baseUrl+'/other'},{baseUrl:baseUrl+'/other',apiKey:'prefix'+firstKey},{apiKey:pairing},{apiKey:'openai-responses'},
    {protocol:'unsupported'},{protocol:null},{models:['prefix'+firstKey]},{name:secondKey,apiKey:secondKey}]){
    await assert.rejects(store.updateProviders({...next,...patch}),fails('reader_api_invalid'));
  }
  assert.deepEqual(await readFile(file),before);
  const saved = await store.updateProviders(next);
  assert.equal(saved.providers.length,2);
  assert.notEqual(saved.providers[0].models[0].identity,saved.providers[1].models[0].identity);
  assert.equal(saved.providers[1].protocol,'openai-responses');
  assert.ok(![firstKey,secondKey,pairing].some(secret=>JSON.stringify(saved).includes(secret)));
  const broken = JSON.parse(await readFile(file,'utf8'));
  broken.providers[1].protocol = 'future-unknown';
  const bytes = JSON.stringify(broken);
  await writeFile(file,bytes);
  await assert.rejects(store.readProviders(),fails('reader_api_storage'));
  await assert.rejects(store.updateProviders({...next,expectedRevision:2}),fails('reader_api_storage'));
  assert.equal(await readFile(file,'utf8'),bytes);
});

test('new and changed provider bases reject pasted operation URLs while an exact old custom base remains usable',async t=>{
  const {file,store} = await fixture(t);
  const historical = {...profile,baseUrl:baseUrl+'/models',protocol};
  const bytes = JSON.stringify({schemaVersion:2,revision:3,providers:[historical]},null,2);
  await seed(file,bytes);
  const old = await store.readProviders();
  assert.equal(old.providers[0].baseUrl,historical.baseUrl);
  assert.deepEqual(await store.updateProviders({...input,protocol,baseUrl:historical.baseUrl}),old);
  assert.equal((await store.discovery({expectedRevision:3,id,baseUrl:historical.baseUrl,protocol})).apiKey,firstKey);
  for(const suffix of ['/messages','/responses/','/models']){
    const newBase=baseUrl+'/new'+suffix;
    const draft={expectedRevision:3,baseUrl:newBase,apiKey:secondKey,protocol:'openai-responses'};
    await assert.rejects(store.updateProviders({...input,...draft}),fails('reader_api_invalid'));
    await assert.rejects(store.updateProviders({...draft,action:'save',name:'New provider',models:[model]}),fails('reader_api_invalid'));
    await assert.rejects(store.discovery(draft),fails('reader_api_invalid'));
  }
  assert.equal(await readFile(file,'utf8'),bytes);
});

test('public target identities cannot expose a newly submitted key embedded in a generated identifier',async t=>{
  const {file,store} = await fixture(t);
  const bytes = JSON.stringify({schemaVersion:2,revision:3,providers:[profile]});
  await seed(file,bytes);
  for(const apiKey of ['00000000-0000-4000','e08061267b1efd0b']){
    await assert.rejects(store.updateProviders({...input,apiKey}),fails('reader_api_invalid'));
  }
  assert.equal(await readFile(file,'utf8'),bytes);
});

test('a frozen reader cannot silently turn a converted legacy profile back into Chat Completions',async t=>{
  const {file,store} = await fixture(t);
  await store.saveSettings({expectedRevision:0,baseUrl,model,apiKey:firstKey});
  const legacy = await store.readProviders();
  const converted = await store.updateProviders({...input,id:'legacy',protocol,apiKey:secondKey,expectedRevision:1});
  assert.notEqual(converted.providers[0].models[0].identity,legacy.providers[0].models[0].identity);
  const [privateProfile] = await store.readProfiles();
  const target = apiModelTarget(privateProfile,model);
  assert.match(target.agentId,/^reader-api-[0-9a-f]{32}$/);
  assert.deepEqual(apiModelTarget({...privateProfile,legacyModel:undefined},model),target);
  assert.equal((await store.readSettings()).configured,false);
  assert.equal(await store.readProfile(),null);
  const bytes = await readFile(file);
  for (const expectedRevision of [0,2]) {
    await assert.rejects(store.saveSettings({expectedRevision,baseUrl,model:'changed',apiKey:firstKey}),fails('reader_api_conflict'));
  }
  assert.deepEqual(await readFile(file),bytes);
  const restored = await store.updateProviders({...input,id:'legacy',protocol:'openai-chat',apiKey:firstKey,expectedRevision:2});
  assert.deepEqual(restored.providers[0].models,legacy.providers[0].models);
  assert.equal((await store.readSettings()).model,model);
});

test('unsaved model discovery validates a private binding without creating provider files',async t=>{
  const {directory,store} = await fixture(t);
  assert.equal(typeof store.discovery,'function');
  const query = {expectedRevision:0,baseUrl:baseUrl+'/',protocol:'openai-responses',apiKey:firstKey};
  const resolved = await store.discovery(query);
  assert.equal(resolved.apiKey,firstKey);
  assert.equal(resolved.protocol,'openai-responses');
  assert.equal(resolved.baseUrl,baseUrl);
  assert.deepEqual(new Set(resolved.secrets),new Set([pairing,firstKey]));
  const anonymous = await store.discovery({expectedRevision:0,baseUrl:loopback});
  assert.equal(anonymous.apiKey,'');
  assert.equal(anonymous.protocol,'openai-chat');
  for (const patch of [{protocol:null},{expectedRevision:-1},{unknown:true},{apiKey:pairing},{apiKey:'prefix'+pairing},
    {id:null},{baseUrl:baseUrl+'/'+firstKey},{baseUrl:'https://'+firstKey.toUpperCase()+'.example.test/v1'}]){
    await assert.rejects(store.discovery({...query,...patch}),fails('reader_api_invalid'));
  }
  await assert.rejects(store.discovery({...query,id}),fails('reader_api_conflict'));
  await assert.rejects(store.discovery({...query,expectedRevision:1}),fails('reader_api_conflict'));
  await assert.rejects(store.discovery({...query,apiKey:''}),fails('reader_api_key_required'));
  assert.deepEqual(await readdir(directory),[]);
});

test('discovery reuses only the saved credential at the exact revision, address, and wire protocol',async t=>{
  const {file,store} = await fixture(t);
  const privateProfiles = [profile,{...profile,id:'legacy',name:'Other',baseUrl:loopback,protocol,apiKey:secondKey}];
  const bytes = JSON.stringify({schemaVersion:2,revision:3,providers:privateProfiles},null,2);
  await seed(file,bytes);
  assert.equal(typeof store.discovery,'function');
  const query = {expectedRevision:3,id:'legacy',baseUrl:loopback+'/',protocol};
  const found = await store.discovery(query);
  assert.equal(found.apiKey,secondKey);
  assert.deepEqual(new Set(found.secrets),new Set([firstKey,secondKey,pairing]));
  for (const patch of [{protocol:undefined},{baseUrl:loopback+'/other'},{protocol:'openai-responses'}]){
    const changed = {...query,...patch};
    if (changed.protocol === undefined) delete (changed as Partial<typeof changed>).protocol;
    await assert.rejects(store.discovery(changed),fails('reader_api_key_required'));
    if(changed.baseUrl===query.baseUrl)assert.equal((await store.discovery({...changed,apiKey:secondKey})).apiKey,secondKey);
    else await assert.rejects(store.discovery({...changed,apiKey:secondKey}),fails('reader_api_invalid'));
  }
  await assert.rejects(store.discovery({...query,apiKey:firstKey}),fails('reader_api_invalid'));
  await assert.rejects(store.discovery({...query,expectedRevision:2,apiKey:'synthetic-fresh'}),fails('reader_api_conflict'));
  const replaced = await store.discovery({...query,baseUrl:loopback+'/other',apiKey:'synthetic-fresh'});
  assert.equal(replaced.apiKey,'synthetic-fresh');
  assert.equal((await store.discovery({...query,baseUrl:loopback+'/other',apiKey:''})).apiKey,'');
  assert.deepEqual(await readFile(file,'utf8'),bytes);
});
