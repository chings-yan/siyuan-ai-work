import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
// @ts-expect-error Node companion
import {windowsPackageQuery,installedHermes} from '../scripts/hermes-native-channel.mjs';

// Execute the actual XML selection logic, replacing only the two Windows
// package cmdlets. This never enumerates installed applications or launches one.
const shell=process.platform==='win32'?join(process.env.SystemRoot!,'System32','WindowsPowerShell','v1.0','powershell.exe'):process.env.SIYUAN_TEST_PWSH;
test('Windows Hermes 的独立 CLI 和桌面扩展两种清单均需声明同一个专属执行别名',{skip:!shell},async()=>{
 const cli='app\\resources\\agent-payload\\bin\\hermes.exe',desktop='app\\Hermes Agent.exe';
 const extension=(path:string,alias='hermes.exe',category='windows.appExecutionAlias')=>
   `<u:Extension Category="${category}" ${path?'Executable="'+path+'"':''}><u:AppExecutionAlias><u:ExecutionAlias Alias="${alias}"/><u:ExecutionAlias Alias="hermes-agent.exe"/><u:ExecutionAlias Alias="hermes-acp.exe"/></u:AppExecutionAlias></u:Extension>`;
 const app=(exe:string,body:string)=>`<Application Executable="${exe}"><Extensions>${body}</Extensions></Application>`;
 const cases=[
  app(desktop,extension(cli)),
  app(desktop,'')+app(cli,extension(cli)),
  app(cli,extension('')),
  app(desktop,extension(cli,'other.exe')),
  app(cli,extension(desktop)),
  app(desktop,extension(cli,'hermes.exe','windows.appExtension')),
  app(desktop,extension(cli)+extension(cli)),
  app(cli,'')+app(desktop,extension(desktop)),
  app(desktop,extension('app\\..\\hermes.exe')),
  app(desktop,extension(cli,'other.exe')+extension('app\\other.exe')),
 ];
 const name='NousResearchInc.HermesAgent',family=name+'_sznbd6dv1j3v4',publisher='CN=EE6D86E4-606F-4E38-B940-AD7248C9D519';
 const manifest=(body:string)=>`<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10" xmlns:u="http://schemas.microsoft.com/appx/manifest/uap/windows10/5"><Identity Name="${name}" Publisher="${publisher}"/><Applications>${body}</Applications></Package>`;
 const script=`
 function FixturePackage($Name,$PackageTypeFilter){
  if($Name -eq '${name}') {[pscustomobject]@{Name=$Name;PackageFullName='fixture';PackageFamilyName='${family}';Publisher='${publisher}';SignatureKind='Store';Status='Ok';IsDevelopmentMode=$false;InstallLocation='X:\\fixture'}}
 }
 function FixtureManifest($Package){[xml]$document}
 foreach($document in @(${cases.map(body=>"'"+manifest(body)+"'").join(',')})){
  ${windowsPackageQuery().replaceAll('Appx\\Get-AppxPackageManifest ','FixtureManifest ').replaceAll('Appx\\Get-AppxPackage ','FixturePackage ')}
  [Console]::WriteLine()
 }`;
 // Stdin keeps the fixed, synthetic documents out of the Windows argv limit.
 const output=execFileSync(shell!,['-NoLogo','-NoProfile','-NonInteractive','-Command','& ([scriptblock]::Create([Console]::In.ReadToEnd()))'],{input:script,encoding:'utf8',timeout:15000,windowsHide:true});
 const rows=output.trim().split(/\r?\n/).map(line=>JSON.parse(line));
 assert.equal(rows.length,cases.length);
 for(const [index,packages] of rows.entries()){
  const options=await installedHermes({LOCALAPPDATA:'C:\\Local',HERMES_HOME:'C:\\Test'},{platform:'win32',home:'C:\\User',cwd:'C:\\App',
   readWindowsPackages:async()=>packages,isFile:()=>false,isDirectory:()=>false,aliasPresent:async()=>true});
  assert.deepEqual(options,index<3?[{path:'C:\\Local\\Microsoft\\WindowsApps\\'+family+'\\hermes.exe',home:'C:\\Test'}]:[],String(index));
 }
});
