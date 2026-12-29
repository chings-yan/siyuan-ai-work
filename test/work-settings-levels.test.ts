import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {SettingsDialog} from '../src/work/settings-dialog.ts';
const tick=()=>new Promise(r=>setTimeout(r,0));
test('modal sections preserve unsaved inputs and show a detected Bridge without saving or navigating',async()=>{
 const dom=new JSDOM('<body><aside></aside></body>');let saves=0;
 const actions={bridgeUrl:()=> 'http://127.0.0.1:8782',bridgeStatus:()=>'',save:async()=>{saves++;},
  detectBridge:async()=>({url:'http://127.0.0.1:8783',message:'找到本机 Bridge，请保存地址'})};
 const view=new SettingsDialog(dom.window.document,actions);view.open(dom.window.document.querySelector('aside')!);
 const overlay=dom.window.document.querySelector<HTMLElement>('.sac-settings-overlay')!;
 overlay.querySelector<HTMLButtonElement>('[data-settings-action="hermes"]')!.click();
 const url=overlay.querySelector<HTMLInputElement>('[data-setting="baseUrl"]')!;url.value='http://127.0.0.1:8784';
 overlay.querySelector<HTMLButtonElement>('[data-settings-action="work"]')!.click();await tick();
 overlay.querySelector<HTMLButtonElement>('[data-settings-action="hermes"]')!.click();assert.equal(url.value,'http://127.0.0.1:8784');
 overlay.querySelector<HTMLButtonElement>('[data-settings-action="detect-bridge"]')!.click();await tick();
 assert.equal(url.value,'http://127.0.0.1:8783');assert.equal(saves,0);assert.ok(overlay.querySelector('[data-settings-action="confirm-bridge"]'));assert.equal(overlay.isConnected,true);
 assert.match(overlay.querySelector('[data-bridge-status]')!.textContent||'',/找到本机 Bridge/);view.dispose();dom.window.close();
});
