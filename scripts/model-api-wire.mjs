import { lookup } from 'node:dns';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { Readable } from 'node:stream';
import { defaultApiProtocol as defaultProtocol } from './reader-api-identity.mjs';

const googleBase = 'https://generativelanguage.googleapis.com/v1beta/openai';
const openRouterBase = 'https://openrouter.ai/api/v1';
const miniMaxBases = ['https://api.minimax.cn/v1', 'https://api.minimax.io/v1'];
const glmBases = ['https://open.bigmodel.cn/api/paas/v4', 'https://api.z.ai/api/paas/v4'];
const aliPlanHosts = new Set(['coding.dashscope.aliyuncs.com', 'coding-intl.dashscope.aliyuncs.com',
  'token-plan.cn-beijing.maas.aliyuncs.com', 'token-plan.ap-southeast-1.maas.aliyuncs.com']);
const claudeSnapshots = new Map([
  ['claude-haiku-4-5', 'claude-haiku-4-5-20251001'],
  ['claude-sonnet-4-5', 'claude-sonnet-4-5-20250929'],
  ['claude-opus-4-5', 'claude-opus-4-5-20251101'],
]);

export function restrictedModelApiBase(base) {
  const url = new URL(base);
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  return aliPlanHosts.has(host) || ['open.bigmodel.cn', 'api.z.ai'].includes(host) &&
    /^\/api\/(?:coding|anthropic|v1)(?:\/|$)/i.test(url.pathname);
}

const loopback = new BlockList();
loopback.addSubnet('127.0.0.0', 8, 'ipv4');
loopback.addAddress('::1', 'ipv6');
export function loopbackAddress(address) {
  const family = typeof address === 'string' ? isIP(address) : 0;
  return family !== 0 && loopback.check(address, family === 4 ? 'ipv4' : 'ipv6');
}
export function localModelHost(url) {
  const host = url.hostname.replace(/\.$/, '').replace(/^\[|\]$/g, '');
  return host === 'localhost' || loopbackAddress(host);
}

// Pin the actual socket to loopback while preserving the configured Host and TLS name.
// A global environment proxy must never receive local credentials or document text.
function loopbackLookup(hostname, options, done) {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error || !addresses.length || !addresses.every(entry => loopbackAddress(entry.address))) {
      done(error ?? new Error('Model service address must resolve to loopback'));
    } else if (options.all) done(null, addresses);
    else done(null, addresses[0].address, addresses[0].family);
  });
}
export async function fetchModelApi(fetchImpl, input, init) {
  const url = new URL(input);
  if (fetchImpl !== fetch || !localModelHost(url)) return fetchImpl(url.href, { ...init, redirect: 'manual' });
  const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
  const incoming = await new Promise((resolve, reject) => {
    const req = request(url, { method: init.method, agent: false, lookup: loopbackLookup,
      headers: { ...init.headers, 'Accept-Encoding': 'identity' }, signal: init.signal }, resolve);
    req.once('error', reject);
    req.end(init.body);
  });
  const headers = new Headers();
  for (const key of ['content-type', 'content-length']) {
    if (incoming.headers[key] !== undefined) headers.set(key, incoming.headers[key]);
  }
  const noBody = [204, 205, 304].includes(incoming.statusCode);
  if (noBody) incoming.resume();
  return new Response(noBody ? null : Readable.toWeb(incoming), { status: incoming.statusCode, headers });
}

export function modelApiHeaders(protocol = defaultProtocol, token) {
  const headers = { Accept: 'application/json' };
  if (protocol === 'anthropic-messages') {
    headers['anthropic-version'] = '2023-06-01';
    if (token) headers['x-api-key'] = token;
  } else if (protocol === defaultProtocol || protocol === 'openai-responses') {
    if (token) headers.Authorization = 'Bearer ' + token;
  } else throw new Error('Unknown model API protocol');
  return headers;
}
const googleModel = model => model.replace(/^models\/([A-Za-z0-9][A-Za-z0-9_.:-]*)$/, '$1');

export function postModelText(fetchImpl, config, model, system, messages, signal) {
  const { origin, protocol = defaultProtocol, token } = config;
  const headers = { ...modelApiHeaders(protocol, token), 'Content-Type': 'application/json' };
  let suffix, payload;
  if (protocol === 'openai-responses') {
    suffix = '/responses';
    // Workbench retains only final assistant answers. Preserve that phase on the
    // official Responses endpoint when replaying its visible text history.
    const input = origin === 'https://api.openai.com/v1' ? messages.map(message =>
      message.role === 'assistant' ? { ...message, phase: 'final_answer' } : message) : messages;
    payload = { model, stream: false, store: false, max_output_tokens: 8192,
      ...(system.trim() ? { instructions: system } : {}), input };
  } else if (protocol === 'anthropic-messages') {
    suffix = '/messages';
    payload = { model, stream: false, max_tokens: 8192, ...(system.trim() ? { system } : {}), messages };
  } else {
    suffix = '/chat/completions';
    payload = { model: origin === googleBase ? googleModel(model) : model, stream: false,
      messages: system.trim() ? [{ role: 'system', content: system }, ...messages] : messages };
    if (miniMaxBases.includes(origin)) payload.reasoning_split = true;
  }
  if (origin === openRouterBase) payload.provider = { allow_fallbacks: false };
  if (config.reasoningEffort !== undefined) {
    if (!['low','medium','high','xhigh'].includes(config.reasoningEffort) ||
        ![defaultProtocol,'openai-responses'].includes(protocol)) throw new Error('Unsupported reasoning request');
    if (protocol === 'openai-responses') payload.reasoning = {effort: config.reasoningEffort};
    else payload.reasoning_effort = config.reasoningEffort;
  }
  return fetchModelApi(fetchImpl, origin + suffix, { method: 'POST', headers, body: JSON.stringify(payload), signal });
}

