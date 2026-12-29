import { lstat, chmod } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

function runPowerShell(script, path) {
  const setup = `Import-Module (Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\Modules\\Microsoft.PowerShell.Security\\Microsoft.PowerShell.Security.psd1') -ErrorAction Stop;`;
  // A worker shares the app's cwd. Never search that directory for the ACL tool.
  const exe = join(process.env.SYSTEMROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const result = spawnSync(exe, ['-NoProfile', '-NonInteractive', '-Command', setup + script], { encoding: 'utf8', windowsHide: true, timeout: 10_000, env: { ...process.env, SIYUAN_BRIDGE_ACL_PATH: path } });
  if (result.status !== 0 || result.error) throw new Error('Bridge private file permission check failed');
  return result.stdout.trim();
}

async function checkRegularPath(path, directory) {
  const info = await lstat(path);
  if (info.isSymbolicLink() || (directory ? !info.isDirectory() : !info.isFile())) throw new Error('Bridge private file path is unsafe');
  return info;
}

export async function verifyPrivatePath(path, directory) {
  const info = await checkRegularPath(path, directory);
  if (process.platform === 'win32') {
    const script = `$ErrorActionPreference='Stop';$p=$env:SIYUAN_BRIDGE_ACL_PATH;$a=Get-Acl -LiteralPath $p;$me=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value;$allowed=@($a.Access | Where-Object { $_.AccessControlType -eq 'Allow' } | ForEach-Object { $_.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value });if($a.AreAccessRulesProtected -ne $true -or $allowed.Count -eq 0 -or @($allowed | Where-Object { $_ -ne $me -and $_ -ne 'S-1-5-18' }).Count -ne 0 -or $allowed -notcontains $me){exit 3};'ok'`;
    if (runPowerShell(script, path) !== 'ok') throw new Error('Bridge private file permission check failed');
  } else if ((info.mode & 0o077) !== 0) {
    throw new Error('Bridge private file permission check failed');
  }
}

export async function restrictPrivatePath(path, directory) {
  await checkRegularPath(path, directory);
  if (process.platform === 'win32') {
    const script = `$ErrorActionPreference='Stop';$p=$env:SIYUAN_BRIDGE_ACL_PATH;$a=Get-Acl -LiteralPath $p;$me=[System.Security.Principal.WindowsIdentity]::GetCurrent().User;$a.SetAccessRuleProtection($true,$false);foreach($r in @($a.Access)){$a.RemoveAccessRuleSpecific($r)};$inherit=if((Get-Item -LiteralPath $p).PSIsContainer){[System.Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [System.Security.AccessControl.InheritanceFlags]::ObjectInherit}else{[System.Security.AccessControl.InheritanceFlags]::None};$rule=[System.Security.AccessControl.FileSystemAccessRule]::new($me,[System.Security.AccessControl.FileSystemRights]::FullControl,$inherit,[System.Security.AccessControl.PropagationFlags]::None,[System.Security.AccessControl.AccessControlType]::Allow);$a.AddAccessRule($rule);Set-Acl -LiteralPath $p -AclObject $a`;
    runPowerShell(script, path);
  } else {
    await chmod(path, directory ? 0o700 : 0o600);
  }
  await verifyPrivatePath(path, directory);
}
