import test from 'node:test';
import assert from 'node:assert/strict';
import {ReaderModelApiSettingsSession} from '../src/reader/model-api-settings-session.ts';
import {BridgeError,type ReaderApiProviders,type ReaderModelsQuery,type ReaderDiscoveredModels} from '../src/bridge.ts';

const local = {bridgeUrl:'http://127.0.0.1:8782',capabilityToken:'fictional-pairing-a'};
const initial:ReaderApiProviders = {providers:[],revision:0};
const input = {action:'save' as const,name:'本地服务',baseUrl:'http://localhost:9000/v1',models:['demo'],expectedRevision:0,apiKey:'fictional-model-key'};

function fixture() {
  let config={...local};
  const writes:string[]=[];
  const discoveries:ReaderModelsQuery[]=[];
  let onRead=async()=>initial;
  let onDiscover=async():Promise<ReaderDiscoveredModels>=>({models:['listed'],truncated:false});
  const session=new ReaderModelApiSettingsSession(()=>config, connection=>({
    readerApiProviders:async()=>({data:await onRead()}),
    saveReaderApiProviders:async body=>{
      writes.push(connection.bridgeUrl);
      return {data:{providers:body.action==='save'?[{id:'legacy',name:body.name,baseUrl:body.baseUrl,keyPresent:true,models:[{model:body.models[0],identity:'f'.repeat(64)}]}]:[],revision:body.expectedRevision+1}};
    },
    discoverReaderModels:async (query:ReaderModelsQuery)=>{
      discoveries.push(query);return {data:await onDiscover()};
    },
  }));
  return {session,writes,discoveries,setConfig:(value:typeof local)=>{config=value;},
    setRead:(read:()=>Promise<typeof initial>)=>{onRead=read;},setDiscover:(read:typeof onDiscover)=>{onDiscover=read;}};
}
test('configuring a model API uses the paired Bridge that supplied the settings even if a second Bridge has the same revision',async()=>{
  const f=fixture();
  await assert.rejects(f.session.save(input));assert.equal(f.writes.length,0);
  assert.deepEqual(await f.session.read(),initial);
  f.setConfig({...local,bridgeUrl:'http://127.0.0.1:8783'});
  await assert.rejects(f.session.save(input));assert.equal(f.writes.length,0);
  await f.session.read();
  assert.equal((await f.session.save(input)).providers[0].models[0].model,'demo');
  assert.deepEqual(f.writes,['http://127.0.0.1:8783']);
  await assert.rejects(f.session.save(input));assert.equal(f.writes.length,1);
  f.session.close();
  await assert.rejects(f.session.read());
});
test('a late settings read cannot authorize an edit after a change of pairing or a closed dialog',async()=>{
  for(const action of ['re-pair','close']){
    const f=fixture();
    let finish!:()=>void;
    f.setRead(()=>new Promise(resolve=>{finish=()=>resolve(initial);}));
    const opening=f.session.read();
    if(action==='close')f.session.close();else f.setConfig({...local,capabilityToken:'fictional-pairing-b'});
    finish();
    await assert.rejects(opening);
    await assert.rejects(f.session.save(input));
    assert.equal(f.writes.length,0);
  }
});
test('a slower earlier read cannot invalidate or replace the newer revision that the editor displays',async()=>{
  const f=fixture();
  let finish!:()=>void;
  f.setRead(()=>new Promise(resolve=>{finish=()=>resolve(initial);}));
  const old=f.session.read();
  f.setRead(async()=>({...initial,revision:4}));
  assert.equal((await f.session.read()).revision,4);
  finish();
  await assert.rejects(old);
  await assert.rejects(f.session.save(input));
  await f.session.save({...input,expectedRevision:4});
  assert.equal(f.writes.length,1);
  f.session.close();
});

const query:ReaderModelsQuery={expectedRevision:0,baseUrl:'http://127.0.0.1:9000/v1',protocol:'openai-responses',apiKey:''};

test('a model discovery uses its loaded pairing and revision without consuming or saving the draft',async()=>{
  const f=fixture();
  assert.equal(typeof f.session.discover,'function');
  await assert.rejects(f.session.discover(query));
  await f.session.read();
  await assert.rejects(f.session.discover({...query,expectedRevision:4}));
  f.setConfig({...local,capabilityToken:'fictional-other-bridge'});
  await assert.rejects(f.session.discover(query));
  assert.deepEqual(f.discoveries,[]);
  await f.session.read();
  assert.deepEqual(await f.session.discover(query),{models:['listed'],truncated:false});
  f.setDiscover(async()=>{throw new BridgeError('服务不列出模型',422,'reader_api_models_unsupported');});
  await assert.rejects(f.session.discover(query),{code:'reader_api_models_unsupported'});
  assert.deepEqual(f.writes,[]);
  assert.equal((await f.session.save(input)).revision,1);
});

