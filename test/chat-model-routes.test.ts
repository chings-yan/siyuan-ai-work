import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import http, { createServer, type IncomingHttpHeaders, type Server, type ServerResponse } from 'node:http';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
// @ts-expect-error The Bridge is a native runtime module.
import { createBridgeServer } from '../scripts/bridge.mjs';
import { ModelChatService } from '../src/model-chat/service.ts';
import { ModelChatStore } from '../src/model-chat/store.ts';
import { CAP, WORK, close, listen, send } from './helpers/reader-a2a-fixture.ts';

const providers = '/reader/api-providers';
const catalog = '/model-chat/catalog';
const turn = '/model-chat/turn';
const token = 'SYNTHETIC-model-service-credential';
const ordinary = [{ role: 'user', content: '第一问' }, { role: 'assistant', content: '第一答' }, { role: 'user', content: '请接着说。' }];
const chineseStandard = 'https://open.bigmodel.cn/api/paas/v4';
const answer = '普通对话的回答\n\n  保留空格。';

type Target = { kind: string; id: string; model: string; label: string; identity: string };
type Call = { path: string; headers: IncomingHttpHeaders; body: any };
const completion = (model: string, text = answer) => ({
  id: 'chatcmpl-100-t', object: 'chat.completion', model,
  choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: text } }],
});
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

