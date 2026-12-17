import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {fixture, h1, notebook, operationA, operationB, source, type Block} from './helpers/reader-native-fixture.ts';
import {answerChapter,prepareAnswerSave} from '../src/reader/answer-note.ts';
import {guideNote} from '../src/reader/guide-note.ts';

const origin = {workId:'20261130000000-work001', chatId:'10000000-0000-4000-8000-000000000001', sessionId:'synthetic-session', messageId:'42'};
const answer = {...origin, content:'  ## 结论\n\n```html\n<img src=x onerror="test()">\n```\n{: id="20261130000000-foreign" custom-test="1"}\n**原话** [链接](https://example.invalid) &lt; ((20261130000000-foreign))  \n'};
const marker = 'custom-hermes-reader-answer';
const current = () => true;

test('AI guide appends an editable scaffold once, reconciles a lost receipt and preserves subsequent user writing',async()=>{
 const f=await setup(),job='a'.repeat(64),chapter={id:job+'-2',unit:2,title:'第2章',ready:true,questions:[{id:'q',question:'间隔练习是什么？',answer:'间隔练习把回忆分散到不同时间。',support:[{id:'D1',quote:'把回忆分散在不同日子。'}]}]};
 const response=await guideNote(origin.workId,job,'合成学习文章',chapter),before=structuredClone(f.notes());
 assert.match(response.content,/概念与核心问题/);assert.match(response.content,/我的理解/);assert.match(response.content,/闭卷回忆/);
 await assert.rejects(f.library.saveGuideNote(f.workspace,f.first.id,response,current,async()=>{throw Error('导读已变化');}),/导读已变化/);assert.equal(f.writes.length,0);
 f.state.write='after';await assert.rejects(f.library.saveGuideNote(f.workspace,f.first.id,response,current,async()=>{}));
 await f.reopen().saveGuideNote(f.workspace,f.first.id,response,current,async()=>{});
 assert.equal(f.writes.length,1);const block=f.blocks.get(f.writes[0].id)!;
 assert.equal(block.content,response.content);assert.ok(block.attrs['custom-hermes-reader-guide-note']);assert.equal(block.attrs['custom-hermes-reader-review-answer'],undefined);
 assert.deepEqual(f.notes().filter(b=>b.id!==block.id),before);
 block.content='我已经用自己的话写下了理解';await f.reopen().saveGuideNote(f.workspace,f.first.id,response,current,async()=>{});
 assert.equal(block.content,'我已经用自己的话写下了理解');assert.equal(f.writes.length,1);
 await assert.rejects(f.library.saveGuideNote(f.workspace,f.second.id,response,current,async()=>{}));
 f.disk.delete([...f.disk.keys()].find(k=>k.startsWith('reader-guide-note-v1-'))!);
 await assert.rejects(f.reopen().saveGuideNote(f.workspace,f.first.id,response,current,async()=>{}),/未能完整核验/);assert.equal(f.writes.length,1);assert.equal(block.content,'我已经用自己的话写下了理解');
 const invalid={...chapter,id:'another-job-2'};await assert.rejects(guideNote(origin.workId,job,'合成',invalid));
});

