import test from 'node:test';
import assert from 'node:assert/strict';
import {BridgeError} from '../src/bridge.ts';
import {resolveReadingModel} from '../src/reader/generation-model.ts';
import type {WorkMapChoice} from '../src/reader/work-map-types.ts';

const work='20261203000000-work001';
const reading:WorkMapChoice={name:'精读助手',profile:'reading',agentId:'class',connectionId:'hermes-a2a-local',installId:null,identity:'a'.repeat(64)};
const api:WorkMapChoice={name:'模型服务',profile:'small',agentId:'reader-api',connectionId:'reader-model-api',installId:null,identity:'b'.repeat(64)};

test('maps retain the saved Hermes destination and explain its outage when a different API remains available',async()=>{
  const result=await resolveReadingModel({
    agents:async()=>[api],modelCatalog:async()=>({agents:[api],sources:{hermes:'unreachable',api:'ready'}}),
    agentPreference:async()=>({agent:null,inherited:false,unavailable:reading}),
  },work,'导图');
  assert.equal(result.agent,null);assert.equal(result.unconfigured,false);
  assert.match(result.issue,/精读助手/);assert.match(result.issue,/无法连接.*Hermes/);
  assert.match(result.issue,/阅读模型/);
});

test('review displays both empty source causes before the first model selection',async()=>{
  const result=await resolveReadingModel({
    agents:async()=>[],modelCatalog:async()=>({agents:[],sources:{hermes:'unauthorized',api:'unconfigured'}}),
    preferredAgent:async()=>null,
  },work,'题卡');
  assert.equal(result.agent,null);assert.equal(result.unconfigured,true);
  assert.match(result.issue,/Hermes.*拒绝.*授权/);assert.match(result.issue,/尚未添加 API 服务商/);
});

test('catalog failures are translated even when reading the saved model also fails',async()=>{
  await assert.rejects(resolveReadingModel({
    agents:async()=>{throw Error('opaque upstream message');},modelCatalog:async()=>{throw new BridgeError('opaque catalog response',404,'reader_generation_unsupported');},
    preferredAgent:async()=>{throw Error('opaque preference response');},
  },work,'题卡'),error=>{
    assert.ok(error instanceof Error);assert.match(error.message,/更新.*Bridge/);
    assert.doesNotMatch(error.message,/opaque/);return true;
  });
});
