import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import http, { createServer, type IncomingHttpHeaders, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
// @ts-expect-error The Bridge exposes native Node handlers.
import { createModelChatRoutes } from '../scripts/chat-model-routes.mjs';
// @ts-expect-error The Reader exposes native Node handlers.
import { createReaderRunRoutes } from '../scripts/reader-map-a2a.mjs';
// @ts-expect-error Native Node transport shared with model discovery.
import { localModelHost, loopbackAddress } from '../scripts/model-api-wire.mjs';
import { CAP, WORK, SOURCE, hash, listen, close, send } from './helpers/reader-a2a-fixture.ts';

const key = 'synthetic-key-for-this-model-only', answer = '最终文本。';
const title = '短章', article = '古道穿过山谷。', notes = '关于山谷的笔记。';
const generated = '{"title":"短章","answer":"山谷","sources":["P1"]}';
const system = '依据本轮内容回答。';
const history = [{ role: 'user', content: '第一问' }, { role: 'assistant', content: '第一答' }, { role: 'user', content: '第二问' }];
const catalogHeaders = { Accept: 'application/vnd.hermes-workbench.reader-model-providers+json' };
type Protocol = 'openai-chat' | 'openai-responses' | 'anthropic-messages';
type Call = { path: string; headers: IncomingHttpHeaders; body: any; method: string };
function responseMessage(text: string, phase?: string) {
  return { type: 'message', id: 'msg_fixture', status: 'completed', role: 'assistant', ...(phase ? { phase } : {}),
    content: [{ type: 'output_text', text, annotations: [] }] };
}
function completion(protocol: Protocol, model: string, text: string): any {
  if (protocol === 'openai-responses') {
    return { id: 'resp_fixture', object: 'response', status: 'completed', error: null, incomplete_details: null, model,
      output: [{ type: 'reasoning', id: 'rs_fixture', summary: [] }, responseMessage('处理中。', 'commentary'), responseMessage(text, 'final_answer')] };
  }
  if (protocol === 'anthropic-messages') {
    return { id: 'msg_fixture', type: 'message', role: 'assistant', stop_reason: 'end_turn', stop_sequence: null, model,
      content: [{ type: 'thinking', thinking: 'internal reasoning', signature: 'synthetic' },
        { type: 'redacted_thinking', data: 'synthetic-opaque-reasoning' }, { type: 'text', text }] };
  }
  return { id: 'chatcmpl_fixture', object: 'chat.completion', model,
    choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: text } }] };
}
async function fixture(t: TestContext, protocol: Protocol, model = 'selected-model', remoteOrigin?: string) {
  const directory = await mkdtemp(join(tmpdir(), 'reader-direct-wire-'));
  const calls: Call[] = [], destinations: string[] = [];
  const peer = { reply: (res: ServerResponse, call: Call) => send(res, completion(protocol, call.body.model, answer)) };
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const part of req) chunks.push(Buffer.from(part));
    const body = JSON.parse(Buffer.concat(chunks).toString());
    const call = { path: req.url!, method: req.method!, headers: req.headers, body };
    calls.push(call);
    peer.reply(res, call);
  });
  const upstream = await listen(server);
  const profile = { id: 'b7af2648-4337-4dcb-9518-f1d571b426bf', name: '选择的服务', protocol, models: [model],
    baseUrl: remoteOrigin ?? upstream.replace('127.0.0.1', 'localhost') + '/v1', apiKey: key };
  const apiSettings = { readProfiles: async () => [profile] };
  // Route public vendor examples exclusively to this HTTP fixture. The default exercises the real loopback transport.
  const fetchImpl = remoteOrigin ? (input: string | URL, init: RequestInit) => {
    const url = new URL(input);
    destinations.push(url.href);
    return fetch(upstream + url.pathname, init);
  } : fetch;
  const chat = createModelChatRoutes({ apiSettings, capability: CAP, fetchImpl, timeoutMs: 2_000 });
  // Let the production store create and protect its own directory, including Windows ACLs.
  const reader = createReaderRunRoutes({ directory: join(directory, 'runs'), apiSettings, capability: CAP, env: {}, fetchImpl, apiTimeoutMs: 2_000 });
  const bridge = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://localhost');
    const result = (status: number, value: unknown) => send(res, value, status);
    if (url.pathname.startsWith('/model-chat/')) await chat(req, res, url.pathname, result);
    else await reader(req, url, WORK, result);
  });
  const base = await listen(bridge);
  t.after(async () => { await close(bridge); await close(server); await rm(directory, { recursive: true, force: true }); });
  const call = async (path: string, body?: object) => {
    const response = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { ...catalogHeaders, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    return await response.json() as any;
  };
  const chatChoices = async () => (await call('/model-chat/catalog')).data;
  const readerChoices = async () => (await call('/reader/map-agents')).data.agents;
  const ask = (target: any) => call('/model-chat/turn', { target, system, messages: history });
  const ids = (agent: any) => ({ agentIdentity: agent.identity, agentId: agent.agentId, connectionId: agent.connectionId,
    operationId: randomUUID(), sourceId: SOURCE, sourceDigest: hash(article) });
  return { profile, calls, destinations, base, upstream, call, chatChoices, readerChoices, ask, ids, peer };
}

