import { assertLoopbackServeUrl } from './hermes-connections.mjs';
import { digest, isObject } from './reader-map-a2a-protocol.mjs';
import { readModelJson, requestModelCompletion } from './reader-model-completions.mjs';

const modelPath = '/api/ekko-studio/models/v1';
const failure = state => Object.assign(new Error('Studio reader discovery failed'), { state });
const label = (value, max = 256) => typeof value === 'string' && value.length <= max && value.trim() === value &&
  Boolean(value) && value.isWellFormed() && !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(value);

async function studioJson(fetchImpl, origin, path, token, signal) {
  let response;
  try {
    response = await fetchImpl(origin + path, { method: 'GET', redirect: 'manual', signal,
      headers: { Accept: 'application/json', Authorization: 'Bearer ' + token } });
    if ([401, 403].includes(response.status)) throw failure('unauthorized');
    if ([404, 405, 501].includes(response.status)) throw failure('unsupported');
    if (response.redirected || response.status >= 300 && response.status < 400) throw failure('invalid');
    if (response.status !== 200) throw failure('unreachable');
    try { return await readModelJson(response, 1024 * 1024); }
    catch { throw failure(signal.aborted ? 'unreachable' : 'invalid'); }
  } finally {
    if (response?.body && !response.bodyUsed) await response.body.cancel().catch(() => {});
  }
}

export async function discoverStudioReader(connection, { studioBase, tokenProvider, fetchImpl, timeoutMs, secrets, capability }) {
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(failure('unreachable')); }, timeoutMs);
  });
  async function read() {
    let origin;
    try { origin = assertLoopbackServeUrl(studioBase).origin; }
    catch { throw failure('invalid'); }
    const token = await tokenProvider();
    if (!token) return { state: 'unconfigured', agents: [] };
    if (typeof token !== 'string' || !/^[!-~]{1,8192}$/.test(token) || token === capability) throw failure('invalid');
    const protectedValues = [...secrets, token].filter(Boolean);
    const publicLabel = value => label(value) && !protectedValues.some(secret => value.includes(secret));
    if (!publicLabel(connection.id) || !publicLabel(connection.profile)) throw failure('invalid');
    const readJson = path => studioJson(fetchImpl, origin, path, token, controller.signal);
    const listing = await readJson(modelPath + '/models');
    // Studio returns a complete account-scoped catalog. A truncated list cannot identify a model unambiguously.
    if (!isObject(listing) || listing.object !== 'list' || listing.has_more !== false ||
        !Array.isArray(listing.data) || listing.data.length > 2048) throw failure('invalid');
    const ids = new Set(), models = [];
    for (const row of listing.data) {
      if (!isObject(row) || row.object !== 'model' || !publicLabel(row.id) || !/^[^/]+\/.+$/.test(row.id) || ids.has(row.id) || !publicLabel(row.owned_by) ||
          row.api_mode !== null && !publicLabel(row.api_mode) || typeof row.responses_supported !== 'boolean') throw failure('invalid');
      ids.add(row.id);
      if (row.responses_supported) models.push(row);
    }
    if (!models.length) return { state: 'empty', agents: [] };

    // The short-lived Studio JWT rotates. The authenticated account and the device at this
    // loopback endpoint are stable across renewal; a new account or installation retires its choices.
    const [me, device] = await Promise.all([readJson('/api/auth/me'), readJson('/api/devices/link-info')]);
    if (!Number.isSafeInteger(me?.user?.id) || me.user.id <= 0 || !publicLabel(device?.device_id)) throw failure('invalid');
    const agents = models.map(row => {
      const identity = digest(JSON.stringify(['studio-reader-model-v1', connection.id, connection.profile, origin,
        device.device_id, me.user.id, row.id, row.owned_by, row.api_mode]));
      const descriptor = { agentId: 'hermes-studio-' + identity.slice(0, 32), name: 'Hermes Studio · ' + row.id,
        connectionId: 'reader-hermes', profile: connection.profile, installId: null };
      const target = { descriptor, model: row.id, config: { origin: origin + modelPath, token } };
      return { ...target, identity, send: (body, timeoutMs, secrets) => requestModelCompletion(fetchImpl, target, body, timeoutMs, secrets) };
    });
    return { state: 'ready', agents };
  }
  try { return await Promise.race([read(), deadline]); }
  catch (error) { return { state: error?.state || 'unreachable', agents: [] }; }
  finally { clearTimeout(timer); controller.abort(); }
}
