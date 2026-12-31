import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, rename, unlink } from 'node:fs/promises';
import { isIPv4 } from 'node:net';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { restrictPrivatePath, verifyPrivatePath } from './bridge-private-file.mjs';
import { apiModelTarget, defaultApiProtocol } from './reader-api-identity.mjs';

const errors = {
  reader_api_invalid: [400, '请核对服务名称、基础地址、模型标识和密钥格式'],
  reader_api_key_required: [400, '请为此地址输入对应的 API 密钥；无密钥仅适用于明确选择的本机 HTTP 服务'],
  reader_api_conflict: [409, '模型 API 设置已变化，请刷新后重新核对'],
  reader_api_storage: [503, '无法安全核对 Bridge 私有目录中的模型 API 设置'],
  reader_api_local: [403, '模型 API 设置只接受本机配对请求'],
};
class SettingsFault extends Error {
  constructor(code) {
    super(errors[code][1]);
    this.code = code;
    this.status = errors[code][0];
  }
}
const fault = code => new SettingsFault(code);
const invalid = () => fault('reader_api_invalid');
const legacyRoute = '/reader/api-settings';
const providersRoute = '/reader/api-providers';
const providerLimit = 16;
const modelLimit = 32;
const fileLimit = 512 * 1024;
const legacyLimit = 16 * 1024;
const providerInputLimit = 64 * 1024;
const localHost = host => host === 'localhost' || host === '[::1]' || isIPv4(host) && host.startsWith('127.');
const localPeer = ip => ip === '::1' || typeof ip === 'string' && localHost(ip.replace(/^::ffff:/i, ''));
const validRevision = value => Number.isSafeInteger(value) && value >= 0 && value < Number.MAX_SAFE_INTEGER;
const providerId = id => id === 'legacy' || typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id);
const foldedName = name => name.normalize('NFKC').toLowerCase();
const emptySummary = { revision: 0, baseUrl: '', model: '', keyPresent: false, configured: false };

