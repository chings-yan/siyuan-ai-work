import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error -- plain Node ESM module has no declaration file.
import * as adapter from '../scripts/hermes-model-settings.mjs';
import { createServer } from 'node:http';
const read = (...args: any[]) => adapter.readSessionModelSettings(...args);
const update = (...args: any[]) => adapter.updateSessionModelSettings(...args);
const source = { connectionId: 'studio-fiction', kind: 'studio', profile: 'fiction/profile', storedSessionId: 'stored/fiction', installId: 'install-fiction' };
const session = () => ({ id: source.storedSessionId, profile: source.profile, model: 'model-a', provider: 'provider-a', api_mode: 'chat_completions', reasoning_effort: 'high' });
const catalog = () => ({ profiles: [{ profile: source.profile }], groups: [{ provider: 'provider-a', label: 'Provider A', api_key: 'SECRET', base_url: 'https://SECRET.invalid', api_mode: 'chat_completions', models: ['model-a', 'model-b', 'disabled'], model_meta: { 'model-a': { reasoning_efforts: ['low', 'high'] }, 'model-b': { reasoning_efforts: ['medium'], alias: 'Model B' }, disabled: { disabled: true } } }], default: 'model-a', default_provider: 'provider-a' });
function studio() {
  let row: any = session(), directory: any = catalog();
  const calls: { url: URL; init: any }[] = [];
  let override: ((url: URL, init: any) => any) | undefined;
  const transport = { kind: 'studio', baseUrl: 'http://127.0.0.1:8748', timeoutMs: 100, tokenProvider: () => 'fiction-token', fetchImpl: async (raw: any, init: any) => {
    const url = new URL(raw); calls.push({ url, init });
    if (override) { const result = await override(url, init); if (result !== undefined) return result; }
    if (init.method === 'POST') {
      const body = JSON.parse(init.body);
      if (url.pathname.endsWith('/model')) {
        // The formal Studio setter preserves an ordinary Hermes session's old
        // api_mode unless a recognized nonempty apiMode was supplied.
        const apiMode = ['chat_completions', 'codex_responses', 'anthropic_messages'].includes(body.apiMode) ? body.apiMode : undefined;
        row = { ...row, model: body.model, provider: body.provider, ...(apiMode ? { api_mode: apiMode } : {}), reasoning_effort: '' };
      }
      else row.reasoning_effort = body.reasoningEffort;
      return Response.json({ ok: true });
    }
    return Response.json(url.pathname === '/api/hermes/available-models' ? directory : { session: row });
  } };
  return { transport, calls, get row() { return row; }, set row(v) { row = v; }, get directory() { return directory; }, set directory(v) { directory = v; }, set override(v: ((url: URL, init: any) => any) | undefined) { override = v; } };
}
const code = (expected: string) => (error: any) => { assert.equal(error.code, expected); assert.ok(!String(error.message).includes('SECRET')); return true; };

