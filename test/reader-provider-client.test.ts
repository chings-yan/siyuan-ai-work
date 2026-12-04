import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {BridgeError, canonicalProviderBase, HermesBridgeClient} from '../src/bridge.ts';
import {CAP, listen, close} from './helpers/reader-a2a-fixture.ts';

const name = '合成本地模型';
const id = '00000000-0000-4000-8000-000000000001';
const provider = {id,name,baseUrl:'http://127.0.0.1:9101/v1',keyPresent:false,models:[{model:'same-model',identity:'a'.repeat(64)}]};
const cloud = {id:'legacy',name:'云端',baseUrl:'https://reader.example.test/v1',keyPresent:true,models:[{model:'same-model',identity:'b'.repeat(64)}]};
const state = {revision:2,providers:[provider,cloud]};

test('provider management works before a document is open and requests the complete reading catalog explicitly',async t=>{
  const calls:{path:string;accept?:string;doc?:string;auth?:string;method?:string;body:string}[]=[];
  const server=createServer(async(req,res)=>{
    let body='';for await(const chunk of req)body+=chunk;
    calls.push({path:req.url!,accept:req.headers.accept,doc:req.headers['x-siyuan-document-root'] as string,auth:req.headers['x-siyuan-collab-token'] as string,method:req.method,body});
    res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({data:req.url==='/reader/map-agents'?{agents:[]}:state}));
  });
  const base=await listen(server);t.after(()=>close(server));
  const client=new HermesBridgeClient({bridgeUrl:base,capabilityToken:CAP});
  assert.deepEqual((await client.readerApiProviders()).data,state);
  const change={action:'save' as const,expectedRevision:2,id:provider.id,name,baseUrl:provider.baseUrl,models:['same-model'],apiKey:''};
  assert.deepEqual((await client.saveReaderApiProviders(change)).data,state);
  assert.equal(calls[0].path,'/reader/api-providers');assert.equal(calls[0].doc,undefined);assert.equal(calls[0].auth,CAP);
  assert.equal(calls[1].method,'POST');assert.deepEqual(JSON.parse(calls[1].body),change);
  await new HermesBridgeClient({bridgeUrl:base,capabilityToken:CAP,documentRootId:'20990101000000-doc0001'}).mapAgents();
  assert.match(calls[2].accept!,/reader-model-providers\+json/);
  assert.match(calls[2].accept!,/reader-model-api\+json/);
});

test('provider settings reject unrecognized or ambiguous summaries and suppress credentials returned in fields',async t=>{
  const secret='fixture-only-secret';
  let value:unknown;
  const server=createServer((_req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({data:value}));});
  const base=await listen(server);t.after(()=>close(server));
  const client=new HermesBridgeClient({bridgeUrl:base,capabilityToken:CAP});
  const change={action:'save' as const,expectedRevision:0,name,baseUrl:cloud.baseUrl,models:['model-x'],apiKey:secret};
  for(const providers of [
    [{...cloud,apiKey:secret}], [{...cloud,name:secret}], [{...cloud,baseUrl:'http://remote.example.test/v1'}],
    [{...cloud,models:[{model:secret,identity:'b'.repeat(64)}]}], [provider,provider], [provider,{...cloud,models:provider.models}],
    [{...cloud,models:[{model:'m',identity:'missing'}]}],
  ]){
    value={revision:2,providers};
    await assert.rejects(client.saveReaderApiProviders(change),error=>error instanceof BridgeError&&error.code==='reader_api_protocol'&&!String(error).includes(secret));
  }
});

test('typed provider summaries preserve the protocol and keep the default summary compatible',async t=>{
  let row:unknown;
  const server=createServer((_req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({data:{revision:2,providers:[row]}}));});
  const base=await listen(server);t.after(()=>close(server));
  const client=new HermesBridgeClient({bridgeUrl:base,capabilityToken:CAP});
  for(const protocol of ['anthropic-messages','openai-responses']){
    row={...cloud,protocol};
    assert.deepEqual((await client.readerApiProviders()).data.providers,[row]);
  }
  row={...provider,protocol:'openai-chat'};
  assert.deepEqual((await client.readerApiProviders()).data.providers,[provider]);
  for(const protocol of [null,'next-protocol',42]){
    row={...cloud,protocol};
    await assert.rejects(client.readerApiProviders(),{code:'reader_api_protocol'});
  }
  const input={action:'save' as const,id:cloud.id,expectedRevision:1,baseUrl:cloud.baseUrl,name:cloud.name,models:['same-model'],protocol:'anthropic-messages' as const};
  row=cloud;
  await assert.rejects(client.saveReaderApiProviders(input),{code:'reader_api_protocol'});
  row={...cloud,protocol:'anthropic-messages'};
  for(const apiKey of ['anthropic-messages',cloud.id,cloud.models[0].identity]){
    await assert.rejects(client.saveReaderApiProviders({...input,apiKey}),error=>error instanceof BridgeError&&error.code==='reader_api_protocol'&&!String(error.message).includes(apiKey));
  }
});

