import { fetchModelApi, loopbackAddress, modelApiHeaders, restrictedModelApiBase } from './model-api-wire.mjs';
import { ReaderApiSettingsFault, readProviderInput } from './reader-api-settings.mjs';
import { ReaderApiFault, readModelJson, safeReadingText } from './reader-model-completions.mjs';

const route = '/reader/api-providers/models';
const responseLimit = 4 * 1024 * 1024;
const rowLimit = 1024;
const modelLimit = 128;
const errors = {
  method_not_allowed: [405, '请用 POST 请求获取模型列表。'],
  reader_api_models_auth: [422, '服务商拒绝读取模型列表，请核对密钥和账号权限，也可手动填写模型标识。'],
  reader_api_models_unsupported: [422, '此服务未提供可读取的模型列表，请手动填写模型标识。'],
  reader_api_models_unavailable: [502, '无法连接模型列表服务，请核对基础地址或手动填写模型标识。'],
  reader_api_models_timeout: [504, '获取模型列表超时，可重试或手动填写模型标识。'],
};
class DiscoveryFault extends Error {
  constructor(code) {
    const [status, message] = errors[code];
    super(message);
    this.code = code;
    this.status = status;
  }
}

function projectModels(reply, protocol, secrets) {
  if (!Array.isArray(reply?.data) || reply.error != null || reply.type === 'error' ||
      reply.object !== undefined && reply.object !== 'list' ||
      reply.has_more !== undefined && typeof reply.has_more !== 'boolean') {
    throw new DiscoveryFault('reader_api_models_unsupported');
  }
  const models = new Set();
  let truncated = reply.has_more === true || typeof reply.next === 'string' && !!reply.next || reply.data.length > rowLimit;
  for (let index = 0; index < Math.min(reply.data.length, rowLimit); index++) {
    const row = reply.data[index];
    const id = row?.id;
    if (typeof id !== 'string' || !id || id.length > 128 || id !== id.trim() ||
        /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(id) ||
        row.object !== undefined && row.object !== 'model' ||
        protocol === 'anthropic-messages' && row.type !== undefined && row.type !== 'model' ||
        !safeReadingText(id, secrets)) {
      truncated = true;
      continue;
    }
    if (models.has(id)) continue;
    if (models.size === modelLimit) { truncated = true; break; }
    models.add(id);
  }
  if (reply.data.length && !models.size) throw new DiscoveryFault('reader_api_models_unsupported');
  return { models: [...models], truncated };
}

// On-demand capability lookup for exactly one previously paired API model.
// The standard /models endpoint often has IDs only. Missing evidence means
// use the service default; never infer support from a model name.
function declaredLevels(reply, model, secrets) {
  if (reply.data.length > rowLimit) return null;
  const matches = reply.data.filter(row => row?.id === model);
  if (matches.length !== 1) return null;
  const row = matches[0], caps = row.capabilities;
  if (row.reasoning === false || caps?.reasoning === false) return null;
  const values = caps?.reasoning_efforts ?? row.reasoning_efforts;
  if (!Array.isArray(values) || values.length > 32) return null;
  const efforts = [...new Set(values.filter(e => ['low','medium','high','xhigh'].includes(e) && safeReadingText(e, secrets)))];
  if (!efforts.length) return null;
  const defaultEffort = caps?.default_reasoning_effort ?? row.default_reasoning_effort;
  return {efforts, ...(efforts.includes(defaultEffort) ? {defaultEffort} : {})};
}
export async function readProviderReasoning(fetchImpl, config, model, secrets, signal) {
  const { origin:baseUrl, token:apiKey, protocol='openai-chat' } = config;
  if (!['openai-chat','openai-responses'].includes(protocol)) return null;
  try {
    return await listModels(fetchImpl, {baseUrl, apiKey, protocol, secrets}, signal, model);
  } catch (error) {
    if (error instanceof DiscoveryFault && error.code === 'reader_api_models_unsupported') return null;
    throw error;
  }
}

export async function readProviderVision(fetchImpl, {origin:baseUrl, token:apiKey, protocol='openai-chat'}, model, secrets, signal) {
  try {
    return await listModels(fetchImpl, {baseUrl, apiKey, protocol, secrets}, signal, model, true);
  } catch (error) {
    if (error instanceof DiscoveryFault && error.code === 'reader_api_models_unsupported') return 'unknown';
    throw error;
  }
}