async function setup() {
  const f = fixture('outline'), library = f.library(), workspace = await library.createWorkspace(source, '阅读测试', operationA);
  const [first, second] = await library.notesOutline(workspace);
  await library.insertTemplate(workspace, first.id);
  const notes = () => [...f.blocks.values()].filter(b => b.root === workspace.notesDocumentId);
  const userBlock = notes()[1]; userBlock.markdown = userBlock.content = '我的旧笔记，保留修改。';
  const nativeCall = f.options.kernel.call;
  const writes:{id:string; dom:string}[] = [];
  const state = {write:'normal' as 'normal'|'before'|'after'|'partial'};
  f.options.kernel.call = async (path, body = {}) => {
    if (path === '/api/block/checkBlockExist') return f.blocks.has(String(body.id)) || f.docs.has(String(body.id));
    const queriedMarker = [marker, 'custom-hermes-reader-review-answer','custom-hermes-reader-model-answer','custom-hermes-reader-guide-note'].find(name => String(body.stmt).includes(name));
    if (path === '/api/query/sql' && queriedMarker) {
      return [...f.blocks.values()].filter(b => b.attrs[queriedMarker] && String(body.stmt).includes(b.attrs[queriedMarker])).map(b => ({id:b.id, root_id:b.root}));
    }
    if (path !== '/api/block/insertBlock' && path !== '/api/block/appendBlock') return nativeCall(path,body);
    assert.equal(body.dataType, 'dom', 'literal text enters SiYuan directly as BlockDOM');
    const dom = String(body.data), fragment = JSDOM.fragment(dom), root = fragment.firstElementChild!;
    const id = root.getAttribute('data-node-id')!, attrs:Record<string,string> = {id};
    for (const a of root.attributes) if (a.name.startsWith('custom-')) attrs[a.name] = a.value;
    const content = root.querySelector('div[contenteditable="true"]')!.textContent!;
    writes.push({id,dom});
    if (state.write === 'before') throw Error('synthetic transport loss');
    const next = f.blocks.get(String(body.nextID)), previous = f.blocks.get(String(body.previousID));
    const doc = next?.root ?? previous?.root ?? String(body.parentID);
    assert.equal(body.parentID, doc, 'the write binds a native document as well as a sibling');
    assert.ok(!f.blocks.has(id));
    const native:Block = {id,root:doc,type:'p',content:state.write === 'partial'?'少了一部分':content,markdown:content.trim(),attrs};
    const all = [...f.blocks.entries()];
    const index = next ? all.findIndex(([i]) => i === next.id) : previous ? all.findIndex(([i]) => i === previous.id) + 1 : all.length;
    all.splice(index,0,[id,native]); f.blocks.clear(); for (const [key,b] of all) f.blocks.set(key,b);
    if (state.write === 'after') throw Error('synthetic transport loss');
    return [{timestamp:0,doOperations:[{action:'insert',data:dom,id,rootID:'',parentID:doc,previousID:String(body.previousID ?? ''),nextID:String(body.nextID ?? '')}],undoOperations:null}];
  };
  assert.equal(typeof library.saveAnswerToChapter,'function','the native Reader library can save a verified answer into one notes chapter');
  return {...f,reopen:f.library,library,workspace,first,second,notes,writes,state,userBlock};
}

const reflection = {workId:origin.workId, operationId:operationB, cardIndex:0, content:'我的回答：先核对缺货记录。<b>这是我的原话</b>'};

test('confirmed model chat answers keep their local origin, reconcile a lost native receipt and preserve Hermes row identities',async()=>{
  const f=await setup(),before=structuredClone(f.notes());
  const local={...answer,origin:'model' as const,sessionId:origin.chatId,messageId:'20000000-0000-4000-8000-000000000002-assistant'};
  await assert.rejects(f.library.saveAnswerToChapter(f.workspace,f.first.id,{...local,origin:undefined},current));
  await assert.rejects(f.library.saveAnswerToChapter(f.workspace,f.first.id,{...local,messageId:'42'},current));
  await assert.rejects(f.library.saveAnswerToChapter(f.workspace,f.first.id,{...local,sessionId:'other'},current));
  f.state.write='after';
  await assert.rejects(f.library.saveAnswerToChapter(f.workspace,f.first.id,local,current),/synthetic transport loss/);
  const saved=f.blocks.get(f.writes[0].id)!;
  assert.equal(saved.content,'摘自模型阅读问答\n'+answer.content);
  assert.equal(saved.attrs[marker],undefined);
  assert.match(saved.attrs['custom-hermes-reader-model-answer'],/^[a-f0-9]{64}$/);
  assert.deepEqual(f.notes().filter(b=>b.id!==saved.id),before);
  await f.reopen().saveAnswerToChapter(f.workspace,f.first.id,local,current);
  assert.equal(f.writes.length,1);
  const journal=[...f.disk].find(([key])=>key.startsWith('reader-v1-model-answer-'));
  assert.equal((journal?.[1] as {origin?:string})?.origin,'model');
  assert.ok(!JSON.stringify(journal).includes('example.invalid'));
  f.disk.delete(journal![0]);await f.reopen().saveAnswerToChapter(f.workspace,f.first.id,local,current);
  assert.equal(f.writes.length,1,'recover using the original model marker after a missing journal');
  f.state.write='normal';await f.library.saveAnswerToChapter(f.workspace,f.first.id,answer,current);
  assert.equal(f.writes.length,2);
  assert.match(f.blocks.get(f.writes[1].id)!.content,/^摘自 Hermes 阅读问答/);
});

