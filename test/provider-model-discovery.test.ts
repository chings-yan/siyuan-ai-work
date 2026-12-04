import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import http, { createServer, type IncomingHttpHeaders, type ServerResponse } from 'node:http';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
// @ts-expect-error The Bridge is a native runtime module.
import { createBridgeServer } from '../scripts/bridge.mjs';
import { CAP, WORK, close, listen, send } from './helpers/reader-a2a-fixture.ts';

const providersPath = '/reader/api-providers';
const path = providersPath + '/models';
const key = 'synthetic-model-service-auth';
const documentText = '只在文档内可见的选段';
const openaiList = (ids: string[]) => ({ object: 'list', data: ids.map(id => ({
  id, object: 'model', owned_by: 'synthetic-owner', created: 1700000000,
})) });
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

async function fixture(t: TestContext, timeoutMs = 4_000, fetchImpl?: typeof fetch) {
  const directory = await mkdtemp(join(tmpdir(), 'provider-model-list-'));
  const calls: { path: string; method: string; headers: IncomingHttpHeaders; body: string }[] = [];
  const peer = { respond: (res: ServerResponse) => send(res, openaiList(['local-chat'])) };
  const upstream = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const part of req) chunks.push(Buffer.from(part));
    calls.push({ path: req.url!, method: req.method!, headers: req.headers, body: Buffer.concat(chunks).toString() });
    peer.respond(res);
  });
  const origin = await listen(upstream);
  const { server } = createBridgeServer({
    capability: CAP, bindingsFile: join(directory, 'bindings.json'), hermesBase: origin + '/hermes',
    studioBase: origin + '/studio', modelDiscoveryTimeoutMs: timeoutMs, ...(fetchImpl ? { fetchImpl } : {}),
  });
  const bridge = await listen(server);
  t.after(async () => { await close(server); await close(upstream); await rm(directory, { force: true, recursive: true }); });
  const draft = { expectedRevision: 0, baseUrl: origin + '/service/v1', apiKey: key };
  const request = (body?: unknown, route = path, headers: Record<string, string> = {}, signal?: AbortSignal) =>
    fetch(bridge + route, { method: body === undefined ? 'GET' : 'POST', signal,
      headers: { 'X-Siyuan-Collab-Token': CAP, 'Content-Type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { directory, bridge, origin, calls, peer, draft, request };
}

async function expectFailure(response: Response, status: number, code: string) {
  assert.equal(response.status, status);
  const value = await response.json();
  assert.deepEqual(Object.keys(value), ['error']);
  assert.deepEqual(Object.keys(value.error).sort(), ['code', 'message']);
  assert.equal(value.error.code, code);
  for (const privateValue of [key, CAP, documentText, 'upstream diagnostic', 'another-private-service-key']) {
    assert.ok(!JSON.stringify(value).includes(privateValue));
  }
}

test('paired draft discovery only gets the selected service model IDs and creates no profile', async t => {
  const f = await fixture(t);
  f.peer.respond = res => send(res, { ...openaiList(['local/chat', '另一个模型', 'local/chat']),
    owned_by: key, description: documentText, provider: { headers: { token: CAP } } });
  const response = await f.request({ ...f.draft, baseUrl: f.draft.baseUrl + '/' }, path, {
    Origin: 'http://localhost:6806', 'X-Siyuan-Document-Root': WORK, 'X-Document-Text': encodeURIComponent(documentText),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { data: { models: ['local/chat', '另一个模型'], truncated: false } });
  assert.deepEqual(await (await f.request(undefined, providersPath)).json(), { data: { revision: 0, providers: [] } });
  assert.deepEqual(await readdir(f.directory), []);
  assert.equal(f.calls.length, 1);
  const [call] = f.calls;
  assert.equal(call.method, 'GET');
  assert.equal(call.path, '/service/v1/models');
  assert.equal(call.body, '');
  assert.equal(call.headers.authorization, 'Bearer ' + key);
  for (const header of ['x-siyuan-collab-token', 'x-siyuan-document-root', 'x-document-text', 'origin', 'x-api-key']) {
    assert.equal(call.headers[header], undefined);
  }
});

test('Responses and Messages use their own authentication on the single explicit GET, including keyless loopback', async t => {
  const f = await fixture(t);
  await expectFailure(await f.request({ expectedRevision: 0, baseUrl: 'https://provider.invalid/v1' }), 400, 'reader_api_key_required');
  const responses = await f.request({ ...f.draft, protocol: 'openai-responses' });
  assert.equal(responses.status, 200);
  assert.deepEqual(await responses.json(), { data: { models: ['local-chat'], truncated: false } });
  f.peer.respond = res => send(res, { data: [{ id: 'account-model', type: 'model', display_name: key }],
    first_id: 'account-model', last_id: 'account-model', has_more: true, next: f.origin + '/wrong-target' });
  const messages = await f.request({ ...f.draft, protocol: 'anthropic-messages' });
  assert.equal(messages.status, 200);
  assert.deepEqual(await messages.json(), { data: { models: ['account-model'], truncated: true } });
  f.peer.respond = res => send(res, { data: [], first_id: null, last_id: null, has_more: false });
  const empty = await f.request({ expectedRevision: 0, baseUrl: f.draft.baseUrl, protocol: 'anthropic-messages' });
  assert.deepEqual(await empty.json(), { data: { models: [], truncated: false } });
  assert.deepEqual(f.calls.map(call => [call.method, call.path, call.body]), Array(3).fill(['GET', '/service/v1/models', '']));
  assert.equal(f.calls[0].headers.authorization, 'Bearer ' + key);
  assert.equal(f.calls[0].headers['anthropic-version'], undefined);
  assert.equal(f.calls[1].headers['x-api-key'], key);
  assert.equal(f.calls[1].headers.authorization, undefined);
  assert.equal(f.calls[1].headers['anthropic-version'], '2023-06-01');
  assert.equal(f.calls[2].headers['x-api-key'], undefined);
  assert.equal(f.calls[2].headers.authorization, undefined);
});

test('a saved key stays bound to its provider endpoint, protocol and revision; draft discovery never rewrites it', async t => {
  const f = await fixture(t);
  const saved = await f.request({ ...f.draft, action: 'save', name: '已有服务', models: ['manual'] }, providersPath);
  assert.equal(saved.status, 200);
  const { data } = await saved.json();
  const savedDraft = { id: data.providers[0].id, expectedRevision: data.revision, baseUrl: f.draft.baseUrl };
  const profile = join(f.directory, 'reader-api', 'profile.json');
  const before = await readFile(profile);
  assert.equal((await f.request(savedDraft)).status, 200);
  assert.equal(f.calls[0].headers.authorization, 'Bearer ' + key);
  await expectFailure(await f.request({ ...savedDraft, baseUrl: f.origin + '/different' }), 400, 'reader_api_key_required');
  await expectFailure(await f.request({ ...savedDraft, protocol: 'anthropic-messages' }), 400, 'reader_api_key_required');
  await expectFailure(await f.request({ ...savedDraft, expectedRevision: 0 }), 409, 'reader_api_conflict');
  const confirmed = await f.request({ ...savedDraft, protocol: 'anthropic-messages', apiKey: key });
  assert.equal(confirmed.status, 200);
  assert.equal(f.calls[1].headers['x-api-key'], key);
  assert.equal(f.calls[1].headers.authorization, undefined);
  await expectFailure(await f.request({ ...savedDraft, baseUrl: f.origin + '/different', apiKey: key }), 400, 'reader_api_invalid');
  f.peer.respond = res => send(res, openaiList(['visible', key, 'another-private-service-key', CAP]));
  const rotated = await f.request({ ...savedDraft, apiKey: 'another-private-service-key' });
  assert.equal(rotated.status, 200);
  assert.deepEqual(await rotated.json(), { data: { models: ['visible'], truncated: true } });
  assert.equal(f.calls.length, 3);
  assert.equal(f.calls[2].headers.authorization, 'Bearer another-private-service-key');
  assert.deepEqual(await readFile(profile), before);
  assert.deepEqual((await (await f.request(undefined, providersPath)).json()).data, data);
});

test('origin, pairing, method, request shape and destination validation reject requests before contacting a provider', async t => {
  const attempted: string[] = [];
  const f = await fixture(t, 4_000, async input => { attempted.push(String(input)); throw Error('upstream diagnostic'); });
  await expectFailure(await f.request(f.draft, path, { Origin: 'https://other.invalid' }), 403, 'origin_denied');
  await expectFailure(await f.request(f.draft, path, { 'X-Siyuan-Collab-Token': '' }), 401, 'unauthorized');
  await expectFailure(await f.request(), 405, 'method_not_allowed');
  await expectFailure(await f.request(f.draft, path + '?url=other'), 400, 'reader_api_invalid');
  await expectFailure(await f.request(f.draft, path, { 'Content-Type': 'text/plain' }), 400, 'reader_api_invalid');
  for (const invalid of [{ ...f.draft, messages: [{ role: 'user', content: documentText }] }, { ...f.draft, user: documentText },
    { ...f.draft, protocol: 'unknown' }, { ...f.draft, baseUrl: 'http://not-loopback.invalid/v1' },
    { ...f.draft, baseUrl: f.origin + '/one/../two' }, { ...f.draft, apiKey: 'x'.repeat(24_000) }]) {
    await expectFailure(await f.request(invalid), 400, 'reader_api_invalid');
  }
  for (const baseUrl of ['https://open.bigmodel.cn/api/coding/paas/v4', 'https://api.z.ai/api/anthropic',
    'https://coding.dashscope.aliyuncs.com/v1', 'https://coding-intl.dashscope.aliyuncs.com/apps/anthropic/v1']) {
    await expectFailure(await f.request({ ...f.draft, baseUrl }), 422, 'reader_api_models_unsupported');
  }
  assert.deepEqual(attempted, []);
});

test('a paired request from a nonloopback address cannot discover models', async t => {
  const local = Object.values(networkInterfaces()).flat().find(entry => entry && !entry.internal && entry.family === 'IPv4');
  if (!local) { t.skip('no nonloopback IPv4 interface'); return; }
  const { server } = createBridgeServer({ capability: CAP });
  await new Promise<void>(done => server.listen(0, local.address, done));
  t.after(() => close(server));
  const response = await fetch('http://' + local.address + ':' + server.address().port + path, {
    method: 'POST', headers: { 'X-Siyuan-Collab-Token': CAP, 'Content-Type': 'application/json' }, body: '{}',
  });
  await expectFailure(response, 403, 'reader_api_local');
});

test('unsupported lists, redirects, upstream credentials and diagnostics never become models', async t => {
  const f = await fixture(t);
  let redirected = 0;
  const other = createServer((_req, res) => { redirected++; send(res, openaiList(['wrong-origin'])); });
  const destination = await listen(other);
  t.after(() => close(other));
  const cases: [number, string, (res: ServerResponse) => void][] = [
    [422, 'reader_api_models_auth', res => send(res, { error: { message: key } }, 401)],
    [422, 'reader_api_models_auth', res => send(res, { error: { message: key } }, 403)],
    [422, 'reader_api_models_unsupported', res => send(res, { message: 'upstream diagnostic' }, 404)],
    [422, 'reader_api_models_unsupported', res => send(res, {}, 405)],
    [422, 'reader_api_models_unsupported', res => send(res, {}, 501)],
    [422, 'reader_api_models_unsupported', res => send(res, { models: [key] })],
    [422, 'reader_api_models_unsupported', res => send(res, { object: 'chat.completion', data: [{ id: 'chat-123' }] })],
    [422, 'reader_api_models_unsupported', res => send(res, { error: { message: key }, data: [{ id: 'error-id' }] })],
    [422, 'reader_api_models_unsupported', res => send(res, { data: [{ id: key }, { id: CAP }, { display_name: key }] })],
    [422, 'reader_api_models_unsupported', res => send(res, { data: [{ id: 'hidden\u202eformat' }, { id: 'm'.repeat(129) }] })],
    [422, 'reader_api_models_unsupported', res => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('upstream diagnostic'); }],
    [502, 'reader_api_models_unavailable', res => send(res, { error: key }, 429)],
    [502, 'reader_api_models_unavailable', res => { res.writeHead(307, { Location: destination }); res.end(); }],
  ];
  for (const [status, code, respond] of cases) {
    f.peer.respond = respond;
    await expectFailure(await f.request(f.draft), status, code);
  }
  assert.equal(redirected, 0);
  assert.equal(f.calls.length, cases.length);
});

test('a large list returns bounded IDs in provider order and rejects an oversized response body', async t => {
  const f = await fixture(t);
  const ids = Array.from({ length: 140 }, (_, i) => 'model/' + i);
  f.peer.respond = res => send(res, openaiList(ids));
  const response = await f.request(f.draft);
  assert.deepEqual(await response.json(), { data: { models: ids.slice(0, 128), truncated: true } });
  f.peer.respond = res => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.write('{"data":[{"id":"first","metadata":"');
    res.end('x'.repeat(4 * 1024 * 1024) + '"}]}');
  };
  await expectFailure(await f.request(f.draft), 422, 'reader_api_models_unsupported');
});

test('an advertised next-page URL only marks the list partial, and a dropped response is reported as a connection failure', async t => {
  const f = await fixture(t);
  let crossOriginRequests = 0;
  const next = createServer((_req, res) => { crossOriginRequests++; send(res, openaiList(['wrong-origin'])); });
  const nextUrl = await listen(next);
  t.after(() => close(next));
  f.peer.respond = res => send(res, { ...openaiList(['served-model']), next: nextUrl + '/untrusted-page' });
  assert.deepEqual(await (await f.request(f.draft)).json(), { data: { models: ['served-model'], truncated: true } });
  assert.equal(crossOriginRequests, 0);
  f.peer.respond = res => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.write('{"data":[', () => setTimeout(() => res.destroy(), 20));
  };
  await expectFailure(await f.request(f.draft), 502, 'reader_api_models_unavailable');
});

