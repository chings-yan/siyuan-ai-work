import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {JSDOM} from 'jsdom';
import {ReaderReviewPanel, type ReaderReviewPanelOptions} from '../src/reader/review-panel.ts';
import {ReaderGenerationSettings} from '../src/reader/generation-settings.ts';
import type {ReaderWorkspace} from '../src/reader/contracts.ts';
import type {ReviewPort, ReviewRun} from '../src/reader/review-types.ts';
import type {WorkMapChoice} from '../src/reader/work-map-types.ts';
import type {StoragePort} from '../src/work/store.ts';
import * as studyFiles from '../src/reader/study-session.ts';

const workId = '20261130000000-work001';
const workspace: ReaderWorkspace = {
  schemaVersion: 1, workspaceId: '20261130000000-space01', sourceDocumentId: '20261130000000-source1',
  containerId: '20261130000000-folder1', notesDocumentId: '20261130000000-notes01',
  outlineMapDocumentId: '20261130000000-map0001', title: '边读边记', sourceTitle: '为什么要分散练习',
  defaultAgent: null, state: 'ready',
};
const sourceId = workspace.sourceDocumentId;
const agent: WorkMapChoice = {
  name: '阅读助手', agentId: 'reader', connectionId: 'hermes-a2a-local',
  profile: 'local', identity: 'a'.repeat(64), installId: null,
};
const otherAgent: WorkMapChoice = {...agent, name: '另一个助手', agentId: 'other', identity: 'b'.repeat(64)};
const firstOp = '30000000-0000-4000-8000-000000000001', nextOp = '30000000-0000-4000-8000-000000000002';
const cards: ReviewRun['cards'] = [
  {kind: 'recall', question: '分散练习指什么？', answer: '把练习分布在多个时段。', passage: 'P1', quote: '练习分布在一周内的多个时段。'},
  {kind: 'apply', question: '下周可以怎样安排练习？', answer: '分到周一、三、五。', passage: 'P2', quote: '例子中选择了周一、三、五。'},
];
function deck(patch: Partial<ReviewRun> = {}): ReviewRun {
  return {state: 'ready', workId, sourceId, workspaceId: workspace.workspaceId, sourceTitle: workspace.sourceTitle,
    sourceDigest: 'd'.repeat(64), operationId: firstOp, agent, cards, ratings: [null, null], ...patch};
}
function pending(patch: Partial<ReviewRun> = {}): ReviewRun {
  return deck({state: 'pending', cards: [], ratings: [], ...patch});
}
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return {promise, resolve};
}

test('generation shows real preparation stages and elapsed waiting, then removes the indicator on ready',async t=>{
  t.mock.timers.enable({apis:['Date','setInterval'],now:100000});
  const done=deferred<ReviewRun>();let progress:((phase:any)=>void)|undefined;
  const h=fixture(t,null,{generate:async(_w,_s,_a,options)=>{progress=options?.onProgress;progress?.('material');return done.promise;}});
  await tick();assert.match(h.q('generation-stage')!.textContent!,/准备资料/);
  progress?.('request');t.mock.timers.tick(65000);
  assert.match(h.q('generation-elapsed')!.textContent!,/1:05/);
  assert.match(h.q('generation-stage')!.textContent!,/等待模型返回/);
  assert.doesNotMatch(h.q('generation')!.textContent!,/\d+%|预计.*秒|生成完成/);
  progress?.('validate');assert.match(h.q('generation-stage')!.textContent!,/核对题卡/);
  done.resolve(deck());await tick();assert.ok(h.q('question'));assert.equal(h.q('generation')?.hidden,true);
});

test('an uncertain receipt displays bounded automatic checks and preserves the same operation without resubmission',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout','setInterval'],now:100000});
  const h=fixture(t,pending());await tick();
  assert.match(h.q('generation-stage')!.textContent!,/尚未确认/);
  assert.match(h.q('generation-checks')!.textContent!,/已核对 1 次/);
  assert.match(h.q('generation-checks')!.textContent!,/3 秒后/);
  for(const ms of [3000,6000,12000]){t.mock.timers.tick(ms);await tick();}
  assert.deepEqual(h.inspections,[firstOp,firstOp,firstOp,firstOp]);assert.equal(h.requests.length,0);
  assert.match(h.q('generation-checks')!.textContent!,/已核对 4 次.*自动核对已暂停/);
  assert.match(h.q('generation-elapsed')!.textContent!,/本次查看/);
  h.button('close').click();t.mock.timers.tick(60000);await tick();
  assert.equal(h.q('generation'),null);assert.equal(h.inspections.length,4);
});

function fixture(t: TestContext, initial: ReviewRun | null, overrides: Partial<ReviewPort> = {}, resolver?: (service: ReviewPort) => ReaderReviewPanelOptions['resolveScope'], openGenerationSettings?: ReaderReviewPanelOptions['openGenerationSettings'] | null, study: Partial<Pick<ReaderReviewPanelOptions,'studyStorage'|'noteWrite'|'noteTitle'|'workspace'|'locateEvidence'|'consentedModel'>> = {}) {
  const dom = new JSDOM('<main class="hermes-reader"><button id="entry">读完，开始复习</button><textarea id="editor">正在编辑</textarea></main>');
  const doc = dom.window.document, host = doc.querySelector('main')!, entry = doc.querySelector<HTMLButtonElement>('#entry')!;
  let saved = initial, current = true, closed = 0, flushed = 0, notesCaptured = false;
  const requests: Array<{agent: string; identity: string; replaces?: string; current: () => boolean}> = [];
  const inspections: string[] = [], ratings: Array<[number, string]> = [], settings: HTMLElement[] = [];
  const generationSettings: Array<[string, HTMLElement]> = [];
  let catalogReads = 0;
  const service: ReviewPort = {
    read: async (work, source) => {assert.equal(work, workId); assert.equal(source, sourceId); return saved;},
    agents: async work => {assert.equal(work, workId); catalogReads++; return [agent];},
    preferredAgent: async () => agent,
    generate: async (work, origin, choice, options) => {
      assert.equal(work, workId); assert.equal(origin, workspace);
      assert.ok(options?.isCurrent?.());
      await options?.beforeCapture?.();
      requests.push({agent: choice.agentId, identity:choice.identity, replaces: options?.replaceOperationId, current: options!.isCurrent!});
      return saved = deck({operationId: options?.replaceOperationId ? nextOp : firstOp, agent: choice, ...(notesCaptured ? {reviewVersion:3,notesDocumentId:workspace.notesDocumentId,notesDigest:'c'.repeat(64)} : {})});
    },
    inspect: async (work, source, operation) => {
      assert.equal(work, workId); assert.equal(source, sourceId); inspections.push(operation); return saved!;
    },
    rate: async (work, source, operation, index, rating) => {
      assert.equal(work, workId); assert.equal(source, sourceId); assert.equal(operation, saved?.operationId);
      ratings.push([index, rating]);
      const next = [...saved!.ratings]; next[index] = rating;
      return saved = {...saved!, ratings: next};
    },
    ...overrides,
  };
  entry.focus();
  const panel = new ReaderReviewPanel({
    host, workspace, workId, service, resolveScope: resolver?.(service), beforeCapture: async notes => {flushed++;notesCaptured=!!notes;}, isCurrent: () => current,
    onClose: () => {closed++; entry.focus();}, openSettings: element => {settings.push(element);},
    openGenerationSettings: openGenerationSettings===null ? undefined : (kind, source) => {generationSettings.push([kind,source]);openGenerationSettings?.(kind,source);},
    ...study,
  });
  t.after(() => {panel.dispose(); dom.window.close();});
  const q = <T extends HTMLElement = HTMLElement>(name: string) => host.querySelector<T>('[data-reader-review-' + name + ']');
  const button = (name: string) => {const element = q<HTMLButtonElement>(name); assert.ok(element, name); return element;};
  return {doc, host, panel, q, button, entry, requests, inspections, ratings, settings, generationSettings,
    get flushed() { return flushed; }, get closed() { return closed; }, get catalogReads() { return catalogReads; },
    deactivate() { current = false; }, event: (key: string, shiftKey = false) => new dom.window.KeyboardEvent('keydown', {key, shiftKey, bubbles: true, cancelable: true}),
  };
}