async function fixture(t: TestContext, timeoutMs = 4_000, nativeTransport = false) {
  const directory = await mkdtemp(join(tmpdir(), 'model-chat-route-'));
  const calls: Call[] = [], destinations: string[] = [];
  const peer = {
    respond: (res: ServerResponse, call: Call) => send(res, completion(call.body.model)),
  };
  const upstream = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const bytes = Buffer.concat(chunks);
    const call = { path: req.url!, headers: req.headers, body: bytes.length ? JSON.parse(bytes.toString()) : undefined };
    calls.push(call);
    peer.respond(res, call);
  });
  const remote = await listen(upstream);
  const bridges: Server[] = [];
  t.after(async () => {
    for (const server of bridges) await close(server);
    await close(upstream);
    await rm(directory, { recursive: true, force: true });
  });
  async function start(capability = CAP, nativeTransport = false) {
    const localFetch = (input: string | URL, init: RequestInit) => {
      const url = String(input);
      destinations.push(url);
      if (url.startsWith(remote + '/')) return fetch(url, init);
      if (url === chineseStandard + '/chat/completions') return fetch(remote + new URL(url).pathname, init);
      throw new Error('No external upstream available in fixture');
    };
    const { server } = createBridgeServer({ capability, bindingsFile: join(directory, 'bindings.json'),
      ...(!nativeTransport ? { fetchImpl: localFetch } : {}), modelChatTimeoutMs: timeoutMs });
    bridges.push(server);
    const base = await listen(server);
    const request = (path: string, body?: unknown, headers: Record<string, string> = {}, signal?: AbortSignal) =>
      fetch(base + path, { method: body === undefined ? 'GET' : 'POST', signal,
        headers: { 'Content-Type': 'application/json', 'X-Siyuan-Collab-Token': capability, ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return Object.assign(request, { base });
  }
  const request = await start(CAP, nativeTransport);
  const options = async () => {
    const response = await request(catalog);
    assert.equal(response.status, 200);
    return (await response.json()).data.choices as Target[];
  };
  let revision = 0;
  async function save(name: string, baseUrl: string, models: string[], apiKey: string, id?: string) {
    const response = await request(providers, { action: 'save', expectedRevision: revision, name, baseUrl, models, apiKey, ...(id ? { id } : {}) });
    assert.equal(response.status, 200);
    const { data } = await response.json();
    revision = data.revision;
    return data.providers.find((p: {name: string}) => p.name === name);
  }
  const post = (target: Target, system = '', messages = ordinary, signal?: AbortSignal) =>
    request(turn, { target, system, messages }, { 'X-Siyuan-Document-Root': WORK }, signal);
  return { remote, request, start, options, save, post, calls, destinations, peer };
}

test('paired model catalog reads existing profiles before opening a document, without querying Hermes or providers', async t => {
  const f = await fixture(t);
  assert.deepEqual(await f.options(), []);
  const legacy = await f.request('/reader/api-settings', { expectedRevision: 0, baseUrl: f.remote + '/v1', model: 'local/tiny', apiKey: '' });
  assert.equal(legacy.status, 200);
  const options = await f.options();
  assert.deepEqual(options.map(x => [x.kind, x.model, x.id]), [['api', 'local/tiny', 'reader-api']]);
  assert.deepEqual(Object.keys(options[0]).sort(), ['id', 'identity', 'kind', 'label', 'model']);
  assert.match(options[0].identity, /^[a-f0-9]{64}$/);
  assert.deepEqual(f.destinations, []);
  for (const path of [catalog, turn]) {
    const body = path === turn ? { target: options[0], system: '', messages: ordinary } : undefined;
    assert.equal((await f.request(path, body, { 'X-Siyuan-Collab-Token': '' })).status, 401);
    assert.equal((await f.request(path, body, { Origin: 'https://other.invalid' })).status, 403);
  }
  const body = { target: options[0], system: '', messages: ordinary };
  assert.equal((await f.request(turn, body)).status, 403);
  assert.equal((await f.request(turn, body, { 'X-Siyuan-Document-Root': 'some-document' })).status, 403);
  assert.equal((await f.request(catalog + '?remote=https://other.invalid')).status, 400);
  assert.deepEqual(f.destinations, []);
});

test('a paired request arriving on a nonloopback interface cannot list models or send chat', async t => {
  const local = Object.values(networkInterfaces()).flat().find(entry => entry && !entry.internal && entry.family === 'IPv4');
  if (!local) { t.skip('no nonloopback IPv4 address on this machine'); return; }
  const { server } = createBridgeServer({ capability: CAP });
  await new Promise<void>(done => server.listen(0, local.address, done));
  t.after(() => close(server));
  const base = 'http://' + local.address + ':' + server.address().port;
  for (const [path, method] of [[catalog, 'GET'], [turn, 'POST']]) {
    const result = await fetch(base + path, { method, headers: { 'X-Siyuan-Collab-Token': CAP, 'X-Siyuan-Document-Root': WORK } });
    assert.equal(result.status, 403);
    assert.equal((await result.json()).error.code, 'model_chat_local');
  }
});

test('standard GLM accepts its documented completion without an object field and sends one selected conversation', async t => {
  const f = await fixture(t);
  await f.save('标准智谱 API', chineseStandard, ['glm-5.2', 'glm-4.7'], token);
  for (const [i, base] of ['https://open.bigmodel.cn/api/coding/paas/v4', 'https://api.z.ai./api/v1',
    'https://open.bigmodel.cn/api/anthropic', 'https://api.z.ai/api/coding/paas/v4'].entries()) {
    await f.save('订阅端点 ' + i, base, ['glm-5.2'], 'SYNTH-PLAN-KEY-' + i);
  }
  const options = await f.options();
  assert.deepEqual(options.map(x => [x.kind, x.model]), [['api', 'glm-5.2'], ['api', 'glm-4.7']]);
  assert.ok(!JSON.stringify(options).includes(token));
  assert.deepEqual(f.destinations, []);
  const target = options[1];
  f.peer.respond = (res, call) => send(res, { id: 'glm-sample', model: call.body.model, created: 1730000000,
    choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', reasoning_content: 'internal draft', content: answer } }] });
  const response = await f.post(target, '只回答本轮给出的内容。');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { data: { text: answer } });
  assert.deepEqual(f.destinations, [chineseStandard + '/chat/completions']);
  const [call] = f.calls;
  assert.equal(call.headers.authorization, 'Bearer ' + token);
  assert.equal(call.headers['x-siyuan-collab-token'], undefined);
  assert.equal(call.headers['x-siyuan-document-root'], undefined);
  assert.deepEqual(call.body, { model: 'glm-4.7', stream: false,
    messages: [{ role: 'system', content: '只回答本轮给出的内容。' }, ...ordinary] });
});

test('long saved provider and model names remain exact public catalog choices alongside an invisible identifier', async t => {
  const f = await fixture(t);
  const name = '名'.repeat(128), model = 'm'.repeat(128);
  await f.save(name, f.remote + '/v1', [model, 'hidden\u200dformat'], '');
  const response = await f.request(catalog);
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.deepEqual(data.choices.map((c: Target) => [c.label, c.model]), [[name, model]]);
  assert.ok(data.notice);
  assert.equal((await f.post(data.choices[0])).status, 200);
});

test('the plugin service carries two ordinary turns through the real Bridge and restores its local answers', async t => {
  const f = await fixture(t, 4_000, true);
  await f.save('已配置模型', f.remote + '/v1', ['local-model'], '');
  const values = new Map<string, unknown>();
  const port = { loadData: async (key: string) => structuredClone(values.get(key)),
    saveData: async (key: string, value: unknown) => { values.set(key, structuredClone(value)); } };
  const scope = { kind: 'document' as const, id: WORK };
  const setup = () => {
    const store = new ModelChatStore(port, 'synthetic-workbench');
    const service = new ModelChatService({ store, config: () => ({ bridgeUrl: f.request.base, capabilityToken: CAP }) });
    t.after(() => service.dispose());
    return { store, service };
  };
  const first = setup();
  const [target] = (await first.service.catalog('api')).choices;
  const chat = await first.store.create(scope, target);
  const questions = ['资料里提到了什么？', '再解释一次。'];
  await first.store.setDraft(scope, chat.id, questions[0]);
  await first.service.send(scope, chat.id, questions[0], async () => ({ title: '合成短文', text: '本轮选中的段落', sourceDocumentId: WORK }), () => true);
  const next = setup();
  await next.store.setDraft(scope, chat.id, questions[1]);
  await next.service.send(scope, chat.id, questions[1], undefined, () => true);
  const restored = (await next.store.read(scope)).chats[0];
  assert.deepEqual(restored.messages.map(row => [row.role, row.content]), [
    ['user', questions[0]], ['assistant', answer], ['user', questions[1]], ['assistant', answer],
  ]);
  assert.deepEqual(f.calls.map(c => c.path), ['/v1/chat/completions', '/v1/chat/completions']);
  assert.equal(JSON.parse(f.calls[0].body.messages.at(-1).content).material.text, '本轮选中的段落');
  assert.deepEqual(f.calls[1].body.messages.slice(1), [
    { role: 'user', content: questions[0] }, { role: 'assistant', content: answer }, { role: 'user', content: questions[1] },
  ]);
  assert.ok(!JSON.stringify([...values]).includes('本轮选中的段落'));
});

test('explicit Codex catalog without an installed executable gives setup status and never falls back to a saved API', async t => {
  const f = await fixture(t);
  await f.save('独立 API', f.remote + '/v1', ['m'], '');
  const [saved] = await f.options();
  const priorPath = process.env.PATH;
  process.env.PATH = '';
  try {
    const response = await f.request(catalog + '?kind=codex');
    assert.equal(response.status, 200);
    const { data } = await response.json();
    assert.deepEqual(data.choices, []);
    assert.match(data.notice, /Codex/);
    const attempted = await f.post({ ...saved, kind: 'codex' }, '普通对话');
    assert.equal(attempted.status, 503);
    assert.equal((await attempted.json()).error.code, 'chat_codex_unavailable');
    assert.deepEqual(f.destinations, []);
  } finally { if (priorPath === undefined) delete process.env.PATH; else process.env.PATH = priorPath; }
});

test('an explicit loopback OpenClaw target uses its gateway token and stateless full history', async t => {
  const f = await fixture(t);
  const gatewayKey = 'SYNTHETIC-gateway-token';
  await f.save('我的网关', f.remote + '/v1', ['openclaw/default', 'openclaw/reading'], gatewayKey);
  await f.save('非本机', 'https://model.invalid/v1', ['openclaw/default'], 'SYNTH-remote-token');
  await f.save('错误网关路径', f.remote + '/api', ['openclaw/default'], '');
  const choices = await f.options();
  assert.deepEqual(choices.map(x => [x.kind, x.model]), [['openclaw', 'openclaw/default'], ['openclaw', 'openclaw/reading']]);
  assert.deepEqual(f.destinations, []);
  const response = await f.post(choices[1]);
  assert.ok(response.ok);
  assert.deepEqual(await response.json(), { data: { text: answer } });
  assert.equal(f.calls.length, 1);
  const [call] = f.calls;
  assert.equal(call.path, '/v1/chat/completions');
  assert.equal(call.headers.authorization, 'Bearer ' + gatewayKey);
  for (const header of ['x-openclaw-model', 'x-openclaw-session-key', 'x-openclaw-agent-id']) assert.equal(call.headers[header], undefined);
  assert.deepEqual(call.body, { model: 'openclaw/reading', stream: false, messages: ordinary });
});

test('the OpenClaw empty-result placeholder cannot become a saved model answer', async t => {
  const f = await fixture(t, 4_000, true);
  await f.save('本机服务', f.remote + '/v1', ['openclaw/default', 'standard-model'], '');
  const [gateway, api] = await f.options();
  let text = 'No response from OpenClaw.';
  f.peer.respond = (res, call) => send(res, completion(call.body.model, text));
  const empty = await f.post(gateway);
  assert.equal(empty.status, 502);
  assert.equal((await empty.json()).error.code, 'model_chat_incomplete');
  assert.deepEqual(await (await f.post(api)).json(), { data: { text } });
  text = 'No response from OpenClaw. Check your configured account.';
  assert.deepEqual(await (await f.post(gateway)).json(), { data: { text } });
  assert.equal(f.calls.length, 3);
});

test('a process-wide HTTP proxy cannot receive a local gateway turn or its bearer', async t => {
  const installProxy = (http as typeof http & { setGlobalProxyFromEnv?: (env: Record<string, string>) => () => void }).setGlobalProxyFromEnv;
  if (!installProxy) { t.skip('this Node version has no global env-proxy switch'); return; }
  const f = await fixture(t);
  await f.save('本机网关', f.remote.replace('127.0.0.1', 'localhost') + '/v1', ['openclaw/default'], token);
  const [target] = await f.options();
  const request = await f.start(CAP, true);
  let proxied = 0;
  const proxy = createServer((_req, res) => { proxied++; send(res, {}, 403); });
  proxy.on('connect', (_req, socket) => { proxied++; socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n'); });
  const proxyUrl = await listen(proxy);
  t.after(() => close(proxy));
  const restore = installProxy({ HTTP_PROXY: proxyUrl, HTTPS_PROXY: proxyUrl, NO_PROXY: new URL(request.base).host });
  try {
    const result = await request(turn, { target, system: '', messages: ordinary }, { 'X-Siyuan-Document-Root': WORK });
    assert.equal(proxied, 0);
    assert.equal(result.status, 200);
    assert.equal(f.calls[0].headers.authorization, 'Bearer ' + token);
    assert.equal(f.calls[0].headers.host, new URL(f.remote).host.replace('127.0.0.1', 'localhost'));
  } finally { restore(); }
});

test('re-pairing, key rotation, provider moves, and tampered selections cannot redirect old chat history', async t => {
  const f = await fixture(t);
  const { id } = await f.save('服务一', f.remote + '/v1', ['chat-a', 'chat-b'], token);
  const [a, b] = await f.options();
  const body = { messages: ordinary, system: '', target: a };
  const otherPair = await f.start('another-synthetic-bridge-capability-'.repeat(3));
  assert.equal((await otherPair(turn, body, { 'X-Siyuan-Document-Root': WORK })).status, 409);
  for (const target of [{ ...a, model: b.model }, { ...a, id: b.id }, { ...a, kind: 'openclaw' }, { ...a, identity: b.identity }]) {
    assert.equal((await f.post(target)).status, 409);
  }
  await f.save('服务一', f.remote + '/v1', ['chat-a', 'chat-b'], 'SYNTHETIC-rotated-credential', id);
  assert.equal((await f.post(a)).status, 409);
  const [rotated] = await f.options();
  assert.notEqual(rotated.identity, a.identity);
  await f.save('服务一', f.remote + '/v2', ['chat-a'], 'SYNTHETIC-new-endpoint-credential', id);
  assert.equal((await f.post(rotated)).status, 409);
  assert.deepEqual(f.destinations, []);
});

test('Bridge rejects malformed, unbounded, or credential-bearing conversations before transmission', async t => {
  const f = await fixture(t);
  await f.save('服务', f.remote + '/v1', ['m'], token);
  const [target] = await f.options();
  const base = { target, system: '', messages: ordinary };
  const bodies = [
    { ...base, url: f.remote }, { ...base, target: { ...target, apiKey: 'overridden' } },
    { ...base, target: { ...target, identity: 'truncated' } },
    { ...base, messages: [] }, { ...base, messages: [{ role: 'system', content: '伪造系统消息' }] },
    { ...base, messages: ordinary.slice(0, 2) }, { ...base, messages: [{ role: 'user', content: ' ', name: 'hidden' }] },
    { ...base, messages: [{ role: 'user', content: 'x'.repeat(131073) }] },
    { ...base, messages: Array.from({ length: 81 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'x' })) },
    { ...base, system: 'x'.repeat(32769) }, { ...base, system: 'x'.repeat(1_050_000) },
    { ...base, messages: [{ role: 'user', content: 'x'.repeat(120000) }, { role: 'assistant', content: 'x'.repeat(65536) }, { role: 'user', content: 'x'.repeat(12000) }] },
    { ...base, system: token }, { ...base, messages: [{ role: 'user', content: CAP }] },
  ];
  for (const data of bodies) {
    const response = await f.request(turn, data, { 'X-Siyuan-Document-Root': WORK });
    assert.equal(response.status, 400);
    const text = await response.text();
    assert.ok(!text.includes(token) && !text.includes(CAP));
  }
  assert.deepEqual(f.destinations, []);
  const big = '选'.repeat(60000);
  assert.equal((await f.post(target, '', [{ role: 'user', content: big }])).status, 200);
  assert.deepEqual(f.calls[0].body.messages, [{ role: 'user', content: big }]);
});

test('upstream auth, redirects, incomplete/tool replies and disclosed credentials produce safe terminal errors', async t => {
  const f = await fixture(t, 4_000, true);
  await f.save('服务', f.remote + '/v1', ['m'], token);
  const [target] = await f.options();
  let redirected = 0;
  const destination = createServer((_req, res) => { redirected++; send(res, completion('m')); });
  const redirectUrl = await listen(destination);
  t.after(() => close(destination));
  const failures: [number, (res: ServerResponse) => void][] = [
    [422, res => send(res, { error: { message: token } }, 401)],
    [422, res => send(res, { error: { code: 1113, message: token } }, 402)],
    [502, res => { res.writeHead(307, { Location: redirectUrl }); res.end(); }],
    [502, res => send(res, completion('wrong-model'))],
    [502, res => send(res, { ...completion('m'), choices: [{ index: 0, finish_reason: 'length', message: { role: 'assistant', content: 'partial output' } }] })],
    [502, res => send(res, { ...completion('m'), choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'draft', tool_calls: [{}] } }] })],
    [502, res => send(res, completion('m', token))],
    [502, res => send(res, completion('m', 'x'.repeat(65537)))],
    [502, res => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('x'.repeat(525000)); }],
  ];
  for (const [status, respond] of failures) {
    f.peer.respond = respond;
    const response = await f.post(target);
    assert.equal(response.status, status);
    const body = await response.text();
    assert.ok(!body.includes(token) && !body.includes('partial output'));
  }
  assert.equal(redirected, 0);
  assert.equal(f.calls.length, failures.length);
});

