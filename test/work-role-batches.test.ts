import test from 'node:test';
import assert from 'node:assert/strict';
import { WorkGoalError, WorkService } from '../src/work/service.ts';
import { SiYuanWorkHost } from '../src/work/siyuan-host.ts';
import { WorkStore } from '../src/work/store.ts';

const id = (n: number) => '20261222090000-' + String(n).padStart(7, '0');
const root = id(0);
type Attrs = Record<string, string>;
const goal = {'custom-ai-work-role':'goal'};
const external = (n: number) => ({'custom-ai-work-role':'external-ref','custom-ai-work-document-id':id(n)});

function fixture(count: number) {
  const ids = Array.from({length:count}, (_, i) => id(i+1));
  const attrs = new Map<string, Attrs>(ids.map(key => [key, {id:key}]));
  attrs.set(root, {id:root, 'custom-ai-work-v0':'1'});
  const singles:string[] = [], batches:string[][] = [], writes:string[] = [];
  const hooks = {
    batch:(keys:string[]):unknown => Object.fromEntries(keys.slice().reverse().map(key=>[key,attrs.get(key)])),
    single:(key:string):unknown => attrs.get(key)
  };
  const host = new SiYuanWorkHost(async (path, body) => {
    const key = String(body.id);
    switch(path) {
      case '/api/block/getChildBlocks': return ids.map(id=>({id}));
      case '/api/attr/getBlockAttrs':
        if(key!==root) singles.push(key);
        return hooks.single(key);
      case '/api/attr/batchGetBlockAttrs':
        batches.push(body.ids as string[]);
        return hooks.batch(body.ids as string[]);
      case '/api/block/getBlockKramdown': return {kramdown:'**目标**：整理资料'};
      case '/api/query/sql': return [{content:'资料'}];
      case '/api/attr/setBlockAttrs':
        writes.push(key);
        Object.assign(attrs.get(key)!, body.attrs);
        return null;
      default: assert.fail('unexpected API '+path);
    }
  });
  const store = new WorkStore({loadData:()=>undefined, saveData:()=>assert.fail('unexpected save')});
  return {service:new WorkService(host,store),ids,attrs,singles,batches,writes,hooks};
}

test('large Work role reads use bounded batches, retaining native order and the goal',async()=>{
  const f=fixture(203);
  f.attrs.set(id(2),external(900));
  f.attrs.set(id(4),external(901));
  f.attrs.set(id(101),goal);
  f.attrs.set(id(203),external(902));
  assert.deepEqual(await f.service.readCatalogWork(root),{
    work:{id:root,title:'资料',goal:'整理资料',status:'active'},
    external:[id(900),id(901),id(902)]
  });
  assert.deepEqual(f.batches.map(batch=>batch.length),[100,100,3]);
  assert.deepEqual(f.batches.flat(),f.ids);
  assert.deepEqual(f.singles,[]);
});

test('small Work roots use the existing single-block path',async()=>{
  for(const count of [0,1,2]){
    const f=fixture(count);
    await f.service.readWork(root);
    assert.deepEqual(f.batches,[]);
    assert.deepEqual(f.singles,f.ids);
  }
});

test('only absent batch keys are re-read; unmarked blocks and missing roles remain distinguishable',async()=>{
  const f=fixture(5);
  f.attrs.set(id(2),{});
  f.attrs.set(id(5),external(800));
  f.hooks.batch=()=>({[id(1)]:{},[id(3)]:goal,[id(4)]:{id:id(4)}});
  assert.deepEqual(await f.service.listExternalDocuments(root),[id(800)]);
  assert.deepEqual(f.singles,[id(2),id(5)]);
  f.attrs.set(id(2),{id:id(3)});
  await assert.rejects(f.service.setStatus(root,'completed',true),/属性/);
  assert.deepEqual(f.writes,[]);
});

test('a failed, malformed or foreign batch cannot authorize writes or trigger bulk retry', async()=>{
  for(const bad of [null,[],false,{[root]:{}},{[id(1)]:null},{[id(2)]:[]},{[id(2)]:{value:3}},{[id(3)]:{id:id(1)}}]){
    const f=fixture(5);
    f.hooks.batch=()=>bad;
    await assert.rejects(f.service.setStatus(root,'completed',true),/属性/);
    assert.deepEqual(f.singles,[]);
    assert.deepEqual(f.writes,[]);
  }
  const f=fixture(5);
  f.hooks.batch=()=>{throw Error('offline');};
  await assert.rejects(f.service.readWork(root),/offline/);
  assert.deepEqual(f.singles,[]);
});

test('duplicate goals across batches block writes and a successful status change reads fresh roles',async()=>{
  const f=fixture(180);
  f.attrs.set(id(1),goal);
  f.attrs.set(id(180),goal);
  await assert.rejects(f.service.setStatus(root,'completed',true),WorkGoalError);
  assert.deepEqual(f.writes,[]);
  f.attrs.set(id(180),{});
  await f.service.setStatus(root,'completed',true);
  assert.deepEqual(f.writes,[root]);
  assert.deepEqual(f.batches.map(batch=>batch.length),[100,80,100,80,100,80]);
});
