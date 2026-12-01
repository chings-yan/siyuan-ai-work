import { createHmac } from 'node:crypto';
import { digest, isObject, MapFault, readingGenerationPrompt, taskKey } from './reader-map-a2a-protocol.mjs';

export const apiConnectionId = 'reader-model-api';
const apiAgentId = 'reader-api';
const responseLimit = 524288;
const outputLimit = 131072;
const errors = {
  reader_api_config: [503, '无法读取本机的阅读模型 API 配置。请在阅读 AI 设置中核对服务地址、模型和密钥。'],
  reader_api_auth: [422, '模型 API 拒绝了访问凭证或当前模型的访问权限。'],
  reader_api_rejected: [422, '模型 API 拒绝了本次请求。请核对模型、服务配置和额度。'],
  reader_api_unverified: [409, '模型 API 没有返回可核对的完整文本结果。'],
};
export class ReaderApiFault extends Error {
  constructor(code) {
    const [status, message] = errors[code];
    super(message);
    this.code = code;
    this.status = status;
  }
}

export async function readApiAgent(settings, secrets) {
  if (!settings) return null;
  try {
    const profile = await settings.readProfile();
    if (!profile) return null;
    const { baseUrl, model, apiKey } = profile;
    const name = 'API · ' + new URL(baseUrl).host;
    if (apiKey && secrets.includes(apiKey) || [...secrets, apiKey].some(s => s && (name.includes(s) || model.includes(s)))) {
      throw new ReaderApiFault('reader_api_config');
    }
    const descriptor = { agentId: apiAgentId, connectionId: apiConnectionId, installId: null, profile: model, name };
    return { descriptor, identity: digest(JSON.stringify([apiConnectionId, baseUrl, model])), config: { origin: baseUrl, token: apiKey } };
  } catch {
    throw new ReaderApiFault('reader_api_config');
  }
}

// A model may encode a credential in JSON keys or values, including Unicode escapes.
// Inspect the same decoded strings the Reader will render, without recursing on user data.
export function safeReadingText(text, secrets, requireObject = false) {
  const protectedStrings = secrets.filter(Boolean);
  const containsSecret = value => protectedStrings.some(secret => value.includes(secret));
  if (containsSecret(text)) return false;
  const raw = text.trim();
  const fence = /^```(?:json)?\s*\n([\s\S]*?)\n```$/i.exec(raw);
  let value;
  try { value = JSON.parse(fence ? fence[1] : raw); }
  catch { return !requireObject; }
  if (requireObject && !isObject(value)) return false;
  const remaining = [value];
  while (remaining.length) {
    const entry = remaining.pop();
    if (typeof entry === 'string' && containsSecret(entry)) return false;
    if (entry !== null && typeof entry === 'object') {
      for (const key of Object.keys(entry)) {
        if (containsSecret(key)) return false;
        remaining.push(entry[key]);
      }
    }
  }
  return true;
}

function completeText(reply, model, secrets) {
  const choice = Array.isArray(reply?.choices) && reply.choices.length === 1 ? reply.choices[0] : null;
  const message = choice?.message;
  // An API can resolve a configured model alias to a dated snapshot of that model.
  const matchesModel = reply?.model === model || typeof reply?.model === 'string' && reply.model.startsWith(model + '-') &&
    /^\d{4}-\d{2}-\d{2}$/.test(reply.model.slice(model.length + 1));
  if (reply?.object !== 'chat.completion' || !taskKey(reply.id) || !matchesModel || choice?.index !== 0 || choice.finish_reason !== 'stop' ||
      message?.role !== 'assistant' || message.function_call != null || message.audio != null || message.refusal != null && message.refusal !== '' ||
      message.tool_calls != null && !(Array.isArray(message.tool_calls) && message.tool_calls.length === 0) ||
      typeof message.content !== 'string' || !message.content.trim() || !message.content.isWellFormed() || Buffer.byteLength(message.content) > outputLimit ||
      secrets.some(secret => secret && reply.id.includes(secret)) || !safeReadingText(message.content, secrets, true)) throw new ReaderApiFault('reader_api_unverified');
  return { state: 'complete', taskId: reply.id, generatedAt: new Date().toISOString(), output: message.content };
}

