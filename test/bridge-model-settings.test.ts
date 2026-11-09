import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error runtime ESM
import { createBridgeServer } from '../scripts/bridge.mjs';
// @ts-expect-error runtime ESM
import { createGatewayClient } from '../scripts/hermes-gateway-client.mjs';
const ROOT = '20260923123456-abcdefg', OTHER = '20260923123457-abcdefg', CAP = 'c'.repeat(64);
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(yes => { resolve = yes; }); return { promise, resolve }; };
async function fixture(kind = 'studio') {
  const dir = await mkdtemp(join(tmpdir(), 'model-settings-'));
  const legacy = join(dir, 'legacy.json'), v2 = join(dir, 'v2.json'), tokenFile = join(dir, 'token');
  await writeFile(tokenFile, 'synthetic-serve');
  const row = (chatId: string, root: string) => ({ chatId, documentRootId: root, connectionId: kind === 'studio' ? 'studio-default' : 'serve-one', kind, profile: 'default', title: 'Synthetic', state: 'ready', storedSessionId: 'stored/one', installId: kind === 'studio' ? null : 'install-one', anchor: null, draft: root });
  await writeFile(v2, JSON.stringify({ a: row('a', ROOT), b: row('b', OTHER) }));
  await writeFile(legacy, JSON.stringify({ [`${ROOT}:stored/one`]: { id: 'stored/one', documentRootId: ROOT, profile: 'default', source: 'studio', title: 'Synthetic', pending: false } }));
  const session: any = { id: 'stored/one', profile: 'default', model: 'model-a', provider: 'provider-a', api_mode: 'chat_completions', reasoning_effort: 'high', api_key: 'SECRET' };
  const calls: Array<{ url: URL; init: any }> = [];
  const state: any = { override: undefined, installId: 'install-one', canonical: true, revision: 2, generation: 4, writes: [], frames: [], sends: 0 };
  const options: any = { capability: CAP, bindingsFile: legacy, bindingsV2File: v2, studioToken: 'synthetic-studio', modelSettingsTimeoutMs: 150,
    connections: { defaultConnectionId: 'studio-default', connections: [{ id: 'studio-default', kind: 'studio', profile: 'default' }, { id: 'serve-one', kind: 'serve', profile: 'default', baseUrl: 'http://127.0.0.1:9199/', tokenFile }] },
    fetchImpl: async (raw: any, init: any = {}) => {
      const url = new URL(raw); calls.push({ url, init });
      if (state.override) { const response = await state.override(url, init); if (response !== undefined) return response; }
      if (url.pathname === '/api/status') return Response.json({ install_id: state.installId });
      if (url.pathname.startsWith('/api/sessions/')) return Response.json(url.pathname.endsWith('/mutation-snapshot')
        ? { session_id: 'stored/one', exists: true, runtime_revision: state.revision, runtime_generation: state.generation }
        : { ...session, model_config: { provider: 'provider-a', reasoning_config: { enabled: true, effort: session.reasoning_effort }, api_key: 'SECRET' } });
      if (url.pathname === '/api/hermes/available-models') return Response.json({ profiles: [{ profile: 'default' }], groups: [{ provider: 'provider-a', api_mode: 'chat_completions', models: ['model-a', 'model-b'], api_key: 'SECRET', model_meta: { 'model-a': { reasoning_efforts: ['low', 'high'] }, 'model-b': { reasoning_efforts: ['low', 'high'] } } }] });
      if (init.method === 'POST') { const body = JSON.parse(init.body); if (url.pathname.endsWith('/model')) Object.assign(session, { model: body.model, provider: body.provider, api_mode: body.apiMode }); else session.reasoning_effort = body.reasoningEffort; return Response.json({ ok: true }); }
      return Response.json({ session: { ...session } });
    },
    studioRun: async ({ onEvent }: any) => { state.sends++; onEvent?.('run.started', {}); onEvent?.('run.completed', { content: 'answer' }); return { content: 'answer' }; },
    gatewayFactory: ({ connection, token }: any) => {
      assert.equal(connection.id, 'serve-one'); assert.equal(token, 'synthetic-serve');
      // Keep the production REST/RPC client; only its remote socket is synthetic.
      const listeners = new Map<string, Set<(event: any) => void>>();
      const emit = (type: string, event: any) => { for (const cb of listeners.get(type) || []) cb(event); };
      return createGatewayClient({ baseUrl: connection.baseUrl, profile: connection.profile, token, fetchImpl: options.fetchImpl,
        socketFactory: (url: URL) => {
          assert.equal(new URL(url).searchParams.get('token'), 'synthetic-serve');
          queueMicrotask(() => emit('message', { data: JSON.stringify({ jsonrpc: '2.0', method: 'event', params: { type: 'gateway.ready', payload: { session_authority: state.canonical } } }) }));
          return { addEventListener(type: string, cb: any) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type)!.add(cb); }, removeEventListener(type: string, cb: any) { listeners.get(type)?.delete(cb); }, close() { emit('close', {}); }, send(raw: string) {
            const frame = JSON.parse(raw); state.frames.push(frame); let result;
            assert.equal(frame.params.profile, 'default'); assert.equal(frame.params.session_id, 'stored/one');
            if (frame.method === 'session.info') result = { ...session, desktop_protocol: 'hermes-gateway-v1', profile_name: 'default', profile_id: 'profile-one', reasoning_effort_wire: 'high', api_mode: undefined };
            else if (frame.method === 'model.options') {
              assert.deepEqual(frame.params, { profile: 'default', session_id: 'stored/one', explicit_only: false, include_unconfigured: false, refresh: false });
              result = { providers: [{ slug: 'provider-a', models: ['model-a', 'model-b'], authenticated: true, capabilities: { 'model-a': { reasoning: true }, 'model-b': { reasoning: true } }, api_key: 'SECRET' }] };
            } else if (frame.method === 'session.mutate') {
              const change = frame.params; state.writes.push(change);
              if (change.operation === 'reasoning') session.reasoning_effort = change.payload.effort; else Object.assign(session, change.payload);
              state.revision++; result = state.mutateFailure ? { error: { code: -32603, message: 'SECRET' } } : { session_id: 'stored/one', operation: change.operation, revision: state.revision, execution_generation: state.generation };
            } else assert.fail(`Unexpected upstream method: ${frame.method}`);
            queueMicrotask(() => emit('message', { data: JSON.stringify({ jsonrpc: '2.0', id: frame.id, ...(result?.error ? { error: result.error } : { result }) }) }));
          } };
        } });
    } };
  const { server } = createBridgeServer(options);
  await new Promise<void>(yes => server.listen(0, '127.0.0.1', yes));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (path = '/chats/a/model-settings', body?: any, headers: any = {}, method = body === undefined ? 'GET' : 'POST') => fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Siyuan-Collab-Token': CAP, 'X-Siyuan-Document-Root': ROOT, ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { v2, legacy, session, calls, state, options, call, change: async (file: string, mutate: (rows: any) => void) => { const rows = JSON.parse(await readFile(file, 'utf8')); mutate(rows); await writeFile(file, JSON.stringify(rows)); }, close: async () => { await new Promise<void>(yes => server.close(() => yes())); await rm(dir, { recursive: true, force: true }); } };
}
async function failure(response: Response, code: string, status?: number) { if (status) assert.equal(response.status, status); const body = await response.json(); assert.equal(body.error?.code, code); assert.ok(!JSON.stringify(body).includes('SECRET')); }
const legacyPath = '/sessions/stored%2Fone/model-settings';