test('adapter exports exact read and update entrypoints', () => {
  assert.equal(typeof adapter.readSessionModelSettings, 'function');
  assert.equal(typeof adapter.updateSessionModelSettings, 'function');
});
test('Studio reads exact session/profile and projects only approved catalog fields', async () => {
  const h = studio(); const value = await read({ ...source, secret: 'SECRET' }, h.transport);
  assert.deepEqual(value.source, source); assert.equal(value.schemaVersion, 1);
  assert.equal(value.state, 'ready'); assert.equal(value.models.length, 2);
  assert.deepEqual(value.models.map((m: any) => m.model), ['model-a', 'model-b']);
  assert.deepEqual(value.models[0].reasoningEfforts, ['low', 'high']);
  assert.equal(value.current.modelKey, value.models[0].key);
  assert.equal(value.reasoningMode, 'native'); assert.deepEqual(value.reasoningOptions, ['', 'low', 'high']);
  assert.equal(value.current.reasoningEffortWire, null);
  assert.ok(!JSON.stringify(value).includes('SECRET'));
  for (const { url, init } of h.calls) { assert.equal(url.searchParams.get('profile'), source.profile); assert.equal(init.redirect, 'error'); assert.equal(init.headers.Authorization, 'Bearer fiction-token'); }
  assert.ok(h.calls.some(c => c.url.pathname === '/api/studio/sessions/stored%2Ffiction'));
});
test('Studio rejects mismatched row/profile and catalog scope', async () => {
  for (const field of ['id', 'profile']) { const h = studio(); h.row = { ...h.row, [field]: 'wrong' }; await assert.rejects(read(source, h.transport), code('model_settings_source_mismatch')); }
  const h = studio(); h.directory.profiles = [{ profile: 'wrong' }]; await assert.rejects(read(source, h.transport), code('model_settings_source_mismatch'));
});
test('explicit defaults remain distinct from absent current fields', async () => {
  const h = studio(); h.row = { id: source.storedSessionId, profile: source.profile, model: '', provider: '', reasoning_effort: '' };
  const defaults = await read(source, h.transport);
  assert.equal(defaults.current.model, ''); assert.equal(defaults.current.modelDefault, true); assert.equal(defaults.current.reasoningDefault, true);
  h.row = { id: source.storedSessionId, profile: source.profile };
  const unknown = await read(source, h.transport);
  assert.equal(unknown.current.model, null); assert.equal(unknown.current.reasoningEffort, null);
  assert.equal(unknown.current.modelDefault, false); assert.equal(unknown.current.reasoningDefault, false); assert.equal(unknown.canSetModel, false);
});
test('model write uses one official POST then independent read reflects reasoning reset', async () => {
  const h = studio(); const initial = await read(source, h.transport);
  const result = await update(source, initial.revision, { kind: 'model', value: initial.models[1].key }, h.transport);
  const writes = h.calls.filter(c => c.init.method === 'POST'); assert.equal(writes.length, 1);
  assert.equal(writes[0].url.pathname, '/api/studio/sessions/stored%2Ffiction/model');
  assert.deepEqual(JSON.parse(writes[0].init.body), { model: 'model-b', provider: 'provider-a', apiMode: 'chat_completions' });
  assert.equal(result.current.model, 'model-b'); assert.equal(result.current.reasoningEffort, ''); assert.equal(result.current.reasoningDefault, true);
  assert.notEqual(result.revision, initial.revision); assert.equal(h.calls.at(-1)?.init.method, 'GET');
});
test('Studio rejects unproved API mode candidates before a setter can preserve the wrong mode', async () => {
  for (const missingMode of ['absent', 'empty', 'null-override']) {
    const h = studio(); h.directory.groups[0].models = ['model-a'];
    const candidate: any = { provider: 'provider-a', models: ['model-b'] };
    if (missingMode === 'empty') candidate.api_mode = '';
    if (missingMode === 'null-override') { candidate.api_mode = 'chat_completions'; candidate.api_mode_by_model = { 'model-b': null }; }
    h.directory.groups.push(candidate);
    const before = await read(source, h.transport);
    const unprovedKey = `model-v1:${Buffer.from(JSON.stringify(['provider-a', 'model-b', ''])).toString('base64url')}`;
    await assert.rejects(update(source, before.revision, { kind: 'model', value: unprovedKey }, h.transport), code('model_settings_invalid_change'));
    assert.equal(h.calls.filter(c => c.init.method === 'POST').length, 0);
    assert.equal(h.row.model, 'model-a'); assert.equal(h.row.api_mode, 'chat_completions'); assert.equal(h.row.reasoning_effort, 'high');
    assert.deepEqual(before.models.map((model: any) => model.model), ['model-a']);
  }
});
test('Studio model-specific explicit API mode remains selectable without a group API mode', async () => {
  const h = studio(); h.directory.groups[0].models = ['model-a'];
  h.directory.groups.push({ provider: 'provider-a', models: ['model-b'], api_mode_by_model: { 'model-b': 'codex_responses' } });
  const before = await read(source, h.transport); const candidate = before.models.find((model: any) => model.model === 'model-b'); assert.ok(candidate);
  const after = await update(source, before.revision, { kind: 'model', value: candidate.key }, h.transport);
  const writes = h.calls.filter(c => c.init.method === 'POST'); assert.equal(writes.length, 1);
  assert.equal(JSON.parse(writes[0].init.body).apiMode, 'codex_responses');
  assert.equal(h.row.api_mode, 'codex_responses'); assert.equal(after.current.modelKey, candidate.key); assert.equal(after.current.reasoningEffort, '');
});
test('Studio missing API mode catalog keeps reasoning metadata while disabling unproved model choices', async () => {
  const h = studio(); delete h.directory.groups[0].api_mode;
  const value = await read(source, h.transport);
  assert.deepEqual(value.models, []); assert.equal(value.canSetModel, false); assert.equal(value.canSetReasoning, true);
  assert.equal(value.current.model, 'model-a'); assert.equal(value.current.provider, 'provider-a'); assert.equal(value.current.reasoningEffort, 'high');
  assert.equal(value.current.modelKey, null); assert.equal(value.current.modelDefault, false);
});
test('Studio reasoning-only capability survives missing current or catalog API modes with one exact write and readback', async () => {
  for (const currentMode of ['empty', 'absent']) for (const catalogMode of ['absent', 'explicit']) {
    const h = studio(); h.directory.groups[0].models = ['model-a'];
    if (currentMode === 'empty') h.row.api_mode = ''; else delete h.row.api_mode;
    if (catalogMode === 'absent') delete h.directory.groups[0].api_mode;
    const before = await read(source, h.transport);
    assert.equal(before.current.modelKey, null); assert.equal(before.canSetReasoning, true);
    assert.equal(before.reasoningMode, 'native'); assert.deepEqual(before.reasoningOptions, ['', 'low', 'high']);
    if (catalogMode === 'absent') {
      assert.equal(before.canSetModel, false); assert.deepEqual(before.models, []);
      const unprovedKey = `model-v1:${Buffer.from(JSON.stringify(['provider-a', 'model-a', ''])).toString('base64url')}`;
      await assert.rejects(update(source, before.revision, { kind: 'model', value: unprovedKey }, h.transport), code('model_settings_invalid_change'));
    }
    const after = await update(source, before.revision, { kind: 'reasoning', value: 'low' }, h.transport);
    const writes = h.calls.filter(c => c.init.method === 'POST'); assert.equal(writes.length, 1);
    assert.equal(writes[0].url.pathname, '/api/studio/sessions/stored%2Ffiction/reasoning-effort');
    assert.deepEqual(JSON.parse(writes[0].init.body), { reasoningEffort: 'low' });
    assert.equal(h.calls.filter(c => c.init.method === 'POST' && c.url.pathname.endsWith('/model')).length, 0);
    assert.equal(h.calls.at(-1)?.init.method, 'GET'); assert.equal(after.current.reasoningEffort, 'low');
    assert.notEqual(after.revision, before.revision); assert.equal(h.row.model, 'model-a');
    assert.equal(h.row.api_mode, currentMode === 'empty' ? '' : undefined);
  }
});
test('Studio conflicting same-name reasoning capabilities never become an inferred reasoning-only option', async () => {
  for (const modes of [[undefined, undefined], ['chat_completions', 'chat_completions'], ['chat_completions', 'codex_responses']]) {
    const h = studio(); h.row.api_mode = '';
    h.directory.groups = modes.map((mode, index) => ({ provider: 'provider-a', models: ['model-a'], ...(mode ? { api_mode: mode } : {}),
      model_meta: { 'model-a': { reasoning_efforts: index === 0 ? ['low', 'high'] : ['medium'] } } }));
    const before = await read(source, h.transport); assert.equal(before.canSetReasoning, false); assert.equal(before.reasoningOptions, null);
    await assert.rejects(update(source, before.revision, { kind: 'reasoning', value: 'low' }, h.transport), code('model_settings_invalid_change'));
    assert.equal(h.calls.filter(c => c.init.method === 'POST').length, 0); assert.equal(h.row.reasoning_effort, 'high');
  }
});
test('Studio reasoning writes only supported exact effort, not model or command text', async () => {
  const h = studio(); const initial = await read(source, h.transport);
  const result = await update(source, initial.revision, { kind: 'reasoning', value: 'low' }, h.transport);
  const writes = h.calls.filter(c => c.init.method === 'POST'); assert.equal(writes.length, 1);
  assert.deepEqual(JSON.parse(writes[0].init.body), { reasoningEffort: 'low' }); assert.equal(result.current.reasoningEffort, 'low');
});
test('stale revisions and unknown/injected choices perform zero writes', async () => {
  for (const change of [{ kind: 'model', value: 'provider-a/model-a --session' }, { kind: 'reasoning', value: 'ultra' }, { kind: 'reasoning', value: 'show' }, { kind: 'other', value: '' }, { kind: 'model', value: '' }]) {
    const h = studio(); const initial = await read(source, h.transport);
    await assert.rejects(update(source, initial.revision, change, h.transport), code('model_settings_invalid_change'));
    assert.equal(h.calls.filter(c => c.init.method === 'POST').length, 0);
  }
  const h = studio(); const initial = await read(source, h.transport); h.row.reasoning_effort = 'low';
  await assert.rejects(update(source, initial.revision, { kind: 'model', value: initial.models[1].key }, h.transport), code('model_settings_revision_conflict'));
  assert.equal(h.calls.filter(c => c.init.method === 'POST').length, 0);
});
test('catalog order does not alter revision but capability/choices changes do', async () => {
  const h = studio(); const a = await read(source, h.transport); h.directory.groups[0].models.reverse(); const b = await read(source, h.transport); assert.equal(a.revision, b.revision);
  h.directory.groups[0].model_meta['model-a'].reasoning_efforts = ['low']; assert.notEqual((await read(source, h.transport)).revision, a.revision);
});
test('duplicate ambiguous provider/model modes and missing capabilities never get guessed', async () => {
  const h = studio(); h.directory.groups[0].model_meta['model-a'] = { reasoning: true };
  let value = await read(source, h.transport); assert.equal(value.reasoningOptions, null); assert.equal(value.canSetReasoning, false);
  h.row.api_mode = ''; h.directory.groups.push({ ...h.directory.groups[0], api_mode: 'codex_responses' });
  value = await read(source, h.transport); assert.equal(value.current.modelKey, null); assert.equal(value.canSetReasoning, false);
});
test('unsupported Studio contracts preserve readable values and disable missing controls', async () => {
  const h = studio(); h.override = (url) => url.pathname === '/api/hermes/available-models' ? new Response('', { status: 404 }) : undefined;
  const value = await read(source, h.transport); assert.equal(value.current.model, 'model-a'); assert.equal(value.state, 'unsupported'); assert.equal(value.canSetModel, false);
});
test('auth, redirect, transport and body deadline failures are bounded and sanitized', async () => {
  for (const status of [401, 403, 302, 500]) {
    const h = studio(); h.override = () => new Response('SECRET', { status });
    await assert.rejects(read(source, h.transport), code(status === 401 || status === 403 ? 'model_settings_auth_failed' : 'model_settings_read_failed'));
  }
  const h = studio(); h.transport.timeoutMs = 15; h.override = () => ({ ok: true, status: 200, json: () => new Promise(() => {}) });
  await assert.rejects(read(source, h.transport), code('model_settings_timeout'));
  assert.equal(h.calls.length, 1);
});
test('a timed-out setter is never retried and is followed by a new read', async () => {
  const h = studio(); const initial = await read(source, h.transport); h.transport.timeoutMs = 15;
  h.override = (_url, init) => init.method === 'POST' ? new Promise(() => {}) : undefined;
  await assert.rejects(update(source, initial.revision, { kind: 'reasoning', value: 'low' }, h.transport), code('model_settings_write_unknown'));
  assert.equal(h.calls.filter(c => c.init.method === 'POST').length, 1);
  assert.equal(h.calls.at(-1)?.init.method, 'GET');
});
test('successful write followed by unreadable state reports readback failure without second write', async () => {
  const h = studio(); const initial = await read(source, h.transport); let wrote = false;
  h.override = (_url, init) => { if (init.method === 'POST') wrote = true; else if (wrote) return new Response('SECRET', { status: 500 }); };
  await assert.rejects(update(source, initial.revision, { kind: 'reasoning', value: 'low' }, h.transport), code('model_settings_readback_failed'));
  assert.equal(h.calls.filter(c => c.init.method === 'POST').length, 1);
});

