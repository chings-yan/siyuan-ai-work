import { mkdir, open } from 'node:fs/promises';
import { join } from 'node:path';
import { restrictPrivatePath, verifyPrivatePath } from './bridge-private-file.mjs';

// The packaged Bridge runs on Node 24. Open this Bridge-owned journal only for
// canonical room operations. No Desktop or Hermes persistence is consulted.
export function roomPendingStore(directory) {
  const file = join(directory, 'sends.sqlite');
  const knownError = code => Object.assign(new Error(code), { code });

  async function prepareFile() {
    if (await mkdir(directory, { recursive: true, mode: 0o700 })) await restrictPrivatePath(directory, true);
    else await verifyPrivatePath(directory, true);
    try {
      const handle = await open(file, 'wx', 0o600);
      await handle.close();
      await restrictPrivatePath(file, false);
    } catch (error) { if (error.code !== 'EEXIST') throw error; }
  }

  async function access(write, action) {
    let db;
    try {
      if (write) await prepareFile();
      else {
        try { await verifyPrivatePath(directory, true); await verifyPrivatePath(file, false); }
        catch (error) { if (error.code === 'ENOENT') return null; throw error; }
      }
      if (write) await verifyPrivatePath(file, false);
      const { DatabaseSync } = await import('node:sqlite');
      db = new DatabaseSync(file, { readOnly: !write, timeout: 200 });
      if (write) db.exec(`PRAGMA synchronous=FULL;
        PRAGMA secure_delete=ON;
        CREATE TABLE IF NOT EXISTS pending (
          scope TEXT PRIMARY KEY, event_id TEXT NOT NULL, body TEXT NOT NULL, attempts INTEGER NOT NULL CHECK(attempts >= 0)
        );
        CREATE TABLE IF NOT EXISTS room_targets (scope TEXT PRIMARY KEY, recipients TEXT NOT NULL);
        CREATE TRIGGER IF NOT EXISTS forget_room_targets AFTER DELETE ON pending
        BEGIN DELETE FROM room_targets WHERE scope=OLD.scope; END;
        BEGIN IMMEDIATE;`);
      const result = action(db);
      if (write) db.exec('COMMIT');
      return result;
    } catch (error) {
      if (error.code === 'hermes_bots_pending') throw error;
      throw knownError('hermes_bots_storage');
    } finally { db?.close(); } // Closing rolls back any incomplete transaction.
  }

  return {
    // Native tickets are single-use. Keep a stable signing key in the Bridge's existing private store.
    nativeSigningKey() {
      return access(true, db => {
        db.exec(`CREATE TABLE IF NOT EXISTS native_room_key (
          slot INTEGER PRIMARY KEY CHECK(slot=1), secret BLOB NOT NULL CHECK(length(secret)=32)
        );
        INSERT OR IGNORE INTO native_room_key VALUES(1, randomblob(32));`);
        const key = db.prepare('SELECT secret FROM native_room_key WHERE slot=1').get()?.secret;
        if (!(key instanceof Uint8Array) || key.length !== 32) throw knownError('hermes_bots_storage');
        return key;
      });
    },
    read(scope) {
      return access(false, db => {
        // Existing journals have only the pending table. Read both the
        // immutable body and its optional roster snapshot in one statement.
        const hasTargets = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='room_targets'").get();
        const row = db.prepare(hasTargets ?
          'SELECT event_id,body,recipients FROM pending LEFT JOIN room_targets USING(scope) WHERE scope=?' :
          'SELECT event_id,body FROM pending WHERE scope=?').get(scope);
        return row ? { messageId: row.event_id, text: row.body, ...(row.recipients?{targets:JSON.parse(row.recipients)}:{}) } : null;
      });
    },
    // Every potentially dispatched attempt is recorded before the WebSocket write.
    // SQLite serializes independent Bridge processes as well as tabs and requests.
    claim(scope, messageId, text, targets) {
      return access(true, db => {
        const inserted=db.prepare('INSERT INTO pending VALUES(?,?,?,0) ON CONFLICT(scope) DO NOTHING').run(scope, messageId, text);
        const recipients=targets && JSON.stringify(targets.map(({id,profile,handle})=>({id,profile,handle})));
        if (inserted.changes && recipients) db.prepare('INSERT INTO room_targets VALUES(?,?)').run(scope,recipients);
        if (!inserted.changes && db.prepare('SELECT recipients FROM room_targets WHERE scope=?').get(scope)?.recipients !== recipients)
          throw knownError('hermes_bots_pending');
        const changed = db.prepare('UPDATE pending SET attempts=attempts+1 WHERE scope=? AND event_id=? AND body=?')
          .run(scope, messageId, text).changes;
        if (!changed) throw knownError('hermes_bots_pending');
      });
    },
    confirmed(scope, messageId, text) {
      return access(true, db => db.prepare('DELETE FROM pending WHERE scope=? AND event_id=? AND body=?').run(scope, messageId, text));
    },
    refused(scope, messageId, text) {
      return access(true, db => {
        const args = [scope, messageId, text];
        db.prepare('UPDATE pending SET attempts=attempts-1 WHERE scope=? AND event_id=? AND body=? AND attempts>0').run(...args);
        db.prepare('DELETE FROM pending WHERE scope=? AND event_id=? AND body=? AND attempts=0').run(...args);
        return Boolean(db.prepare('SELECT 1 FROM pending WHERE scope=? AND event_id=? AND body=?').get(...args));
      });
    },
  };
}
