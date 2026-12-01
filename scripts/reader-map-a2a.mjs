import { createHmac, randomUUID } from 'node:crypto';
import { MapFault, configuration, discover, rpc, mapPrompt, reviewPrompt, checkTask, taskOutput, digest, sha256, isObject, slug, taskKey } from './reader-map-a2a-protocol.mjs';
import { operationFiles } from './reader-map-a2a-store.mjs';
import { apiConnectionId, readApiAgent, readApiResult, ReaderApiFault, safeReadingText, sendApiCompletion } from './reader-model-completions.mjs';

const AGENTS = '/reader/map-agents';
const apiCatalogMedia = 'application/vnd.hermes-workbench.reader-model-api+json';
function wantsApiAgent(accept = '') {
  return accept.toLowerCase().split(',').some(range => {
    const [type, ...parameters] = range.trim().split(/\s*;\s*/);
    if (type !== apiCatalogMedia) return false;
    const quality = parameters.find(p => /^q\s*=/.test(p));
    if (quality === undefined) return true;
    const match = /^q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.exec(quality);
    return match !== null && Number(match[1]) > 0;
  });
}
const reviewVersions = [1, 2, 3];
const articleRequestLimit = 400_000;
const runRoutes = new Map([
  ['/reader/map-runs', { review: false, submit: true }],
  ['/reader/map-runs/inspect', { review: false, submit: false }],
  ['/reader/review-runs', { review: true, submit: true }],
  ['/reader/review-runs/inspect', { review: true, submit: false }],
]);
const idFields = ['operationId', 'sourceId', 'sourceDigest', 'agentId', 'agentIdentity'];
const docId = value => typeof value === 'string' && /^\d{14}-[a-z0-9]{7}$/.test(value);
const hasSecret = (value, secrets) => secrets.some(secret => secret && value.includes(secret));
const noteBinding = value => value.reviewVersion === 3 ? { notesDigest: value.notesDigest } : {};
function runScope(value) {
  if (value.reviewVersion !== undefined) return { reviewVersion: value.reviewVersion, ...noteBinding(value) };
  if (value.qualityVersion === 2) return { qualityVersion: 2, focusDigest: value.focusDigest };
  return {};
}

async function requestBody(req, { review, submit }) {
  // Up to 90,000 UTF-16 code units of article and notes may arrive as JSON Unicode escapes.
  const limit = !submit ? 4096 : review ? 600_000 : articleRequestLimit;
  if (Number(req.headers['content-length']) > limit) throw new MapFault('reader_map_too_large');
  let bytes = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > limit) { req.resume(); throw new MapFault('reader_map_too_large'); }
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); }
  catch { throw new MapFault(bytes > articleRequestLimit ? 'reader_map_too_large' : 'reader_map_invalid'); }
  const withNotes = review && body?.reviewVersion === 3;
  if (!withNotes && bytes > articleRequestLimit) throw new MapFault('reader_map_too_large');
  if (!isObject(body)) throw new MapFault('reader_map_invalid');
  const quality = !review && body.qualityVersion === 2;
  const fields = submit ? [...idFields, 'sourceTitle', 'text'] : [...idFields];
  if (Object.hasOwn(body, 'connectionId')) {
    if (body.connectionId !== apiConnectionId || body.agentId !== 'reader-api') throw new MapFault('reader_map_invalid');
    fields.push('connectionId');
  }
  if (review) {
    if (!reviewVersions.includes(body.reviewVersion)) throw new MapFault('reader_map_invalid');
    fields.push('reviewVersion');
    if (withNotes) {
      if (!sha256(body.notesDigest)) throw new MapFault('reader_map_invalid');
      fields.push('notesDigest');
      if (submit) fields.push('notesText');
    }
  } else if (quality) {
    fields.push('qualityVersion', 'focusDigest');
    if (submit) fields.push('focus');
  }
  if (Object.keys(body).length !== fields.length || !fields.every(key => Object.hasOwn(body, key)) || quality && !sha256(body.focusDigest) ||
      !taskKey(body.operationId) || !docId(body.sourceId) || !sha256(body.sourceDigest) || !slug(body.agentId) || !sha256(body.agentIdentity)) throw new MapFault('reader_map_invalid');
  if (submit) {
    if (typeof body.text !== 'string' || !body.text.trim() || typeof body.sourceTitle !== 'string' || !body.sourceTitle.trim()) throw new MapFault('reader_map_invalid');
    if (body.text.length > 60000 || body.sourceTitle.length > 512) throw new MapFault('reader_map_too_large');
    if (!body.text.isWellFormed() || !body.sourceTitle.isWellFormed()) throw new MapFault('reader_map_invalid');
    if (digest(body.text) !== body.sourceDigest) throw new MapFault('reader_map_digest_mismatch');
    if (withNotes) {
      if (typeof body.notesText !== 'string' || !body.notesText.trim() || !body.notesText.isWellFormed()) throw new MapFault('reader_map_invalid');
      if (body.notesText.length > 30000) throw new MapFault('reader_map_too_large');
      if (digest(body.notesText) !== body.notesDigest) throw new MapFault('reader_map_digest_mismatch');
    }
    if (quality) {
      // UTF-8 hashing must address the same characters that JSON sends to the model.
      if (typeof body.focus !== 'string' || !body.focus.isWellFormed() || body.focus !== body.focus.trim() ||
          /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(body.focus)) throw new MapFault('reader_map_invalid');
      if (body.focus.length > 400) throw new MapFault('reader_map_too_large');
      if (digest(body.focus) !== body.focusDigest) throw new MapFault('reader_map_focus_mismatch');
    }
  }
  return body;
}

