import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error -- Bridge runtime ESM module.
import { createBridgeServer } from '../scripts/bridge.mjs';

const { WebSocketServer } = createRequire(import.meta.url)('ws');
const cap = 'c'.repeat(64), initialToken = 'synthetic-serve-session-token';
const installId = 'a'.repeat(32), authority = 'install:' + installId;
const id1 = '2f29ca0f-b89c-4199-8bc3-c66d3981b647', id2 = 'de9e0324-a740-47ee-a7d1-7735561fab50';
const member = { member_id:'writer', profile:'default', handle:'writer', display_name:'Writer', target:{kind:'local', profile:'default'} };
const peer = { member_id:'peer-writer', profile:'default', handle:'writer-other', display_name:'Writer · Other', target:{kind:'peer',profile:'default',installation_id:'peer-id',peer_id:'peer:alias',capability_digest:'unused'} };
const makeRoom = (room_id: string) => ({ room_id, name:'Same name', members:[member, peer], authority_gateway_id:authority,
  authority_epoch:1, latest_seq:1, revision:2, created_at:123, updated_at:125, idempotent:false });
const makeEvent = (room_id: string, seq: number, text: string) => ({ room_id, seq, event_id:'msg-'+seq, kind:'message.member',
  authority_epoch:1, actor:{kind:'member',id:'writer',display_name:'Original author'}, payload:{text}, created_at:125, idempotent:false });
type Frame = {id:number;method:string;params:Record<string,any>};
type Override = (method:string, params:Record<string,any>, socket:any) => {result?:unknown;error?:unknown;hold?:boolean}|undefined;
async function listen(server: Server): Promise<string> {
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const addr = server.address(); assert.ok(addr && typeof addr !== 'string');
  return 'http://127.0.0.1:' + addr.port;
}
async function fixture(t: TestContext, options: {token?:boolean, timeout?:number} = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'hermes-bot-rooms-'));
  const tokenFile = join(directory, 'serve-token');
  let token = initialToken;
  if (options.token !== false) await writeFile(tokenFile, token, {mode:0o600});
  const rooms = ['alpha','beta'].map(makeRoom);
  const events: any[][] = rooms.map(room => [makeEvent(room.room_id, 1, room.room_id + ' only')]);
  const capabilities = { protocol_version:2, driver:true, authority_gateway_id:authority, methods:['groups.capabilities','groups.list','groups.state','groups.log','groups.send'],
    features:['room_identity','monotonic_log'], max_log_limit:500 };
  let rule: Override|undefined, dropReceipt = false, badReceipt = false, install = installId, allowSend = true;
  const calls: Frame[] = [], access: string[] = [];
  const upstream = createServer((req,res) => { access.push(req.url||'');
    if (req.url === '/api/status' && !req.headers.authorization && !req.headers['x-hermes-session-token']) res.end(JSON.stringify({install_id:install}));
    else if (req.url==='/api/host/identity') {
      const valid=req.headers['x-hermes-session-token']===token;
      res.writeHead(valid?200:401);res.end(valid?'{"ok":true}':'{}');
    } else {res.writeHead(404);res.end();}
  });
  const ws = new WebSocketServer({noServer:true});
  upstream.on('upgrade', (req,socket,head) => {
    const url = new URL(req.url!, 'http://synthetic');
    if (url.pathname !== '/api/ws' || url.searchParams.get('token') !== token) { socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n'); return; }
    ws.handleUpgrade(req,socket,head,(s:any) => {
      s.send(JSON.stringify({jsonrpc:'2.0',method:'event',params:{type:'gateway.ready',payload:{session_authority:true}}}));
      s.on('message',(raw:Buffer) => {
        const {id,method,params} = JSON.parse(raw.toString()); calls.push({id,method,params});
        assert.equal(params.profile, 'desk-profile');
        const replacement = rule?.(method,params,s);
        const reply = (value: {result?:unknown;error?:unknown}) => s.send(JSON.stringify({jsonrpc:'2.0',id,...value}));
        if (replacement) {if (!replacement.hold) reply(replacement);return;}
        const index = rooms.findIndex(room => room.room_id === params.room_id);
        if (method === 'groups.capabilities') reply({result:capabilities});
        else if (method === 'groups.list') reply({result:{rooms:[rooms[params.offset]],next_offset:params.offset===0?1:null}});
        else if (index < 0) reply({error:{code:4114,data:{reason:'room_not_found'}}});
        else if (method === 'groups.state') reply({result:{room:rooms[index],...(allowSend?{driver_status:{working:false,pending_actions:[]}}:{})}});
        else if (method === 'groups.log') {
          const latest = events[index].length;
          const page = events[index].slice(params.since_seq,params.since_seq+Math.min(6,params.limit));
          const cursor = page.at(-1)?.seq ?? params.since_seq;
          reply({result:{events:page,cursor,latest_seq:latest,has_more:cursor<latest,authority:{gateway_id:authority,epoch:1}}});
        } else if (method === 'groups.send') {
          const hash = 'user:'+createHash('sha256').update(params.event_id).digest('hex');
          let event=events[index].find(row=>row.event_id===hash);
          if (!event) {
            event={...makeEvent(params.room_id,events[index].length+1,''),event_id:hash,kind:'message.user',actor:{kind:'user',id:'desktop'},payload:params.payload};
            events[index].push(event);rooms[index].latest_seq=events[index].length;
          }
          if (dropReceipt) { s.terminate();return; }
          reply({result:{accepted:true,client_event_id:params.event_id,event:badReceipt?{...event,room_id:'beta'}:event,driver_started:true}});
        } else reply({error:{code:-32601,message:'synthetic secret in diagnostic'}});
      });
    });
  });
  const gatewayBase = await listen(upstream);
  const bindingsFile=join(directory,'legacy.json'), bindingsV2File=join(directory,'bindings-v2.json');
  await writeFile(bindingsFile,'{"unchanged":"legacy"}'); await writeFile(bindingsV2File,'{"unchanged":"work"}');
  const connections={defaultConnectionId:'serve-local',connections:[{id:'serve-local',kind:'serve',profile:'desk-profile',baseUrl:gatewayBase,tokenFile},
    {id:'studio-default',kind:'studio',profile:'default'}]};
  const bridges: Server[]=[];
  const start = async (capability:string) => {
    const {server}=createBridgeServer({capability,connections,bindingsFile,bindingsV2File,probeTimeoutMs:options.timeout||2500,studioToken:'other-service-only'});
    bridges.push(server);
    const url=await listen(server);
    return async (path:string, body?:unknown, headers: Record<string,string>={}) => {
      const res=await fetch(url+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-siyuan-collab-token':capability,...headers},
        ...(body===undefined?{}:{body:JSON.stringify(body)})});
      return {status:res.status, body: await res.json() as any};
    };
  };
  const call=await start(cap);
  t.after(async()=>{for(const socket of ws.clients)socket.terminate(); ws.close(); for(const server of [...bridges,upstream]) {
    server.closeAllConnections(); await new Promise<void>(done=>server.close(()=>done())); } await rm(directory,{recursive:true,force:true});});
  const list=()=>call('/hermes-bots/rooms');
  const open=(ref:unknown)=>call('/hermes-bots/rooms/open',{ref});
  const send=(ref:unknown,messageId:string,text:string)=>call('/hermes-bots/rooms/send',{ref,messageId,text});
  return {call,list,open,send,start,calls,rooms,events,capabilities,access,directory,tokenFile,bindingsFile,bindingsV2File,connections,
    override:(value?:Override)=>{rule=value}, drop:(value:boolean)=>{dropReceipt=value}, bad:(value:boolean)=>{badReceipt=value}, driver:(value:boolean)=>{allowSend=value},
    changeInstall:(value:string)=>{install=value}, rotate:async()=>{token='second-synthetic-secret';await writeFile(tokenFile,token);}};
}

