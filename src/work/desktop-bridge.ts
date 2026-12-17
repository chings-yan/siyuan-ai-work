import {DEFAULT_BRIDGE_URL} from '../bridge.ts';

const messages:Record<string,string>={
 unsupported:'请在思源桌面客户端中自动连接；浏览器端可在高级设置中连接已有组件。',
 runtime:'当前思源的桌面运行时过旧，请升级思源后自动连接；已有连接仍可使用。',
 package_missing:'安装包缺少自动连接组件，请安装完整的 Hermes Workbench 插件更新。',
 custom_address:'当前使用自定义连接地址，请在高级设置中检查原连接。自动连接只管理本机默认地址。',
 port_occupied:'本机连接端口正被其他程序使用，未改动该程序。请关闭冲突程序后重试，或在高级设置中连接原组件。',
 pairing_file:'本机配对文件暂不可读取，已有配对已保留。请检查文件权限，或在高级设置中使用原配对。',
 ownership_file:'本机自动连接记录无法核对，已保留原文件和连接。请在高级设置中检查原连接。',
 start_failed:'本机连接组件未能启动。请重试；如被系统拦截，请允许思源启动本机组件。',
 setup_failed:'自动准备未完成，原连接与数据已保留。请重试或查看诊断详情。',
 timeout:'本机组件准备结果尚未确认。请先检查连接，避免重复准备。',
};
export class DesktopBridgeError extends Error {
 constructor(readonly code:string){super(messages[code]||messages.setup_failed);this.name='DesktopBridgeError';}
}
export const PRIVATE_DESKTOP_URL='http://127.0.0.1:18782';
type Mode='connect'|'resume'|'recover'|'restore';
type Result={url:string;token:string;started:boolean;recoveryId?:string};
type DesktopWindow=Window&{require?:(name:string)=>any;siyuan?:{config?:{system?:{workspaceDir?:string}}}};
const progress:Record<string,string>={checking:'正在检查本机连接…',pairing:'正在准备本机配对…',starting:'正在启动本机连接组件…'};

