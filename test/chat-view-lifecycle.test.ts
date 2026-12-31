import {loadDesktopModule} from './helpers/desktop-entry.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createRequire } from 'node:module';
import Module from 'node:module';

function harness(t: import('node:test').TestContext) {
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="dock"></div></body></html>');
  Object.assign(globalThis, { document: dom.window.document, window: dom.window, MutationObserver: dom.window.MutationObserver });
  let dock: any;
  const reads:string[]=[],writes:string[]=[];
  const container = dom.window.document.getElementById('dock')!;
  class PluginStub {
    models = {};
    addTab() {}
    addCommand() {}
    eventBus = { on: () => undefined, off: () => undefined };
    async loadData(key:string) { reads.push(key);return undefined; }
    async saveData(key:string) { writes.push(key); }
    addIcons() {}
    addDock(options: any) { dock = options; options.init.call({ element: container }); return {}; }
  }
  const originalLoad = (Module as any)._load;
  (Module as any)._load = function(request: string, parent: any, isMain: boolean) {
    if (request === 'siyuan') return { Plugin: PluginStub, getAllEditor: () => [] };
    return originalLoad.call(this, request, parent, isMain);
  };
  let PluginClass: any;
  try { const require = createRequire(import.meta.url); delete require.cache[require.resolve('../dist/index.js')]; PluginClass = loadDesktopModule(new URL('../dist/index.js', import.meta.url), () => require('../dist/index.js')).default; }
  finally { (Module as any)._load = originalLoad; }
  const plugin = new PluginClass();
  plugin.currentDocumentId = () => '';
  plugin.onload();
  t.after(() => { plugin.onunload(); dom.window.close(); });
  return { plugin, dom, container, reads, writes, destroy: () => dock.destroy.call({ element: container }) };
}

test('dock and settings omit retired rooms without reading or rewriting old local links', async t => {
  const f=harness(t),shell=f.container.querySelector<HTMLElement>('.hwb-chat')!;
  assert.equal(f.plugin.selectedConnectionId,'serve-local');
  const composer = shell.querySelector<HTMLTextAreaElement>('[data-composer] textarea')!;
  composer.value = 'Hermes 草稿';
  assert.ok(shell.querySelector('[data-action="associate-hermes-room"]'));
  assert.equal(shell.querySelector('[data-ekko-panel],[data-action="associate-ekko"]'),null);
  shell.querySelector<HTMLButtonElement>('[data-action="toggle-settings"]')!.click();
  const overlay=f.dom.window.document.querySelector('.sac-settings-overlay')!;
  assert.equal(overlay.querySelector('nav [data-settings-action=agents]')?.textContent,'模型与连接');
  assert.ok(overlay.querySelector('[data-settings-action="agents"]'));
  assert.equal(overlay.querySelector('[data-settings-action="ekko"],[data-settings-ekko-form]'),null);
  f.plugin.settingsDialog.close();
  await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal([...f.reads,...f.writes].some(k=>/work-rooms-v1|ekko-send-pending/.test(k)),false);
  assert.equal(shell.dataset.surface, 'chat');
  assert.equal(composer.value, 'Hermes 草稿');
});

test('packaged dock keeps existing Hermes write proposals on the Chat surface', async t => {
  const f = harness(t);
  f.plugin.activeThreadId = 'chat-1';
  f.plugin.pendingProposal = { threadId: 'chat-1', targetDocumentId: '20260923123456-abcdefg', items: [] };
  f.plugin.renderProposal(f.container);
  const proposal = f.container.querySelector<HTMLElement>('[data-proposal]')!;
  assert.equal(proposal.hidden, false);
  f.plugin.renderThreads(f.container);
  assert.equal(proposal.hidden, false);
});

test('packaged dock destruction and floating close remove only their own views', async t => {
  const f = harness(t);
  assert.ok(f.plugin.chatViews.has(f.container));
  f.plugin.toggleFloatingPanel();
  const panel = f.dom.window.document.getElementById('siyuan-ai-collab-panel')!;
  assert.ok(f.plugin.chatViews.has(panel));
  f.destroy();
  assert.equal(f.plugin.chatViews.has(f.container),false);
  assert.ok(f.plugin.chatViews.has(panel));
  f.plugin.toggleFloatingPanel();
  assert.equal(f.plugin.chatViews.has(panel), false);
  assert.equal(f.dom.window.document.getElementById('siyuan-ai-collab-panel'), null);
});
