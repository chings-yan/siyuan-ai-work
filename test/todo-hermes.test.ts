import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {ReminderNotSent, TodoHermes, isReminderTarget} from '../src/todos/hermes.ts';
import type {ChatLink} from '../src/work/store.ts';

const root='20261224084614-newwork';
const token='b'.repeat(64);
const signal=new AbortController().signal;
function fixture(t:TestContext){
  const conn={id:'hermes-local',kind:'serve',displayName:'本机 Hermes',profile:'default',installId:'active-device',state:'ready'};
  const link:ChatLink={workId:null,documentRootId:root,adapter:'serve',connectionId:conn.id,chatId:'my-account',profile:conn.profile,
    storedSessionId:'private-session',installId:conn.installId,title:'本地对话',state:'ready'};
  const remote={...link,kind:link.adapter,title:'已关联的会话'};
  const room={name:'读书会',memberCount:2,ref:{connectionId:conn.id,profile:conn.profile,installId:conn.installId,
    authorityGatewayId:'install:'+conn.installId,authorityEpoch:3,roomId:'book-room',accessId:'a'.repeat(64)},audienceDigest:'c'.repeat(64)};
  const config={bridgeUrl:'http://127.0.0.1:8782',capabilityToken:token,chatLinks:async()=>[{...link}]};
  const flags={groupError:'',busy:false,badReceipt:false,queued:false,noReply:false,afterStatus:()=>{}};
  const post:{path:string;body:any;doc:string|null}[]=[];
  const paths:string[]=[];
  t.mock.method(globalThis,'fetch',async(url:string,init:RequestInit)=>{
    const u=new URL(url),path=u.pathname+u.search;
    paths.push(path);
    const headers=new Headers(init.headers);
    assert.equal(headers.get('x-siyuan-collab-token'),config.capabilityToken);
    assert.equal(u.origin,config.bridgeUrl);
    assert.equal(init.redirect,'error');
    if(init.method==='POST'){
      const body=JSON.parse(String(init.body));
      post.push({path,body,doc:headers.get('x-siyuan-document-root')});
      if(flags.noReply)throw Error('unconfirmed');
      if(path==='/hermes-bots/rooms/send' && flags.groupError)return Response.json({error:{code:flags.groupError,message:'private'}},{status:409});
      if(path==='/hermes-bots/rooms/send')return Response.json({state:'accepted',messageId:flags.badReceipt?'other':body.messageId});
      if(path==='/chats/my-account/chat/stream')return new Response('event: run.'+(flags.queued?'queued':'completed')+'\ndata: {}\n\n');
    }
    if(path==='/connections')return Response.json({data:[conn]});
    if(path==='/chats?connection_id=hermes-local'){
      assert.equal(headers.get('x-siyuan-document-root'),root);
      return Response.json({data:[remote]});
    }
    if(path==='/chats/my-account/status'){
      flags.afterStatus();
      return Response.json({chatId:link.chatId,state:'ready',...(flags.busy?{run:{state:'streaming'}}:{})});
    }
    if(path==='/hermes-bots/rooms?source=hermes-local&audience=reminder')return Response.json({
      source:{connectionId:conn.id,installId:conn.installId,profile:conn.profile},rooms:[room]});
    throw Error('Unexpected '+path);
  });
  const api=new TodoHermes(()=>config);
  return {api,config,link,remote,conn,room,flags,post,paths};
}

test('the reminder catalog contains only paired identities and no private routing data',async t=>{
  const h=fixture(t),rows=await h.api.catalog(signal);
  assert.deepEqual(rows.map(x=>x.kind),['chat','room']);
  assert.ok(rows.every(isReminderTarget));
  assert.ok(!isReminderTarget({...rows[0],token}));
  assert.ok(!isReminderTarget({...rows[0],key:'abc'}));
  for(const value of [root,token,h.conn.installId,h.room.ref.accessId,h.link.storedSessionId!,h.room.audienceDigest])
    assert.ok(!JSON.stringify(rows).includes(value));
  assert.equal(h.post.length,0);
  assert.equal(h.paths.length,3);
  h.room.audienceDigest='';
  h.remote.profile='another';
  assert.deepEqual(await h.api.catalog(signal),[]);
  h.config.capabilityToken='';
  await assert.rejects(h.api.catalog(signal));
});

