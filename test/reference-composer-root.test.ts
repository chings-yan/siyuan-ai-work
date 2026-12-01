import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture, D, tick} from './shared-ui-fixture.ts';

const B='20261008120002-ccccccc', C='20261008120003-ddddddd';
const gate=()=>{let release!:(v?:unknown)=>void;const promise=new Promise(r=>release=r);return {promise,release};};
async function setup(){
 const f=await fixture();const editor=f.doc.querySelector<HTMLElement>('#editor')!;
 editor.className='protyle protyle--active';editor.innerHTML='<input class="protyle-title__input" value="虚构文档"><div class="protyle-wysiwyg"><div data-node-id="'+B+'"><div contenteditable="true">第一段选区 第二段选区</div></div><div data-node-id="'+C+'"><div contenteditable="true">第三段选区</div></div></div>';
 const second=f.doc.createElement('div');f.doc.body.append(second);f.p.render(second);await tick();
 const mirror=second.querySelector<HTMLTextAreaElement>('textarea')!;let pending:ReturnType<typeof gate>|undefined,fail=false,events=0;
 f.input.addEventListener('input',()=>events++);
 f.p.api=async(path:string)=>{assert.equal(path,'/api/block/getBlockKramdown');await pending?.promise;if(fail)throw Error('synthetic read failure');return {kramdown:'完整原文\n第一段选区 第二段选区 第三段选区'};};
 const write=(value:string,start=value.length,end=start)=>{f.input.value=value;f.input.setSelectionRange(start,end);f.input.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));};
 const select=(start=0,end=5,block=B)=>{const content=editor.querySelector<HTMLElement>('[data-node-id="'+block+'"] [contenteditable]')!;content.focus();const range=f.doc.createRange();range.setStart(content.firstChild!,start);range.setEnd(content.firstChild!,end);const selection=f.dom.window.getSelection()!;selection.removeAllRanges();selection.addRange(range);};
 const click=async()=>{f.root.querySelector<HTMLButtonElement>('[data-action="add-reference"]')!.click();await tick();};
 return {...f,editor,mirror,second,write,select,click,get events(){return events;},defer(){pending=gate();return pending;},failRead(){fail=true;}};
}