test('lists all canonical pages and enters the chosen identity with its peer and chronological log',async t=>{
  const h=await fixture(t); const result=await h.list();
  assert.equal(result.status,200); assert.deepEqual(result.body.source,{connectionId:'serve-local',profile:'desk-profile',installId});
  assert.deepEqual(result.body.rooms.map((r:any)=>[r.ref.roomId,r.name,r.memberCount,r.updatedAt]),[['alpha','Same name',2,125000],['beta','Same name',2,125000]]);
  const ref=result.body.rooms[1].ref;
  assert.equal(ref.authorityGatewayId,authority); assert.equal(ref.authorityEpoch,1);assert.match(ref.accessId,/^[a-f0-9]{64}$/);
  const opened=await h.open(ref);assert.equal(opened.status,200);
  assert.deepEqual(opened.body.room.ref,ref);assert.equal(opened.body.room.members[1].id,'peer-writer');
  assert.deepEqual(opened.body.room.members[1].target,{kind:'peer',profile:'default',installationId:'peer-id'});
  assert.deepEqual(opened.body.events,[{id:'msg-1',seq:1,kind:'message.member',author:'Original author',text:'beta only',createdAt:125000}]);
  assert.equal(opened.body.canSend,true);assert.equal(opened.body.pending,null);assert.equal(opened.body.historyTruncated,false);
  assert.ok(h.calls.every(call=>['groups.capabilities','groups.list','groups.state','groups.log'].includes(call.method)));
  assert.deepEqual(await readFile(h.bindingsV2File,'utf8'),'{"unchanged":"work"}');
  assert.deepEqual(await readFile(h.bindingsFile,'utf8'),'{"unchanged":"legacy"}');
});

