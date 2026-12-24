import { randomUUID } from 'node:crypto';
import { assertLoopbackServeUrl } from './hermes-connections.mjs';

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_TURN_TIMEOUT_MS = 30 * 60 * 1000;
const ASSISTANT_DETAIL_KEYS = ['reasoning', 'reasoning_content', 'reasoning_details', 'codex_reasoning_items', 'codex_message_items'];
const JSON_DETAIL_KEYS = new Set(['reasoning_details', 'codex_reasoning_items', 'codex_message_items']);
// Python's source projection uses str.strip()/re \s: include its five extra
// controls and preserve BOM, which JavaScript trim()/\s would remove.
const PYTHON_WHITESPACE = String.raw`[\x09-\x0d\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]`;
const PYTHON_EDGE_WHITESPACE = new RegExp(`^${PYTHON_WHITESPACE}+|${PYTHON_WHITESPACE}+$`, 'g');
const pythonStrip = text => text.replace(PYTHON_EDGE_WHITESPACE, '');
const MEMORY_CONTEXT_FENCE = new RegExp(String.raw`<\/?${PYTHON_WHITESPACE}*memory-context${PYTHON_WHITESPACE}*>`, 'i');
const RECALLED_MEMORY_NOTE = new RegExp(String.raw`\[System note:${PYTHON_WHITESPACE}*The following is recalled memory context,${PYTHON_WHITESPACE}*NOT new user input\.${PYTHON_WHITESPACE}*Treat as (?:informational background data|authoritative reference data[^\]]*)\.\]${PYTHON_WHITESPACE}*`, 'i');
// Python IGNORECASE also folds these four Unicode characters for ASCII patterns.
// Only the recalled-note detector sees this copy; transcript bytes stay unchanged.
const recallCasefold = text => text.replace(/[İıſK]/g, character => character === 'ſ' ? 's' : character === 'K' ? 'k' : 'i');
const SKILL_SCAFFOLD_PREFIXES = ['[IMPORTANT: The user has invoked the ', '[IMPORTANT: The "', '[/initiate-setup]'];

// Match the verified RPC property order: old v2 anchors hash this exact projection.
function historyMessage(row) {
  if (!row || typeof row !== 'object' || !Number.isSafeInteger(row.id) || row.id <= 0) throw new Error('Hermes 历史行身份无效');
  if (row.display_kind === 'hidden' || row.role === 'tool') return null;
  if (!['user', 'assistant', 'system'].includes(row.role)) throw new Error('Hermes 历史投影不兼容');
  const content = row.display_content ?? row.content ?? '';
  if (typeof content !== 'string') throw new Error('Hermes 历史文本投影不兼容');
  const text = row.role === 'system' ? content : pythonStrip(content);
  if (row.role === 'user' && text.startsWith('[System:')) return null;
  // These exact upstream markers need additional RPC transformations. Refuse the
  // whole read rather than publish model context or let a new row bypass an old anchor.
  if ((row.role === 'user' || row.role === 'assistant') &&
      (MEMORY_CONTEXT_FENCE.test(content) || RECALLED_MEMORY_NOTE.test(recallCasefold(content)))) throw new Error('Hermes 历史文本投影不兼容');
  if (row.role === 'user' && (content.includes('\n\n[/first-task]\n\n') ||
      SKILL_SCAFFOLD_PREFIXES.some(prefix => text.startsWith(prefix)))) throw new Error('Hermes 历史文本投影不兼容');
  const details = {};
  if (row.role === 'assistant') for (const key of ASSISTANT_DETAIL_KEYS) {
    if (row[key] == null || (key !== 'reasoning_content' && row[key] === '')) continue;
    let value = row[key];
    if (JSON_DETAIL_KEYS.has(key) && typeof value === 'string') {
      try { value = JSON.parse(value); } catch { throw new Error('Hermes 历史附属字段无效'); }
    }
    if (value != null) details[key] = value;
  }
  if (!pythonStrip(text) && !Object.values(details).some(value => typeof value === 'object' ? Object.keys(value).length : Boolean(value))) return null;
  const message = { role: row.role, text };
  if (typeof row.timestamp === 'number' && Number.isFinite(row.timestamp) && row.timestamp > 0) message.timestamp = row.timestamp;
  message.row_id = row.id;
  Object.assign(message, details);
  if (row.display_kind) message.display_kind = row.display_kind;
  if (row.display_metadata && (typeof row.display_metadata !== 'object' || Object.keys(row.display_metadata).length)) message.display_metadata = row.display_metadata;
  // These are server-projected display copies, never derived from raw provider items here.
  for (const key of ['display_commentary', 'display_reasoning']) if (row[key] != null) message[key] = row[key];
  return message;
}