test('actual capture preserves exact 43 character quote above an unchanged textarea draft',async()=>{
 const f=await setup();try{const quote='这是一段用于引用捕获验证的虚构资料，精确保留原文与来源，不得复制到消息输入区里面去的。';assert.equal(quote.length,43);f.editor.querySelector<HTMLElement>('[contenteditable]')!.textContent=quote;f.write('保留原稿内容',2,4);f.select(0,quote.length);const events=f.events;await f.click();assert.equal(f.input.value,'保留原稿内容');assert.equal(f.p.activeDraft.text,f.input.value);assert.equal(f.mirror.value,f.input.value);assert.equal(f.events,events);assert.notEqual(f.doc.activeElement,f.input);assert.equal(f.input.selectionStart,2);assert.equal(f.input.selectionEnd,4);assert.equal(f.p.references.list()[0].selectedText,quote);assert.equal(f.root.querySelector('pre code')!.textContent,quote);assert.equal(f.p.references.list()[0].documentRootId,f.p.currentDocumentId());assert.equal(f.p.references.list()[0].capturedBlockKramdown,'完整原文\n第一段选区 第二段选区 第三段选区');}finally{f.close();}
});
test('actual capture adds same-block and other-block selections without editing and deduplicates exact repeats',async()=>{
 const f=await setup();try{f.write('问题：');for(const [start,end,block] of [[0,5,B],[6,11,B],[0,5,C],[0,5,B]] as const){f.select(start,end,block);await f.click();}assert.equal(f.input.value,'问题：');assert.equal(f.p.references.list().length,3);assert.equal(f.p.activeDraft.text,f.input.value);assert.equal(f.mirror.value,f.input.value);}finally{f.close();}
});
for(const action of ['Enter','Tab','mouse'])test('actual '+action+' picker replaces only @query and syncs exactly one input event including immediate next @',async()=>{
 const f=await setup();try{f.select();await f.click();f.select(6,11);await f.click();f.write('前 @第一 后',5,7);const events=f.events;if(action==='mouse')f.root.querySelector<HTMLButtonElement>('.sac-mention-option')!.dispatchEvent(new f.dom.window.MouseEvent('pointerdown',{bubbles:true,cancelable:true}));else f.input.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:action,bubbles:true,cancelable:true}));assert.equal(f.input.value,'前 【引用1】 后');assert.equal(f.p.activeDraft.text,f.input.value);assert.equal(f.mirror.value,f.input.value);assert.equal(f.events,events+1);assert.equal(f.input.selectionStart,'前 【引用1】'.length);f.write('【引用1】@');assert.equal(f.p.mentionOpen,true);f.input.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));f.input.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));assert.equal(f.input.value,'【引用1】【引用2】');assert.equal(f.mirror.value,f.input.value);}finally{f.close();}
});
test('actual deletion remaps adjacent exact generated markers once while leaving unrelated prose and exact quote previews intact',async()=>{
 const f=await setup();try{f.write('');for(const [start,end,block] of [[0,5,B],[6,11,B],[0,5,C]] as const){f.select(start,end,block);await f.click();}f.write('【引用1】【引用2】【引用3】 引用2 【引用2：其他文字】');f.root.querySelector<HTMLButtonElement>('[data-remove-reference]')!.click();assert.equal(f.input.value,'【引用1】【引用2】 引用2 【引用2：其他文字】');assert.equal(f.p.activeDraft.text,f.input.value);assert.equal(f.mirror.value,f.input.value);assert.deepEqual(f.p.references.list().map((r:any)=>r.selectedText),['第二段选区','第三段选区']);assert.equal(f.root.querySelector('pre code')!.textContent,'第二段选区');}finally{f.close();}
});
for(const change of ['document','navigation','thread','connection','selected-connection','view-render','view-dispose','ekko'])test('late reference read after '+change+' keeps old basket but never changes draft or view',async()=>{
 const f=await setup();try{f.write('保持草稿');f.select();const old=f.p.references,g=f.defer();const reading=f.p.addCurrentReference(f.root);if(change==='document')f.setDocument(D);if(change==='navigation')f.p.workController.navigationSequence++;if(change==='thread')f.p.activeThreadId='other-thread';if(change==='connection')f.p.bridgeToken='other-token';if(change==='selected-connection')f.p.selectedConnectionId='other';if(change==='view-render')f.p.render(f.root);if(change==='view-dispose')f.p.disposeRoomView(f.root);if(change==='ekko')f.root.querySelector<HTMLElement>('.hwb-chat')!.dataset.surface='ekko';const current=f.root.querySelector<HTMLTextAreaElement>('textarea')!;current.value='新场景草稿';const before=f.p.activeDraft.text;g.release();await reading;assert.equal(current.value,'新场景草稿');assert.equal(f.p.activeDraft.text,before);assert.equal(old.list().length,1);assert.equal(f.doc.activeElement===current,false);}finally{f.close();}
});
test('late reference success merges with edits made while awaiting instead of restoring the captured text',async()=>{
 const f=await setup();try{f.write('最初');f.select();const g=f.defer(),reading=f.p.addCurrentReference(f.root);f.write('保留等待期间输入',2);g.release();await reading;assert.equal(f.input.value,'保留等待期间输入');assert.equal(f.p.activeDraft.text,f.input.value);assert.equal(f.mirror.value,f.input.value);}finally{f.close();}
});
test('read failure after navigation cannot replace new scene status or draft',async()=>{
 const f=await setup();try{f.select();const g=f.defer(),reading=f.p.addCurrentReference(f.root);f.failRead();f.setDocument(D);f.p.setStatus(f.root,'新场景状态');g.release();await reading;assert.equal(f.root.querySelector('[data-status]')!.textContent,'新场景状态');assert.equal(f.p.references.list().length,0);}finally{f.close();}
});
test('composition input does not open or select references and ordinary @ text remains ordinary',async()=>{
 const f=await setup();try{f.select();await f.click();f.input.dispatchEvent(new f.dom.window.CompositionEvent('compositionstart',{bubbles:true}));f.write('@');assert.equal(f.p.mentionOpen,false);const before=f.events;f.input.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true,cancelable:true}));assert.equal(f.input.value,'@');assert.equal(f.events,before);f.input.dispatchEvent(new f.dom.window.CompositionEvent('compositionend',{bubbles:true}));assert.equal(f.p.mentionOpen,true);for(const text of ['email@test','name+tag@example.com']){f.write(text);assert.equal(f.p.mentionOpen,false);}}finally{f.close();}
});

