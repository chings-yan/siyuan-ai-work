import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
// @ts-expect-error -- the gateway is a plain Node ESM module.
import { createGatewayClient } from '../scripts/hermes-gateway-client.mjs';
import { readingGenerationPrompt } from '../scripts/reader-map-a2a-protocol.mjs';

const build = 'a6d60eda2aa6d0bf59189a79647ca8e35600a141';
const previous = 'a428f5344f777ccafe389c79d5b09384abef1437';
const token = 'fictional-serve-secret-2487';
const capability = 'fictional-bridge-pairing-4892';
const apiKey = 'fictional-other-api-key-2376';
const baseUrl = 'http://127.0.0.1:19119';
const profile = 'reading';
const installId = '1c2e3b400000000000000000000000aa';
const roster = { install_id: installId, bot_mode_protocol: true, profiles: [{ name: profile,
  path: '/fictional/private/home/profiles/reading', is_default: false, model: 'main-model', provider: 'fictional-provider',
  display_name: '', description: '', skill_count: 0, previous_names: [], has_avatar: false, ui_meta_revisions: {} }] };
const runtime = { ok: true, provider: 'fictional-provider', model: 'main-model', source: 'config', free_tier_route: false };
const reviewSlot = { task: 'review', provider: 'fictional-provider', model: 'reading-model', base_url: '',
  reasoning_effort: null, local_endpoint: false };
const auxiliary = { tasks: [reviewSlot], main: { provider: 'fictional-provider', model: 'main-model' } };
const output = '{"version":2,"title":"一份合成材料","root":{"role":"topic","text":"合成材料","children":[]}}';
type Frame = { jsonrpc: string; id: number; method: string; params: Record<string, unknown> };
const response = (result: unknown) => ({ result });
const error = (code: number, reason: string) => ({ error: { code, data: { reason }, message: 'private upstream text ' + token } });
type Reply = { [key: string]: unknown } | 'drop';
function wire() {
  const frames: Frame[] = [], sockets: Socket[] = [];
  const replies: Record<string, Reply> = { 'profiles.list': response(roster), 'setup.runtime_check': response(runtime),
    'llm.oneshot': response({ text: output }) };
  class Socket extends EventTarget {
    closed = false;
    constructor(uri: string) {
      super(); assert.equal(uri, 'ws://127.0.0.1:19119/api/ws?token=' + token); sockets.push(this);
      queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ jsonrpc: '2.0', method: 'event',
        params: { type: 'gateway.ready', payload: { change_events: true, heartbeat: true, session_authority: true } } }) })));
    }
    send(bytes: string) {
      const frame = JSON.parse(bytes) as Frame; frames.push(frame);
      assert.equal(frame.jsonrpc, '2.0'); assert.equal(frame.params.profile, profile);
      assert.ok(Object.hasOwn(replies, frame.method), 'unexpected RPC ' + frame.method);
      const reply = replies[frame.method];
      queueMicrotask(() => reply === 'drop' ? this.close() : this.dispatchEvent(new MessageEvent('message',
        { data: JSON.stringify({ jsonrpc: '2.0', id: frame.id, ...reply }) })));
    }
    close() { if (!this.closed) { this.closed = true; this.dispatchEvent(new Event('close')); } }
  }
  const gatewayFactory = ({connection, token: auth}: {connection:{baseUrl:string;profile:string};token:string}) =>
    createGatewayClient({ baseUrl: connection.baseUrl, token: auth, profile: connection.profile, timeoutMs: 1500,
      socketFactory: (uri: string) => new Socket(uri) });
  return { replies, frames, sockets, gatewayFactory };
}