test('one click opens the article and uses the verified Work reading model after capture', async t => {
  const h = fixture(t, null);
  assert.equal(h.q('title')?.textContent, workspace.sourceTitle);
  assert.equal(h.q('panel')?.getAttribute('role'), 'dialog');
  await tick();
  assert.deepEqual(h.requests.map(r => r.agent), ['reader']);
  assert.equal(h.flushed, 1);
  assert.equal(h.q('question')?.textContent, cards[0].question);
  assert.ok(h.requests[0].current());
  h.panel.dispose();
  assert.equal(h.requests[0].current(), false);
});

const choice = {...cards[0], format:'choice' as const, takeaway:'把重复练习分开安排。',
  choices:['集中一次练完','分成多个时段','只练习一次'] as [string,string,string], correctIndex:1 as const};
const brief = {...cards[1],format:'brief' as const,takeaway:'把练习安排在不同日子。'};
const mixedDeck = () => deck({reviewVersion:4,cards:[choice,brief],ratings:[null,null]});
function privateStorage(){
  const values = new Map<string,unknown>();
  const storage:StoragePort = {loadData:key=>structuredClone(values.get(key)),saveData:(key,value)=>{values.set(key,structuredClone(value));}};
  return {storage,values};
}
function answerInput(node:HTMLTextAreaElement,text:string) {
  node.value=text;
  node.dispatchEvent(new node.ownerDocument.defaultView!.Event('input',{bubbles:true}));
}

test('one press checks a choice, keeps evidence folded and records an objective result only on Next',async t=>{
  const h=fixture(t,mixedDeck());
  await tick();
  const buttons=h.host.querySelectorAll<HTMLButtonElement>('button[data-reader-review-choice]');
  assert.deepEqual(Array.from(buttons,b=>b.textContent),choice.choices);
  assert.equal(h.q('answer'),null);assert.equal(h.q('correct'),null);
  buttons[0].click();
  assert.match(h.q('choice-feedback')!.textContent!,/再看看|再看一眼|答错|待巩固/);
  assert.equal(h.q('correct')?.textContent,choice.choices[1]);
  assert.equal(h.q('answer')?.textContent,choice.answer);
  const evidence=h.q<HTMLDetailsElement>('evidence')!;
  assert.equal(evidence.open,false);assert.equal(evidence.querySelector('blockquote')?.textContent,choice.quote);
  assert.equal(h.q('known'),null);assert.equal(h.q('again'),null);assert.deepEqual(h.ratings,[]);
  h.button('next').click();await tick();
  assert.deepEqual(h.ratings,[[0,'again']]);
  assert.equal(h.q('question')?.textContent,brief.question);
  assert.equal(h.q<HTMLDetailsElement>('writing')?.open,false);
  h.button('reveal').click();h.button('known').click();await tick();
  h.button('revisit').click();h.host.querySelectorAll<HTMLButtonElement>('button[data-reader-review-choice]')[1].click();
  assert.match(h.q('choice-feedback')!.textContent!,/答对/);
  assert.match(h.button('next').textContent!,/完成/);
  h.button('next').click();await tick();
  assert.deepEqual(h.ratings,[[0,'again'],[1,'known'],[0,'known']]);
  assert.ok(h.q('result'));assert.equal(h.q('revisit'),null);
});

test('a five-card legacy set stops at three, explicitly continues with the remaining two, and bounds repeat rounds',async t=>{
  const oldCards=Array.from({length:5},(_,i)=>({...cards[i%2],question:'旧题 '+i}));
  const h=fixture(t,deck({cards:oldCards,ratings:[null,null,null,null,null]}));
  await tick();
  async function rateAt(i:number) {
    assert.equal(h.q('question')?.textContent,oldCards[i].question);
    assert.equal(h.q('choice'),null);
    h.button('reveal').click();h.button('again').click();await tick();
  }
  assert.match(h.q('progress')!.textContent!,/1 \/ 3/);
  await rateAt(0);await rateAt(1);await rateAt(2);
  assert.ok(h.q('result'));assert.ok(!h.q('question'));
  h.button('continue').click();assert.match(h.q('progress')!.textContent!,/1 \/ 2/);
  await rateAt(3);await rateAt(4);
  assert.equal(h.q('continue'),null);
  h.button('revisit').click();await rateAt(0);await rateAt(1);await rateAt(2);
  assert.ok(h.q('result'));h.button('continue').click();await rateAt(3);await rateAt(4);
  assert.equal(h.q('continue'),null);
  assert.deepEqual(h.ratings.map(r=>r[0]),[0,1,2,3,4,0,1,2,3,4]);
});

test('closing and reopening restores an ungraded choice, a private draft and the exact repeated card without a generation',async t=>{
  const {storage,values}=privateStorage();
  const show=(run:ReviewRun, other?:Partial<ReaderWorkspace>)=>fixture(t,run,{},undefined,undefined,{studyStorage:storage,workspace:{...workspace,...other}});
  const first=show(mixedDeck());await tick();
  first.host.querySelectorAll<HTMLButtonElement>('button[data-reader-review-choice]')[0].click();
  first.button('close').click();await tick();
  const same=show(mixedDeck());await tick();
  assert.ok(same.q('choice-feedback'));assert.equal(same.q('correct')?.textContent,choice.choices[1]);
  assert.equal(same.requests.length,0);assert.equal(same.ratings.length,0);
  const other=show(mixedDeck(),{linkedNotesDocumentId:'20261130000000-other01'});await tick();
  assert.ok(other.q('choice'));assert.equal(other.q('answer'),null);
  same.button('next').click();await tick();
  const response=same.q<HTMLTextAreaElement>('response')!;
  answerInput(response,'这是我自己的练习计划。');same.button('close').click();await tick();
  const saved=mixedDeck();saved.ratings=['again',null];
  const draft=show(saved);await tick();
  assert.equal(draft.q('question')?.textContent,brief.question);
  assert.equal(draft.q<HTMLTextAreaElement>('response')?.value,'这是我自己的练习计划。');
  assert.equal(draft.q('answer'),null);
  assert.equal(values.size,1);const stored=JSON.stringify(Array.from(values.values()));
  assert.ok(stored.includes('这是我自己的练习计划。'));assert.ok(!stored.includes(choice.quote));assert.ok(!stored.includes(brief.answer));
  draft.button('reveal').click();draft.button('known').click();await tick();
  draft.button('revisit-all').click();draft.host.querySelectorAll<HTMLButtonElement>('button[data-reader-review-choice]')[1].click();
  draft.button('next').click();await tick();draft.button('close').click();await tick();
  const finished=mixedDeck();finished.ratings=['known','known'];
  const again=show(finished);await tick();
  assert.equal(again.q('question')?.textContent,brief.question);
  assert.equal(again.q('answer'),null);assert.equal(again.q<HTMLTextAreaElement>('response')?.value,'');
});

