import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {SettingsDialog} from '../src/work/settings-dialog.ts';
import {tick} from './shared-ui-fixture.ts';

test('first connection has an automatic action and keeps manual credentials out of the required path',async()=>{
 const dom=new JSDOM('<body><button id="open">设置</button></body>'),doc=dom.window.document;
 let finish!:(value:any)=>void;
 const view=new SettingsDialog(doc,{
  bridgeUrl:()=> 'http://127.0.0.1:8782',bridgeStatus:()=>'',save:async()=>{},connections:()=>[],
  autoConnectBridge:async(_input:any,current:()=>boolean,progress:(s:string)=>void)=>{
   assert.equal(current(),true);progress('正在启动本机连接组件…');
   return new Promise(resolve=>{finish=resolve;});
  },
 } as any);
 try{
  view.open(doc.querySelector('#open')!,'hermes');
  const button=doc.querySelector<HTMLButtonElement>('[data-settings-action="auto-connect"]');
  assert.ok(button,'fresh installs must offer automatic local setup');
  assert.equal(doc.querySelector<HTMLButtonElement>('[data-settings-action="detect-bridge"]')!.hidden,true);
  assert.equal(doc.querySelector('[data-bridge-status]')!.textContent,'连接这台电脑上的 Hermes');
  assert.equal(doc.querySelector<HTMLDetailsElement>('[data-connection-step="pairing"]')!.open,false);
  button.click();await tick();
  assert.match(doc.querySelector('[data-auto-connect-status]')!.textContent||'',/正在启动/);
  assert.equal(button.disabled,true);
  finish({url:'http://127.0.0.1:8782',message:'',bridgeAuthenticated:true,hermesReady:false,connections:[],saveOutcome:'bridge-only',evidence:{checkedAt:new Date().toISOString(),code:'ok',reads:[],companion:null}});
  await tick();assert.equal(button.disabled,false);
  assert.match(doc.querySelector('[data-bridge-status]')!.textContent||'',/尚未找到 Hermes/);
  assert.equal(button.hidden,true,'after setup the next action is checking Hermes, not preparing the same component again');
  assert.equal(doc.querySelector<HTMLButtonElement>('[data-settings-action="detect-bridge"]')!.hidden,false);
  assert.equal(doc.querySelector<HTMLInputElement>('[data-setting="bridgeToken"]')!.value,'');
  assert.doesNotMatch(doc.querySelector('[data-auto-connect-status]')!.textContent||'',/正在启动/);
 }finally{view.dispose();dom.window.close();}
});
