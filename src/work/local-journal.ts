import type { StoragePort } from './store.ts';
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex } from '@noble/hashes/utils';

export function journalId(fields: unknown[]): string {
  return bytesToHex(sha256(new TextEncoder().encode(JSON.stringify(fields))));
}

// Queue only outstanding mutations. Each change reads the latest record under
// the lock, so two views never replace the whole file from an old snapshot.
const pending = new WeakMap<StoragePort, Map<string,Promise<unknown>>>();
export function changeLocal<T>(store: StoragePort, key: string, change: (raw: unknown) => T | Promise<T>): Promise<T> {
  const writes = pending.get(store) ?? new Map<string,Promise<unknown>>();
  pending.set(store,writes);
  const run = async () => {
    const raw = await store.loadData(key);
    const next = await change(raw);
    if(next!==raw)await store.saveData(key,next);
    return next;
  };
  const task = (writes.get(key) ?? Promise.resolve()).catch(()=>{}).then(async () => {
    if(globalThis.navigator?.locks)return await navigator.locks.request('hermes-'+key,run);
    return await run();
  });
  writes.set(key,task);
  const release = () => { if (writes.get(key)===task) writes.delete(key); };
  void task.then(release,release);
  return task;
}

export async function readLocal(store: StoragePort,key: string) {
  await pending.get(store)?.get(key);
  return store.loadData(key);
}
export async function drainLocal(store:StoragePort) {
  let failure:PromiseRejectedResult|undefined;
  while(pending.get(store)?.size) {
    const writes=await Promise.allSettled([...pending.get(store)!.values()]);
    failure??=writes.find((result):result is PromiseRejectedResult=>result.status==='rejected');
  }
  if(failure)throw failure.reason;
}
