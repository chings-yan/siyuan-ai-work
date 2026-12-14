import { randomUUID } from 'node:crypto';
import { assertLoopbackServeUrl, readServeToken } from './hermes-connections.mjs';
import { createGatewayClient } from './hermes-gateway-client.mjs';
import { digest, isObject, readingGenerationPrompt, slug } from './reader-map-a2a-protocol.mjs';
import { safeReadingText } from './reader-model-completions.mjs';

// These official builds register the profile-scoped, sessionless llm.oneshot on both
// dispatchers. Their gateway.capabilities advertises only per_session_exclusive_submit.
// /api/health reports the booted commit. An unknown build needs its own protocol evidence.
const releaseCommits = {
  '0.22.3': '5b147ab036d6d19131bff8d20701b5001eab844a',
  '0.22.4': '4d04303818b61bf3aa09278af48356315515965b',
  '0.22.5': 'bf0203a794a07aac3ff764972ab9087baa4e4f4e',
  '0.22.6': 'f0d94882e89ab8d4098b5bb2f166adfb9ee0a0ab',
  '0.22.7': 'b200f5bc60e31588ba2cb60e288029c4a54ba5fa',
  '0.23.0': '2bd378ed1b8d6bf2192cb26e0a55ff3091e6bd19',
  '0.23.1': '3b421578588243f920886e6fe79a6faa87ea026e',
  '0.23.2': 'ae2a81ccc00e9b7c06301523e5bb09608397149c',
  '0.23.3': 'caafe5389ae585ef77387a962aee05b1bcf17029',
  '0.23.4': '8fc0374447313e276f6b9a2764bfc750190c966a',
  '0.23.5': 'a428f5344f777ccafe389c79d5b09384abef1437',
  '0.23.6': 'a6d60eda2aa6d0bf59189a79647ca8e35600a141',
};
const responseLimit = 524288;
const failure = readerState => Object.assign(new Error('Hermes Serve 阅读服务无法核对'), { readerState });
const stateOf = error => error?.readerState || error?.readerFailure || 'unreachable';
const boundedText = (value, max, empty = false) => typeof value === 'string' && value.length <= max &&
  value.isWellFormed() && (empty || !!value.trim()) && !/[\x00-\x1f\x7f]/.test(value);

async function connectionSettings(connection, secrets) {
  if (!connection || connection.kind !== 'serve' || !connection.tokenFile) throw failure('unconfigured');
  let origin;
  try { origin = assertLoopbackServeUrl(connection.baseUrl).origin; } catch { throw failure('invalid'); }
  if (!slug(connection.id) || typeof connection.profile !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(connection.profile) ||
      connection.profile === 'current' || typeof connection.tokenFile !== 'string') throw failure('invalid');
  const { id, profile, tokenFile } = connection;
  const token = await readServeToken({ tokenFile });
  if (!token) throw failure('unconfigured');
  if (!/^[!-~]{1,4096}$/.test(token) || secrets.includes(token) ||
      [id, profile, origin].some(field => [...secrets, token].some(secret => secret && field.includes(secret)))) throw failure('invalid');
  return { connection: { id, kind: 'serve', profile, baseUrl: origin + '/', tokenFile }, config: { origin, token } };
}

async function getJson(origin, path, fetchImpl, signal, token) {
  signal.throwIfAborted();
  const headers = { Accept: 'application/json' };
  if (token) headers['X-Hermes-Session-Token'] = token;
  const response = await fetchImpl(new URL(path, origin), { method: 'GET', headers, redirect: 'manual', signal });
  try {
    if (response.status === 401 || response.status === 403) throw failure('unauthorized');
    if (response.redirected || response.status >= 300 && response.status < 400) throw failure('invalid');
    if (response.status === 404 || response.status === 405) throw failure('unsupported');
    if (!response.ok) throw failure('unreachable');
    if (!response.body || Number(response.headers.get('Content-Length')) > responseLimit) throw failure('invalid');
    const chunks = []; let length = 0;
    for await (const chunk of response.body) {
      length += chunk.byteLength;
      if (length > responseLimit) throw failure('invalid');
      chunks.push(Buffer.from(chunk));
    }
    signal.throwIfAborted();
    try { return JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(Buffer.concat(chunks))); }
    catch { throw failure('invalid'); }
  } finally { if (response.body && !response.bodyUsed) await response.body.cancel().catch(() => {}); }
}

function taskRoute(directory) {
  if (!isObject(directory?.main) || !Array.isArray(directory.tasks) || directory.tasks.length > 1024) throw failure('invalid');
  const matches = directory.tasks.filter(row => row?.task === 'review');
  if (!matches.length) throw failure('unsupported');
  const [row] = matches, main = directory.main;
  if (matches.length !== 1 || !boundedText(row.provider,256) || !boundedText(row.model,512,true) ||
      !boundedText(row.base_url,4096,true) || !boundedText(main.provider,256,true) || !boundedText(main.model,512,true)) throw failure('invalid');
  const inheritsProvider = ['auto', 'main'].includes(row.provider);
  const provider = inheritsProvider ? main.provider : row.provider;
  return { provider: ['auto','main'].includes(provider) ? '' : provider, row, main,
    assignment: [row.provider, row.model, row.base_url, ...(inheritsProvider ? [main.provider, main.model] : [])] };
}

