import type {TestContext} from 'node:test';
import {TodoAssistant} from '../../src/todos/assistant.ts';

// Keep provider, identity, token, name and model constant across reloads.
export function billingFixture(t:TestContext,documentRootId:string){
  const config={bridgeUrl:'http://127.0.0.1:8782',capabilityToken:'synthetic-local-billing-test',documentRootId};
  const api={kind:'api',id:'fixture',label:'模拟连接',model:'example',identity:'f'.repeat(64)};
  const state={billing:'plan',catalogs:0,requests:[] as string[],answer:'[["新的标签"]]'};
  t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL)=>{
    const url=new URL(String(input));
    if(url.pathname==='/model-chat/catalog'){
      if(url.search==='?kind=codex')return Response.json({data:{choices:[]}});
      state.catalogs++;
      return Response.json({data:{choices:[api],billing:{[api.identity]:state.billing}}});
    }
    state.requests.push(url.pathname);
    if(url.pathname==='/model-chat/image-capability')return Response.json({data:{vision:'yes',identity:api.identity}});
    return Response.json({data:{text:state.answer}});
  });
  return {state,assistant:()=>new TodoAssistant(()=>config)};
}