test('an explicit review write adds only the reader’s words to the selected chapter, once per card and note', async () => {
  const f = await setup(), before = structuredClone(f.notes());
  await f.library.saveReviewResponse(f.workspace, f.first.id, reflection, current);
  const added = f.blocks.get(f.writes[0].id)!;
  assert.equal(added.content, reflection.content);
  assert.match(added.attrs['custom-hermes-reader-review-answer'], /^[a-f0-9]{64}$/);
  assert.equal(added.attrs[marker], undefined);
  assert.equal(JSDOM.fragment(f.writes[0].dom).querySelector('b'), null);
  assert.deepEqual(f.notes().filter(b => b.id !== added.id), before);
  assert.equal(f.notes().at(-2)?.id, added.id);
  added.content = '后来我在笔记里改过这句话。';
  await f.reopen().saveReviewResponse(f.workspace, f.first.id, reflection, current);
  await assert.rejects(f.library.saveReviewResponse(f.workspace, f.second.id, reflection, current));
  await assert.rejects(f.library.saveReviewResponse(f.workspace, f.first.id, {...reflection, content:'替换这段'}, current));
  assert.equal(added.content, '后来我在笔记里改过这句话。');
  assert.equal(f.writes.length, 1);
});

test('review note write reconciles a lost native reply after reopening and never writes on stale scope', async () => {
  const f = await setup();
  await assert.rejects(f.library.saveReviewResponse(f.workspace, f.first.id, reflection, () => false));
  for (const invalid of [{...reflection,cardIndex:-1}, {...reflection,operationId:'invalid'}, {...reflection,content:' '}, {...reflection,content:'我'.repeat(4001)}]) {
    await assert.rejects(f.library.saveReviewResponse(f.workspace, f.first.id, invalid, current));
  }
  assert.equal(f.writes.length, 0);
  f.state.write = 'after';
  await assert.rejects(f.library.saveReviewResponse(f.workspace, f.first.id, reflection, current));
  await f.reopen().saveReviewResponse(f.workspace, f.first.id, reflection, current);
  assert.equal(f.writes.length, 1);
  assert.equal([...f.disk.keys()].filter(key => key.startsWith('reader-v1-answer-')).length, 0);
});

test('a linked ordinary note with no headings can receive the response at its end without changing the shared default note', async () => {
  const f = await setup(), target='20261130000000-exnote1';
  f.docs.set(target,{id:target,notebookId:notebook,path:'/'+target+'.sy',attrs:{id:target,type:'doc',title:'研究手记'}});
  const selected = await f.library.setNoteSelection(f.workspace,target);
  const before = structuredClone(f.notes());
  await f.library.saveReviewResponse(selected,target,reflection,current);
  assert.equal(f.blocks.get(f.writes[0].id)?.root,target);
  await f.reopen().saveReviewResponse(selected,target,reflection,current);
  assert.equal(f.writes.length, 1);
  assert.deepEqual(f.notes(),before);
  const heading = '20261130000000-newhead';
  f.blocks.set(heading,{id:heading,root:target,type:'h',subType:'h3',content:'新标题',markdown:'### 新标题',attrs:{id:heading}});
  await assert.rejects(f.library.saveReviewResponse(selected,target,{...reflection,cardIndex:1},current));
  assert.equal(f.writes.length,1);
});

