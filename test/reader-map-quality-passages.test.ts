import test from 'node:test';
import assert from 'node:assert/strict';
import {mapPassages} from '../scripts/reader-map-passages.mjs';

test('source passages have reversible offsets, stable section identity, and respect fenced code',()=>{
 const text='开场\r\n\r\n# 设备\r\n\r\n运行。\r\n\r\n```txt\r\n# 示例\r\n```\r\n\r\n## 例外\r\n故障时停机。\r\n\r\n# 设备\r\n另一批记录。';
 const p=mapPassages(text);assert.deepEqual(p.map(x=>x.id),p.map((_,i)=>'P'+(i+1)));
 assert.ok(p.every(x=>text.slice(x.start,x.start+x.text.length)===x.text));
 assert.equal(p[0].sectionIndex,0);assert.equal(p.find(x=>x.text.includes('# 示例'))!.section,'设备');
 assert.equal(new Set(p.filter(x=>x.section==='设备').map(x=>x.sectionIndex)).size,2);
 assert.match(p.find(x=>x.text.includes('故障时'))!.section,/设备.*例外/);
});
test('fragmented and long sources keep their visible text and surrogate pairs within a bounded prompt',()=>{
 for(const text of [('a\n\n').repeat(15000),'👩'.repeat(19900),'a'.repeat(60000)]){
  const p=mapPassages(text);assert.ok(p.length<=400);assert.ok(p.every(x=>!/[\uD800-\uDBFF]$|^[\uDC00-\uDFFF]/u.test(x.text)));
  assert.equal(p.map(x=>x.text).join('').replace(/\s/g,''),text.replace(/\s/g,''));
 }
});
test('consecutive headings keep separate section addresses, including heading-only statements',()=>{
 const p=mapPassages('# First trial stopped\n\n# Later trial succeeded\nObservations from the later trial.');
 assert.deepEqual(p.map(x=>x.section),['First trial stopped','Later trial succeeded']);assert.ok(!p[1].text.includes('stopped'));
});
