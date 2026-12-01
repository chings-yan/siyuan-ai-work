import test from 'node:test';
import assert from 'node:assert/strict';
import {readQualityTree,MapQualityError,summarizeMapRoles} from '../src/reader/map-quality.ts';
import {validateWorkMapPreview} from '../src/reader/work-map-types.ts';
const sourceId='20261120000000-source1',digest='a'.repeat(64);
const source='# 试点\n\n三家门店的退货率从 8% 降到 6%。同期还有促销。无对照组，无法归因。\n\n# 边界\n报告要求再观察四周。';
const node=(role:string,text:string,fields:Record<string,unknown>={})=>({role,text,children:[],...fields});
const claim=node('claim','退货率下降',{passage:'P1',quote:'退货率从 8% 降到 6%'});
const caveat=node('caveat','不能排除促销的作用',{passage:'P1',quote:'无对照组，无法归因'});
const tree=(nodes:unknown[])=>node('topic','门店试点',{children:nodes});
const read=(root:unknown,text=source)=>readQualityTree(JSON.stringify({version:2,title:'试点报告',root}),sourceId,digest,text,'阅读重点');
test('source assertions are grounded in the selected passage, inference stays inference, and uncovered sections are visible',()=>{
 const map=read(tree([claim,caveat,node('inference','促销可能影响这次观察',{passage:'P1',quote:'同期还有促销'})]));
 assert.equal(map.quality.sectionCount,2);assert.equal(map.quality.citedSectionCount,1);assert.deepEqual(map.quality.uncitedSections,['边界']);
 const [ref]=map.tree.children[0].sourceRefs;assert.equal(ref.passage!.id,'P1');assert.match(ref.passage!.context,/无对照组/);
 assert.equal(ref.passage!.context.slice(ref.passage!.quoteOffset,ref.passage!.quoteOffset+ref.quote!.length),ref.quote);
 assert.deepEqual(summarizeMapRoles(map.tree),{topic:1,claim:1,caveat:1,inference:1});
});
test('a bad quote, invalid passage, unlocated claim, empty topic, all-inference output or copied source-ID fails with safe diagnostics',()=>{
 for(const root of [tree([node('claim','猜测')]),tree([node('claim','伪造',{quote:'不存在',passage:'P1'})]),tree([{...claim,passage:'P2'}]),
   tree([node('inference','猜测')]),tree([]),tree([claim,claim]),tree([{...claim,role:'tool'}]),tree([{...claim,href:'file:///private'}])])
  assert.throws(()=>read(root),e=>e instanceof MapQualityError&&!e.message.includes('/private'));
});
test('repeated quotes require an unambiguous passage; one supported statement suffices for a short note',()=>{
 const s='相同句。\n\n相同句。';const valid=read(node('claim','相同句',{passage:'P2',quote:'相同句'}),s);
 assert.equal(valid.quality.sectionCount,0);assert.equal(valid.tree.sourceRefs[0].passage?.id,'P2');
 assert.throws(()=>read(node('claim','相同句',{quote:'相同句'}),s),MapQualityError);
});
test('numeric wording and causal overstatement receive review prompts, without vetoing interpretation or an actual controlled result',()=>{
 const a=read(tree([node('claim','提醒导致退货率下降 50%',{passage:'P1',quote:'退货率从 8% 降到 6%'})]));
 assert.deepEqual(new Set(a.tree.children[0].reviewHints),new Set(['numbers','causality']));
 const b=read(node('claim','随机试验显示高对比标签提高正确率至 90%',{passage:'P1',quote:'高对比标签提高正确率至 90%'}),'随机试验显示高对比标签提高正确率至 90%。');
 assert.equal(b.tree.reviewHints?.length??0,0);
});
test('native readback validates evidence offset, review metadata and derived coverage while older maps remain readable',()=>{
 const raw=read(tree([claim,caveat]));const p={...raw,operationId:'12345678-0000-4000-8000-000000000001',workId:'20261120000000-work001',workspaceId:'20261120000000-reader1',sourceDocumentId:sourceId,sourceTitle:'试点',sourceSnapshotDigest:digest,agentIdentity:digest,generatedBy:{agent:{connectionId:'hermes-a2a-local',agentId:'source',profile:'reading',installId:null},originChatId:'ctx',runId:'task',generatedAt:'2026-11-20T00:00:00Z'}};
 assert.deepEqual(validateWorkMapPreview(p),p);
 for(const mutate of [(x:typeof p)=>{x.tree.children[0].sourceRefs[0].passage!.quoteOffset+=1;},(x:typeof p)=>{x.quality.citedSectionCount=2;},(x:typeof p)=>{x.tree.children[0].readingRole='topic';}]){
  const bad=structuredClone(p);mutate(bad);assert.throws(()=>validateWorkMapPreview(bad));
 }
});
test('short unspecific evidence prompts a review; a one-word source can still support a one-word claim',()=>{
 const p=read(node('claim','The grant will fund the whole town',{passage:'P1',quote:'O'}),'Only the town hall requested a grant.');
 assert.ok(p.tree.reviewHints?.includes('thin-evidence'));
 const short=read(node('claim','是',{passage:'P1',quote:'是'}),'是');assert.equal(short.tree.reviewHints,undefined);
});
test('context clipping preserves exact offset and only includes displayable original text',()=>{
 const map=read(node('claim','The trial ended',{passage:'P1',quote:'The trial ended'}),'# End\u0085 of test\nBefore\fThe trial ended.\fNext page.');
 const ref=map.tree.sourceRefs[0];assert.equal(ref.passage?.context,'The trial ended.');assert.equal(ref.passage?.quoteOffset,0);assert.equal(ref.passage?.section,'End  of test');
});
test('a received result that expands beyond native map storage is rejected before becoming a saveable preview',()=>{
 const q='时点'+'翠'.repeat(45),text='# '+'地'.repeat(200)+'\n'+'森'.repeat(140)+q+'。'+'林'.repeat(180);
 const root=tree(Array.from({length:499},(_,i)=>node('claim',i+'观察',{quote:q,passage:'P1'})));
 assert.throws(()=>read(root,text),MapQualityError);
});