test('fresh process with same credentials sends one plain notification per selected identity, with no commands or mentions',async t=>{
  const h=fixture(t),rows=await h.api.catalog(signal);
  const api=new TodoHermes(()=>h.config);
  for(const target of rows)await api.send(JSON.parse(JSON.stringify(target)),'@all\n/stop\n／skill ＠成员',signal);
  assert.deepEqual(h.post.map(p=>[p.path,p.doc]),[['/chats/my-account/chat/stream',root],['/hermes-bots/rooms/send',null]]);
  for(const p of h.post)assert.doesNotMatch((p.body.message??p.body.text).normalize('NFKC'),/[@/]/);
  assert.equal(h.post[1].body.expectedAudience,h.room.audienceDigest);
  assert.equal('targets' in h.post[1].body,false);
  assert.ok(!h.paths.some(p=>/skill|messages|open|bind/.test(p)));
});

test('no automatic retry or fallback on missing or mismatched receipts',async t=>{
  const h=fixture(t),[chat,group]=await h.api.catalog(signal);
  h.flags.badReceipt=true;
  await assert.rejects(h.api.send(group,'提醒',signal),/核对/);
  h.flags.noReply=true;
  await assert.rejects(h.api.send(group,'提醒',signal),/核对/);
  await assert.rejects(h.api.send(chat,'提醒',signal),/核对/);
  assert.equal(h.post.length,3);
});

test('member replacement, pairing rotation, reassigned sessions, busy and revoked chats are not addressed',async t=>{
  const h=fixture(t),[chat,group]=await h.api.catalog(signal);
  h.config.capabilityToken='x'.repeat(64);
  await assert.rejects(h.api.send(chat,'提醒',signal));
  await assert.rejects(h.api.send(group,'提醒',signal));
  h.config.capabilityToken=token;
  h.room.audienceDigest='f'.repeat(64);
  await assert.rejects(h.api.send(group,'提醒',signal));
  h.remote.storedSessionId='somewhere-else';
  await assert.rejects(h.api.send(chat,'提醒',signal));
  h.remote.storedSessionId=h.link.storedSessionId;
  h.flags.busy=true;
  await assert.rejects(h.api.send(chat,'提醒',signal),e=>e instanceof ReminderNotSent && e.reason==='busy');
  h.flags.busy=false;
  h.flags.afterStatus=()=>{h.link.state='unknown';};
  await assert.rejects(h.api.send(chat,'提醒',signal));
  h.conn.state='offline';
  assert.deepEqual(await h.api.catalog(signal),[]);
  assert.equal(h.post.length,0);
});

test('cancelled or changed pairing during request never dispatches a message',async t=>{
  const h=fixture(t),[chat]=await h.api.catalog(signal);
  await assert.rejects(h.api.send(chat,'提醒',AbortSignal.abort()));
  h.flags.afterStatus=()=>{h.config.capabilityToken='x'.repeat(64);};
  await assert.rejects(h.api.send(chat,'提醒',signal));
  assert.equal(h.post.length,0);
});

test('a long 24-item summary stays intact; Unicode slash commands and mentions cannot be activated',async t=>{
  const h=fixture(t),targets=await h.api.catalog(signal);
  const list=Array.from({length:24},(_,i)=>(i+1)+'. 15:00 '+ '核实到期事项。'.repeat(13)+'／stop @all').join('\n');
  const reminder='今日简报\n'+'㍿'.repeat(700)+'\n'+list;
  assert.ok(reminder.length>3300);
  for(const target of targets)await h.api.send(target,reminder,signal);
  assert.equal(h.post.length,2);
  for(const p of h.post){
    const text=p.body.message??p.body.text;
    assert.ok(text.includes('㍿'.repeat(700)));
    assert.equal(text.split('\n').filter((l:string)=>l.includes('15:00')).length,24);
    assert.ok(Buffer.byteLength(text)<65536);
    assert.doesNotMatch(text.normalize('NFKC'),/[@/]/);
  }
});

test('a reminder containing the pairing secret cannot be forwarded',async t=>{
  const h=fixture(t),rows=await h.api.catalog(signal);
  for(const target of rows)await assert.rejects(h.api.send(target,'今日提醒：'+token,signal));
  assert.equal(h.post.length,0);
});

test('仅明确的群成员变更或拒收可判定未发送，其他响应需核对原会话',async t=>{
  const h=fixture(t),[,group]=await h.api.catalog(signal);
  for(const [code,reason] of [['hermes_bots_roster','roster'],['hermes_bots_send_refused','refused'],['hermes_bots_send_unknown',''],['unrecognized','']]){
    h.flags.groupError=code;
    await assert.rejects(h.api.send(group,'提醒',signal),e=>{
      assert.ok(e instanceof Error);
      assert.doesNotMatch(e.message,/private/);
      return reason?e instanceof ReminderNotSent && e.reason===reason:!(e instanceof ReminderNotSent)&&e.message.includes('核对');
    });
  }
  assert.equal(h.post.length,4);
});
