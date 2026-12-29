import {DEFAULT_BRIDGE_URL} from '../bridge.ts';

const messages:Record<string,string>={
 unsupported:'请在思源桌面客户端中自动连接；浏览器端可在高级设置中连接已有组件。',
 runtime:'当前思源的桌面运行时过旧，请升级思源后自动连接；已有连接仍可使用。',
 package_missing:'安装包缺少自动连接组件，请重新安装完整的插件包。',
 custom_address:'这台电脑上的连接与已保存的不同。请打开原来的服务，或在「地址与配对」里检查连接。',
 port_occupied:'暂时无法使用原连接，已保留你的设置。请稍后再试。',
 pairing_file:'本机配对文件暂不可读取，已有配对已保留。请检查文件权限，或在高级设置中使用原配对。',
 ownership_file:'本机自动连接记录无法核对，已保留原文件和连接。请在高级设置中检查原连接。',
 start_failed:'本机连接组件未能启动。请重试；如被系统拦截，请允许思源启动本机组件。',
 setup_failed:'自动准备未完成，原连接与数据已保留。请重试或查看诊断详情。',
 timeout:'本机组件准备结果尚未确认。请先检查连接，避免重复准备。',
};
export class DesktopBridgeError extends Error {
 constructor(readonly code:string){super(Object.hasOwn(messages,code)?messages[code]:messages.setup_failed);this.name='DesktopBridgeError';}
}
export const PRIVATE_DESKTOP_URL='http://127.0.0.1:18782';
type Mode='connect'|'resume'|'recover'|'restore';
type Result={url:string;token:string;started:boolean;recoveryId?:string;allocated?:boolean;pairingOrigin?:string};
function localEndpoint(value:unknown):value is string{
 if(typeof value!=='string'||!/^http:\/\/(?:127\.0\.0\.1|\[::1\]):[1-9]\d{0,4}$/.test(value))return false;
 try{return new URL(value).origin===value;}catch{return false;}
}
export function privateAddress(url:string):boolean{
 return localEndpoint(url)&&url.startsWith('http://127.0.0.1:')&&Number(new URL(url).port)>=1024&&url!==DEFAULT_BRIDGE_URL;
}
export function privateEndpoint(value:{url:string;allocated?:boolean}|null|undefined):boolean{
 return value?.url===PRIVATE_DESKTOP_URL||value?.allocated===true&&privateAddress(value.url);
}
type DesktopWindow=Window&{require?:(name:string)=>any;siyuan?:{config?:{system?:{workspaceDir?:string}}}};
const progress:Record<string,string>={checking:'正在检查本机连接…',pairing:'正在准备本机配对…',starting:'正在启动本机连接组件…'};