function boundCredential(intent, config, capability) {
  // A keyed, per-context binding detects a changed peer or pairing after restart.
  // The local journal never stores a bridge or A2A credential.
  const identity = [config.origin, config.token, intent.contextId, intent.workId, ...idFields.map(k => intent[k]), intent.profile];
  // Preserve the shipped review and map MAC layouts when opening an older journal.
  if (intent.reviewVersion !== undefined) identity.push('review', intent.reviewVersion);
  else if (intent.qualityVersion === 2) identity.push(intent.qualityVersion, intent.focusDigest);
  if (intent.reviewVersion === 3) identity.push(intent.notesDigest);
  if (intent.connectionId === apiConnectionId) identity.push('reader-api-connection', intent.connectionId);
  return createHmac('sha256', capability).update(JSON.stringify(identity)).digest('hex');
}
function checkIntent(intent, body, workId, config, capability) {
  const hasQuality = Object.hasOwn(intent, 'qualityVersion') || Object.hasOwn(intent, 'focusDigest');
  const invalidReview = Object.hasOwn(intent, 'reviewVersion') && (!reviewVersions.includes(intent.reviewVersion) || hasQuality);
  const invalidNotes = intent.reviewVersion === 3 ? !sha256(intent.notesDigest) : Object.hasOwn(intent, 'notesDigest');
  if (intent.version !== 1 || !taskKey(intent.contextId) || typeof intent.profile !== 'string' || !sha256(intent.binding) || invalidReview || invalidNotes ||
      Object.hasOwn(intent, 'connectionId') && intent.connectionId !== apiConnectionId ||
      hasQuality && (intent.qualityVersion !== 2 || !sha256(intent.focusDigest))) throw new MapFault('reader_map_storage');
  if (intent.workId !== workId || idFields.some(k => intent[k] !== body[k]) || intent.connectionId !== body.connectionId || intent.reviewVersion !== body.reviewVersion ||
      intent.notesDigest !== body.notesDigest || intent.qualityVersion !== body.qualityVersion || intent.focusDigest !== body.focusDigest ||
      boundCredential(intent, config, capability) !== intent.binding) throw new MapFault('reader_map_scope');
}
function pending(intent, taskId = null) {
  const { workId, operationId, sourceId, sourceDigest, agentIdentity, agentId, profile, contextId } = intent;
  return { state: 'pending', workId, operationId, sourceId, sourceDigest, agentIdentity, contextId, taskId, ...runScope(intent),
    agent: { agentId, profile, connectionId: intent.connectionId ?? 'hermes-a2a-local', installId: null } };
}
async function bindTask(files, intent, taskId) {
  const { value } = await files.publish('task', { contextId: intent.contextId, taskId, ...noteBinding(intent) });
  if (value.contextId !== intent.contextId || value.taskId !== taskId || value.notesDigest !== intent.notesDigest) throw new MapFault('reader_map_unverified');
}