test('timeout covers response-body reads and closes an incomplete upstream request', async t => {
  const f = await fixture(t, 150, true);
  await f.save('服务', f.remote + '/v1', ['m'], '');
  const [target] = await f.options();
  const stopped = deferred();
  f.peer.respond = res => {
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.write('{"choices":');
    res.once('close', stopped.resolve);
  };
  const result = await f.post(target);
  assert.equal(result.status, 504);
  await stopped.promise;
  assert.equal(f.calls.length, 1);
});

test('closing a document request cancels its in-flight upstream response body', { timeout: 4000 }, async t => {
  const f = await fixture(t, 12_000, true);
  await f.save('服务', f.remote + '/v1', ['m'], '');
  const [target] = await f.options();
  const started = deferred(), ended = deferred();
  f.peer.respond = res => {
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.write('{"choices":');
    res.once('close', ended.resolve); started.resolve();
  };
  const stop = new AbortController();
  const pending = f.post(target, '', ordinary, stop.signal);
  await started.promise;
  stop.abort();
  await assert.rejects(pending);
  await ended.promise;
  assert.equal(f.calls.length, 1);
});

test('模型 API 按需读取服务声明的思考强度，保存选择并验证消息发往当前模型', async t => {
  const f = await fixture(t, 4_000, true);
  await f.save('已配置模型', f.remote + '/v1', ['model-a', 'model-b', 'openclaw/default'], token);
  const values = new Map<string, unknown>();
  const store = new ModelChatStore({loadData:async key=>values.get(key),saveData:async(key,v)=>{values.set(key,structuredClone(v));}},'test-chat');
  const service = new ModelChatService({ store, config: () => ({ bridgeUrl: f.request.base, capabilityToken: CAP }) });
  t.after(()=>service.dispose());
  const {choices}=await service.catalog('api');
  const [first,second,openclaw]=choices;
  assert.equal(await service.reasoning(openclaw),undefined);
  assert.equal(f.calls.length,0);
  let levels=['low','high'];
  f.peer.respond=(res,call)=>send(res,call.path.endsWith('/models')?{data:[
    {id:first.model,capabilities:{reasoning_efforts:levels,default_reasoning_effort:'low'}},
    {id:second.model,reasoning:false,reasoning_efforts:['low','medium']},
  ]}:completion(call.body.model));
  assert.deepEqual(await service.reasoning(first),{efforts:levels,defaultEffort:'low'});
  assert.equal(await service.reasoning(second),undefined);
  assert.equal(f.calls[0].headers.authorization,'Bearer '+token);
  assert.equal(f.calls[0].body,undefined);
  const scope={kind:'work' as const,id:WORK};
  const chat=await store.create(scope,{...first,reasoningEffort:'high'});
  await store.setDraft(scope,chat.id,'测试');
  await service.send(scope,chat.id,'测试',undefined,()=>true);
  assert.equal((await store.read(scope)).chats[0].target.reasoningEffort,'high');
  assert.equal(f.calls.at(-1)?.body.reasoning_effort,'high');
  assert.equal(f.calls.at(-1)?.body.model,first.model);
  levels=['low'];
  assert.equal((await f.post(chat.target)).status,409);
  assert.equal(f.calls.filter(row=>row.path.endsWith('/completions')).length,1);
  const readCount=f.calls.length;
  assert.equal((await f.request('/model-chat/reasoning',{identity:'0'.repeat(64)})).status,409);
  assert.equal((await f.request('/model-chat/reasoning',{identity:first.identity,baseUrl:'https://example.invalid/'})).status,400);
  assert.equal((await f.request('/model-chat/reasoning',{identity:first.identity},{'X-Siyuan-Collab-Token':''})).status,401);
  const hidden={...openclaw,reasoningEffort:'high'};
  assert.equal((await f.post(hidden)).status,400);
  assert.equal(f.calls.length,readCount);
  assert.equal((await f.post(first)).status,200);
  assert.equal(f.calls.length,readCount+1);
  assert.equal(f.calls.at(-1)?.body.reasoning_effort,undefined);
});