for (const protocol of ['openai-responses', 'anthropic-messages'] as const) {
  const responses = protocol === 'openai-responses';
  test(protocol + ' sends native stateless chat history and returns the final public text', async t => {
    const f = await fixture(t, protocol);
    const [target] = (await f.chatChoices()).choices;
    assert.equal(target.kind, 'api');
    assert.deepEqual(await f.ask(target), { data: { text: answer } });
    const [sent] = f.calls;
    assert.equal(sent.method, 'POST');
    assert.equal(sent.path, responses ? '/v1/responses' : '/v1/messages');
    assert.equal(sent.headers.authorization, responses ? 'Bearer ' + key : undefined);
    assert.equal(sent.headers['x-api-key'], responses ? undefined : key);
    assert.equal(sent.headers['anthropic-version'], responses ? undefined : '2023-06-01');
    assert.equal(sent.headers['x-siyuan-collab-token'], undefined);
    const payload = sent.body;
    assert.equal(payload.model, target.model);
    assert.equal(payload.stream, false);
    assert.equal(responses ? payload.instructions : payload.system, system);
    assert.deepEqual(responses ? payload.input.map(({ role, content }: any) => ({ role, content })) : payload.messages, history);
    const limit = responses ? payload.max_output_tokens : payload.max_tokens;
    assert.ok(Number.isSafeInteger(limit) && limit > 0 && limit <= 16384);
    assert.equal(payload.tools, undefined);
    assert.equal(payload.previous_response_id, undefined);
    assert.equal(payload.conversation, undefined);
    if (responses) assert.equal(payload.store, false);
    assert.equal(f.calls.length, 1);
  });
  test(protocol + ' map and review receipts retain passage IDs, notes and selected model with one POST each', async t => {
    const f = await fixture(t, protocol);
    const [agent] = await f.readerChoices();
    f.peer.reply = (res, sent) => send(res, completion(protocol, sent.body.model, generated));
    for (const review of [false, true]) {
      const path = review ? '/reader/review-runs' : '/reader/map-runs';
      const ids = { ...f.ids(agent), ...(review ? { reviewVersion: 5, notesDigest: hash(notes) } : { qualityVersion: 2, focusDigest: hash('') }) };
      const body = { ...ids, sourceTitle: title, text: article, ...(review ? { notesText: notes } : { focus: '' }) };
      const result = await f.call(path, body);
      assert.equal(result.data?.state, 'complete');
      assert.equal(result.data.output, generated);
      assert.equal(result.data.taskId, responses ? 'resp_fixture' : 'msg_fixture');
      assert.equal(result.data.agent.profile, agent.profile);
      assert.deepEqual(await f.call(path + '/inspect', ids), result);
      assert.deepEqual(await f.call(path, body), result);
      const sent = f.calls.at(-1)!;
      assert.equal(sent.path, responses ? '/v1/responses' : '/v1/messages');
      assert.equal(sent.headers.authorization, responses ? 'Bearer ' + key : undefined);
      assert.equal(sent.headers['x-api-key'], responses ? undefined : key);
      const instructions = responses ? sent.body.instructions : sent.body.system;
      assert.ok(typeof instructions === 'string' && !instructions.includes(article) && !instructions.includes(notes));
      const messages = responses ? sent.body.input : sent.body.messages;
      assert.deepEqual(messages.map((message: any) => message.role), ['user']);
      const material = JSON.parse(messages[0].content);
      assert.equal(material.title, title);
      assert.deepEqual(material.passages, [{ id: 'P1', text: article }]);
      assert.deepEqual(material.notes, review ? [{ id: 'N1', text: notes }] : undefined);
      assert.ok(!JSON.stringify(sent.body).includes(CAP) && !JSON.stringify(sent.body).includes(key));
      if (responses) assert.equal(sent.body.store, false);
    }
    assert.equal(f.calls.length, 2);
  });
  test(protocol + ' rejects partial, tool, mismatched, refusal and secret-bearing results without another request', async t => {
    const f = await fixture(t, protocol);
    const [target] = (await f.chatChoices()).choices, [agent] = await f.readerChoices();
    const mutations: ((reply: any) => void)[] = [
      reply => { reply.model = 'another-selected-model'; },
      reply => { reply.error = { message: key }; },
      ...(responses ? [
        (reply: any) => { reply.status = 'incomplete'; },
        (reply: any) => { reply.incomplete_details = { reason: 'max_output_tokens' }; },
        (reply: any) => { reply.output.at(-1).status = 'incomplete'; },
        (reply: any) => { reply.output.push({ type: 'function_call', name: 'tool', arguments: '{}' }); },
        (reply: any) => { reply.output.at(-1).content = [{ type: 'refusal', refusal: 'refused' }]; },
        (reply: any) => { reply.output.pop(); },
        (reply: any) => { reply.output = []; reply.output_text = generated; },
      ] : [
        (reply: any) => { reply.stop_reason = 'max_tokens'; },
        (reply: any) => { reply.stop_reason = 'tool_use'; },
        (reply: any) => { reply.stop_reason = 'refusal'; },
        (reply: any) => { reply.content.push({ type: 'tool_use', name: 'tool', input: {} }); },
        (reply: any) => { reply.content = [{ type: 'thinking', thinking: generated }]; },
      ]),
    ];
    for (const change of [...mutations, null]) {
      f.peer.reply = (res, sent) => {
        const reply = completion(protocol, sent.body.model, change ? generated : JSON.stringify({ answer: key }));
        change?.(reply);
        send(res, reply);
      };
      assert.equal((await f.ask(target)).error?.code, 'model_chat_incomplete');
      const ids = f.ids(agent), body = { ...ids, sourceTitle: title, text: article };
      const rejected = await f.call('/reader/map-runs', body);
      assert.equal(rejected.error?.code, 'reader_api_unverified');
      assert.ok(!JSON.stringify(rejected).includes(key));
      assert.deepEqual(await f.call('/reader/map-runs', body), rejected);
    }
    assert.equal(f.calls.length, 2 * (mutations.length + 1));
  });
}