test('same short labels from different sources and hostile labels renumber without cascading or touching prose',async()=>{
 const f=await setup();try{
  f.write('');const special='[.*+?^${}()|\\] <img onerror="bad"> &';
  const blocks=f.editor.querySelectorAll<HTMLElement>('[contenteditable]');blocks[0].textContent='相同短句';blocks[1].textContent='相同短句';
  f.select(0,4,B);await f.click();f.select(0,4,C);await f.click();blocks[0].textContent=special;f.select(0,special.length,B);await f.click();
  assert.equal(f.p.references.list()[2].selectedText,special);assert.equal(f.root.querySelectorAll('img').length,0);
  f.write('【引用1】【引用2】【引用3】 【引用3：其他】');
  f.root.querySelector<HTMLButtonElement>('[data-remove-reference]')!.click();
  assert.equal(f.input.value,'【引用1】【引用2】 【引用3：其他】');
  assert.equal(f.root.querySelectorAll('img').length,0);assert.equal(f.root.querySelectorAll('pre code')[1].textContent,special);
 }finally{f.close();}
});
test('long exact quote is retained in preview and basket without changing composer',async()=>{
 const f=await setup();try{f.write('问题');const text='长原文 😀 <script>无执行</script>\r\n'+'资料'.repeat(200);const block=f.editor.querySelector<HTMLElement>('[contenteditable]')!;block.textContent=text;f.select(0,text.length);await f.click();assert.equal(f.p.references.list()[0].selectedText,text);assert.equal(f.root.querySelector('pre code')!.textContent,text);assert.equal(f.input.value,'问题');assert.equal(f.root.querySelector('script'),null);}finally{f.close();}
});

test('reference capture finishing during IME never inserts or replaces composed text',async()=>{
 const f=await setup();try{f.write('问题');f.select();const g=f.defer(),reading=f.p.addCurrentReference(f.root);f.input.dispatchEvent(new f.dom.window.CompositionEvent('compositionstart',{bubbles:true}));f.write('问题正在输入');const events=f.events;g.release();await reading;assert.equal(f.input.value,'问题正在输入');assert.equal(f.events,events);f.input.dispatchEvent(new f.dom.window.CompositionEvent('compositionend',{bubbles:true}));assert.equal(f.input.value,'问题正在输入');assert.equal(f.events,events);assert.equal(f.p.activeDraft.text,f.input.value);}finally{f.close();}
});
test('composition-delayed reference cannot write into a newly activated session draft',async()=>{
 const f=await setup();try{f.select();const g=f.defer(),old=f.p.references,reading=f.p.addCurrentReference(f.root);f.input.dispatchEvent(new f.dom.window.CompositionEvent('compositionstart',{bubbles:true}));g.release();await reading;f.p.activeThreadId='new-session';f.p.activateDraft();f.write('另一草稿');f.input.dispatchEvent(new f.dom.window.CompositionEvent('compositionend',{bubbles:true}));assert.equal(f.input.value,'另一草稿');assert.equal(f.p.references.list().length,0);assert.equal(old.list().length,1);assert.equal(f.mirror.value,'另一草稿');}finally{f.close();}
});
test('compact reference tags support adjacent @ independently of hostile quote content',async()=>{
 const f=await setup();try{const text='特殊【括号】与@test';f.editor.querySelector<HTMLElement>('[contenteditable]')!.textContent=text;f.select(0,text.length);await f.click();f.write('【引用1】@');assert.equal(f.p.mentionOpen,true);f.input.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));assert.equal(f.input.value,'【引用1】【引用1】');f.write('email@test');assert.equal(f.p.mentionOpen,false);}finally{f.close();}
});

