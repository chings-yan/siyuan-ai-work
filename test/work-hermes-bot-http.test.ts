import assert from 'node:assert/strict';
import test from 'node:test';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {BridgeError,createBridgeClient} from '../src/bridge.ts';
import type {BotRoomRef} from '../src/work/hermes-bot-rooms.ts';

test('canonical group HTTP is paired, independent of document context, bounded and compatible with an older Bridge',async()=>{
  const calls:{path?:string;token?:string;document?:string;body:string}[]=[];
  let mode='ok';
  const server=createServer(async(req,res)=>{
    let body='';for await(const data of req)body+=data;
    calls.push({path:req.url,token:req.headers['x-siyuan-collab-token'] as string,document:req.headers['x-siyuan-document-root'] as string,body});
    res.writeHead(mode==='missing'?404:mode==='refused'?409:mode==='old-scoped'||mode==='origin'?403:mode==='pairing'?401:200,{'content-type':'application/json'});
    if(mode==='big')res.end(JSON.stringify({text:'x'.repeat(2100000)}));
    else if(mode==='missing')res.end(JSON.stringify({error:{message:'private diagnostic'}}));
    else if(mode==='pairing'||mode==='origin')res.end(JSON.stringify({error:{code:mode==='pairing'?'unauthorized':'origin_denied',message:'private diagnostic'}}));
    else if(mode==='old-scoped')res.end(JSON.stringify({error:{code:'document_scope_required',message:'old Bridge document gate'}}));
    else if(mode==='refused')res.end(JSON.stringify({error:{code:'hermes_bots_send_refused',message:'private diagnostic'}}));
    else res.end('{}');
  });
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const bridgeUrl='http://127.0.0.1:'+(server.address() as AddressInfo).port, capabilityToken='synthetic-room-access';
  const client=createBridgeClient({bridgeUrl,capabilityToken},'');
  const ref:BotRoomRef={accessId:'a'.repeat(64),connectionId:'serve-local',profile:'default',installId:'a',authorityGatewayId:'install:a',authorityEpoch:1,roomId:'r'};
  const message={messageId:'8441d687-2c88-46e9-aaaa-868f93541fe1',text:'合成文本'};
  try{
    await assert.rejects(createBridgeClient({bridgeUrl},'').botRooms(),/凭证/);assert.equal(calls.length,0);
    await client.botRooms();await client.openBotRoom(ref);await client.sendBotRoom(ref,message);
    assert.deepEqual(calls.map(c=>c.path),['/hermes-bots/rooms','/hermes-bots/rooms/open','/hermes-bots/rooms/send']);
    assert.ok(calls.every(c=>c.token===capabilityToken&&c.document===undefined));
    assert.deepEqual(JSON.parse(calls[2].body),{ref,...message});
    mode='missing';await assert.rejects(client.botRooms(),e=>e instanceof BridgeError&&e.code==='hermes_bots_unsupported'&&!e.message.includes('private'));
    await assert.rejects(client.botRoomSkills(ref,null),e=>e instanceof BridgeError&&e.code==='hermes_bots_unsupported'&&e.message.includes('新版插件'));
    mode='old-scoped';await assert.rejects(client.botRooms(),e=>e instanceof BridgeError&&e.code==='hermes_bots_unsupported'&&/Bridge/.test(e.message));
    for(mode of ['pairing','origin'])await assert.rejects(client.sendBotRoom(ref,message),e=>e instanceof BridgeError&&e.code==='auth_failed'&&/Bridge/.test(e.message)&&!e.message.includes('private'));
    mode='refused';await assert.rejects(client.sendBotRoom(ref,message),e=>e instanceof BridgeError&&e.code==='hermes_bots_send_refused'&&!e.message.includes('private'));
    mode='big';await assert.rejects(client.openBotRoom(ref),/2 MiB/);
  }finally{server.closeAllConnections();await new Promise<void>(done=>server.close(()=>done()));}
});
