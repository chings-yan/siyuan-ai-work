import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {ReaderNotesGuide} from '../src/reader/notes-guide.ts';
import type {GuideSnapshot} from '../src/reader/document-analysis-service.ts';

const snapshot=():GuideSnapshot=>({complete:false,readyBatches:1,totalBatches:2,chapters:[
 {id:'c1',unit:1,title:'第一部分 › 第1章',ready:true,questions:[{id:'q1',question:'为什么要间隔练习？',answer:'间隔让读者多次主动回忆。',support:[{id:'P1',quote:'合成原文：每天主动回忆。'}]}]},
 {id:'c2',unit:2,title:'第2章',ready:false,questions:[]},
 {id:'c3',unit:3,title:'第3章',ready:true,questions:[{id:'q3',question:'怎样检查理解？',answer:'用自己的话解释。',support:[{id:'P3',quote:'合成原文：尝试独立解释。'}]}]},
]});
function fixture(){const dom=new JSDOM('<section><div id="guide"></div><textarea>我的已有笔记</textarea></section>'),host=dom.window.document.getElementById('guide')!,opens:unknown[]=[],refreshes:unknown[]=[];
 const guide=new ReaderNotesGuide({host,open:(...args)=>opens.push(args),refresh:()=>{refreshes.push(1);}});
 const q=<T extends HTMLElement=HTMLElement>(name:string)=>host.querySelector<T>('[data-notes-guide-'+name+']')!;
 return {dom,host,guide,opens,refreshes,q,dispose:()=>{guide.dispose();dom.window.close();}};
}
test('notes guide reuses prepared chapter questions, keeps answers folded and never edits the native note',()=>{
 const h=fixture();try{h.guide.update(snapshot(),'第1章');assert.match(h.q('question').textContent!,/为什么要间隔练习/);
  assert.equal(h.q<HTMLDetailsElement>('answer').open,false);assert.match(h.q('answer').textContent!,/间隔让读者/);
  assert.match(h.q('answer').textContent!,/每天主动回忆/);
  h.q<HTMLButtonElement>('review').click();assert.deepEqual(h.opens,[[true,'c1']]);
  assert.equal(h.dom.window.document.querySelector('textarea')!.value,'我的已有笔记');assert.equal(h.refreshes.length,0);
 }finally{h.dispose();}
});
test('chapter following never substitutes another chapter for one still preparing; manual choice survives progress refresh',()=>{
 const h=fixture();try{h.guide.update(snapshot(),'第1章');h.guide.follow('第2章');
  assert.equal(h.q('question'),null);assert.match(h.q('status').textContent!,/本章.*准备/);assert.ok(h.q<HTMLButtonElement>('review').disabled);
  h.q<HTMLSelectElement>('chapter').value='c3';h.q<HTMLSelectElement>('chapter').dispatchEvent(new h.dom.window.Event('change'));
  h.guide.update(snapshot(),'第2章');assert.match(h.q('question').textContent!,/检查理解/);
  h.guide.follow('第1章');assert.match(h.q('question').textContent!,/间隔练习/);
 }finally{h.dispose();}
});
test('a missing or ambiguous current chapter has no guessed guidance; source changes clear old content',()=>{
 const h=fixture();try{const s=snapshot();s.chapters.push({...s.chapters[0],id:'duplicate',title:'第二部分 › 第1章'});
  h.guide.update(s,'第1章');assert.equal(h.q('question'),null);assert.match(h.q('status').textContent!,/选择.*章节/);
  h.guide.follow('不存在');assert.equal(h.q('question'),null);
  h.guide.clear('原文已更改，请刷新核对。');assert.equal(h.q('question'),null);assert.equal(h.q<HTMLSelectElement>('chapter').options.length,1);
  h.q<HTMLButtonElement>('refresh').click();assert.equal(h.refreshes.length,1);assert.equal(h.opens.length,0);
 }finally{h.dispose();}
});
test('notes guide bounds the visible questions, escapes model text and keeps its collapsed state',()=>{
 const h=fixture();try{const s=snapshot();s.chapters[0].questions=Array.from({length:10},(_,i)=>({id:'q'+i,question:'<img src=x onerror=alert(1)> '+i,answer:'<script>x</script>',support:[]}));
  h.guide.update(s);assert.equal(h.host.querySelectorAll('[data-notes-guide-question]').length,3);assert.equal(h.host.querySelector('img,script'),null);
  h.q<HTMLDetailsElement>('panel').open=false;h.guide.update(s);assert.equal(h.q<HTMLDetailsElement>('panel').open,false);
  assert.match(h.q('status').textContent!,/3.*10/);
 }finally{h.dispose();}
});
test('guide note entry is explicit, uses the selected ready chapter and does not generate another AI request',()=>{
 const dom=new JSDOM('<main></main>'),host=dom.window.document.querySelector('main')!,calls:string[]=[];
 const guide=new ReaderNotesGuide({host,open:()=>{},refresh:()=>{},writeNote:id=>calls.push(id)});
 try{const write=host.querySelector<HTMLButtonElement>('[data-notes-guide-write]')!;
  assert.ok(write.disabled);guide.update(snapshot(),'第1章');write.click();assert.deepEqual(calls,['c1']);
  guide.follow('第2章');assert.ok(write.disabled);write.click();assert.deepEqual(calls,['c1']);
 }finally{guide.dispose();dom.window.close();}
});
