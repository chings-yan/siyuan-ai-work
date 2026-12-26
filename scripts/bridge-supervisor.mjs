import { Worker, MessageChannel, isMainThread } from 'node:worker_threads';
import { request } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import { mkdir, open, readFile, unlink } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultProjectRoot, resolveBridgeConfig, loadBridgeEnvironment, bridgeChildEnvironment } from './bridge-config.mjs';
import process from 'node:process';

export function supervisorLaunch(config = resolveBridgeConfig(), env = process.env) {
  return { args:[join(config.projectRoot,'scripts','bridge.mjs')], options:{cwd:config.projectRoot,env:bridgeChildEnvironment(config,env),stdio:'inherit',windowsHide:true}, health:{host:config.host,port:config.port} };
}

export function backoffDelay(restarts, { baseMs = 1000, maxMs = 30000 } = {}) {
  return Math.min(maxMs, baseMs * (2 ** restarts));
}

// Two windows can finish pairing while the first one's exclusive file is
// still empty. Don't mistake that in-progress write for a stale instance.
const claiming = new Set();
export async function acquireInstanceLock(lockPath) {
  const key = process.platform === 'win32' ? resolve(lockPath).toLowerCase() : resolve(lockPath);
  if (claiming.has(key)) throw new Error('already running');
  claiming.add(key);
  try {
    await mkdir(dirname(lockPath), { recursive: true });
    return await claimFile(lockPath);
  } finally { claiming.delete(key); }
}

async function claimFile(lockPath) {
  try {
    const handle = await open(lockPath, 'wx');
    try { await handle.writeFile(String(process.pid)); }
    catch (error) {
      await handle.close();
      await unlink(lockPath).catch(() => {});
      throw error;
    }
    return { release: async () => { await handle.close(); await unlink(lockPath).catch(() => {}); } };
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    let stale = false;
    let pid = 0;
    try { pid = Number((await readFile(lockPath, 'utf8')).trim()); } catch { stale = true; }
    if (!stale && pid === process.pid) throw new Error('already running');
    if (!stale && !pid) stale = true;
    if (!stale) { try { process.kill(pid, 0); } catch (e) { if (e.code === 'ESRCH') stale = true; } }
    if (stale) {
      await unlink(lockPath).catch(e => { if (e.code !== 'ENOENT') throw e; });
      return claimFile(lockPath);
    }
    throw new Error('already running');
  }
}

export function probeHealth(port = 8782, host = '127.0.0.1', timeoutMs = 1500) {
  return new Promise((resolve, reject) => {
    const req = request({ host, port, path: '/health', method: 'GET', timeout: timeoutMs }, res => {
      res.resume(); res.on('end', () => resolve({ status: res.statusCode }));
    });
    req.on('error', reject).on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
    req.end();
  });
}

export async function runSupervisor({
  config = resolveBridgeConfig(),
  lockPath = config.lockPath,
  spawnChild = () => { const launch = supervisorLaunch(config); return spawn(process.execPath,launch.args,launch.options); },
  health = () => probeHealth(config.port,config.host),
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  maxRestarts = Infinity,
  stopAfterRestarts = false,
  logger = console,
  signal,
} = {}) {
  const lock = await acquireInstanceLock(lockPath);
  let stopping = false;
  let child;
  const stop = () => { stopping = true; if (child && !child.killed) child.kill('SIGTERM'); };
  // Never install process-wide signal handlers in the SiYuan main process.
  if (signal) {
    if (signal.aborted) stopping = true;
    else signal.addEventListener('abort', stop, { once: true });
  } else {
    process.once('SIGINT', stop); process.once('SIGTERM', stop);
  }
  let restarts = 0;
  try {
    while (!stopping) {
      child = spawnChild();
      const exit = new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal })));
      try { await health(); logger.info?.('[bridge-supervisor] health ok'); } catch { logger.warn?.('[bridge-supervisor] bridge not healthy yet'); }
      const result = await exit;
      if (stopping) break;
      if (restarts >= maxRestarts) break;
      const delay = backoffDelay(restarts);
      restarts++;
      logger.warn?.(`[bridge-supervisor] child exited; restarting in ${delay}ms`);
      await sleep(delay);
      if (stopAfterRestarts && restarts > maxRestarts) break;
    }
  } finally {
    stop(); await lock.release();
    if (signal) signal.removeEventListener('abort', stop);
    else {
      process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop);
    }
  }
  return { restarts };
}