// Native access is obtained only inside SiYuan's desktop renderer. No Node code
// executes when this module loads in a browser or on a mobile frontend.
export class DesktopBridge {
 private pending?:{url:string;mode:Mode;token:string;result:Promise<Result|null>};
 constructor(private readonly pluginName:string,private readonly host:()=>DesktopWindow|undefined=()=>typeof window==='undefined'?undefined:window as DesktopWindow){}
 available():boolean {
  const host=this.host();
  return Boolean(host?.require&&host.siyuan?.config?.system?.workspaceDir&&/^[a-z0-9][a-z0-9-]*$/.test(this.pluginName));
 }
 ensure(url:string,mode:Mode,token='',onProgress:(message:string)=>void=()=>{}):Promise<Result|null>{
  const active=this.pending;
  if(active){
   if(active.url===url&&active.mode===mode&&active.token===token)return active.result;
   // Startup and a user click can overlap. Never substitute a response from
   // another mode, pairing, or listener.
   const next=()=>this.ensure(url,mode,token,onProgress);
   return active.result.then(next,next);
  }
  const pending=this.run(url,mode,token,onProgress);
  this.pending={url,mode,token,result:pending};
  void pending.finally(()=>{if(this.pending?.result===pending)this.pending=undefined;}).catch(()=>{});
  return pending;
 }
 private async run(url:string,mode:Mode,token:string,onProgress:(message:string)=>void):Promise<Result|null>{
  if(!this.available())throw new DesktopBridgeError('unsupported');
  const recovery=mode==='recover'||mode==='restore';
  if(recovery&&url!==DEFAULT_BRIDGE_URL)throw new DesktopBridgeError('custom_address');
  if(!/^http:\/\/(?:127\.0\.0\.1|localhost):8782\/?$/.test(url)){
   if(mode==='resume')return null;
   throw new DesktopBridgeError('custom_address');
  }
  const host=this.host()!,native=host.require!,proc=native('process') as typeof process;
  if(!proc.versions.electron)throw new DesktopBridgeError('unsupported');
  const path=native('path') as typeof import('node:path'),fs=native('fs') as typeof import('node:fs');
  const script=path.join(host.siyuan!.config!.system!.workspaceDir!,'data','plugins',this.pluginName,'bridge','scripts','desktop-bridge.mjs');
  if(!fs.existsSync(script)||!fs.lstatSync(script).isFile())throw new DesktopBridgeError('package_missing');
  let parentPid:number,childProcess:typeof import('node:child_process'),ownerOrigin:string|undefined;
  // Renderer-owned Node process handles disappear on reload, leaving an exited
  // child unreaped. SiYuan's existing main-process bridge owns this child instead.
  try{const remote=native('@electron/remote');parentPid=remote.process.pid;childProcess=remote.require('child_process');}
  catch{throw new DesktopBridgeError('runtime');}
  // Bind a custom kernel port only to the actual SiYuan desktop top-level page.
  try{
   const top=new URL(native('@electron/remote').getCurrentWebContents().getURL());
   if(top.origin===host.location.origin&&top.pathname.startsWith('/stage/build/app/')&&
    /^https?:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(top.origin))ownerOrigin=top.origin;
  }catch{/* Older desktop builds use only the standard kernel origins. */}
  onProgress(recovery?'正在连接内置组件…':'正在准备自动连接…');
  return new Promise((resolve,reject)=>{
   let settled=false;
   const child=childProcess.spawn(proc.execPath,[script],{cwd:path.dirname(path.dirname(script)),
    env:{...proc.env,ELECTRON_RUN_AS_NODE:'1'},stdio:['ignore','ignore','ignore','ipc'],windowsHide:true});
   const finish=(error?:DesktopBridgeError,value:Result|null=null)=>{
    if(settled)return;settled=true;clearTimeout(timer);
    // Detach IPC, not the running service. Its supervisor follows the app's main
    // PID, so tab changes, plugin reloads and closing this dialog do not stop it.
    child.removeListener('message',onMessage);child.removeListener('error',onError);child.removeListener('exit',onExit);
    if(child.connected)child.disconnect();child.unref();
    error?reject(error):resolve(value);
   };
   const timer=setTimeout(()=>finish(new DesktopBridgeError('timeout')),60000);
   const onError=()=>finish(new DesktopBridgeError('start_failed'));
   const onExit=()=>{if(!settled)finish(new DesktopBridgeError('start_failed'));};
   const onMessage=(message:any)=>{
    if(settled)return;
    if(message?.type==='progress'&&progress[message.stage])onProgress(progress[message.stage]);
    else if(message?.type==='skipped')finish();
    else if(message?.type==='error')finish(new DesktopBridgeError(message.code));
    else if(message?.type==='ready'){
     if(message.url!==(recovery?PRIVATE_DESKTOP_URL:DEFAULT_BRIDGE_URL)||typeof message.token!=='string'||! /^[a-f0-9]{64,4096}$/.test(message.token)
        ||recovery&&(typeof message.recoveryId!=='string'||!/^[a-f0-9]{64}$/.test(message.recoveryId)||mode==='restore'&&message.recoveryId!==token))finish(new DesktopBridgeError('setup_failed'));
     else finish(undefined,{url:message.url,token:message.token,started:message.started===true,...(recovery?{recoveryId:message.recoveryId}:{})});
    }
   };
   child.on('error',onError);child.on('exit',onExit);child.on('message',onMessage);
   child.send({mode,token:mode==='resume'||mode==='restore'?token:'',parentPid,expectedUrl:DEFAULT_BRIDGE_URL,...(ownerOrigin?{ownerOrigin}:{})},error=>{if(error)finish(new DesktopBridgeError('start_failed'));});
  });
 }
}
