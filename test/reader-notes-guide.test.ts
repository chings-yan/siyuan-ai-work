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
test('the knowledge tree projects prepared ideas safely, keeps note links tied to the reading position and writes only explicitly',()=>{
 const dom=new JSDOM('<main></main>'),host=dom.window.document.querySelector('main')!,calls:string[]=[];
 const context={currentId:'h1',sourceReady:true,noteReady:true,pdf:false,title:'合成文章',headings:[{id:'h1',text:'第1章',level:1,parentId:null}],notes:[{id:'n1',text:'笔记',sourceHeadingId:'h1'}]};
 const guide=new ReaderNotesGuide({host,knowledge:{context:()=>context,navigate:(side,id,source)=>calls.push([side,id,source].join('/'))},open:()=>calls.push('open'),refresh:()=>calls.push('refresh'),writeNote:id=>calls.push(id)});
 const q=(name:string)=>host.querySelector<HTMLElement>('[data-'+name+']')!;
 try{
  const s=snapshot();
  s.chapters[0].questions[0].answer='概念｜<img src=x>\n论证｜合成证据\n边界｜限于原文';
  guide.update(s,'第1章');
  const outline=q('knowledge-outline');assert.equal(outline.querySelector('img'),null);
  assert.deepEqual(Array.from(outline.querySelectorAll('small'),e=>e.textContent),['概念','论证','边界','依据']);
  assert.equal(q('notes-guide-question'),null);
  assert.equal(outline.querySelector('details'),null,'the outline is a concept tree, not a second question and answer screen');
  assert.doesNotMatch(outline.textContent!,/展开分支核对/);
  assert.equal(host.querySelectorAll('option').length,1);
  q('notes-fold').click();assert.equal(q('notes-fold').getAttribute('aria-expanded'),'false');
  q('notes-tree').click();assert.equal(q('notes-fold').getAttribute('aria-expanded'),'true');
  assert.deepEqual(calls,[]);q('knowledge-note').click();assert.deepEqual(calls,['notes/n1/h1']);
  q('notes-questions').click();assert.ok(q('notes-guide-question'));const select=q('notes-guide-chapter') as HTMLSelectElement;
  select.value='c3';select.dispatchEvent(new dom.window.Event('change'));q('notes-tree').click();
  assert.match(outline.textContent!,/检查理解/);assert.equal(q('knowledge-note'),null);
  guide.clear('请刷新');assert.equal(q('knowledge-branch'),null);assert.equal(q('notes-guide-status').hidden,false);
  q('notes-questions').click();assert.equal(select.options.length,1);assert.equal(q('notes-guide-status').textContent,'请刷新');
  context.pdf=true;context.title='合成 PDF';q('notes-tree').click();
  assert.match(outline.textContent!,/页码/);assert.equal(q('knowledge-note'),null);assert.equal(q('knowledge-heading'),null);
  assert.deepEqual(calls,['notes/n1/h1']);
 }finally{guide.dispose();dom.window.close();}
});

test('front matter has actionable local guidance and a real next heading, without inventing AI questions',()=>{
 const dom=new JSDOM('<main></main>'),host=dom.window.document.querySelector('main')!,calls:string[]=[];
 const context={currentId:'h1',sourceReady:true,noteReady:true,pdf:false,title:'样书',headings:['1. 书前资料','2. 序言','3. 正文'].map((text,i)=>({id:'h'+(i+1),text,level:1,parentId:null})),notes:[]};
 const guide=new ReaderNotesGuide({host,knowledge:{context:()=>context,navigate:(_,id)=>calls.push(id)},open:()=>calls.push('open'),refresh:()=>calls.push('read')});
 try{
  const q=(key:string)=>host.querySelector<HTMLButtonElement>('[data-'+key+']')!;
  assert.match(q('knowledge-outline').textContent!,/书名和目录/);
  assert.equal(q('knowledge-next').dataset.knowledgeNext,'h2');assert.deepEqual(calls,[]);
  q('knowledge-next').click();assert.deepEqual(calls,['h2']);
  const s=snapshot();s.chapters[0].title='1. 书前资料';s.chapters[0].questions=[];s.chapters[2].title='3. 正文';
  guide.update(s,'1. 书前资料');assert.equal(q('knowledge-branch'),null);
  assert.match(q('knowledge-outline').textContent!,/怎样检查理解/);
  q('notes-questions').click();assert.match(host.textContent!,/读前.*读中.*读后/);
  assert.equal(q('notes-guide-question'),null);
  host.querySelector<HTMLButtonElement>('.reader-reading-prompt button')!.click();
  assert.match(q('notes-guide-question').textContent!,/怎样检查理解/);
  q('notes-guide-answer').click();q('notes-guide-answer').setAttribute('open','');
  guide.update(structuredClone(s),'1. 书前资料');assert.ok(q('notes-guide-answer').hasAttribute('open'));
  assert.deepEqual(calls,['h2']);
 }finally{guide.dispose();dom.window.close();}
});

