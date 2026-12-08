import assert from 'node:assert/strict';
import test from 'node:test';
import {readReadingModelCatalog} from '../src/reader/generation-catalog.ts';
import {ReaderGenerationModelService} from '../src/reader/generation-model-service.ts';
import {generationAgentMatches,readerRunSource,validateChoice} from '../src/reader/work-map-types.ts';
import {HermesBridgeClient} from '../src/bridge.ts';
import {createServer} from 'node:http';
import {listen,close} from './helpers/reader-a2a-fixture.ts';
import {resolveReadingModel} from '../src/reader/generation-model.ts';

const work = '20261203000000-work001';
const identity = 'a'.repeat(64);
const studio = {connectionId:'reader-hermes',agentId:'hermes-studio-'+identity.slice(0,32),
  installId:null,profile:'reading',name:'Studio · example/model-one',identity};
const serve = {...studio,agentId:'hermes-serve-'+identity.slice(0,32),installId:'install-A'};
const api = {connectionId:'reader-model-api',agentId:'reader-api',name:'Local API',profile:'model-A',installId:null,identity:'b'.repeat(64)};
const timedOutStudio={kind:'studio',state:'unreachable',timeoutMs:10000,checks:[
  {stage:'models',code:'timeout',elapsedMs:10000},
  {stage:'account',code:'ok',elapsedMs:3,httpStatus:200},
  {stage:'device',code:'ok',elapsedMs:5,httpStatus:200},
]};
test('safe reading diagnostics explain the selected Studio failure even when a different Hermes connection is ready',async()=>{
 const catalog=readReadingModelCatalog({agents:[serve],sources:{hermes:'ready',api:'unconfigured'},diagnostics:{version:1,hermes:[timedOutStudio]}});
 const result=await resolveReadingModel({agents:async()=>[serve],modelCatalog:async()=>catalog,
   agentPreference:async()=>({agent:null,inherited:false,unavailable:studio})},work,'导图');
 assert.equal(result.agent,null);assert.match(result.issue,/Studio.*模型目录.*超时/);assert.equal(result.retryable,true);
 assert.doesNotMatch(result.issue,/重新选择|重新配对|请打开「阅读模型」核对/);
});
test('diagnostics cannot inject arbitrary upstream strings and do not break old catalog responses',()=>{
 const raw={agents:[],sources:{hermes:'unreachable',api:'unconfigured'},diagnostics:{version:1,hermes:[timedOutStudio]}};
 assert.deepEqual((readReadingModelCatalog(raw) as any).diagnostics,raw.diagnostics);
 const malformed=[{...timedOutStudio,kind:'secret-token'}, {...timedOutStudio,state:{toString:'malformed'}},
   {...timedOutStudio,checks:[{stage:'models',code:'<script>secret-token</script>',elapsedMs:0}]},
   {...timedOutStudio,checks:[{stage:'models',code:'timeout',elapsedMs:Infinity}]},
   {...timedOutStudio,checks:[{stage:'models',code:'http_error',elapsedMs:1,httpStatus:NaN}]},
   {...timedOutStudio,checks:[{stage:'models',code:'timeout',elapsedMs:1,message:'secret-token'}]}];
 for(const bad of malformed){
   const parsed=readReadingModelCatalog({...raw,diagnostics:{version:1,hermes:[bad]}}) as any;
   assert.equal(parsed.diagnostics,undefined);assert.deepEqual(parsed.agents,[]);
 }
});
test('reopening a persisted Work model shares one live catalog read and needs no new selection',async()=>{
 const data=new Map<string,unknown>();let reads=0,unblock:(()=>void)|undefined;
 const make=()=>new ReaderGenerationModelService({
  storage:{loadData:async(k:string)=>structuredClone(data.get(k)),saveData:async(k:string,v:unknown)=>{data.set(k,structuredClone(v));}},
  work:async()=>{},session:async()=>({pairing:'bridge:'+'1'.repeat(64)}),assertSession:()=>{},
  catalog:async()=>{reads++;if(unblock!==undefined)await new Promise<void>(r=>{unblock=r;});return {agents:[studio]};},
  withWriter:async<T>(_key:string,run:()=>Promise<T>)=>run(),
 });
 const first=make();await first.setPreferredAgent(work,(await first.agents(work))[0]);
 const before=JSON.stringify([...data]);reads=0;unblock=()=>{};
 const reopened=make();const restoring=resolveReadingModel(reopened,work,'导图');
 for(let i=0;i<40;i++)await Promise.resolve();
 assert.equal(reads,1);unblock();
 assert.deepEqual((await restoring).agent,studio);assert.equal(JSON.stringify([...data]),before);
});
test('expanded effort catalog fits its dedicated response budget; generated output retains the smaller limit',async t=>{
 const text=JSON.stringify({data:{padding:'x'.repeat(3*1024*1024)}});
 const server=createServer((_req,res)=>{res.setHeader('Content-Type','application/json');res.end(text);});
 const url=await listen(server);t.after(()=>close(server));
 const client=new HermesBridgeClient({bridgeUrl:url,capabilityToken:'synthetic-token',documentRootId:work});
 assert.equal(((await client.mapAgents()) as any).data.padding.length,3*1024*1024);
 await assert.rejects(client.inspectDocumentRun({} as any),/上限/);
});