// The real Gateway client performs framing, profile routing, RPC dispatch and
// authenticated REST; only the remote endpoints are synthetic.
// @ts-expect-error -- plain Node ESM module has no declaration file.
import { createGatewayClient } from '../scripts/hermes-gateway-client.mjs';
const serveSource = { connectionId: 'serve-fiction', kind: 'serve', profile: 'fiction', storedSessionId: 'owner-1', installId: null };
function serve(canonical = true) {
  const frames: any[] = [], requests: any[] = [];
  let revision = 12, generation: number | null = 4;
  let row: any = { id: 'owner-1', profile: 'fiction', model: 'model-a', model_config: JSON.stringify({ provider: 'provider-a', reasoning_config: { enabled: true, effort: 'high' } }) };
  let info: any = { desktop_protocol: 'hermes-gateway-v1', profile_id: '/fiction/private-home', profile_name: 'fiction', model: 'model-a', provider: 'provider-a', reasoning_effort: 'high', reasoning_effort_wire: 'high' };
  let directory: any = { model: 'profile-default-not-current', provider: 'provider-a', providers: [{ slug: 'provider-a', name: 'Provider', authenticated: true, api_url: 'SECRET', key_env: 'SECRET', models: ['model-a', 'model-b', 'disabled'], unavailable_models: ['disabled'], capabilities: { 'model-a': { reasoning: true }, 'model-b': { reasoning: true } } }] };
  let mutate: ((params: any) => any) | undefined;
  let onInfo: (() => void) | undefined;
  let snapshotOverride: any;
  const listeners = new Map<string, Set<(event: any) => void>>();
  const emit = (type: string, event: any) => { for (const cb of listeners.get(type) || []) cb(event); };
  const socketFactory = () => {
    queueMicrotask(() => emit('message', { data: JSON.stringify({ jsonrpc: '2.0', method: 'event', params: { type: 'gateway.ready', payload: { session_authority: canonical } } }) }));
    return { addEventListener(type: string, cb: any) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type)!.add(cb); }, removeEventListener(type: string, cb: any) { listeners.get(type)?.delete(cb); }, close() { emit('close', {}); }, send(raw: string) {
      const frame = JSON.parse(raw); frames.push(frame); let result: any;
      if (frame.method === 'session.info') { onInfo?.(); result = info; }
      else if (frame.method === 'model.options') result = directory;
      else if (frame.method === 'session.mutate') {
        if (mutate) result = mutate(frame.params);
        else { revision++; generation = (generation ?? 0) + 1;
          if (frame.params.operation === 'model') { info.model = frame.params.payload.model; info.provider = frame.params.payload.provider; info.reasoning_effort = 'medium'; info.reasoning_effort_wire = 'medium'; }
          else { info.reasoning_effort = frame.params.payload.effort ?? 'low'; info.reasoning_effort_wire = info.reasoning_effort === 'ultra' ? 'high' : info.reasoning_effort; }
          result = { session_id: 'owner-1', operation: frame.params.operation, revision, execution_generation: generation, ...(frame.params.operation === 'reasoning' ? { effort: frame.params.payload.effort } : {}) };
        }
      } else throw new Error(`Forbidden method ${frame.method}`);
      queueMicrotask(() => emit('message', { data: JSON.stringify({ jsonrpc: '2.0', id: frame.id, ...(result?.error ? { error: result.error } : { result }) }) }));
    } };
  };
  const gateway = createGatewayClient({ baseUrl: 'http://127.0.0.1:9119', token: 'fiction-token', profile: 'fiction', socketFactory, timeoutMs: 100,
    fetchImpl: async (url: any, init: any) => { const parsed = new URL(url); requests.push([parsed, init]);
      return Response.json(parsed.pathname.endsWith('/mutation-snapshot') ? snapshotOverride ?? { session_id: 'owner-1', exists: true, runtime_revision: revision, runtime_generation: generation } : row);
    } });
  return { transport: { kind: 'serve', gateway, timeoutMs: 100 }, gateway, frames, requests,
    get info() { return info; }, get directory() { return directory; }, set directory(value) { directory = value; },
    get row() { return row; }, set row(value) { row = value; },
    set generation(value: number | null) { generation = value; }, bump() { revision++; },
    set mutate(value: any) { mutate = value; }, set onInfo(value: any) { onInfo = value; }, set snapshotOverride(value: any) { snapshotOverride = value; } };
}
test('canonical Serve reads owner ID directly, with native revision and requested/wire distinction', async () => {
  const h = serve(); try {
    const value = await read(serveSource, h.transport);
    assert.equal(value.canSetModel, true); assert.equal(value.canSetReasoning, true); assert.equal(value.reasoningMode, 'requested');
    assert.deepEqual(value.reasoningOptions, ['', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']);
    assert.equal(value.current.model, 'model-a'); assert.equal(value.models.length, 2); assert.equal(value.models[0].reasoningEfforts, null);
    assert.equal(value.current.reasoningEffortWire, 'high'); assert.ok(!JSON.stringify(value).includes('SECRET')); assert.ok(!JSON.stringify(value).includes('private-home'));
    assert.ok(h.frames.every(f => ['session.info', 'model.options'].includes(f.method) && f.params.session_id === 'owner-1' && f.params.profile === 'fiction'));
  } finally { h.gateway.close(); }
});
test('canonical mutation fences exact native revision/generation and reads independent state after one write', async () => {
  const h = serve(); try {
    const before = await read(serveSource, h.transport);
    const after = await update(serveSource, before.revision, { kind: 'model', value: before.models[1].key }, h.transport);
    const frames = h.frames.filter(f => f.method === 'session.mutate'); assert.equal(frames.length, 1);
    assert.deepEqual({ ...frames[0].params, request_id: 'unique' }, { profile: 'fiction', session_id: 'owner-1', request_id: 'unique', expected_revision: 12, expected_generation: 4, operation: 'model', payload: { model: 'model-b', provider: 'provider-a' } });
    assert.ok(frames[0].params.request_id.length > 8); assert.equal(after.current.model, 'model-b'); assert.equal(after.current.reasoningEffort, 'medium');
    assert.equal(h.frames.at(-2).method, 'session.info');
  } finally { h.gateway.close(); }
});
test('canonical ultra is a requested effort and wire clamping is read back as fact', async () => {
  const h = serve(); try {
    const before = await read(serveSource, h.transport); const after = await update(serveSource, before.revision, { kind: 'reasoning', value: 'ultra' }, h.transport);
    assert.equal(after.current.reasoningEffort, 'ultra'); assert.equal(after.current.reasoningEffortWire, 'high');
    assert.deepEqual(h.frames.find(f => f.method === 'session.mutate').params.payload, { effort: 'ultra' });
    const reset = await update(serveSource, after.revision, { kind: 'reasoning', value: '' }, h.transport);
    assert.deepEqual(h.frames.filter(f => f.method === 'session.mutate').at(-1).params.payload, { effort: null }); assert.equal(reset.current.reasoningEffort, 'low');
  } finally { h.gateway.close(); }
});
test('canonical counters changing without visible model changes reject stale writes', async () => {
  const h = serve(); try {
    const before = await read(serveSource, h.transport); h.bump();
    await assert.rejects(update(serveSource, before.revision, { kind: 'reasoning', value: 'low' }, h.transport), code('model_settings_revision_conflict'));
    assert.equal(h.frames.filter(f => f.method === 'session.mutate').length, 0);
  } finally { h.gateway.close(); }
});
test('canonical incoherent reads, wrong profile and aliased detail never authorize settings', async () => {
  for (const mutate of [(h: any) => { h.row = { ...h.row, id: 'other-owner' }; }, (h: any) => { h.info.profile_name = 'other-profile'; }, (h: any) => { h.onInfo = () => h.bump(); }]) {
    const h = serve(); try { mutate(h); await assert.rejects(read(serveSource, h.transport), (e: any) => ['model_settings_source_mismatch', 'model_settings_revision_conflict'].includes(e.code)); assert.equal(h.frames.filter(f => f.method === 'session.mutate').length, 0); } finally { h.gateway.close(); }
  }
});
test('canonical missing generation and absent/old methods preserve read values but disable writes', async () => {
  const h = serve(); try { h.generation = null; const value = await read(serveSource, h.transport); assert.equal(value.current.model, 'model-a'); assert.equal(value.canSetModel, false); assert.equal(value.canSetReasoning, false); } finally { h.gateway.close(); }
  const old = serve(); try { old.info.desktop_protocol = 'old'; const value = await read(serveSource, old.transport); assert.equal(value.canSetModel, false); assert.equal(value.current.model, 'model-a'); } finally { old.gateway.close(); }
});
test('canonical model reasoning:false disables only reasoning selection', async () => {
  const h = serve(); try { h.directory.providers[0].capabilities['model-a'].reasoning = false; const value = await read(serveSource, h.transport); assert.equal(value.canSetModel, true); assert.equal(value.canSetReasoning, false); assert.equal(value.reasoningMode, 'unavailable'); assert.equal(value.current.reasoningEffort, 'high'); } finally { h.gateway.close(); }
});
test('confirmation/deferred/refusal never triggers a second mutation or claims effective save', async () => {
  for (const [result, expected] of [[{ session_id: 'owner-1', operation: 'model', status: 'confirmation_required', confirm: 'SECRET' }, 'confirmation_required'], [{ session_id: 'owner-1', operation: 'model', status: 'deferred' }, 'deferred'], [{ error: { code: 4001, message: 'revision_conflict' } }, 'revision_conflict']] as const) {
    const h = serve(); try { const before = await read(serveSource, h.transport); h.mutate = () => result;
      await assert.rejects(update(serveSource, before.revision, { kind: 'model', value: before.models[1].key }, h.transport), code(`model_settings_${expected}`));
      assert.equal(h.frames.filter(f => f.method === 'session.mutate').length, 1); assert.equal(h.frames.at(-2).method, 'session.info');
    } finally { h.gateway.close(); }
  }
});
test('canonical receipt ID or readback revision mismatch cannot pass as a confirmed update', async () => {
  for (const receipt of [{ session_id: 'other', operation: 'reasoning', revision: 13, execution_generation: 5 }, { session_id: 'owner-1', operation: 'reasoning', revision: 13, execution_generation: 5 }]) {
    const h = serve(); try { const before = await read(serveSource, h.transport); h.mutate = () => receipt;
      await assert.rejects(update(serveSource, before.revision, { kind: 'reasoning', value: 'low' }, h.transport)); assert.equal(h.frames.filter(f => f.method === 'session.mutate').length, 1);
    } finally { h.gateway.close(); }
  }
});
test('standalone cold sessions show only persistent evidence, no runtime fallback or config writes', async () => {
  const h = serve(false); try {
    const value = await read(serveSource, h.transport); assert.equal(value.current.model, 'model-a'); assert.equal(value.current.provider, 'provider-a'); assert.equal(value.current.reasoningEffort, 'high');
    assert.equal(value.canSetModel, false); assert.equal(value.canSetReasoning, false); assert.equal(value.state, 'unsupported'); assert.equal(h.frames.length, 0);
    h.row.model_config = '{}'; const missing = await read(serveSource, h.transport); assert.equal(missing.current.reasoningEffort, null); assert.equal(missing.current.reasoningDefault, false);
    h.row.model_config = JSON.stringify({ reasoning_config: { enabled: false } }); assert.equal((await read(serveSource, h.transport)).current.reasoningEffort, 'none');
    assert.equal(h.frames.length, 0);
  } finally { h.gateway.close(); }
});

test('one update captures its original source even when caller changes the selected session while reading', async () => {
  const h = studio(); const initial = await read(source, h.transport); const movingSource = { ...source };
  h.override = (url, init) => { if (init.method === 'GET' && url.pathname === '/api/hermes/available-models') movingSource.storedSessionId = 'late-other-session'; };
  const result = await update(movingSource, initial.revision, { kind: 'reasoning', value: 'low' }, h.transport);
  assert.equal(result.source.storedSessionId, source.storedSessionId);
  assert.ok(h.calls.every(c => !c.url.pathname.includes('late-other-session')));
});
test('late credential resolution after total snapshot timeout starts no HTTP request', async () => {
  const h = studio(); h.transport.timeoutMs = 10;
  let release!: (value: string) => void;
  h.transport.tokenProvider = () => new Promise<string>(resolve => { release = resolve; }) as any;
  await assert.rejects(read(source, h.transport), code('model_settings_timeout'));
  release('fiction-token'); for (let i = 0; i < 10; i++) await Promise.resolve(); assert.equal(h.calls.length, 0);
});

test('actual loopback HTTP verifies Studio write/readback and blocks redirects without forwarding credentials', async t => {
  let row: any = session(); const requests: any[] = []; let redirects = false;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://127.0.0.1'); const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
    requests.push({ path: url.pathname, profile: url.searchParams.get('profile'), auth: req.headers.authorization, method: req.method, body });
    if (redirects && url.pathname.startsWith('/api/studio/')) { res.writeHead(302, { location: '/credential-sink' }); res.end('SECRET'); return; }
    if (req.method === 'POST') { row.reasoning_effort = body.reasoningEffort; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: true })); return; }
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(url.pathname === '/api/hermes/available-models' ? catalog() : { session: row }));
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  t.after(() => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }));
  const address = server.address(); assert.ok(address && typeof address === 'object');
  const transport = { kind: 'studio', baseUrl: `http://127.0.0.1:${address.port}`, tokenProvider: () => 'fiction-token', timeoutMs: 1000 };
  const initial = await read(source, transport); const after = await update(source, initial.revision, { kind: 'reasoning', value: 'low' }, transport);
  assert.equal(after.current.reasoningEffort, 'low'); assert.equal(requests.filter(r => r.method === 'POST').length, 1);
  assert.ok(requests.every(r => r.profile === source.profile && r.auth === 'Bearer fiction-token'));
  redirects = true; await assert.rejects(read(source, transport), code('model_settings_read_failed'));
  assert.equal(requests.filter(r => r.path === '/credential-sink').length, 0);
});

