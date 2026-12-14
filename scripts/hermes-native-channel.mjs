// The official local client handshake. Never look for browser sessions, listen on
// a port, start an owner, or forward a Bridge/Studio credential to the gateway.
import { spawn } from 'node:child_process';
import { statSync, constants, accessSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { homedir } from 'node:os';

const args = ['--profile', 'default', 'gateway', 'tickets', '--serve', '--json'];
const unavailable = state => Object.assign(Error('本机 Hermes 接入未完成'), { localState: state });
const valid = s => typeof s === 'string' && s.length > 0 && s.length <= 4096 && !/[\x00-\x1f]/.test(s);

export function installedHermes(env = process.env) {
  const home = homedir(), win = process.platform === 'win32';
  // The current Windows installer stages the CLI under %LOCALAPPDATA%/hermes/bin.
  // Discover it even when SiYuan inherited PATH before the installer completed.
  const app = win && env.LOCALAPPDATA && join(env.LOCALAPPDATA,'hermes');
  const roots = [env.HERMES_HOME,app,join(home,'.hermes'),app && join(app,'.hermes')];
  const dirs = [...roots.filter(Boolean).map(p => join(p,'bin')), join(home,'.local','bin'), ...(env.PATH || '').split(delimiter)];
  for (const dir of new Set(dirs)) {
    if (!isAbsolute(dir) || resolve(dir) === process.cwd() || (win && !/^[A-Za-z]:[\\/]/.test(dir))) continue;
    for (const file of win ? ['hermes.exe','hermes.cmd'] : ['hermes']) {
      const path = join(dir, file);
      try {
        if (!statSync(path).isFile()) continue;
        accessSync(path, constants.X_OK);
        return path;
      } catch { /* another standard launcher location */ }
    }
  }
}

function start(path) {
  const env = { NoDefaultCurrentDirectoryInExePath:'1', PYTHONUTF8:'1' };
  for (const key of ['HOME','USERPROFILE','PATH','PATHEXT','SYSTEMROOT','WINDIR','SYSTEMDRIVE','COMSPEC','HOMEDRIVE','HOMEPATH',
    'APPDATA','LOCALAPPDATA','PROGRAMDATA','PROGRAMFILES','TEMP','TMP','TMPDIR','LANG','XDG_RUNTIME_DIR','XDG_CONFIG_HOME',
    'XDG_DATA_HOME','XDG_CACHE_HOME','HERMES_HOME','HERMES_INSTALL_DIR']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const options = { cwd:dirname(path), windowsHide:true, shell:false, stdio:['pipe','pipe','ignore'], env };
  if (process.platform === 'win32' && path.endsWith('.cmd')) {
    // Only literals go through cmd. Even a path with metacharacters is passed as cwd.
    return spawn(join(env.SYSTEMROOT,'System32','cmd.exe'), ['/d','/s','/c','.\\hermes.cmd',...args], options);
  }
  return spawn(path, args, options);
}

export function nativeEndpoint(message) {
  const ep = message?.endpoint;
  if (message?.type !== 'hello' || message.protocol !== 1 || ep?.runtime_protocol !== 1 ||
      !valid(ep.instance_id) || !valid(ep.profile_id) || !Array.isArray(ep.capabilities) ||
      !ep.capabilities.includes('session-authority-v1') || typeof ep.api_origin !== 'string' ||
      !/^http:\/\/(?:127\.0\.0\.1|\[::1\]):[1-9]\d{0,4}$/.test(ep.api_origin) ||
      new URL(ep.api_origin).origin !== ep.api_origin) throw unavailable('incompatible');
  return Object.freeze({ origin:ep.api_origin, instance:ep.instance_id, profile:ep.profile_id });
}

// Short bursts of parallel checks share the CLI process. Every use gets its own
// one-use grant. No grant cache, disk state, private CLI stderr or raw error text.
export function nativeChannel(launcher, launch = start, idleMs = 6000) {
  let active;
  function open() {
    const child = launch(launcher);
    const pending = new Map();
    let seq = 0, timer, closed = false, buffer = '', endpoint;
    const channel = { request, close };
    active = channel;
    function close(state = 'offline') {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      if (active === channel) active = undefined;
      for (const p of pending.values()) p.reject(unavailable(state));
      pending.clear();
      child.stdin.end();
      // Give the official command time to handle EOF. Only our CLI child is owned here.
      const end = setTimeout(() => { if (child.exitCode === null) child.kill(); }, 1200);
      end.unref();
      child.once('close', () => clearTimeout(end));
    }
    function deadline() { clearTimeout(timer); timer = setTimeout(close, pending.size ? 6500 : idleMs); timer.unref(); }
    function write(id, purpose) { child.stdin.write(JSON.stringify({id,purpose}) + '\n'); }
    function request(purpose, expected) {
      return new Promise((resolve, reject) => {
        if (closed || (expected && endpoint && !sameEndpoint(expected,endpoint))) return reject(unavailable('offline'));
        const id = ++seq;
        pending.set(id,{purpose,expected,resolve,reject});
        if (pending.size === 1) deadline();
        if (endpoint) write(id,purpose);
      });
    }
    for (const stream of [child, child.stdout, child.stdin]) stream.on('error', () => close());
    child.once('close', () => close());
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      if (closed) return;
      buffer += chunk;
      try {
        let n;
        while ((n = buffer.indexOf('\n')) !== -1) {
          if (n > 65536) throw Error();
          const line = JSON.parse(buffer.slice(0,n));
          buffer = buffer.slice(n+1);
          if (!endpoint) {
            if (line?.type === 'error') return close(['authorization','profile_mismatch','gateway_elevated','gateway_other_session'].includes(line.error?.reason_code) ? 'auth_failed' : 'offline');
            endpoint = nativeEndpoint(line);
            for (const [id,p] of pending) {
              if (p.expected && !sameEndpoint(p.expected,endpoint)) return close();
              write(id,p.purpose);
            }
          } else {
            const p = pending.get(line?.id);
            if (!p) throw Error();
            // A live broker can outlast its owner. A refused stale ticket is not
            // proof of an authorization failure. Rediscover on the next read.
            if (line.ok === false) return close(line.error?.code==='ticket_unavailable'?'offline':'incompatible');
            if (line.ok !== true || typeof line.ticket !== 'string' || !/^[A-Za-z0-9._~-]{16,4096}$/.test(line.ticket)) throw Error();
            pending.delete(line.id);
            p.resolve({endpoint,ticket:line.ticket});
            if (!pending.size) deadline();
          }
        }
        if (buffer.length > 65536) throw Error();
      } catch { close('incompatible'); }
    });
    return channel;
  }
  function sameEndpoint(a,b) { return a.origin === b.origin && a.instance === b.instance && a.profile === b.profile; }
  return {
    grant(purpose, expected) {
      if (!['interactive','native-http'].includes(purpose)) throw unavailable('incompatible');
      return (active ?? open()).request(purpose,expected);
    },
    close() { active?.close(); },
  };
}