// Only fixed protocol classifications cross into the Bots adapter.
function groupRefusal(error) {
  const reason = error.data?.reason ?? error.message;
  if (error.code === -32601 || reason === 'unknown_method') return 'unsupported';
  if (['permission_denied', 'unauthorized'].includes(reason)) return 'auth';
  if (['room_not_found', 'room_history_expired', 'profile_mismatch', 'authority_conflict'].includes(reason) ||
      error.code === 4114) return 'stale';
  if (error.code === 5124) return 'offline';
  return 'protocol';
}

export function createGatewayClient({ baseUrl, token, native, profile = 'default', socketFactory = url => new WebSocket(url), fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS, turnTimeoutMs = DEFAULT_TURN_TIMEOUT_MS }) {
  const url = native ? new URL(native.origin) : assertLoopbackServeUrl(baseUrl);
  if (!native && (typeof token !== 'string' || !token.trim())) throw new Error('Hermes Serve 凭证缺失');
  if (typeof profile !== 'string' || !profile.trim()) throw new Error('Hermes profile 无效');
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || !Number.isFinite(turnTimeoutMs) || turnTimeoutMs <= 0) throw new Error('Hermes 超时配置无效');
  const wsUrl = new URL('/api/ws', url);
  wsUrl.protocol = 'ws:';
  if (!native) wsUrl.search = `?token=${encodeURIComponent(token)}`;

  let socket;
  let botRoomSocket;
  let readerSocket;
  let connecting;
  let ready = false;
  let sessionAuthority = false;
  let closed = false;
  let sequence = 0;
  const pending = new Map();
  const turns = new Map();
  const listeners = [];
  const historyReads = new Set();
  const settingsReads = new Set();

  function addListener(type, listener) {
    socket.addEventListener(type, listener);
    listeners.push([type, listener]);
  }
  function clearSocket() {
    if (socket) for (const [type, listener] of listeners.splice(0)) socket.removeEventListener?.(type, listener);
  }
  function failAll() {
    ready = false;
    sessionAuthority = false;
    for (const [id, request] of pending) {
      clearTimeout(request.timer);
      request.reject(new Error('Hermes 连接中断，操作结果未知'));
      pending.delete(id);
    }
    for (const turn of turns.values()) turn.finish({ state: 'unknown', text: turn.text });
    turns.clear();
  }
  function deliverTurnEvent(turn, event) {
    if (native) {
      // The same canonical socket can replay other clients' events.
      if (event.admission !== turn.admission) return;
      if (event.type === 'message.complete') {
        const proof = event.payload?.persisted_turn;
        if (proof?.submission_id !== turn.submission || proof.complete !== true ||
            !Number.isSafeInteger(proof.user_row_id) || proof.user_row_id < 1) {
          turn.finish({ state: 'unknown', text: turn.text });
          return;
        }
        turn.userRowId = proof.user_row_id;
      }
    }
    if (turn.terminal) return;
    const { type, payload } = event;
    if (type === 'message.delta' && typeof payload.text === 'string') turn.text += payload.text;
    turn.onEvent?.(event);
    if (type === 'message.complete') {
      const state = payload.status === 'complete' ? 'complete' : payload.status === 'interrupted' ? 'interrupted' : 'failed';
      turn.terminal = { state, text: typeof payload.text === 'string' ? payload.text : turn.text };
      turn.finish(turn.terminal);
    }
  }
  function flushTurnEvents(turn) {
    turn.accepted = true;
    for (const event of turn.buffer.splice(0)) deliverTurnEvent(turn, event);
  }
  function onMessage(event) {
    let frame;
    try { frame = JSON.parse(event.data); } catch { return; }
    if (frame?.jsonrpc !== '2.0') return;
    if (frame.method === 'event') {
      const eventType = frame.params?.type;
      if (eventType === 'gateway.ready') {
        if (native && (socket.protocol !== 'hermes-gateway-v1' || frame.params?.payload?.session_authority !== true)) {
          connecting?.reject(new Error('本机 Hermes 协议不匹配')); connecting = null; socket.close(); return;
        }
        sessionAuthority = frame.params?.payload?.session_authority === true; ready = true; connecting?.resolve(); connecting = null; return; }
      const sessionId = frame.params?.session_id;
      const turn = turns.get(sessionId);
      if (!turn) return;
      const payload = frame.params?.payload || {};
      if (eventType === 'message.delta' || eventType === 'message.complete') {
        const event = { type: eventType, sessionId, payload, ...(native ? { admission:frame.params.admission_id } : {}) };
        if (!turn.accepted) turn.buffer.push(event);
        else deliverTurnEvent(turn, event);
      }
      return;
    }
    const request = pending.get(frame.id);
    if (!request) return;
    pending.delete(frame.id);
    clearTimeout(request.timer);
    const readingRequest = ['profiles.list', 'setup.runtime_check', 'llm.oneshot'].includes(request.method);
    if (readingRequest && (Object.hasOwn(frame, 'method') || Object.hasOwn(frame, 'error') === Object.hasOwn(frame, 'result') ||
        Object.hasOwn(frame, 'error') && !Number.isSafeInteger(frame.error?.code))) {
      request.reject(Object.assign(new Error('Hermes 阅读响应无法核对'), { readerFailure: 'invalid' }));
      return;
    }
    if (frame.error) request.reject(Object.assign(new Error(`Hermes RPC ${request.method} 失败`), { kind: 'rejected',
      ...(readingRequest ? {readerFailure: frame.error.code === -32601 ? 'unsupported' :
        ['permission_denied', 'unauthorized'].includes(frame.error.data?.reason ?? frame.error.message) ? 'unauthorized' :
        (frame.error.data?.reason ?? frame.error.message) === 'profile_mismatch' ? 'invalid' : 'rejected'} : {}),
      ...(request.method.startsWith('groups.') ? { roomFailure: groupRefusal(frame.error),
        admittedNothing: frame.error.data?.admitted === false } : {}),
      // Only a fixed protocol classification crosses the transport boundary.
      settingsFailure: frame.error.code === -32601 ? 'unsupported'
        : ['revision_conflict', 'stale_generation', 'unknown_execution', 'session_busy'].includes(frame.error.data?.reason ?? frame.error.message) ? 'revision_conflict'
        : ['permission_denied', 'unauthorized'].includes(frame.error.data?.reason ?? frame.error.message) ? 'auth_failed'
        : (frame.error.data?.reason ?? frame.error.message) === 'profile_mismatch' ? 'source_mismatch' : undefined }));
    else request.resolve(frame.result);
  }
  async function connect() {
    if (closed) throw new Error('Hermes 连接已关闭');
    if (ready) return;
    if (connecting) return connecting.promise;
    if (native && socket) throw new Error('本机 Hermes 需要重新核验');
    let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    const timer = setTimeout(() => {
      if (connecting?.promise !== promise) return;
      connecting = null;
      reject(new Error('Hermes 握手超时'));
      socket?.close();
    }, timeoutMs);
    connecting = { promise, resolve: () => { clearTimeout(timer); resolve(); }, reject: error => { clearTimeout(timer); reject(error); } };
    try {
      socket = socketFactory(wsUrl.href);
      addListener('message', onMessage);
      addListener('error', () => {
        connecting?.reject(new Error('Hermes WebSocket 握手失败'));
        connecting = null;
        failAll();
        clearSocket();
      });
      addListener('close', () => {
        connecting?.reject(new Error('Hermes WebSocket 已断开'));
        connecting = null;
        failAll();
        clearSocket();
      });
    } catch {
      clearTimeout(timer);
      connecting = null;
      throw new Error('Hermes WebSocket 连接失败');
    }
    return promise;
  }
  async function rpc(method, params = {}, signal, responseTimeoutMs = timeoutMs) {
    // Capabilities, room evidence and a possible Send belong to one authenticated socket.
    // A catalog lookup, its resolution and any private skill turn must never
    // reconnect to a different gateway after the room was checked.
    const botRoom = method.startsWith('groups.') || Boolean(botRoomSocket);
    if (botRoom && botRoomSocket && (!ready || socket !== botRoomSocket)) throw new Error('Hermes 群聊连接已断开');
    // Reader authorization, profile evidence, and the one-shot must share one socket.
    // Reconnecting here could deliver the material to a replacement installation.
    if (method === 'llm.oneshot' || method === 'setup.runtime_check' || (method === 'model.options' && !params.session_id)) {
      if (!ready || !readerSocket || socket !== readerSocket) {
        throw Object.assign(new Error('Hermes 阅读连接已变化'), { readerFailure: 'invalid' });
      }
    } else {
      await connect();
    }
    if (method === 'profiles.list') readerSocket = socket;
    if (botRoom) botRoomSocket = socket;
    if (signal?.aborted) throw Object.assign(new Error('Hermes 请求已取消'), { kind: 'aborted' });
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      let timer;
      const cleanup = () => { clearTimeout(timer); pending.delete(id); signal?.removeEventListener('abort', abort); };
      const yes = value => { cleanup(); resolve(value); };
      const no = error => { cleanup(); reject(error); };
      const abort = () => no(Object.assign(new Error('Hermes 请求已取消，操作结果未知'), { kind: 'aborted' }));
      timer = setTimeout(() => no(new Error(`Hermes RPC ${method} 超时，操作结果未知`)), responseTimeoutMs);
      pending.set(id, { method, resolve: yes, reject: no, timer });
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) { abort(); return; }
      try { socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params: native && method === 'runtime.describe' ? {} : { profile, ...params } })); }
      catch { no(new Error(`Hermes RPC ${method} 发送失败，操作结果未知`)); }
    });
  }

  const settingsError = reason => Object.assign(new Error('Hermes 会话设置请求失败'), { settingsFailure: reason });
  function settingsId(id) {
    if (typeof id !== 'string' || !id.trim() || id.trim() !== id || id.length > 512 || /[\x00-\x1f\x7f]/.test(id)) throw settingsError('source_mismatch');
    return id;
  }
  async function settingsRead(storedSessionId, suffix, { signal } = {}) {
    if (closed || signal?.aborted) throw settingsError('read_failed');
    const endpoint = new URL(`/api/sessions/${encodeURIComponent(settingsId(storedSessionId))}${suffix}`, url);
    endpoint.searchParams.set('profile', profile);
    const controller = new AbortController();
    let timer;
    let rejectCancelled;
    const cancelled = new Promise((_, reject) => { rejectCancelled = reject; });
    const stop = () => { controller.abort(); rejectCancelled(settingsError('read_failed')); };
    settingsReads.add(stop);
    signal?.addEventListener('abort', stop, { once: true });
    const deadline = new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(settingsError('timeout')); }, timeoutMs); });
    try {
      return await Promise.race([deadline, cancelled, (async () => {
        const response = await fetchImpl(endpoint, { method: 'GET', headers: native ? {} : { 'X-Hermes-Session-Token': token }, redirect: 'error', signal: controller.signal });
        if (controller.signal.aborted) throw settingsError('timeout');
        if (response.status === 401 || response.status === 403) throw settingsError('auth_failed');
        if (response.status === 404 || response.status === 405) throw settingsError('unsupported');
        if (!response.ok || response.redirected || response.status >= 300) throw settingsError('read_failed');
        const body = await response.json();
        if (controller.signal.aborted) throw settingsError('timeout');
        return body;
      })()]);
    } catch (error) { throw error?.settingsFailure ? error : settingsError('read_failed'); }
    finally { clearTimeout(timer); settingsReads.delete(stop); signal?.removeEventListener('abort', stop); controller.abort(); }
  }

  const client = {
    describe: signal => rpc('runtime.describe', {}, signal),
    readerProfiles: signal => rpc('profiles.list', { include_sessions: false }, signal),
    readerRuntime: (provider, signal) => rpc('setup.runtime_check', provider ? { provider } : {}, signal),
    readerModelOptions: signal => rpc('model.options', {
      profile, explicit_only: false, include_unconfigured: false, refresh: false,
    }, signal, 1800),
    readerOneshot: (instructions, input, { signal, timeoutMs: responseTimeoutMs } = {}) => rpc('llm.oneshot', {
      task: 'review', instructions, input, max_tokens: 8192,
    }, signal, responseTimeoutMs),
    botCapabilities: signal => rpc('groups.capabilities', {}, signal),
    botRooms: (offset, limit, signal) => rpc('groups.list', { offset, limit }, signal),
    botRoom: (roomId, signal) => rpc('groups.state', { room_id: roomId }, signal),
    botRoomLog: (roomId, sinceSeq, limit, signal) => rpc('groups.log', { room_id: roomId, since_seq: sinceSeq, limit }, signal),
    botRoomStop: (roomId, signal) => rpc('groups.stop', { room_id: roomId, cancel_id: randomUUID() }, signal),
    botRoomContinue: (roomId, discussionId, signal) => rpc('groups.continue', { room_id: roomId, discussion_event_id: discussionId }, signal),
    botRoomCatalog: (profile, signal, session_id) => rpc('commands.catalog', { profile, session_id }, signal),
    botRoomSkillNames: (profile, signal) => rpc('skills.manage', { profile, action:'list' }, signal),
    botRoomSkill: (session_id, name, arg, signal) => rpc('command.dispatch', { session_id, name, arg }, signal),
    botRoomSend: (roomId, eventId, text, signal) => rpc('groups.send', {
      room_id: roomId, event_id: eventId, payload: { text, thread_id: eventId },
    }, signal),
    ping: () => rpc('gateway.ping'),
    list: async signal => {
      if (!native) return rpc('session.list');
      // The two lists can arrive far apart. Project each successful RPC
      // immediately so a slow peer cannot pin unrelated session details.
      // Merge in live-first order even when the stored reply arrives first.
      const read = async scope => {
        const page = await rpc('session.list', {scope,limit:200}, signal);
        if (!Array.isArray(page?.sessions)) return Error('本机会话列表格式无效');
        const rows = [];
        for (const row of page.sessions) {
          const id = row?.id ?? row?.session_id;
          if (typeof id !== 'string' || !id.trim() || (row.session_id && row.session_id !== id)) return Error('本机会话标识无法核验');
          rows.push({ id, title:typeof row.title === 'string' ? row.title : '',
            message_count:Number.isSafeInteger(row.message_count) ? row.message_count : 0, profile });
        }
        return rows;
      };
      const pages = await Promise.all(['live','stored'].map(read));
      const sessions = new Map();
      for (const page of pages) {
        if (page instanceof Error) throw page;
        for (const row of page) if (!sessions.has(row.id)) sessions.set(row.id, row);
      }
      return { sessions:[...sessions.values()] };
    },
    async modelSettingsProtocol({ signal } = {}) {
      await connect();
      if (signal?.aborted) throw settingsError('timeout');
      return { canonical: sessionAuthority, profile };
    },
    modelSettingsStored: (storedSessionId, options) => settingsRead(storedSessionId, '', options),
    modelSettingsSnapshot: (storedSessionId, options) => settingsRead(storedSessionId, '/mutation-snapshot', options),
    async modelSettingsInfo(ownerId, { signal } = {}) { return rpc('session.info', { session_id: settingsId(ownerId) }, signal); },
    async modelSettingsOptions(ownerId, { signal } = {}) {
      return rpc('model.options', { session_id: settingsId(ownerId), explicit_only: false, include_unconfigured: false, refresh: false }, signal);
    },
    async modelSettingsMutate(ownerId, change, { signal } = {}) {
      settingsId(ownerId);
      const validCounter = value => Number.isSafeInteger(value) && value >= 0;
      const payload = change?.payload;
      if (!change || typeof change.requestId !== 'string' || !change.requestId || change.requestId.length > 128 ||
          !validCounter(change.expectedRevision) || !validCounter(change.expectedGeneration) ||
          !payload || typeof payload !== 'object' || Array.isArray(payload) ||
          !(change.operation === 'model' && Object.keys(payload).every(key => ['model', 'provider'].includes(key)) &&
              typeof payload.model === 'string' && payload.model && typeof payload.provider === 'string' && payload.provider ||
            change.operation === 'reasoning' && Object.keys(payload).length === 1 && Object.hasOwn(payload, 'effort') &&
              (payload.effort === null || ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'].includes(payload.effort)))) throw settingsError('invalid_change');
      return rpc('session.mutate', { session_id: ownerId, request_id: change.requestId, expected_revision: change.expectedRevision,
        expected_generation: change.expectedGeneration, operation: change.operation, payload }, signal);
    },
    async create(title) {
      const result = await rpc('session.create', native ?
        // On the canonical owner a title is a lookup key. Reusing "新对话"
        // here would attach unrelated documents to the same server session.
        { request_id:randomUUID(), source:'gui' } : { title, source: 'siyuan-ai-collab', close_on_disconnect: false });
      if (typeof result?.session_id !== 'string' || typeof result?.stored_session_id !== 'string') throw new Error('Hermes 创建会话响应无效');
      return { runtimeSessionId: result.session_id, storedSessionId: result.stored_session_id };
    },
    async resume(storedSessionId) {
      const result = await rpc('session.resume', native ? { session_id: storedSessionId } : { session_id: storedSessionId, source: 'siyuan-ai-collab', close_on_disconnect: false });
      if (typeof result?.session_id !== 'string' || native && (result.session_id !== storedSessionId || result.stored_session_id !== storedSessionId)) throw new Error('Hermes 恢复会话响应无效');
      return result.session_id;
    },
    // Compatibility collector. Bridge operations use the page visitor below
    // and keep only display text, an anchor or the last submitting user.
    async history(storedSessionId, { captureSnapshotRecords = false, onSnapshotPage } = {}) {
      const messages = [], snapshotRecords = [];
      const { count, pages } = await client.visitHistory(storedSessionId, (projected, records) => {
        messages.push(...projected);
        if (captureSnapshotRecords) {
          if (onSnapshotPage) onSnapshotPage(records, projected);
          else snapshotRecords.push(...records);
        }
      }, { captureSnapshotRecords });
      if (!captureSnapshotRecords) return { count, messages };
      return { count, messages, ...(onSnapshotPage ? { snapshotPages: pages } : { snapshotRecords }) };
    },
    // Synchronous visitor. Its results are provisional until the final page
    // has passed identity, pagination and cross-page row ID checks.
    async visitHistory(storedSessionId, visit, { captureSnapshotRecords = false } = {}) {
      if (closed) throw new Error('Hermes 连接已关闭');
      if (typeof storedSessionId !== 'string' || !storedSessionId.trim()) throw new Error('Hermes 历史会话身份无效');
      const controller = new AbortController();
      let rejectRead;
      const cancelled = new Promise((_, reject) => { rejectRead = reject; });
      const stop = () => { controller.abort(); rejectRead(new Error('Hermes 历史读取失败')); };
      historyReads.add(stop);
      const timer = setTimeout(() => { controller.abort(); rejectRead(new Error('Hermes 历史读取超时')); }, timeoutMs);
      const read = async () => {
        let count = 0;
        const rowIds = new Set();
        // Return a scalar so the suspended loop cannot pin the previous
        // Response, raw JSON and projections while the next fetch is in flight.
        const readPage = async offset => {
          const endpoint = new URL(`/api/sessions/${encodeURIComponent(storedSessionId)}/messages`, url);
          endpoint.search = new URLSearchParams({ profile, limit: '500', offset: String(offset), order: 'oldest', inline_images: 'false' }).toString();
          const response = await fetchImpl(endpoint, { method: 'GET', headers: native ? {} : { 'X-Hermes-Session-Token': token }, redirect: 'error', signal: controller.signal });
          if (controller.signal.aborted || !response.ok || response.redirected || response.status >= 300) throw new Error('Hermes 历史读取失败');
          const body = await response.json();
          controller.signal.throwIfAborted();
          const pagination = body?.pagination;
          if (body?.session_id !== storedSessionId || body?.profile !== profile || !Array.isArray(body?.messages) ||
            pagination?.limit !== 500 || pagination?.offset !== offset || pagination?.order !== 'oldest' ||
            !Number.isInteger(pagination?.returned) || pagination.returned < 0 || pagination.returned > 500 || pagination.returned !== body.messages.length) {
            throw new Error('Hermes 历史身份或分页无效');
          }
          const messages = [];
          for (const row of body.messages) {
            const message = historyMessage(row);
            if (rowIds.has(row.id)) throw new Error('Hermes 历史行重复');
            rowIds.add(row.id);
            if (captureSnapshotRecords) {
              if (!['user', 'assistant', 'system', 'tool'].includes(row.role) || typeof row.content !== 'string') throw new Error('Hermes 快照源行不兼容');
            }
            if (message) messages.push(message);
          }
          count += messages.length;
          visit(messages, captureSnapshotRecords ? body.messages : undefined);
          return pagination.returned;
        };
        for (let page = 0; page < 100; page++) {
          if (await readPage(page * 500) < 500) return { count, pages: page + 1 };
        }
        throw new Error('Hermes 历史超过读取上限');
      };
      try { return await Promise.race([read(), cancelled]); }
      catch { throw new Error(controller.signal.aborted ? 'Hermes 历史读取超时或已关闭' : 'Hermes 历史读取失败，身份或投影无法核实'); }
      finally { clearTimeout(timer); historyReads.delete(stop); controller.abort(); }
    },
    async submit(runtimeSessionId, text, { onEvent, onAccepted, signal } = {}) {
      if (signal?.aborted) return { state: 'unknown', text: '' };
      if (botRoomSocket && (!ready || socket !== botRoomSocket)) return { state:'unknown',text:'' };
      try { await connect(); }
      catch { return { state: 'unknown', text: '' }; }
      if (signal?.aborted) return { state: 'unknown', text: '' };
      if (turns.has(runtimeSessionId)) throw new Error('同一会话已有未完成提交');
      let finish;
      const completion = new Promise(resolve => { finish = resolve; });
      const turn = { text: '', userRowId: undefined, terminal: null, accepted: false, buffer: [], onEvent, finish };
      turns.set(runtimeSessionId, turn);
      const abort = () => { turn.finish({ state: 'unknown', text: turn.text }); turns.delete(runtimeSessionId); };
      signal?.addEventListener('abort', abort, { once: true });
      try {
        if (native) turn.submission = randomUUID();
        const result = await rpc('prompt.submit', native
          ? { session_id:runtimeSessionId, text, submission_id:turn.submission }
          : { session_id: runtimeSessionId, text, queued: true }, signal);
        if (native) {
          if (result?.ref?.session_id !== runtimeSessionId || result.ref.profile_id !== native.profile ||
              typeof result.admission_id !== 'string' || !result.admission_id ||
              !['queued','started','terminal'].includes(result.status)) return {state:'unknown',text:''};
          turn.admission = result.admission_id;
        }
        if (typeof result?.user_row_id === 'number') turn.userRowId = result.user_row_id;
        if (!native && result?.status === 'queued') {
          turn.buffer.length = 0;
          return { state: 'queued', text: '', ...(turn.userRowId == null ? {} : { userRowId: turn.userRowId }) };
        }
        if (!native && result?.status !== 'streaming') return { state: 'failed', text: '' };
        if (turn.userRowId != null && !signal?.aborted && !turn.buffer.some(event => event.type === 'message.complete')) onAccepted?.({ status: 'streaming', userRowId: turn.userRowId });
        flushTurnEvents(turn);
        if (turn.terminal) return { ...turn.terminal, ...(turn.userRowId == null ? {} : { userRowId: turn.userRowId }) };
        let terminalTimer;
        try {
          terminalTimer = setTimeout(() => turn.finish({ state: 'unknown', text: turn.text }), turnTimeoutMs);
          const terminal = await completion;
          return { ...terminal, ...(turn.userRowId == null ? {} : { userRowId: turn.userRowId }) };
        } finally { clearTimeout(terminalTimer); }
      } catch (error) {
        if (signal?.aborted) return { state: 'unknown', text: turn.text };
        if (native && !turn.admission) return { state:error?.kind === 'rejected' ? 'failed' : 'unknown', text:'' };
        // Without a queued acknowledgement, a confirmed terminal remains authoritative.
        flushTurnEvents(turn);
        if (turn.terminal) return { ...turn.terminal, ...(turn.userRowId == null ? {} : { userRowId: turn.userRowId }) };
        return { state: error?.kind === 'rejected' ? 'failed' : 'unknown', text: turn.text };
      }
      finally { turns.delete(runtimeSessionId); signal?.removeEventListener('abort', abort); }
    },
    interrupt: runtimeSessionId => rpc('session.interrupt', { session_id: runtimeSessionId }),
    close() {
      if (closed) return;
      closed = true;
      connecting?.reject(new Error('Hermes 连接已关闭'));
      connecting = null;
      failAll();
      for (const stop of historyReads) stop();
      for (const stop of settingsReads) stop();
      clearSocket();
      socket?.close();
    },
  };
  return client;
}