test('a second panel cannot overwrite a newer answer draft and a failed pause keeps the local text available',async t=>{
  const {storage,values}=privateStorage();
  const run=deck({cards:[brief],ratings:[null],reviewVersion:4});
  const show=()=>fixture(t,run,{},undefined,undefined,{studyStorage:storage});
  const first=show(),other=show();await tick();
  answerInput(first.q<HTMLTextAreaElement>('response')!,'第一窗口的回答');first.button('close').click();await tick();
  answerInput(other.q<HTMLTextAreaElement>('response')!,'第二窗口的草稿');other.button('close').click();await tick();
  assert.ok(other.q('panel'));assert.equal(other.q<HTMLTextAreaElement>('response')?.value,'第二窗口的草稿');
  assert.match(other.q('status')!.textContent!,/未保存|变化|其他窗口/);
  const saved=JSON.stringify(Array.from(values.values()));assert.ok(saved.includes('第一窗口的回答'));assert.ok(!saved.includes('第二窗口的草稿'));
  other.button('leave-unsaved').click();await tick();
  assert.equal(other.q('panel'),null);assert.equal(JSON.stringify(Array.from(values.values())),saved);
});

test('a confirmed note uses the reader’s own preview and selected section, cancel and save return to the same revealed card',async t=>{
  const writes:Array<[number,string,string]>=[];
  const h=fixture(t,mixedDeck(),{},undefined,undefined,{noteTitle:'我的课程札记',noteWrite:{
    list:async()=>[{id:'a',text:'概念',sourceHeadingId:null},{id:'b',text:'我的计划',sourceHeadingId:null}],
    selected:()=>'b', save:async(run,index,id,body,current)=>{assert.equal(run.operationId,firstOp);assert.ok(current());writes.push([index,id,body]);},
  }});
  await tick();h.host.querySelectorAll<HTMLButtonElement>('button[data-reader-review-choice]')[1].click();
  h.button('write-note').click();await tick();
  assert.match(h.q('note-target')!.textContent!,/我的课程札记/);
  assert.equal(h.q<HTMLSelectElement>('note-heading')?.value,'b');
  assert.equal(h.q<HTMLTextAreaElement>('note-text')?.value,'');assert.ok(h.button('note-preview').disabled);
  answerInput(h.q<HTMLTextAreaElement>('note-text')!,'我打算在周三复习。');
  h.button('note-preview').click();
  assert.ok(h.q('note-confirm'));assert.deepEqual(writes,[]);
  assert.match(h.q('body')!.textContent!,/我的计划/);assert.match(h.q('body')!.textContent!,/我打算在周三复习/);
  h.button('note-cancel').click();assert.equal(h.q('question')?.textContent,choice.question);assert.ok(h.q('next'));assert.deepEqual(writes,[]);
  h.button('write-note').click();await tick();
  assert.equal(h.q<HTMLTextAreaElement>('note-text')?.value,'我打算在周三复习。');
  h.button('note-preview').click();h.button('note-confirm').click();await tick();
  assert.deepEqual(writes,[[0,'b','我打算在周三复习。']]);assert.ok(h.q('next'));assert.equal(h.q('question')?.textContent,choice.question);
  assert.deepEqual(h.ratings,[]);assert.equal(h.q('write-note'),null);
});

test('missing sections and a changed note target cannot write or move the study cursor',async t=>{
  const headings=deferred<{id:string;text:string;sourceHeadingId:null}[]>();let saved=0;
  const api={list:()=>headings.promise,selected:()=>null,save:async()=>{saved++;}};
  const h=fixture(t,deck(),{},undefined,undefined,{noteWrite:api});
  const stale=fixture(t,deck(),{},undefined,undefined,{noteWrite:api});
  await tick();h.button('reveal').click();stale.button('reveal').click();h.button('write-note').click();stale.button('write-note').click();
  stale.deactivate();headings.resolve([]);await tick();
  assert.match(h.q('status')!.textContent!,/章节/);assert.equal(h.q('note-confirm'),null);
  h.button('note-cancel').click();assert.equal(h.q('question')?.textContent,cards[0].question);
  assert.equal(stale.q('note-confirm'),null);assert.equal(saved,0);assert.deepEqual(h.ratings,[]);
});

test('combined study locates only the requested citation after saving, retaining the revealed card when location fails',async t=>{
  const {storage,values}=privateStorage();const calls:string[]=[];
  const combined=deck({reviewVersion:5,notesDocumentId:workspace.notesDocumentId,notesDigest:'c'.repeat(64),
    cards:[{...choice,support:{passage:'N4',quote:'在早班前留一段练习时间。'}}],ratings:[null]});
  const h=fixture(t,combined,{},service=>async()=>({service,includesNotes:true,saved:combined}),undefined,{
    studyStorage:storage,locateEvidence:async(run,i,passage,current)=>{
      assert.equal(run.operationId,firstOp);assert.equal(i,0);assert.ok(current());calls.push(passage);
      assert.ok(JSON.stringify([...values.values()]).includes('"choice":1'));
      if(passage==='P1')throw Error('同一引句出现两次');
    }
  });
  await tick();h.host.querySelectorAll<HTMLButtonElement>('button[data-reader-review-choice]')[1].click();
  const evidence=h.q<HTMLDetailsElement>('evidence')!;
  const locations=evidence.querySelectorAll<HTMLButtonElement>('button[data-reader-review-locate]');
  assert.deepEqual(Array.from(locations,button=>button.textContent),['定位原文','定位笔记']);
  evidence.querySelector('summary')!.click();locations[0].click();await tick();
  assert.match(h.q('status')!.textContent!,/出现两次/);assert.equal(evidence.open,true);
  assert.equal(h.q('support-quote')?.textContent,combined.cards[0].support?.quote);
  locations[1].click();await tick();
  assert.deepEqual(calls,['P1','N4']);assert.equal(h.q('panel'),null);assert.deepEqual(h.ratings,[]);assert.equal(h.requests.length,0);
});

test('reopening after a grade response is lost advances once when the authoritative deck contains the requested result',async t=>{
  const {storage}=privateStorage();const original=mixedDeck();let rated=0;
  const first=fixture(t,original,{rate:async()=>{rated++;original.ratings[0]='again';throw Error('回执丢失');}},undefined,undefined,{studyStorage:storage});
  await tick();first.host.querySelectorAll<HTMLButtonElement>('button[data-reader-review-choice]')[0].click();
  first.button('next').click();await tick();assert.match(first.q('status')!.textContent!,/回执丢失/);
  first.button('close').click();await tick();const resumed=fixture(t,original,{},undefined,undefined,{studyStorage:storage});await tick();
  assert.equal(rated,1);assert.equal(resumed.q('question')?.textContent,brief.question);
  assert.deepEqual(resumed.ratings,[]);assert.deepEqual(resumed.requests,[]);
});

test('unverified scratch storage keeps a choice visible and prevents grading or navigation until rechecked',async t=>{
  let reliable=false;const saved=privateStorage();const storage:StoragePort={loadData:saved.storage.loadData,
    saveData:(key,value)=>reliable?saved.storage.saveData(key,value):undefined};
  let located=0;const h=fixture(t,mixedDeck(),{},undefined,undefined,{studyStorage:storage,locateEvidence:async()=>{located++;}});
  await tick();h.host.querySelectorAll<HTMLButtonElement>('button[data-reader-review-choice]')[1].click();await tick();
  assert.match(h.q('status')!.textContent!,/未保存|核验/);
  h.button('next').click();await tick();assert.equal(h.ratings.length,0);assert.ok(h.q('choice-feedback'));
  h.q<HTMLDetailsElement>('evidence')!.open=true;h.button('locate').click();await tick();
  assert.equal(located,0);assert.ok(h.q('panel'));
  reliable=true;h.button('next').click();await tick();assert.deepEqual(h.ratings,[[0,'known']]);
});

