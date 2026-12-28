// No login files or account IDs cross the reading boundary. Display metadata
// is short-lived; the runtime independently checks the full identity on send.
export const codexConnection = 'reader-codex';
export const codexMedia = 'application/vnd.hermes-workbench.reader-codex+json';
export const validCodexModel = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value);
export const codexId = identity => 'reader-codex-' + identity.slice(0,32);
const states = new Map([
  ['chat_codex_login','unauthorized'], ['chat_codex_unavailable','unconfigured'],
  ['chat_codex_unsupported','unsupported'], ['chat_codex_timeout','unreachable'],
]);
const empty = state => ({ agents: [], sources: { codex: state } });

function choices(result) {
  if (!Array.isArray(result?.choices) || result.choices.length>512) return empty('invalid');
  if (!result.choices.length) return empty(result.issue ? states.get(result.issue) ?? 'unknown' : 'empty');
  const ids = new Set(), agents = [];
  for (const entry of result.choices) {
    if (entry?.kind !== 'codex' || !validCodexModel(entry.model) || typeof entry.identity !== 'string' ||
        !/^[a-f0-9]{64}$/.test(entry.identity)) return empty('invalid');
    const agentId = codexId(entry.identity);
    if (ids.has(agentId)) return empty('invalid');
    ids.add(agentId);
    agents.push({ connectionId: codexConnection, agentId, installId:null, name:'Codex', profile:entry.model, identity:entry.identity });
  }
  return { agents, sources: { codex:'ready' } };
}

function checked(catalog, secrets) {
  const unsafe = catalog.agents.some(agent=>secrets.some(key=>key &&
    (agent.profile.includes(key) || agent.identity.includes(key))));
  return unsafe ? empty('invalid') : catalog;
}

// Coalesce simultaneous lookups across Reader views. Abort a lookup when
// its last consumer leaves; never retain a failed login, material or prompts.
export function createReadingCodex(getRuntime) {
  let active, cached, expires, timer, runtimeRevision;
  function clear() { clearTimeout(timer); cached = undefined; }
  async function catalog(secrets, fresh, signal) {
    signal.throwIfAborted();
    const runtime=await getRuntime();
    signal.throwIfAborted();
    if(runtimeRevision!==runtime.revision){clear();runtimeRevision=runtime.revision;}
    if (!fresh && cached && Date.now() < expires) return checked(cached, secrets);
    if (!active || active.controller.signal.aborted) {
      clear();
      const job = active = { controller:new AbortController(), users:0 };
      job.result = Promise.resolve().then(async () => {
        job.controller.signal.throwIfAborted();
        const result = choices(await runtime.catalog({signal:job.controller.signal}));
        if (active===job && !job.controller.signal.aborted && checked(result,secrets).agents.length) {
          cached = result;
          expires = Date.now()+20_000;
          timer = setTimeout(clear,20_000);
          timer.unref();
        }
        return result;
      }).finally(() => { if (active===job) active=undefined; });
    }
    const job=active;
    job.users++;
    const release=()=>{ if (--job.users===0 && active===job) job.controller.abort(); };
    signal.addEventListener('abort',release,{once:true});
    try { return checked(await job.result,secrets); }
    catch { return empty('unknown'); }
    finally {
      signal.removeEventListener('abort',release);
      if (!signal.aborted) release();
    }
  }
  async function complete(args) {
    try { return await (await getRuntime()).completeReading(args); }
    catch (error) { clear(); throw error; }
  }
  return {catalog,complete};
}

export const codexFailures = new Set([
  'chat_codex_unavailable','chat_codex_unsupported','chat_codex_login','chat_codex_target','chat_codex_input',
  'chat_codex_interrupted','chat_codex_timeout','chat_codex_failed','chat_codex_incomplete',
]);
export class ReaderCodexFault extends Error {
  constructor(code) {
    super('未获得可核对的 Codex 阅读结果，请查看本机登录和原任务。');
    this.code = codexFailures.has(code) ? code : 'chat_codex_failed';
    this.status = 422;
  }
}
