import { createHash } from 'node:crypto';

// This capability attests a bounded, read-only comparison of two complete
// reads. It does not attest a transaction across pages or a finished run.
export const HISTORY_SNAPSHOT_CAPABILITY = 'hermes-history-snapshot-v1';
export const snapshotError = (code = 'history_snapshot_unverified') => Object.assign(new Error('History snapshot unavailable'), { code });
const deadlines = new WeakMap();

export function assertSnapshotActive(signal) {
  const budget = signal && deadlines.get(signal);
  if (budget && performance.now() >= budget.until) {
    budget.controller.abort();
    throw snapshotError('history_snapshot_timeout');
  }
  signal?.throwIfAborted();
}

export async function withSnapshotDeadline(operation, timeoutMs = 10_000) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw snapshotError();
  const controller = new AbortController();
  deadlines.set(controller.signal, { controller, until: performance.now() + timeoutMs });
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(snapshotError('history_snapshot_timeout')); }, timeoutMs);
  });
  try { const result = await Promise.race([operation(controller.signal), timeout]); assertSnapshotActive(controller.signal); return result; }
  finally { clearTimeout(timer); controller.abort(); deadlines.delete(controller.signal); }
}

export async function captureHistorySnapshot({ source, readComplete, verifyUnchanged, signal }) {
  assertSnapshotActive(signal);
  // Both passes must finish before anything is returned. Hash JSON records
  // incrementally, including hidden rows and metadata. Newlines are unambiguous
  // delimiters in compact JSON and the digest is independent of page breaks.
  const messages = [];
  let previous;
  for (let pass = 0; pass < 2; pass++) {
    const records = createHash('sha256'), display = createHash('sha256');
    let pages = 0;
    const consume = (rows, visible) => {
      assertSnapshotActive(signal);
      if (!Array.isArray(rows) || !Array.isArray(visible)) throw snapshotError();
      for (const row of rows) records.update(JSON.stringify(row)).update('\n');
      for (const message of visible) {
        display.update(JSON.stringify(message)).update('\n');
        if (pass === 1) messages.push(message);
      }
      pages++;
    };
    const result = await readComplete(signal, consume);
    assertSnapshotActive(signal);
    // A gateway may also return one fully validated read instead of pages.
    if (!pages) consume(result?.records, result?.messages);
    else if (result?.pages !== pages) throw snapshotError();
    const signature = records.digest('hex') + display.digest('hex');
    if (pass === 1 && signature !== previous) throw snapshotError('history_snapshot_changed');
    previous = signature;
    assertSnapshotActive(signal);
  }
  await verifyUnchanged();
  assertSnapshotActive(signal);
  return { schemaVersion: 1, complete: true, completeness: 'display-history', consistency: 'two-complete-reads-match', source, messages };
}

export function snapshotDisplayMessages(rows, { idKey = 'id', contentKey = 'content' } = {}) {
  const ids = new Set();
  const messages = [];
  for (const row of rows) {
    if (!row || !Number.isSafeInteger(row[idKey]) || row[idKey] <= 0 || ids.has(row[idKey])
      || !['user', 'assistant', 'system', 'tool', 'command', 'moa'].includes(row.role)
      || typeof row[contentKey] !== 'string') throw snapshotError();
    ids.add(row[idKey]);
    if (['user', 'assistant', 'system'].includes(row.role)) messages.push({ id: String(row[idKey]), role: row.role, content: row[contentKey] });
  }
  return messages;
}