export function createReaderRunRoutes({ directory, capability, fetchImpl, timeoutMs = 5000, env = process.env, apiSettings, apiTimeoutMs = 180_000 }) {
  const rawUrl = env.HERMES_READER_A2A_URL, agentList = env.HERMES_READER_A2A_AGENTS, token = env.HERMES_READER_A2A_TOKEN;
  const privateCredentials = [capability, token];
  const protectedAgent = (descriptor, secrets) => [descriptor.agentId, descriptor.name, descriptor.profile].some(s => hasSecret(s, secrets));
  const checkedAgent = async (config, body, secrets) => {
    const [agent] = await discover(config, fetchImpl, body.agentId, timeoutMs);
    if (agent.identity !== body.agentIdentity || protectedAgent(agent.descriptor, secrets)) throw new MapFault('reader_map_agent_changed');
    return agent;
  };
  async function readback(config, agent, intent, files, taskId, secrets) {
    if (hasSecret(taskId, secrets)) throw new MapFault('reader_map_unverified');
    const task = await rpc(config, fetchImpl, agent, 'GetTask', { id: taskId }, timeoutMs);
    if (!task) return pending(intent, taskId);
    checkTask(task, intent.contextId, taskId);
    const ack = await files.read('ack');
    if (ack && (ack.contextId !== intent.contextId || ack.taskId !== taskId || ack.notesDigest !== intent.notesDigest || ack.state === 'unverified' ||
        !['TASK_STATE_SUBMITTED', 'TASK_STATE_WORKING'].includes(ack.state) && ack.state !== task.status?.state)) throw new MapFault('reader_map_unverified');
    const output = taskOutput(task);
    if (output === null) return pending(intent, taskId);
    const outputDigest = digest(output);
    if (!safeReadingText(output, secrets) || ack?.state === 'TASK_STATE_COMPLETED' && ack.outputDigest !== outputDigest) throw new MapFault('reader_map_unverified');
    const { value } = await files.publish('receipt', { contextId: intent.contextId, taskId, outputDigest, generatedAt: new Date().toISOString(), ...noteBinding(intent) });
    if (value.contextId !== intent.contextId || value.taskId !== taskId || value.outputDigest !== outputDigest || value.notesDigest !== intent.notesDigest ||
        typeof value.generatedAt !== 'string' || !Number.isFinite(Date.parse(value.generatedAt))) throw new MapFault('reader_map_unverified');
    return { ...pending(intent, taskId), state: 'complete', generatedAt: value.generatedAt, output };
  }
  async function inspect(config, agent, intent, files, secrets) {
    const known = await files.read('task') ?? await files.read('ack');
    if (known && (known.contextId !== intent.contextId || !taskKey(known.taskId) || known.notesDigest !== intent.notesDigest)) throw new MapFault('reader_map_storage');
    // The official task store treats the empty root slug and tenant as wildcards.
    // A root task is attributable only when its own SendMessage acknowledged that exact id.
    if (agent.tenant === null) return known ? readback(config, agent, intent, files, known.taskId, secrets) : pending(intent);
    const result = await rpc(config, fetchImpl, agent, 'ListTasks', { contextId: intent.contextId, pageSize: 2 }, timeoutMs);
    if (!Array.isArray(result.tasks) || result.nextPageToken !== '' || result.totalSize !== result.tasks.length || result.tasks.length > 1) throw new MapFault('reader_map_unverified');
    if (!result.tasks.length) return pending(intent, known?.taskId);
    const candidate = result.tasks[0];
    checkTask(candidate, intent.contextId, known?.taskId);
    if (!known) await bindTask(files, intent, candidate.id);
    return readback(config, agent, intent, files, candidate.id, secrets);
  }
  async function run(config, body, workId, submit, apiAgent, secrets) {
    if (!config) throw new MapFault('reader_map_unconfigured');
    if (!apiAgent && !config.allowed.has(body.agentId)) throw new MapFault('reader_map_agent_denied');
    if (submit && [body.operationId, body.sourceTitle, body.text, body.focus ?? '', body.notesText ?? ''].some(s => !safeReadingText(s, secrets))) throw new MapFault('reader_map_invalid');
    const files = operationFiles(directory, body.operationId);
    let intent = await files.read('intent');
    if (!intent && submit && (await files.read('ack') || await files.read('task') || await files.read('receipt') || await files.read('api-result'))) {
      // A concurrent first caller may have published the intent since our initial read.
      intent = await files.read('intent');
      if (!intent) throw new MapFault('reader_map_storage');
    }
    if (intent) checkIntent(intent, body, workId, config, capability);
    else if (!submit) throw new MapFault('reader_map_not_found');
    const agent = apiAgent ?? await checkedAgent(config, body, secrets);
    if (apiAgent && agent.identity !== body.agentIdentity) throw new MapFault('reader_map_scope');
    const recover = original => apiAgent ? readApiResult(files, original, capability, pending(original), secrets) :
      inspect(config, agent, original, files, secrets);
    if (intent) return recover(intent);

    const review = body.reviewVersion !== undefined;
    intent = { version: 1, workId, ...Object.fromEntries(idFields.map(k => [k, body[k]])), ...runScope(body),
      ...(apiAgent ? { connectionId: apiConnectionId } : {}),
      profile: agent.descriptor.profile, contextId: (apiAgent ? 'reader-api-' : '') + (review ? 'reader-review-' : 'reader-map-') + randomUUID() };
    intent.binding = boundCredential(intent, config, capability);
    const claim = await files.publish('intent', intent);
    if (!claim.fresh) {
      checkIntent(claim.value, body, workId, config, capability);
      return recover(claim.value);
    }
    if (apiAgent) return sendApiCompletion({ files, intent, capability, pending: pending(intent), fetchImpl, agent, body, timeoutMs: apiTimeoutMs, secrets });

    let sent;
    try {
      const prompt = review ? reviewPrompt(body.sourceTitle, body.text, body.reviewVersion, body.notesText) :
        mapPrompt(body.sourceTitle, body.text, { qualityVersion: body.qualityVersion, focus: body.focus });
      sent = await rpc(config, fetchImpl, agent, 'SendMessage', {
        message: { role: 'ROLE_USER', messageId: randomUUID(), contextId: intent.contextId,
          parts: [{ mediaType: 'text/plain', text: prompt }] },
      }, 20_000);
    } catch (error) {
      // Synchronous SendMessage can continue in Hermes after the HTTP connection drops.
      if (error instanceof MapFault && error.code === 'reader_map_unavailable') return pending(intent);
      throw error;
    }
    if (!isObject(sent.task) || Object.hasOwn(sent, 'message')) throw new MapFault('reader_map_protocol');
    checkTask(sent.task, intent.contextId);
    const taskId = sent.task.id;
    if (hasSecret(taskId, secrets)) throw new MapFault('reader_map_unverified');
    const ack = { contextId: intent.contextId, taskId, state: sent.task.status?.state, outputDigest: null, ...noteBinding(intent) };
    try {
      const reported = taskOutput(sent.task);
      if (reported !== null) ack.outputDigest = digest(reported);
    } catch (error) {
      if (!(error instanceof MapFault && error.code === 'reader_map_task_failed')) ack.state = 'unverified';
    }
    const { value } = await files.publish('ack', ack);
    if (value.contextId !== ack.contextId || value.taskId !== taskId || value.state !== ack.state || value.outputDigest !== ack.outputDigest ||
        value.notesDigest !== intent.notesDigest) throw new MapFault('reader_map_unverified');
    await bindTask(files, intent, taskId);
    if (ack.state === 'unverified') throw new MapFault('reader_map_unverified');
    const readAgent = await checkedAgent(config, body, secrets);
    return readback(config, readAgent, intent, files, taskId, secrets);
  }
  return async (req, url, workId, reply) => {
    const path = url.pathname;
    const route = runRoutes.get(path);
    if (path !== AGENTS && !route) return false;
    try {
      if (url.search || req.method !== (path === AGENTS ? 'GET' : 'POST')) throw new MapFault('reader_map_invalid');
      const body = route ? await requestBody(req, route) : null;
      let apiAgent, apiFailure;
      try { apiAgent = await readApiAgent(apiSettings, privateCredentials); }
      catch (error) { apiFailure = error; }
      const secrets = apiAgent?.config.token ? [...privateCredentials, apiAgent.config.token] : privateCredentials;
      const hermes = () => configuration(rawUrl, agentList, token, capability);
      let data;
      if (path === AGENTS) {
        const includeApi = wantsApiAgent(req.headers.accept);
        let agents = [];
        try {
          const config = hermes();
          const entries = config ? await discover(config, fetchImpl, null, timeoutMs) : [];
          agents = entries.map(({ descriptor, identity }) => {
            if (protectedAgent(descriptor, secrets)) throw new MapFault('reader_map_protocol');
            return { ...descriptor, identity };
          });
        } catch (error) { if (!includeApi || !apiAgent) throw error; }
        if (includeApi && apiAgent) agents.push({ ...apiAgent.descriptor, identity: apiAgent.identity });
        else if (includeApi && !agents.length && apiFailure) throw apiFailure;
        data = { agents, defaultAgentId: agents.some(a => a.agentId === 'default') ? 'default' : null, qualityVersions: [2], reviewVersions };
      } else if (body.connectionId === apiConnectionId) {
        if (!apiAgent) throw apiFailure ?? new ReaderApiFault('reader_api_config');
        data = await run(apiAgent.config, body, workId, route.submit, apiAgent, secrets);
      } else {
        data = await run(hermes(), body, workId, route.submit, null, secrets);
      }
      reply(200, { data });
    } catch (err) {
      const failure = err instanceof MapFault || err instanceof ReaderApiFault ? err : new MapFault('reader_map_unavailable');
      reply(failure.status, { error: { code: failure.code, message: failure.message } });
    }
    return true;
  };
}

export { createReaderRunRoutes as createReaderMapRoutes };