test('Bridge pairing and exact room evidence are required before reading or writing',async t=>{
  const h=await fixture(t);
  assert.equal((await h.call('/hermes-bots/rooms',undefined,{'x-siyuan-collab-token':'wrong'})).status,401);
  assert.equal((await h.call('/hermes-bots/rooms',undefined,{origin:'https://untrusted.invalid'})).status,403);
  assert.equal(h.calls.length,0);
  const listing=await h.list();assert.equal(listing.status,200);
  const ref=listing.body.rooms[0].ref;
  for (const delta of [{roomId:'beta'},{profile:'default'},{authorityEpoch:2},{installId:'other'},{accessId:'0'.repeat(64)}]) {
    assert.equal((await h.open({...ref,...delta})).body.error.code,'hermes_bots_stale');
  }
  assert.equal((await h.call('/hermes-bots/rooms/open',{ref,method:'groups.disband'})).body.error.code,'hermes_bots_invalid');
  assert.equal((await h.call('/hermes-bots/rooms/send',{ref,text:'x',messageId:'unscoped'})).body.error.code,'hermes_bots_invalid');
  h.rooms[0].authority_epoch=2;
  assert.equal((await h.send(ref,id1,'old epoch')).body.error.code,'hermes_bots_stale');
  assert.ok(!h.calls.some(row=>row.method==='groups.send'));
});

test('permission, missing configuration, incompatible and stalled gateways produce bounded source errors',async t=>{
  const missing=await fixture(t,{token:false}); assert.equal((await missing.list()).body.error.code,'hermes_bots_unconfigured');
  assert.equal(missing.access.length,0);
  const h=await fixture(t,{timeout:200});
  h.override(()=>({error:{code:4001,data:{reason:'permission_denied'},message:'do-not-publish'}}));
  const denied=await h.list();assert.equal(denied.status,403);assert.equal(denied.body.error.code,'hermes_bots_auth');assert.ok(!JSON.stringify(denied).includes('do-not-publish'));
  h.override(()=>({error:{code:-32601,message:'private diagnostic'}}));assert.equal((await h.list()).body.error.code,'hermes_bots_unsupported');
  h.override(()=>({hold:true})); assert.equal((await h.list()).body.error.code,'hermes_bots_timeout');
});

test('no partial or cross-room log is returned, and a bounded tail preserves the latest sequence',async t=>{
  const h=await fixture(t);const listing=await h.list();assert.equal(listing.status,200);
  const ref=listing.body.rooms[0].ref;
  for(const [problem,want] of [['room','hermes_bots_stale'],['epoch','hermes_bots_stale'],['gap','hermes_bots_protocol']]) {
    const event={...makeEvent(problem==='room'?'beta':'alpha',problem==='gap'?2:1,'wrong text')};
    h.override(method=>method==='groups.log'?{result:{events:[event],cursor:event.seq,latest_seq:event.seq,has_more:false,authority:{gateway_id:authority,epoch:problem==='epoch'?2:1}}}:undefined);
    const result=await h.open(ref);assert.equal(result.body.error.code,want);assert.ok(!JSON.stringify(result).includes('wrong text'));
  }
  h.override();h.events[0]=Array.from({length:210},(_,i)=>makeEvent('alpha',i+1,String(i+1)));h.rooms[0].latest_seq=210;
  const tail=(await h.open(ref)).body;assert.equal(tail.historyTruncated,true);assert.equal(tail.events.at(-1).seq,210);
  assert.ok(tail.events.length>5 && tail.events.length<=200);assert.ok(tail.events.every((e:any,i:number)=>e.seq===tail.events[0].seq+i));
});

test('unsupported send remains read-only without creating a local journal or invoking a mutation',async t=>{
  const h=await fixture(t); const listing=await h.list();assert.equal(listing.status,200);const ref=listing.body.rooms[0].ref;
  h.driver(false);const opened=(await h.open(ref)).body;assert.equal(opened.canSend,false);assert.equal(opened.readOnlyReason,'driver_unavailable');
  assert.equal((await h.send(ref,id1,'test')).body.error.code,'hermes_bots_read_only');
  assert.ok(!h.calls.some(row=>row.method==='groups.send'));assert.ok(!(await readdir(h.directory)).includes('hermes-bot-room-pending'));
});

test('ambiguous publication survives Bridge restart and a read confirms only the exact canonical event without resending',async t=>{
  const h=await fixture(t);const listing=await h.list();assert.equal(listing.status,200);const ref=listing.body.rooms[0].ref;
  h.drop(true);assert.equal((await h.send(ref,id1,'精确文本')).body.error.code,'hermes_bots_send_unknown');
  const other=await h.start('d'.repeat(64));
  assert.equal((await other('/hermes-bots/rooms/send',{ref,messageId:id1,text:'精确文本'})).body.error.code,'hermes_bots_stale');
  assert.equal((await h.open(listing.body.rooms[1].ref)).body.pending,null);
  const restarted=await h.start(cap);const recovered=(await restarted('/hermes-bots/rooms/open',{ref})).body;
  assert.equal(recovered.pending,null);assert.equal(recovered.events.at(-1).text,'精确文本');
  assert.equal(recovered.events.at(-1).clientMessageId,id1);
  assert.equal(h.calls.filter(row=>row.method==='groups.send').length,1);
  await h.rotate();assert.equal((await h.open(ref)).body.error.code,'hermes_bots_stale');
});

