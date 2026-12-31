import { createHmac } from 'node:crypto';
import { localModelHost, loopbackAddress, postModelText, readModelText, restrictedModelApiBase } from './model-api-wire.mjs';
import { readApiCatalog, readModelJson, safeReadingText } from './reader-model-completions.mjs';

const subscriptionPath = '/model-chat/subscription';
const reasoningPath = '/model-chat/reasoning';
const catalogPath = '/model-chat/catalog';
const turnPath = '/model-chat/turn';
const imagePath = '/model-chat/image';
const visionPath = '/model-chat/image-capability';
const requestLimit = 1024 * 1024;
const answerLimit = 65_536;
const errors = {
  model_chat_image_unsupported: [422, '所选模型明确拒绝图片输入。'],
  model_chat_invalid: [400, '对话请求格式有误、内容超出限制或包含已保存的凭证。'],
  model_chat_local: [403, '模型对话只接受本机配对请求。'],
  model_chat_settings: [503, '无法安全读取模型服务配置，请核对 Bridge 的私有设置目录。'],
  model_chat_effort: [409, '此模型未提供选择的思考强度，请刷新后重试。'],
  model_chat_effort_unavailable: [422, '无法读取模型的思考强度，请检查服务后重试。'],
  model_chat_target: [409, '所选模型、账号或连接配置已变化。请核对服务并新建对话。'],
  model_chat_auth: [422, '所选服务拒绝了凭证或模型权限，请核对该服务的授权。'],
  model_chat_rejected: [422, '所选服务拒绝了请求，请核对模型、服务配置及可用额度。'],
  model_chat_timeout: [504, '等待模型回复超时。上游可能已处理本轮请求。'],
  model_chat_unavailable: [502, '无法取得所选服务的回复，请核对服务地址和运行状态。'],
  model_chat_incomplete: [502, '所选服务没有返回可核对的完整对话文本。'],
};