test('screenshot validates paired identity, document, declared modality and image before disclosure', async t => {
  const f=await fixture(t);
  await f.save('示例',f.remote+'/v1',['alias'],'');
  const [target]=await f.options();
  const png=(await import('node:fs')).readFileSync('test/fixtures/shot-ocr.png','base64');
  const input={target,png,system:'仅提取',prompt:'请识别'};
  let rows:object[]=[{id:'alias'},{id:'other',capabilities:{vision:true}}];
  let status=200;
  f.peer.respond=(res,c)=>{
    if(c.path==='/v1/models')return send(res,{data:rows});
    if(status===200)return send(res,completion('alias'));
    res.writeHead(status,{'content-type':'application/json'});
    res.end(JSON.stringify({error:{code:'unsupported_image_input'}}));
  };
  const image=(body:object=input)=>f.request('/model-chat/image',body,{'X-Siyuan-Document-Root':WORK});
  const meta=async()=>(await (await f.request('/model-chat/image-capability',{identity:target.identity})).json()).data;
  assert.deepEqual(await meta(),{identity:target.identity,vision:'unknown'});
  assert.equal((await f.request('/model-chat/image',input)).status,403);
  assert.equal((await image()).status,409);
  rows=[{id:'alias',capabilities:{vision:true}},{id:'alias'}];
  assert.equal((await meta()).vision,'unknown');
  rows=[{id:'alias',capabilities:{vision:true}}];
  assert.equal((await meta()).vision,'yes');
  assert.equal((await image({...input,png:'AAAA'})).status,400);
  assert.equal((await image({...input,target:{...target,identity:'d'.repeat(64)}})).status,409);
  assert.ok(f.calls.every(c=>c.path==='/v1/models'));
  assert.deepEqual(await (await image()).json(),{data:{text:answer}});
  assert.equal(f.calls.at(-1)!.body.messages[1].content[1].image_url.url,'data:image/png;base64,'+png);
  for(const code of [400,403,429,500]){
    status=code;
    const {error}=await (await image()).json();
    assert.equal(error.code==='model_chat_image_unsupported',code===400);
  }
});

