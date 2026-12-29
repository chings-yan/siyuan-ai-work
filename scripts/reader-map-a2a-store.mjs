import { constants } from 'node:fs';
import { link, lstat, mkdir, open, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { restrictPrivatePath, verifyPrivatePath } from './bridge-private-file.mjs';
import { digest, isObject, MapFault } from './reader-map-a2a-protocol.mjs';

async function syncDirectory(path) {
  // Windows does not expose directory handles through Node's fs.open.
  if (process.platform === 'win32') return;
  const fd = await open(path, 'r');
  try { await fd.sync(); } finally { await fd.close(); }
}

export function operationFiles(directory, operationId) {
  // Reader never supplies a filesystem component. Exact operation ownership lives in the intent.
  const prefix = digest(operationId);
  const file = kind => join(directory, prefix + '.' + kind + '.json');
  let checkedWindowsDirectory;
  async function checkDirectory(created = false) {
    const info = await lstat(directory);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new MapFault('reader_map_storage');
    if (process.platform !== 'win32') {
      if (info.mode & 0o077) throw new MapFault('reader_map_storage');
      return;
    }
    // Verify the ACL once per operation. Re-check if the directory itself is replaced.
    const identity = [info.dev, info.ino, info.birthtimeMs].join('/');
    if (checkedWindowsDirectory === identity) return;
    if (created) await restrictPrivatePath(directory, true);
    else await verifyPrivatePath(directory, true);
    checkedWindowsDirectory = identity;
  }
  async function read(kind) {
    try {
      await checkDirectory();
      const target = file(kind);
      const info = await lstat(target);
      // Single-call transports keep a private local result. A2A tasks keep metadata and fetch the result upstream.
      const storesOutput = kind === 'api-result' || kind === 'hermes-result' || kind === 'codex-result';
      const limit = storesOutput ? 800 * 1024 : 4096;
      if (!info.isFile() || info.isSymbolicLink() || info.size > limit ||
          storesOutput && process.platform !== 'win32' && (info.mode & 0o077)) throw new Error();
      const fd = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
      try {
        const value = JSON.parse(await fd.readFile('utf8'));
        if (!isObject(value)) throw new Error();
        return value;
      } finally { await fd.close(); }
    } catch (error) {
      if (error?.code === 'ENOENT') return null;
      throw new MapFault('reader_map_storage');
    }
  }

  // Stage, flush, and publish without replacing any existing record. A competing bridge
  // process can only observe a complete file, and only one caller acquires the right to send.
  async function publish(kind, record) {
    const temp = join(directory, '.' + randomUUID() + '.tmp');
    let staged = false;
    try {
      const created = await mkdir(directory, { recursive: true, mode: 0o700 });
      await checkDirectory(Boolean(created));
      if (created) await syncDirectory(dirname(directory));
      const fd = await open(temp, 'wx', 0o600);
      staged = true;
      try { await fd.writeFile(JSON.stringify(record), 'utf8'); await fd.sync(); } finally { await fd.close(); }
      try { await link(temp, file(kind)); }
      catch (error) {
        if (error?.code !== 'EEXIST') throw error;
        const value = await read(kind);
        if (!value) throw new Error();
        return { fresh: false, value };
      }
      await syncDirectory(directory);
      return { fresh: true, value: record };
    } catch {
      throw new MapFault('reader_map_storage');
    } finally {
      if (staged) await unlink(temp).catch(() => {});
    }
  }
  return { read, publish };
}