test('one immutable pending intent admits only explicit exact retries, even after a wrong-room acknowledgement',async t=>{
  const h=await fixture(t);const listing=await h.list();assert.equal(listing.status,200);const ref=listing.body.rooms[0].ref;
  h.override((method,_params,socket)=>{if(method==='groups.send'){socket.terminate();return {hold:true};}});
  assert.equal((await h.send(ref,id1,'Original text')).body.error.code,'hermes_bots_send_unknown');
  const restored=(await h.open(ref)).body;assert.deepEqual(restored.pending,{messageId:id1,text:'Original text'});
  assert.equal((await h.send(ref,id2,'Changed')).body.error.code,'hermes_bots_pending');
  assert.equal((await h.send(ref,id1,'Changed')).body.error.code,'hermes_bots_pending');
  h.override();h.bad(true);
  assert.equal((await h.send(ref,id1,'Original text')).body.error.code,'hermes_bots_send_unknown');
  h.bad(false);
  assert.deepEqual((await h.send(ref,id1,'Original text')).body,{state:'accepted',messageId:id1});
  assert.equal(h.events[0].filter(e=>e.kind==='message.user').length,1);assert.equal(h.events[1].length,1);
  assert.deepEqual(h.calls.filter(row=>row.method==='groups.send').map(row=>row.params),Array(3).fill({profile:'desk-profile',room_id:'alpha',event_id:id1,payload:{text:'Original text',thread_id:id1}}));
});

test('definite refusal releases just its attempt, leaving an earlier ambiguous send recoverable',async t=>{
  const h=await fixture(t);const listing=await h.list();assert.equal(listing.status,200);const ref=listing.body.rooms[0].ref;
  const refused:Override=method=>method==='groups.send'?{error:{code:4111,data:{admitted:false},message:'do-not-publish'}}:undefined;
  h.override(refused);assert.equal((await h.send(ref,id1,'Original')).body.error.code,'hermes_bots_send_refused');
  assert.equal((await h.open(ref)).body.pending,null);
  h.override((method,_params,socket)=>{if(method==='groups.send'){socket.terminate();return {hold:true};}});
  assert.equal((await h.send(ref,id2,'Later')).body.error.code,'hermes_bots_send_unknown');
  h.override(refused);assert.equal((await h.send(ref,id2,'Later')).body.error.code,'hermes_bots_send_unknown');
  assert.deepEqual((await h.open(ref)).body.pending,{messageId:id2,text:'Later'});
});

test('an older authority or a matching-looking user event from another actor cannot confirm a client intent',async t=>{
  const h=await fixture(t);const result=await h.list();assert.equal(result.status,200);const ref=result.body.rooms[0].ref;
  const expectedId='user:'+createHash('sha256').update(id1).digest('hex');
  const event={...makeEvent('alpha',1,'Hello'),event_id:expectedId,kind:'message.user',actor:{kind:'user',id:'cron:job'},payload:{text:'Hello',thread_id:id1}};
  h.events[0]=[event];assert.equal((await h.open(ref)).body.events[0].clientMessageId,undefined);
  event.actor.id='desktop';h.rooms[0].authority_epoch=2;
  h.override(method=>method==='groups.log'?{result:{events:[event],cursor:1,latest_seq:1,has_more:false,authority:{gateway_id:authority,epoch:2}}}:undefined);
  const changed=(await h.list()).body.rooms[0].ref;
  assert.equal((await h.open(changed)).body.events[0].clientMessageId,undefined);
});

test('an exact receipt still wins after a journal-cleanup failure, and concurrent claims preserve the first intent',async t=>{
  const h=await fixture(t);const result=await h.list();assert.equal(result.status,200);const ref=result.body.rooms[0].ref;
  let reply!:()=>void, arrived!:()=>void;
  const seen=new Promise<void>(resolve=>{arrived=resolve;});
  h.override((method,params,socket)=>{if(method==='groups.send') {
    arrived();reply=()=>socket.send(JSON.stringify({jsonrpc:'2.0',id:h.calls.find(row=>row.method==='groups.send')!.id,
      result:{accepted:true,client_event_id:params.event_id,event:{...makeEvent('alpha',2,''),event_id:'user:'+createHash('sha256').update(params.event_id).digest('hex'),
        kind:'message.user',actor:{kind:'user',id:'desktop'},payload:params.payload}}}));return {hold:true};
  }});
  const first=h.send(ref,id1,'Exactly this');await seen;
  const another=await h.start(cap);
  assert.equal((await another('/hermes-bots/rooms/send',{ref,messageId:id2,text:'Different'})).body.error.code,'hermes_bots_pending');
  const {rename}=await import('node:fs/promises');
  const journal=join(h.directory,'hermes-bot-room-pending','sends.sqlite');
  await rename(journal,journal+'.backup');await writeFile(journal,'unreadable',{mode:0o600});
  reply();
  assert.equal((await first).body.state,'accepted');
  assert.equal(h.calls.filter(row=>row.method==='groups.send').length,1);
});