test('a Serve send requires the same authenticated socket as its session-free roster read', async () => {
  const peer = wire(), client = peer.gatewayFactory({ connection: { baseUrl, profile }, token });
  assert.equal(typeof client.readerProfiles, 'function');
  try {
    assert.deepEqual(await client.readerProfiles(), roster);
    assert.deepEqual(peer.frames[0].params, { profile, include_sessions: false });
    peer.sockets[0].close();
    await assert.rejects(client.readerRuntime('fictional-provider'));
    await assert.rejects(client.readerOneshot('instructions', 'input', { timeoutMs: 4000 }));
    assert.equal(peer.sockets.length, 1); assert.equal(peer.frames.length, 1);
  } finally { client.close(); }
});

const modulePath = '../scripts/reader-hermes-serve.mjs';
async function adapter() {
  const mod = await import(modulePath).catch((err: {code?:string}) => { if (err.code === 'ERR_MODULE_NOT_FOUND') return {}; throw err; });
  assert.equal(typeof mod.discoverServeReader, 'function', 'Serve reading discovery must be available');
  return mod.discoverServeReader;
}
async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'reader-serve-test-')), tokenFile = join(directory, 'token');
  await writeFile(tokenFile, token, {mode:0o600});
  const connection = { id: 'serve-local', kind: 'serve', baseUrl, profile, tokenFile };
  const peer = wire(), reads: string[] = [];
  const endpoints: Record<string, unknown> = {
    '/api/health': { ok:true, version:'0.23.6', displayVersion:'0.23.6', commit: build, auth_required: true },
    '/api/status': { version:'0.23.6', install_id:installId },
    ['/api/model/auxiliary?profile=' + profile]: auxiliary,
  };
  const fetchImpl = async (raw: string | URL, options: RequestInit) => {
    const url = new URL(raw); assert.equal(url.origin, baseUrl); assert.equal(options.method, 'GET');
    assert.ok(['manual', 'error'].includes(options.redirect!));
    const path = url.pathname + url.search; reads.push(path); assert.ok(Object.hasOwn(endpoints, path), 'unexpected route ' + path);
    const headers = new Headers(options.headers);
    assert.equal(headers.get('authorization'), null);
    if (url.pathname === '/api/model/auxiliary') assert.equal(headers.get('x-hermes-session-token'), token);
    const data = endpoints[path]; if (data instanceof Error) throw data;
    return data instanceof Response ? data.clone() : Response.json(data);
  };
  const options = { fetchImpl, gatewayFactory: peer.gatewayFactory, timeoutMs:1000, secrets:[capability,apiKey], capability };
  const discover = async () => (await adapter())(connection, options);
  return { connection, options, endpoints, peer, discover, reads, close: () => rm(directory, {recursive:true,force:true}) };
}
const mapBody = {sourceTitle:'一份合成材料',text:'第一段保留。\n\n第二段保留。',qualityVersion:2 as const};
const reviewBody = {sourceTitle:'一份合成材料',text:mapBody.text,reviewVersion:4 as const};

test('the published Serve builds expose one profile service after authenticated, read-only discovery', async t => {
  for (const [commit,version] of [[build,'0.23.6'],[previous,'0.23.5'],['8fc0374447313e276f6b9a2764bfc750190c966a','0.23.4']]) {
    const f=await fixture(); t.after(f.close);
    f.endpoints['/api/health']={ok:true,commit,version,displayVersion:version,auth_required:true};
    const catalog=await f.discover(); assert.equal(catalog.state,'ready'); assert.equal(catalog.agents.length,1);
    const {descriptor,identity,config}=catalog.agents[0];
    assert.equal(descriptor.connectionId,'reader-hermes'); assert.equal(descriptor.installId,installId); assert.equal(descriptor.profile,profile);
    assert.match(descriptor.name,/Hermes Serve/); assert.doesNotMatch(descriptor.name,/reading-model|main-model|private/);
    assert.match(identity,/^[a-f0-9]{64}$/); assert.equal(descriptor.agentId,'hermes-serve-'+identity.slice(0,32));
    assert.equal(config.token,token); assert.equal(config.origin,baseUrl);
    assert.deepEqual(f.peer.frames.map(f=>f.method),['profiles.list','setup.runtime_check']);
    assert.deepEqual(f.peer.frames[0].params,{profile,include_sessions:false});
    assert.deepEqual(f.peer.frames[1].params,{profile,provider:'fictional-provider'});
    assert.equal(new Set(f.reads).size,3); assert.ok(f.peer.sockets.every(socket=>socket.closed));
  }
});

