const participantId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(value);
const displayName = value => typeof value === 'string' && value.length <= 256 && !!value.trim() && !/[\r\n]/.test(value);
const runtimes = new Map(Object.entries({
  hermes: 'Hermes', ekko: 'Ekko', codex: 'Codex', claude: 'Claude Code', pi: 'Pi', grok: 'Grok',
  opencode: 'OpenCode', dsh: 'DeepSeek Harness', cursor: 'Cursor', antigravity: 'Antigravity', qwen: 'Qwen Code',
  kimi: 'Kimi Code', codebuddy: 'CodeBuddy', qoder: 'Qoder', copilot: 'GitHub Copilot', zcode: 'ZCode',
}));

export function roomAgentRuntime(value) {
  if (runtimes.has(value)) return runtimes.get(value);
  if (typeof value === 'string' && /^plugin:[a-z][a-z0-9._-]{0,79}\/[a-z][a-z0-9._-]{0,79}$/.test(value)) return value;
  return undefined;
}

function statusFields(row) {
  if (!Object.hasOwn(row, 'connectionStatus')) return {};
  const value = row.connectionStatus;
  return { connectionStatus: value === 'online' || value === 'offline' ? value : 'unknown' };
}

// Room reads are scoped. Some older responses omit roomId on each row.
export function projectRoomAgents(roomId, rows) {
  const agents = new Map();
  const ambiguous = new Set();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || row.roomId !== undefined && row.roomId !== roomId || !participantId(row.agentId) || row.historical === true) continue;
    const key = row.agentId;
    if (!displayName(row.name)) { ambiguous.add(key); continue; }
    const agent = { roomId, agentId: key, name: row.name, ...statusFields(row) };
    if (participantId(row.id)) agent.id = row.id;
    if (roomAgentRuntime(row.agent)) agent.agent = row.agent;
    if (typeof row.avatar === 'string') agent.avatar = row.avatar;
    const previous = agents.get(key);
    if (previous && ['name','id','agent','connectionStatus'].some(field =>
      previous[field] !== undefined && agent[field] !== undefined && previous[field] !== agent[field])) {
      ambiguous.add(key);
    } else {
      agents.set(key, { ...previous, ...agent });
    }
  }
  for (const key of ambiguous) agents.delete(key);
  return [...agents.values()];
}

export function projectRoomMembers(roomId, rows) {
  if (!Array.isArray(rows)) return undefined;
  const members = new Map();
  for (const row of rows) {
    if (!row || row.roomId !== undefined && row.roomId !== roomId || typeof row.userId !== 'string' ||
        !/^[A-Za-z0-9_:-]{1,160}$/.test(row.userId) || !displayName(row.name)) continue;
    members.set(row.userId, { userId: row.userId, name: row.name, ...statusFields(row) });
  }
  return [...members.values()];
}

// v0.8.32 accepts the transport participant ID; the database row ID is different.
export function canMentionAgent(agent) {
  return participantId(agent.agentId) && displayName(agent.name) && !agent.name.includes('@') &&
    agent.name.trim().toLowerCase() !== 'all' && (agent.connectionStatus === 'online' || agent.connectionStatus === undefined);
}