class ChatFault extends Error {
  constructor(code, [status, message] = errors[code]) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
const fault = code => new ChatFault(code);
const shape = (value, keys) => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const textField = (value, limit) => typeof value === 'string' && value.length <= limit && value.isWellFormed();
const targetShape = value => shape(value, ['kind', 'id', 'model', 'label', 'identity']) &&
  ['api', 'openclaw', 'codex'].includes(value.kind) && typeof value.identity === 'string' && /^[a-f0-9]{64}$/.test(value.identity) &&
  [[value.id, 160], [value.model, 128], [value.label, 160]].every(([field, limit]) =>
    textField(field, limit) && field.length && field === field.trim() && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(field));

const effortName = value => typeof value === 'string' && /^[a-z][a-z0-9_-]{0,31}$/.test(value);
function validTurnTarget(value) {
  if (!value || typeof value !== 'object' || !Object.hasOwn(value, 'reasoningEffort')) return targetShape(value);
  const { reasoningEffort, ...target } = value;
  return targetShape(target) && target.kind !== 'openclaw' && effortName(reasoningEffort);
}
function codexReasoning({choices, reasoning}, secrets) {
  if (reasoning === undefined) return {};
  if (!reasoning || typeof reasoning !== 'object' || Array.isArray(reasoning)) throw fault('model_chat_incomplete');
  const allowed = new Set(choices.map(t=>t.identity));
  for (const [identity, row] of Object.entries(reasoning)) {
    if (!allowed.has(identity) || !Array.isArray(row?.efforts) || !row.efforts.length || row.efforts.length>32 ||
        !row.efforts.every(value=>effortName(value) && safeReadingText(value, secrets)) ||
        new Set(row.efforts).size !== row.efforts.length ||
        !(row.defaultEffort===undefined ? shape(row,['efforts']) :
          shape(row,['efforts','defaultEffort']) && row.efforts.includes(row.defaultEffort))) throw fault('model_chat_incomplete');
  }
  return {reasoning};
}

function classify(base, model, protocol) {
  if (restrictedModelApiBase(base)) return 'coding-plan';
  if (protocol && protocol !== 'openai-chat') return 'api';
  const url = new URL(base);
  if (/^(?:openclaw(?:[/:]|$)|agent:)/i.test(model)) {
    return localModelHost(url) && url.pathname === '/v1' && /^openclaw\/[a-z0-9][a-z0-9_-]{0,63}$/.test(model) ? 'openclaw' : 'invalid-gateway';
  }
  return 'api';
}

async function savedCatalog(apiSettings, capability) {
  let catalog;
  try { catalog = await readApiCatalog(apiSettings, [capability, process.env.HERMES_READER_A2A_TOKEN].filter(Boolean)); }
  catch { throw fault('model_chat_settings'); }
  const entries = [], notices = new Set();
  for (const agent of catalog.agents) {
    const { descriptor, config } = agent;
    const kind = classify(config.origin, descriptor.profile, config.protocol);
    if (kind === 'coding-plan') {
      notices.add('GLM Coding Plan、阿里云 Coding Plan 和 Token Plan 请在官方支持的工具中配置。如使用本机 OpenClaw，可选择网关的 Agent。');
      continue;
    }
    if (kind === 'invalid-gateway') {
      notices.add('OpenClaw 需要本机回环地址的 /v1 和 openclaw/default 或 openclaw/<agentId>。');
      continue;
    }
    // The reader fingerprint covers the saved provider, endpoint and model. Bind this
    // chat additionally to its paired Bridge and current credential across restarts.
    const identity = createHmac('sha256', capability)
      .update(JSON.stringify(['model-chat/1', kind, agent.identity, config.token])).digest('hex');
    const target = { kind, id: descriptor.agentId, model: descriptor.profile, label: descriptor.name, identity };
    if (!targetShape(target)) {
      notices.add('部分模型标识含有不可显示的字符，请在服务商设置中核对。');
      continue;
    }
    if (!Object.values(target).every(field => safeReadingText(field, catalog.secrets))) throw fault('model_chat_settings');
    entries.push({ target, config, billing: agent.billing });
  }
  return { entries, secrets: catalog.secrets, notice: [...notices].join(' ') };
}

async function readJson(request,limit) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] || '') ||
      Number(request.headers['content-length']) > limit) { request.resume(); throw fault('model_chat_invalid'); }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > limit) { request.resume(); throw fault('model_chat_invalid'); }
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); }
  catch { throw fault('model_chat_invalid'); }
  return body;
}
async function readTurn(request) {
  const body=await readJson(request,requestLimit);
  if (!shape(body, ['target', 'system', 'messages']) || !validTurnTarget(body.target) || !textField(body.system, 32_768) ||
      !Array.isArray(body.messages) || !body.messages.length || body.messages.length > 80 || body.messages.at(-1)?.role !== 'user') throw fault('model_chat_invalid');
  let total = body.system.length;
  for (const message of body.messages) {
    if (!shape(message, ['role', 'content']) || !['user', 'assistant'].includes(message.role) ||
        !textField(message.content, message.role === 'user' ? 131_072 : answerLimit) || !message.content.trim()) throw fault('model_chat_invalid');
    total += message.content.length;
  }
  if (total > 196_608) throw fault('model_chat_invalid');
  return body;
}

function visibleText(value, secrets) {
  if (!textField(value, answerLimit) || !value.trim() || !safeReadingText(value, secrets)) throw fault('model_chat_incomplete');
  return value;
}

async function apiTurn(fetchImpl, { target, config }, { system, messages }, secrets, signal, image=false) {
  let response;
  try {
    response = await postModelText(fetchImpl, config, target.model, system, messages, signal);
    if (response.redirected) throw fault('model_chat_unavailable');
    if ([401, 403].includes(response.status)) throw fault('model_chat_auth');
    if (image && [400,415,422].includes(response.status)) {
      const {isImageUnsupported} = await import('./shot/capabilities.mjs');
      const rejection=await readModelJson(response,16_384).catch(()=>null);
      if(isImageUnsupported(rejection?.error?.code)) throw fault('model_chat_image_unsupported');
    }
    if ([400, 402, 404, 405, 409, 413, 415, 422, 429].includes(response.status)) throw fault('model_chat_rejected');
    if (response.status !== 200) throw fault('model_chat_unavailable');
    let reply;
    try { reply = await readModelJson(response); } catch { throw fault('model_chat_incomplete'); }
    const answer = readModelText(reply, config, target.model, { exact: target.kind === 'openclaw', chat: true });
    // OpenClaw emits this fixed completion when its agent returned no text or tool calls.
    if (!answer || target.kind === 'openclaw' && answer.text === 'No response from OpenClaw.') throw fault('model_chat_incomplete');
    return visibleText(answer.text, secrets);
  } finally {
    if (response?.body && !response.bodyUsed) void response.body.cancel().catch(() => {});
  }
}

