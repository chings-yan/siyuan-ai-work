import { createHmac } from 'node:crypto';
import { digest, isObject, MapFault, readingGenerationPrompt, taskKey } from './reader-map-a2a-protocol.mjs';
import { apiConnectionId, apiModelTarget, defaultApiProtocol } from './reader-api-identity.mjs';
import { postModelText, readModelText, restrictedModelApiBase } from './model-api-wire.mjs';
import { codexConnection, codexFailures, ReaderCodexFault } from './reader-codex.mjs';
import {readerReasoningChoices} from './reader-reasoning.mjs';

const responseLimit = 524288;
const outputLimit = 131072;
const errors = {
  reader_api_config: [503, '无法读取本机的阅读模型 API 配置。请在阅读 AI 设置中核对服务地址、模型和密钥。'],
  reader_api_target_unavailable: [409, '所选 API 服务或模型已经更改或移除，请在阅读模型设置中核对。'],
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

const hermesErrors = {
  reader_hermes_auth: [422, 'Hermes 拒绝了当前授权，请检查该服务的连接后重新生成。'],
  reader_hermes_rejected: [422, 'Hermes 拒绝了本次请求，请核对所选模型及服务配置。'],
  reader_hermes_unverified: [409, 'Hermes 没有返回可核对的完整阅读结果。'],
  reader_hermes_unsupported: [422, '此 Hermes 服务不支持阅读所需的独立模型调用。'],
  reader_hermes_unavailable: [503, '无法连接已选的 Hermes 生成服务，请检查连接并刷新可用模型。'],
};
export class ReaderHermesFault extends Error {
  constructor(code) {
    const [status, message] = hermesErrors[code];
    super(message);
    this.code = code;
    this.status = status;
  }
}

function apiAgent(profile, model) {
  const { agentId, identity } = apiModelTarget(profile, model);
  const descriptor = { agentId, connectionId: apiConnectionId, installId: null, profile: model, name: profile.name };
  const config = { origin: profile.baseUrl, token: profile.apiKey };
  if (profile.protocol !== undefined && profile.protocol !== defaultApiProtocol) config.protocol = profile.protocol;
  return { descriptor, identity, config, ...(profile.billing ? { billing: profile.billing } : {}) };
}

async function protectedProfiles(settings, privateCredentials) {
  try {
    const profiles = settings ? await settings.readProfiles() : [];
    const secrets = [...new Set([...privateCredentials, ...profiles.map(p => p.apiKey)].filter(Boolean))];
    for (const profile of profiles) {
      if (profile.apiKey && privateCredentials.includes(profile.apiKey) ||
          [profile.baseUrl, profile.name, ...profile.models].some(field => secrets.some(secret => field.includes(secret)))) {
        throw new ReaderApiFault('reader_api_config');
      }
    }
    return { profiles, secrets };
  } catch {
    throw new ReaderApiFault('reader_api_config');
  }
}

// Redact saved credentials on Codex reads without constructing API agents
// or the reasoning variants for every provider and model on each section.
export async function readApiSecrets(settings, privateCredentials) {
  return (await protectedProfiles(settings,privateCredentials)).secrets;
}

export async function readApiCatalog(settings, privateCredentials, withReasoning = false) {
  try {
    const { profiles, secrets } = await protectedProfiles(settings,privateCredentials);
    const agents = [];
    for (const profile of profiles) {
      for (const model of profile.models) {
        const base=apiAgent(profile,model);
        agents.push(...(withReasoning?readerReasoningChoices(base):[base]));
      }
    }
    return { profiles, agents, secrets };
  } catch {
    throw new ReaderApiFault('reader_api_config');
  }
}

export function apiCatalogChoices(catalog, allProviders, withReasoning = false) {
  const choices = catalog.agents.filter(agent => !restrictedModelApiBase(agent.config.origin) &&
    (withReasoning || !agent.reasoning) &&
    (allProviders || agent.descriptor.agentId === 'reader-api'));
  return choices.map(({ descriptor, identity, config, reasoning }) => {
    const name = allProviders ? descriptor.name : 'API · ' + new URL(config.origin).host;
    if (catalog.secrets.some(secret => name.includes(secret))) throw new ReaderApiFault('reader_api_config');
    return { ...descriptor, name, identity, ...(reasoning?{reasoning}:{}) };
  });
}

export function selectApiAgent(catalog, body, intent) {
  const matches = agent => agent.descriptor.agentId === body.agentId && agent.identity === body.agentIdentity;
  const active = catalog.agents.find(matches);
  if (active) return active;
  // A retired model may still have a locally signed result. Only an existing intent
  // can use this path; the caller also verifies its original credential binding.
  if (intent?.connectionId === apiConnectionId && intent.agentId === body.agentId && intent.agentIdentity === body.agentIdentity &&
      typeof intent.profile === 'string' && !catalog.secrets.some(secret => intent.profile.includes(secret))) {
    for (const profile of catalog.profiles) {
      // Explicit effort IDs no longer carry the legacy 'reader-api' spelling.
      // Reconstruct both historical identity domains; only the exact signed
      // intent identity can match, and the caller still verifies credentials.
      const originals = [{...profile, legacyModel: undefined},
        ...(profile.id === 'legacy' ? [{...profile, legacyModel: intent.profile}] : [])];
      const candidate = originals.flatMap(original=>readerReasoningChoices(apiAgent(original, intent.profile))).find(matches);
      if (candidate) return candidate;
    }
  }
  throw new ReaderApiFault('reader_api_target_unavailable');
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

function completeText(reply, config, model, secrets, exact, operationId) {
  const answer = readModelText(reply, config, model, { exact });
  if (!answer || !answer.text.trim() || !answer.text.isWellFormed() || Buffer.byteLength(answer.text) > outputLimit ||
      !safeReadingText(answer.text, secrets, true)) throw new ReaderApiFault('reader_api_unverified');
  // If Google omitted its optional ID, this names the signed local receipt for this
  // operation. We never use it to look up a remote job or submit a second request.
  const taskId = answer.id ?? (taskKey(operationId) ? 'local-' + digest(operationId) : null);
  if (!taskKey(taskId) || secrets.some(secret => secret && taskId.includes(secret))) throw new ReaderApiFault('reader_api_unverified');
  return { state: 'complete', taskId, generatedAt: new Date().toISOString(), output: answer.text };
}

export async function readModelJson(response, limit = responseLimit) {
  if (!response.body || Number(response.headers.get('content-length')) > limit ||
      !/^application\/(?:json|[a-z0-9.+-]+\+json)(?:\s*;|$)/i.test(response.headers.get('content-type') || '')) throw new ReaderApiFault('reader_api_unverified');
  const chunks = [];
  let bytes = 0;
  for await (const part of response.body) {
    bytes += part.byteLength;
    if (bytes > limit) throw new ReaderApiFault('reader_api_unverified');
    chunks.push(Buffer.from(part));
  }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); }
  catch { throw new ReaderApiFault('reader_api_unverified'); }
}