for (const path of ['/chats/a/model-settings', legacyPath]) test(`${path} authenticates, scopes and rejects unsupported methods without upstream traffic`, async () => {
  const f = await fixture(); try {
    await failure(await f.call(path, undefined, { 'X-Siyuan-Collab-Token': '' }), 'unauthorized', 401);
    await failure(await f.call(path, undefined, { Origin: 'https://evil.invalid' }), 'origin_denied', 403);
    await failure(await f.call(path, undefined, { 'X-Siyuan-Document-Root': '' }), 'document_scope_required', 403);
    await failure(await f.call(path, undefined, { 'X-Siyuan-Document-Root': 'wrong' }), 'invalid_document_root', 403);
    await failure(await f.call(path, undefined, { 'X-Siyuan-Document-Root': OTHER }), 'model_settings_source_mismatch', 409);
    await failure(await f.call(path, undefined, {}, 'DELETE'), 'method_not_allowed', 405);
    assert.equal(f.calls.length, 0);
  } finally { await f.close(); }
});

test('Studio settings share remote authority across documents and explicit legacy without changing any binding bytes', async () => {
  const f = await fixture(); try {
    await f.change(f.v2, rows => { rows.a.state = 'creating'; });
    const before = await Promise.all([readFile(f.v2, 'utf8'), readFile(f.legacy, 'utf8')]);
    const a = await (await f.call()).json(); assert.equal(a.settings.current.model, 'model-a');
    const b = await (await f.call('/chats/b/model-settings', undefined, { 'X-Siyuan-Document-Root': OTHER })).json();
    const old = await (await f.call(legacyPath)).json(); assert.deepEqual(a, b); assert.deepEqual(a, old);
    assert.equal(a.settings.reasoningMode, 'native'); assert.deepEqual(a.settings.reasoningOptions, ['', 'low', 'high']);
    assert.deepEqual(a.settings.source, { connectionId: 'studio-default', kind: 'studio', profile: 'default', storedSessionId: 'stored/one', installId: null });
    assert.ok(!JSON.stringify(a).includes('SECRET')); assert.ok(!JSON.stringify(a).includes(ROOT));
    for (const { url, init } of f.calls) { assert.equal(url.searchParams.get('profile'), 'default'); assert.equal(init.headers.Authorization, 'Bearer synthetic-studio'); assert.equal(init.redirect, 'error'); assert.equal(init.method, 'GET'); }
    assert.deepEqual(await Promise.all([readFile(f.v2, 'utf8'), readFile(f.legacy, 'utf8')]), before);
  } finally { await f.close(); }
});