test('Serve actual authenticated REST never resumes or invents an active runtime for standalone', async t => {
  const paths: string[] = [];
  const server = createServer((req, res) => {
    paths.push(req.url!); assert.equal(req.headers['x-hermes-session-token'], 'fiction-token'); assert.equal(req.method, 'GET');
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ id: 'owner-1', profile: 'fiction', model: 'stored-model', model_config: JSON.stringify({ provider: 'stored-provider', reasoning_config: { enabled: false } }) }));
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  t.after(() => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }));
  const address = server.address(); assert.ok(address && typeof address === 'object');
  let message: (event: any) => void;
  const gateway = createGatewayClient({ baseUrl: `http://127.0.0.1:${address.port}`, token: 'fiction-token', profile: 'fiction', timeoutMs: 1000, socketFactory: () => {
    queueMicrotask(() => message({ data: JSON.stringify({ jsonrpc: '2.0', method: 'event', params: { type: 'gateway.ready', payload: {} } }) }));
    return { addEventListener(type: string, callback: any) { if (type === 'message') message = callback; }, removeEventListener() {}, close() {}, send() { assert.fail('Standalone settings must send no RPC'); } };
  } });
  try { const value = await read(serveSource, { kind: 'serve', gateway, timeoutMs: 1000 }); assert.equal(value.current.model, 'stored-model'); assert.equal(value.current.reasoningEffort, 'none'); assert.equal(value.canSetModel, false); assert.deepEqual(paths, ['/api/sessions/owner-1?profile=fiction']); } finally { gateway.close(); }
});