export async function requestModelCompletion(fetchImpl, agent, body, timeoutMs, secrets) {
  const { instructions, material } = readingGenerationPrompt(body);
  const studio = agent.descriptor.connectionId === 'reader-hermes';
  const model = studio ? agent.model : agent.descriptor.profile;
  // Existing signed receipts for a retired route can still be inspected locally.
  if (!studio && restrictedModelApiBase(agent.config.origin)) return { state: 'error', code: 'reader_api_rejected' };
  let response;
  try {
    response = await postModelText(fetchImpl, agent.config, model, instructions, [{ role: 'user', content: material }], AbortSignal.timeout(timeoutMs));
    if (response.redirected) return null;
    if (response.status === 401 || response.status === 403) throw new ReaderApiFault('reader_api_auth');
    if (studio && [405, 501].includes(response.status)) return { state: 'error', code: 'reader_hermes_unsupported' };
    if ([400, 402, 404, 405, 413, 415, 422, 429].includes(response.status)) throw new ReaderApiFault('reader_api_rejected');
    // The server may have accepted the POST. Lost direct-API replies are never resubmitted.
    if (response.status !== 200) return null;
    return completeText(await readModelJson(response), agent.config, model, secrets, studio, body.operationId);
  } catch (error) {
    if (error instanceof ReaderApiFault) return { state: 'error', code: studio ? error.code.replace('reader_api_', 'reader_hermes_') : error.code };
    return null;
  } finally {
    if (response?.body && !response.bodyUsed) await response.body.cancel().catch(() => {});
  }
}

