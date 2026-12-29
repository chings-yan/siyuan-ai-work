import { createHash, randomUUID } from 'node:crypto';

const DEFAULT_TIMEOUT_MS = 10_000;
const STUDIO_EFFORTS = ['', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const REQUESTED_EFFORTS = [...STUDIO_EFFORTS, 'ultra'];
const API_MODES = new Set(['chat_completions', 'codex_responses', 'anthropic_messages']);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.length <= 512 && !/[\x00-\x1f\x7f]/.test(value) ? value : null;
const token = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:/@+-]{0,511}$/.test(value);
const counter = value => Number.isSafeInteger(value) && value >= 0;
const messages = {
  auth_failed: '会话设置认证失败，请检查原有连接。', unsupported: '当前服务不支持安全修改此会话设置。',
  source_mismatch: '会话设置来源无法核实，请重新读取。', invalid_change: '该设置选项无效或当前不可用。',
  revision_conflict: '会话设置已变化，请刷新后重新选择。', timeout: '会话设置读取超时，请刷新核对。',
  read_failed: '无法读取会话设置，请检查连接后刷新。', write_unknown: '设置结果尚未确认，请只读刷新核对，勿重复提交。',
  confirmation_required: '此选择需要在原 Hermes 中确认，请前往原会话完成确认。',
  deferred: '选择已待生效，请只读刷新核对。', readback_failed: '设置已提交，但无法确认当前值，请刷新核对。',
};
function failure(code) { return Object.assign(new Error(messages[code]), { code: `model_settings_${code}` }); }
function safeError(error, fallback = 'read_failed') {
  if (Object.hasOwn(messages, error?.settingsFailure)) return failure(error.settingsFailure);
  return Object.values(messages).includes(error?.message) && error?.code?.startsWith('model_settings_') ? error : failure(fallback);
}
function sourceOf(source, transport) {
  if (!record(source) || !['studio', 'serve'].includes(source.kind) || source.kind !== transport?.kind ||
      !['connectionId', 'profile', 'storedSessionId'].every(key => text(source[key]) && source[key].trim() === source[key]) ||
      !(source.installId === null || (text(source.installId) && source.installId.trim() === source.installId))) throw failure('source_mismatch');
  return { connectionId: source.connectionId, kind: source.kind, profile: source.profile, storedSessionId: source.storedSessionId, installId: source.installId };
}
// One budget covers the whole snapshot, including credentials and JSON bodies.
// Every continuation checks cancellation so a late ignored signal cannot write.
async function bounded(transport, work) {
  const timeoutMs = transport?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw failure('read_failed');
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(failure('timeout')); }, timeoutMs); });
  const step = async fn => {
    if (controller.signal.aborted) throw failure('timeout');
    const value = await fn(controller.signal);
    if (controller.signal.aborted) throw failure('timeout');
    return value;
  };
  try { return await Promise.race([work(step), deadline]); }
  catch (error) { throw safeError(error); }
  finally { clearTimeout(timer); controller.abort(); }
}
async function studioJson(source, transport, path, step, body) {
  let url;
  try {
    url = new URL(transport.baseUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error();
    url = new URL(path, url); url.searchParams.set('profile', source.profile);
  } catch { throw failure('source_mismatch'); }
  const credential = await step(() => transport.tokenProvider?.());
  if (typeof credential !== 'string' || !credential.trim()) throw failure('auth_failed');
  const response = await step(signal => (transport.fetchImpl ?? fetch)(url, {
    method: body === undefined ? 'GET' : 'POST', redirect: 'error', signal,
    headers: { Authorization: `Bearer ${credential}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }));
  if (response?.status === 401 || response?.status === 403) throw failure('auth_failed');
  if (response?.status === 404 || response?.status === 405) throw failure('unsupported');
  if (!response?.ok || response.redirected || response.status >= 300) throw failure('read_failed');
  const value = await step(() => response.json());
  if (!record(value)) throw failure('read_failed');
  return value;
}
const modelKey = (provider, model, mode) => `model-v1:${Buffer.from(JSON.stringify([provider, model, mode])).toString('base64url')}`;
function studioChoices(directory) {
  const choices = new Map(), ambiguous = new Set(), reasoning = new Map();
  for (const group of directory.groups) {
    if (!record(group) || !token(group.provider) || !Array.isArray(group.models) || group.disabled === true) continue;
    for (const model of group.models.slice(0, 10_000)) {
      if (!token(model)) continue;
      const meta = record(group.model_meta?.[model]) ? group.model_meta[model] : {};
      if (meta.disabled === true) continue;
      const mode = Object.hasOwn(group.api_mode_by_model ?? {}, model) ? group.api_mode_by_model[model] : group.api_mode;
      let efforts = null;
      if (meta.reasoning !== false && Array.isArray(meta.reasoning_efforts) && meta.reasoning_efforts.length &&
          meta.reasoning_efforts.every(effort => typeof effort === 'string' && effort !== '' && STUDIO_EFFORTS.includes(effort))) efforts = [...new Set(meta.reasoning_efforts)];
      // Reasoning writes do not select an API route. Keep their evidence even
      // when this catalog item cannot safely be offered as a model switch.
      const reasoningKey = modelKey(group.provider, model, text(mode) || '');
      const previous = reasoning.get(reasoningKey);
      if (!previous) reasoning.set(reasoningKey, { provider: group.provider, model, mode: text(mode), efforts, ambiguous: false });
      else if (JSON.stringify(previous.efforts) !== JSON.stringify(efforts)) previous.ambiguous = true;
      // Studio preserves the old route when apiMode is absent/empty; only an
      // explicit supported mode can form a provable model-switch target.
      if (!API_MODES.has(mode)) continue;
      const key = modelKey(group.provider, model, mode);
      const choice = { key, model, provider: group.provider, label: text(meta.alias) || model, reasoningEfforts: efforts };
      if (choices.has(key) && JSON.stringify(choices.get(key).choice) !== JSON.stringify(choice)) ambiguous.add(key);
      choices.set(key, { choice, mode });
    }
  }
  for (const key of ambiguous) choices.delete(key);
  const entries = [...choices.values()].sort((a, b) => JSON.stringify([a.choice.provider, a.choice.model, a.mode]) < JSON.stringify([b.choice.provider, b.choice.model, b.mode]) ? -1 : 1);
  return { entries, reasoning: [...reasoning.values()] };
}
function currentOf(row, entries, effort = text(row.reasoning_effort), wire = null) {
  const model = text(row.model), provider = text(row.provider);
  const mode = text(row.api_mode);
  const matches = entries.filter(entry => entry.choice.model === model && entry.choice.provider === provider && (entry.mode === mode || (entry.mode === '' && mode === null)));
  return { modelKey: matches.length === 1 ? matches[0].choice.key : null, model, provider,
    reasoningEffort: effort, reasoningEffortWire: wire, modelDefault: model === '', reasoningDefault: effort === '' };
}
function snapshot(source, current, entries, controls, native = null) {
  const models = entries.map(entry => entry.choice);
  const settings = { schemaVersion: 1, source, revision: '', state: controls.canSetModel || controls.canSetReasoning ? 'ready' : 'unsupported', current, models,
    canSetModel: controls.canSetModel, canSetReasoning: controls.canSetReasoning, reasoningMode: controls.reasoningMode,
    reasoningOptions: controls.reasoningOptions, ...(controls.reason ? { reason: controls.reason } : {}) };
  settings.revision = createHash('sha256').update(JSON.stringify([settings, native])).digest('hex');
  return { settings, entries, native };
}
async function readStudio(source, transport, step) {
  const path = `/api/studio/sessions/${encodeURIComponent(source.storedSessionId)}`;
  const body = await studioJson(source, transport, path, step);
  const row = body.session;
  if (!record(row) || row.id !== source.storedSessionId || row.profile !== source.profile) throw failure('source_mismatch');
  let directory;
  try { directory = await studioJson(source, transport, '/api/hermes/available-models', step); }
  catch (error) { if (error.code !== 'model_settings_unsupported') throw error; }
  if (directory && (!Array.isArray(directory.profiles) || directory.profiles.length !== 1 || directory.profiles[0]?.profile !== source.profile)) throw failure('source_mismatch');
  const compatible = directory && Array.isArray(directory.groups) && directory.groups.length <= 1_000;
  const { entries, reasoning } = compatible ? studioChoices(directory) : { entries: [], reasoning: [] };
  const current = currentOf(row, entries);
  const apiMode = text(row.api_mode);
  const matchingReasoning = reasoning.filter(candidate => candidate.provider === current.provider && candidate.model === current.model &&
    (!apiMode || !candidate.mode || candidate.mode === apiMode));
  const efforts = matchingReasoning.length === 1 && !matchingReasoning[0].ambiguous ? matchingReasoning[0].efforts : null;
  const canSetModel = Boolean(compatible && entries.length && current.model !== null && current.provider !== null);
  const canSetReasoning = Boolean(efforts?.length && current.reasoningEffort !== null);
  return snapshot(source, current, entries, { canSetModel, canSetReasoning,
    reasoningMode: canSetReasoning ? 'native' : 'unavailable', reasoningOptions: canSetReasoning ? ['', ...efforts] : null,
    ...(!canSetModel ? { reason: 'protocol_unsupported' } : !canSetReasoning ? { reason: 'reasoning_unavailable' } : {}) }, { apiMode: text(row.api_mode) });
}
async function readInternal(source, transport) {
  const identity = sourceOf(source, transport);
  return bounded(transport, step => identity.kind === 'studio' ? readStudio(identity, transport, step) : readServe(identity, transport, step));
}
export async function readSessionModelSettings(source, transport) { return (await readInternal(source, transport)).settings; }

export async function updateSessionModelSettings(source, expectedRevision, change, transport) {
  source = sourceOf(source, transport);
  const before = await readInternal(source, transport);
  const settings = before.settings;
  if (typeof expectedRevision !== 'string' || expectedRevision !== settings.revision) throw failure('revision_conflict');
  if (!record(change) || Object.keys(change).length !== 2 || !['kind', 'value'].every(key => Object.hasOwn(change, key)) || typeof change.value !== 'string') throw failure('invalid_change');
  let entry;
  if (change.kind === 'model') {
    entry = before.entries.find(entry => entry.choice.key === change.value);
    if (!entry) throw failure('invalid_change');
    if (!settings.canSetModel) throw failure('unsupported');
  } else if (change.kind === 'reasoning') {
    if (!settings.reasoningOptions?.includes(change.value)) throw failure('invalid_change');
    if (!settings.canSetReasoning) throw failure('unsupported');
  } else throw failure('invalid_change');
  const same = change.kind === 'model' ? settings.current.modelKey === change.value : settings.current.reasoningEffort === change.value;
  if (same) return settings;
  let receipt;
  try {
    receipt = await bounded(transport, async step => {
      if (source.kind === 'studio') {
        const body = change.kind === 'model' ? { model: entry.choice.model, provider: entry.choice.provider, ...(entry.mode ? { apiMode: entry.mode } : {}) } : { reasoningEffort: change.value };
        const suffix = change.kind === 'model' ? 'model' : 'reasoning-effort';
        const result = await studioJson(settings.source, transport, `/api/studio/sessions/${encodeURIComponent(source.storedSessionId)}/${suffix}`, step, body);
        if (result.ok !== true) throw failure('write_unknown');
        return result;
      }
      return writeServe(settings.source, before, change, entry, transport, step);
    });
  } catch (error) {
    // A failure may follow an accepted write. Re-read once; never replay the setter.
    await readInternal(source, transport).catch(() => {});
    if (['auth_failed', 'unsupported', 'revision_conflict', 'confirmation_required', 'deferred', 'source_mismatch'].some(code => error.code === `model_settings_${code}`)) throw error;
    throw failure('write_unknown');
  }
  let after;
  try { after = await readInternal(source, transport); }
  catch { throw failure('readback_failed'); }
  if (source.kind === 'serve') verifyServeReceipt(before, after, receipt);
  const actual = after.settings.current;
  if (change.kind === 'model' ? actual.modelKey !== entry.choice.key :
      source.kind === 'serve' && change.value === '' ? receipt.effort !== null || actual.reasoningEffort === null : actual.reasoningEffort !== change.value) throw failure('readback_failed');
  return after.settings;
}

function storedConfig(row) {
  let config = row.model_config;
  if (typeof config === 'string') { try { config = JSON.parse(config); } catch { config = null; } }
  return record(config) ? config : {};
}
function storedCurrent(row) {
  const config = storedConfig(row), reasoning = config.reasoning_config;
  const effort = record(reasoning) && reasoning.enabled === false ? 'none'
    : record(reasoning) && reasoning.enabled === true ? text(reasoning.effort) : null;
  const current = currentOf({ model: row.model, provider: config.provider }, [], effort);
  // Stored absence/empty metadata does not prove that a profile default is active.
  current.modelDefault = false; current.reasoningDefault = false;
  return current;
}
function serveChoices(directory) {
  const entries = new Map(), ambiguous = new Set();
  for (const provider of directory.providers) {
    if (!record(provider) || !token(provider.slug) || !Array.isArray(provider.models) || provider.authenticated === false) continue;
    for (const model of provider.models.slice(0, 10_000)) {
      if (!token(model) || provider.unavailable_models?.includes(model)) continue;
      const key = modelKey(provider.slug, model, '');
      const meta = provider.capabilities?.[model];
      // Serve may publish a strict per-model subset. Never widen it to the
      // gateway's full request vocabulary, even if a refresh reports [].
      const declared = meta?.reasoning_efforts;
      const reasoningEfforts = declared === undefined || meta?.reasoning === false ? null :
        Array.isArray(declared) && declared.length <= 32 ?
          REQUESTED_EFFORTS.filter(v => v !== '' && declared.includes(v)) : [];
      const entry = { choice: { key, model, provider: provider.slug, label: model, reasoningEfforts }, mode: '', reasoning: meta?.reasoning };
      const prior = entries.get(key);
      if (prior && (prior.reasoning !== entry.reasoning ||
          JSON.stringify(prior.choice.reasoningEfforts) !== JSON.stringify(reasoningEfforts))) ambiguous.add(key);
      entries.set(key, entry);
    }
  }
  for (const key of ambiguous) entries.delete(key);
  return [...entries.values()].sort((a, b) => JSON.stringify([a.choice.provider, a.choice.model]) < JSON.stringify([b.choice.provider, b.choice.model]) ? -1 : 1);
}
async function gatewayCall(transport, method, args, step) {
  if (typeof transport.gateway?.[method] !== 'function') throw failure('unsupported');
  try { return await step(signal => transport.gateway[method](...args, { signal })); }
  catch (error) { throw safeError(error); }
}
function nativeSnapshot(value, source) {
  if (!record(value) || value.session_id !== source.storedSessionId || value.exists !== true ||
      !counter(value.runtime_revision) || !(value.runtime_generation === null || counter(value.runtime_generation))) throw failure('source_mismatch');
  return { revision: value.runtime_revision, generation: value.runtime_generation };
}
async function readServe(source, transport, step) {
  const row = await gatewayCall(transport, 'modelSettingsStored', [source.storedSessionId], step);
  if (!record(row) || row.id !== source.storedSessionId || row.profile !== source.profile) throw failure('source_mismatch');
  const fallback = () => snapshot(source, storedCurrent(row), [], { canSetModel: false, canSetReasoning: false,
    reasoningMode: 'unavailable', reasoningOptions: null, reason: 'protocol_unsupported' });
  let protocol;
  try { protocol = await gatewayCall(transport, 'modelSettingsProtocol', [], step); }
  catch (error) { if (error.code === 'model_settings_unsupported') return fallback(); throw error; }
  if (protocol?.profile !== source.profile) throw failure('source_mismatch');
  // Standalone has no published read-only safety/version gate for config.set.
  // Never infer its live runtime ID from a stored ID or an unscoped active list.
  if (protocol.canonical !== true) return fallback();
  let first = null;
  try { first = nativeSnapshot(await gatewayCall(transport, 'modelSettingsSnapshot', [source.storedSessionId], step), source); }
  catch (error) { if (error.code !== 'model_settings_unsupported') throw error; }
  let info;
  try { info = await gatewayCall(transport, 'modelSettingsInfo', [source.storedSessionId], step); }
  catch (error) { if (error.code === 'model_settings_unsupported') return fallback(); throw error; }
  if (!record(info) || info.desktop_protocol !== 'hermes-gateway-v1') return fallback();
  if (info.profile_name !== source.profile || !text(info.profile_id)) throw failure('source_mismatch');
  let directory;
  try { directory = await gatewayCall(transport, 'modelSettingsOptions', [source.storedSessionId], step); }
  catch (error) { if (error.code !== 'model_settings_unsupported') throw error; }
  const entries = Array.isArray(directory?.providers) && directory.providers.length <= 1_000 ? serveChoices(directory) : [];
  let native = null;
  if (first) {
    native = nativeSnapshot(await gatewayCall(transport, 'modelSettingsSnapshot', [source.storedSessionId], step), source);
    if (first.revision !== native.revision || first.generation !== native.generation) throw failure('revision_conflict');
    native.profileId = info.profile_id;
  }
  const current = currentOf(info, entries, text(info.reasoning_effort), text(info.reasoning_effort_wire));
  // info exposes effective reasoning, not whether it is pinned or inherited.
  current.modelDefault = false; current.reasoningDefault = false;
  const selected = entries.find(entry => entry.choice.key === current.modelKey);
  const fence = native && counter(native.generation);
  const canSetModel = Boolean(fence && entries.length && current.model !== null && current.provider !== null);
  const declared = selected?.choice.reasoningEfforts;
  const canSetReasoning = Boolean(fence && selected && selected.reasoning !== false && (declared == null || declared.length) &&
    current.reasoningEffort !== null && REQUESTED_EFFORTS.includes(current.reasoningEffort));
  return snapshot(source, current, entries, { canSetModel, canSetReasoning,
    reasoningMode: canSetReasoning ? 'requested' : 'unavailable', reasoningOptions: canSetReasoning ? (declared ? ['', ...declared] : [...REQUESTED_EFFORTS]) : null,
    ...(!canSetModel ? { reason: 'protocol_unsupported' } : !canSetReasoning ? { reason: 'reasoning_unavailable' } : {}) }, native);
}
async function writeServe(source, before, change, entry, transport, step) {
  const payload = change.kind === 'model' ? { model: entry.choice.model, provider: entry.choice.provider } : { effort: change.value === '' ? null : change.value };
  const receipt = await gatewayCall(transport, 'modelSettingsMutate', [source.storedSessionId, { requestId: randomUUID(),
    expectedRevision: before.native.revision, expectedGeneration: before.native.generation, operation: change.kind, payload }], step);
  if (!record(receipt) || receipt.session_id !== source.storedSessionId || receipt.operation !== change.kind) throw failure('write_unknown');
  if (receipt.status === 'confirmation_required' || receipt.confirm_required === true) throw failure('confirmation_required');
  if (receipt.status === 'deferred' || receipt.deferred === true) throw failure('deferred');
  if (receipt.status && receipt.status !== 'noop') throw failure('write_unknown');
  return receipt;
}
function verifyServeReceipt(before, after, receipt) {
  if (!after.native || !counter(receipt.revision) || !counter(receipt.execution_generation) ||
      receipt.revision !== after.native.revision || receipt.execution_generation !== after.native.generation ||
      receipt.revision < before.native.revision || receipt.execution_generation < before.native.generation ||
      after.native.profileId !== before.native.profileId) throw failure('readback_failed');
}