for(const text of ['请结合@','请看：@','【引用1】@'])test('actual Chinese adjacent picker '+text+' inserts compact tag once',async()=>{
 const f=await setup();try{f.select();await f.click();f.write(text);const events=f.events;assert.equal(f.p.mentionOpen,true);f.input.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));assert.equal(f.input.value,text.slice(0,-1)+'【引用1】');assert.equal(f.events,events+1);assert.equal(f.mirror.value,f.input.value);}finally{f.close();}
});
for(const action of ['Enter','Tab','mouse'])test('explicit @ button needs no article selection and inserts at retained caret by '+action,async()=>{
 const f=await setup();try{f.select();await f.click();f.dom.window.getSelection()!.removeAllRanges();f.write('前文 后文',2,3);const events=f.events;const button=f.root.querySelector<HTMLButtonElement>('[data-action="mention-reference"]');assert.ok(button,'independent @ reference button exists');button.click();assert.equal(f.input.value,'前文 后文');assert.equal(f.p.mentionOpen,true);if(action==='mouse')f.root.querySelector<HTMLButtonElement>('.sac-mention-option')!.dispatchEvent(new f.dom.window.MouseEvent('pointerdown',{bubbles:true,cancelable:true}));else f.input.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:action,bubbles:true,cancelable:true}));assert.equal(f.input.value,'前文 【引用1】后文');assert.equal(f.events,events+1);assert.equal(f.mirror.value,f.input.value);assert.equal(f.p.activeDraft.text,f.input.value);}finally{f.close();}
});
for(const cancel of ['Escape','outside'])test('explicit @ '+cancel+' preserves body and selection',async()=>{
 const f=await setup();try{f.select();await f.click();f.write('取消保留正文',2,4);const events=f.events;const button=f.root.querySelector<HTMLButtonElement>('[data-action="mention-reference"]');assert.ok(button);button.click();if(cancel==='Escape')f.input.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));else f.editor.dispatchEvent(new f.dom.window.MouseEvent('pointerdown',{bubbles:true}));assert.equal(f.p.mentionOpen,false);assert.equal(f.input.value,'取消保留正文');assert.equal(f.input.selectionStart,2);assert.equal(f.input.selectionEnd,4);assert.equal(f.events,events);}finally{f.close();}
});
test('empty explicit @ list asks to capture first without attempting to read article',async()=>{
 const f=await setup();try{f.write('空列表原稿');f.dom.window.getSelection()!.removeAllRanges();const button=f.root.querySelector<HTMLButtonElement>('[data-action="mention-reference"]');assert.ok(button);button.click();assert.match(f.root.querySelector('[data-mention-list]')!.textContent!,/请先引用选区/);assert.equal(f.p.references.list().length,0);assert.equal(f.input.value,'空列表原稿');}finally{f.close();}
});
for(const change of ['document','thread','connection','render','draft'])test('stale typed picker choice after '+change+' cannot overwrite new scene',async()=>{
 const f=await setup();try{f.select();await f.click();f.write('@');const option=f.root.querySelector<HTMLButtonElement>('.sac-mention-option')!;if(change==='document')f.setDocument(D);if(change==='thread')f.p.activeThreadId='another';if(change==='connection')f.p.bridgeToken='new-token';if(change==='render')f.p.render(f.root);if(change==='draft')f.write('新草稿');const input=f.root.querySelector<HTMLTextAreaElement>('textarea')!;const before=input.value,events=f.events;option.dispatchEvent(new f.dom.window.MouseEvent('pointerdown',{bubbles:true,cancelable:true}));assert.equal(input.value,before);assert.equal(f.events,events);}finally{f.close();}
});

test('pointer interaction inside current composer keeps its picker usable with another mounted view',async()=>{
 const f=await setup();try{f.select();await f.click();f.write('请结合@');f.input.dispatchEvent(new f.dom.window.MouseEvent('pointerdown',{bubbles:true}));assert.equal(f.p.mentionOpen,true);f.input.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));assert.equal(f.input.value,'请结合【引用1】');}finally{f.close();}
});
for(const change of ['document','thread','connection','render','draft','caret','composition'])test('stale explicit picker after '+change+' cannot write',async()=>{
 const f=await setup();try{f.select();await f.click();f.write('保留正文',2);f.root.querySelector<HTMLButtonElement>('[data-action="mention-reference"]')!.click();const option=f.root.querySelector<HTMLButtonElement>('.sac-mention-option')!;if(change==='document')f.setDocument(D);if(change==='thread')f.p.activeThreadId='another';if(change==='connection')f.p.bridgeToken='new-token';if(change==='render')f.p.render(f.root);if(change==='draft')f.write('新草稿');if(change==='caret')f.input.setSelectionRange(0,0);if(change==='composition')f.input.dispatchEvent(new f.dom.window.CompositionEvent('compositionstart',{bubbles:true}));const input=f.root.querySelector<HTMLTextAreaElement>('textarea')!,before=input.value,events=f.events;option.dispatchEvent(new f.dom.window.MouseEvent('pointerdown',{bubbles:true,cancelable:true}));assert.equal(input.value,before);assert.equal(f.events,events);}finally{f.close();}
});
test('explicit @ selection consumes an active typed query while preserving following prose',async()=>{
 const f=await setup();try{f.select();await f.click();f.write('请结合@第一 后文',6);f.root.querySelector<HTMLButtonElement>('[data-action="mention-reference"]')!.click();f.input.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));assert.equal(f.input.value,'请结合【引用1】 后文');}finally{f.close();}
});