test('one guide shows all explanations in place, no detail screen or quiz on empty chapters',()=>{
 const dom=new JSDOM('<main></main>'),host=dom.window.document.querySelector('main')!,opened:unknown[]=[];
 const guide=new ReaderNotesGuide({host,open:(quiz,id)=>opened.push([quiz,id]),refresh:()=>{},prepare:async()=>{},
   knowledge:{context:()=>({currentId:null,headings:[],notes:[],sourceReady:true,noteReady:true,title:'书',pdf:false}),navigate:()=>{}}});
 try{
  const g=snapshot();g.chapters[0].title='书前资料';g.chapters[0].questions=[];
  g.chapters[2].questions=Array.from({length:5},(_,i)=>({...g.chapters[2].questions[0],id:'q'+i,question:'问题'+i}));
  guide.update(g,'书前资料');
  const quiz=host.querySelector<HTMLButtonElement>('[data-notes-guide-review]')!;
  assert.ok(quiz.hidden);assert.equal(host.querySelector('[data-notes-guide-detail]'),null);
  host.querySelector<HTMLButtonElement>('[data-notes-questions]')!.click();
  host.querySelector<HTMLButtonElement>('.reader-reading-prompt button')!.click();
  const item=host.querySelector<HTMLDetailsElement>('[data-notes-guide-answer]')!;
  assert.match(item.querySelector('summary')!.textContent!,/问题0/);
  item.querySelector('summary')!.click();assert.ok(item.open);
  host.querySelector<HTMLButtonElement>('[data-notes-guide-more]')!.click();
  assert.equal(host.querySelectorAll('[data-notes-guide-question]').length,5);
  assert.ok(host.querySelector<HTMLDetailsElement>('[data-notes-guide-answer]')!.open);
  assert.equal(host.querySelector<HTMLButtonElement>('[data-notes-guide-refresh]')!.hidden,true,'no manual check in routine reading');
  guide.progress({state:'running',startedAt:10} as any);
  assert.equal(host.querySelector('[data-notes-guide-feedback]')!.textContent,'');
  assert.match(host.querySelector('[data-notes-guide-progress]')!.textContent!,/准备中/);
  assert.deepEqual(opened,[]);quiz.click();assert.deepEqual(opened,[[true,'c3']]);
 }finally{guide.dispose();dom.window.close();}
});

test('background chapter arrivals leave the focused question, its answer, and the current page intact',()=>{
 const dom=new JSDOM('<main></main>'),host=dom.window.document.querySelector('main')!;
 const guide=new ReaderNotesGuide({host,open:()=>{},refresh:()=>{},prepare:async()=>{},
   knowledge:{context:()=>({currentId:null,headings:[],notes:[],sourceReady:true,noteReady:true,title:'书',pdf:false}),navigate:()=>{}}});
 try{
  const g={...snapshot(),jobId:'job'};
  guide.update(g,'第1章');
  host.querySelector<HTMLButtonElement>('[data-notes-questions]')!.click();
  const question=host.querySelector<HTMLElement>('[data-notes-guide-question]')!;
  question.click();question.focus();
  const next=structuredClone(g);next.chapters[1].ready=true;guide.update(next,'第1章');
  assert.equal(question.isConnected,true);assert.equal(dom.window.document.activeElement,question);
  assert.equal(question.parentElement!.hasAttribute('open'),true);
  next.chapters[0].questions[0].answer='新版本';
  guide.update({...structuredClone(next),jobId:'new-job'},'第1章');
  assert.equal(host.querySelector('details[data-notes-guide-answer]')!.hasAttribute('open'),false);
 }finally{guide.dispose();dom.window.close();}
});