test('an invalid Serve deployment token is identified using the same loopback protected identity surface',async t=>{
  const h=await fixture(t);await writeFile(h.tokenFile,'wrong-serve-only-token');
  const result=await h.list();
  assert.equal(result.body.error.code,'hermes_bots_auth');assert.equal(result.status,403);
  assert.deepEqual(h.access,['/api/status','/api/host/identity']);
  assert.ok(!JSON.stringify(result).includes('wrong-serve-only-token'));assert.equal(h.calls.length,0);
});

test('unavailable private pending storage keeps verified room history readable and disables posting',async t=>{
  const h=await fixture(t);const listed=await h.list();assert.equal(listed.status,200);const ref=listed.body.rooms[0].ref;
  const {mkdir}=await import('node:fs/promises');const dir=join(h.directory,'hermes-bot-room-pending');
  await mkdir(dir,{mode:0o700});await writeFile(join(dir,'sends.sqlite'),'corrupt',{mode:0o600});
  const room=await h.open(ref);assert.equal(room.status,200);assert.equal(room.body.events[0].text,'alpha only');
  assert.equal(room.body.canSend,false);assert.equal(room.body.readOnlyReason,'pending_unavailable');
  assert.equal((await h.send(ref,id1,'Keep this local')).body.error.code,'hermes_bots_storage');
  assert.equal(h.calls.filter(call=>call.method==='groups.send').length,0);
});

test('large Unicode logs keep complete newest events within the Bridge JSON byte budget and still reconcile an older visible-window receipt',async t=>{
  const h=await fixture(t);const listed=await h.list();assert.equal(listed.status,200);const ref=listed.body.rooms[0].ref;
  h.drop(true);assert.equal((await h.send(ref,id1,'Already published')).body.error.code,'hermes_bots_send_unknown');
  const text='观'.repeat(20000);
  for(let seq=3;seq<=62;seq++) h.events[0].push(makeEvent('alpha',seq,text));
  h.rooms[0].latest_seq=62;
  const view=(await h.open(ref)).body;
  assert.equal(view.historyTruncated,true);assert.ok(Buffer.byteLength(JSON.stringify(view.events))<=1024*1024);
  assert.equal(view.events.at(-1).seq,62);assert.ok(view.events.every((row:any)=>row.text===text));
  assert.equal(view.pending,null);assert.equal(h.calls.filter(call=>call.method==='groups.send').length,1);
});

test('current room driver evidence is required before a send even if the connection advertises a driver',async t=>{
  const h=await fixture(t);const listed=await h.list();assert.equal(listed.status,200);const ref=listed.body.rooms[0].ref;
  for(const status of [{},{working:false,running:false}]) {
    h.override(method=>method==='groups.state'?{result:{room:h.rooms[0],driver_status:status}}:undefined);
    assert.equal((await h.open(ref)).body.canSend,false);
    assert.equal((await h.send(ref,id1,'No driver')).body.error.code,'hermes_bots_read_only');
  }
  assert.ok(!h.calls.some(row=>row.method==='groups.send'));
});

test('multiline display names retain their identity and remain usable as Work UI labels',async t=>{
  const h=await fixture(t);
  h.rooms[1].name='Team\nLab';h.rooms[1].members=h.rooms[1].members.map(x=>({...x,display_name:x.display_name+'\nTeam'}));
  h.events[1][0].actor.display_name='Agent\nA';
  const listed=await h.list();assert.equal(listed.status,200);assert.equal(listed.body.rooms[1].name,'Team Lab');
  const view=(await h.open(listed.body.rooms[1].ref)).body;
  assert.equal(view.room.members[0].name,'Writer Team');assert.equal(view.events[0].author,'Agent A');assert.equal(view.room.ref.roomId,'beta');
});

test('opening a room retains the public discussion link for a late member response without returning routing coordinates',async t=>{
  const h=await fixture(t);
  const ref=(await h.list()).body.rooms[0].ref;
  const post=(seq:number)=>({...makeEvent('alpha',seq,'提问'+seq),kind:'message.user',actor:{kind:'user',id:'desktop'}});
  h.events[0]=[post(1),post(2),{...makeEvent('alpha',3,'第一问的迟到回复'),payload:{
    text:'第一问的迟到回复',discussion_event_id:'msg-1',thread_id:'routing-only',task_id:'task-only'}}];
  h.rooms[0].latest_seq=3;
  const opened=await h.open(ref);assert.equal(opened.status,200);
  assert.equal(opened.body.events[2].discussionId,'msg-1');
  assert.doesNotMatch(JSON.stringify(opened.body.events),/routing-only|task-only/);
});