test('a global HTTP proxy cannot see native Reader material, an Anthropic HTTP key or a Responses bearer', async t => {
  const install = (http as typeof http & { setGlobalProxyFromEnv?: (env: Record<string, string>) => () => void }).setGlobalProxyFromEnv;
  if (!install) { t.skip('Node lacks the global HTTP proxy switch'); return; }
  for (const protocol of ['anthropic-messages', 'openai-responses'] as const) {
    const f = await fixture(t, protocol);
    const [agent] = await f.readerChoices();
    f.peer.reply = (res, sent) => send(res, completion(protocol, sent.body.model, generated));
    let proxied = 0;
    const proxy = createServer((_req, res) => { proxied++; send(res, {}, 403); });
    proxy.on('connect', (_req, socket) => { proxied++; socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n'); });
    const proxyUrl = await listen(proxy);
    t.after(() => close(proxy));
    const restore = install({ HTTP_PROXY: proxyUrl, HTTPS_PROXY: proxyUrl, NO_PROXY: new URL(f.base).host });
    try {
      assert.equal((await f.call('/reader/map-runs', { ...f.ids(agent), sourceTitle: title, text: article })).data?.state, 'complete');
      assert.equal(proxied, 0);
      assert.equal(f.calls[0].headers.host, new URL(f.profile.baseUrl).host);
    } finally { restore(); }
  }
});

test('Google Gemini canonical resource names and optional completion IDs are confined to its official OpenAI endpoint', async t => {
  const model = 'models/gemini-3.6-flash';
  const f = await fixture(t, 'openai-chat', model, 'https://generativelanguage.googleapis.com/v1beta/openai');
  const [target] = (await f.chatChoices()).choices, [agent] = await f.readerChoices();
  f.peer.reply = res => {
    const record = completion('openai-chat', 'gemini-3.6-flash', generated);
    delete record.id;
    send(res, record);
  };
  assert.deepEqual(await f.ask(target), { data: { text: generated } });
  const ids = f.ids(agent), body = { ...ids, text: article, sourceTitle: title };
  const result = await f.call('/reader/map-runs', body);
  assert.equal(result.data?.output, generated);
  assert.match(result.data.taskId, /^local-[a-f0-9-]+$/);
  assert.deepEqual(await f.call('/reader/map-runs/inspect', ids), result);
  assert.deepEqual(await f.call('/reader/map-runs', body), result);
  assert.deepEqual(f.calls.map(c => [c.path, c.body.model]), Array(2).fill(['/v1beta/openai/chat/completions', 'gemini-3.6-flash']));
  for (const wrong of ['gemini-3.6-pro', 'models/gemini-3.5-flash', 'wrong/gemini-3.6-flash']) {
    f.peer.reply = res => send(res, completion('openai-chat', wrong, generated));
    assert.equal((await f.ask(target)).error.code, 'model_chat_incomplete');
  }
  const custom = await fixture(t, 'openai-chat', model, 'https://generativelanguage.googleapis.com.example/v1beta/openai');
  const [other] = (await custom.chatChoices()).choices;
  custom.peer.reply = (res, call) => {
    const reply = completion('openai-chat', call.body.model, generated);
    delete reply.id;
    send(res, reply);
  };
  assert.equal((await custom.ask(other)).error.code, 'model_chat_incomplete');
  assert.equal(custom.calls[0].body.model, model);
});

test('documented standard GLM and OpenRouter metadata differences work in Reader and chat with an exact selected model', async t => {
  for (const [base, model, omitted] of [
    ['https://open.bigmodel.cn/api/paas/v4', 'glm-5.2', 'object'],
    ['https://api.z.ai/api/paas/v4', 'glm-5.2', 'object'],
    ['https://openrouter.ai/api/v1', 'google/gemma-4-31b-it:free', 'index'],
  ]) {
    const f = await fixture(t, 'openai-chat', model, base);
    const [target] = (await f.chatChoices()).choices, [agent] = await f.readerChoices();
    f.peer.reply = res => {
      const record = completion('openai-chat', model, generated);
      if (omitted === 'object') delete record.object;
      else { delete record.choices[0].index; record.choices[0].native_finish_reason = 'stop'; }
      send(res, record);
    };
    assert.deepEqual(await f.ask(target), { data: { text: generated } });
    assert.equal((await f.call('/reader/map-runs', { ...f.ids(agent), text: article, sourceTitle: title })).data?.output, generated);
    f.peer.reply = res => {
      const record = completion('openai-chat', model, generated);
      record.choices[0].error = { message: key };
      send(res, record);
    };
    assert.equal((await f.ask(target)).error?.code, 'model_chat_incomplete');
    assert.equal((await f.call('/reader/map-runs', { ...f.ids(agent), text: article, sourceTitle: title })).error?.code, 'reader_api_unverified');
  }
});

test('Claude’s 4.5 convenience alias accepts its documented dated ID and rejects unrelated or invented snapshots', async t => {
  const f = await fixture(t, 'anthropic-messages', 'claude-haiku-4-5', 'https://api.anthropic.com/v1');
  const [target] = (await f.chatChoices()).choices;
  f.peer.reply = res => send(res, completion('anthropic-messages', 'claude-haiku-4-5-20251001', answer));
  assert.deepEqual(await f.ask(target), { data: { text: answer } });
  for (const wrong of ['claude-haiku-4-5-20251101', 'claude-sonnet-4-5-20250929', 'claude-haiku-4-6']) {
    f.peer.reply = res => send(res, completion('anthropic-messages', wrong, answer));
    assert.equal((await f.ask(target)).error?.code, 'model_chat_incomplete');
  }
});

test('only explicitly selected Chat Completions is classified as an OpenClaw gateway', async t => {
  const f = await fixture(t, 'anthropic-messages', 'openclaw/default');
  const [target] = (await f.chatChoices()).choices;
  assert.equal(target.kind, 'api');
  assert.deepEqual(await f.ask(target), { data: { text: answer } });
  assert.equal(f.calls[0].path, '/v1/messages');
});

test('dedicated coding-plan endpoints stay out of direct chat and Reader catalogs across protocols', async t => {
  for (const [protocol, base] of [
    ['anthropic-messages', 'https://open.bigmodel.cn/api/anthropic/v1'],
    ['openai-responses', 'https://api.z.ai./api/v1'],
    ['openai-chat', 'https://coding.dashscope.aliyuncs.com/v1'],
    ['anthropic-messages', 'https://coding-intl.dashscope.aliyuncs.com/apps/anthropic/v1'],
    ['openai-chat', 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1'],
    ['openai-responses', 'https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1'],
  ] as const) {
    const f = await fixture(t, protocol, 'account-model', base);
    assert.deepEqual((await f.chatChoices()).choices, []);
    assert.deepEqual(await f.readerChoices(), []);
    assert.equal(f.destinations.length, 0);
  }
});

test('OpenRouter disables backup providers for the selected model in each supported protocol', async t => {
  for (const protocol of ['openai-chat', 'openai-responses', 'anthropic-messages'] as const) {
    const model = 'anthropic/claude-haiku-4.5';
    const f = await fixture(t, protocol, model, 'https://openrouter.ai/api/v1');
    f.peer.reply = (res, call) => send(res, completion(protocol, call.body.model, answer));
    const [target] = (await f.chatChoices()).choices;
    assert.deepEqual(await f.ask(target), { data: { text: answer } });
    assert.deepEqual(f.calls[0].body.provider, { allow_fallbacks: false });
    assert.equal(f.calls[0].body.model, model);
    assert.equal(f.calls[0].body.models, undefined);
  }
});

test('MiniMax separates reasoning and Mistral text chunks preserve only the final text across chat and Reader', async t => {
  for (const [base, model] of [
    ['https://api.minimax.io/v1', 'MiniMax-M3.1-Flash'], ['https://api.minimax.cn/v1', 'MiniMax-M3'],
    ['https://api.mistral.ai/v1', 'mistral-large-4-0'],
  ]) {
    const f = await fixture(t, 'openai-chat', model, base);
    const [target] = (await f.chatChoices()).choices, [agent] = await f.readerChoices();
    f.peer.reply = (res, call) => {
      const result = completion('openai-chat', model, generated);
      const message = result.choices[0].message;
      if (base.includes('minimax')) {
        if (call.body.reasoning_split) message.reasoning_content = 'intermediate reasoning';
        else message.content = '<think>intermediate reasoning</think>' + generated;
      } else {
        message.content = [{ type: 'thinking', thinking: [{ type: 'text', text: 'intermediate reasoning' }] },
          { type: 'text', text: generated.slice(0, 8) }, { type: 'text', text: generated.slice(8) }];
      }
      send(res, result);
    };
    assert.deepEqual(await f.ask(target), { data: { text: generated } });
    const result = await f.call('/reader/map-runs', { ...f.ids(agent), sourceTitle: title, text: article });
    assert.equal(result.data?.output, generated);
    assert.equal(f.calls.length, 2);
  }
});

test('standard DeepSeek and local Ollama use the complete selected model ID, including Ollama tags', async t => {
  for (const [origin, model] of [['https://api.deepseek.com', 'deepseek-flash'], [undefined, 'qwen3:8b']] as const) {
    const f = await fixture(t, 'openai-chat', model, origin);
    const [target] = (await f.chatChoices()).choices, [agent] = await f.readerChoices();
    f.peer.reply = (_res, call) => {
      const result = completion('openai-chat', model, generated);
      result.choices[0].message.reasoning_content = 'internal draft';
      send(_res, result);
    };
    assert.deepEqual(await f.ask(target), { data: { text: generated } });
    assert.equal((await f.call('/reader/map-runs', { ...f.ids(agent), sourceTitle: title, text: article })).data?.output, generated);
    assert.deepEqual(f.calls.map(c => c.body.model), [model, model]);
    assert.equal(f.calls[0].path, origin ? '/chat/completions' : '/v1/chat/completions');
  }
});

test('changing only the wire protocol retires chat history and reader receipts before any new request', async t => {
  const f = await fixture(t, 'openai-responses');
  const [target] = (await f.chatChoices()).choices, [agent] = await f.readerChoices();
  f.peer.reply = (res, call) => send(res, completion('openai-responses', call.body.model, generated));
  const ids = f.ids(agent), body = { ...ids, text: article, sourceTitle: title };
  const original = await f.call('/reader/map-runs', body);
  assert.equal(original.data?.output, generated);
  f.profile.protocol = 'anthropic-messages';
  assert.equal((await f.ask(target)).error?.code, 'model_chat_target');
  assert.equal((await f.call('/reader/map-runs/inspect', ids)).error?.code, 'reader_api_target_unavailable');
  assert.equal((await f.call('/reader/map-runs', body)).error?.code, 'reader_api_target_unavailable');
  f.profile.protocol = 'openai-responses';
  assert.deepEqual(await f.call('/reader/map-runs/inspect', ids), original);
  assert.equal(f.calls.length, 1);
});

test('a previously addressable dedicated plan target cannot make a new Reader request', async t => {
  const f = await fixture(t, 'openai-chat', 'glm-reader', 'https://api.z.ai/api/coding/paas/v4');
  const identity = hash(JSON.stringify(['reader-model-api', f.profile.id, f.profile.baseUrl, 'glm-reader']));
  const ids = f.ids({ identity, agentId: 'reader-api-' + identity.slice(0, 32), connectionId: 'reader-model-api' });
  const result = await f.call('/reader/map-runs', { ...ids, sourceTitle: title, text: article });
  assert.equal(result.error?.code, 'reader_api_rejected');
  assert.equal(f.destinations.length, 0);
  assert.equal(f.calls.length, 0);
});

test('native Messages and Responses never follow an upstream redirect with credentials or retry a denied request', async t => {
  for (const protocol of ['anthropic-messages', 'openai-responses'] as const) {
    const f = await fixture(t, protocol);
    const [target] = (await f.chatChoices()).choices, [agent] = await f.readerChoices();
    let forwarded = 0;
    const elsewhere = createServer((_req, res) => { forwarded++; send(res, {}); });
    const location = await listen(elsewhere);
    t.after(() => close(elsewhere));
    f.peer.reply = res => { res.writeHead(307, { Location: location }); res.end(); };
    assert.equal((await f.ask(target)).error?.code, 'model_chat_unavailable');
    const ids = f.ids(agent), body = { ...ids, sourceTitle: title, text: article };
    const uncertain = await f.call('/reader/map-runs', body);
    assert.equal(uncertain.data?.state, 'pending');
    assert.deepEqual(await f.call('/reader/map-runs', body), uncertain);
    f.peer.reply = res => send(res, { error: { message: key } }, 403);
    assert.equal((await f.ask(target)).error?.code, 'model_chat_auth');
    const denied = { ...f.ids(agent), sourceTitle: title, text: article };
    assert.equal((await f.call('/reader/map-runs', denied)).error?.code, 'reader_api_auth');
    assert.equal((await f.call('/reader/map-runs', denied)).error?.code, 'reader_api_auth');
    assert.equal(f.calls.length, 4);
    assert.equal(forwarded, 0);
  }
});

test('canonical IPv4-mapped IPv6 loopback destinations stay on the local transport', () => {
  assert.equal(localModelHost(new URL('https://[::ffff:127.0.0.1]/v1')), true);
  assert.equal(loopbackAddress('::ffff:7f23:102'), true);
  for (const host of ['[::ffff:8.8.8.8]', '127.0.0.1.example', 'localhost.example']) {
    assert.equal(localModelHost(new URL('https://' + host + '/v1')), false);
  }
});

test('official OpenAI Responses replays the stored assistant answer with its final phase', async t => {
  const f = await fixture(t, 'openai-responses', 'gpt-5.5', 'https://api.openai.com/v1');
  const [target] = (await f.chatChoices()).choices;
  assert.deepEqual(await f.ask(target), { data: { text: answer } });
  assert.deepEqual(f.calls[0].body.input, [history[0], { ...history[1], phase: 'final_answer' }, history[2]]);
});