export function createModelChatRoutes({ apiSettings, capability, getCodexRuntime, fetchImpl = fetch, timeoutMs = 180_000, modelDiscoveryTimeoutMs = 10_000 }) {
  async function readLevels({target,config}, secrets, signal) {
    if (target.kind !== 'api') return null;
    const {readProviderReasoning} = await import('./provider-model-discovery.mjs');
    signal.throwIfAborted();
    const active = AbortSignal.any([signal, AbortSignal.timeout(modelDiscoveryTimeoutMs)]);
    try {
      const levels = await readProviderReasoning(fetchImpl, config, target.model, secrets, active);
      active.throwIfAborted();
      return levels;
    } catch(error) {
      throw fault(error.code === 'reader_api_models_auth' ? 'model_chat_auth' : 'model_chat_effort_unavailable');
    }
  }
  async function readVision({target,config},secrets,signal) {
    if(target.kind!=='api')throw fault('model_chat_target');
    const {readProviderVision}=await import('./provider-model-discovery.mjs');
    const active=AbortSignal.any([signal, AbortSignal.timeout(modelDiscoveryTimeoutMs)]);
    try {
      active.throwIfAborted();
      const value=await readProviderVision(fetchImpl,config,target.model,secrets,active);
      active.throwIfAborted();
      return value;
    } catch(error) {
      throw fault(active.aborted?'model_chat_timeout':error.code==='reader_api_models_auth'?'model_chat_auth':'model_chat_unavailable');
    }
  }
  async function sendImage(req,signal) {
    const body=await readJson(req,14*1024*1024);
    if(!shape(body,['target','system','prompt','png']) || !targetShape(body.target) || body.target.kind!=='api' ||
        !textField(body.system,8192) || !textField(body.prompt,2048) || !body.prompt.trim() ||
        typeof body.png!=='string' || !body.png.startsWith('iVBORw0KGgo'))throw fault('model_chat_invalid');
    const {entries,secrets}=await savedCatalog(apiSettings,capability);
    const entry=entries.find(e=>Object.entries(e.target).every(([k,v])=>body.target[k]===v));
    if(!entry)throw fault('model_chat_target');
    if(![body.system,body.prompt].every(v=>safeReadingText(v,secrets)))throw fault('model_chat_invalid');
    const bytes=Buffer.from(body.png,'base64');
    if(bytes.toString('base64')!==body.png)throw fault('model_chat_invalid');
    const {makeMessages}=await import('./shot/wire.mjs');
    let pieces;
    try {
      pieces=makeMessages({protocol:entry.config.protocol||'openai-chat',system:body.system,prompt:body.prompt,
        kind:'vision',image:{mime:'image/png',bytes}});
    } catch { throw fault('model_chat_invalid'); }
    if(await readVision(entry,secrets,signal)!=='yes')throw fault('model_chat_target');
    const current=await savedCatalog(apiSettings,capability);
    if(!current.entries.some(e=>e.target.identity===entry.target.identity))throw fault('model_chat_target');
    signal.throwIfAborted();
    const messages=pieces.input??pieces.messages.filter(m=>m.role==='user');
    return {text:await apiTurn(fetchImpl,entry,{system:body.system,messages},secrets,signal,true)};
  }
  let codexRuntime;
  async function codex(method, args) {
    const { createCodexChatRuntime, CodexChatFault } = await import('./chat-codex.mjs');
    args.signal.throwIfAborted();
    try {
      codexRuntime ??= getCodexRuntime ? await getCodexRuntime() : createCodexChatRuntime({ identityKey: capability });
      return await codexRuntime[method](args);
    } catch (error) {
      if (error instanceof CodexChatFault) throw new ChatFault(error.code, [error.status, error.message]);
      throw error;
    }
  }
  async function run(req, path, signal) {
    if (!loopbackAddress(req.socket.remoteAddress)) throw fault('model_chat_local');
    if (req.method !== (path === catalogPath ? 'GET' : 'POST')) throw new ChatFault('method_not_allowed', [405, '此模型对话端点不支持该请求方式。']);
    const native = path === catalogPath && req.url === catalogPath + '?kind=codex';
    if (!native && req.url !== path) throw fault('model_chat_invalid');
    if(path===subscriptionPath){
      const input=await readJson(req,128);
      if(!shape(input,['action'])||!['prepare','login','disconnect'].includes(input.action))throw fault('model_chat_invalid');
      const expected={prepare:'ready',login:'connected',disconnect:'disconnected'}[input.action];
      const result=await codex('subscription',{action:input.action,signal});
      if(result?.state!==expected)throw fault('model_chat_incomplete');
      return {state:expected};
    }
    if(path===imagePath)return sendImage(req,signal);
    const metadata=path===reasoningPath||path===visionPath;
    const body = path === turnPath ? await readTurn(req) : null;
    const query = metadata ? await readJson(req, 128) : undefined;
    if (metadata && (!shape(query, ['identity']) || typeof query.identity !== 'string' ||
        !/^[a-f0-9]{64}$/.test(query.identity))) throw fault('model_chat_invalid');
    const { entries, secrets, notice } = await savedCatalog(apiSettings, capability);
    signal.throwIfAborted();
    if (metadata) {
      const entry = entries.find(e => e.target.identity === query.identity);
      if (!entry) throw fault('model_chat_target');
      if(path===visionPath)return {identity:query.identity,vision:await readVision(entry,secrets,signal)};
      return {identity:query.identity, reasoning:await readLevels(entry, secrets, signal)};
    }
    if (path === catalogPath) {
      if (!native) {
        const billing = entries.filter(e => e.billing).map(e => [e.target.identity, e.billing]);
        return { choices: entries.map(entry => entry.target), ...(billing.length ? { billing: Object.fromEntries(billing) } : {}), ...(notice ? { notice } : {}) };
      }
      const result = await codex('catalog', { signal });
      if (!Array.isArray(result?.choices) || result.choices.length>512 || !result.choices.every(target => targetShape(target) && target.kind === 'codex' &&
          Object.values(target).every(field => safeReadingText(field, secrets))) ||
          result.notice !== undefined && (!textField(result.notice, 1024) || !safeReadingText(result.notice, secrets))) throw fault('model_chat_incomplete');
      const issue = !result.choices.length && ['chat_codex_unavailable', 'chat_codex_login', 'chat_codex_unsupported', 'chat_codex_timeout', 'chat_codex_failed', 'chat_codex_busy'].includes(result.issue) ? result.issue : undefined;
      return { choices: result.choices, ...codexReasoning(result, secrets), ...(result.managed===true?{managed:true}:{}), ...(result.notice ? { notice: result.notice } : {}), ...(issue ? {issue} : {}) };
    }
    if (![body.system, ...body.messages.map(message => message.content)].every(field => safeReadingText(field, secrets))) throw fault('model_chat_invalid');
    if (body.target.kind === 'codex') return { text: visibleText(await codex('complete', { ...body, signal }), secrets) };
    const entry = entries.find(({ target }) => target.kind === body.target.kind && target.id === body.target.id &&
      target.model === body.target.model && target.identity === body.target.identity);
    if (!entry) throw fault('model_chat_target');
    if (body.target.reasoningEffort !== undefined) {
      // No external lookups for default sends. For an explicit override,
      // refuse stale/undeclared choices before disclosing the message body.
      const levels = await readLevels(entry, secrets, signal);
      if (!levels?.efforts.includes(body.target.reasoningEffort)) throw fault('model_chat_effort');
      entry.config.reasoningEffort = body.target.reasoningEffort;
    }
    return { text: await apiTurn(fetchImpl, entry, body, secrets, signal) };
  }
  return async (req, res, path, send) => {
    const controller = new AbortController();
    const disconnected = () => controller.abort();
    req.once('aborted', disconnected);
    res.once('close', disconnected);
    if (req.aborted || res.destroyed) disconnected();
    const { signal } = controller;
    // A first download is ~170 MB. Keep generation deadlines unchanged.
    const timeout=path===subscriptionPath&&timeoutMs===180_000?600_000:timeoutMs;
    const timer = setTimeout(() => controller.abort(fault('model_chat_timeout')), timeout);
    let onAbort;
    const interrupted = new Promise((_, reject) => {
      onAbort = () => reject(signal.reason);
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      const data = await Promise.race([run(req, path, signal), interrupted]);
      if (!res.destroyed) send(200, { data });
    } catch (error) {
      const reason = signal.aborted ? signal.reason : error;
      const safe = reason instanceof ChatFault ? reason : fault('model_chat_unavailable');
      if (!res.destroyed) send(safe.status, { error: { code: safe.code, message: safe.message } });
    } finally {
      clearTimeout(timer);
      req.off('aborted', disconnected);
      res.off('close', disconnected);
      signal.removeEventListener('abort', onAbort);
      controller.abort();
    }
  };
}
