import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadBridgeEnvironment} from './bridge-config.mjs';
import {discoverStudioReader} from './reader-hermes-studio.mjs';
import {readModelJson} from './reader-model-completions.mjs';

const states=new Set(['ready','unconfigured','unreachable','unauthorized','invalid','empty','unsupported','unknown']);
const syntheticScope='20000101000000-readchk';

async function tokenFile(path,fallback='') {
  try{return (await readFile(path,'utf8')).trim();}catch{return fallback;}
}
async function liveRead(origin,path,capability,timeoutMs,fetchImpl) {
  const controller=new AbortController();let timer,response;
  const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('timeout'));},timeoutMs);});
  const run=async()=>{
    const headers={Accept:'application/vnd.hermes-workbench.reader-generation+json, application/json'};
    if(path!=='/health')Object.assign(headers,{'X-Siyuan-Collab-Token':capability,'X-Siyuan-Document-Root':syntheticScope});
    response=await fetchImpl(origin+path,{method:'GET',redirect:'manual',signal:controller.signal,headers});
    const httpStatus=response.status;
    if([401,403].includes(httpStatus))return {code:'unauthorized',httpStatus};
    if([404,405].includes(httpStatus))return {code:'unsupported',httpStatus};
    if(httpStatus!==200||response.redirected)return {code:'http_error',httpStatus};
    let body;try{body=await readModelJson(response,8*1024*1024);}catch{return {code:'invalid_response',httpStatus};}
    if(path==='/health')return {code:body?.ok===true&&body?.service==='siyuan-ai-collab-bridge'?'ok':'invalid_response',httpStatus};
    const data=body?.data;
    if(!Array.isArray(data?.agents)||data.agents.length>16000)return {code:'invalid_response',httpStatus};
    return {code:'ok',httpStatus,hermesState:states.has(data.sources?.hermes)?data.sources.hermes:'unknown',
      agentCount:data.agents.length,diagnosticsAvailable:data.diagnostics?.version===1};
  };
  try{return await Promise.race([run(),timeout]);}
  catch{return {code:controller.signal.aborted?'timeout':'connection_failed'};}
  finally{clearTimeout(timer);controller.abort();if(response?.body&&!response.bodyUsed)void response.body.cancel().catch(()=>{});}
}

/** Explicit source config only. No services, inference, pairing, state writes or session reads. */
export async function diagnoseReaderConnection({projectRoot,timeoutMs=10000}, {env=process.env,fetchImpl=fetch}={}) {
  if(typeof projectRoot!=='string'||!projectRoot.trim()||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000)
    return {readerConnectionDiagnostic:true,status:'invalid_arguments'};
  const values={...env,SIYUAN_BRIDGE_PROJECT_ROOT:resolve(projectRoot)};
  let config;
  try{config=loadBridgeEnvironment(values,{projectRoot:resolve(projectRoot)});}
  catch{return {readerConnectionDiagnostic:true,status:'configuration_unreadable'};}
  const capability=values.SIYUAN_BRIDGE_TOKEN&&!values.SIYUAN_BRIDGE_TOKEN_FILE?values.SIYUAN_BRIDGE_TOKEN:
    await tokenFile(config.tokenFile,values.SIYUAN_BRIDGE_TOKEN||'');
  const origin=`http://${config.host==='::1'?'[::1]':config.host}:${config.port}`;
  const [health,catalog,studio]=await Promise.all([
    liveRead(origin,'/health','',timeoutMs+2000,fetchImpl),
    capability?liveRead(origin,'/reader/map-agents',capability,timeoutMs+2000,fetchImpl):{code:'unconfigured'},
    discoverStudioReader({id:'studio-default',profile:'default'},{
      studioBase:values.HERMES_STUDIO_URL||'http://127.0.0.1:8748',fetchImpl,timeoutMs,capability,secrets:[capability],
      tokenProvider:()=>tokenFile(config.studioTokenFile,values.HERMES_STUDIO_TOKEN||''),
    }),
  ]);
  // These are probes of the selected configuration. They don't attest to the environment
  // or code already loaded by the user's running Bridge process.
  return {readerConnectionDiagnostic:true,status:'checked',checkedAt:new Date().toISOString(),
    runningConfigurationVerified:false,bridge:{health,catalog},studio:{state:studio.state,diagnostic:studio.diagnostic}};
}

function argumentsOf(args) {
  const options={};
  for(let i=0;i<args.length;i+=2){
    if(!args[i+1]||!['--project-root','--timeout-ms'].includes(args[i]))return {};
    const key=args[i]==='--project-root'?'projectRoot':'timeoutMs';
    if(Object.hasOwn(options,key))return {};
    options[key]=key==='timeoutMs'?Number(args[i+1]):args[i+1];
  }
  return options;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  let result;
  try{result=await diagnoseReaderConnection(argumentsOf(process.argv.slice(2)));}
  catch{result={readerConnectionDiagnostic:true,status:'check_failed'};}
  process.stdout.write(JSON.stringify(result)+'\n');
  if(result.status!=='checked')process.exitCode=1;
}