test('a replaced study deck discovered at the dispatch boundary cancels the prepared answer append', async () => {
  const f=await setup();
  await assert.rejects(
    f.library.saveReviewResponse(f.workspace,f.first.id,reflection,current,async()=>{throw Error('已换题');}), /已换题/
  );
  assert.equal(f.writes.length,0);
  const entry=[...f.disk.entries()].find(([key])=>key.startsWith('reader-review-response-v1-'))?.[1] as {state:string}|undefined;
  assert.equal(entry?.state,'cancelled');
  await f.reopen().saveReviewResponse(f.workspace,f.first.id,reflection,current,async()=>{});
  assert.equal(f.writes.length,1);
});

test('locating review evidence verifies a unique piece of native prose within the selected source or note', async () => {
  const f=await setup(), phrase="读者's 原话", editor=new JSDOM('').window.document;
  const kernel=f.options.kernel, original=kernel.call;
  let matches=[{id:f.userBlock.id,root_id:f.workspace.notesDocumentId}];
  let nativeText=phrase;
  kernel.call=async(path,body={})=>{
    if(path==='/api/query/sql' && String(body.stmt).includes('instr(')){
      assert.ok(String(body.stmt).includes(f.workspace.notesDocumentId));
      assert.ok(!String(body.stmt).includes(phrase));
      return matches;
    }
    if(path==='/api/block/getBlockDOM')return {id:body.id,dom:'<div data-node-id="'+body.id+'" data-type="NodeParagraph"><div contenteditable="true">'+nativeText+'</div></div>'};
    return original(path,body);
  };
  assert.equal(await f.library.locateReviewQuote(f.workspace,'notes',phrase,editor),f.userBlock.id);
  nativeText=phrase+phrase;
  await assert.rejects(f.library.locateReviewQuote(f.workspace,'notes',phrase,editor));
  nativeText=phrase;
  matches=[...matches,{id:f.first.id,root_id:f.workspace.notesDocumentId}];
  await assert.rejects(f.library.locateReviewQuote(f.workspace,'notes',phrase,editor));
  matches=[{id:h1,root_id:source}];
  await assert.rejects(f.library.locateReviewQuote(f.workspace,'notes',phrase,editor));
});

test('saves the full literal answer after existing editable notes and before the next H2', async () => {
  const f = await setup(), before = structuredClone(f.notes());
  await f.library.saveAnswerToChapter(f.workspace,f.first.id,answer,current);
  const [write] = f.writes, saved = f.blocks.get(write.id)!;
  assert.deepEqual(f.notes().filter(b=>b.id!==saved.id),before);
  assert.equal(f.notes().at(-2)?.id, saved.id);
  assert.equal(f.notes().at(-1)?.id, f.second.id);
  const expected = '摘自 Hermes 阅读问答\n'+answer.content;
  assert.equal(saved.content,expected);
  const block = JSDOM.fragment(write.dom);
  assert.equal(block.childElementCount,1);
  assert.equal(block.firstElementChild?.getAttribute('data-type'),'NodeParagraph');
  const editable = block.querySelector('[contenteditable="true"]')!;
  assert.equal(editable.children.length,0);
  assert.equal(editable.textContent,expected);
  assert.equal(block.querySelector('[custom-test]'),null);
  assert.equal(JSON.stringify([...f.disk.values()]).includes('example.invalid'),false);
});