test('Escape during Chinese composition keeps the note editor open, then Escape cancels to the revealed question',async t=>{
  let saves=0;
  const h=fixture(t,deck(),{},undefined,undefined,{noteWrite:{
    list:async()=>[{id:'b',text:'笔记正文',sourceHeadingId:null}],selected:()=>null,save:async()=>{saves++;}
  }});
  await tick();h.button('reveal').click();h.button('write-note').click();await tick();
  const input=h.q<HTMLTextAreaElement>('note-text')!;
  input.dispatchEvent(new h.doc.defaultView!.Event('compositionstart',{bubbles:true}));
  input.dispatchEvent(h.event('Escape'));assert.equal(h.q('note-text'),input);
  input.value='我的中文回答';
  input.dispatchEvent(new h.doc.defaultView!.Event('compositionend',{bubbles:true}));
  input.dispatchEvent(h.event('Escape'));assert.equal(h.q('question')?.textContent,cards[0].question);
  assert.equal(h.q<HTMLTextAreaElement>('response')?.value,'我的中文回答');assert.equal(saves,0);assert.ok(h.q('known'));
});

test('a confirmed note does not reach native storage if another panel already advanced its saved question',async t=>{
  const {storage}=privateStorage();let saves=0;
  const run=deck(),args={studyStorage:storage,noteWrite:{
    list:async()=>[{id:'b',text:'笔记正文',sourceHeadingId:null}],selected:()=>null,save:async()=>{saves++;}
  }};
  const initial=fixture(t,run,{},undefined,undefined,args);await tick();
  answerInput(initial.q<HTMLTextAreaElement>('response')!,'我的原有回答');initial.button('reveal').click();await tick();
  const other=fixture(t,run,{},undefined,undefined,args);await tick();
  initial.button('write-note').click();await tick();initial.button('note-preview').click();
  other.button('known').click();await tick();
  initial.button('note-confirm').click();await tick();
  assert.equal(saves,0);assert.ok(initial.q('note-confirm'));assert.match(initial.q('status')!.textContent!,/变化|其他窗口/);
});

test('disposing a tab flushes an uncommitted draft and the plugin drain waits for its checked write, including failures',async t=>{
  assert.equal(typeof studyFiles.flushStudyWrites,'function');
  for (const fail of [false,true]) {
    const writing=deferred<void>(),finish=deferred<void>(),saved=privateStorage();
    const storage:StoragePort={loadData:saved.storage.loadData,saveData:async(key,value)=>{
      writing.resolve();await finish.promise;
      if(fail)throw Error('无法写入本地文件');
      await saved.storage.saveData(key,value);
    }};
    const h=fixture(t,deck(),{},undefined,undefined,{studyStorage:storage});await tick();
    answerInput(h.q<HTMLTextAreaElement>('response')!,'切换标签时还在编辑的文字');h.panel.dispose();
    let ended=false;const drain=studyFiles.flushStudyWrites(storage).finally(()=>{ended=true;});
    await writing.promise;await tick();assert.equal(ended,false);finish.resolve();
    if(fail)await assert.rejects(drain,/无法写入本地文件/);
    else {await drain;assert.ok(JSON.stringify([...saved.values.values()]).includes('切换标签时还在编辑的文字'));}
  }
});

test('a late check of our own uncertain write lets a newer draft save after a temporary readback failure',async t=>{
  const saved=privateStorage();let failNext=false;
  const storage:StoragePort={loadData:key=>{if(failNext){failNext=false;throw Error('读取超时');}return saved.storage.loadData(key);},
    saveData:(key,value)=>{saved.storage.saveData(key,value);failNext=true;}};
  const h=fixture(t,deck(),{},undefined,undefined,{studyStorage:storage});await tick();
  answerInput(h.q<HTMLTextAreaElement>('response')!,'第一稿');h.button('close').click();await tick();
  assert.ok(h.q('panel'));assert.match(h.q('status')!.textContent!,/未保存|读取超时/);
  storage.saveData=saved.storage.saveData;
  answerInput(h.q<HTMLTextAreaElement>('response')!,'第二稿');h.button('close').click();await tick();
  assert.equal(h.q('panel'),null);assert.ok(JSON.stringify([...saved.values.values()]).includes('第二稿'));
});

test('a progress-only reread preserves the typed response if the original deck disappears and cannot generate a new one',async t=>{
  let history:ReviewRun|null=deck();
  const h=fixture(t,history,{read:async()=>history,rate:async()=>{throw Error('另一窗口已更改原任务');}});
  await tick();answerInput(h.q<HTMLTextAreaElement>('response')!,'此次阅读的回答');
  h.button('reveal').click();h.button('known').click();await tick();history=null;
  h.button('retry').click();await tick();
  assert.equal(h.catalogReads,0);assert.equal(h.requests.length,0);
  assert.equal(h.q<HTMLTextAreaElement>('response')?.value,'此次阅读的回答');
  assert.equal(h.q('question')?.textContent,cards[0].question);assert.match(h.q('status')!.textContent!,/找不到|已变化/);
});

test('a slow note chapter lookup can be cancelled and its late options cannot replace the current card',async t=>{
  const headings=deferred<{id:string;text:string;sourceHeadingId:null}[]>();
  const h=fixture(t,deck(),{},undefined,undefined,{noteWrite:{list:()=>headings.promise,selected:()=>null,save:async()=>{}}});
  await tick();h.button('reveal').click();h.button('write-note').click();
  h.button('note-cancel').click();assert.equal(h.q('question')?.textContent,cards[0].question);
  h.button('known').click();await tick();headings.resolve([{id:'w',text:'晚返回的章节',sourceHeadingId:null}]);await tick();
  assert.equal(h.q('question')?.textContent,cards[1].question);assert.equal(h.q('note-heading'),null);
});

test('a distilled point and its two passage quotes are hidden until the saved question is revealed', async t => {
  const takeaway = '间隔练习把学习分散到多天，具体日期可以按课程安排。';
  const support = {passage: 'P3', quote: '周一、三、五是示例，日期由课程表决定。'};
  const card = {...cards[0], takeaway, support};
  const h = fixture(t, deck({reviewVersion: 2, cards: [card], ratings: [null]}));
  await tick();
  for (const text of [card.answer, takeaway, card.quote, support.quote]) assert.ok(!h.q('panel')!.textContent!.includes(text));
  h.button('reveal').click();
  assert.equal(h.q('answer')?.textContent, card.answer);
  assert.equal(h.q('takeaway-label')?.textContent, 'AI 提炼要点');
  assert.equal(h.q('takeaway')?.textContent, takeaway);
  assert.equal(h.q('quote')?.textContent, card.quote);
  assert.match(h.q('quote-label')!.textContent!, /P1/);
  assert.equal(h.q('support-quote')?.textContent, support.quote);
  assert.match(h.q('support-label')!.textContent!, /P3/);
  assert.equal(h.catalogReads, 0);
  assert.equal(h.requests.length, 0);
  h.button('known').click();await tick();
  h.button('revisit-all').click();
  assert.equal(h.q('takeaway'), null);
  assert.equal(h.q('support-quote'), null);
});

test('a short point identical to the answer appears once and legacy cards have only their own evidence', async t => {
  const card = {...cards[0], takeaway: cards[0].answer};
  const h = fixture(t, deck({reviewVersion: 2, cards: [card], ratings: [null]}));
  const legacy = fixture(t, deck());
  await tick();
  h.button('reveal').click(); legacy.button('reveal').click();
  assert.equal(h.q('takeaway'), h.q('answer'));
  assert.match(h.q('answer-label')!.textContent!, /AI 提炼要点/);
  assert.equal(h.q('details')!.textContent!.split(card.answer).length, 2);
  assert.equal(h.q('support-quote'), null);
  assert.equal(legacy.q('answer')?.textContent, cards[0].answer);
  assert.equal(legacy.q('quote')?.textContent, cards[0].quote);
  assert.equal(legacy.q('takeaway'), null);
  assert.ok(!legacy.q('panel')!.textContent!.includes('AI 提炼要点'));
  assert.equal(legacy.button('regenerate').textContent, '提炼本文要点，重新出题');
  legacy.button('regenerate').click();
  assert.equal(legacy.requests.length, 0);
  legacy.button('cancel-replace').click();
  assert.equal(legacy.q('quote')?.textContent, cards[0].quote);
});

