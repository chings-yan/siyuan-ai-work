import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test,{type TestContext} from 'node:test';
// @ts-expect-error Runtime-only read-only CLI.
import {diagnoseReaderConnection} from '../scripts/diagnose-reader-connection.mjs';

const cap='synthetic-bridge-capability',token='synthetic-studio-token';
const models='/api/ekko-studio/models/v1/models';
async function lab(t:TestContext){
  const projectRoot=await mkdtemp(join(tmpdir(),'reader-diag-'));
  t.after(()=>rm(projectRoot,{recursive:true,force:true}));
  const files={'bridge.local.json':JSON.stringify({SIYUAN_BRIDGE_TOKEN_FILE:'bridge-token',HERMES_STUDIO_TOKEN_FILE:'studio-token'}),
    'bridge-token':cap,'studio-token':token,'not-an-input.txt':'private-material-must-not-be-read'};
  for(const [path,text] of Object.entries(files))await writeFile(join(projectRoot,path),text);
  const requests:{path:string;method:string;headers:Record<string,string>}[]=[];
  const state={deviceStatus:503};
  const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
  const fetchImpl=async(input:string,init:any)=>{
    const path=new URL(input).pathname;requests.push({path,method:init.method,headers:init.headers});
    if(path==='/health')return json({ok:true,service:'siyuan-ai-collab-bridge',private:cap});
    if(path==='/reader/map-agents')return json({data:{agents:[],sources:{hermes:'unreachable'},private:cap}});
    if(path===models)return json({object:'list',has_more:false,data:[{object:'model',id:'fixture/model',owned_by:'fixture',api_mode:'chat_completions',responses_supported:true}]});
    if(path==='/api/auth/me')return json({user:{id:999,private:token}});
    if(path==='/api/devices/link-info')return json(state.deviceStatus===200?{device_id:'private-device'}:{private:token},state.deviceStatus);
    throw Error('unexpected '+path);
  };
  return {projectRoot,files,state,requests,fetchImpl};
}
test('local diagnostic reads only availability endpoints and returns no models, identity, paths or credentials',async t=>{
  const f=await lab(t);
  const report=await diagnoseReaderConnection({projectRoot:f.projectRoot},{env:{},fetchImpl:f.fetchImpl});
  assert.equal(report.status,'checked');assert.equal(report.bridge.health.code,'ok');
  assert.equal(report.bridge.catalog.hermesState,'unreachable');assert.equal(report.bridge.catalog.diagnosticsAvailable,false);
  assert.equal(report.studio.diagnostic.checks.find((row:any)=>row.stage==='device').httpStatus,503);
  assert.equal(report.runningConfigurationVerified,false);
  assert.deepEqual(f.requests.map(row=>row.path).sort(),['/health','/reader/map-agents',models,'/api/auth/me','/api/devices/link-info'].sort());
  assert.ok(f.requests.every(row=>row.method==='GET'));
  assert.equal(f.requests.find(row=>row.path==='/reader/map-agents')?.headers['X-Siyuan-Collab-Token'],cap);
  assert.equal(f.requests.find(row=>row.path===models)?.headers.Authorization,'Bearer '+token);
  const serialized=JSON.stringify(report);
  for(const secret of [cap,token,'private-device','fixture/model',f.projectRoot,'private-material'])assert.ok(!serialized.includes(secret));
  assert.deepEqual((await readdir(f.projectRoot)).sort(),Object.keys(f.files).sort());
  for(const [path,text] of Object.entries(f.files))assert.equal(await readFile(join(f.projectRoot,path),'utf8'),text);
});
test('diagnostic separates the running Bridge result from an independently recovered configured Studio',async t=>{
  const f=await lab(t);f.state.deviceStatus=200;
  const report=await diagnoseReaderConnection({projectRoot:f.projectRoot},{env:{},fetchImpl:f.fetchImpl});
  assert.equal(report.bridge.catalog.hermesState,'unreachable');assert.equal(report.studio.state,'ready');
  assert.equal(report.runningConfigurationVerified,false);
});
test('diagnostic cannot follow a configured non-loopback Studio destination',async t=>{
  const f=await lab(t);
  const report=await diagnoseReaderConnection({projectRoot:f.projectRoot},{env:{HERMES_STUDIO_URL:'https://example.com'},fetchImpl:f.fetchImpl});
  assert.equal(report.studio.state,'invalid');assert.ok(!f.requests.some(row=>row.path===models));
});
test('diagnostic bounds an unresponsive transport without printing its error or reading material',async t=>{
  const f=await lab(t);
  const report=await diagnoseReaderConnection({projectRoot:f.projectRoot,timeoutMs:10},{env:{},fetchImpl:async(input:string)=>{
    if(input.includes('/api/'))return new Promise(()=>{});
    throw Error(token+' must never appear');
  }});
  assert.equal(report.studio.state,'unreachable');
  assert.ok(report.studio.diagnostic.checks.some((row:any)=>row.code==='timeout'));
  assert.equal(report.bridge.health.code,'connection_failed');assert.ok(!JSON.stringify(report).includes(token));
});
