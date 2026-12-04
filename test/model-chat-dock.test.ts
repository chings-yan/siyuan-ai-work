import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createChatShell} from '../src/ui.ts';
import {DockModelChat} from '../src/model-chat/dock.ts';
import type {ModelChatScope} from '../src/model-chat/contracts.ts';

test('工作对话 exposes both modes and mounts only the checked foreground scope',async()=>{
 const doc=new JSDOM('<body>'+createChatShell({taskIntegration:false})+'</body>').window.document;
 const shell=doc.querySelector<HTMLElement>('.hwb-chat')!;
 assert.equal(shell.querySelector('[data-action="model-chat"]')?.textContent,'模型对话');
 let scope:ModelChatScope|null={kind:'work',id:'20261201000000-abcdefg'};
 const panels:{scope:ModelChatScope;current:()=>boolean;closed:boolean}[]=[];
 const dock=new DockModelChat(shell,()=>scope,(host,active,current)=>{
  const panel={scope:active,current,closed:false};panels.push(panel);host.textContent=active.id;return {dispose(){panel.closed=true;}};
 });
 shell.dataset.dockView='model-chat';dock.sync();assert.equal(panels.length,1);assert.equal(panels[0].current(),true);
 dock.sync();assert.equal(panels.length,1);
 scope={kind:'document',id:'20261201000001-abcdefg'};assert.equal(panels[0].current(),false);dock.sync();assert.equal(panels[0].closed,true);assert.deepEqual(panels[1].scope,scope);
 scope=null;dock.sync();assert.match(shell.querySelector('[data-dock-model-chat]')!.textContent!,/打开/);
 shell.dataset.dockView='chat';dock.sync();assert.equal(shell.querySelector<HTMLElement>('[data-dock-model-chat]')!.hidden,true);dock.dispose();
});