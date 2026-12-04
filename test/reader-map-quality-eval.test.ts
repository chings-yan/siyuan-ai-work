import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluate} from '../scripts/reader-map-eval.ts';
test('evaluation prompts use actual production contracts without exposing gold criteria',async()=>{
 const a=await evaluate('prompts','v1','samples'),b=await evaluate('prompts','v2','samples');
 assert.equal(a.length,6);assert.deepEqual(a.map(c=>c.id),b.map(c=>c.id));
 for(const item of b){
   assert.ok('prompt' in item);const input=JSON.parse(item.prompt.split('\n').at(-1)!);
   assert.deepEqual(Object.keys(input),item.id==='archive'?['title','focus','passages']:['title','passages']);
   assert.ok(input.passages[0].id);
   assert.doesNotMatch(item.prompt,/criticalError|"criteria"/);
 }
 await assert.rejects(evaluate('prompts','v2','invalid'));
});
