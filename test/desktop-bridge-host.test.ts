import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import * as path from 'node:path';
import {DesktopBridge} from '../src/work/desktop-bridge.ts';

test('desktop process lives in the app main process and releases renderer callbacks after setup',async()=>{
 class Child extends EventEmitter{
  connected=true;
  disconnect(){this.connected=false;}
  unref(){}
  send(input:any,cb:(error?:Error)=>void){
   assert.equal(input.parentPid,12345);assert.equal(input.expectedUrl,'http://127.0.0.1:8782');
   cb();queueMicrotask(()=>this.emit('message',{type:'ready',url:'http://127.0.0.1:8782',token:'c'.repeat(64),started:true}));
  }
 }
 const child=new Child();
 const host:any={siyuan:{config:{system:{workspaceDir:'/synthetic/workspace'}}},require:(name:string)=>{
  if(name==='process')return {versions:{electron:'44.10.0'},execPath:'/synthetic/siyuan',env:{},ppid:222};
  if(name==='path')return path;
  if(name==='fs')return {existsSync:()=>true,lstatSync:()=>({isFile:()=>true})};
  if(name==='@electron/remote')return {process:{pid:12345},require:(name:string)=>{
   assert.equal(name,'child_process');return {spawn:(exe:string,args:string[],options:any)=>{
    assert.equal(exe,'/synthetic/siyuan');
    assert.deepEqual(args,[path.normalize('/synthetic/workspace/data/plugins/siyuan-ai-collab/bridge/scripts/desktop-bridge.mjs')]);
    assert.equal(options.windowsHide,true);assert.equal(options.env.ELECTRON_RUN_AS_NODE,'1');
    return child;
   }};
  }};
  throw Error('Do not spawn in the renderer: its Node handles disappear on reload');
 }};
 const bridge=new DesktopBridge('siyuan-ai-collab',()=>host);
 const result=await bridge.ensure('http://127.0.0.1:8782','connect');
 assert.equal(result?.started,true);assert.equal(child.connected,false);
 for(const event of ['message','exit','error'])assert.equal(child.listenerCount(event),0,'no callback into a destroyed renderer');
});
