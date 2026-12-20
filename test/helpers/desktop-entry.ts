import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {lstatSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import * as path from 'node:path';
import {fileURLToPath} from 'node:url';

// Exercise the shipped desktop entry and its exact immutable factory. The host
// shim exists only while the module loads, so ordinary browser fixtures retain
// their original capabilities when a plugin instance later starts.
export function loadDesktopModule<T>(entryURL: URL, load: () => T): T {
  const entry = fileURLToPath(entryURL);
  const source = readFileSync(entry, 'utf8');
  if (!source.startsWith('"use strict";const installer=window.require("path").join(')) return load();
  const target = /"data","plugins","([a-z0-9-]+)","(runtime-[a-f0-9]{64}\.cjs)"/.exec(source);
  assert.ok(target, 'Unknown desktop entry layout');
  const [, pluginId, filename] = target;
  const directory = path.dirname(entry);
  const candidates = [path.join(directory, filename), path.join(directory, pluginId, filename)];
  const factory = candidates.find(candidate => {
    try {const stat = lstatSync(candidate); return stat.isFile() && !stat.isSymbolicLink();}
    catch (error: any) {if (error.code === 'ENOENT') return false; throw error;}
  });
  assert.ok(factory, 'The packaged desktop factory is missing');
  const digest = createHash('sha256').update(readFileSync(factory)).digest('hex');
  assert.equal(filename, 'runtime-' + digest + '.cjs');
  const host = globalThis.window as any;
  assert.ok(host, 'A desktop entry needs the current fixture window');
  const originalRequire = Object.getOwnPropertyDescriptor(host, 'require');
  const originalSiyuan = Object.getOwnPropertyDescriptor(host, 'siyuan');
  const previous = host.siyuan;
  const workspace = previous?.config?.system?.workspaceDir ?? path.join(directory, 'desktop-fixture-workspace');
  const installed = path.resolve(workspace, 'data', 'plugins', pluginId, filename);
  const requireEntry = createRequire(entryURL);
  const restore = (name: string, descriptor?: PropertyDescriptor) => {
    if (descriptor) Object.defineProperty(host, name, descriptor);
    else delete host[name];
  };
  try {
    Object.defineProperty(host, 'siyuan', {configurable: true, value: {
      ...previous, config: {...previous?.config, system: {...previous?.config?.system, workspaceDir: workspace}},
    }});
    Object.defineProperty(host, 'require', {configurable: true, value: (specifier: string) => {
      if (specifier === 'path') return path;
      assert.equal(path.resolve(specifier), installed, 'Unexpected native access while loading the desktop fixture');
      return requireEntry(factory);
    }});
    return load();
  } finally {
    restore('require', originalRequire);
    restore('siyuan', originalSiyuan);
  }
}
