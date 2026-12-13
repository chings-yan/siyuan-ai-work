import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {PdfJobWatch} from '../src/reader/pdf-job-watch.ts';

test('opening Reader without importing a book does not initialise the archive engine',async()=>{
  const req=createRequire(import.meta.url);
  const engine=req.resolve('jszip');
  assert.equal(!!req.cache[engine],false);
  const {isEpubName}=await import('../src/reader/epub.ts');
  assert.equal(isEpubName('本地书.epub'),true);
  assert.equal(!!req.cache[engine],false);
});

test('queue signals carry no content, coalesce and never outlive the receiving view',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const channels:Channel[]=[];
  class Channel {
    onmessage?:(e:{data:unknown})=>void;
    closed=false;
    constructor(readonly name:string){channels.push(this);}
    postMessage(data:unknown){
      assert.equal(data,'changed');
      for(const c of channels)if(c!==this&&!c.closed&&this.name===c.name)c.onmessage?.({data});
    }
    close(){this.closed=true;}
  }
  const old=Object.getOwnPropertyDescriptor(globalThis,'window');
  Object.defineProperty(globalThis,'window',{configurable:true,value:{BroadcastChannel:Channel}});
  const seen=[0,0,0];
  const watchers=['one','one','two'].map((name,i)=>new PdfJobWatch(name,async()=>{seen[i]++;}));
  try{
    for(const watch of watchers)watch.start(false);
    for(let i=0;i<8;i++)watchers[0].published(true);
    t.mock.timers.tick(100);await Promise.resolve();assert.deepEqual(seen,[0,1,0]);
    watchers[0].published(false);watchers[1].dispose();t.mock.timers.tick(500);
    assert.deepEqual(seen,[0,1,0]);
  }finally{
    for(const watch of watchers)watch.dispose();
    if(old)Object.defineProperty(globalThis,'window',old);else Reflect.deleteProperty(globalThis,'window');
  }
  assert.ok(channels.every(c=>c.closed));
});