test('the built-in Hermes Gateway binds and reopens without a Serve token, rejects a new identity and never falls back on send',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'native-bot-rooms-'));
 const servers:Server[]=[];const calls:string[]=[];
 const room=makeRoom('readers');let install=installId, denied=false;
 const gateway={
  connection:{id:'hermes-local',kind:'serve',profile:'default'},
  async open(expected:string|undefined,signal:AbortSignal){
   signal.throwIfAborted();calls.push('open');
   if(denied)throw Object.assign(Error('sensitive'),{localState:'auth_failed'});
   if(expected&&expected!==install)throw Object.assign(Error('wrong'),{localState:'incompatible'});
   return {installId:install,profilePath:'private-local-profile',origin:'http://127.0.0.1:57293',client:{
    close(){calls.push('close');},
    botCapabilities:async()=>({protocol_version:2,driver:true,authority_gateway_id:'install:'+install,methods:['groups.list','groups.state','groups.log','groups.send']}),
    botRooms:async()=>({rooms:[room],next_offset:null}),
    botRoom:async()=>({room,driver_status:{working:false}}),
    botRoomLog:async()=>({events:[makeEvent('readers',1,'仅限本群')],cursor:1,latest_seq:1,has_more:false,authority:{gateway_id:authority,epoch:1}}),
    botRoomSend:async()=>{calls.push('send');throw Object.assign(Error('rejected'),{admittedNothing:true});}
   }};
  }
 };
 t.after(async()=>{for(const s of servers){s.closeAllConnections(); await new Promise<void>(resolve=>s.close(()=>resolve()));}await rm(directory,{recursive:true,force:true});});
 async function start(capability:string,manual=false){
  const connections={defaultConnectionId:'serve-local',connections:[{id:'serve-local',kind:'serve',baseUrl:'http://127.0.0.1:9119',profile:'default',tokenFile:manual?join(directory,'missing-token'):''}]};
  const {server}=createBridgeServer({capability,localGateway:gateway,connections,bindingsFile:join(directory,'bindings.json'),
   fetchImpl:async()=>{calls.push('wrong-transport');throw Error('no Serve requests');}});
  servers.push(server);const origin=await listen(server);
  return async (path='',body?:any)=>{
   const res=await fetch(origin+'/hermes-bots/rooms'+path,{method:body?'POST':'GET',headers:{'x-siyuan-collab-token':capability,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
   const text=await res.text();assert.doesNotMatch(text,/private-local-profile|57293|sensitive/);return JSON.parse(text);
  };
 }
 const first=await start(cap),index=await first();
 assert.equal(index.source?.connectionId,'hermes-local');
 const ref=index.rooms[0].ref;
 const next=await start(cap);assert.deepEqual((await next()).rooms[0].ref,ref);
 assert.equal((await next('/open',{ref})).events[0].text,'仅限本群');
 const manual=await start(cap,true);
 assert.equal((await manual()).error.code,'hermes_bots_unconfigured');
 assert.equal((await manual('?source=hermes-local')).rooms[0].ref.accessId,ref.accessId);
 assert.equal((await manual('/open',{ref})).events.length,1);
 const send=(r=ref)=>next('/send',{ref:r,messageId:id1,text:'only this'});
 assert.equal((await send()).error.code,'hermes_bots_send_refused');
 assert.equal((await send({...ref,roomId:'elsewhere'})).error.code,'hermes_bots_stale');
 const changed=await start('b'.repeat(64));
 assert.equal((await changed('/open',{ref})).error.code,'hermes_bots_stale');
 install='new-install';assert.equal((await send()).error.code,'hermes_bots_stale');
 denied=true;assert.equal((await send()).error.code,'hermes_bots_auth');
 assert.equal(calls.filter(c=>c==='send').length,1);assert.ok(!calls.includes('wrong-transport'));
});

test('room commands never broaden the recipient set, including after an uncertain send and a Bridge restart',async t=>{
  const h=await fixture(t),ref=(await h.list()).body.rooms[0].ref;
  const targets=[{id:'writer',profile:'default',handle:'writer'}];
  const send=(text:string,recipients=targets)=>h.call('/hermes-bots/rooms/send',{ref,messageId:id1,text,targets:recipients});
  assert.equal((await send('@all test')).body.error.code,'hermes_bots_roster');
  assert.equal((await send('@writer-other test')).body.error.code,'hermes_bots_roster');
  assert.equal((await send('@writer test',[{...targets[0],id:'other'}])).body.error.code,'hermes_bots_roster');
  assert.equal(h.calls.some(row=>row.method==='groups.send'),false);
  h.override((method,_params,s)=>{if(method==='groups.send'){s.terminate();return {hold:true};}});
  assert.equal((await send('@writer test')).body.error.code,'hermes_bots_send_unknown');
  h.override();
  const other=await h.start(cap);
  const pending=(await other('/hermes-bots/rooms/open',{ref})).body.pending;
  assert.deepEqual(pending,{messageId:id1,text:'@writer test',targets});
  assert.equal((await h.send(ref,id1,'@writer test')).body.error.code,'hermes_bots_pending');
  h.rooms[0].members=[{...member,member_id:'new-member'},peer];
  assert.equal((await send('@writer test')).body.error.code,'hermes_bots_roster');
  h.rooms[0].members=[member,peer];
  assert.equal((await other('/hermes-bots/rooms/send',{ref,...pending})).body.state,'accepted');
  assert.equal((await h.open(ref)).body.pending,null);
  assert.equal((await h.send(ref,id2,'hello')).status,200);
});

test('stop and continue are scoped RPCs tied to the live driver and exact paused grant, never group posts',async t=>{
  const h=await fixture(t),ref=(await h.list()).body.rooms[0].ref;
  const control=(input:object)=>h.call('/hermes-bots/rooms/control',{ref,...input});
  const resume={action:'continue',discussionId:'user:1',pauseId:'pause:1'};
  h.capabilities.methods.push('groups.stop','groups.continue');
  assert.equal((await control({action:'disband'})).body.error.code,'hermes_bots_invalid');
  assert.equal((await control({action:'stop'})).body.error.code,'hermes_bots_control_stale');
  let working=true,bad=false;
  h.override((method,params)=>{
    if(method==='groups.state')return {result:{room:h.rooms[0],driver_status:{working,max_continues:2}}};
    if(method==='groups.stop'){
      assert.equal(params.room_id,'alpha');assert.match(params.cancel_id,/^[a-f0-9-]{36}$/);working=false;return {result:{cancelled:2}};
    }
    if(method==='groups.continue'){
      assert.equal(params.discussion_event_id,'user:1');
      return {result:{continued:true,event:{...makeEvent(bad?'beta':'alpha',3,''),kind:'room.continued',payload:{discussion_event_id:'user:1'}}}};
    }
  });
  assert.deepEqual((await h.open(ref)).body.controls,{stop:true});
  assert.deepEqual((await control({action:'stop'})).body,{action:'stop',cancelled:2});
  const origin={...makeEvent('alpha',1,''),event_id:'user:1',kind:'message.user',actor:{id:'desktop',kind:'user'},payload:{thread_id:'a',text:'hello'}};
  const pause={...makeEvent('alpha',2,''),event_id:'pause:1',kind:'room.activity',payload:{thread_id:'a',discussion_event_id:'user:1',status:'bounded'}};
  h.events[0]=[origin,pause];h.rooms[0].latest_seq=2;
  assert.deepEqual((await h.open(ref)).body.controls.resume,{discussionId:'user:1',pauseId:'pause:1'});
  assert.equal((await control({...resume,pauseId:'stale'})).body.error.code,'hermes_bots_control_stale');
  assert.deepEqual((await control(resume)).body,{action:'continue',discussionId:'user:1'});
  bad=true;assert.equal((await control(resume)).body.error.code,'hermes_bots_control_unknown');
  h.events[0].push({...makeEvent('alpha',3,''),kind:'room.stop_requested'});h.rooms[0].latest_seq=3;
  assert.equal((await control(resume)).body.error.code,'hermes_bots_control_stale');
  assert.equal(h.calls.filter(row=>row.method==='groups.continue').length,2);
  assert.equal(h.calls.some(row=>row.method==='groups.send'),false);
});

test('only catalogued non-colliding skills can be run. The expanded message stays in a fresh Hermes session',async t=>{
  const h=await fixture(t),ref=(await h.list()).body.rooms[0].ref;
  const cmd=(name:string,instruction='test')=>h.call('/hermes-bots/rooms/skill',{ref,member:null,name,instruction});
  let enabled=true,type='skill';
  const secret='INTERNAL SKILL CONTENT';
  h.override((method,params,s)=>{
    if(method==='commands.catalog')return {result:{
      skills:enabled?{'/reading-check':{usage:1},'/local':{},'/dupe':{},'/plugin':{},'/stop':{}}:{},
      pairs:[['/reading-check','阅读检查'],['/local','danger'],['/dupe','quick'],['/dupe','skill'],['/plugin','x'],['/stop','stop']],
      canon:{'/local':'/local'},plugin_commands:{plugin:'other'},commands:{}
    }};
    if(method==='session.create')return {result:{session_id:'fresh',stored_session_id:'private'}};
    if(method==='command.dispatch'){
      assert.deepEqual(params,{session_id:'fresh',name:'reading-check',arg:'test',profile:'desk-profile'});
      return {result:{type,name:'Reading Check',message:secret}};
    }
    if(method==='prompt.submit'){
      assert.equal(params.session_id,'fresh');assert.equal(params.text,secret);
      s.send(JSON.stringify({jsonrpc:'2.0',method:'event',params:{type:'message.complete',session_id:'fresh',payload:{status:'complete',text:'my answer'}}}));
      return {result:{status:'streaming'}};
    }
  });
  assert.deepEqual((await h.call('/hermes-bots/rooms/skills',{ref,member:null})).body,
    {profile:'desk-profile',skills:[{name:'reading-check',description:'阅读检查'}]});
  for(const name of ['plugin','local','dupe','stop','not-there','shell.exec','/quick','quick --help'])assert.notEqual((await cmd(name)).status,200);
  assert.notEqual((await cmd('reading-check',' /other test')).status,200);
  enabled=false;assert.notEqual((await cmd('reading-check')).status,200);
  assert.equal(h.calls.some(c=>c.method==='command.dispatch'||c.method==='session.create'),false);
  enabled=true;type='alias';assert.notEqual((await cmd('reading-check')).status,200);
  type='skill';assert.deepEqual((await cmd('reading-check')).body,{kind:'private',text:'my answer'});
  assert.equal(h.calls.filter(c=>c.method==='prompt.submit').length,1);
  assert.equal(h.calls.some(c=>c.method==='groups.send'||c.method==='slash.exec'),false);
});

test('member skill resolution uses the verified local member profile, never executes a command or substitutes a peer',async t=>{
  const h=await fixture(t);
  h.rooms[0].members=[{...member,profile:'desk-profile',target:{kind:'local',profile:'desk-profile'}},peer];
  const ref=(await h.list()).body.rooms[0].ref;
  h.override((method,params)=>{
    if(method==='commands.catalog')return {result:{skills:{'/name-check':{}},pairs:[['/name-check','read']],commands:{},canon:{},plugin_commands:{}}};
    if(method==='skills.manage'){assert.equal(params.action,'list');return {result:{skills:{read:['Name Check']}}};}
  });
  const call=(member:object)=>h.call('/hermes-bots/rooms/skill',{ref,member,name:'name-check',instruction:'read'});
  assert.equal((await call({id:'peer-writer',profile:'default',handle:'writer-other'})).body.error.code,'hermes_bots_skill_unavailable');
  assert.equal((await call({id:'writer',profile:'default',handle:'writer'})).body.error.code,'hermes_bots_roster');
  assert.deepEqual((await call({id:'writer',profile:'desk-profile',handle:'writer'})).body,{kind:'member',name:'Name Check'});
  assert.deepEqual(h.calls.filter(c=>!c.method.startsWith('groups.')).map(c=>c.method),['commands.catalog','skills.manage']);
  assert.equal(h.calls.some(c=>c.method==='groups.send'),false);
});

test('checking a live room cursor does not download its log twice or reuse an unverified binding',async t=>{
  const h=await fixture(t),ref=(await h.list()).body.rooms[0].ref;
  h.capabilities.methods.push('groups.stop');
  const opened=await h.open(ref);
  assert.deepEqual(opened.body.activity,{seq:1,working:false});
  const check=(afterSeq:number)=>h.call('/hermes-bots/rooms/open',{ref,afterSeq});
  assert.deepEqual((await check(1)).body,{unchanged:true,working:false});
  assert.equal(h.calls.filter(c=>c.method==='groups.log').length,1);
  assert.equal((await check(-1)).body.error.code,'hermes_bots_invalid');
  assert.equal((await check(0)).body.events[0].id,'msg-1');
  h.rooms[0].authority_epoch++;
  assert.equal((await check(1)).body.error.code,'hermes_bots_stale');
});

test('a newly created session with a shadowed command cannot execute an earlier profile skill',async t=>{
  const h=await fixture(t),ref=(await h.list()).body.rooms[0].ref;
  h.override((method,params)=>{
    if(method==='commands.catalog')return {result:{skills:{'/compare':{}},pairs:[['/compare','比较']],commands:{},
      canon:params.session_id?{'/compare':'/quick'}:{},plugin_commands:{}}};
    if(method==='session.create')return {result:{session_id:'created',stored_session_id:'private'}};
  });
  const response=await h.call('/hermes-bots/rooms/skill',{ref,member:null,name:'compare',instruction:'compare'});
  assert.equal(response.body.error.code,'hermes_bots_skill_unavailable');
  assert.deepEqual(h.calls.filter(c=>c.method==='commands.catalog').map(c=>c.params.session_id),[undefined,'created']);
  assert.equal(h.calls.some(c=>c.method==='command.dispatch'||c.method==='prompt.submit'||c.method==='groups.send'),false);
});

test('reminder room audience is opt-in, checked again on send, and never loads a conversation', async t => {
  const h=await fixture(t);
  const plain=(await h.list()).body.rooms[0];
  assert.equal('audienceDigest' in plain,false);
  const get=async()=> (await h.call('/hermes-bots/rooms?audience=reminder')).body.rooms[0];
  const room=await get();
  assert.match(room.audienceDigest,/^[a-f0-9]{64}$/);
  const message={ref:room.ref,expectedAudience:room.audienceDigest,text:'每日提醒',messageId:'10000000-0000-4000-8000-000000000001'};
  const send=(options:object)=>h.call('/hermes-bots/rooms/send',{...message,...options});
  h.rooms[0].members.reverse();
  assert.equal((await get()).audienceDigest,room.audienceDigest);
  assert.equal((await send({text:'@all'})).status,400);
  assert.equal((await send({text:'/stop'})).status,400);
  assert.equal((await send({expectedAudience:'bad'})).status,400);
  h.rooms[0].members[0].profile='changed';
  h.rooms[0].members[0].target.profile='changed';
  assert.equal((await send({})).status,409);
  assert.equal(h.calls.some(c=>c.method==='groups.send'),false);
  assert.equal((await send({expectedAudience:(await get()).audienceDigest})).status,200);
  assert.equal(h.calls.filter(c=>c.method==='groups.send').length,1);
  assert.equal(h.calls.some(c=>c.method==='groups.log'),false);
});