test('an unidentifiable or dirty Serve build cannot be inferred from a connection or from chat support', async t=>{
  const f=await fixture();t.after(f.close);
  for(const health of [{ok:true,version:'0.24.0',displayVersion:'0.24.0',commit:'d'.repeat(40)},
    {ok:true,version:'unidentified',commit:'badbeef'.repeat(5)+'badbe'},
    {ok:true,version:'0.23.6',commit:build,displayVersion:'0.23.6+0.ga6d60ed.dirty'}, {ok:true}]) {
    f.endpoints['/api/health']=health; assert.deepEqual(await f.discover(),{state:'unsupported',agents:[]});
  }
  assert.deepEqual(f.peer.frames,[]); assert.ok(f.reads.every(path=>path==='/api/health'));
});

test('a map or article review sends only the complete shared instructions and material to a dedicated one-shot', async t=>{
  const f=await fixture();t.after(f.close);
  const agent=(await f.discover()).agents[0]; const ids=new Set();
  for(const body of [mapBody,reviewBody]) {
    const result=await agent.send({...body,documentId:'private-document-ignored',sessionId:'private-chat-ignored'},2000,[apiKey]);
    assert.equal(result.state,'complete');assert.equal(result.output,output);assert.match(result.taskId,/^[\w-]{1,128}$/);
    assert.ok(Number.isFinite(Date.parse(result.generatedAt)));ids.add(result.taskId);
    const {instructions,material}=readingGenerationPrompt(body);assert.deepEqual(f.peer.frames.at(-1)?.params,
      {profile,task:'review',instructions,input:material,max_tokens:8192});
    assert.ok(material.includes('第二段保留。'));
  }
  assert.equal(ids.size,2);assert.equal(f.peer.frames.filter(frame=>frame.method==='llm.oneshot').length,2);
  assert.ok(f.peer.sockets.every(socket=>socket.closed));
});

test('a changed install, credential, registry identity, profile or auxiliary assignment cannot inherit an old target', async t=>{
  for(const change of ['install','token','connection','profile','assignment']) {
    const f=await fixture();t.after(f.close);const agent=(await f.discover()).agents[0];
    if(change==='install') { f.endpoints['/api/status']={install_id:'fresh-install'};f.peer.replies['profiles.list']=response({...roster,install_id:'fresh-install'}); }
    if(change==='token') await writeFile(f.connection.tokenFile,'fictional-new-service-token');
    if(change==='connection') f.connection.id='different-registry-entry';
    if(change==='profile') f.peer.replies['profiles.list']=response({...roster,profiles:[]});
    if(change==='assignment') f.endpoints['/api/model/auxiliary?profile='+profile]={...auxiliary,tasks:[{...reviewSlot,model:'other-reading-model'}]};
    const result=await agent.send(mapBody,1000,[]); assert.equal(result.state,'error',change);assert.equal(result.code,'reader_hermes_unverified',change);
    assert.ok(f.peer.frames.every(frame=>frame.method!=='llm.oneshot'),change);
  }
});