async function completion(fetchImpl, agent, body, timeoutMs, secrets) {
  const { instructions, material } = readingGenerationPrompt(body);
  const model = agent.descriptor.profile;
  const token = agent.config.token;
  const headers = { Accept: 'application/json', 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const payload = { model, stream: false, messages: [{ role: 'system', content: instructions }, { role: 'user', content: material }] };
  let response;
  try {
    response = await fetchImpl(agent.config.origin + '/chat/completions', {
      method: 'POST', headers, body: JSON.stringify(payload), redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 401 || response.status === 403) throw new ReaderApiFault('reader_api_auth');
    if ([400, 402, 404, 405, 413, 415, 422, 429].includes(response.status)) throw new ReaderApiFault('reader_api_rejected');
    // The server may already have accepted the POST. Chat Completions offers no universal lookup for a lost reply.
    if (response.status !== 200) return null;
    if (!response.body || Number(response.headers.get('content-length')) > responseLimit ||
        !/^application\/(?:json|[a-z0-9.+-]+\+json)(?:\s*;|$)/i.test(response.headers.get('content-type') || '')) throw new ReaderApiFault('reader_api_unverified');
    const chunks = [];
    let bytes = 0;
    for await (const part of response.body) {
      bytes += part.byteLength;
      if (bytes > responseLimit) throw new ReaderApiFault('reader_api_unverified');
      chunks.push(Buffer.from(part));
    }
    let value;
    try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); }
    catch { throw new ReaderApiFault('reader_api_unverified'); }
    return completeText(value, model, secrets);
  } catch (error) {
    if (error instanceof ReaderApiFault) return { state: 'error', code: error.code };
    return null;
  } finally {
    if (response?.body && !response.bodyUsed) await response.body.cancel().catch(() => {});
  }
}

function signature(record, intent, capability) {
  const fields = record.state === 'complete' ? [record.taskId, record.generatedAt, digest(record.output)] : [record.code];
  return createHmac('sha256', capability).update(JSON.stringify(['reader-api-result', intent.binding, record.state, ...fields])).digest('hex');
}

function verified(record, intent, capability, pending) {
  if (!record) return pending;
  if (!isObject(record) || (record.state === 'error' ? !['reader_api_auth', 'reader_api_rejected', 'reader_api_unverified'].includes(record.code) :
      record.state !== 'complete' || !taskKey(record.taskId) || typeof record.output !== 'string' || Buffer.byteLength(record.output) > outputLimit ||
      typeof record.generatedAt !== 'string' || !Number.isFinite(Date.parse(record.generatedAt))) || record.signature !== signature(record, intent, capability)) {
    throw new MapFault('reader_map_storage');
  }
  if (record.state === 'error') throw new ReaderApiFault(record.code);
  return { ...pending, state: 'complete', taskId: record.taskId, generatedAt: record.generatedAt, output: record.output };
}

export async function readApiResult(files, intent, capability, pending, secrets) {
  const result = verified(await files.read('api-result'), intent, capability, pending);
  if (result.state === 'complete' && (!safeReadingText(result.output, secrets, true) ||
      secrets.some(secret => secret && result.taskId.includes(secret)))) throw new ReaderApiFault('reader_api_unverified');
  return result;
}

export async function sendApiCompletion({ files, intent, capability, pending, fetchImpl, agent, body, timeoutMs, secrets }) {
  const result = await completion(fetchImpl, agent, body, timeoutMs, secrets);
  if (!result) return pending;
  const record = { ...result, signature: signature(result, intent, capability) };
  const { value } = await files.publish('api-result', record);
  if (value.signature !== record.signature) throw new MapFault('reader_map_storage');
  return verified(value, intent, capability, pending);
}