test('the same destination reconciles across retries and reopen without overwriting a manually edited answer', async () => {
  const f = await setup();
  await Promise.all([f.library.saveAnswerToChapter(f.workspace,f.second.id,answer,current), f.library.saveAnswerToChapter(f.workspace,f.second.id,answer,current)]);
  const saved = f.blocks.get(f.writes[0].id)!;
  assert.equal(f.notes().at(-1)?.id,saved.id);
  saved.content = saved.markdown = '读者后来改写了这段笔记。';
  const before = structuredClone(f.notes());
  await f.reopen().saveAnswerToChapter(f.workspace,f.second.id,answer,current);
  assert.deepEqual(f.notes(),before);
  await assert.rejects(f.reopen().saveAnswerToChapter(f.workspace,f.second.id,{...answer,content:'换掉远端正文'},current));
  assert.equal(f.writes.length,1);
});

test('reopening recovers a lost native receipt only after finding the complete original block in the selected chapter', async () => {
  for (const problem of ['after','before','partial'] as const) {
    const f = await setup(); f.state.write = problem;
    await assert.rejects(f.library.saveAnswerToChapter(f.workspace,f.first.id,answer,current));
    const before = structuredClone(f.notes()); f.state.write = 'normal';
    const retry = f.reopen().saveAnswerToChapter(f.workspace,f.first.id,answer,current);
    if (problem === 'after') await retry; else await assert.rejects(retry);
    assert.equal(f.writes.length,1); assert.deepEqual(f.notes(),before);
  }
});

test('moved, deleted and re-marked saved blocks stay as the reader left them after reopening', async () => {
  for (const change of ['other chapter','other document','removed','stripped marker'] as const) {
    const f = await setup(); await f.library.saveAnswerToChapter(f.workspace,f.first.id,answer,current);
    const b = f.blocks.get(f.writes[0].id)!;
    if (change==='other chapter') { f.blocks.delete(b.id); f.blocks.set(b.id,b); }
    if (change==='other document') b.root=source;
    if (change==='removed') f.blocks.delete(b.id);
    if (change==='stripped marker') delete b.attrs[marker];
    const before = structuredClone([...f.blocks.values()]);
    await assert.rejects(f.reopen().saveAnswerToChapter(f.workspace,f.first.id,answer,current));
    assert.deepEqual([...f.blocks.values()],before); assert.equal(f.writes.length,1);
  }
});

test('foreign workspace identities, mismatched roots and non-H2 targets do not write a block', async () => {
  const f = await setup(), other = await f.library.createWorkspace(source, '并列阅读', operationB);
  const input = [
    [{...f.workspace, notesDocumentId:source},f.first.id],
    [{...f.workspace, sourceDocumentId:f.workspace.workspaceId},f.first.id],
    [{...f.workspace, containerId:other.workspaceId},f.first.id],
    [{...f.workspace, outlineMapDocumentId:source},f.first.id],
    [f.workspace, h1], [f.workspace,f.userBlock.id]
  ] as const;
  for (const [w,h] of input) await assert.rejects(f.library.saveAnswerToChapter(w,h,answer,current));
  const b = f.blocks.get(f.first.id)!; b.subType='h3';
  await assert.rejects(f.library.saveAnswerToChapter(f.workspace,f.first.id,answer,current));
  b.subType='h2'; f.docs.get(f.workspace.notesDocumentId)!.attrs['custom-hermes-reader-role']='reader-ai-map';
  await assert.rejects(f.library.saveAnswerToChapter(f.workspace,f.first.id,answer,current));
  assert.equal(f.writes.length,0);
});

test('a switched view or edited chapter during journal persistence cancels before dispatch and allows a later explicit retry', async () => {
  for (const change of ['view','heading','boundary'] as const) {
    const f = await setup(), prior = f.options.storage.saveData;
    let active = true, react = true;
    f.options.storage.saveData = async (key,value) => {
      await prior(key,value); if (!react) return; react=false;
      if (change==='view') active=false;
      if (change==='heading') f.blocks.get(f.first.id)!.subType='h1';
      if (change==='boundary') f.blocks.get(f.second.id)!.subType='h3';
    };
    await assert.rejects(f.library.saveAnswerToChapter(f.workspace,f.first.id,answer,()=>active));
    assert.equal(f.writes.length,0);
    active=true; f.blocks.get(f.first.id)!.subType='h2'; f.blocks.get(f.second.id)!.subType='h2';
    await f.reopen().saveAnswerToChapter(f.workspace,f.first.id,answer,()=>active);
    assert.equal(f.writes.length,1);
  }
});