for (const scenario of ['unbound', 'kind', 'profile', 'connection', 'legacy-source', 'legacy-profile', 'legacy-ambiguous', 'pending']) test(`settings reject ${scenario} without guessing or creating authority`, async () => {
  const f = await fixture(); try {
    let path = '/chats/a/model-settings';
    if (scenario.startsWith('legacy')) { path = legacyPath; await f.change(f.legacy, rows => { const row = rows[`${ROOT}:stored/one`]; if (scenario === 'legacy-source') row.source = 'api_server'; if (scenario === 'legacy-profile') delete row.profile; }); if (scenario === 'legacy-ambiguous') f.options.connections.connections.push({ id: 'studio-other', kind: 'studio', profile: 'default' }); }
    else await f.change(f.v2, rows => { if (scenario === 'unbound') delete rows.a; if (scenario === 'kind') rows.a.kind = 'legacy-api'; if (scenario === 'profile') rows.a.profile = 'other'; if (scenario === 'connection') rows.a.connectionId = 'missing'; if (scenario === 'pending') { rows.a.state = 'pending'; rows.a.storedSessionId = null; } });
    const before = await Promise.all([readFile(f.v2, 'utf8'), readFile(f.legacy, 'utf8')]);
    await failure(await f.call(path), ['kind', 'pending'].includes(scenario) ? 'model_settings_unsupported' : 'model_settings_source_mismatch');
    assert.equal(f.calls.length, 0); assert.deepEqual(await Promise.all([readFile(f.v2, 'utf8'), readFile(f.legacy, 'utf8')]), before);
  } finally { await f.close(); }
});

for (const path of ['/chats/a/model-settings', legacyPath]) test(`${path} writes once with fresh revision and returns independent projected readback`, async () => {
  const f = await fixture(); try {
    const before = await Promise.all([readFile(f.v2, 'utf8'), readFile(f.legacy, 'utf8')]);
    const initial = (await (await f.call(path)).json()).settings;
    const changed = await (await f.call(path, { expectedRevision: initial.revision, change: { kind: 'reasoning', value: 'low' } })).json();
    assert.equal(changed.settings.current.reasoningEffort, 'low'); assert.notEqual(changed.settings.revision, initial.revision);
    const writes = f.calls.filter(c => c.init.method === 'POST'); assert.equal(writes.length, 1); assert.equal(writes[0].url.pathname, '/api/studio/sessions/stored%2Fone/reasoning-effort'); assert.deepEqual(JSON.parse(writes[0].init.body), { reasoningEffort: 'low' });
    await failure(await f.call(path, { expectedRevision: initial.revision, change: { kind: 'reasoning', value: 'high' } }), 'model_settings_revision_conflict', 409);
    assert.equal(f.calls.filter(c => c.init.method === 'POST').length, 1);
    assert.deepEqual(await Promise.all([readFile(f.v2, 'utf8'), readFile(f.legacy, 'utf8')]), before);
  } finally { await f.close(); }
});

