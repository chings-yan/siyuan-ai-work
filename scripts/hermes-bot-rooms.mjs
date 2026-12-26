import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { assertLoopbackServeUrl, readServeToken } from './hermes-connections.mjs';
import { roomPendingStore } from './hermes-bot-rooms-pending.mjs';

const BASE = '/hermes-bots/rooms';
const ROOM_LIMIT = 1024, RECENT_EVENTS = 100, TEXT_BYTES = 64 * 1024;
const ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SCOPE_KEYS = ['connectionId', 'profile', 'installId', 'authorityGatewayId', 'authorityEpoch', 'roomId'];
const MESSAGE_KINDS = new Set(['message', 'message.user', 'message.member']);
const NOTICES = new Map([
  ['turn.failed', '成员回合失败'], ['turn.cancelled', '成员回合已取消'], ['turn.deferred', '成员回合已延后'],
  ['member.unavailable', '成员暂不可用'], ['room.stop_requested', '群聊已请求停止'],
  ['room.disbanded', '群聊已解散'], ['authority.lost', '群聊所有者已变更'],
  ['room.continued', '讨论已继续'], ['room.routed', '讨论已分配'], ['room.assignment', '已分配给成员'],
]);
const ERRORS = {
  unconfigured: [503, '当前 Hermes 连接未配置群聊访问。'],
  offline: [503, '无法连接到 Hermes 群聊服务。'],
  auth: [403, 'Hermes 拒绝了本次群聊访问。'],
  unsupported: [501, '当前 Hermes 网关未提供兼容的 Bots 群聊接口。'],
  stale: [409, '群聊的连接、身份或权限已变化，请刷新群聊列表。'],
  invalid: [400, '群聊请求参数无效。'],
  protocol: [502, 'Hermes 返回的群聊数据不完整或无法核实。'],
  timeout: [504, '读取 Hermes 群聊超时。'],
  read_only: [409, '此群聊当前仅支持读取。'],
  send_unknown: [409, 'Hermes 尚未确认这条消息。请重新打开该群聊核对。'],
  send_refused: [409, 'Hermes 已确认这次发送未被接收。'],
  roster: [409, '群成员已变化，请刷新后重新点名。'],
  control_stale: [409, '讨论状态已改变，请刷新后查看。'],
  control_unknown: [409, '群操作结果未确认，请刷新查看最新状态。'],
  skill_unavailable: [409, '当前档案没有可用的此项技能，请刷新技能列表。'],
  skill_unknown: [409, '技能执行结果未确认，请在 Hermes 最近会话查看。'],
  pending: [409, '这个群聊还有一条发送结果待核实的消息。'],
  storage: [503, '无法安全读取或保存群聊的待确认消息。'],
};
const problem = key => Object.assign(new Error('hermes_bots_' + key), { code: 'hermes_bots_' + key });
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const skillName = name => typeof name === 'string' && /^[\p{L}\p{N}][\p{L}\p{N}-]{0,127}$/u.test(name);
const integer = value => Number.isSafeInteger(value) && value >= 0;
const id = value => typeof value === 'string' && ID.test(value);
const named = (value, max = 200) => typeof value === 'string' && value.trim() && [...value].length <= max;
const label = (value, fallback) => value.replace(/[\x00-\x1f\x7f]/g, ' ').trim() || fallback;
const hasOnly = (obj, fields) => record(obj) && Object.keys(obj).length === fields.length && fields.every(field => Object.hasOwn(obj, field));
const timestamp = value => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 8.64e12) throw problem('protocol');
  return Math.round(value * 1000);
};

