import { assertLoopbackServeUrl } from './hermes-connections.mjs';
import { digest, isObject } from './reader-map-a2a-protocol.mjs';
import { readModelJson, requestModelCompletion } from './reader-model-completions.mjs';
import {readerReasoningChoices} from './reader-reasoning.mjs';

const modelPath = '/api/ekko-studio/models/v1';
const failure = (state, code = 'invalid_response') => Object.assign(new Error('Studio reader discovery failed'), { state, code });
const label = (value, max = 256) => typeof value === 'string' && value.length <= max && value.trim() === value &&
  Boolean(value) && value.isWellFormed() && !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(value);

// Report a small allowlist of transport facts, never upstream messages, URLs or credentials.
function transportCode(error, signal, depth = 0) {
  if (signal.aborted) return 'timeout';
  if (depth > 3) return 'network_error';
  if (error?.code === 'ECONNREFUSED') return 'connection_refused';
  if (['ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT'].includes(error?.code)) return 'timeout';
  return error?.cause ? transportCode(error.cause, signal, depth + 1) : 'network_error';
}

async function studioJson(fetchImpl, origin, path, token, signal, check) {
  let response;
  try {
    try {
      response = await fetchImpl(origin + path, { method: 'GET', redirect: 'manual', signal,
        headers: { Accept: 'application/json', Authorization: 'Bearer ' + token } });
    } catch (error) { throw failure('unreachable', transportCode(error, signal)); }
    check.httpStatus = response.status;
    if ([401, 403].includes(response.status)) throw failure('unauthorized', 'unauthorized');
    if ([404, 405, 501].includes(response.status)) throw failure('unsupported', 'unsupported');
    if (response.redirected || response.status >= 300 && response.status < 400) throw failure('invalid');
    if (response.status !== 200) throw failure('unreachable', 'http_error');
    try { return await readModelJson(response, 1024 * 1024); }
    catch { throw failure(signal.aborted ? 'unreachable' : 'invalid', signal.aborted ? 'timeout' : 'invalid_response'); }
  } finally {
    if (response?.body && !response.bodyUsed) await response.body.cancel().catch(() => {});
  }
}

export async function discoverStudioReader(connection, { studioBase, tokenProvider, fetchImpl = fetch, timeoutMs = 10000, secrets = [], capability }) {
  const budget = Number.isSafeInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= 120000 ? timeoutMs : 10000;
  const controller = new AbortController();
  const checks = [];
  const elapsed = start => Math.min(120000, Math.max(0, Date.now() - start));
  async function checked(stage, run) {
    const check = { stage, start: Date.now() }; checks.push(check);
    try { const result = await run(check); check.code = 'ok'; return result; }
    catch (error) { check.code = error?.state ? error.code : 'internal_error'; check.failureState = error?.state; throw error; }
    finally { check.elapsedMs = elapsed(check.start); }
  }
  function result(state, agents = []) {
    if (state !== 'ready' && state !== 'empty') {
      // A later timeout must not hide an already observed auth or protocol rejection.
      const failed = [state, ...checks.map(check => check.failureState)];
      state = ['unauthorized', 'invalid', 'unreachable', 'unsupported', 'unconfigured'].find(value => failed.includes(value)) ?? state;
    }
    // Snapshot before aborting in-flight reads: late completions must not mutate the report.
    return { state, agents, diagnostic: { kind: 'studio', state, timeoutMs: budget,
      checks: checks.map(check => ({ stage: check.stage, code: check.code ?? 'timeout',
        elapsedMs: check.elapsedMs ?? elapsed(check.start),
        ...(Number.isInteger(check.httpStatus) && check.httpStatus >= 100 && check.httpStatus <= 599 ? { httpStatus: check.httpStatus } : {}) })) } };
  }
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(failure('unreachable', 'timeout')); }, budget);
  });
  async function read() {
    const origin = await checked('configuration', () => {
      try { return assertLoopbackServeUrl(studioBase).origin; }
      catch { throw failure('invalid', 'invalid_configuration'); }
    });
    const token = await checked('credential', async () => {
      let value;
      try { value = await tokenProvider(); }
      catch { throw failure('unreachable', 'credential_read_failed'); }
      if (!value) throw failure('unconfigured', 'unconfigured');
      if (typeof value !== 'string' || !/^[!-~]{1,8192}$/.test(value) || value === capability) throw failure('invalid', 'invalid_configuration');
      return value;
    });
    const protectedValues = [...secrets, token].filter(Boolean);
    const publicLabel = value => label(value) && !protectedValues.some(secret => value.includes(secret));
    if (!publicLabel(connection.id) || !publicLabel(connection.profile)) {
      checks[0].code = 'invalid_configuration'; throw failure('invalid', 'invalid_configuration');
    }
    const readJson = (path, check) => studioJson(fetchImpl, origin, path, token, controller.signal, check);
    // These independent read-only endpoints share one credential snapshot and one deadline.
    // Waiting for the model list before identity used to consume the short chat-probe budget.
    const reads = await Promise.allSettled([
      checked('models', async check => {
        const listing = await readJson(modelPath + '/models', check);
        // A truncated or ambiguous catalog cannot identify a generation target.
        if (!isObject(listing) || listing.object !== 'list' || listing.has_more !== false ||
            !Array.isArray(listing.data) || listing.data.length > 2048) throw failure('invalid');
        const ids = new Set(), models = [];
        for (const row of listing.data) {
          if (!isObject(row) || row.object !== 'model' || !publicLabel(row.id) || !/^[^/]+\/.+$/.test(row.id) || ids.has(row.id) || !publicLabel(row.owned_by) ||
              row.api_mode !== null && !publicLabel(row.api_mode) || typeof row.responses_supported !== 'boolean') throw failure('invalid');
          ids.add(row.id);
          if (row.responses_supported) models.push(row);
        }
        return models;
      }),
      checked('account', async check => {
        const me = await readJson('/api/auth/me', check);
        if (!Number.isSafeInteger(me?.user?.id) || me.user.id <= 0) throw failure('invalid');
        return me;
      }),
      checked('device', async check => {
        const device = await readJson('/api/devices/link-info', check);
        if (!publicLabel(device?.device_id)) throw failure('invalid');
        return device;
      }),
    ]);
    const rejected = reads.filter(read => read.status === 'rejected');
    if (rejected.length) throw rejected[0].reason;
    const [models, me, device] = reads.map(read => read.value);
    if (!models.length) return result('empty');

    // The short-lived Studio JWT rotates. The authenticated account and the device at this
    // loopback endpoint are stable across renewal; a new account or installation retires its choices.
    const agents = models.flatMap(row => {
      const identity = digest(JSON.stringify(['studio-reader-model-v1', connection.id, connection.profile, origin,
        device.device_id, me.user.id, row.id, row.owned_by, row.api_mode]));
      const descriptor = { agentId: 'hermes-studio-' + identity.slice(0, 32), name: 'Hermes Studio · ' + row.id,
        connectionId: 'reader-hermes', profile: connection.profile, installId: null };
      const target = { descriptor, model: row.id, config: { origin: origin + modelPath, token } };
      return readerReasoningChoices({...target, identity},row).map(choice=>({...choice,
        send:(body,timeoutMs,secrets)=>requestModelCompletion(fetchImpl,choice,body,timeoutMs,secrets)}));
    });
    return result('ready', agents);
  }
  try { return await Promise.race([read(), deadline]); }
  catch (error) { return result(error?.state || 'unreachable'); }
  finally { clearTimeout(timer); controller.abort(); }
}