test('screenshot assistant through the live loopback Bridge sends only approved modality to the exact model and fails closed on replacement',async t=>{
  const {TodoAssistant}=await import('../src/todos/assistant.ts');
  const f=await fixture(t);
  const service=await f.save('服务',f.remote+'/v1',['relay'],'');
  const signal=new AbortController().signal;
  const assistant=new TodoAssistant(()=>({bridgeUrl:f.request.base,documentRootId:WORK,capabilityToken:CAP}));
  const [choice]=await assistant.catalog('api',signal);
  const png=(await import('node:fs')).readFileSync('test/fixtures/shot-ocr.png','base64');
  const msg={system:'仅提取',prompt:'请识别'};
  const image={...msg,kind:'vision' as const};
  f.peer.respond=(res,c)=>{
    if(c.path==='/v1/models')return send(res,{data:[{id:'relay',input_modalities:['image','text']}]});
    if(Array.isArray(c.body.messages[1].content)){
      res.writeHead(415,{'content-type':'application/json'});
      res.end(JSON.stringify({error:{code:'vision_not_supported'}}));return;
    }
    send(res,completion('relay','{"tasks":[]}'));
  };
  assert.equal((await assistant.screenshotModel(choice,signal)).vision,'yes');
  await assert.rejects(assistant.screenshotTurn(choice,image,png,signal),{code:'VISION_UNSUPPORTED'});
  const result=await assistant.screenshotTurn(choice,{...msg,kind:'ocr',ocrText:'整理文件'},'',signal);
  assert.equal(result,'{"tasks":[]}');
  const sent=f.calls.filter(c=>c.path==='/v1/chat/completions');
  assert.equal(sent.length,2);
  assert.equal(sent[0].body.model,'relay');
  assert.equal(sent[1].body.model,'relay');
  assert.match(sent[1].body.messages[1].content,/整理文件/);
  assert.ok(!JSON.stringify(sent[1].body).includes(png));
  await f.save('服务',f.remote+'/v1',['relay'],'rotated-key',service.id);
  await assert.rejects(assistant.screenshotTurn(choice,image,png,signal),/已变化/);
  assert.equal(f.calls.filter(c=>c.path==='/v1/chat/completions').length,2);
});