test('reasoning reset cannot claim confirmation when independent info omits the effective effort', async () => {
  const h = serve(); try {
    const before = await read(serveSource, h.transport);
    h.mutate = () => { delete h.info.reasoning_effort; h.bump(); return { session_id: 'owner-1', operation: 'reasoning', effort: null, revision: 13, execution_generation: 4 }; };
    await assert.rejects(update(serveSource, before.revision, { kind: 'reasoning', value: '' }, h.transport), code('model_settings_readback_failed'));
  } finally { h.gateway.close(); }
});

test('Serve narrows requests to the selected model’s declared levels and disables empty metadata',async()=>{
  const h=serve();
  try {
    const meta=h.directory.providers[0].capabilities['model-a'];
    meta.reasoning_efforts=['low','high','low'];
    const before=await read(serveSource,h.transport);
    assert.deepEqual(before.models[0].reasoningEfforts,['low','high']);
    assert.deepEqual(before.reasoningOptions,['','low','high']);
    await assert.rejects(update(serveSource,before.revision,{kind:'reasoning',value:'ultra'},h.transport),code('model_settings_invalid_change'));
    assert.equal(h.frames.filter(row=>row.method==='session.mutate').length,0);
    const changed=await update(serveSource,before.revision,{kind:'reasoning',value:'low'},h.transport);
    assert.equal(changed.current.reasoningEffort,'low');
    meta.reasoning_efforts=[];
    const empty=await read(serveSource,h.transport);
    assert.equal(empty.canSetReasoning,false);
    assert.equal(empty.reasoningOptions,null);
  } finally { h.gateway.close(); }
});