for (const path of ['/chats/a/model-settings', legacyPath]) for (const mode of ['unknown', 'auth', 'timeout']) test(`${path} sanitizes ${mode}, never replays writes and releases settings admission`, async () => {
  const f = await fixture(); try {
    const initial = (await (await f.call(path)).json()).settings;
    f.state.override = (_url: URL, init: any) => { if (init.method !== 'POST') return; if (mode === 'auth') return Response.json({ error: 'SECRET' }, { status: 401 }); if (mode === 'timeout') return new Promise(() => {}); throw new Error('SECRET'); };
    await failure(await f.call(path, { expectedRevision: initial.revision, change: { kind: 'reasoning', value: 'low' } }), mode === 'auth' ? 'model_settings_auth_failed' : 'model_settings_write_unknown');
    assert.equal(f.calls.filter(c => c.init.method === 'POST').length, 1);
    f.state.override = undefined; assert.equal((await f.call(path, { expectedRevision: initial.revision, change: { kind: 'reasoning', value: 'low' } })).status, 200);
  } finally { await f.close(); }
});

for (const path of ['/chats/a/model-settings', legacyPath]) for (const moment of ['read', 'pre-write', 'post-write']) test(`${path} checks original identity after ${moment} without repointing`, async () => {
  const f = await fixture(); try {
    const initial = (await (await f.call(path)).json()).settings; f.calls.length = 0;
    let changed = false;
    f.state.override = async (url: URL, init: any) => {
      if (changed || (moment === 'post-write' ? init.method !== 'POST' : url.pathname !== '/api/hermes/available-models')) return;
      changed = true;
      if (path === legacyPath) await f.change(f.legacy, rows => { rows[`${ROOT}:stored/one`].source = 'api_server'; });
      else await f.change(f.v2, rows => { rows.a.storedSessionId = 'replacement'; });
    };
    await failure(await f.call(path, moment === 'read' ? undefined : { expectedRevision: initial.revision, change: { kind: 'reasoning', value: 'low' } }), 'model_settings_source_mismatch', 409);
    assert.equal(f.calls.filter(c => c.init.method === 'POST').length, moment === 'post-write' ? 1 : 0);
    assert.ok(f.calls.every(c => !c.url.pathname.includes('replacement')));
  } finally { await f.close(); }
});

for (const canonical of [true, false]) test(`Serve ${canonical ? 'canonical' : 'standalone'} uses exact stored authority and controlled adapter snapshot`, async () => {
  const f = await fixture('serve'); try {
    f.state.canonical = canonical;
    const before = await readFile(f.v2, 'utf8');
    const initial = (await (await f.call()).json()).settings;
    assert.equal(initial.current.model, 'model-a'); assert.equal(initial.canSetModel, canonical); assert.equal(initial.reasoningMode, canonical ? 'requested' : 'unavailable'); assert.ok(!JSON.stringify(initial).includes('SECRET'));
    if (canonical) {
      const changed = await (await f.call(undefined, { expectedRevision: initial.revision, change: { kind: 'reasoning', value: 'ultra' } })).json();
      assert.equal(changed.settings.current.reasoningEffort, 'ultra'); assert.equal(changed.settings.current.reasoningEffortWire, 'high');
      assert.equal(f.state.writes.length, 1);
      assert.match(f.state.writes[0].request_id, /^[0-9a-f-]{36}$/);
      assert.deepEqual({ ...f.state.writes[0], request_id: 'uuid' }, { profile: 'default', session_id: 'stored/one', request_id: 'uuid', expected_revision: 2, expected_generation: 4, operation: 'reasoning', payload: { effort: 'ultra' } });
    } else { await failure(await f.call(undefined, { expectedRevision: initial.revision, change: { kind: 'reasoning', value: 'low' } }), 'model_settings_invalid_change'); assert.equal(f.state.writes.length, 0); }
    for (const { url, init } of f.calls.filter(c => c.url.pathname.startsWith('/api/sessions/'))) { assert.equal(url.searchParams.get('profile'), 'default'); assert.equal(init.headers['X-Hermes-Session-Token'], 'synthetic-serve'); assert.equal(init.redirect, 'error'); assert.equal(init.method, 'GET'); }
    assert.equal(await readFile(f.v2, 'utf8'), before);
    f.state.installId = 'different'; await failure(await f.call(), 'model_settings_source_mismatch', 409);
  } finally { await f.close(); }
});