test('PDF journey steps through actual prepared page ranges and tracks explicit PDF jumps, never article IDs',()=>{
 const dom=new JSDOM('<main></main>'),host=dom.window.document.querySelector('main')!,jumps:number[]=[];
 const context={currentId:'h1',sourceReady:true,noteReady:true,pdf:true,title:'样书',headings:[],notes:[],page:9};
 const guide=new ReaderNotesGuide({host,knowledge:{context:()=>context,navigate:()=>assert.fail(),navigatePage:page=>{jumps.push(page);context.page=page;}},open:()=>{},refresh:()=>{}});
 try{
  const s=snapshot();
  s.chapters.forEach((c,i)=>{c.unit=[1,7,18][i];c.title='PDF 第 '+c.unit+'–'+[6,17,22][i]+' 页';});
  const q=(s:string)=>host.querySelector<HTMLButtonElement>(s)!;
  guide.update(s);
  assert.equal((q('[data-notes-guide-chapter]') as unknown as HTMLSelectElement).value,'c2');
  q('[data-reading-range=next]').click();
  assert.deepEqual(jumps,[18]);assert.ok(q('[data-reading-range=next]').disabled);
  assert.match(q('[data-knowledge-outline]').textContent!,/检查理解/);
  q('[data-reading-range=previous]').click();assert.deepEqual(jumps,[18,7]);
  context.page=4;guide.followPage(4);assert.ok(q('[data-reading-range=previous]').disabled);
  q('[data-reading-pin=guide]').click();context.page=19;guide.followPage(19);
  assert.match(q('[data-knowledge-outline]').textContent!,/间隔练习/);
  q('[data-reading-pin=guide]').click();assert.match(q('[data-knowledge-outline]').textContent!,/检查理解/);
 }finally{guide.dispose();dom.window.close();}
});

test('regeneration is explicit and scoped in the same guide; cancel, Escape and changing views are free',async()=>{
 const dom=new JSDOM('<main></main>'),host=dom.window.document.querySelector('main')!,calls:any[]=[];
 const g=new ReaderNotesGuide({host,open(){},refresh(){},prepare:async(...args)=>{calls.push(args);},
  knowledge:{context:()=>({currentId:null,sourceReady:true,noteReady:true,pdf:false,title:'测试',headings:[],notes:[]}),navigate(){}}});
 const q=(name:string)=>host.querySelector<HTMLButtonElement>('[data-guide-'+name+']')!;
 try{
  const data=snapshot();data.jobId='base';
  g.update(data,'第1章');assert.ok(q('regenerate').hidden);
  data.complete=true;data.readyBatches=2;for(const c of data.chapters)c.ready=true;
  g.update(data,'第1章');assert.equal(q('regenerate').hidden,false);
  q('regenerate').click();
  assert.equal(q('scope=unit').getAttribute('aria-pressed'),'true');
  assert.match(q('target').textContent!,/第1章/);
  q('scope=all').click();
  assert.match(q('target').textContent!,/2 批/);
  q('cancel').click();assert.equal(q('confirm'),null);
  g.showQuestions();q('regenerate').click();
  q('revision').dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(q('revision'),null);assert.equal(calls.length,0);
  q('regenerate').click();q('confirm').click();await Promise.resolve();
  assert.deepEqual(calls,[['c1','base',{kind:'regenerate',current:'base',unit:1}]]);
  g.progress({state:'running',guideChange:'regenerate',startedAt:1,progress:{phase:'section',completed:0,total:1,active:1,cached:false,model:'test'}});
  assert.ok(q('regenerate').hidden);assert.match(host.querySelector('[data-notes-guide-progress]')!.textContent!,/重新生成中.*0\/1/);
  assert.match(host.querySelector('[data-notes-guide-question]')!.textContent!,/间隔练习/);
  g.progress({state:'complete',guideChange:'regenerate',startedAt:1});
  const next=structuredClone(data);
  next.chapters[0].id='new';next.chapters[0].questions[0].question='新版问题？';
  next.revisions={current:'new',versions:[{id:'base',unit:null},{id:'new',unit:1}],pending:null};
  g.update(next,'第1章');assert.equal(host.querySelector('[data-notes-guide-question]')!.textContent,'新版问题？');
  q('regenerate').click();
  const history=q('revision').querySelector('select')!;history.value='base';history.dispatchEvent(new dom.window.Event('change'));
  assert.ok(q('confirm').disabled);q('restore').click();await Promise.resolve();
  assert.deepEqual(calls[1][2],{kind:'restore',current:'new',id:'base'});
  q('regenerate').click();q('scope=all').click();q('confirm').click();await Promise.resolve();
  assert.deepEqual(calls[2][2],{kind:'regenerate',current:'new',unit:null});
  q('regenerate').click();g.clear('原文已变化');assert.equal(q('confirm'),null);assert.ok(q('regenerate').hidden);
 }finally{g.dispose();dom.window.close();}
});
test('unfinished revision stays on its original page range even after navigation and discard needs confirmation',async()=>{
 const dom=new JSDOM('<main></main>'),host=dom.window.document.querySelector('main')!,calls:any[]=[];
 const g=new ReaderNotesGuide({host,open(){},refresh(){},prepare:async(...args)=>{calls.push(args);},
  knowledge:{context:()=>({currentId:null,page:2,sourceReady:true,noteReady:true,pdf:true,title:'示例',headings:[],notes:[]}),navigate(){}}});
 const q=(name:string)=>host.querySelector<HTMLButtonElement>('[data-guide-'+name+']')!;
 try{
  const data=snapshot();data.jobId='base';data.complete=true;
  data.chapters[2].title='PDF 第 3–8 页';
  data.revisions={current:'base',versions:[{id:'base',unit:null}],pending:{id:'run',unit:3}};
  g.update(data);q('regenerate').click();
  assert.equal(q('target').textContent,'PDF 第 3–8 页');
  q('discard').click();q('cancel').click();assert.equal(calls.length,0);
  q('regenerate').click();q('confirm').click();await Promise.resolve();
  assert.deepEqual(calls[0][2],{kind:'resume',current:'base',id:'run'});
  q('regenerate').click();q('discard').click();q('confirm').click();
  assert.deepEqual(calls[1][2],{kind:'discard',current:'base',id:'run'});
 }finally{g.dispose();dom.window.close();}
});

