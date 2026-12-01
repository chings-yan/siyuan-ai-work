import {randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {lstat,mkdir,open,rename,unlink} from 'node:fs/promises';
import {isIPv4} from 'node:net';
import {join} from 'node:path';
import {restrictPrivatePath,verifyPrivatePath} from './ekko-private-file.mjs';

const errors={
  reader_api_invalid:[400,'请核对模型 API 基础地址、模型标识和密钥格式'],
  reader_api_key_required:[400,'请为此地址输入 API 密钥；无密钥仅适用于明确选择的本机 HTTP 服务'],
  reader_api_conflict:[409,'模型 API 设置已变化，请刷新后重新核对'],
  reader_api_storage:[503,'无法安全核对 Bridge 私有目录中的模型 API 设置'],
  reader_api_local:[403,'模型 API 设置只接受本机配对请求'],
};
class SettingsFault extends Error{
  constructor(code){super(errors[code][1]);this.code=code;this.status=errors[code][0];}
}
const fault=code=>new SettingsFault(code);
const limit=16384;
const localHost=host=>host==='localhost'||host==='[::1]'||isIPv4(host)&&host.startsWith('127.');
const localPeer=ip=>ip==='::1'||typeof ip==='string'&&localHost(ip.replace(/^::ffff:/i,''));
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const validRevision=value=>Number.isSafeInteger(value)&&value>=0&&value<Number.MAX_SAFE_INTEGER;

function endpoint(raw){
  if(typeof raw!=='string'||!raw||raw.length>2048||/[\s\\?#%]/u.test(raw))throw fault('reader_api_invalid');
  const parts=/^(https?):\/\/([^/@]+)(\/[A-Za-z0-9._~!$&'()*+,;=:@/-]*)?$/i.exec(raw);
  let url;
  try{url=new URL(raw);}catch{throw fault('reader_api_invalid');}
  const path=parts?.[3]??'';
  if(!parts||url.username||url.password||url.port==='0'||path.includes('//')||path.split('/').some(s=>s==='.'||s==='..')||
     /\/chat\/completions\/?$/.test(path))throw fault('reader_api_invalid');
  if(url.protocol==='http:'){
    const literal=parts[2].replace(/:\d+$/,'').toLowerCase();
    if(literal!==url.hostname||!localHost(literal))throw fault('reader_api_invalid');
  }
  return url.origin+path.replace(/\/$/,'');
}
function modelId(value){
  if(typeof value!=='string'||!value.trim()||value.length>128||/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(value))throw fault('reader_api_invalid');
  return value.trim();
}
function credential(value){
  if(typeof value!=='string'||value.length>4096||/[^\x21-\x7e]/.test(value))throw fault('reader_api_invalid');
  return value;
}
function verifyFields(baseUrl,model,apiKey,protectedKeys){
  if(!apiKey&&!baseUrl.startsWith('http://'))throw fault('reader_api_key_required');
  if(apiKey&&protectedKeys.includes(apiKey)||[apiKey,...protectedKeys].some(key=>key&&(model.includes(key)||baseUrl.includes(key))))throw fault('reader_api_invalid');
}
const empty={revision:0,baseUrl:'',model:'',keyPresent:false,configured:false};
function summary(profile){
  if(!profile)return {...empty};
  const {revision,baseUrl,model,apiKey}=profile;
  return {revision,baseUrl,model,keyPresent:Boolean(apiKey),configured:true};
}
const queues=new Map();
// SQLite's OS lock covers the revision check and atomic profile replacement across
// Bridge processes. An interrupted writer releases the lock when its process exits.
// The coordinator stores no profile or credential.
async function acquireProfileWriter(directory){
  const path=join(directory,'writer.sqlite');
  try{
    const handle=await open(path,'wx',0o600);
    try{await restrictPrivatePath(path,false);}finally{await handle.close();}
  }catch(error){if(error.code!=='EEXIST')throw error;}
  await verifyPrivatePath(path,false);
  const info=await lstat(path);
  if(info.nlink!==1||process.getuid&&info.uid!==process.getuid())throw fault('reader_api_storage');
  const {DatabaseSync}=await import('node:sqlite');
  const db=new DatabaseSync(path,{timeout:0});
  try{
    db.exec('BEGIN IMMEDIATE');
    return db;
  }catch(error){
    db.close();
    if([5,6].includes(error.errcode&255))throw fault('reader_api_conflict');
    throw error;
  }
}
export function createReaderApiSettings(directory,protectedKeys=()=>[]){
  const file=join(directory,'profile.json');
  async function checkDirectory(create=false){
    const fresh=create&&await mkdir(directory,{recursive:true,mode:0o700});
    if(fresh)await restrictPrivatePath(directory,true);else await verifyPrivatePath(directory,true);
    if(process.getuid&&(await lstat(directory)).uid!==process.getuid())throw fault('reader_api_storage');
  }
  async function readProfile(){
    try{
      await checkDirectory();
      await verifyPrivatePath(file,false);
      const fd=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0));
      try{
        const info=await fd.stat();
        if(!info.isFile()||info.nlink!==1||info.size>limit||process.getuid&&info.uid!==process.getuid())throw fault('reader_api_storage');
        const record=JSON.parse(await fd.readFile('utf8'));
        if(!exact(record,['schemaVersion','revision','baseUrl','model','apiKey'])||record.schemaVersion!==1||
          !validRevision(record.revision)||!record.revision||endpoint(record.baseUrl)!==record.baseUrl||modelId(record.model)!==record.model)throw fault('reader_api_storage');
        const {revision,baseUrl,model}=record,apiKey=credential(record.apiKey);
        verifyFields(baseUrl,model,apiKey,protectedKeys());
        return {revision,baseUrl,model,apiKey};
      }finally{await fd.close();}
    }catch(error){
      if(error?.code==='ENOENT')return null;
      throw fault('reader_api_storage');
    }
  }
  async function save(input){
    if(!exact(input,Object.hasOwn(input??{},'apiKey')?['expectedRevision','baseUrl','model','apiKey']:['expectedRevision','baseUrl','model'])||
      !validRevision(input.expectedRevision))throw fault('reader_api_invalid');
    const baseUrl=endpoint(input.baseUrl),model=modelId(input.model);
    const supplied=Object.hasOwn(input,'apiKey')?credential(input.apiKey):undefined;
    await checkDirectory(true);
    const writer=await acquireProfileWriter(directory);
    try{
      const old=await readProfile(),previous=old?.revision??0;
      if(previous!==input.expectedRevision)throw fault('reader_api_conflict');
      const sameEndpoint=old?.baseUrl===baseUrl;
      if(supplied===undefined&&!sameEndpoint)throw fault('reader_api_key_required');
      const apiKey=supplied??old.apiKey;
      verifyFields(baseUrl,model,apiKey,protectedKeys());
      if(old?.apiKey&&(baseUrl.includes(old.apiKey)||model.includes(old.apiKey)))throw fault('reader_api_invalid');
      if(sameEndpoint&&model===old.model&&apiKey===old.apiKey)return summary(old);
      const record={schemaVersion:1,revision:previous+1,baseUrl,model,apiKey};
      if(!validRevision(record.revision))throw fault('reader_api_storage');
      const stage=join(directory,'.'+randomUUID()+'.tmp');
      try{
        const fd=await open(stage,'wx',0o600);
        try{await restrictPrivatePath(stage,false);await fd.writeFile(JSON.stringify(record),'utf8');await fd.sync();}finally{await fd.close();}
        await rename(stage,file);
        if(process.platform!=='win32'){const parent=await open(directory,'r');try{await parent.sync();}finally{await parent.close();}}
        const saved=await readProfile();
        if(!saved||saved.revision!==record.revision||saved.baseUrl!==baseUrl||saved.model!==model||saved.apiKey!==apiKey)throw fault('reader_api_storage');
        return summary(saved);
      }finally{await unlink(stage).catch(()=>{});}
    }finally{writer.close();}
  }
  async function saveSettings(input){
    const previous=queues.get(file)??Promise.resolve(),job=previous.catch(()=>{}).then(()=>save(input));
    queues.set(file,job);
    try{return await job;}catch(error){throw error instanceof SettingsFault?error:fault('reader_api_storage');}
    finally{if(queues.get(file)===job)queues.delete(file);}
  }
  return {readProfile,readSettings:async()=>summary(await readProfile()),saveSettings};
}
async function readInput(request){
  if(Number(request.headers['content-length'])>limit){request.resume();throw fault('reader_api_invalid');}
  const chunks=[];let bytes=0;
  for await(const chunk of request.iterator({destroyOnReturn:false})){
    bytes+=chunk.length;if(bytes>limit){request.resume();throw fault('reader_api_invalid');}chunks.push(chunk);
  }
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));}
  catch{throw fault('reader_api_invalid');}
}
export async function handleReaderApiSettings(req,url,settings,send){
  if(url.pathname!=='/reader/api-settings')return false;
  try{
    if(!localPeer(req.socket.remoteAddress))throw fault('reader_api_local');
    if(url.search||req.url!=='/reader/api-settings')throw fault('reader_api_invalid');
    if(req.method==='GET')send(200,{data:await settings.readSettings()});
    else if(req.method==='POST')send(200,{data:await settings.saveSettings(await readInput(req))});
    else send(405,{error:{code:'method_not_allowed',message:'Unsupported method'}});
  }catch(error){
    const safe=error instanceof SettingsFault?error:fault('reader_api_storage');
    send(safe.status,{error:{code:safe.code,message:safe.message}});
  }
  return true;
}
