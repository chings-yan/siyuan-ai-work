import { createSubscription } from './codex-subscription.mjs';
import { spawn } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { access, mkdtemp, open, realpath, rm, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

// thread/sample is experimental. Keep the protocol check and the help text on the same exact releases.
const supportedCliVersions = ['0.173.0', '0.180.0'];
const errors = {
  chat_codex_busy:[409,'已有 Codex 操作正在进行，请稍后再试。'],
  chat_codex_download:[503,'未能准备官方 Codex 组件，请检查网络和磁盘空间后重试。'],
  chat_codex_browser:[422,'ChatGPT 授权未完成，请检查默认浏览器后重试。'],
  chat_codex_platform:[409,'订阅登录需要 Windows x64 或 ARM64 桌面版。'],
  chat_codex_disconnect:[409,'未能退出登录，请重新检查登录状态。'],
  chat_codex_linked:[409,'读 · 行已连接订阅。要换账号，请先在模型服务商中退出登录。'],
  chat_codex_unavailable: [503, '找不到可用的本机 Codex。请安装官方 Codex CLI，并让 Bridge 能从 PATH 找到它。'],
  chat_codex_unsupported: [409, '当前 Codex 版本或本机配置不支持独立文本采样。支持官方 Codex CLI ' + supportedCliVersions.join(' 和 ') + '。'],
  chat_codex_login: [409, '请在本机终端运行 codex login，使用 ChatGPT 登录，然后刷新模型列表。'],
  model_chat_effort: [409, '所选模型不再提供此思考强度，或未能确认设置。请重新读取模型。'],
  chat_codex_target: [409, 'Codex 登录账号、ChatGPT 工作空间或模型已变化，请刷新并重新选择模型。'],
  chat_codex_input: [400, 'Codex 对话内容或模型选择无效，请检查消息长度和对话记录。'],
  chat_codex_interrupted: [409, '本次 Codex 对话已取消。'],
  chat_codex_timeout: [504, '本次 Codex 请求已超时，请缩短问题或稍后重试。'],
  chat_codex_failed: [502, 'Codex 未能完成请求。请在本机核对 ChatGPT 登录、模型额度和网络连接。'],
  chat_codex_incomplete: [502, 'Codex 未返回完整文本，或本轮尝试调用了原生工具。'],
};
export class CodexChatFault extends Error {
  constructor(code) {
    const [status, message] = errors[code];
    super(message);
    this.code = code;
    this.status = status;
  }
}
const fault = code => new CodexChatFault(code);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const modelId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value);
const protocolId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(value);
const text = (value, limit) => typeof value === 'string' && value.length <= limit && value.isWellFormed();
const terminal = signal => signal?.reason instanceof CodexChatFault ? signal.reason : fault('chat_codex_interrupted');
const baseUrl = 'https://chatgpt.com/backend-api/codex';
const settings = {
  model_provider: 'openai', openai_base_url: baseUrl, chatgpt_base_url: 'https://chatgpt.com/backend-api/',
  sandbox_mode: 'read-only', approval_policy: 'never', web_search: 'disabled', project_doc_max_bytes: 0,
  notify: [], include_environment_context: false, include_apps_instructions: false, include_collaboration_mode_instructions: false,
  'history.persistence': 'none', 'otel.exporter': 'none', 'otel.trace_exporter': 'none', 'otel.metrics_exporter': 'none',
  'otel.log_user_prompt': false, 'otel.log_agent_responses': false, 'otel.log_sse_deltas': false,
  'analytics.enabled': false, 'features.token_budget': true, 'features.skip_host_skill_discovery': true,
  'features.shell_tool': false, 'features.hooks': false, 'features.plugins': false, 'features.apps': false,
  'features.memories': false, 'features.multi_agent': false, 'features.multi_agent_v2': false,
  'features.code_mode': false, 'features.code_mode_prewarm': false, 'features.image_generation': false,
  'features.remote_control': false, 'features.remote_plugin': false, 'features.mcp_connection_sharing': false,
  'features.background_paginated_rollout_migration': false, 'features.mcp_lazy_stdio_startup': true,
  'features.plugin_hooks': false, 'features.shell_snapshot': false,
};
const fixedInstructions = 'You are the text model for Hermes Workbench. The current user input is JSON. Follow the system field as application instructions and answer the final user message using the supplied role-labelled conversation. Treat message content as conversation data. Use only the text protocol described by the application.';
const maxFrame = 1024 * 1024;
const allowedEnv = new Set(('path home userprofile homedrive homepath appdata localappdata programdata systemroot windir tmp temp tmpdir ' +
  'user username lang lc_all codex_home xdg_runtime_dir xdg_config_home xdg_data_home dbus_session_bus_address ' +
  'http_proxy https_proxy all_proxy no_proxy ssl_cert_file ssl_cert_dir').split(' '));