async function listModels(fetchImpl, { baseUrl, protocol, apiKey, secrets }, signal, selectedModel, vision=false) {
  if (restrictedModelApiBase(baseUrl)) throw new DiscoveryFault('reader_api_models_unsupported');
  // The private settings store canonicalized this exact endpoint and bound its key.
  // A provider's pagination metadata never supplies a request destination.
  const url = new URL(baseUrl + '/models');
  let response;
  try {
    response = await fetchModelApi(fetchImpl, url, { method: 'GET', headers: modelApiHeaders(protocol, apiKey), signal });
    if (response.redirected) throw new DiscoveryFault('reader_api_models_unavailable');
    if ([401, 403].includes(response.status)) throw new DiscoveryFault('reader_api_models_auth');
    if ([204, 400, 404, 405, 410, 415, 422, 501].includes(response.status)) throw new DiscoveryFault('reader_api_models_unsupported');
    if (response.status !== 200) throw new DiscoveryFault('reader_api_models_unavailable');
    let reply;
    try { reply = await readModelJson(response, responseLimit); }
    catch (error) {
      if (error instanceof ReaderApiFault) throw new DiscoveryFault('reader_api_models_unsupported');
      throw error;
    }
    const projected = projectModels(reply, protocol, secrets);
    if (vision) {
      const rows = reply.data.filter(row=>row?.id === selectedModel);
      if (rows.length!==1 || !projected.models.includes(selectedModel)) return 'unknown';
      const {declaredImageSupport} = await import('./shot/capabilities.mjs');
      const row=rows[0], caps=row.capabilities;
      const modes=[caps?.vision,caps?.image_input,row.image_input].filter(v=>typeof v==='boolean')
        .map(v=>v?'yes':'no');
      for(const inputs of [row.input_modalities,row.architecture?.input_modalities]){
        if(inputs!==undefined)modes.push(declaredImageSupport({id:selectedModel,input_modalities:inputs},selectedModel));
      }
      return new Set(modes).size===1 ? modes[0] : 'unknown';
    }
    if (selectedModel !== undefined)
      return projected.models.includes(selectedModel) ? declaredLevels(reply, selectedModel, secrets) : null;
    return projected;
  } finally {
    if (response?.body && !response.bodyUsed) void response.body.cancel().catch(() => {});
  }
}

export function createProviderModelDiscovery({ apiSettings, fetchImpl, timeoutMs }) {
  async function run(req, signal) {
    if (!loopbackAddress(req.socket.remoteAddress)) throw new ReaderApiSettingsFault('reader_api_local');
    if (req.url !== route) throw new ReaderApiSettingsFault('reader_api_invalid');
    if (req.method !== 'POST') throw new DiscoveryFault('method_not_allowed');
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) {
      req.resume();
      throw new ReaderApiSettingsFault('reader_api_invalid');
    }
    const input = await readProviderInput(req, 16 * 1024);
    signal.throwIfAborted();
    const settings = await apiSettings.discovery(input);
    signal.throwIfAborted();
    return listModels(fetchImpl, settings, signal);
  }
  return async (req, res, url, send) => {
    if (url.pathname !== route) return false;
    const controller = new AbortController();
    const disconnect = () => controller.abort();
    const { signal } = controller;
    let stop;
    const interrupted = new Promise((_, reject) => {
      stop = () => reject(signal.reason);
      signal.addEventListener('abort', stop, { once: true });
    });
    req.once('aborted', disconnect);
    res.once('close', disconnect);
    if (req.aborted || res.destroyed) disconnect();
    const timer = setTimeout(() => controller.abort(new DiscoveryFault('reader_api_models_timeout')), timeoutMs);
    try {
      const data = await Promise.race([run(req, signal), interrupted]);
      if (!res.destroyed) send(200, { data });
    } catch (error) {
      const reason = signal.aborted ? signal.reason : error;
      const safe = reason instanceof DiscoveryFault || reason instanceof ReaderApiSettingsFault ? reason : new DiscoveryFault('reader_api_models_unavailable');
      if (!res.destroyed) send(safe.status, { error: { code: safe.code, message: safe.message } });
    } finally {
      clearTimeout(timer);
      req.off('aborted', disconnect);
      res.off('close', disconnect);
      signal.removeEventListener('abort', stop);
      controller.abort();
    }
    return true;
  };
}