test('a native section edit while checking the sibling anchor is observed before any insert', async () => {
  const f = await setup(), call = f.options.kernel.call;
  const tailId = f.notes().at(-2)!.id;
  let disturbed = false;
  f.options.kernel.call = async (path, body) => {
    const result = await call(path,body);
    if (path === '/api/block/getBlockInfo' && body?.id === tailId && !disturbed) {
      disturbed = true;
      const b = f.blocks.get(tailId)!; b.type = 'h'; b.subType = 'h2';
    }
    return result;
  };
  await assert.rejects(f.library.saveAnswerToChapter(f.workspace,f.first.id,answer,current));
  assert.equal(disturbed,true); assert.equal(f.writes.length,0);
});

test('readback refuses to confirm a newly inserted answer moved under another chapter during proof', async () => {
  const f = await setup(), call = f.options.kernel.call;
  f.options.kernel.call = async (path, body) => {
    const result = await call(path,body);
    if (path === '/api/attr/getBlockAttrs' && f.writes[0]?.id === body?.id) {
      const b = f.blocks.get(String(body?.id))!; f.blocks.delete(b.id); f.blocks.set(b.id,b);
    }
    return result;
  };
  await assert.rejects(f.library.saveAnswerToChapter(f.workspace,f.first.id,answer,current));
  assert.equal(f.writes.length,1);
  await assert.rejects(f.reopen().saveAnswerToChapter(f.workspace,f.first.id,answer,current));
  assert.equal(f.writes.length,1);
});

test('an answer that would put the full notes child readback over the native byte budget stays unwritten', async () => {
  const f = await setup();
  f.userBlock.content = f.userBlock.markdown = 'x'.repeat(500_000);
  const largeAnswer = {...answer,content:'y'.repeat(610_000)};
  await assert.rejects(f.library.saveAnswerToChapter(f.workspace,f.first.id,largeAnswer,current),/大小|上限|完整读回/);
  assert.equal(f.writes.length,0); assert.equal(f.userBlock.content.length,500_000);
});


test('dialog and native note can show the same explicit author line without removing whitespace from the answer', async () => {
  const writer = await import('../src/reader/answer-note.ts');
  assert.equal(typeof writer.attributedReaderAnswer,'function','the preview uses the native answer formatter');
  assert.equal(writer.attributedReaderAnswer('  First line\r\n\r\nsecond\rthird  \r\n'),'摘自 Hermes 阅读问答\n  First line\n\nsecond\nthird  \n');
});

test('a notes role changed during the last ownership check blocks insertion even when the cached role inventory still matches', async () => {
  const f = await setup(), call = f.options.kernel.call;
  const tailId = f.notes().at(-2)!.id;
  f.options.kernel.call = async (path, body) => {
    const result = await call(path,body);
    if (path === '/api/block/getBlockInfo' && body?.id === tailId) {
      f.docs.get(f.workspace.notesDocumentId)!.attrs['custom-hermes-reader-role']='reader-container';
    }
    return result;
  };
  await assert.rejects(f.library.saveAnswerToChapter(f.workspace,f.first.id,answer,current));
  assert.equal(f.writes.length,0);
});

test('a replaced private submission record is preserved and never authorizes the older writer to insert', async () => {
  const f = await setup(), read = f.options.kernel.read.readDocument;
  let replaced:unknown;
  f.options.kernel.read.readDocument = async id => {
    const journal = [...f.disk.keys()].find(k=>k.startsWith('reader-v1-answer-'));
    if (journal && !replaced) {
      const old = f.disk.get(journal) as Record<string,unknown>;
      replaced = {...old,blockId:'20261130000000-other01',state:'pending'};
      f.disk.set(journal,replaced);
    }
    return read(id);
  };
  await assert.rejects(f.library.saveAnswerToChapter(f.workspace,f.first.id,answer,current));
  assert.equal(f.writes.length,0);
  assert.deepEqual([...f.disk.entries()].find(([k])=>k.startsWith('reader-v1-answer-'))?.[1],replaced);
});