test('deadline and client cancellation close a listing mid-response', { timeout: 12_000 }, async t => {
  const f = await fixture(t, 1_200);
  let started = deferred(), ended = deferred();
  f.peer.respond = res => {
    res.once('close', () => ended.resolve());
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.write('{"data":[');
    started.resolve();
  };
  await expectFailure(await f.request(f.draft), 504, 'reader_api_models_timeout');
  await ended.promise;
  started = deferred();
  ended = deferred();
  const abort = new AbortController();
  const pending = f.request(f.draft, path, {}, abort.signal);
  await Promise.race([started.promise, pending.then(() => { throw Error('request ended before listing began'); })]);
  abort.abort();
  await assert.rejects(pending);
  await ended.promise;
  assert.equal(f.calls.length, 2);
});

test('a global proxy cannot receive the key on loopback discovery', async t => {
  const installProxy = (http as typeof http & { setGlobalProxyFromEnv?: (env: Record<string, string>) => () => void }).setGlobalProxyFromEnv;
  if (!installProxy) { t.skip('Node has no global env proxy switch'); return; }
  const f = await fixture(t);
  let proxied = 0;
  const proxy = createServer((_req, res) => { proxied++; send(res, {}, 403); });
  proxy.on('connect', (_req, socket) => { proxied++; socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n'); });
  const proxyUrl = await listen(proxy);
  t.after(() => close(proxy));
  const restore = installProxy({ HTTP_PROXY: proxyUrl, HTTPS_PROXY: proxyUrl, NO_PROXY: new URL(f.bridge).host });
  try {
    const response = await f.request({ ...f.draft, baseUrl: f.draft.baseUrl.replace('127.0.0.1', 'localhost') });
    assert.equal(proxied, 0);
    assert.equal(response.status, 200);
    assert.equal(f.calls[0].headers.authorization, 'Bearer ' + key);
  } finally { restore(); }
});