test('an unconfigured, conflicting or unsupported review model opens the common picker even for a sole target', async t => {
  for (const preference of [
    {agent:null,inherited:false},
    {agent:null,inherited:false,conflict:{map:agent,review:otherAgent}},
    {agent:null,inherited:false,unavailable:otherAgent},
    {agent:{...agent,profile:'old'},inherited:true},
  ]) {
    const h=fixture(t,null,{agentPreference:async()=>preference});
    await tick();
    assert.equal(h.requests.length,0); assert.equal(h.flushed,0); assert.equal(h.q('agent'),null);
    const settings=h.button('generation-settings');
    assert.equal(settings.textContent,'选择阅读模型');
    settings.click(); await tick();
    assert.deepEqual(h.generationSettings,[['review',settings]]);assert.equal(h.flushed,0);
    if ('unavailable' in preference) assert.match(h.q('status')!.textContent!,/另一个助手/);
    if ('conflict' in preference) assert.match(h.q('status')!.textContent!,/不同|不一致|冲突/);
  }
});

test('a verified API or a legacy model borrowed for notes discloses its material before an authorized send',async t=>{
  const api={...agent,connectionId:'reader-model-api',agentId:'reader-api',profile:'example/model',name:'API · study.example'};
  for (const [target,inherited,notes] of [[api,false,false],[api,true,false],[agent,true,true],[api,true,true]] as const) {
    const h=fixture(t,null,{agents:async()=>[target],agentPreference:async()=>({agent:target,inherited})},
      notes ? service=>async()=>({service,includesNotes:true}) : undefined);
    await tick();
    if(inherited) {
      assert.equal(h.requests.length,0);assert.equal(h.flushed,0);
      assert.equal(h.q('agent'),null);
      const destination=h.q('destination')!.textContent!;
      assert.ok(destination.includes(target.name));
      if(notes)assert.match(destination,/原文.*笔记/);
      h.button('generate').click();await tick();
    }
    assert.deepEqual(h.requests.map(r=>r.identity),[target.identity]);
  }
});

test('a standalone service can still select its own target when it has no shared model picker', async t=>{
  const h=fixture(t,null,{agents:async()=>[agent,otherAgent],preferredAgent:undefined},undefined,null);
  await tick();
  assert.equal(h.requests.length,0);
  const picker=h.q<HTMLSelectElement>('agent')!;
  picker.value=otherAgent.identity; picker.dispatchEvent(new h.doc.defaultView!.Event('change'));
  h.button('generate').click();await tick();
  assert.deepEqual(h.requests.map(r=>r.identity),[otherAgent.identity]);
});

test('review generation settings recover an empty catalog and preselect the saved default without submitting', async t => {
  let agents: WorkMapChoice[] = [], preference: WorkMapChoice | null = null;
  const h = fixture(t, null, {agents: async () => agents, preferredAgent: async () => preference});
  await tick();
  const settings = h.button('generation-settings');
  assert.equal(settings.textContent, '选择阅读模型');
  settings.click();
  assert.deepEqual(h.generationSettings, [['review', settings]]);
  assert.equal(h.q('agent'), null);
  agents = [agent, otherAgent]; preference = otherAgent;
  h.panel.generationPreferenceChanged();
  await tick();
  assert.equal(h.q('agent'),null); assert.match(h.q('destination')!.textContent!,/另一个助手/);
  assert.equal(h.requests.length, 0);
  assert.equal(h.flushed, 0);
  const start=h.button('generate');
  start.click(); start.click(); await tick();
  assert.deepEqual(h.requests.map(request => request.agent), ['other']);
});

test('review generation settings preserve the current answer and the original operation under inspection', async t => {
  const ready = fixture(t, deck());
  const waiting = fixture(t, pending());
  await tick();
  const response = ready.q<HTMLTextAreaElement>('response')!;
  response.value = '先写下的想法';
  ready.button('generation-settings').click(); waiting.button('generation-settings').click();
  ready.panel.generationPreferenceChanged(); waiting.panel.generationPreferenceChanged();
  await tick();
  assert.equal(ready.q('response'), response);
  assert.equal(response.value, '先写下的想法');
  assert.equal(ready.q('question')!.textContent, cards[0].question);
  assert.equal(ready.catalogReads + waiting.catalogReads, 0);
  assert.deepEqual(waiting.inspections, [firstOp]);
  assert.deepEqual([...ready.requests, ...waiting.requests], []);
});

test('an unreadable Work choice cannot fall through to the sole review target', async t => {
  const h = fixture(t, null, {preferredAgent:async()=>{throw Error('配对已更改');}});
  await tick();
  assert.equal(h.requests.length,0);assert.equal(h.q('agent'),null);
  assert.match(h.q('status')!.textContent!,/配对已更改/);
  assert.equal(h.button('generation-settings').textContent,'选择阅读模型');
});

test('a settings save overtaking an older catalog read cannot submit its stale default', async t => {
  const oldCatalog = deferred<WorkMapChoice[]>();
  let reads = 0, preferred = agent;
  const h = fixture(t, null, {agents: () => ++reads === 1 ? oldCatalog.promise : Promise.resolve([otherAgent]),
    preferredAgent: async () => preferred});
  await tick();
  preferred = otherAgent;
  h.panel.generationPreferenceChanged();
  await tick();
  assert.equal(h.q('agent'),null); assert.match(h.q('destination')!.textContent!,/另一个助手/);
  h.button('generate').click(); await tick();
  assert.deepEqual(h.requests.map(request => request.agent), ['other']);
  oldCatalog.resolve([agent]); await tick();
  assert.equal(h.q('question')!.textContent, cards[0].question);
  assert.deepEqual(h.requests.map(request => request.agent), ['other']);
});

test('a preference change while loading the initial article offers the new default without starting a request', async t => {
  const history = deferred<ReviewRun|null>();
  const h = fixture(t,null,{read:()=>history.promise,preferredAgent:async()=>agent});
  h.panel.generationPreferenceChanged();
  history.resolve(null); await tick();
  assert.equal(h.requests.length, 0);
  assert.equal(h.q('agent'),null); assert.match(h.q('destination')!.textContent!,/阅读助手/);
  assert.equal(h.button('generate').disabled,false);
});

for (const stage of ['history','catalog'] as const) {
  test('opening settings during '+stage+' lookup waits for explicit generation even after closing without saving', async t => {
    const history = deferred<ReviewRun|null>(), catalog = deferred<WorkMapChoice[]>();
    const h = fixture(t,null,{
      read:()=>stage==='history'?history.promise:Promise.resolve(null),
      agents:()=>stage==='catalog'?catalog.promise:Promise.resolve([agent]),
      preferredAgent:async()=>agent,
    },undefined,(kind,source)=>{
      new ReaderGenerationSettings({source,workId,workTitle:'合成工作区',initialPurpose:kind,listWorks:async()=>[]});
    });
    await tick();
    const settings=h.button('generation-settings');
    settings.click();
    const close=h.doc.querySelector<HTMLButtonElement>('[data-reader-generation-close]')!;
    assert.ok(close?.isConnected);
    history.resolve(null);catalog.resolve([agent]);await tick();
    assert.ok(close.isConnected);
    assert.equal(h.requests.length,0);
    assert.equal(h.flushed,0);
    close.click();await tick();
    assert.equal(h.doc.activeElement,settings);
    assert.equal(h.requests.length,0);
    assert.equal(h.q('agent'),null); assert.match(h.q('destination')!.textContent!,/阅读助手/);
    const start=h.button('generate');
    start.click();start.click();await tick();
    assert.deepEqual(h.requests.map(request=>request.agent),[agent.agentId]);
    assert.equal(h.flushed,1);
  });
}