test('the first readback checks that the answer follows the actual chapter tail', async () => {
  const f = await setup(), call = f.options.kernel.call;
  f.options.kernel.call = async (path,body) => path === '/api/block/insertBlock'
    ? call(path,{...body,previousID:f.first.id}) : call(path,body);
  await assert.rejects(f.library.saveAnswerToChapter(f.workspace,f.first.id,answer,current));
  assert.equal(f.writes.length,1);
  assert.equal(f.notes()[1].id,f.writes[0].id);
  await assert.rejects(f.reopen().saveAnswerToChapter(f.workspace,f.first.id,answer,current));
  assert.equal(f.writes.length,1);
});

test('notes at the direct-block readback limit receive no native insert', async () => {
  const f = await setup(), count = f.notes().length;
  for (let i=count; i<5000; i++) {
    const id = '20261130000000-'+i.toString(36).padStart(7,'0');
    f.blocks.set(id,{id,root:f.workspace.notesDocumentId,type:'p',content:'',markdown:'',attrs:{id}});
  }
  await assert.rejects(f.library.saveAnswerToChapter(f.workspace,f.first.id,answer,current));
  assert.equal(f.writes.length,0); assert.equal(f.notes().length,5000);
});

test('answer receipts identify the displayed native note and chapters include descendants through the next peer',async()=>{
  const f=await setup(),root='20261130000000-exnote1',heading='20261130000000-colhdr1';
  const selected={...f.workspace,linkedNotesDocumentId:root};
  const record=await prepareAnswerSave(selected,heading,answer);
  assert.equal(record.identity.notesDocumentId,root);
  assert.notEqual(record.keyDigest,(await prepareAnswerSave(f.workspace,heading,answer)).keyDigest);
  const blocks=[{id:heading,type:'h',subType:'h4'},{id:'detail',type:'h',subType:'h6'},{id:'next',type:'h',subType:'h4'}];
  assert.deepEqual(answerChapter(blocks,heading,true),{section:blocks.slice(0,2),tailId:'detail',nextId:'next'});
  assert.throws(()=>answerChapter(blocks,heading));
});

test('explicit answer saves target the selected ordinary note, keep its headings, and stop when selection changes',async()=>{
  const f=await setup(),root='20261130000000-exnote1',other='20261130000000-exnote2';
  const heading='20261130000000-colhdr1',sub='20261130000000-colhdr2',next='20261130000000-colhdr3';
  for(const id of [root,other])f.docs.set(id,{id,notebookId:notebook,path:'/'+id+'.sy',attrs:{id,type:'doc',title:'读者的观察'}});
  for(const [id,subType] of [[heading,'h4'],[sub,'h6'],[next,'h3']]){
    f.blocks.set(id,{id,root,type:'h',subType,content:'观察',markdown:'观察',attrs:{id}});
  }
  const selected=await f.library.setNoteSelection(f.workspace,root),before=structuredClone(f.notes());
  await assert.rejects(f.library.saveAnswerToChapter(selected,f.first.id,answer,current));
  await f.library.saveAnswerToChapter(selected,heading,answer,current);
  const [write]=f.writes,saved=f.blocks.get(write.id)!;
  assert.equal(saved.root,root);
  assert.deepEqual([...f.blocks.values()].filter(b=>b.root===root).map(b=>b.id),[heading,sub,saved.id,next]);
  assert.equal(saved.content,'摘自 Hermes 阅读问答\n'+answer.content);
  const receipts=[...f.disk].filter(([k])=>k.startsWith('reader-v1-answer-')).map(([,v])=>v);
  assert.equal(receipts.length,1);
  assert.equal((receipts[0] as {notesDocumentId:string}).notesDocumentId,root);
  assert.deepEqual(f.notes(),before);
  await f.reopen().saveAnswerToChapter(selected,heading,answer,current);
  const linked=await f.library.setNoteSelection(selected,other);
  await assert.rejects(f.library.saveAnswerToChapter(selected,heading,answer,current));
  await assert.rejects(f.library.saveAnswerToChapter(linked,heading,answer,current));
  await assert.rejects(f.library.saveAnswerToChapter(f.workspace,f.first.id,answer,current));
  assert.equal(f.writes.length,1);
  assert.deepEqual(f.notes(),before);
});

