import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
// @ts-expect-error packaging helpers run as native ESM
import {verifyProgramZipPaths, verifyZip, zipFiles} from '../scripts/package.mjs';

async function archive(path: string) {
  const zip = new JSZip();
  zip.file('plugin.json', '{"name":"synthetic"}', {createFolders: false});
  zip.file(path, '# synthetic fixture', {createFolders: false});
  return zip.generateAsync({type: 'nodebuffer'});
}

test('distributed ZIP paths reject hidden files and directories at every depth', async () => {
  for (const path of ['.env.example', '.git/config', 'bridge/scripts/.env.example', 'bridge/.state/config.json', 'bridge/scripts/.DS_Store', 'bridge/.hidden/']) {
    await assert.rejects(verifyProgramZipPaths(await archive(path)), /Invalid distributed program path/);
  }
});

test('distributed ZIP checks original unsafe paths before ZIP normalization', async () => {
  for (const path of ['../escape.txt', 'bridge/../escape.txt', '/absolute.txt', 'bridge\\escape.txt', 'bridge/CON.txt']) {
    await assert.rejects(verifyProgramZipPaths(await archive(path)), /Invalid distributed program path/);
  }
});

test('ordinary dotted filenames and the visible Bridge examples remain distributable', async () => {
  for (const path of ['bridge/scripts/bridge.env.example', 'scripts/bridge.env.example', 'scripts/hermes-serve.env.example', 'LICENSES/jszip-LICENSE.markdown']) {
    await verifyProgramZipPaths(await archive(path));
  }
});

test('source ZIP verification still preserves reviewed Git and workflow files', async () => {
  const files = new Map([['.gitignore', Buffer.from('dist/\n')], ['.github/workflows/publish.yml', Buffer.from('name: synthetic\n')]]);
  const bytes = await zipFiles(files);
  await verifyZip(bytes, files);
  await assert.rejects(verifyProgramZipPaths(bytes), /Invalid distributed program path/);
});