function shape(value, required, optional = []) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    required.every(key => Object.hasOwn(value, key)) &&
    Object.keys(value).every(key => required.includes(key) || optional.includes(key));
}
function endpoint(raw) {
  if (typeof raw !== 'string' || !raw || raw.length > 2048 || /[\s\\?#%]/u.test(raw)) throw invalid();
  const parts = /^(https?):\/\/([^/@]+)(\/[A-Za-z0-9._~!$&'()*+,;=:@/-]*)?$/i.exec(raw);
  let url;
  try { url = new URL(raw); } catch { throw invalid(); }
  const path = parts?.[3] ?? '';
  if (!parts || url.username || url.password || url.port === '0' || path.includes('//') ||
      path.split('/').some(segment => segment === '.' || segment === '..') || /\/chat\/completions\/?$/.test(path)) throw invalid();
  if (url.protocol === 'http:') {
    const literal = parts[2].replace(/:\d+$/, '').toLowerCase();
    if (literal !== url.hostname || !localHost(literal)) throw invalid();
  }
  const canonical = url.origin + path.replace(/\/$/, '');
  if (canonical.length > 2048) throw invalid();
  return canonical;
}
function label(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 128 || /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(value)) throw invalid();
  return value.trim();
}
function providerName(value) {
  const name = label(value);
  if (/\p{Cf}/u.test(name)) throw invalid();
  return name;
}
function modelsList(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > modelLimit) throw invalid();
  const models = value.map(label);
  if (new Set(models).size !== models.length) throw invalid();
  return models;
}
function credential(value) {
  if (typeof value !== 'string' || value.length > 4096 || /[^\x21-\x7e]/.test(value)) throw invalid();
  return value;
}
function checkedProtocol(value) {
  if (![defaultApiProtocol, 'openai-responses', 'anthropic-messages'].includes(value)) throw invalid();
  return value;
}
function sameBinding(profile, target) {
  return profile?.baseUrl === target.baseUrl && (profile.protocol ?? defaultApiProtocol) === (target.protocol ?? defaultApiProtocol);
}
function checkBaseBinding(baseUrl, unchanged) {
  if (!unchanged && /\/(?:responses|messages|models)$/i.test(new URL(baseUrl).pathname)) throw invalid();
}
function checkKeyBinding(target, providers, protectedKeys) {
  if (protectedKeys.some(secret => secret && target.apiKey.includes(secret)) ||
      providers.some(bound => bound.apiKey && bound.baseUrl !== target.baseUrl && target.apiKey.includes(bound.apiKey))) throw invalid();
}
function privateKeys(providers, protectedKeys, submittedKey = '') {
  return [...new Set([...protectedKeys, ...providers.map(profile => profile.apiKey), submittedKey].filter(Boolean))];
}
function defaultLegacyName(baseUrl, others = []) {
  const name = ('API · ' + new URL(baseUrl).host).slice(0, 128);
  const used = new Set(others.map(provider => foldedName(provider.name)));
  let result = name;
  for (let i = 2; used.has(foldedName(result)); i++) {
    const suffix = ' (' + i + ')';
    result = name.slice(0, 128 - suffix.length) + suffix;
  }
  return result;
}
function legacyProfile(state) {
  return state.providers.find(provider => provider.id === 'legacy' && provider.legacyModel &&
    (provider.protocol ?? defaultApiProtocol) === defaultApiProtocol);
}
function legacySummary(state) {
  const provider = legacyProfile(state);
  if (!provider) return { ...emptySummary };
  return { revision: state.revision, baseUrl: provider.baseUrl, model: provider.legacyModel, keyPresent: !!provider.apiKey, configured: true };
}
const validBilling = value => ['plan', 'metered', 'local'].includes(value);
function providerSummary(state) {
  const providers = state.providers.map(profile => ({
    ...(profile.billing ? { billing: profile.billing } : {}),
    id: profile.id, name: profile.name, baseUrl: profile.baseUrl, keyPresent: !!profile.apiKey,
    ...(profile.protocol && profile.protocol !== defaultApiProtocol ? { protocol: profile.protocol } : {}),
    models: profile.models.map(model => ({ model, identity: apiModelTarget(profile, model).identity })),
  }));
  return { revision: state.revision, providers };
}

function validateProvider(profile) {
  if (!shape(profile, ['id', 'name', 'baseUrl', 'models', 'apiKey'], ['legacyModel', 'protocol', 'billing']) ||
      Object.hasOwn(profile, 'billing') && !validBilling(profile.billing) || !providerId(profile.id) ||
      providerName(profile.name) !== profile.name || endpoint(profile.baseUrl) !== profile.baseUrl ||
      !isDeepStrictEqual(modelsList(profile.models), profile.models)) throw invalid();
  credential(profile.apiKey);
  if (Object.hasOwn(profile, 'protocol')) checkedProtocol(profile.protocol);
  if (!profile.apiKey && !profile.baseUrl.startsWith('http://')) throw fault('reader_api_key_required');
  if (Object.hasOwn(profile, 'legacyModel') && (profile.id !== 'legacy' || !profile.models.includes(profile.legacyModel))) throw invalid();
}
function validateProviders(providers, protectedKeys, previous = [], rawEndpoint = '') {
  if (!Array.isArray(providers) || providers.length > providerLimit) throw invalid();
  providers.forEach(validateProvider);
  const ids = new Set(), names = new Set(), agentIds = new Set();
  const bindings = [...previous, ...providers];
  const secrets = privateKeys(bindings, protectedKeys);
  if (secrets.some(secret => rawEndpoint.includes(secret))) throw invalid();
  for (const profile of providers) {
    const name = foldedName(profile.name);
    if (ids.has(profile.id) || names.has(name) || secrets.some(secret => profile.id.includes(secret))) throw invalid();
    ids.add(profile.id);
    names.add(name);
    for (const model of profile.models) {
      const { agentId, identity } = apiModelTarget(profile, model);
      if (agentIds.has(agentId) || secrets.some(secret => agentId.includes(secret) || identity.includes(secret))) throw invalid();
      agentIds.add(agentId);
    }
    // Validate the whole public catalog, including unchanged providers. A replacement key
    // can already be present in a sibling's label, and an edit can contain a retired key.
    const exposed = [profile.name, profile.baseUrl, ...profile.models];
    if (profile.billing) exposed.push(profile.billing);
    if (profile.protocol && profile.protocol !== defaultApiProtocol) exposed.push(profile.protocol);
    const host = new URL(profile.baseUrl).host;
    if (secrets.some(secret => exposed.some(field => field.includes(secret)) || host.includes(secret.toLowerCase()))) throw invalid();
    checkKeyBinding(profile, bindings, protectedKeys);
  }
}
function decodeRecord(record, protectedKeys) {
  if (!validRevision(record?.revision) || !record.revision) throw invalid();
  let providers;
  if (record.schemaVersion === 1 && shape(record, ['schemaVersion', 'revision', 'baseUrl', 'model', 'apiKey'])) {
    providers = [{ id: 'legacy', name: defaultLegacyName(record.baseUrl), baseUrl: record.baseUrl,
      models: [record.model], apiKey: record.apiKey, legacyModel: record.model }];
  } else if (record.schemaVersion === 2 && shape(record, ['schemaVersion', 'revision', 'providers'])) {
    providers = record.providers;
  } else {
    throw invalid();
  }
  validateProviders(providers, protectedKeys);
  return { schemaVersion: record.schemaVersion, revision: record.revision, providers };
}
function parseChange(input, legacy) {
  if (!validRevision(input?.expectedRevision)) throw invalid();
  if (!legacy && input.action === 'remove') {
    if (!shape(input, ['action', 'expectedRevision', 'id']) || !providerId(input.id)) throw invalid();
    return { action: 'remove', expectedRevision: input.expectedRevision, id: input.id };
  }
  if (legacy) {
    if (!shape(input, ['expectedRevision', 'baseUrl', 'model'], ['apiKey'])) throw invalid();
  } else if (input.action !== 'save' || !shape(input, ['action', 'expectedRevision', 'name', 'baseUrl', 'models'], ['id', 'apiKey', 'protocol', 'billing']) ||
      Object.hasOwn(input, 'billing') && !validBilling(input.billing) ||
      Object.hasOwn(input, 'id') && !providerId(input.id)) throw invalid();
  return {
    action: 'save', legacy, expectedRevision: input.expectedRevision, id: legacy ? 'legacy' : input.id,
    billing: input.billing,
    baseUrl: endpoint(input.baseUrl), rawEndpoint: input.baseUrl,
    protocol: Object.hasOwn(input, 'protocol') ? checkedProtocol(input.protocol) : undefined,
    models: legacy ? [label(input.model)] : modelsList(input.models),
    name: legacy ? undefined : providerName(input.name),
    apiKey: Object.hasOwn(input, 'apiKey') ? credential(input.apiKey) : undefined,
  };
}
function changedProfile(state, change, old) {
  const { baseUrl } = change;
  const protocol = change.protocol ?? old?.protocol ?? defaultApiProtocol;
  const sameEndpoint = sameBinding(old, { baseUrl, protocol });
  if (change.legacy && protocol !== defaultApiProtocol) throw fault('reader_api_conflict');
  checkBaseBinding(baseUrl, sameEndpoint);
  // A frozen reader manages one model. It cannot authorize moving unseen sibling models.
  if (change.legacy && old?.models.some(model => model !== old.legacyModel) && !sameEndpoint) throw fault('reader_api_conflict');
  if (change.apiKey === undefined && (!sameEndpoint || change.legacy && !old.legacyModel)) throw fault('reader_api_key_required');
  const apiKey = change.apiKey ?? old.apiKey;
  if (!change.legacy) {
    const profile = { id: old?.id ?? randomUUID(), name: change.name, baseUrl, models: change.models, apiKey };
    if (protocol !== defaultApiProtocol) profile.protocol = protocol;
    if (change.billing) profile.billing = change.billing;
    if (old?.legacyModel && change.models.includes(old.legacyModel)) profile.legacyModel = old.legacyModel;
    return profile;
  }
  const [model] = change.models;
  const others = state.providers.filter(profile => profile.id !== 'legacy');
  const name = old && (sameEndpoint || old.name !== defaultLegacyName(old.baseUrl)) ? old.name : defaultLegacyName(baseUrl, others);
  if (old?.models.includes(model) && model !== old.legacyModel) throw fault('reader_api_conflict');
  const models = old?.legacyModel ? old.models.map(entry => entry === old.legacyModel ? model : entry) : [...(old?.models ?? []), model];
  return { id: 'legacy', name, baseUrl, models, apiKey, legacyModel: model, ...(sameEndpoint && old.billing ? { billing: old.billing } : {}) };
}
function applyChange(state, change, protectedKeys) {
  const old = state.providers.find(provider => provider.id === change.id);
  // The old unconfigured response can only express revision zero.
  const expected = change.legacy && !old?.legacyModel ? 0 : state.revision;
  if (expected !== change.expectedRevision || change.id && !old && !change.legacy) throw fault('reader_api_conflict');
  let providers;
  if (change.action === 'remove') {
    providers = state.providers.filter(profile => profile.id !== change.id);
  } else {
    const profile = changedProfile(state, change, old);
    providers = old ? state.providers.map(entry => entry.id === old.id ? profile : entry) : [...state.providers, profile];
  }
  validateProviders(providers, protectedKeys, state.providers, change.rawEndpoint);
  if (isDeepStrictEqual(state.providers, providers)) return state;
  const revision = state.revision + 1;
  if (!validRevision(revision)) throw fault('reader_api_storage');
  return { schemaVersion: change.legacy && state.schemaVersion === 1 ? 1 : 2, revision, providers };
}

const queues = new Map();
// SQLite's OS lock covers the revision check and atomic replacement across Bridge processes.
// An interrupted writer releases the lock on exit. The coordinator contains no profile data.
async function acquireProfileWriter(directory) {
  const path = join(directory, 'writer.sqlite');
  try {
    const handle = await open(path, 'wx', 0o600);
    try { await restrictPrivatePath(path, false); } finally { await handle.close(); }
  } catch (error) { if (error.code !== 'EEXIST') throw error; }
  await verifyPrivatePath(path, false);
  const info = await lstat(path);
  if (info.nlink !== 1 || process.getuid && info.uid !== process.getuid()) throw fault('reader_api_storage');
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path, { timeout: 0 });
  try {
    db.exec('BEGIN IMMEDIATE');
    return db;
  } catch (error) {
    db.close();
    if ([5, 6].includes(error.errcode & 255)) throw fault('reader_api_conflict');
    throw error;
  }
}
export function createReaderApiSettings(directory, protectedKeys = () => []) {
  const file = join(directory, 'profile.json');
  async function checkDirectory(create = false) {
    const fresh = create && await mkdir(directory, { recursive: true, mode: 0o700 });
    if (fresh) await restrictPrivatePath(directory, true);
    else await verifyPrivatePath(directory, true);
    if (process.getuid && (await lstat(directory)).uid !== process.getuid()) throw fault('reader_api_storage');
  }
  async function readState(knownKeys = protectedKeys()) {
    try {
      await checkDirectory();
      await verifyPrivatePath(file, false);
      const fd = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
      try {
        const info = await fd.stat();
        if (!info.isFile() || info.nlink !== 1 || info.size > fileLimit ||
            process.getuid && (info.uid !== process.getuid() || (info.mode & 0o077) !== 0)) throw fault('reader_api_storage');
        const bytes = await fd.readFile();
        if (bytes.length > fileLimit) throw fault('reader_api_storage');
        const record = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
        if (record?.schemaVersion === 1 && bytes.length > legacyLimit) throw fault('reader_api_storage');
        return decodeRecord(record, knownKeys);
      } finally { await fd.close(); }
    } catch (error) {
      if (error?.code === 'ENOENT') return { schemaVersion: 1, revision: 0, providers: [] };
      throw fault('reader_api_storage');
    }
  }
  async function persist(state) {
    let record = state;
    if (state.schemaVersion === 1) {
      const { baseUrl, legacyModel: model, apiKey } = legacyProfile(state);
      record = { schemaVersion: 1, revision: state.revision, baseUrl, model, apiKey };
    }
    const bytes = Buffer.from(JSON.stringify(record));
    if (bytes.length > (record.schemaVersion === 1 ? legacyLimit : fileLimit)) throw invalid();
    const stage = join(directory, '.' + randomUUID() + '.tmp');
    try {
      const fd = await open(stage, 'wx', 0o600);
      try {
        await restrictPrivatePath(stage, false);
        await fd.writeFile(bytes);
        await fd.sync();
      } finally { await fd.close(); }
      await rename(stage, file);
      if (process.platform !== 'win32') {
        const parent = await open(directory, 'r');
        try { await parent.sync(); } finally { await parent.close(); }
      }
      const saved = await readState();
      if (!isDeepStrictEqual(saved, state)) throw fault('reader_api_storage');
    } finally { await unlink(stage).catch(() => {}); }
  }
  async function write(input, legacy) {
    const change = parseChange(input, legacy);
    await checkDirectory(true);
    const writer = await acquireProfileWriter(directory);
    try {
      const prior = await readState();
      const next = applyChange(prior, change, protectedKeys());
      if (next !== prior) await persist(next);
      return legacy ? legacySummary(next) : providerSummary(next);
    } finally { writer.close(); }
  }
  async function enqueue(input, legacy) {
    const previous = queues.get(file) ?? Promise.resolve();
    const job = previous.catch(() => {}).then(() => write(input, legacy));
    queues.set(file, job);
    try { return await job; } catch (error) { throw error instanceof SettingsFault ? error : fault('reader_api_storage'); }
    finally { if (queues.get(file) === job) queues.delete(file); }
  }
  async function readProfile() {
    const state = await readState(), profile = legacyProfile(state);
    return profile ? { revision: state.revision, baseUrl: profile.baseUrl, model: profile.legacyModel, apiKey: profile.apiKey } : null;
  }
  async function discovery(input) {
    if (!shape(input, ['expectedRevision', 'baseUrl'], ['protocol', 'id', 'apiKey']) || !validRevision(input.expectedRevision) ||
        Object.hasOwn(input, 'id') && !providerId(input.id)) throw invalid();
    const baseUrl = endpoint(input.baseUrl);
    const protocol = Object.hasOwn(input, 'protocol') ? checkedProtocol(input.protocol) : defaultApiProtocol;
    let apiKey = Object.hasOwn(input, 'apiKey') ? credential(input.apiKey) : undefined;
    const knownKeys = protectedKeys(), state = await readState(knownKeys);
    const old = state.providers.find(profile => profile.id === input.id);
    if (state.revision !== input.expectedRevision || input.id && !old) throw fault('reader_api_conflict');
    const unchanged = sameBinding(old, { baseUrl, protocol });
    checkBaseBinding(baseUrl, unchanged);
    if (apiKey === undefined) {
      if (unchanged) apiKey = old.apiKey;
      else if (!old && baseUrl.startsWith('http://')) apiKey = '';
      else throw fault('reader_api_key_required');
    }
    if (!apiKey && !baseUrl.startsWith('http://')) throw fault('reader_api_key_required');
    checkKeyBinding({ baseUrl, protocol, apiKey }, state.providers, knownKeys);
    const secrets = privateKeys(state.providers, knownKeys, apiKey);
    const host = new URL(baseUrl).host;
    if (secrets.some(secret => input.baseUrl.includes(secret) || baseUrl.includes(secret) || host.includes(secret.toLowerCase()))) throw invalid();
    return { baseUrl, protocol, apiKey, secrets };
  }
  return {
    readProfile, readProfiles: async () => (await readState()).providers, discovery,
    readSettings: async () => legacySummary(await readState()), saveSettings: input => enqueue(input, true),
    readProviders: async () => providerSummary(await readState()), updateProviders: input => enqueue(input, false),
  };
}
async function readInput(request, limit) {
  if (Number(request.headers['content-length']) > limit) { request.resume(); throw invalid(); }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > limit) { request.resume(); throw invalid(); }
    chunks.push(chunk);
  }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); }
  catch { throw invalid(); }
}
export { readInput as readProviderInput, SettingsFault as ReaderApiSettingsFault };
export async function handleReaderApiSettings(req, url, settings, send) {
  const path = url.pathname;
  if (path !== legacyRoute && path !== providersRoute) return false;
  const legacy = path === legacyRoute;
  try {
    if (!localPeer(req.socket.remoteAddress)) throw fault('reader_api_local');
    if (url.search || req.url !== path) throw invalid();
    if (req.method === 'GET') send(200, { data: legacy ? await settings.readSettings() : await settings.readProviders() });
    else if (req.method === 'POST') {
      const input = await readInput(req, legacy ? legacyLimit : providerInputLimit);
      send(200, { data: legacy ? await settings.saveSettings(input) : await settings.updateProviders(input) });
    } else send(405, { error: { code: 'method_not_allowed', message: 'Unsupported method' } });
  } catch (error) {
    const safe = error instanceof SettingsFault ? error : fault('reader_api_storage');
    send(safe.status, { error: { code: safe.code, message: safe.message } });
  }
  return true;
}