// The review slot controls llm.oneshot. Neither a chat session nor the main
// model's effort describes this request. Never put these display fields in an identity.
const efforts = ['none','minimal','low','medium','high','xhigh','max','ultra'];
function publicModel(value, secrets) {
  return typeof value === 'string' && value.length <= 160 &&
    /^[a-z0-9][a-z0-9_.+~:-]*(?:\/[a-z0-9][a-z0-9_.+~:-]*)*$/i.test(value) &&
    !/(?:^|\/)(?:sk-|key-|bearer|eyJ|token-|[a-f0-9]{32,}|[A-Za-z0-9_-]{60,})/i.test(value) &&
    safeReadingText(value,secrets);
}
async function localReadingDetails({provider,row,main}, client, secrets, signal, budget) {
  const route = row.provider === 'auto' ? 'auto' : row.provider === 'main' ? 'main' : 'pinned';
  const configured = row.reasoning_effort;
  const details = {route};
  if (configured === null || efforts.includes(configured)) details.configured = configured;
  const model = row.model || (route === 'pinned' ? '' : main.model);
  if (!publicModel(model,secrets)) return details;
  details.model = model;
  // A custom endpoint may use the very same model id as a different provider.
  if (row.base_url || !provider || !client.readerModelOptions || budget < 100) return details;
  const optional = AbortSignal.any([signal,AbortSignal.timeout(Math.min(1800,budget))]);
  try {
    const inventory = await client.readerModelOptions(optional);
    if (!Array.isArray(inventory?.providers) || inventory.providers.length > 512) return details;
    const matches = inventory.providers.filter(p => p?.slug === provider);
    if (matches.length !== 1 || !Array.isArray(matches[0].models) || !matches[0].models.includes(model)) return details;
    const caps = matches[0].capabilities;
    if (!isObject(caps) || !Object.hasOwn(caps,model)) return details;
    const entry = caps[model];
    if (entry?.reasoning === false) return {...details, unsupported:true};
    const declared = entry?.reasoning_efforts;
    if (Array.isArray(declared) && declared.length <= 32) {
      const levels = efforts.filter(level => declared.includes(level) || (level === 'none' && entry.can_disable_reasoning === true));
      if (levels.length) details.levels = levels;
    }
  } catch { /* Optional metadata should never make a verified route unusable. */ }
  return details;
}

// The native protocol has a separate, authenticated owner handshake. It does
// not use the legacy standalone Serve release/credential agreement.
async function withLocalSource(options, timeoutMs, expected, action) {
  const controller = new AbortController(), { signal } = controller;
  const deadline = Date.now()+timeoutMs;
  let live;
  const timer = setTimeout(() => { controller.abort(); live?.client.close(); }, timeoutMs);
  try {
    live = await options.localGateway.open(expected?.descriptor.installId,signal);
    const {client,origin,http,installId,profilePath} = live;
    const route = taskRoute(await getJson(origin,'/api/model/auxiliary?profile=default',http,signal));
    const runtime = await client.readerRuntime(route.provider,signal);
    if (runtime?.ok === false) throw failure('empty');
    if (runtime?.ok !== true || !boundedText(runtime.provider,256) ||
        runtime.profile != null && runtime.profile !== 'default' ||
        runtime.model != null && !boundedText(runtime.model,512,true)) throw failure('invalid');
    const identity = digest(JSON.stringify(['hermes-local-oneshot-v1',installId,profilePath,
      'review',route.assignment,runtime.provider,runtime.model]));
    if (expected && expected.identity !== identity) throw failure('invalid');
    const descriptor = {agentId:'hermes-serve-'+identity.slice(0,32),name:'本机 Hermes · 默认模型',
      profile:'default',connectionId:'reader-hermes',installId};
    signal.throwIfAborted();
    const localModel = options.withDetails && !expected ?
      await localReadingDetails(route,client,options.secrets,signal,deadline-Date.now()-150) : undefined;
    signal.throwIfAborted();
    return await action({descriptor,identity,config:{},local:true,...(localModel?{localModel}:{})},client,signal);
  } finally { clearTimeout(timer); controller.abort(); live?.client.close(); }
}