test('manual discovery sends a paired global POST with just the supplied draft and no document root',async t=>{
  const calls:{url?:string;method?:string;token?:string;doc?:string;body:string}[]=[];
  const result={models:['example/model','other/model'],truncated:true};
  const server=createServer(async(req,res)=>{
    let body='';for await(const chunk of req)body+=chunk;
    calls.push({url:req.url,method:req.method,doc:req.headers['x-siyuan-document-root'] as string,token:req.headers['x-siyuan-collab-token'] as string,body});
    res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({data:result}));
  });
  const base=await listen(server);t.after(()=>close(server));
  const query={expectedRevision:2,baseUrl:cloud.baseUrl,protocol:'anthropic-messages' as const,apiKey:'synthetic-draft-only'};
  const client=new HermesBridgeClient({bridgeUrl:base,capabilityToken:CAP,documentRootId:'20990101000000-doc0001'});
  assert.equal(typeof client.discoverReaderModels,'function');
  assert.deepEqual(await client.discoverReaderModels(query),{data:result});
  assert.deepEqual(calls,[{url:'/reader/api-providers/models',method:'POST',token:CAP,doc:undefined,body:JSON.stringify(query)}]);
  await assert.rejects(new HermesBridgeClient({bridgeUrl:base}).discoverReaderModels(query),{status:401,code:'auth_failed'});
  for(const patch of [{unknown:true},{expectedRevision:-1},{protocol:null},{id:'made-up'},{apiKey:'x'.repeat(4097)},
    {baseUrl:'http://2130706433/v1'},{baseUrl:'https://user:password@example.test/v1'},{baseUrl:'https://example.test/v1?secret=bad'},
    {baseUrl:cloud.baseUrl+'/messages'},{baseUrl:cloud.baseUrl+'/responses/'},{baseUrl:cloud.baseUrl+'/models'},
    {apiKey:'bad\nkey'},{apiKey:CAP},{baseUrl:cloud.baseUrl+'/'+query.apiKey}]){
    await assert.rejects(client.discoverReaderModels({...query,...patch} as any),{status:400,code:'reader_api_invalid'});
  }
  assert.equal(calls.length,1);
});

test('the editor can retain an existing custom base named like an operation only while its binding is unchanged',()=>{
  const historical=cloud.baseUrl+'/responses';
  const existing={baseUrl:historical,protocol:'anthropic-messages' as const};
  assert.equal(canonicalProviderBase(historical),historical);
  assert.equal(canonicalProviderBase(historical+'/',{protocol:'anthropic-messages',existing}),historical);
  assert.equal(canonicalProviderBase(historical,{protocol:'openai-responses',existing}),undefined);
  assert.equal(canonicalProviderBase(historical,{protocol:'anthropic-messages'}),undefined);
});

test('discovered model identifiers are unique, bounded, and free of paired or submitted credentials',async t=>{
  const key='fictional-discovery-key';
  let data:unknown;
  const server=createServer((_req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({data}));});
  const base=await listen(server);t.after(()=>close(server));
  const client=new HermesBridgeClient({bridgeUrl:base,capabilityToken:CAP});
  assert.equal(typeof client.discoverReaderModels,'function');
  const run=()=>client.discoverReaderModels({expectedRevision:3,id:provider.id,baseUrl:cloud.baseUrl,apiKey:key});
  for(const bad of [{models:[{id:'model'}],truncated:false},{models:['same','same'],truncated:false},
    {models:['model'],truncated:0},{models:['model'],truncated:false,apiKey:key},{models:['prefix'+key],truncated:false},
    {models:['prefix'+CAP],truncated:false},{models:['x'.repeat(129)],truncated:false},
    {models:[' leading'],truncated:false},{models:['fake\u202ename'],truncated:false},{models:['x\ud800'],truncated:false},
    {models:Array.from({length:129},(_,i)=>String(i)),truncated:true}]){
    data=bad;
    await assert.rejects(run,error=>error instanceof BridgeError&&error.code==='reader_api_protocol'&&!String(error).includes(key)&&!String(error).includes(CAP));
  }
  for(const good of [{models:[],truncated:false},{models:Array.from({length:128},(_,i)=>'model-'+i),truncated:true}]){
    data=good;assert.deepEqual((await run()).data,good);
  }
});

test('unsupported companions, provider errors and cancellation expose only stable local diagnostics',async t=>{
  let status=404,code:string='missing';
  const key='fictional-diagnostic-secret';
  const server=createServer((_req,res)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{code,message:key}}));});
  const base=await listen(server);t.after(()=>close(server));
  const client=new HermesBridgeClient({bridgeUrl:base,capabilityToken:CAP});
  assert.equal(typeof client.discoverReaderModels,'function');
  const query={expectedRevision:0,baseUrl:cloud.baseUrl,apiKey:key};
  for(const [remoteStatus,remoteCode,localCode] of [
    [404,'not_found','reader_api_unsupported'],[403,'document_scope_required','reader_api_unsupported'],
    [405,'method_not_allowed','reader_api_unsupported'],[422,'reader_api_models_unsupported','reader_api_models_unsupported'],
    [422,'reader_api_models_auth','reader_api_models_auth'],[502,'reader_api_models_unavailable','reader_api_models_unavailable'],
    [504,'reader_api_models_timeout','reader_api_models_timeout'],[400,'reader_api_key_required','reader_api_key_required'],
    [401,'unauthorized','auth_failed'],[403,'origin_denied','auth_failed'],[400,key,'reader_api_network'],
  ] as const){
    status=remoteStatus;code=remoteCode;
    await assert.rejects(client.discoverReaderModels(query),error=>error instanceof BridgeError&&error.code===localCode&&error.status===remoteStatus&&!String(error).includes(key));
  }
  await assert.rejects(client.discoverReaderModels(query,AbortSignal.abort(key)),error=>error instanceof Error&&error.name==='AbortError'&&!String(error).includes(key));
});