function signature(record, intent, capability) {
  const fields = record.state === 'complete' ? [record.taskId, record.generatedAt, digest(record.output)] : [record.code];
  const domain = intent.connectionId === codexConnection ? 'reader-codex-result' : intent.connectionId === 'reader-hermes' ? 'reader-hermes-result' : 'reader-api-result';
  return createHmac('sha256', capability).update(JSON.stringify([domain, intent.binding, record.state, ...fields])).digest('hex');
}

const resultFile = intent => intent.connectionId === codexConnection ? 'codex-result' : intent.connectionId === 'reader-hermes' ? 'hermes-result' : 'api-result';
function verified(record, intent, capability, pending, secrets) {
  if (!record) return pending;
  const codex = intent.connectionId === codexConnection;
  const native = intent.connectionId === 'reader-hermes';
  const terminalErrors = native ? ['reader_hermes_auth', 'reader_hermes_rejected', 'reader_hermes_unverified', 'reader_hermes_unsupported'] :
    ['reader_api_auth', 'reader_api_rejected', 'reader_api_unverified'];
  const Fault = codex ? ReaderCodexFault : native ? ReaderHermesFault : ReaderApiFault;
  if (!isObject(record) || (record.state === 'error' ? !(codex ? codexFailures.has(record.code) : terminalErrors.includes(record.code)) :
      record.state !== 'complete' || !taskKey(record.taskId) || typeof record.output !== 'string' || Buffer.byteLength(record.output) > outputLimit ||
      typeof record.generatedAt !== 'string' || !Number.isFinite(Date.parse(record.generatedAt))) || record.signature !== signature(record, intent, capability)) {
    throw new MapFault('reader_map_storage');
  }
  if (record.state === 'error') throw new Fault(record.code);
  if (!safeReadingText(record.output, secrets, true) || secrets.some(s => s && record.taskId.includes(s))) {
    throw new Fault(codex ? 'chat_codex_incomplete' : native ? 'reader_hermes_unverified' : 'reader_api_unverified');
  }
  return { ...pending, state: 'complete', taskId: record.taskId, generatedAt: record.generatedAt, output: record.output };
}

export async function readCompletionResult(files, intent, capability, pending, secrets) {
  return verified(await files.read(resultFile(intent)), intent, capability, pending, secrets);
}

async function requestCodex(codexReader, body, secrets, signal, timeoutMs) {
  try {
    const { instructions, material } = readingGenerationPrompt(body);
    if (!safeReadingText(material, secrets, true)) return {state:'error',code:'chat_codex_input'};
    const output = await codexReader.complete({
      identity:body.agentIdentity, model:body.codexModel, system:instructions, material,
      signal:AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
    });
    if (typeof output !== 'string' || !output.isWellFormed() || Buffer.byteLength(output)>outputLimit ||
        !safeReadingText(output,secrets,true)) return {state:'error',code:'chat_codex_incomplete'};
    return {state:'complete',taskId:'local-'+digest(body.operationId),generatedAt:new Date().toISOString(),output};
  } catch (error) {
    // Never resubmit a lost or interrupted sample. Bind the failure to this operation.
    return {state:'error',code:codexFailures.has(error?.code) ? error.code : 'chat_codex_failed'};
  }
}

export async function sendCompletion({ files, intent, capability, pending, fetchImpl, agent, body, timeoutMs, secrets, codexReader, signal }) {
  let result;
  if (intent.connectionId === codexConnection) {
    result = await requestCodex(codexReader, body, secrets, signal, timeoutMs);
  } else if (intent.connectionId === 'reader-hermes') {
    try { result = await agent.send(body, timeoutMs, secrets); }
    catch { return pending; }
    if (result?.state === 'complete' && (!taskKey(result.taskId) || secrets.some(s => s && result.taskId.includes(s)) ||
        typeof result.output !== 'string' || !result.output.isWellFormed() || Buffer.byteLength(result.output) > outputLimit ||
        !safeReadingText(result.output, secrets, true))) result = { state: 'error', code: 'reader_hermes_unverified' };
  } else result = await requestModelCompletion(fetchImpl, agent, body, timeoutMs, secrets);
  if (!result) return pending;
  const record = { ...result, signature: signature(result, intent, capability) };
  const { value } = await files.publish(resultFile(intent), record);
  if (value.signature !== record.signature) throw new MapFault('reader_map_storage');
  return verified(value, intent, capability, pending, secrets);
}
