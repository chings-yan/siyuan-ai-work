// Only use the official local client. No browser session, port search, second
// gateway or Bridge/Studio credential is involved in this connection.
import { execFile, spawn } from 'node:child_process';
import { statSync, constants, accessSync, realpathSync } from 'node:fs';
import { posix, win32, dirname, join } from 'node:path';
import { homedir } from 'node:os';

const args = ['--profile', 'default', 'gateway', 'tickets', '--serve', '--json'];
const unavailable = (state,issue) => Object.assign(Error('本机 Hermes 接入未完成'), {localState:state,localIssue:issue});
const valid = s => typeof s === 'string' && s.length > 0 && s.length <= 4096 && !/[\x00-\x1f]/.test(s);
const localDrive = path => valid(path) && /^[A-Za-z]:[\\/]/.test(path) && !/[<>:"|?*]/.test(path.slice(2));
const fileExists = path => {
  try { return statSync(path).isFile(); } catch { return false; }
};
function checkExecutable(path) {
  accessSync(path,constants.X_OK);
  return realpathSync.native(path);
}
const directoryExists = path => {
  try { return statSync(path).isDirectory(); } catch { return false; }
};

// Explorer may still carry the environment from sign-in. Like Hermes Desktop,
// consult only the current user's HERMES_HOME when no process override exists.
// Use a fixed command and UTF-8 output so paths containing Chinese survive.
function windowsUserHome(env) {
  if (!localDrive(env.SYSTEMROOT)) return;
  return new Promise(resolve => {
    const exe = win32.join(env.SYSTEMROOT,'System32','WindowsPowerShell','v1.0','powershell.exe');
    const query = "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8;[Console]::Write([Environment]::GetEnvironmentVariable('HERMES_HOME','User'))";
    execFile(exe,['-NoLogo','-NoProfile','-NonInteractive','-Command',query],
      {windowsHide:true,timeout:1800,maxBuffer:16384,encoding:'utf8',shell:false,
       env:{SystemRoot:env.SYSTEMROOT,USERPROFILE:env.USERPROFILE,LOCALAPPDATA:env.LOCALAPPDATA,APPDATA:env.APPDATA}},
      (error,out) => resolve(error ? undefined : out.trim() || undefined));
  });
}

// Hermes Desktop's stable product identities and MSIX manifest. The packaged
// binary cannot be run directly by an external process such as SiYuan.
const windowsPublishers = new Map([
  ['NousResearch.HermesBundled','CN=Nous Research Inc., O=Nous Research Inc., L=Austin, S=Texas, C=US'],
  ['NousResearchInc.HermesAgent','CN=EE6D86E4-606F-4E38-B940-AD7248C9D519'],
]);
const packagedCli = 'app\\resources\\agent-payload\\bin\\hermes.exe';
export function windowsPackageQuery() {
  // Only fixed product constants enter this command. No user input, package
  // path, application arguments or service credentials cross the shell boundary.
  const names = [...windowsPublishers.keys()].map(name=>"'"+name+"'").join(',');
  return [
    "$ErrorActionPreference='Stop'",
    "$ProgressPreference='SilentlyContinue'",
    '[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)',
    '$packages = @(foreach ($name in @('+names+')) {Appx\\Get-AppxPackage -Name $name -PackageTypeFilter Main})',
    // Only use the foreground user's running desktop to resolve a tie between
    // registered packages. Never execute a process path or return it to Node.
    '$running=@()',
    'if ($packages.Count -gt 1) {',
    '  $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value',
    '  $session=[Diagnostics.Process]::GetCurrentProcess().SessionId',
    '  $filter="Name=\'Hermes Agent.exe\' AND SessionId=$session"',
    '  $targets=Get-CimInstance -ClassName Win32_Process -Filter $filter -Property ProcessId,ExecutablePath -ErrorAction SilentlyContinue',
    '  foreach ($proc in $targets) {',
    '    $owner=Invoke-CimMethod -InputObject $proc -MethodName GetOwnerSid -ErrorAction SilentlyContinue',
    '    if ($owner.Sid -eq $sid -and $proc.ExecutablePath) {$running+=$proc.ExecutablePath}',
    '  }',
    '}',
    '$rows = foreach ($pkg in $packages) {',
    '    $name=$pkg.Name',
    '    $xml=Appx\\Get-AppxPackageManifest -Package $pkg.PackageFullName',
    '    $id=$xml.Package.Identity',
    '    if ($id.Name -cne $name -or $id.Publisher -ine $pkg.Publisher) {continue}',
    // Stable Hermes declares the CLI on an extension of the GUI. Other
    // builds put it on a dedicated Application. Verify the effective target
    // and alias on the very same extension, never unrelated siblings.
    '    $cli=@(foreach ($app in $xml.Package.Applications.Application) {',
    '      foreach ($ext in $app.SelectNodes("./*[local-name()=\'Extensions\']/*[local-name()=\'Extension\' and @Category=\'windows.appExecutionAlias\']")) {',
    "        $target=if ($ext.HasAttribute('Executable')) {$ext.GetAttribute('Executable')} else {$app.GetAttribute('Executable')}",
    "        if ($target -ine '"+packagedCli+"') {continue}",
    '        foreach ($alias in $ext.SelectNodes("./*[local-name()=\'AppExecutionAlias\']/*[local-name()=\'ExecutionAlias\']")) {',
    "          if ($alias.GetAttribute('Alias') -ieq 'hermes.exe') {$true}",
    '        }',
    '      }',
    '    })',
    "    $active=$running -contains ([IO.Path]::Combine($pkg.InstallLocation,'app','Hermes Agent.exe'))",
    '    [pscustomobject]@{name=$name;publisher=$pkg.Publisher;signature=[string]$pkg.SignatureKind;status=[string]$pkg.Status;development=$pkg.IsDevelopmentMode;declaresCli=($cli.Count -eq 1);family=$pkg.PackageFamilyName;running=$active}',
    '}',
    '[Console]::Write((ConvertTo-Json -InputObject @($rows) -Compress))',
  ].join('\n');
}

async function windowsPackages(env) {
  if (!localDrive(env.SYSTEMROOT)) return [];
  const system = win32.join(env.SYSTEMROOT,'System32');
  const ps = win32.join(system,'WindowsPowerShell','v1.0');
  const query=windowsPackageQuery();
  const output = await new Promise((resolve,reject) => {
    execFile(win32.join(ps,'powershell.exe'),['-NoLogo','-NoProfile','-NonInteractive','-Command',query],
      {windowsHide:true,shell:false,timeout:3500,maxBuffer:16384,encoding:'utf8',
       env:{SystemRoot:env.SYSTEMROOT,WINDIR:env.SYSTEMROOT,USERPROFILE:env.USERPROFILE,
         LOCALAPPDATA:env.LOCALAPPDATA,APPDATA:env.APPDATA,TEMP:env.TEMP,TMP:env.TMP,
         PATH:system+';'+ps,PSModulePath:win32.join(ps,'Modules')}},
      (error,out) => error ? reject(unavailable('offline','package_query_failed')) : resolve(out));
  });
  return JSON.parse(output.trim());
}

function verifiedPackage(pkg) {
  return pkg && windowsPublishers.has(pkg.name) && windowsPublishers.get(pkg.name)===pkg.publisher &&
    pkg.status==='Ok' && pkg.development===false && pkg.declaresCli===true &&
    (pkg.signature==='Store' || (pkg.name==='NousResearch.HermesBundled' &&
      ['Enterprise','Developer'].includes(pkg.signature))) &&
    typeof pkg.family==='string' && pkg.family.startsWith(pkg.name+'_') &&
    /^[a-z0-9]{13}$/i.test(pkg.family.slice(pkg.name.length+1));
}

// Check the link itself. Following it with realpath or accepting a regular
// file here would lose the Windows package identity required for activation.
function windowsAliasPresent(file,env) {
  if (!localDrive(env.SYSTEMROOT)) return false;
  const exe=win32.join(env.SYSTEMROOT,'System32','fsutil.exe');
  return new Promise(resolve=>{
    execFile(exe,['reparsepoint','query',file],{
      windowsHide:true,shell:false,timeout:1200,maxBuffer:65536,encoding:'latin1',
      env:{SystemRoot:env.SYSTEMROOT,WINDIR:env.SYSTEMROOT},
    },(error,out)=>resolve(!error && /0x8000001b\b/i.test(out.split(/\r?\n/,1)[0])));
  });
}

export async function installedHermes(env = process.env, {
  platform = process.platform, home = homedir(), cwd = process.cwd(),
  readWindowsPackages = windowsPackages, aliasPresent = windowsAliasPresent,
  readUserHome = windowsUserHome, isFile = fileExists, isDirectory = directoryExists, executable = checkExecutable,
} = {}) {
  const win = platform === 'win32', p = win ? win32 : posix;
  const absolute = path => win ? localDrive(path) : valid(path) && p.isAbsolute(path);
  const key = path => win ? p.normalize(path).toLowerCase() : p.normalize(path);
  const suffix = env.HERMES_DATA_DIR_SUFFIX || '';
  if (/[\\/]/.test(suffix)) return [];
  let root = env.HERMES_HOME;
  if (!root && env.HERMES_DESKTOP_USER_DATA_DIR) {
    if (!absolute(env.HERMES_DESKTOP_USER_DATA_DIR)) return [];
    root = p.join(env.HERMES_DESKTOP_USER_DATA_DIR,'hermes-home');
  }
  if (win && root === undefined) root = await readUserHome(env);
  if (!root) {
    const legacy = p.join(home,'.hermes');
    root = win ? p.join(env.LOCALAPPDATA || p.join(home,'AppData','Local'),'hermes'+suffix) : legacy+suffix;
    if (win && !suffix && !isDirectory(root) && isDirectory(legacy)) root = legacy;
  }
  if (!absolute(root)) return [];
  root = p.normalize(root);
  if (p.basename(p.dirname(root)).toLowerCase()==='profiles') root = p.dirname(p.dirname(root));
  const paths = [], seen = new Set();
  const apps = win ? p.join(env.LOCALAPPDATA || p.join(home,'AppData','Local'),'Microsoft','WindowsApps') : '';
  const appAlias = file => win && key(file).startsWith(key(apps)+p.sep);
  function add(file) {
    if (!absolute(file) || key(p.dirname(file))===key(cwd) || seen.has(key(file))) return;
    if (appAlias(file)) return; // The shared alias can be owned by a different package.
    seen.add(key(file));
    if (!isFile(file)) return;
    try {
      const real = executable(file);
      if (win) {
        if (!localDrive(real) || key(p.dirname(real))===key(cwd)) return;
        if (appAlias(real)) return;
        const resources = p.join(p.dirname(real),'resources');
        if (isFile(p.join(resources,'app.asar')) || isDirectory(p.join(resources,'app.asar.unpacked'))) return;
      }
    } catch { return; }
    paths.push({path:file,home:root});
  }
  const bin = dir => {
    if (!absolute(dir)) return;
    for (const name of win ? ['hermes.exe','hermes.cmd'] : ['hermes']) add(p.join(dir,name));
  };
  const override = env.HERMES_DESKTOP_HERMES;
  if (absolute(override) && /^hermes(?:\.exe|\.cmd)?$/i.test(p.basename(override))) add(override);
  const installations = [env.HERMES_DESKTOP_HERMES_ROOT,env.HERMES_INSTALL_DIR,p.join(root,'hermes-agent')].filter(absolute);
  for (const dir of installations) bin(p.join(dir,'.hermes','bin'));
  bin(p.join(root,'bin'));
  for (const dir of installations) for (const venv of ['venv','.venv']) bin(p.join(dir,venv,win?'Scripts':'bin'));
  if (win) bin(p.join(env.LOCALAPPDATA || p.join(home,'AppData','Local'),'hermes','bin'));
  bin(p.join(home,'.local','bin'));
  for (const dir of (env.PATH || env.Path || '').split(p.delimiter)) bin(dir.trim().replace(/^"(.+)"$/,'$1'));
  if (win && paths.length===0 && localDrive(apps)) {
    let packages;
    try { packages = await readWindowsPackages(env); }
    catch { throw unavailable('offline','package_query_failed'); }
    if (!Array.isArray(packages)) throw unavailable('offline','package_query_failed');
    const registered=packages.filter(verifiedPackage);
    const running=registered.filter(pkg=>pkg.running===true);
    for (const pkg of running.length ? running : registered) {
      const dir=p.join(apps,pkg.family);
      if (key(dir)===key(cwd)) continue;
      const file=p.join(dir,'hermes.exe');
      if (await aliasPresent(file,env)) paths.push({path:file,home:root});
    }
    if (registered.length && !paths.length) throw unavailable('offline','package_alias_missing');
  }
  return paths;
}

function start(launcher) {
  const path = typeof launcher === 'string' ? launcher : launcher.path;
  const env = { NoDefaultCurrentDirectoryInExePath:'1', PYTHONUTF8:'1' };
  for (const key of ['HOME','USERPROFILE','PATH','PATHEXT','SYSTEMROOT','WINDIR','SYSTEMDRIVE','COMSPEC','HOMEDRIVE','HOMEPATH',
    'APPDATA','LOCALAPPDATA','PROGRAMDATA','PROGRAMFILES','TEMP','TMP','TMPDIR','LANG','XDG_RUNTIME_DIR','XDG_CONFIG_HOME',
    'XDG_DATA_HOME','XDG_CACHE_HOME','HERMES_HOME','HERMES_INSTALL_DIR']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  if (launcher.home) env.HERMES_HOME = launcher.home;
  const options = { cwd:dirname(path), windowsHide:true, shell:false, stdio:['pipe','pipe','ignore'], env };
  if (process.platform === 'win32' && path.toLowerCase().endsWith('.cmd')) {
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
    let child;
    try { child = launch(launcher); } catch { throw unavailable('offline','launcher_failed'); }
    const pending = new Map();
    let seq = 0, timer, closed = false, buffer = '', endpoint;
    const channel = { request, close };
    active = channel;
    function close(state = 'offline', issue = endpoint ? 'gateway_offline' : 'launcher_failed') {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      if (active === channel) active = undefined;
      for (const p of pending.values()) p.reject(unavailable(state,issue));
      pending.clear();
      child.stdin.end();
      // Give the official command time to handle EOF. Only our CLI child is owned here.
      const end = setTimeout(() => { if (child.exitCode === null) child.kill(); }, 1200);
      end.unref();
      child.once('close', () => clearTimeout(end));
    }
    function deadline() { clearTimeout(timer); timer = setTimeout(() => close('offline','timeout'), pending.size ? 6500 : idleMs); timer.unref(); }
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
            if (line?.type === 'error') {
              const reason = line.error?.reason_code;
              if (['authorization','profile_mismatch','gateway_elevated','gateway_other_session'].includes(reason)) return close('auth_failed',reason);
              if (reason === 'profile_runs_elsewhere') return close('auth_failed','profile_mismatch');
              if (line.error?.code === 'incompatible') return close('incompatible','protocol');
              if (reason === 'control_timeout' || reason === 'deadline') return close('offline','timeout');
              return close('offline','gateway_offline');
            }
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
      } catch { close('incompatible','protocol'); }
    });
    return channel;
  }
  function sameEndpoint(a,b) { return a.origin === b.origin && a.instance === b.instance && a.profile === b.profile; }
  return {
    get active() { return Boolean(active); },
    grant(purpose, expected) {
      if (!['interactive','native-http'].includes(purpose)) throw unavailable('incompatible');
      return (active ?? open()).request(purpose,expected);
    },
    close() { active?.close(); },
  };
}

// Discovery belongs to a broker lifetime, never the lifetime of the Bridge.
// Parallel readers share the broker but each obtains a separate one-use ticket.
export function discoverChannel(discover = installedHermes) {
  let active, opening, generation = 0;
  async function connect(purpose, expected, version) {
    const paths = await discover();
    if (!paths.length) throw unavailable('offline','launcher_missing');
    let last;
    for (const launcher of paths.slice(0,3)) {
      if (generation !== version) throw unavailable('offline','gateway_offline');
      const channel = active = nativeChannel(launcher);
      try { return await channel.grant(purpose,expected); }
      catch (error) {
        channel.close();
        // Only a dead launcher can fall through. Never route around an owner
        // refusal, a profile mismatch or an unrecognised protocol.
        if (error.localIssue !== 'launcher_failed') throw error;
        last = error;
      }
    }
    throw last;
  }
  return {
    async grant(purpose, expected) {
      if (opening) await opening;
      if (active?.active) return active.grant(purpose,expected);
      const request = opening = connect(purpose,expected,generation);
      try { return await request; }
      finally { if (opening === request) opening = undefined; }
    },
    close() { generation++; active?.close(); active = undefined; opening = undefined; },
  };
}