test('opening settings during an issued review generation or pending-history lookup retains the original operation', async t => {
  const receipt=deferred<ReviewRun>(),history=deferred<ReviewRun|null>();
  let started=0;
  const issued=fixture(t,null,{generate:async()=>{started++;return receipt.promise;}});
  const saved=fixture(t,pending(),{read:()=>history.promise});
  await tick();
  assert.equal(started,1);
  issued.button('generation-settings').click();saved.button('generation-settings').click();
  receipt.resolve(deck());history.resolve(pending());await tick();
  assert.equal(issued.q('question')?.textContent,cards[0].question);
  assert.equal(started,1);
  assert.deepEqual(saved.inspections,[firstOp]);
  assert.equal(saved.requests.length,0);
});

test('retrying an interrupted history read keeps the confirmation required after opening settings', async t => {
  const firstRead=deferred<void>();
  let reads=0;
  const h=fixture(t,null,{read:async()=>{
    if(++reads===1){await firstRead.promise;throw Error('复习记录暂时无法读取');}
    return null;
  }});
  h.button('generation-settings').click();
  firstRead.resolve();await tick();
  assert.equal(h.button('retry').textContent,'重新读取');
  h.button('retry').click();await tick();
  assert.equal(h.requests.length,0);
  assert.equal(h.button('generate').disabled,false);
});

test('offline practice hides answers and other cards until reveal, stores only ratings and revisits difficult cards once per round', async t => {
  const h = fixture(t, deck(), {agents: async () => {throw Error('离线');}});
  await tick();
  const editor = h.doc.querySelector<HTMLTextAreaElement>('#editor')!;
  assert.ok(h.q('progress')?.textContent?.includes('1 / 2'));
  assert.equal(h.q('question')?.textContent, '分散练习指什么？');
  assert.equal(h.q('answer'), null); assert.equal(h.q('quote'), null); assert.equal(h.q('known'), null);
  assert.ok(!h.host.textContent!.includes(cards[0].answer) && !h.host.textContent!.includes(cards[1].question));
  const response = h.q<HTMLTextAreaElement>('response')!;
  response.value = '我先自己写下的回答';
  h.button('reveal').click();
  assert.equal(h.q<HTMLTextAreaElement>('response')?.value, response.value);
  assert.equal(h.q('answer')?.textContent, cards[0].answer);
  assert.equal(h.q('quote')?.textContent, cards[0].quote);
  const again = h.button('again'); again.click(); again.click();
  await tick();
  assert.equal(h.q('question')?.textContent, cards[1].question);
  assert.equal(h.q('answer'), null); assert.equal(h.q<HTMLTextAreaElement>('response')?.value, '');
  h.button('reveal').click(); h.button('known').click(); await tick();
  assert.ok(h.q('result')?.textContent?.includes('1'));
  h.button('revisit').click();
  assert.equal(h.q('question')?.textContent, cards[0].question);
  assert.equal(h.q('answer'), null);
  h.button('reveal').click(); h.button('again').click(); await tick();
  assert.ok(h.q('result'), 'a repeated difficult card finishes its round');
  h.button('revisit').click(); h.button('reveal').click(); h.button('known').click(); await tick();
  assert.ok(h.q('result')); assert.equal(h.q('revisit'), null);
  assert.deepEqual(h.ratings, [[0, 'again'], [1, 'known'], [0, 'again'], [0, 'known']]);
  assert.equal(h.flushed, 0); assert.deepEqual(h.requests, []); assert.deepEqual(h.inspections, []);
  h.button('close').click();
  assert.equal(h.doc.querySelector('#editor'), editor);
  assert.equal(editor.value, '正在编辑'); assert.equal(h.doc.activeElement, h.entry);
});

test('restoring partial progress opens the unanswered card without exposing HTML supplied as content', async t => {
  const unsafe = {...cards[1], question: '<img src=x> 怎么理解？', answer: '<em>回答</em>', quote: '<i>原句</i>'};
  const h = fixture(t, deck({cards: [cards[0], unsafe], ratings: ['known', null]}));
  await tick();
  assert.equal(h.catalogReads, 0);
  assert.equal(h.q('question')?.textContent, unsafe.question);
  assert.equal(h.q('answer'), null);
  h.button('reveal').click();
  assert.equal(h.q('answer')?.textContent, unsafe.answer);
  assert.equal(h.q('quote')?.textContent, unsafe.quote);
  assert.equal(h.q('panel')?.querySelector('img,em,i'), null);
});

test('a completed set can be practised offline in full and deliberately mark a previously known answer as difficult', async t => {
  let changed = false;
  const allKnown = deck({ratings: ['known', 'known']});
  const h = fixture(t, allKnown, {rate: async (_work, _source, _operation, index, rating, _current, expected) => {
    assert.equal(expected, 'known');
    if (index === 0 && rating === 'again') changed = true;
    return deck({ratings: [changed ? 'again' : 'known', 'known']});
  }});
  await tick();
  assert.ok(h.q('result')); assert.equal(h.q('revisit'), null);
  h.button('revisit-all').click();
  assert.equal(h.q('question')?.textContent, cards[0].question); assert.equal(h.q('answer'), null);
  h.button('reveal').click(); h.button('again').click(); await tick();
  assert.equal(h.q('question')?.textContent, cards[1].question);
  h.button('reveal').click(); h.button('known').click(); await tick();
  assert.ok(h.q('result')); assert.ok(h.q('revisit')); assert.ok(changed);
  assert.equal(h.catalogReads, 0); assert.equal(h.requests.length, 0);
});

test('an old or empty Bridge supplies the shared model dialog and a safe refresh', async t => {
  let online = false;
  const h = fixture(t, null, {agents: async () => {if (!online) throw Error('请更新配套 Bridge'); return [agent];}});
  await tick();
  assert.match(h.q('status')!.textContent!, /更新.*Bridge/);
  const settings = h.button('generation-settings'); settings.click();
  assert.deepEqual(h.generationSettings, [['review',settings]]);assert.equal(h.q('settings'),null);
  online = true; h.button('retry').click(); await tick();
  assert.equal(h.requests.length,0);assert.equal(h.flushed,0);
  h.button('generate').click(); await tick();
  assert.deepEqual(h.requests.map(r=>r.identity),[agent.identity]);
});

test('pending operations inspect only their original ID until the reader explicitly confirms replacing an unresolved task', async t => {
  const h = fixture(t, pending());
  await tick();
  assert.deepEqual(h.inspections, [firstOp]); assert.equal(h.requests.length, 0);
  assert.equal(h.q('regenerate'), null);
  const inspect = h.button('inspect'); inspect.click(); inspect.click(); await tick();
  assert.deepEqual(h.inspections, [firstOp, firstOp]);
  h.button('regenerate').click();
  assert.match(h.q('status')!.textContent!, /原任务.*(运行|执行|完成)/);
  h.button('cancel-replace').click();
  assert.equal(h.requests.length, 0);
  h.button('regenerate').click(); h.button('confirm-replace').click(); await tick();
  assert.deepEqual(h.requests.map(r => r.replaces), [firstOp]);
  assert.equal(h.q('question')?.textContent, cards[0].question);
});

test('losing the submission receipt recovers the saved reservation and never auto-sends a replacement', async t => {
  let persisted: ReviewRun | null = null, submissions = 0;
  const inspected: string[] = [];
  const h = fixture(t, null, {
    read: async () => persisted,
    generate: async () => {submissions++; persisted = pending(); throw Error('响应中断');},
    inspect: async (_work, _source, operation) => {inspected.push(operation); return deck();},
  });
  await tick();
  assert.equal(submissions, 1);
  h.button('inspect').click(); await tick();
  assert.deepEqual(inspected, [firstOp]); assert.equal(submissions, 1);
  assert.equal(h.q('question')?.textContent, cards[0].question);
});