// Only the packaged bootstrap may request a service. Its private control port
// is never handed to the renderer. Bootstrap workers retire after pairing, so
// an active service only needs one persistent V8 isolate.
export function desktopBootstrap(env) {
  if (!isMainThread) throw new Error('Desktop main process required');
  const {port1, port2} = new MessageChannel();
  let worker;
  try {
    worker = new Worker(join(defaultProjectRoot, 'scripts', 'desktop-bridge.mjs'), {
      workerData: { role: 'siyuan-desktop-supervisor-v1', control: port2 },
      transferList: [port2], env, execArgv: []
    });
  } catch (error) {
    port1.close(); port2.close(); throw error;
  }
  worker.on('error', () => {}); // Guard even before remote listeners attach.
  port1.once('message', launch => {
    if (!launch?.env || !launch.health || !launch.lockPath) { port1.close(); return; }
    superviseDesktop(port1, launch);
  });
  port1.unref();
  return worker;
}

function superviseDesktop(port, {env, lockPath, health, ownerOrigin, young}) {
  const controller = new AbortController();
  let committed = false, started = false, fallback = false;
  port.on('message', message => {
    if (message === 'commit' && started) committed = true;
    if (message === 'stop') controller.abort();
  });
  port.once('close', () => { if (!committed) controller.abort(); });
  const argv = ownerOrigin ? ['--desktop-owner', ownerOrigin] : [];
  const script = join(defaultProjectRoot, 'scripts', 'bridge.mjs');
  // Keep both the script and cwd policy fixed. The bootstrap has already
  // resolved the isolated worker's environment and checked the store owner.
  void runSupervisor({
    config: {lockPath, ...health}, signal: controller.signal, logger: {},
    sleep: ms => wait(ms, undefined, {signal: controller.signal, ref: false}),
    spawnChild() {
      let service;
      try {
        service = new Worker(script, {argv, env, execArgv: [], name: 'HermesBridge',
          resourceLimits: young > 12 ? {maxYoungGenerationSizeMb:12} : undefined});
      } catch (error) {
        fallback = !started;
        throw error;
      }
      service.on('error', () => {}); // 'exit' drives the existing restart loop.
      // Detach the default pipes synchronously before any worker output.
      // Explicit stdout:true creates a referenced MessagePort when resumed
      // and prevents Node from exiting even after Worker.unref().
      service.stdout.unpipe().resume();
      service.stderr.unpipe().resume();
      service.unref();
      if (!started) { started = true; port.postMessage('started'); }
      return {once: (...args) => service.once(...args), kill: () => { void service.terminate().catch(() => {}); }};
    }
  }).catch(() => {}).finally(() => {
    // Only hand off to a standalone process after the lock is released.
    port.postMessage(fallback ? 'standalone' : 'stopped');
    port.close();
  });
}

if (process.argv[1] && basename(fileURLToPath(import.meta.url)) === 'bridge-supervisor.mjs' && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const config = loadBridgeEnvironment();
  const logPath = config.logPath;
  mkdirSync(dirname(logPath), { recursive: true });
  const log = createWriteStream(logPath, { flags: 'a' });
  const logger = { info: m => { log.write(`${new Date().toISOString()} INFO ${m}\n`); }, warn: m => { log.write(`${new Date().toISOString()} WARN ${m}\n`); } };
  runSupervisor({ logger, config }).catch(error => { log.write(`${new Date().toISOString()} ERROR ${error.message}\n`); process.exitCode = 1; });
}