test('independent guide browses the outline, menus and arrows without moving the book, and relinks to its real position',()=>{
 const dom=new JSDOM('<main></main>'),host=dom.window.document.querySelector('main')!,moves:string[]=[];
 const context={currentId:'h1',sourceReady:true,noteReady:true,pdf:false,title:'读本',headings:['书前资料','第2章','第3章'].map((text,i)=>({id:'h'+(i+1),text,level:1,parentId:null})),notes:[]};
 const guide=new ReaderNotesGuide({host,knowledge:{context:()=>context,navigate:(_,id)=>moves.push(id)},open(){},refresh(){}});
 const q=(key:string)=>host.querySelector<HTMLButtonElement>('[data-'+key+']')!;
 try{
  q('reading-pin=guide').click();
  q('knowledge-next').click();
  assert.equal(q('knowledge-heading=h2').getAttribute('aria-current'),'true');
  q('knowledge-heading=h3').click();
  const s=snapshot();s.chapters[0].title='书前资料';
  guide.update(s,'书前资料');
  assert.match(q('knowledge-outline').textContent!,/检查理解/);
  q('reading-range=previous').click();
  const select=host.querySelector<HTMLSelectElement>('[data-notes-guide-chapter]')!;
  assert.equal(select.value,'c2');
  q('notes-questions').click();select.value='c3';select.dispatchEvent(new dom.window.Event('change'));
  context.currentId='h2';guide.follow('第2章');guide.update(structuredClone(s),'第2章');
  assert.equal(select.value,'c3');assert.deepEqual(moves,[]);
  q('notes-guide-locate').click();assert.deepEqual(moves,['h3']);
  q('reading-pin=guide').click();assert.equal(select.value,'c2');assert.deepEqual(moves,['h3']);
  q('reading-range=next').click();assert.deepEqual(moves,['h3','h3']);
 }finally{guide.dispose();dom.window.close();}
});

test('independent PDF range changes wait for explicit location, including after a progress refresh',()=>{
 const dom=new JSDOM('<main></main>'),host=dom.window.document.querySelector('main')!,jumps:number[]=[];
 const context={currentId:null,sourceReady:true,noteReady:true,pdf:true,page:1,title:'手册',headings:[],notes:[]};
 const guide=new ReaderNotesGuide({host,knowledge:{context:()=>context,navigate(){},navigatePage:p=>jumps.push(p)},open(){},refresh(){}});
 const q=(key:string)=>host.querySelector<HTMLButtonElement>('[data-'+key+']')!;
 try{
  const s=snapshot();s.chapters.forEach((c,i)=>{c.unit=i*10+1;c.title='PDF 第 '+c.unit+'–'+(c.unit+9)+' 页';});
  guide.update(s);q('reading-pin=guide').click();q('reading-range=next').click();
  const select=host.querySelector<HTMLSelectElement>('[data-notes-guide-chapter]')!;
  select.value='c3';select.dispatchEvent(new dom.window.Event('change'));
  context.page=14;guide.followPage(14);guide.update(structuredClone(s));
  assert.equal(select.value,'c3');assert.deepEqual(jumps,[]);
  q('notes-guide-locate').click();assert.deepEqual(jumps,[21]);
  q('reading-pin=guide').click();assert.equal(select.value,'c2');assert.deepEqual(jumps,[21]);
 }finally{guide.dispose();dom.window.close();}
});
