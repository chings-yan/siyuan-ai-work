import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {createBridgeClient} from '../src/bridge.ts';

test('map transport requires pairing and Work scope, bounds streamed JSON, hides raw diagnostics',async()=>{
  const W='20261120000000-work001',token='synthetic-paired-map-token';
  let calls=0,mode='ok',catalogAccept='';const seen:string[]=[];
  const server=createServer(async(req,res)=>{
    calls++;assert.equal(req.headers['x-siyuan-document-root'],W);assert.equal(req.headers['x-siyuan-collab-token'],token);
    seen.push(req.method+' '+req.url);
    if(req.url==='/reader/map-agents')catalogAccept=req.headers.accept||'';
    if(mode==='big'){res.writeHead(200,{'Content-Type':'application/json'});res.write('{"data":"');res.end('x'.repeat(req.url==='/reader/map-agents'?17*1024*1024:2200000)+'"}');}
    else if(mode==='error'){res.writeHead(403,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{code:'reader_map_agent_denied',message:'PRIVATE SYNTHETIC DIAGNOSTIC'}}));}
    else if(mode==='focus'){res.writeHead(409,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{code:'reader_map_focus_mismatch',message:'PRIVATE FOCUS TEXT'}}));}
    else{res.writeHead(200,{'Content-Type':'application/json'});res.end('{"data":{"agents":[],"defaultAgentId":null}}');}
  });
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const url='http://127.0.0.1:'+(server.address() as AddressInfo).port;
  try{
    await assert.rejects(createBridgeClient({bridgeUrl:url},W).mapAgents());await assert.rejects(createBridgeClient({bridgeUrl:url,capabilityToken:token},'invalid').mapAgents());
    assert.equal(calls,0);const c=createBridgeClient({bridgeUrl:url,capabilityToken:token},W);
    assert.deepEqual(await c.mapAgents(),{data:{agents:[],defaultAgentId:null}});
    assert.ok(catalogAccept.includes('application/vnd.hermes-workbench.reader-generation+json'));
    assert.match(catalogAccept,/application\/vnd\.hermes-workbench\.reader-model-api\+json/);
    const b={operationId:crypto.randomUUID(),sourceId:W,sourceDigest:'a'.repeat(64),agentId:'fixture',agentIdentity:'b'.repeat(64)};
    await c.startMapRun({...b,sourceTitle:'合成',text:'合成'});await c.inspectMapRun(b);
    assert.deepEqual(seen,['GET /reader/map-agents','POST /reader/map-runs','POST /reader/map-runs/inspect']);
    mode='big';await assert.rejects(c.mapAgents(),/大小|上限/);await assert.rejects(c.inspectMapRun(b),/大小|上限/);
    mode='error';await assert.rejects(c.mapAgents(),e=>e instanceof Error&&!e.message.includes('PRIVATE')&&e.message.includes('Agent'));
    mode='focus';await assert.rejects(c.inspectMapRun({...b,qualityVersion:2,focusDigest:'c'.repeat(64)}),
      e=>e instanceof Error&&!e.message.includes('PRIVATE')&&/关注|重点/.test(e.message));
  }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