async function withSource(connection, options, timeoutMs, expected, action) {
  if (options.localGateway) return withLocalSource(options, timeoutMs, expected, action);
  const { fetchImpl, gatewayFactory, secrets } = options, controller = new AbortController(), { signal } = controller;
  let client, timer;
  const deadline = new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(failure('unreachable')); }, timeoutMs); });
  const inspect = async () => {
    const {connection: selected, config} = await connectionSettings(connection, secrets);
    const {origin, token} = config, {id, profile} = selected;
    if (expected && (expected.config.token !== token || expected.config.origin !== origin)) throw failure('invalid');
    const read = (path, credential) => getJson(origin, path, fetchImpl, signal, credential);
    const health = await read('/api/health');
    const version = typeof health?.version === 'string' ? health.version.replace(/^v/, '') : '';
    if (health?.ok !== true || !Object.hasOwn(releaseCommits, version) || releaseCommits[version] !== health.commit ||
        typeof health.displayVersion !== 'string' || health.displayVersion.includes('.dirty')) throw failure('unsupported');
    const status = await read('/api/status');
    if (!slug(status?.install_id)) throw failure('invalid');
    const installId = status.install_id;
    if ([...secrets,token].some(secret => secret && installId.includes(secret))) throw failure('invalid');
    const route = taskRoute(await read('/api/model/auxiliary?profile=' + encodeURIComponent(profile), token));
    signal.throwIfAborted();
    client = gatewayFactory({connection:selected, profile, token, fetchImpl, timeoutMs});
    if (typeof client?.readerProfiles !== 'function' || typeof client.readerRuntime !== 'function' ||
        typeof client.readerOneshot !== 'function') throw failure('unsupported');
    let roster;
    try { roster = await client.readerProfiles(signal); }
    catch (error) {
      if (error?.readerFailure || signal.aborted) throw error;
      // The WebSocket API can hide the HTTP status of a refused upgrade. This
      // token-gated read separates an invalid credential from lost connectivity.
      try { await read('/api/host/identity', token); }
      catch (check) { if (check.readerState === 'unauthorized') throw check; }
      throw error;
    }
    if (roster?.install_id !== installId || !Array.isArray(roster.profiles) || roster.profiles.length > 1024) throw failure('invalid');
    const matches = roster.profiles.filter(row => row?.name === profile);
    if (!matches.length) throw failure('empty');
    if (matches.length !== 1 || !boundedText(matches[0].path,4096)) throw failure('invalid');
    signal.throwIfAborted();
    const runtime = await client.readerRuntime(route.provider, signal);
    if (runtime?.ok === false) throw failure('empty');
    if (runtime?.ok !== true || !boundedText(runtime.provider,256) || runtime.profile != null && runtime.profile !== profile ||
        runtime.model != null && !boundedText(runtime.model,512,true)) throw failure('invalid');
    const current = await connectionSettings(connection, secrets);
    if (JSON.stringify(selected) !== JSON.stringify(current.connection) || token !== current.config.token) throw failure('invalid');
    const identity = digest(JSON.stringify(['hermes-serve-oneshot-v1',id,origin,installId,profile,matches[0].path,
      'review',route.assignment,runtime.provider]));
    if (expected && expected.identity !== identity) throw failure('invalid');
    const descriptor = {agentId:'hermes-serve-' + identity.slice(0,32), name:'Hermes Serve · 单次生成', profile,
      connectionId:'reader-hermes', installId};
    signal.throwIfAborted();
    return action({descriptor,identity,config}, client, signal);
  };
  try { return await Promise.race([inspect(), deadline]); }
  finally { clearTimeout(timer); controller.abort(); client?.close(); }
}

function errorResult(state) {
  const code = { unauthorized:'reader_hermes_auth', unsupported:'reader_hermes_unsupported', rejected:'reader_hermes_rejected' }[state];
  return {state:'error', code:code || 'reader_hermes_unverified'};
}

export async function discoverServeReader(connection, { localGateway, fetchImpl = fetch, gatewayFactory = ({connection, token, timeoutMs}) =>
  createGatewayClient({baseUrl:connection.baseUrl, profile:connection.profile, token, fetchImpl, timeoutMs}), timeoutMs = 5000,
  secrets = [], capability, withDetails = false } = {}) {
  const options = {localGateway, withDetails, fetchImpl, gatewayFactory, secrets:[...new Set([...secrets,capability].filter(Boolean))]};
  let agent;
  try { agent = await withSource(connection, options, timeoutMs, null, source => source); }
  catch (error) {
    const state = stateOf(error);
    return {state:state === 'rejected' ? 'invalid' : state, agents:[]};
  }
  async function send(body, runTimeoutMs, privateCredentials = []) {
    let dispatched = false;
    try {
      const protectedStrings = [...new Set([...options.secrets, ...privateCredentials, agent.config.token].filter(Boolean))];
      const { instructions, material } = readingGenerationPrompt(body);
      if (!safeReadingText(material, protectedStrings)) throw failure('invalid');
      return await withSource(connection, options, runTimeoutMs, agent, async (_, client, signal) => {
        dispatched = true;
        const result = await client.readerOneshot(instructions, material, {signal, timeoutMs:runTimeoutMs});
        const text = result?.text;
        if (!isObject(result) || Object.keys(result).length !== 1 || typeof text !== 'string' || !text.isWellFormed() ||
            !text.trim() || Buffer.byteLength(text) > 131072 || !safeReadingText(text, protectedStrings, true)) throw failure('invalid');
        return {state:'complete', taskId:randomUUID(), output:text, generatedAt:new Date().toISOString()};
      });
    } catch (error) {
      const state = stateOf(error);
      return dispatched && state === 'unreachable' ? null : errorResult(state);
    }
  }
  return {state:'ready', agents:[{...agent,send}]};
}
