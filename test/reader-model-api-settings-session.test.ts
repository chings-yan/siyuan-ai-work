import test from 'node:test';
import assert from 'node:assert/strict';
import {ReaderModelApiSettingsSession} from '../src/reader/model-api-settings-session.ts';

const local = {bridgeUrl:'http://127.0.0.1:8782',capabilityToken:'fictional-pairing-a'};
const initial = {baseUrl:'',model:'',configured:false,keyPresent:false,revision:0};
const input = {baseUrl:'http://localhost:9000/v1',model:'demo',expectedRevision:0,apiKey:'fictional-model-key'};

function fixture() {
  let config={...local};
  const writes:string[]=[];
  let onRead=async()=>initial;
  const session=new ReaderModelApiSettingsSession(()=>config, connection=>({
    readerApiSettings:async()=>({data:await onRead()}),
    saveReaderApiSettings:async body=>{
      writes.push(connection.bridgeUrl);
      return {data:{baseUrl:body.baseUrl,model:body.model,keyPresent:true,configured:true,revision:1}};
    },
  }));
  return {session,writes,setConfig:(value:typeof local)=>{config=value;},setRead:(read:()=>Promise<typeof initial>)=>{onRead=read;}};
}
test('configuring a model API uses the paired Bridge that supplied the settings even if a second Bridge has the same revision',async()=>{
  const f=fixture();
  await assert.rejects(f.session.save(input));assert.equal(f.writes.length,0);
  assert.deepEqual(await f.session.read(),initial);
  f.setConfig({...local,bridgeUrl:'http://127.0.0.1:8783'});
  await assert.rejects(f.session.save(input));assert.equal(f.writes.length,0);
  await f.session.read();
  assert.equal((await f.session.save(input)).model,'demo');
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