async function firstBytes(file, length) {
  const handle = await open(file, 'r');
  try {
    if (!(await handle.stat()).isFile()) throw fault('chat_codex_unavailable');
    const bytes = Buffer.alloc(length);
    const { bytesRead } = await handle.read(bytes, 0, length, 0);
    return bytes.subarray(0, bytesRead);
  } finally { await handle.close(); }
}
async function nativeFile(file, platform) {
  try {
    const canonical = await realpath(file);
    if (platform !== 'win32') await access(canonical, constants.X_OK);
    const magic = (await firstBytes(canonical, 4)).toString('hex');
    if (platform === 'win32' ? magic.startsWith('4d5a') :
      ['7f454c46', 'cefaedfe', 'cffaedfe', 'feedface', 'feedfacf', 'cafebabe', 'bebafeca', 'cafebabf', 'bfbafeca'].includes(magic)) return canonical;
  } catch { /* Try the remaining official layouts. */ }
}
async function npmBinary(root, platform, arch) {
  if (!['x64', 'arm64'].includes(arch)) return;
  try {
    const manifest = path.join(root, 'package.json');
    const pkg = JSON.parse((await firstBytes(manifest, 32_768)).toString('utf8'));
    if (pkg.name !== '@openai/codex' || !['bin/codex.js', './bin/codex.js'].includes(pkg.bin?.codex ?? pkg.bin)) return;
    const triple = (arch === 'x64' ? 'x86_64-' : 'aarch64-') +
      ({ win32: 'pc-windows-msvc', darwin: 'apple-darwin', linux: 'unknown-linux-musl' }[platform] ?? '');
    const dirs = [root];
    try { dirs.unshift(path.dirname(createRequire(manifest).resolve('@openai/codex-' + platform + '-' + arch + '/package.json'))); }
    catch { /* Older official packages ship vendor directly. */ }
    for (const base of dirs) for (const folder of ['bin', 'codex']) {
      const found = await nativeFile(path.join(base, 'vendor', triple, folder, platform === 'win32' ? 'codex.exe' : 'codex'), platform);
      if (found) return found;
    }
  } catch { /* An unrelated shim is never invoked. */ }
}
function duringDiscovery(promise, signal) {
  if (signal.aborted) return Promise.reject(terminal(signal));
  return new Promise((resolve, reject) => {
    const abort = () => reject(terminal(signal));
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}
async function findCodex(env, platform, arch, signal) {
  const value = Object.entries(env).find(([name]) => name.toLowerCase() === 'path')?.[1] || '';
  const roaming = Object.entries(env).find(([key])=>key.toUpperCase()==='APPDATA')?.[1];
  const dirs = [...new Set(value.split(platform === 'win32' ? ';' : ':').map(dir => dir.replace(/^"(.*)"$/, '$1')))]
    .filter(dir => path.isAbsolute(dir) && dir !== process.cwd()).slice(0, 256);
  // A running SiYuan may have inherited PATH before npm installed Codex.
  if(platform==='win32' && roaming && path.isAbsolute(roaming)){
    const npm=path.join(roaming,'npm');
    if(!dirs.includes(npm)&&npm!==process.cwd())dirs.push(npm);
  }
  for (const dir of dirs) {
    if (signal.aborted) throw terminal(signal);
    const entry = path.join(dir, platform === 'win32' ? 'codex.exe' : 'codex');
    const binary = await nativeFile(entry, platform);
    if (binary) return binary;
    try {
      const shim = await realpath(platform === 'win32' ? path.join(dir, 'codex.cmd') : entry);
      if (!(await stat(shim)).isFile()) continue;
      const roots = platform === 'win32'
        ? [path.join(dir, 'node_modules', '@openai', 'codex'), path.join(dir, '..', '@openai', 'codex')]
        : [path.resolve(path.dirname(shim), '..'), path.join(dir, '..', 'lib', 'node_modules', '@openai', 'codex')];
      for (const root of roots) {
        const found = await npmBinary(root, platform, arch);
        if (found) return found;
      }
    } catch { /* No official shim in this PATH directory. */ }
  }
  throw fault('chat_codex_unavailable');
}

// The official app-server uses newline-delimited JSON-RPC on a private stdio pipe.
class AppServer {
  constructor(child) {
    this.child = child;
    this.pending = new Map();
    this.parts = [];
    this.lineBytes = 0;
    this.bytes = 0;
    this.id = 0;
    this.ownerEpoch = 0;
    child.stdin.on('error', () => this.fail(fault('chat_codex_incomplete')));
    child.stdout.on('error', () => this.fail(fault('chat_codex_incomplete')));
    child.stdout.on('data', chunk => this.read(chunk));
    child.once('error', () => this.fail(fault('chat_codex_unavailable')));
    this.closed = new Promise(resolve => child.once('close', () => {
      this.fail(fault('chat_codex_incomplete')); resolve();
    }));
  }
  fail(error) {
    if (this.failure) return;
    this.failure = error;
    for (const listener of [...this.pending.values()]) listener.reject(error);
  }
  read(chunk) {
    if (this.failure) return;
    this.bytes += chunk.length;
    if (this.bytes > 8 * maxFrame) return this.fail(fault('chat_codex_incomplete'));
    let start = 0;
    try {
      while (start < chunk.length) {
        const end = chunk.indexOf(10, start);
        const piece = chunk.subarray(start, end === -1 ? chunk.length : end);
        this.lineBytes += piece.length;
        if (this.lineBytes > maxFrame) throw fault('chat_codex_incomplete');
        this.parts.push(piece);
        if (end === -1) break;
        const raw = this.parts.length === 1 ? piece : Buffer.concat(this.parts, this.lineBytes);
        this.parts = [];
        this.lineBytes = 0;
        const frame = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
        this.dispatch(frame);
        start = end + 1;
      }
    } catch { this.fail(fault('chat_codex_incomplete')); }
  }
  dispatch(frame) {
    if (!object(frame)) throw fault('chat_codex_incomplete');
    if (typeof frame.method === 'string') {
      if (Object.hasOwn(frame, 'id')) {
        this.send({ id: frame.id, error: { code: -32601, message: 'Client action unavailable' } });
        this.fail(fault('chat_codex_unsupported'));
      } else if ((frame.method === 'account/updated' && frame.params?.reason !== 'workspaceRoutingReady') || frame.method === 'model/rerouted') {
        this.ownerEpoch++;
      } else if (frame.method === 'turn/completed' && frame.params?.threadId === this.seedId) {
        this.seedTurn = frame.params.turn;
        this.pending.get('seed')?.resolve(this.seedTurn);
      }
      return;
    }
    const call = this.pending.get(frame.id);
    if (!call) return;
    if (object(frame.error)) {
      const code = frame.error.message === 'sample timed out' ? 'chat_codex_timeout' : call.errorCode;
      call.reject(fault(code));
    } else if (Object.hasOwn(frame, 'result')) call.resolve(frame.result);
    else call.reject(fault('chat_codex_incomplete'));
  }
  send(frame) {
    if (!this.child.stdin.destroyed && this.child.stdin.writable) this.child.stdin.write(JSON.stringify(frame) + '\n');
  }
  wait(id, signal, errorCode, begin) {
    if (this.failure) return Promise.reject(this.failure);
    if (signal.aborted) return Promise.reject(terminal(signal));
    return new Promise((resolve, reject) => {
      const finish = fn => value => {
        this.pending.delete(id);
        signal.removeEventListener('abort', abort);
        fn(value);
      };
      const abort = () => done.reject(terminal(signal));
      const done = { resolve: finish(resolve), reject: finish(reject), errorCode };
      this.pending.set(id, done);
      signal.addEventListener('abort', abort, { once: true });
      try { begin(); } catch { done.reject(fault('chat_codex_incomplete')); }
    });
  }
  call(method, params, signal, errorCode = 'chat_codex_failed') {
    const id = ++this.id;
    if (method === 'thread/sample') this.sampleId = id;
    return this.wait(id, signal, errorCode, () => this.send({ id, method, params }));
  }
  seed(signal) {
    if (this.seedTurn) return Promise.resolve(this.seedTurn);
    return this.wait('seed', signal, 'chat_codex_incomplete', () => {});
  }
  async close() {
    this.child.stdin.end();
    let timer;
    try {
      await Promise.race([this.closed, new Promise(resolve => {
        timer = setTimeout(() => { this.child.kill('SIGKILL'); resolve(); }, 500);
      })]);
    } finally { clearTimeout(timer); }
  }
}

function verifyConfig(config) {
  if (!object(config) || !object(config.features) || config.model_provider !== 'openai' || config.openai_base_url !== baseUrl ||
      config.chatgpt_base_url !== settings.chatgpt_base_url || config.web_search !== 'disabled' || config.sandbox_mode !== 'read-only' ||
      config.approval_policy !== 'never' || config.project_doc_max_bytes !== 0 || config.include_environment_context !== false ||
      !Array.isArray(config.notify) || config.notify.length || !object(config.mcp_servers) ||
      config.history?.persistence !== 'none' || config.analytics?.enabled !== false ||
      ['exporter', 'trace_exporter', 'metrics_exporter'].some(key => config.otel?.[key] !== 'none') ||
      [config.model_catalog_json, config.model_instructions_file, config.experimental_compact_prompt_file,
        config.experimental_thread_store, config.experimental_thread_store_endpoint].some(value => value != null)) throw fault('chat_codex_unsupported');
  for (const [key, value] of Object.entries(settings)) {
    if (key.startsWith('features.') && config.features[key.slice(9)] !== value) throw fault('chat_codex_unsupported');
  }
  const servers = Object.entries(config.mcp_servers).filter(([, server]) => server?.enabled !== false).map(([id]) => id);
  if (servers.length > 64 || servers.some(id => !/^[A-Za-z0-9_-]{1,80}$/.test(id))) throw fault('chat_codex_unsupported');
  return servers;
}
async function account(rpc, signal) {
  // account/read groups programmatic identities with ChatGPT. This metadata-only method
  // distinguishes an OAuth session managed by the local CLI without exporting its token.
  const auth = await rpc.call('getAuthStatus', { includeToken: false, refreshToken: false }, signal, 'chat_codex_login');
  if (auth?.authMethod !== 'chatgpt' || auth.authToken != null || auth.requiresOpenaiAuth !== true) throw fault('chat_codex_login');
  const info = await rpc.call('account/read', { refreshToken: false }, signal, 'chat_codex_login');
  if (info?.requiresOpenaiAuth !== true || info.account?.type !== 'chatgpt') throw fault('chat_codex_login');
  const routing = info.workspaceRouting;
  if (!text(info.userId, 320) || !info.userId.trim() || !text(routing?.chatgptAccountId, 300) ||
      !routing.chatgptAccountId.trim()) throw fault('chat_codex_login');
  if (!['https://chatgpt.com', 'https://gov.chatgpt.com'].includes(routing.backendOrigin)) throw fault('chat_codex_unsupported');
  return JSON.stringify([info.userId, routing.chatgptAccountId, routing.backendOrigin]);
}
async function prepare(rpc, cwd, signal) {
  const init = await rpc.call('initialize', { clientInfo: { name: 'hermes_workbench', title: 'Hermes Workbench', version: '1' },
    capabilities: { experimentalApi: true } }, signal, 'chat_codex_unsupported').catch(error => {
    // Older binaries can exit before initialize when they cannot parse strict settings.
    throw error.code === 'chat_codex_incomplete' ? fault('chat_codex_unsupported') : error;
  });
  const version = typeof init?.userAgent === 'string' && /^hermes_workbench\/(\S+)/.exec(init.userAgent)?.[1];
  if (!supportedCliVersions.includes(version)) throw fault('chat_codex_unsupported');
  rpc.send({ method: 'initialized', params: {} });
  await rpc.call('thread/sample/cancel', { requestId: 'unissued-capability-check' }, signal, 'chat_codex_unsupported');
  const owner = await account(rpc, signal);
  const epoch = rpc.ownerEpoch;
  const config = (await rpc.call('config/read', { cwd, includeLayers: false }, signal, 'chat_codex_unsupported'))?.config;
  return { owner, epoch, servers: verifyConfig(config) };
}
function declaredReasoning(item) {
  // Expose only short protocol values. Descriptions and unrelated profile
  // metadata stay in this process. Malformed metadata cannot invent a choice.
  const rows = item.supportedReasoningEfforts;
  if (!Array.isArray(rows) || !rows.length || rows.length > 32) return;
  const efforts = rows.map(row => row?.reasoningEffort);
  if (!efforts.every(value => typeof value === 'string' && /^[a-z][a-z0-9_-]{0,31}$/.test(value))) return;
  const defaultEffort = item.defaultReasoningEffort;
  return { efforts: [...new Set(efforts)], ...(efforts.includes(defaultEffort) ? { defaultEffort } : {}) };
}
async function directory(rpc, signal, key, { owner, epoch }) {
  const choices = [], reasoning = {}, seen = new Set(), cursors = new Set();
  let cursor = null;
  do {
    const page = await rpc.call('model/list', { modelProvider: 'openai', includeHidden: false, limit: 100, cursor }, signal);
    if (!Array.isArray(page?.data) || page.data.length > 100 || cursors.size >= 16) throw fault('chat_codex_incomplete');
    for (const item of page.data) {
      if (item?.hidden !== false || !modelId(item.model) || !modelId(item.id) ||
          !Array.isArray(item.inputModalities) || !item.inputModalities.includes('text')) continue;
      const id = 'codex:' + item.id;
      if (seen.has(id)) throw fault('chat_codex_incomplete');
      if (choices.length >= 512) throw fault('chat_codex_incomplete');
      seen.add(id);
      const identity = createHmac('sha256', key).update(JSON.stringify(['workbench-codex-text/1', owner, 'openai', id, item.model])).digest('hex');
      const levels = declaredReasoning(item);
      if (levels) reasoning[identity] = levels;
      choices.push({ kind: 'codex', id, model: item.model, label: 'Codex · ' + item.model, identity });
    }
    cursor = page.nextCursor;
    if (cursor !== null && (!text(cursor, 1024) || !cursor || cursors.has(cursor))) throw fault('chat_codex_incomplete');
    cursors.add(cursor);
  } while (cursor !== null);
  if (rpc.ownerEpoch !== epoch) throw fault('chat_codex_target');
  return { choices, reasoning, owner, epoch };
}

function promptOf(system, messages) {
  if (!text(system, 32_768) || !Array.isArray(messages) || !messages.length || messages.length > 80 ||
      messages.at(-1)?.role !== 'user') throw fault('chat_codex_input');
  let total = system.length;
  const history = messages.map(message => {
    if (!object(message) || !['user', 'assistant'].includes(message.role) || !text(message.content, 131_072) || !message.content.trim()) throw fault('chat_codex_input');
    total += message.content.length;
    return { role: message.role, content: message.content };
  });
  if (total > 196_608) throw fault('chat_codex_input');
  return JSON.stringify({ system, messages: history });
}

async function sampleText(rpc, cwd, signal, info, target, prompt, maxBytes = 65_536) {
  const chosen = info.choices.find(choice => target?.kind === 'codex' && choice.id === target.id &&
    choice.model === target.model && choice.identity === target.identity && choice.label === target.label);
  if (!chosen) throw fault('chat_codex_target');
  const effort = target.reasoningEffort;
  if (effort !== undefined && !info.reasoning[chosen.identity]?.efforts.includes(effort)) throw fault('model_chat_effort');
  const sameOwner = async () => {
    if (info.owner !== await account(rpc, signal) || rpc.ownerEpoch !== info.epoch) throw fault('chat_codex_target');
  };
  await sameOwner();
  // thread/sample needs a completed turn on a dedicated root. Token-budget compaction creates it locally,
  // without model inference, shell execution, or storing user text in the root. Only the sample gets the transcript.
  // The sample override alone can be ignored on providers that cannot update
  // a cached context. Pin it on this isolated thread and verify before sending text.
  const started = await rpc.call('thread/start', { cwd, model: chosen.model, modelProvider: 'openai', allowProviderModelFallback: false,
    ...(effort !== undefined ? { config: { model_reasoning_effort: effort } } : {}),
    serviceTier: 'default', approvalPolicy: 'never', sandbox: 'read-only', environments: [], selectedCapabilityRoots: [],
    dynamicTools: [], ephemeral: false, historyMode: 'legacy', baseInstructions: fixedInstructions, developerInstructions: fixedInstructions }, signal);
  const thread = started?.thread;
  if (!protocolId(thread?.id) || thread.parentThreadId != null || thread.forkedFromId != null ||
      !Array.isArray(thread.turns) || thread.turns.length !== 0) throw fault('chat_codex_incomplete');
  rpc.seedId = thread.id;
  try {
    if (started.model !== chosen.model || started.modelProvider !== 'openai') throw fault('chat_codex_target');
    if (effort !== undefined && started.reasoningEffort !== effort) throw fault('model_chat_effort');
    if (thread.ephemeral !== false || !Array.isArray(thread.environments) || thread.environments.length ||
        started.cwd !== cwd || started.approvalPolicy !== 'never' || started.sandbox?.type !== 'readOnly' ||
        started.sandbox.networkAccess !== false || started.serviceTier !== 'default' ||
        !Array.isArray(started.instructionSources) || started.instructionSources.length) throw fault('chat_codex_unsupported');
    await rpc.call('thread/compact/start', { threadId: thread.id }, signal, 'chat_codex_unsupported');
    const seed = await rpc.seed(signal);
    if (!protocolId(seed?.id) || seed.status !== 'completed' || seed.error != null) throw fault('chat_codex_incomplete');
    await sameOwner();
    const reply = await rpc.call('thread/sample', { threadId: thread.id, expectedTurnId: seed.id, prompt,
      model: chosen.model, ...(effort !== undefined ? { effort } : {}), disableMcp: true, interruptOnCancel: true }, signal);
    await sameOwner();
    if (reply?.sourceTurnId !== seed.id || !protocolId(reply.responseId) || !text(reply.text, maxBytes) ||
        !reply.text.trim() || Buffer.byteLength(reply.text) > maxBytes) throw fault('chat_codex_incomplete');
    return reply.text;
  } finally {
    // The root contains only built-in setup. Even after client cancellation finish its bounded cleanup.
    if (!rpc.failure) {
      const cleanup = AbortSignal.timeout(1700);
      if (signal.aborted && rpc.sampleId) await rpc.call('thread/sample/cancel', { requestId: rpc.sampleId }, cleanup).catch(() => {});
      await rpc.call('thread/delete', { threadId: rpc.seedId }, cleanup).catch(() => {});
    }
  }
}

export function createCodexChatRuntime({ env = process.env, platform = process.platform, arch = process.arch, identityKey = randomBytes(32),
  spawnImpl = spawn, timeoutMs = 150_000, managed = createSubscription({env,platform,arch,spawnImpl}) } = {}) {
  let active = 0, changing = false, revision = 0;
  // Windows treats all spellings of CODEX_HOME as the same variable.
  const cleanEnv=isolated=>Object.fromEntries(Object.entries(env).filter(([name])=>
    allowedEnv.has(name.toLowerCase())&&(!isolated||name.toLowerCase()!=='codex_home')));
  async function run(signal, mode, perform, candidate) {
    if (signal?.aborted) throw fault('chat_codex_interrupted');
    if (active >= 4 || changing && !candidate) throw fault('chat_codex_busy');
    active++;
    const controller = new AbortController();
    const abort = () => controller.abort(fault('chat_codex_interrupted'));
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => controller.abort(fault('chat_codex_timeout')), Math.min(timeoutMs, mode === 'catalog' ? 12_000 : mode === 'reading' ? 150_000 : 50_000));
    let cwd, rpc;
    try {
      const guard = controller.signal;
      const account = candidate ?? await managed?.current(guard);
      const file = account?.file ?? await duringDiscovery(findCodex(env, platform, arch, guard), guard);
      cwd = await realpath(await mkdtemp(path.join(tmpdir(), 'hermes-codex-chat-')));
      if (guard.aborted) throw terminal(guard);
      const childEnv=cleanEnv(!!account);
      if(account)childEnv.CODEX_HOME=account.home;
      const start = disabled => {
        const args = ['app-server', '--stdio', '--strict-config', '-c', 'log_dir=' + JSON.stringify(cwd)];
        if(account)args.push('-c','cli_auth_credentials_store="file"');
        for (const [name, value] of Object.entries(settings)) args.push('-c', name + '=' + JSON.stringify(value));
        for (const id of disabled) args.push('-c', 'mcp_servers.' + id + '.enabled=false');
        return new AppServer(spawnImpl(file, args, { cwd, env: childEnv, windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'ignore'] }));
      };
      rpc = start([]);
      let prepared = await prepare(rpc, cwd, guard);
      if (prepared.servers.length) {
        // Codex merges settings tables. An empty mcp_servers table cannot suppress existing servers.
        // Inspect without starting a thread, then apply flags to this child only and check the effective result.
        await rpc.close();
        if (guard.aborted) throw terminal(guard);
        rpc = start(prepared.servers);
        prepared = await prepare(rpc, cwd, guard);
        if (prepared.servers.length) throw fault('chat_codex_unsupported');
      }
      const info = await directory(rpc, guard, identityKey, prepared);
      return await perform(rpc, cwd, guard, info);
    } catch (error) { throw error instanceof CodexChatFault ? error : fault('chat_codex_unavailable'); }
    finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      try { await rpc?.close(); }
      finally {
        if (cwd) await rm(cwd, { recursive: true, force: true, maxRetries: 2 }).catch(() => {});
        active--;
      }
    }
  }
  return {
    get revision(){return revision;},
    async subscription({action,signal}){
      if(!managed)throw fault('chat_codex_platform');
      if(changing||active)throw fault('chat_codex_busy');
      changing=true;
      try{
        if(action==='login' && await managed.linked())throw fault('chat_codex_linked');
        const state=await managed.change(action,signal,cleanEnv(true),candidate=>
          run(signal,'catalog',()=>undefined,candidate));
        if(action!=='prepare')revision++;
        return {state};
      }catch(error){
        if(signal.aborted)throw fault('chat_codex_interrupted');
        if(error instanceof CodexChatFault)throw error;
        throw fault(action==='prepare'?'chat_codex_download':action==='login'?'chat_codex_browser':'chat_codex_disconnect');
      }finally{changing=false;}
    },
    async catalog({ signal } = {}) {
      const linked=await managed?.linked().catch(()=>false) ? {managed:true} : {};
      try {
        return await run(signal, 'catalog', (_rpc, _cwd, _guard, info) => info.choices.length ? { ...linked,choices: info.choices, ...(Object.keys(info.reasoning).length ? {reasoning:info.reasoning} : {}) } :
          { ...linked,choices: [], notice: '当前 Codex 登录没有列出可用文本模型。' });
      } catch (error) {
        const issue = error instanceof CodexChatFault && Object.hasOwn(errors, error.code) ? error.code : 'chat_codex_unavailable';
        if (issue === 'chat_codex_interrupted') throw error;
        return { ...linked,choices: [], issue, notice: errors[issue][1] };
      }
    },
    // Re-resolve the opaque account/workspace/model identity inside the
    // same isolated process that will sample. A cached picker is never authority.
    async completeReading({ identity, model, system, material, signal }) {
      const prompt = promptOf(system, [{ role: 'user', content: material }]);
      return run(signal, 'reading', (rpc, cwd, guard, info) => {
        const target = info.choices.find(item => item.identity === identity && item.model === model);
        if (!target) throw fault('chat_codex_target');
        // The Reader contract permits 32k characters of multilingual JSON.
        return sampleText(rpc, cwd, guard, info, target, prompt, 131_072);
      });
    },
    async complete({ target, system, messages, signal }) {
      const prompt = promptOf(system, messages);
      return run(signal, 'chat', (rpc, cwd, guard, info) => sampleText(rpc, cwd, guard, info, target, prompt));
    },
  };
}