test('settings admitted first block both another document setter and every same-session send', async () => {
  const f = await fixture(); const entered = deferred(), gate = deferred(); try {
    const initial = (await (await f.call()).json()).settings;
    f.state.override = async (_url: URL, init: any) => { if (init.method === 'POST') { entered.resolve(); await gate.promise; } };
    const writing = f.call(undefined, { expectedRevision: initial.revision, change: { kind: 'reasoning', value: 'low' } });
    await entered.promise;
    await failure(await f.call('/chats/b/model-settings', { expectedRevision: initial.revision, change: { kind: 'reasoning', value: 'low' } }, { 'X-Siyuan-Document-Root': OTHER }), 'session_busy', 409);
    for (const path of ['/chats/b/chat/stream', '/sessions/stored%2Fone/chat', '/sessions/stored%2Fone/chat/stream']) await failure(await f.call(path, { message: 'synthetic' }, { 'X-Siyuan-Document-Root': path.startsWith('/chats/b') ? OTHER : ROOT }), 'session_busy', 409);
    assert.equal(f.state.sends, 0); gate.resolve(); assert.equal((await writing).status, 200); assert.equal(f.calls.filter(c => c.init.method === 'POST').length, 1);
  } finally { gate.resolve(); await f.close(); }
});

test('unknown read errors from both route families are fixed and sanitized', async () => {
  const f = await fixture(); try { await writeFile(f.legacy, '{SECRET'); for (const path of [legacyPath]) await failure(await f.call(path), 'model_settings_read_failed', 503); await writeFile(f.v2, '{SECRET'); await failure(await f.call(), 'model_settings_read_failed', 503); } finally { await f.close(); }
});

test('missing Serve token is a fixed auth failure with no gateway or credential fallback', async () => {
  const f = await fixture('serve'); try {
    await writeFile(f.options.connections.connections[1].tokenFile, '');
    await failure(await f.call(), 'model_settings_auth_failed', 401);
    assert.equal(f.state.writes.length, 0);
  } finally { await f.close(); }
});

for (const failureMode of ['write-unknown', 'readback']) test(`Serve ${failureMode} remains explicit when final install verification is offline`, async () => {
  const f = await fixture('serve'); try {
    const initial = (await (await f.call()).json()).settings;
    f.state.mutateFailure = failureMode === 'write-unknown';
    f.state.override = (url: URL) => url.pathname === '/api/status' && f.state.writes.length ? Response.json({ error: 'SECRET' }, { status: 503 }) : undefined;
    await failure(await f.call(undefined, { expectedRevision: initial.revision, change: { kind: 'reasoning', value: 'low' } }), failureMode === 'write-unknown' ? 'model_settings_write_unknown' : 'model_settings_readback_failed', 409);
    assert.equal(f.state.writes.length, 1);
  } finally { await f.close(); }
});

for (const phase of ['intent', 'queued', 'unknown']) for (const path of [legacyPath, '/chats/b/model-settings']) test(`${path} rejects another legacy document's ${phase} run after registry rename before any upstream mutation`, async () => {
  const f = await fixture(); try {
    await f.change(f.legacy, rows => {
      rows[`${OTHER}:stored/one`] = { ...rows[`${ROOT}:stored/one`], documentRootId: OTHER };
      rows[`${ROOT}:stored/one`].run = { schemaVersion: 1, attemptId: '11111111-1111-4111-8111-111111111111', phase,
        owner: { kind: 'legacy-studio', sessionId: 'stored/one', documentRootId: ROOT },
        identity: { connectionId: 'studio-default', kind: 'studio', profile: 'default', storedSessionId: 'stored/one', installId: null } };
    });
    f.options.connections.connections[0].id = 'renamed';
    await f.change(f.v2, rows => { rows.b.connectionId = 'renamed'; });
    const headers = { 'X-Siyuan-Document-Root': OTHER };
    const initial = (await (await f.call(path, undefined, headers)).json()).settings;
    assert.equal(initial.current.reasoningEffort, 'high');
    const before = await Promise.all([readFile(f.legacy, 'utf8'), readFile(f.v2, 'utf8')]); f.calls.length = 0;
    const response = await f.call(path, { expectedRevision: initial.revision, change: { kind: 'reasoning', value: 'low' } }, headers);
    // Assert the escaped mutation directly, independently of its HTTP result.
    assert.equal(f.calls.filter(call => call.init.method === 'POST').length, 0);
    await failure(response, 'model_settings_source_mismatch', 409);
    assert.equal(f.calls.length, 0); assert.equal(f.session.reasoning_effort, 'high');
    assert.deepEqual(await Promise.all([readFile(f.legacy, 'utf8'), readFile(f.v2, 'utf8')]), before);
  } finally { await f.close(); }
});