test('a cross-window note switch during the final pending-receipt read cancels before inserting an answer',async()=>{
  const f=await setup(),other='20261130000000-exnote2',load=f.options.storage.loadData;
  f.docs.set(other,{id:other,notebookId:notebook,path:'/'+other+'.sy',attrs:{id:other,type:'doc',title:'新选的笔记'}});
  let pendingReads=0;
  f.options.storage.loadData=async key=>{
    const value=await load(key);
    if(key.startsWith('reader-v1-answer-')&&(value as {state?:string})?.state==='pending'&&++pendingReads===2){
      f.docs.get(f.workspace.notesDocumentId)!.attrs['custom-hermes-reader-linked-notes-id']=other;
    }
    return value;
  };
  await assert.rejects(f.library.saveAnswerToChapter(f.workspace,f.first.id,answer,current));
  assert.equal(f.writes.length,0);
  const receipt=[...f.disk].find(([key])=>key.startsWith('reader-v1-answer-'))?.[1] as {state:string};
  assert.equal(receipt.state,'cancelled');
});

test('part and section writes stay inside their native heading boundaries after a title repair',async()=>{
 const f=await setup();
 const [part,section]=[f.blocks.get(f.first.id)!,f.blocks.get(f.second.id)!];
 for(const [h,level] of [[part,1],[section,3]] as const){
   h.attrs['custom-hermes-reader-note-level']=String(level);h.subType='h'+level;
 }
 const job='a'.repeat(64);
 const data=await guideNote(origin.workId,job,'合成资料',{id:job+'-1',unit:1,title:'第一部分',ready:true,questions:[{id:'q',question:'为什么？',answer:'从原文寻找证据。',support:[{id:'D1',quote:'这是证据。'}]}]});
 await f.library.saveGuideNote(f.workspace,part.id,data,current,async()=>{});
 await f.library.saveAnswerToChapter(f.workspace,section.id,answer,current);
 const notes=f.notes(),index=notes.findIndex(b=>b.id===section.id);
 assert.equal(notes[index-1].id,f.writes[0].id);assert.equal(notes[index+1].id,f.writes[1].id);
 assert.equal(f.userBlock.content,'我的旧笔记，保留修改。');
});

test('a blank Reader notebook accepts an explicit answer once and stops allowing root appends after the first heading',async()=>{
  const f=await setup();
  const entry=await f.library.createNotebook(f.workspace,{kind:'blank',title:'手记',lines:[]},current);
  const root=entry.documentId,selected=await f.library.setNoteSelection(f.workspace,root);
  const before=structuredClone(f.notes());
  await f.library.saveAnswerToChapter(selected,root,answer,current);
  await f.reopen().saveAnswerToChapter(selected,root,answer,current);
  assert.equal(f.writes.length,1);
  assert.equal(f.blocks.get(f.writes[0].id)!.root,root);
  const id='20261130000000-colhdr1';
  f.blocks.set(id,{id,root,type:'h',subType:'h1',content:'问题',markdown:'# 问题',attrs:{id}});
  await assert.rejects(f.library.saveAnswerToChapter(selected,root,{...answer,messageId:'54'},current),/标题/);
  assert.equal(f.writes.length,1);
  assert.deepEqual(f.notes(),before);
});