test('Serve discovery distinguishes missing credentials, refused reads, unavailable routes, and crossed installs', async t=>{
  const f=await fixture();t.after(f.close);
  f.endpoints['/api/model/auxiliary?profile='+profile]=new Response(null,{status:403});assert.deepEqual(await f.discover(),{state:'unauthorized',agents:[]});
  f.endpoints['/api/model/auxiliary?profile='+profile]=auxiliary;f.peer.replies['setup.runtime_check']=response({ok:false,provider:'fictional-provider',error:'no credential'});
  assert.deepEqual(await f.discover(),{state:'empty',agents:[]});
  f.peer.replies['setup.runtime_check']=response(runtime);f.endpoints['/api/status']={install_id:'other-install'};
  assert.deepEqual(await f.discover(),{state:'invalid',agents:[]});
  f.endpoints['/api/health']=new Error('unreachable');assert.deepEqual(await f.discover(),{state:'unreachable',agents:[]});
  await writeFile(f.connection.tokenFile,'');assert.deepEqual(await f.discover(),{state:'unconfigured',agents:[]});
  await writeFile(f.connection.tokenFile,apiKey); const count=f.reads.length;assert.deepEqual(await f.discover(),{state:'invalid',agents:[]});assert.equal(f.reads.length,count);
});

test('a protected identity read distinguishes a refused WebSocket upgrade from an offline endpoint',async t=>{
  const f=await fixture();t.after(f.close);
  f.peer.replies['profiles.list']='drop';
  f.endpoints['/api/host/identity']=new Response(null,{status:401});
  assert.deepEqual(await f.discover(),{state:'unauthorized',agents:[]});
  assert.equal(f.reads.at(-1),'/api/host/identity');
  f.endpoints['/api/host/identity']={ok:true,protocolVersion:1,pid:1234,role:'serve',servesSpa:false};
  assert.deepEqual(await f.discover(),{state:'unreachable',agents:[]});
  assert.ok(f.peer.frames.every(frame=>frame.method==='profiles.list'));
});

test('a lost stateless reply stays uncertain, explicit refusals and malformed terminal data are classified without private text',async t=>{
  const f=await fixture();t.after(f.close);const agent=(await f.discover()).agents[0];
  const cases: Array<[Reply, string | null]>=[['drop',null],[error(-32601,'unknown_method'),'reader_hermes_unsupported'],
    [error(4001,'permission_denied'),'reader_hermes_auth'],[error(5030,'generation_failed'),'reader_hermes_rejected'],
    [response({text:'{"incomplete":'}),'reader_hermes_unverified'],[response({text:JSON.stringify({value:apiKey})}),'reader_hermes_unverified'],
    [response({text:output,session_id:'unrequested'}),'reader_hermes_unverified'],
    [{result:{text:output},...error(4030,'invalid_params')},'reader_hermes_unverified']];
  for(const [reply,code] of cases){
    f.peer.replies['llm.oneshot']=reply;const before=f.peer.frames.length;const result=await agent.send(reviewBody,1200,[apiKey]);
    if(code===null)assert.equal(result,null);else assert.deepEqual(result,{state:'error',code});
    assert.equal(f.peer.frames.slice(before).filter(frame=>frame.method==='llm.oneshot').length,1);
  }
});


test('PDF maps use the same page-aware quality instructions through the isolated Serve one-shot',async t=>{
 const f=await fixture();t.after(f.close);const agent=(await f.discover()).agents[0];
 const quote='This page provides the complete quoted observation.',text='[PDF 第 57 页]\n'+quote;
 const body={sourceTitle:'book.pdf',text,qualityVersion:2 as const,sourceKind:'pdf-pages' as const,pdfPages:[{page:57,start:text.indexOf(quote),end:text.length}]};
 const result=await agent.send(body,2000,[apiKey]);assert.equal(result.state,'complete');
 const params=f.peer.frames.at(-1)!.params;
 assert.equal(params.task,'review');assert.equal(typeof params.instructions,'string');assert.equal(typeof params.input,'string');
 assert.match(params.instructions as string,/物理页.*印刷页码/);
 assert.deepEqual(JSON.parse(params.input as string),{title:'book.pdf',passages:[{id:'P1',text:quote,page:57}]});
 assert.equal(f.peer.frames.filter(frame=>frame.method==='llm.oneshot').length,1);
});