// Native access is obtained only inside SiYuan's desktop renderer. No Node code
// executes when this module loads in a browser or on a mobile frontend.
export class DesktopBridge {
 private pending?:{url:string;mode:Mode;token:string;initial:boolean;allowRebind:boolean;result:Promise<Result|null>};
 constructor(private readonly pluginName:string,private readonly host:()=>DesktopWindow|undefined=()=>typeof window==='undefined'?undefined:window as DesktopWindow){}
 available():boolean {
  const host=this.host();
  return Boolean(host?.require&&host.siyuan?.config?.system?.workspaceDir&&/^[a-z0-9][a-z0-9-]*$/.test(this.pluginName));
 }
 ensure(url:string,mode:Mode,token='',onProgress:(message:string)=>void=()=>{},initial=false,allowRebind=false):Promise<Result|null>{
  const active=this.pending;
  if(active){
   if(active.url===url&&active.mode===mode&&active.token===token&&active.initial===initial&&active.allowRebind===allowRebind)return active.result;
   // Startup and a user click can overlap. Never substitute a response from
   // another mode, pairing, or listener.
   const next=()=>this.ensure(url,mode,token,onProgress,initial,allowRebind);
   return active.result.then(next,next);
  }
  const pending=this.run(url,mode,token,onProgress,initial,allowRebind);
  this.pending={url,mode,token,initial,allowRebind,result:pending};
  void pending.finally(()=>{if(this.pending?.result===pending)this.pending=undefined;}).catch(()=>{});
  return pending;
 }
 private async run(url:string,mode:Mode,token:string,onProgress:(message:string)=>void,initial:boolean,allowRebind:boolean):Promise<Result|null>{
  if(!this.available())throw new DesktopBridgeError('unsupported');
  const recovery=mode==='recover'||mode==='restore';
  if(initial&&(mode!=='connect'||url!==DEFAULT_BRIDGE_URL||token))throw new DesktopBridgeError('custom_address');
  const endpoint=url.replace(/\/$/,'').replace(/^http:\/\/localhost:/,'http://127.0.0.1:');
  if(!localEndpoint(endpoint)){
   if(mode==='resume')return null;
   throw new DesktopBridgeError('custom_address');
  }
  const host=this.host()!,native=host.require!,proc=native('process') as typeof process;
  if(!proc.versions.electron)throw new DesktopBridgeError('unsupported');
  const path=native('path') as typeof import('node:path'),fs=native('fs') as typeof import('node:fs');
  const script=path.join(host.siyuan!.config!.system!.workspaceDir!,'data','plugins',this.pluginName,'bridge','scripts','desktop-bridge.mjs');
  if(!fs.existsSync(script)||!fs.lstatSync(script).isFile())throw new DesktopBridgeError('package_missing');
  let parentPid:number,remote:any,ownerOrigin:string|undefined;
  // Renderer-owned Node process handles disappear on reload, leaving an exited
  // child unreaped. SiYuan's existing main-process bridge owns this child instead.
  try{remote=native('@electron/remote');parentPid=remote.process.pid;}
  catch{throw new DesktopBridgeError('runtime');}
  // Bind a custom kernel port only to the actual SiYuan desktop top-level page.
  try{
   const top=new URL(remote.getCurrentWebContents().getURL());
   if(top.origin===host.location.origin&&top.pathname.startsWith('/stage/build/app/')&&
    /^https?:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(top.origin))ownerOrigin=top.origin;
  }catch{/* Older desktop builds use only the standard kernel origins. */}
  onProgress(recovery?'正在连接内置组件…':'正在准备自动连接…');
  const input={mode,token:mode==='resume'||mode==='restore'?token:'',parentPid,expectedUrl:endpoint,...(initial?{initial:true}:{}),...(mode==='restore'&&allowRebind?{allowRebind:true}:{}),...(ownerOrigin?{ownerOrigin}:{})};
  const env={...proc.env,ELECTRON_RUN_AS_NODE:'1'};
  const launch=(embedded:boolean):Promise<Result|null>=>new Promise((resolve,reject)=>{
   let settled=false,progressed=false;
   let worker:import('node:worker_threads').Worker|undefined;
   let processHandle:import('node:child_process').ChildProcess|undefined;
   if(embedded){
    try{
     // The main process owns the monitor, so no renderer callbacks are
     // needed for recovery. Pairing and service execution stay isolated.
     // @electron/remote serializes this as a constant native function.
     // A regular callback would keep a renderer handle for the life of the app.
     const guard=remote.createFunctionWithReturnValue(undefined);
     try{
      const monitor=path.join(path.dirname(script),'bridge-supervisor.mjs');
      if(!fs.lstatSync(monitor).isFile())throw Error();
      worker=remote.require(monitor).desktopBootstrap(env) as import('node:worker_threads').Worker;
     }catch{
      // Keep the previous two-worker path on hosts without require(ESM).
      const {Worker}=remote.require('worker_threads') as typeof import('node:worker_threads');
      worker=new Worker(script,{workerData:{role:'siyuan-desktop-supervisor-v1'},env,execArgv:[]});
     }
     // A main-owned listener also handles errors after renderer teardown.
     worker.on('error',guard);
    }catch{
     if(worker)void worker.terminate().catch(()=>{});
     resolve(launch(false));return;
    }
   }else{
    const childProcess=remote.require('child_process') as typeof import('node:child_process');
    processHandle=childProcess.spawn(proc.execPath,[script],{cwd:path.dirname(path.dirname(script)),
     env,stdio:['ignore','ignore','ignore','ipc'],windowsHide:true});
   }
   const child=worker??processHandle!;
   const detach=()=>{
    settled=true;clearTimeout(timer);
    child.removeListener('message',onMessage);child.removeListener('error',onError);child.removeListener('exit',onExit);
    if(processHandle?.connected)processHandle.disconnect();
    child.unref();
   };
   const finish=(error?:DesktopBridgeError,value:Result|null=null)=>{
    if(settled)return;
    detach();
    error?reject(error):resolve(value);
   };
   const timer=setTimeout(()=>finish(new DesktopBridgeError('timeout')),60000);
   const fallback=(released=false)=>{
    if(settled)return;
    // A late exit may have left a running listener. Only an explicit handoff
    // from the monitor after releasing its lock can retry past setup.
    if(!worker||progressed&&!released)return finish(new DesktopBridgeError('start_failed'));
    detach();resolve(launch(false));
   };
   const onError=()=>{if(!worker)finish(new DesktopBridgeError('start_failed'));};
   const onExit=()=>fallback();
   const onMessage=(message:any)=>{
    if(settled)return;
    if(message?.type==='standalone')return fallback(true);
    if(message?.type==='progress'&&progress[message.stage]){
     progressed=true;onProgress(progress[message.stage]);
    }
    else if(message?.type==='skipped')finish();
    else if(message?.type==='error')finish(new DesktopBridgeError(message.code));
    else if(message?.type==='ready'){
     const isolated=recovery||initial&&message.recoveryId!==undefined;
     const validEndpoint=isolated?privateEndpoint(message)&&message.url!==endpoint:initial?localEndpoint(message.url):message.url===endpoint;
     if(!validEndpoint||message.pairingOrigin!==undefined&&(!isolated||!privateAddress(message.pairingOrigin))||typeof message.token!=='string'||! /^[a-f0-9]{64,4096}$/.test(message.token)
        ||isolated&&(typeof message.recoveryId!=='string'||!/^[a-f0-9]{64}$/.test(message.recoveryId)||mode==='restore'&&message.recoveryId!==token))finish(new DesktopBridgeError('setup_failed'));
     else finish(undefined,{url:message.url,token:message.token,started:message.started===true,...(isolated?{recoveryId:message.recoveryId,...(message.pairingOrigin?{pairingOrigin:message.pairingOrigin}:{}),...(message.allocated===true?{allocated:true}:{})}:{})});
    }
   };
   child.on('error',onError);child.on('exit',onExit);child.on('message',onMessage);
   if(worker){
    try{worker.postMessage(input);}catch{void worker.terminate().catch(()=>{});fallback();}
   }else processHandle!.send(input,error=>{if(error)finish(new DesktopBridgeError('start_failed'));});
  });
  return launch(Number(proc.versions.node?.split('.')[0])>=24);
 }
}