test('a rejected run retries only on request, using exactly the rejected operation', async t => {
  const h = fixture(t, pending({state: 'rejected', issue: '原文引文无法核验'}));
  await tick();
  assert.match(h.q('status')!.textContent!, /引文无法核验/);
  assert.equal(h.requests.length, 0); assert.deepEqual(h.inspections, []);
  const retry = h.button('retry'); retry.click(); retry.click(); await tick();
  assert.deepEqual(h.requests.map(r => r.replaces), [firstOp]);
});

test('replacing a usable set requires confirmation; cancel preserves saved progress', async t => {
  const h = fixture(t, deck({ratings: ['known', null]}));
  await tick();
  const regenerate=h.button('regenerate');
  assert.equal(regenerate.closest('details'),null);
  assert.equal(regenerate.parentElement,h.q('footer'));
  assert.match(regenerate.textContent!,/重新出题/);
  regenerate.click(); assert.equal(h.requests.length, 0);
  h.button('cancel-replace').click();
  assert.equal(h.doc.activeElement,regenerate);
  assert.equal(h.q('question')?.textContent, cards[1].question);
  h.button('regenerate').click(); h.button('confirm-replace').click(); await tick();
  assert.deepEqual(h.requests.map(r => r.replaces), [firstOp]);
  assert.equal(h.q('question')?.textContent, cards[0].question);
});

test('a failed replacement can restore the earlier deck and progress offline; an unresolved replacement requires confirmation', async t => {
  for (const state of ['pending', 'rejected'] as const) {
    let restored = 0;
    const earlier = deck({ratings: ['known', null]});
    const h = fixture(t, pending({state, operationId: nextOp, canRestore: true}), {
      inspect: async () => {throw Error('Bridge 离线');},
      restore: async (work, source, operation, current) => {
        assert.equal(work, workId); assert.equal(source, sourceId); assert.equal(operation, nextOp);
        assert.ok(current?.()); restored++;
        return earlier;
      },
    });
    await tick();
    h.button('restore').click();
    if (state === 'pending') {
      assert.equal(restored, 0);
      assert.match(h.q('status')!.textContent!, /任务.*(运行|执行|完成)/);
      h.button('cancel-restore').click(); assert.equal(restored, 0);
      h.button('restore').click(); h.button('confirm-restore').click();
    }
    await tick();
    assert.equal(restored, 1);
    assert.equal(h.q('question')?.textContent, cards[1].question);
    assert.equal(h.catalogReads, 0); assert.equal(h.requests.length, 0);
  }
});

test('an unreadable local record or foreign result never triggers generation or displays a foreign card', async t => {
  const h = fixture(t, null, {read: async () => {throw Error('本地读取失败');}});
  const wrong = fixture(t, pending(), {inspect: async () => deck({sourceId: '20261130000000-source2'})});
  await tick();
  assert.equal(h.catalogReads, 0); assert.ok(h.q('retry'));
  assert.equal(wrong.q('question'), null);
  assert.ok(!wrong.host.textContent!.includes(cards[0].question)); assert.deepEqual(wrong.requests, []);
});

test('a distilled pending task cannot be presented from a legacy response for the same operation', async t => {
  const inspected: string[] = [];
  const h = fixture(t, pending({reviewVersion: 2}), {inspect: async (_work, _source, op) => {
    inspected.push(op);
    return deck();
  }});
  await tick();
  assert.equal(h.q('question'), null);
  assert.match(h.q('status')!.textContent!, /原任务/);
  assert.deepEqual(inspected, [firstOp]);
});

test('a switched source or disposed panel ignores late catalog and task results', async t => {
  const catalog = deferred<WorkMapChoice[]>(), generated = deferred<ReviewRun>();
  const old = fixture(t, null, {agents: async () => catalog.promise});
  let captureCurrent: (() => boolean) | undefined;
  const closing = fixture(t, null, {generate: async (_work, _origin, _agent, options) => {captureCurrent = options?.isCurrent; return generated.promise;}});
  await tick();
  assert.equal(captureCurrent?.(), true);
  old.deactivate(); closing.button('close').click();
  assert.equal(captureCurrent?.(), false);
  catalog.resolve([agent]); generated.resolve(deck()); await tick();
  assert.deepEqual(old.requests, []); assert.equal(old.flushed, 0);
  assert.equal(closing.q('panel'), null); assert.equal(closing.closed, 1);
});

test('a rating failure keeps the revealed card and local response, then an explicit rating can advance', async t => {
  let attempts = 0;
  const h = fixture(t, deck(), {rate: async () => {
    if (++attempts === 1) throw Error('本地保存失败');
    return deck({ratings: ['known', null]});
  }});
  await tick();
  h.q<HTMLTextAreaElement>('response')!.value = '可选草稿';
  h.button('reveal').click(); h.button('known').click(); await tick();
  assert.match(h.q('status')!.textContent!, /保存失败/);
  assert.equal(h.q('answer')?.textContent, cards[0].answer);
  assert.equal(h.q<HTMLTextAreaElement>('response')?.value, '可选草稿');
  h.button('known').click(); await tick();
  assert.equal(h.q('question')?.textContent, cards[1].question);
});

test('Tab cycles inside the dialog; Escape closes once and restores the article control through its owner', async t => {
  const h = fixture(t, deck());
  await tick();
  const panel = h.q('panel')!, close = h.button('close');
  assert.equal(panel.getAttribute('aria-modal'), 'true');
  close.focus();
  const backward = h.event('Tab', true); close.dispatchEvent(backward);
  assert.ok(backward.defaultPrevented); assert.ok(panel.contains(h.doc.activeElement)); assert.notEqual(h.doc.activeElement, close);
  h.doc.activeElement!.dispatchEvent(h.event('Tab')); assert.equal(h.doc.activeElement, close);
  close.dispatchEvent(h.event('Escape')); h.panel.dispose();
  assert.equal(h.q('panel'), null); assert.equal(h.closed, 1); assert.equal(h.doc.activeElement, h.entry);
});

test('a combined review reveals notes and article quotes under distinct labels, and restores a saved mixed deck offline', async t => {
  const card={...cards[1],takeaway:'我可以从短练习开始。',support:{passage:'N1',quote:'早班交接能否预留两分钟？'}};
  const run=deck({reviewVersion:3,notesDocumentId:workspace.notesDocumentId,notesDigest:'c'.repeat(64),cards:[card],ratings:[null]});
  let chosen=0, articleReads=0;
  const h=fixture(t,null,{read:async()=>{articleReads++;return null;}},article=>async current=>{
    assert.ok(current());chosen++;return {service:{...article,read:async()=>run},includesNotes:true};
  });
  await tick();
  assert.equal(chosen,1);assert.equal(articleReads,0);assert.equal(h.catalogReads,0);
  assert.match(h.q('label')!.textContent!,/本篇.*笔记/);
  assert.ok(!h.q('panel')!.textContent!.includes(card.support.quote));
  h.button('reveal').click();
  assert.match(h.q('quote-label')!.textContent!,/原文.*P2/);
  assert.match(h.q('support-label')!.textContent!,/阅读笔记.*N1/);
  assert.equal(h.q('support-quote')!.textContent,card.support.quote);
  assert.equal(h.q('takeaway')!.textContent,card.takeaway);
  assert.match(h.button('regenerate').textContent!,/原文.*笔记/);
});

test('the combined selector explains an empty-note fallback, and a failed or stale scope cannot send',async t=>{
  const empty=fixture(t,deck(),{},article=>async()=>({service:article,includesNotes:false}));
  const broken=fixture(t,null,{},()=>async()=>{throw Error('笔记归属变化');});
  const delayed=deferred<void>();
  const stale=fixture(t,null,{},article=>async()=>{await delayed.promise;return {service:article,includesNotes:true};});
  stale.deactivate();delayed.resolve();await tick();
  assert.match(empty.q('label')!.textContent!,/仅原文/);
  assert.match(empty.q('label')!.textContent!,/未.*笔记|暂无.*笔记/);
  assert.equal(broken.catalogReads,0);assert.match(broken.q('status')!.textContent!,/归属变化/);
  assert.equal(stale.catalogReads,0);
});