// Python str.strip is the public groups.send payload normalization. Preserve the
// original draft in the journal and compare the server's stored text to its projection.
const strip = text => text.replace(/^[\x09-\x0d\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+|[\x09-\x0d\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+$/g, '');
const validIntent = (messageId, text) => typeof messageId === 'string' && UUID.test(messageId) &&
  typeof text === 'string' && Buffer.byteLength(text) <= TEXT_BYTES && Boolean(strip(text)) && text.isWellFormed();

function acceptedEvent(event, ref, intent) {
  const expectedId = 'user:' + createHash('sha256').update(intent.messageId).digest('hex');
  return event?.room_id === ref.roomId && event.authority_epoch === ref.authorityEpoch &&
    integer(event.seq) && event.seq > 0 && event.event_id === expectedId && event.kind === 'message.user' &&
    event.actor?.kind === 'user' && event.actor.id === 'desktop' &&
    event.payload?.thread_id === intent.messageId && event.payload.text === strip(intent.text) &&
    (event.payload.attachments === undefined || (Array.isArray(event.payload.attachments) && !event.payload.attachments.length));
}

function checkRef(ref) {
  if (!hasOnly(ref, [...SCOPE_KEYS, 'accessId']) || !['connectionId','profile','installId','authorityGatewayId','roomId'].every(key => id(ref[key])) ||
      !integer(ref.authorityEpoch) || ref.authorityEpoch < 1 || typeof ref.accessId !== 'string' || !/^[0-9a-f]{64}$/.test(ref.accessId)) throw problem('invalid');
}
function sign(scope, token, capability, connection) {
  return createHmac('sha256', token).update(JSON.stringify(['hermes-bot-room-v1', capability, connection.baseUrl,
    ...SCOPE_KEYS.map(key => scope[key])])).digest('hex');
}
function activeConnection(registry) {
  const selected = registry.connections.filter(row => row.kind === 'serve');
  if (selected.length !== 1) throw problem('unconfigured');
  const {id: connectionId, profile, baseUrl, tokenFile} = selected[0];
  if (!id(connectionId) || !id(profile) || typeof tokenFile !== 'string' || !tokenFile) throw problem('unconfigured');
  try { return { id: connectionId, kind: 'serve', profile, tokenFile, baseUrl: assertLoopbackServeUrl(baseUrl).href }; }
  catch { throw problem('unconfigured'); }
}
function projectMembers(input) {
  if (!Array.isArray(input) || input.length > 128) throw problem('protocol');
  const seen = new Set();
  return input.map(row => {
    if (!record(row) || !id(row.member_id) || !id(row.profile) || !id(row.handle) || seen.has(row.member_id) ||
        (row.display_name && !named(row.display_name))) throw problem('protocol');
    seen.add(row.member_id);
    const member = { id: row.member_id, profile: row.profile, handle: row.handle, name: label(row.display_name || row.handle, row.handle) };
    if (row.target != null) {
      if (row.target.profile !== row.profile) throw problem('protocol');
      if (row.target.kind === 'local') member.target = { kind: 'local', profile: row.profile };
      else if (row.target.kind === 'peer' && id(row.target.installation_id)) {
        member.target = { kind: 'peer', profile: row.profile, installationId: row.target.installation_id };
      } else throw problem('protocol');
    }
    return member;
  });
}
function canonicalRoom(raw, source, seal) {
  if (!record(raw) || !id(raw.room_id) || !id(raw.authority_gateway_id) || !integer(raw.authority_epoch) ||
      raw.authority_epoch < 1 || !named(raw.name)) throw problem('protocol');
  if (raw.disbanded_at != null) throw problem('stale');
  const scope = { ...source, authorityGatewayId: raw.authority_gateway_id, authorityEpoch: raw.authority_epoch, roomId: raw.room_id };
  return { ref: { ...scope, accessId: seal(scope) }, name: label(raw.name, raw.room_id), members: projectMembers(raw.members), updatedAt: timestamp(raw.updated_at) };
}

// Keep complete messages newest-first within the browser's 2 MiB response reader.
function displayTail(events) {
  let bytes = 2;
  let first = events.length;
  while (first) {
    const next = Buffer.byteLength(JSON.stringify(events[first - 1])) + (first === events.length ? 0 : 1);
    if (bytes + next > 1024 * 1024) break;
    bytes += next;
    first--;
  }
  if (first && first === events.length) throw problem('protocol');
  return { events: events.slice(first), truncated: first > 0 };
}

function displayEvent(event, members, ref) {
  const message = MESSAGE_KINDS.has(event.kind);
  const notice = NOTICES.get(event.kind) || (event.kind === 'room.activity' && event.payload.status === 'bounded' ? '讨论已达到当前回合上限' : '');
  if (!message && !notice) return null;
  const memberId = message ? (event.actor.kind === 'member' && event.actor.id) : event.payload.member_id;
  const author = (message && event.actor.display_name) || members.get(memberId)?.name || (message ? event.actor.id : memberId) || 'Hermes';
  if (!named(author)) throw problem('protocol');
  let text = notice;
  if (message) {
    text = event.payload.text || event.payload.content || '';
    if (typeof text !== 'string') throw problem('protocol');
    if (!text && Array.isArray(event.payload.attachments) && event.payload.attachments.length) text = '附件';
  }
  const uuid = event.payload.thread_id;
  const proven = event.kind === 'message.user' && validIntent(uuid, text) && acceptedEvent(event, ref, { messageId:uuid, text });
  return { id: event.event_id, seq: event.seq, kind: event.kind, author:label(author, 'Hermes'), text, createdAt: timestamp(event.created_at),
    ...(event.kind === 'message.member' && id(event.payload.discussion_event_id) ? {discussionId:event.payload.discussion_event_id} : {}),
    ...(proven ? {clientMessageId:uuid} : {}) };
}

async function readRoomLog(client, room, latest, signal) {
  if (!integer(latest)) throw problem('protocol');
  const start = Math.max(0, latest - RECENT_EVENTS);
  const events = [], seen = new Set();
  let cursor = start;
  while (cursor < latest) {
    signal.throwIfAborted();
    const limit = Math.min(100, latest - cursor);
    const page = await client.botRoomLog(room.ref.roomId, cursor, limit, signal);
    if (!record(page) || !record(page.authority)) throw problem('protocol');
    if (page.authority.gateway_id !== room.ref.authorityGatewayId || page.authority.epoch !== room.ref.authorityEpoch) throw problem('stale');
    if (!Array.isArray(page.events) || !page.events.length || page.events.length > limit ||
        !integer(page.latest_seq) || page.latest_seq < latest || !integer(page.cursor) ||
        page.cursor !== cursor + page.events.length || page.has_more !== (page.cursor < page.latest_seq)) throw problem('protocol');
    for (const event of page.events) {
      if (!record(event) || !id(event.event_id) || seen.has(event.event_id) || !record(event.actor) || !record(event.payload) ||
          !id(event.kind) || !id(event.actor.id) || event.seq !== ++cursor ||
          (event.authority_epoch != null && !(integer(event.authority_epoch) && event.authority_epoch >= 1))) throw problem('protocol');
      if (event.room_id !== room.ref.roomId) throw problem('stale');
      seen.add(event.event_id);
      events.push(event);
    }
  }
  return {events, truncated: start > 0};
}

// A reminder is authorized for one named audience. Reordering alone does not
// invalidate it. No message history or member identities leave this endpoint.
function audienceDigest(ref, name, members) {
  const recipients = members.map(m => JSON.stringify([m.id, m.profile, m.handle, m.target?.kind, m.target?.installationId])).sort();
  return createHash('sha256').update(JSON.stringify(['room-reminder-v1', ref.accessId, name, recipients])).digest('hex');
}

async function listRooms(client, source, seal, signal, audience) {
  const rooms = new Map();
  let offset = 0;
  for (let number = 0; number < 32; number++) {
    signal.throwIfAborted();
    const page = await client.botRooms(offset, 100, signal);
    if (!record(page) || !Array.isArray(page.rooms) || page.rooms.length > ROOM_LIMIT) throw problem('protocol');
    for (const raw of page.rooms) {
      const {ref, name, members, updatedAt} = canonicalRoom(raw, source, seal);
      if (rooms.has(ref.roomId) && rooms.get(ref.roomId).ref.accessId !== ref.accessId) throw problem('stale');
      rooms.set(ref.roomId, {ref, name, memberCount: members.length, updatedAt,
        ...(audience ? {audienceDigest:audienceDigest(ref, name, members)} : {})});
    }
    if (rooms.size > ROOM_LIMIT) throw problem('protocol');
    if (page.next_offset === null) return { source, rooms:[...rooms.values()] };
    if (!integer(page.next_offset) || page.next_offset <= offset) throw problem('protocol');
    offset = page.next_offset;
  }
  throw problem('protocol');
}

async function installIdentity(connection, fetchImpl, signal) {
  const response = await fetchImpl(new URL('/api/status', connection.baseUrl), { method:'GET', redirect:'error', signal });
  if (response.status === 401 || response.status === 403) throw problem('auth');
  if (response.status === 404 || response.status === 405) throw problem('unsupported');
  if (response.redirected || !response.ok) throw problem('offline');
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body || []) {
    size += chunk.length;
    if (size > 1024 * 1024) throw problem('protocol');
    chunks.push(chunk);
  }
  let result;
  try { result = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw problem('protocol'); }
  if (!id(result?.install_id)) throw problem('unsupported');
  return result.install_id;
}

const target = row => hasOnly(row,['id','profile','handle']) && id(row.id) && id(row.profile) && id(row.handle);
function matchingMember(room, expected) {
  const member = room.members.find(m => m.id === expected.id && m.handle === expected.handle && m.profile === expected.profile);
  if (!member) throw problem('roster');
  return member;
}
function verifyTargets(room, input) {
  // Hermes falls back to the default route when a handle no longer resolves.
  // Never let a formerly targeted message silently turn into a broadcast.
  if (!input.targets) return;
  const handles = new Set(Array.from(input.text.matchAll(/@([a-z0-9][a-z0-9._:-]*)/ig), m => m[1].toLowerCase()));
  const everyone = handles.has('all') || handles.has('everyone');
  const selected = room.members.filter(m => everyone || handles.has(m.handle.toLowerCase()));
  const recipients = new Set(input.targets.map(t => matchingMember(room,t).id));
  if (!recipients.size || recipients.size !== selected.length || selected.some(m => !recipients.has(m.id))) throw problem('roster');
}

// Only offer a pause we can prove from the already-loaded log, including
// its exact grant boundary. A later pause is a different user decision.
function controlsFor(state, capabilities, events) {
  const driver = state.driver_status, controls = {};
  if (capabilities.methods.includes('groups.stop') && (driver.working || driver.blocked === true)) controls.stop = true;
  if (capabilities.methods.includes('groups.continue') && integer(driver.max_continues) && driver.max_continues > 0) {
    const source = events.findLast(e => e.kind === 'message.user');
    if (source && source.authority_epoch === state.room.authority_epoch) {
      const after = events.filter(e => e.seq > source.seq);
      const updates = after.filter(e => e.payload.discussion_event_id === source.event_id &&
        (e.kind === 'room.continued' || e.kind === 'room.activity'));
      const last = updates.at(-1);
      if (last?.kind === 'room.activity' && last.payload.status === 'bounded' &&
          id(source.payload.thread_id) && last.payload.thread_id === source.payload.thread_id &&
          !after.some(e => e.kind === 'room.stop_requested' || e.kind === 'room.members_changed') &&
          updates.filter(e => e.kind === 'room.continued').length < driver.max_continues) {
        controls.resume = { discussionId:source.event_id, pauseId:last.event_id };
      }
    }
  }
  return controls;
}

async function roomSkills(client, profile, signal, sessionId) {
  const data = await client.botRoomCatalog(profile,signal,sessionId).catch(() => { throw problem('skill_unavailable'); });
  if (!record(data?.skills) || !Array.isArray(data.pairs) || !record(data.canon) ||
      !record(data.commands) || !record(data.plugin_commands) || data.plugin_discovery_error ||
      /^quick_commands discovery unavailable/i.test(data.warning || '')) throw problem('skill_unavailable');
  // command.dispatch resolves user commands and plugins before skills.
  // Exclude aliases, reserved verbs and collisions even if skills also lists them.
  const blocked = new Set(['/help','/skills','/members','/refresh','/stop','/continue']);
  for (const map of [data.canon,data.commands,data.plugin_commands,data.retired || {}]) {
    for (const key of Object.keys(map)) blocked.add('/'+key.replace(/^\/+/,'').toLowerCase());
  }
  const descriptions = new Map();
  for (const pair of data.pairs) {
    if (!Array.isArray(pair) || typeof pair[0] !== 'string') continue;
    const key = pair[0].toLowerCase();
    if (descriptions.has(key)) blocked.add(key);
    if (Object.hasOwn(data.skills,key) && typeof pair[1] === 'string') descriptions.set(key,label(pair[1].slice(0,180),'Hermes 技能'));
  }
  const skills = [];
  for (const [key,meta] of Object.entries(data.skills)) {
    const name = key.slice(1);
    if (key.startsWith('/') && skillName(name) && name === name.toLowerCase() && !blocked.has(key)
        && descriptions.has(key) && record(meta)) {
      skills.push({ name, description:descriptions.get(key), usage:integer(meta.usage) ? meta.usage : 0 });
    }
  }
  return skills.sort((a,b) => b.usage-a.usage).slice(0,1024).map(({name,description})=>({name,description}));
}

async function inputFor(req, operation) {
  if (operation === 'list') return {};
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 400 * 1024) throw problem('invalid');
    chunks.push(chunk);
  }
  let parsed;
  try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw problem('invalid'); }
  const fields = {open:parsed?.afterSeq === undefined ? [] : ['afterSeq'],send:['messageId','text',...(parsed?.expectedAudience !== undefined ? ['expectedAudience'] : parsed?.targets === undefined ? [] : ['targets'])],
    skills:['member'],skill:['member','name','instruction'],control:['action',...(parsed?.action === 'continue' ? ['discussionId','pauseId'] : [])]};
  if (!hasOnly(parsed, ['ref',...fields[operation]])) throw problem('invalid');
  checkRef(parsed.ref);
  if (operation === 'open' && parsed.afterSeq !== undefined && !integer(parsed.afterSeq)) throw problem('invalid');
  if (operation === 'send' && (!validIntent(parsed.messageId, parsed.text) ||
      (parsed.targets !== undefined && (!Array.isArray(parsed.targets) || parsed.targets.length > 128 || !parsed.targets.every(target))))) throw problem('invalid');
  if (operation === 'send' && parsed.expectedAudience !== undefined && (
      typeof parsed.expectedAudience !== 'string' || !/^[a-f0-9]{64}$/.test(parsed.expectedAudience) ||
      /[@/]/u.test(parsed.text.normalize('NFKC')))) throw problem('invalid');
  if (operation === 'control' && parsed.action !== 'stop' &&
      !(parsed.action === 'continue' && id(parsed.discussionId) && id(parsed.pauseId))) throw problem('invalid');
  if ((operation === 'skills' || operation === 'skill') && parsed.member !== null && !target(parsed.member)) throw problem('invalid');
  if (operation === 'skill' && (!skillName(parsed.name) || typeof parsed.instruction !== 'string' ||
      !parsed.instruction.isWellFormed() || Buffer.byteLength(parsed.instruction) > TEXT_BYTES ||
      /^\s*\//u.test(parsed.instruction))) throw problem('invalid');
  return parsed;
}

export function createHermesBotRoomRoutes({ connections, localGateway, capability, gatewayFactory, fetchImpl, timeoutMs, directory }) {
  const pending = roomPendingStore(directory);
  let nativeKey;
  return async (req, res, url, json) => {
    if (!(url.pathname === BASE || url.pathname.startsWith(BASE + '/'))) return false;
    const op = url.pathname === BASE ? 'list' : ['open','send','skills','skill','control'].find(name => url.pathname === BASE + '/' + name);
    if (!op) { json(404, {error:{code:'not_found',message:'群聊入口不存在。'}}); return true; }
    if (req.method !== (op === 'list' ? 'GET' : 'POST')) { json(405, {error:{code:'method_not_allowed',message:'群聊请求方法无效。'}}); return true; }
    const controller = new AbortController();
    const {signal} = controller;
    let client, timer, confirmed, dispatchPossible = false;
    const uncertain = op === 'control' ? 'control_unknown' : op === 'skill' ? 'skill_unknown' : 'send_unknown';
    const abort = () => controller.abort(problem(dispatchPossible ? uncertain : 'timeout'));
    const cancelled = new Promise((_, reject) => signal.addEventListener('abort', () => { client?.close(); reject(signal.reason); }, {once:true}));
    res.once('close', abort);
    const run = async () => {
      const audience = op === 'list' && ['?audience=reminder','?source=hermes-local&audience=reminder'].includes(url.search);
      const preferLocal = op === 'list' && (url.search === '?source=hermes-local' || url.search === '?source=hermes-local&audience=reminder');
      if (url.search && !preferLocal && !audience) throw problem('invalid');
      const input = await inputFor(req, op);
      // Select once on discovery. An existing binding can only use its original transport.
      const native = input.ref ? input.ref.connectionId === 'hermes-local' : preferLocal ||
        (localGateway && !connections.connections.some(c => c.kind === 'serve' && c.tokenFile));
      if (native && (!localGateway?.open || localGateway.connection?.id !== 'hermes-local' ||
          localGateway.connection.profile !== 'default')) throw problem(input.ref ? 'stale' : 'unconfigured');
      const connection = native ? localGateway.connection : activeConnection(connections);
      const token = native ? (nativeKey ??= await pending.nativeSigningKey()) : await readServeToken(connection);
      if (!token) throw problem('unconfigured');
      const seal = scope => sign(scope, token, capability, native ? {baseUrl:'hermes-local'} : connection);
      if (input.ref && (input.ref.connectionId !== connection.id || input.ref.profile !== connection.profile ||
          !timingSafeEqual(Buffer.from(input.ref.accessId,'hex'), Buffer.from(seal(input.ref),'hex')))) throw problem('stale');
      signal.throwIfAborted();
      let installId;
      if (native) {
        // open() verifies the native ticket, runtime owner, install and profile. The resulting socket
        // stays pinned for all group RPCs. Never route a failed native operation to a Serve endpoint.
        try {
          const live = await localGateway.open(input.ref?.installId, signal);
          client = live.client;
          installId = live.installId;
        } catch (error) {
          if (error.localState === 'auth_failed' || error.settingsFailure === 'auth_failed') throw problem('auth');
          if (error.localState === 'incompatible') throw problem(input.ref ? 'stale' : 'unsupported');
          throw error;
        }
        if (signal.aborted) { client.close(); signal.throwIfAborted(); }
        if (!id(installId)) throw problem('protocol');
      } else {
        installId = await installIdentity(connection, fetchImpl, signal);
      }
      if (input.ref && installId !== input.ref.installId) throw problem('stale');
      signal.throwIfAborted();
      if (!native) client = gatewayFactory({ connection, token, profile: connection.profile, fetchImpl });
      let capabilities;
      try { capabilities = await client.botCapabilities(signal); }
      catch (error) {
        if (native || error.roomFailure || signal.aborted) throw error;
        // Browsers' WebSocket interface conceals the upgrade's HTTP status. This
        // protected, read-only Serve route distinguishes rejected tokens from outages.
        const check = await fetchImpl(new URL('/api/host/identity', connection.baseUrl), {
          method:'GET', redirect:'error', signal, headers:{'X-Hermes-Session-Token':token},
        }).catch(() => null);
        await check?.body?.cancel().catch(() => {});
        if (check?.status === 401 || check?.status === 403) throw problem('auth');
        throw error;
      }
      if (!record(capabilities) || capabilities.protocol_version !== 2 || !Array.isArray(capabilities.methods) ||
          !['groups.list','groups.state','groups.log'].every(method => capabilities.methods.includes(method))) throw problem('unsupported');
      if (capabilities.authority_gateway_id !== 'install:' + installId) throw problem('stale');
      const source = { connectionId: connection.id, profile: connection.profile, installId };
      const stillOnSource = async () => {
        signal.throwIfAborted();
        if (native) {
          if (localGateway.connection !== connection || connection.id !== source.connectionId || connection.profile !== source.profile)
            throw problem('stale');
          return;
        }
        const current = activeConnection(connections);
        if (JSON.stringify(current) !== JSON.stringify(connection) || await readServeToken(current) !== token) throw problem('stale');
        signal.throwIfAborted();
      };
      if (op === 'list') {
        if (audience && (capabilities.driver !== true || !capabilities.methods.includes('groups.send'))) throw problem('read_only');
        const list = await listRooms(client, source, seal, signal, audience);
        await stillOnSource(); return list;
      }
      const ref = input.ref;
      const state = await client.botRoom(ref.roomId, signal);
      const room = canonicalRoom(state?.room, source, seal);
      if (room.ref.accessId !== ref.accessId) throw problem('stale');
      let readOnlyReason = room.ref.authorityGatewayId !== capabilities.authority_gateway_id ? 'remote_authority' :
        !capabilities.methods.includes('groups.send') ? 'send_unsupported' :
        capabilities.driver !== true || typeof state.driver_status?.working !== 'boolean' || state.driver_status.running === false ? 'driver_unavailable' : null;
      if (op === 'open') {
        const activity = !readOnlyReason && capabilities.methods.includes('groups.stop') ?
          {seq:state.room.latest_seq,working:state.driver_status.working} : undefined;
        if (activity && input.afterSeq !== undefined && input.afterSeq === activity.seq) {
          await stillOnSource();
          return {unchanged:true,working:activity.working};
        }
        const {events, truncated} = await readRoomLog(client, room, state.room.latest_seq, signal);
        const members = new Map(room.members.map(member => [member.id, member]));
        const visible = displayTail(events.map(event => displayEvent(event, members, ref)).filter(Boolean));
        await stillOnSource();
        let intent = null;
        try {
          intent = await pending.read(ref.accessId);
          if (intent && (!validIntent(intent.messageId, intent.text) || intent.targets !== undefined &&
              (!Array.isArray(intent.targets) || intent.targets.length > 128 || !intent.targets.every(target)))) throw problem('storage');
          if (intent && events.some(event => acceptedEvent(event, ref, intent))) {
            await pending.confirmed(ref.accessId, intent.messageId, intent.text);
            intent = null;
          }
        } catch (error) {
          if (error.code !== 'hermes_bots_storage') throw error;
          intent = null;
          readOnlyReason = 'pending_unavailable';
        }
        await stillOnSource();
        const controls = readOnlyReason || intent ? {} : controlsFor(state,capabilities,events);
        return {room:{ref:room.ref,name:room.name,members:room.members}, events:visible.events, historyTruncated:truncated || visible.truncated,
          ...(Object.keys(controls).length ? {controls} : {}),...(activity && !readOnlyReason && !intent ? {activity} : {}),
          canSend:!readOnlyReason, ...(readOnlyReason ? {readOnlyReason} : {}), pending:intent};
      }
      if (readOnlyReason) throw problem('read_only');
      await stillOnSource();
      if (op === 'control') {
        const resume = input.action === 'continue';
        const {events} = resume ? await readRoomLog(client,room,state.room.latest_seq,signal) : {events:[]};
        const available = controlsFor(state,capabilities,events);
        if (resume ? available.resume?.discussionId !== input.discussionId || available.resume.pauseId !== input.pauseId
          : !available.stop) throw problem('control_stale');
        if (await pending.read(ref.accessId)) throw problem('pending');
        await stillOnSource();
        dispatchPossible = true;
        if (!resume) {
          const {cancelled} = await client.botRoomStop(ref.roomId,signal);
          if (!integer(cancelled)) throw problem('control_unknown');
          return {action:'stop',cancelled};
        }
        const result = await client.botRoomContinue(ref.roomId,input.discussionId,signal);
        const event = result?.event;
        if (result?.continued !== true || event?.room_id !== ref.roomId || event.authority_epoch !== ref.authorityEpoch ||
            event.kind !== 'room.continued' || event.payload?.discussion_event_id !== input.discussionId ||
            !integer(event.seq) || event.seq <= state.room.latest_seq) throw problem('control_unknown');
        return {action:'continue',discussionId:input.discussionId};
      }
      if (op === 'skills' || op === 'skill') {
        const member = input.member && matchingMember(room,input.member);
        if (member?.target?.kind === 'peer') throw problem('skill_unavailable');
        const profile = member?.profile ?? ref.profile;
        const skills = await roomSkills(client,profile,signal);
        await stillOnSource();
        if (op === 'skills') return {profile,skills};
        if (!skills.some(row => row.name === input.name)) throw problem('skill_unavailable');
        if (await pending.read(ref.accessId)) throw problem('pending');
        await stillOnSource();
        // A room has no model-only field. Resolve the exact skill_view name
        // against this member's enabled skills, without opening a session.
        if (member) {
          const list = await client.botRoomSkillNames(profile,signal).catch(() => { throw problem('skill_unavailable'); });
          if (!record(list?.skills)) throw problem('skill_unavailable');
          const matches = Object.values(list.skills).filter(Array.isArray).flat().filter(name =>
            named(name,160) && !/[\x00-\x1f\x7f@]/.test(name) &&
            name.toLowerCase().replace(/[_ ]/g,'-').replace(/[^\p{L}\p{N}-]/gu,'').replace(/-+/g,'-').replace(/^-|-$/g,'') === input.name);
          if (matches.length !== 1) throw problem('skill_unavailable');
          await stillOnSource();
          return {kind:'member',name:matches[0]};
        }
        // command.dispatch on the native gateway requires a real session.
        // Use a fresh one so neither room history nor a private chat is reused.
        const session = await client.create('技能 /'+input.name);
        if (!session?.runtimeSessionId || !session.storedSessionId) throw problem('skill_unknown');
        // Project-local skills and command precedence can change when a
        // session acquires its working directory. Check that exact scope.
        const liveSkills=await roomSkills(client,profile,signal,session.runtimeSessionId);
        if (!liveSkills.some(row=>row.name===input.name)) throw problem('skill_unavailable');
        await stillOnSource();
        const skill = await client.botRoomSkill(session.runtimeSessionId,input.name,input.instruction,signal)
          .catch(() => { throw problem('skill_unavailable'); });
        if (skill?.type !== 'skill' || !named(skill.name,160) || /[\x00-\x1f\x7f@]/.test(skill.name) ||
            typeof skill.message !== 'string' || !skill.message.trim() || Buffer.byteLength(skill.message) > 1024*1024)
          throw problem('skill_unavailable');
        await stillOnSource();
        dispatchPossible = true;
        const answer = await client.submit(session.runtimeSessionId,skill.message,{signal});
        if (answer?.state !== 'complete' || typeof answer.text !== 'string' || !answer.text.trim() ||
            Buffer.byteLength(answer.text) > 256*1024 || answer.text.includes(skill.message)) throw problem('skill_unknown');
        return {kind:'private',text:answer.text};
      }
      if (input.expectedAudience !== undefined && (!room.members.length ||
          input.expectedAudience !== audienceDigest(room.ref, room.name, room.members))) throw problem('roster');
      verifyTargets(room,input);
      await pending.claim(ref.accessId, input.messageId, input.text, input.targets);
      try { await stillOnSource(); }
      catch (error) { await pending.refused(ref.accessId, input.messageId, input.text); throw error; }
      dispatchPossible = true;
      let receipt;
      try { receipt = await client.botRoomSend(ref.roomId, input.messageId, input.text, signal); }
      catch (error) {
        if (!error.admittedNothing) throw problem('send_unknown');
        const uncertain = await pending.refused(ref.accessId, input.messageId, input.text);
        throw problem(uncertain ? 'send_unknown' : 'send_refused');
      }
      if (receipt?.accepted !== true || receipt.client_event_id !== input.messageId || !acceptedEvent(receipt.event, ref, input)) throw problem('send_unknown');
      // A verified publication remains accepted even if retiring our private journal fails.
      confirmed = {state:'accepted',messageId:input.messageId};
      await pending.confirmed(ref.accessId, input.messageId, input.text);
      return confirmed;
    };
    try {
      timer = setTimeout(abort, op === 'skill' ? 180000 : op === 'skills' ? Math.max(timeoutMs,15000) : timeoutMs);
      const body = await Promise.race([cancelled,run()]);
      if (!res.destroyed) json(200, body);
    } catch (error) {
      if (confirmed) {
        if (!res.destroyed) json(200, confirmed);
        return true;
      }
      const prefix = 'hermes_bots_';
      const known = typeof error?.code === 'string' && error.code.startsWith(prefix) && error.code.slice(prefix.length);
      const key = known && Object.hasOwn(ERRORS, known) ? known : dispatchPossible ? uncertain :
        Object.hasOwn(ERRORS, error?.roomFailure) ? error.roomFailure : 'offline';
      const [status,message] = ERRORS[key];
      if (!res.destroyed) json(status,{error:{code:'hermes_bots_'+key,message}});
    } finally {
      clearTimeout(timer); res.off('close',abort); client?.close();
    }
    return true;
  };
}
