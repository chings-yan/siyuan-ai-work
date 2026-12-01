import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {ReaderAiPanel} from '../src/reader/ai-panel.ts';
import {fixture,W,S,T} from './helpers/reader-ai-fixture.ts';

async function waitFor(fn:()=>boolean){
 for(let n=0;n<200;n++){if(fn())return;await new Promise(r=>setTimeout(r,4));}
 assert.ok(fn());
}
test('present the confirmed answer only for its material, with a preview and fresh identity check',async()=>{
 const f=await fixture(),chat=await f.ai.create(W,'serve-local');
 await f.ai.draft(W,chat.id,'问题');await f.ai.send(W,chat.id,S,'document');
 const dom=new JSDOM('<main></main>'),root=dom.window.document.querySelector('main')!;
 let source=S,shown:any,check:(()=>Promise<void>)|undefined;
 const panel=new ReaderAiPanel({element:root,workId:W,service:f.ai,source:()=>({id:source,title:'资料'}),
  adoptAnswer:async(answer,verify)=>{shown=answer;check=verify;}});
 try{
  await waitFor(()=>!!root.querySelector('[data-reader-ai-adopt]'));
  (root.querySelector('[data-reader-ai-adopt]') as HTMLButtonElement).click();
  await waitFor(()=>!!check);
  assert.equal(shown.content,'合成回答');assert.equal(shown.messageId,'2');
  await check!();source=T;await assert.rejects(check!(),/切换|变化/);
 }finally{panel.dispose();f.ai.dispose();dom.window.close();}
});
