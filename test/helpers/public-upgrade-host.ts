import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import type { TestContext } from 'node:test';
import { compileFunction } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { JSDOM } from 'jsdom';

export const publicId = 'siyuan-ai-collab';
export const otherId = 'siyuan-hermes-workbench';
export const privatePath = (name: string, key: string) => '/data/storage/petal/' + name + '/' + key;
export const json = (value: unknown) => JSON.stringify(value, null, 2) + '\r\n';

const manifest = JSON.parse(readFileSync(new URL('../../plugin.json', import.meta.url), 'utf8'));
const { outputFiles } = buildSync({
  entryPoints: [fileURLToPath(new URL('../../src/index.ts', import.meta.url))],
  platform: 'browser', format: 'cjs', bundle: true, external: ['siyuan'], write: false,
});
const evaluatePlugin = compileFunction(outputFiles[0].text, ['module', 'exports', 'require']);

// The SDK's plugin-scoped operations and the kernel's uncached file API see the same files.
// Unknown routes fail and are retained even if the plugin catches the error.
export function upgradeHost(t: TestContext, respond?: (url: string, init?: RequestInit) => Response | undefined) {
  const dom = new JSDOM('<!doctype html><body></body>');
  const previous = { document: globalThis.document, window: globalThis.window, MutationObserver: globalThis.MutationObserver, fetch: globalThis.fetch };
  Object.assign(globalThis, { document: dom.window.document, window: dom.window, MutationObserver: dom.window.MutationObserver });
  const files = new Map<string, string>();
  const reads: string[] = [], writes: string[] = [], unexpected: string[] = [];
  const opened: unknown[] = [];
  const read = (path: string) => { reads.push(path); return files.get(path); };
  const write = (path: string, bytes: string) => { writes.push(path); files.set(path, bytes); };
  const put = (name: string, key: string, value: unknown) => files.set(privatePath(name, key), json(value));

  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url === '/api/file/getFile') {
      const bytes = read(JSON.parse(String(init?.body)).path);
      return bytes === undefined ? Response.json({ code: 404 }, { status: 202 }) : new Response(bytes);
    }
    if (url === '/api/file/putFile') {
      const form = init?.body as FormData;
      write(String(form.get('path')), await (form.get('file') as Blob).text());
      return Response.json({ code: 0, data: null });
    }
    try {
      const response = respond?.(url, init);
      if (response) return response;
      // Background preparation checks the Reader host gate during layout startup.
      // Model the real read-only version API; keep unknown routes and all stored bytes strict.
      if (url === '/api/system/version') return Response.json({ code: 0, data: '3.8.10' });
    } catch (error) {
      unexpected.push(url);
      throw error;
    }
    unexpected.push(url === '/api/query/sql' ? String(init?.body) : url);
    throw Error('Unexpected request to ' + url);
  };

  class HostPlugin {
    readonly name = manifest.name;
    readonly app = { appId: 'public-upgrade-fixture' };
    readonly data: Record<string, unknown> = {};
    readonly models: Record<string, unknown> = {};
    readonly eventBus = { on() {}, off() {} };
    addCommand() {}
    addDock() { return {}; } // The sidebar is initially closed.
    addIcons() {}
    addTopBar() { return dom.window.document.createElement('button'); }
    addTab(options: { type: string }) { return this.models[this.name + options.type] = () => {}; }
    async loadData(key: string) {
      const bytes = read(privatePath(this.name, key));
      return bytes === undefined ? undefined : JSON.parse(bytes);
    }
    async saveData(key: string, value: unknown) { write(privatePath(this.name, key), json(value)); }
  }
  const sdk = { Plugin: HostPlugin, getAllEditor: () => [], openTab: async (options: unknown) => { opened.push(options); } };
  const module = { exports: {} as any };
  evaluatePlugin(module, module.exports, (name: string) => { assert.equal(name, 'siyuan'); return sdk; });
  let active: any;
  async function unload() {
    if (!active) return;
    const unloading = active;
    active = undefined;
    await unloading.onunload();
    await setImmediate();
  }
  async function start() {
    await unload();
    active = new module.exports.default();
    active.onload();
    active.onLayoutReady();
    await setImmediate(); // Settings and already-resolved kernel reads on startup.
    return active;
  }
  t.after(async () => {
    try { await unload(); assert.deepEqual(unexpected, []); }
    finally { dom.window.close(); Object.assign(globalThis, previous); }
  });
  return { files, reads, writes, put, start, unload, opened };
}