test('a locally verified resolution opens its saved deck without inventorying the same binding again', async t=>{
  const run=deck();let reads=0;
  const h=fixture(t,null,{read:async()=>{reads++;throw Error('unexpected reread');}},service=>async()=>({service,includesNotes:false,saved:run}));
  await tick();
  assert.equal(reads,0);assert.equal(h.q('question')?.textContent,run.cards[0].question);
  assert.equal(h.catalogReads,0);
});

test('changing the Work model never changes the recorded API receipt or implicitly sends checked notes',async t=>{
  const identity='e'.repeat(64);
  const api:WorkMapChoice={...agent,connectionId:'reader-model-api',agentId:'reader-api-'+identity.slice(0,32),name:'团队 API · study.example',profile:'model-two',identity};
  let selected=api;
  const port={agents:async()=>[api,agent],agentPreference:async()=>({agent:selected,inherited:false})};
  const withNotes=fixture(t,null,port,service=>async()=>({service,includesNotes:true}),undefined,{consentedModel:null});
  const article=fixture(t,null,port,undefined,undefined,{consentedModel:null});
  const waiting=fixture(t,pending({agent:api}),port);
  await tick();
  assert.equal(withNotes.q('agent'),null);assert.equal(withNotes.flushed,0);
  assert.match(withNotes.q('destination')!.textContent!,/study\.example/);assert.match(withNotes.q('destination')!.textContent!,/model-two/);
  assert.match(withNotes.q('destination')!.textContent!,/原文.*本篇阅读笔记/);
  assert.match(article.q('destination')!.textContent!,/原文/); assert.doesNotMatch(article.q('destination')!.textContent!,/笔记/);
  selected=agent;withNotes.panel.generationPreferenceChanged();waiting.panel.generationPreferenceChanged();await tick();
  assert.match(withNotes.q('destination')!.textContent!,/Hermes.*阅读助手/);assert.equal(withNotes.requests.length,0);
  assert.match(waiting.q('destination')!.textContent!,/study\.example/);assert.match(waiting.q('status')!.textContent!,/Bridge.*回执/);
  assert.deepEqual(waiting.inspections,[firstOp]);assert.equal(waiting.requests.length,0);
  withNotes.button('generate').click();await tick();assert.deepEqual(withNotes.requests.map(r=>r.identity),[agent.identity]);
});

test('an unseen change of the verified destination between consent and capture requires a fresh Generate click',async t=>{
  let selected=otherAgent;
  const h=fixture(t,null,{agents:async()=>[agent,otherAgent],agentPreference:async()=>({agent:selected,inherited:false})},
    service=>async()=>({service,includesNotes:true}),undefined,{consentedModel:agent});
  await tick();
  assert.equal(h.flushed,0);assert.match(h.q('destination')!.textContent!,/另一个助手/);
  selected=agent; h.button('generate').click();await tick();
  assert.equal(h.flushed,0);assert.equal(h.requests.length,0);assert.match(h.q('destination')!.textContent!,/阅读助手/);
  h.button('generate').click();await tick();
  assert.deepEqual(h.requests.map(r=>r.identity),[agent.identity]);
});

test('a replacement for an existing deck names a changed destination before it sends article and notes',async t=>{
  const original=deck({reviewVersion:3,notesDocumentId:workspace.notesDocumentId,notesDigest:'c'.repeat(64)});
  const h=fixture(t,original,{agents:async()=>[agent,otherAgent],agentPreference:async()=>({agent:otherAgent,inherited:false})},
    service=>async()=>({service,includesNotes:true,saved:original}));
  await tick();
  assert.match(h.q('destination')!.textContent!,/阅读助手/);
  h.button('regenerate').click();h.button('confirm-replace').click();await tick();
  assert.equal(h.requests.length,0); assert.equal(h.flushed,0);assert.match(h.q('destination')!.textContent!,/另一个助手/);
  assert.match(h.q('destination')!.textContent!,/原文.*笔记/);
  h.button('generate').click(); await tick();
  assert.deepEqual(h.requests.map(r=>[r.identity,r.replaces]),[[otherAgent.identity,firstOp]]);
});

test('returning from a new replacement destination restores the original model and the current answer',async t=>{
  const h=fixture(t,deck(),{agents:async()=>[agent,otherAgent],agentPreference:async()=>({agent:otherAgent,inherited:false})});
  await tick();
  answerInput(h.q<HTMLTextAreaElement>('response')!,'我自己的初稿');
  h.button('regenerate').click();h.button('confirm-replace').click();await tick();
  assert.match(h.q('destination')!.textContent!,/另一个助手/);
  h.button('back').click();
  assert.match(h.q('destination')!.textContent!,/此次生成来源.*阅读助手/);
  assert.equal(h.q<HTMLTextAreaElement>('response')!.value,'我自己的初稿');
  assert.equal(h.requests.length,0);
});

test('standalone review of checked notes still needs the reader to confirm its only unconfigured target',async t=>{
  const h=fixture(t,null,{preferredAgent:undefined},service=>async()=>({service,includesNotes:true}),null);
  await tick();
  assert.equal(h.requests.length,0);assert.equal(h.flushed,0);
  assert.match(h.q('destination')!.textContent!,/原文.*笔记/);
  h.button('generate').click();await tick();
  assert.deepEqual(h.requests.map(r=>r.identity),[agent.identity]);
});

const studioModel:WorkMapChoice={...agent,connectionId:'reader-hermes',name:'Hermes Studio · 课堂模型',
  identity:'f'.repeat(64),agentId:'hermes-studio-'+'f'.repeat(32),installId:null};

test('standalone review requires an explicit choice before the first request to a native Hermes model',async t=>{
  const h=fixture(t,null,{agents:async()=>[studioModel],preferredAgent:undefined},undefined,null);
  await tick();assert.equal(h.requests.length,0);assert.equal(h.flushed,0);
  const picker=h.q<HTMLSelectElement>('agent')!;
  assert.equal(picker.value,'');assert.ok(h.button('generate').disabled);
  picker.value=studioModel.identity;picker.dispatchEvent(new h.doc.defaultView!.Event('change'));
  assert.match(h.q('destination')!.textContent!,/Hermes Studio · 课堂模型/);assert.equal(h.requests.length,0);
  h.button('generate').click();await tick();assert.deepEqual(h.requests.map(request=>request.identity),[studioModel.identity]);
});

test('pending native Hermes review checks the original Bridge receipt before resending or restoring',async t=>{
  const saved=pending({agent:studioModel,canRestore:true}),read=deferred<ReviewRun>();let inspections=0;
  const h=fixture(t,saved,{inspect:async()=>{if(++inspections===1)return read.promise;throw Error('Bridge 离线');},
    restore:async()=>deck()});
  try{
    await tick();assert.match(h.q('status')!.textContent!,/核对.*Bridge.*回执/);
    read.resolve(saved);await tick();assert.match(h.button('inspect').textContent!,/Bridge.*回执/);
    assert.match(h.q('status')!.textContent!,/Hermes.*可能已处理/);assert.equal(h.q('regenerate'),null);
    h.button('inspect').click();await tick();assert.match(h.q('status')!.textContent!,/原回执|原配对|本机 Bridge 配对/);
    assert.doesNotMatch(h.q('status')!.textContent!,/配对和 Agent/);
    h.button('regenerate').click();assert.match(h.q('status')!.textContent!,/请求.*可能已被处理.*再次发送/);
    h.button('cancel-replace').click();h.button('restore').click();
    assert.match(h.q('status')!.textContent!,/停止核对.*回执/);assert.equal(h.requests.length,0);assert.equal(inspections,2);
  }finally{read.resolve(saved);}
});