function sameModel(config, model, actual, exact) {
  if (model === actual) return true;
  if (exact || typeof actual !== 'string') return false;
  if (config.protocol === 'anthropic-messages') {
    return config.origin === 'https://api.anthropic.com/v1' && claudeSnapshots.get(model) === actual;
  }
  if ((!config.protocol || config.protocol === defaultProtocol) && config.origin === googleBase) {
    return googleModel(model) === googleModel(actual);
  }
  // Preserve the shipped OpenAI alias rule. Only a dated snapshot of this exact
  // model may resolve the caller's alias; a related family or provider cannot.
  return actual.startsWith(model + '-') && /^\d{4}-\d{2}-\d{2}$/.test(actual.slice(model.length + 1));
}

function chatText(reply, config, chat) {
  const choice = Array.isArray(reply.choices) && reply.choices.length === 1 ? reply.choices[0] : null;
  const message = choice?.message;
  const noObject = reply.object === undefined && (chat || glmBases.includes(config.origin));
  const noIndex = choice?.index === undefined && config.origin === openRouterBase;
  if (reply.object !== 'chat.completion' && !noObject || choice?.error != null ||
      choice?.index !== 0 && !noIndex || choice?.finish_reason !== 'stop' ||
      message?.role !== 'assistant' || message.function_call != null || message.audio != null ||
      message.tool_calls != null && !(Array.isArray(message.tool_calls) && !message.tool_calls.length) ||
      !chat && message.refusal != null && message.refusal !== '') return null;
  if (config.origin === 'https://api.mistral.ai/v1' && Array.isArray(message.content)) return textBlocks(message.content, false);
  return chat ? message.content ?? message.refusal : message.content;
}

function responsesText(reply) {
  if (reply.object !== 'response' || reply.status !== 'completed' || reply.incomplete_details != null || !Array.isArray(reply.output)) return null;
  let finalText = null;
  for (const item of reply.output) {
    if (item?.type === 'reasoning' && (item.status == null || item.status === 'completed')) continue;
    if (item?.type !== 'message' || item.role !== 'assistant' || item.status !== 'completed' ||
        !Array.isArray(item.content) || !item.content.length ||
        !item.content.every(part => part?.type === 'output_text' && typeof part.text === 'string')) return null;
    if (finalText !== null) return null;
    if (item.phase === 'commentary') continue;
    if (item.phase != null && item.phase !== 'final_answer') return null;
    finalText = item.content.map(part => part.text).join('');
  }
  return finalText;
}
// Mistral and Anthropic can return thinking alongside text. Unknown blocks may
// request tools or contain a different output modality, so reject the entire reply.
function textBlocks(blocks, allowRedactedThinking) {
  const parts = [];
  for (const block of blocks) {
    if (block?.type === 'thinking' || allowRedactedThinking && block?.type === 'redacted_thinking') continue;
    if (block?.type !== 'text' || typeof block.text !== 'string') return null;
    parts.push(block.text);
  }
  return parts.join('');
}
function anthropicText(reply) {
  if (reply.type !== 'message' || reply.role !== 'assistant' || reply.stop_reason !== 'end_turn' ||
      reply.stop_sequence != null || !Array.isArray(reply.content)) return null;
  return textBlocks(reply.content, true);
}

export function readModelText(reply, config, model, { exact = false, chat = false } = {}) {
  if (!reply || reply.error != null || !sameModel(config, model, reply.model, exact)) return null;
  const protocol = config.protocol ?? defaultProtocol;
  // Google's compatibility endpoint can omit the upstream ID entirely.
  const localId = protocol === defaultProtocol && config.origin === googleBase && !Object.hasOwn(reply, 'id');
  if (!localId && (typeof reply.id !== 'string' || !reply.id.trim())) return null;
  let text;
  if (protocol === 'openai-responses') text = responsesText(reply);
  else if (protocol === 'anthropic-messages') text = anthropicText(reply);
  else if (protocol === defaultProtocol) text = chatText(reply, config, chat);
  else return null;
  return typeof text === 'string' ? { text, id: localId ? null : reply.id } : null;
}