test('new catalog separates callable destinations from chat connectivity and preserves old responses', () => {
  assert.deepEqual(readReadingModelCatalog({agents:[studio],sources:{hermes:'ready',api:'unauthorized'}}),
    {agents:[studio],sources:{hermes:'ready',api:'unauthorized'}});
  assert.deepEqual(readReadingModelCatalog({agents:[]}),{agents:[]});
  assert.deepEqual(readReadingModelCatalog({agents:[api],sources:{hermes:'ready',api:'ready'}}).sources,
    {hermes:'unknown',api:'ready'});
  assert.deepEqual(readReadingModelCatalog({agents:[],sources:{hermes:'not an accepted state',api:'empty'}}).sources,
    {hermes:'unknown',api:'empty'});
});
test('native identities bind destination kind, digest and exact verified installation', () => {
  assert.deepEqual(validateChoice(serve),serve);
  assert.deepEqual(readerRunSource(studio),{connectionId:'reader-hermes'});
  for(const invalid of [{...studio,installId:'unexpected'}, {...serve,installId:null},
    {...studio,identity:'e'.repeat(64)}, {...studio,agentId:'hermes-other-'+identity.slice(0,32)}]){
    assert.throws(()=>validateChoice(invalid));
  }
  assert.equal(generationAgentMatches({...serve,installId:'other'},serve),false);
  assert.throws(()=>readReadingModelCatalog({agents:[studio,studio]}));
});
test('a Work offers and persists only a verified explicit target, for maps and reviews alike', async () => {
  const data = new Map<string,unknown>();
  let choices = [studio];
  const service = new ReaderGenerationModelService({
    storage:{loadData:async k=>structuredClone(data.get(k)),saveData:async(k,v)=>{data.set(k,structuredClone(v));}},
    work:async()=>{},session:async()=>({pairing:'bridge:'+'1'.repeat(64)}),assertSession:()=>{},
    catalog:async()=>readReadingModelCatalog({agents:choices,sources:{hermes:choices.length?'ready':'empty',api:'unconfigured'}}),
    withWriter:async(_key,run)=>run(),
  });
  const catalog=await service.modelCatalog(work);
  assert.equal(await service.preferredAgent(work),null);
  await service.setPreferredAgent(work,catalog.agents[0]);
  assert.deepEqual(await service.preferredAgent(work),studio);
  choices=[{...studio,name:'Studio updated display label'}];
  assert.deepEqual(await service.preferredAgent(work),choices[0]);
  choices=[];
  assert.deepEqual((await service.agentPreference(work)).unavailable,studio);
  assert.equal((await service.modelCatalog(work)).sources?.hermes,'empty');
  assert.equal(data.size,1);
});