test('a late model list cannot repopulate a newer edit, pairing, revision, closed editor, or cancelled query',async()=>{
  for(const action of ['repair','reload','save','close','supersede','abort']){
    const f=fixture();
    assert.equal(typeof f.session.discover,'function');
    await f.session.read();
    let finish!:()=>void;
    f.setDiscover(()=>new Promise(resolve=>{finish=()=>resolve({models:['stale'],truncated:false});}));
    const controller=new AbortController();
    const pending=f.session.discover(query,controller.signal);
    if(action==='repair')f.setConfig({...local,bridgeUrl:'http://127.0.0.1:8783'});
    if(action==='reload')await f.session.read();
    if(action==='save')await f.session.save(input);
    if(action==='close')f.session.close();
    if(action==='supersede'){
      f.setDiscover(async()=>({models:['new'],truncated:false}));
      assert.deepEqual((await f.session.discover(query)).models,['new']);
    }
    if(action==='abort')controller.abort('synthetic-reason-secret');
    finish();
    await assert.rejects(pending,error=>error instanceof Error&&!String(error).includes('synthetic-reason-secret'),action);
  }
});

test('a discovery revision conflict requires reloading before the draft can be saved',async()=>{
  const f=fixture();
  assert.equal(typeof f.session.discover,'function');
  await f.session.read();
  f.setDiscover(async()=>{throw new BridgeError('设置已更新',409,'reader_api_conflict');});
  await assert.rejects(f.session.discover(query),{code:'reader_api_conflict'});
  await assert.rejects(f.session.save(input));
  assert.deepEqual(f.writes,[]);
});

test('a rejected or changed Bridge pairing requires a new read, even if the old pairing returns',async()=>{
  for(const reason of ['changed','denied','unpaired']){
    const f=fixture();await f.session.read();
    if(reason==='changed')f.setConfig({...local,bridgeUrl:'http://127.0.0.1:8783'});
    if(reason==='denied')f.setDiscover(async()=>{throw new BridgeError('private',403,'auth_failed');});
    if(reason==='unpaired')f.setConfig({...local,capabilityToken:''});
    await assert.rejects(f.session.discover(query),{code:reason==='changed'?'reader_api_pairing_changed':
      reason==='denied'?'auth_failed':'reader_bridge_unpaired'});
    f.setConfig({...local});await assert.rejects(f.session.save(input));assert.deepEqual(f.writes,[]);
    await f.session.read();await f.session.save(input);assert.equal(f.writes.length,1);
    f.session.close();
  }
});

test('a pairing change after sending a write leaves the outcome unconfirmed',async()=>{
  let config={...local};
  const session=new ReaderModelApiSettingsSession(()=>config,()=>({
    readerApiProviders:async()=>({data:initial}),
    saveReaderApiProviders:async()=>{config={...local,bridgeUrl:'http://127.0.0.1:8783'};return {data:initial};},
    discoverReaderModels:async()=>({data:{models:[],truncated:false}}),
  }));
  await session.read();
  await assert.rejects(session.save(input),e=>e instanceof Error&&!(e instanceof BridgeError));
  await assert.rejects(session.save(input));
  session.close();
});

test('Codex 只在点击后读取模型名，未保存 API 配置，重新配对或关闭后丢弃迟到目录',async()=>{
 const config={...local},calls:string[]=[];
 let finish!:(v:any)=>void;
 const session=new ReaderModelApiSettingsSession(()=>config,()=>({
  readerApiProviders:async()=>({data:initial}),
  saveReaderApiProviders:async()=>assert.fail('no save'),
  discoverReaderModels:async()=>assert.fail('no API discovery'),
  modelChatCatalog:async(kind:string)=>{calls.push(kind);return new Promise<any>(r=>{finish=r;});}
 }));
 const result={choices:[{model:'available',kind:'codex',identity:'not-for-display'}]};
 await session.read();assert.deepEqual(calls,[]);
 const signal=new AbortController().signal;
 const one=session.codex(signal);
 finish(result);assert.deepEqual(await one,['available']);
 const two=session.codex(signal);
 finish({choices:[],issue:'chat_codex_login',notice:'private'});await assert.rejects(two,{code:'chat_codex_login'});
 const late=session.codex(signal);
 config.capabilityToken='other';finish(result);
 await assert.rejects(late,{code:'reader_api_pairing_changed'});
 await session.read();const next=session.codex(signal);
 session.close();finish(result);await assert.rejects(next);
 assert.deepEqual(calls,['codex','codex','codex','codex']);
});
