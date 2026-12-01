import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {JSDOM} from 'jsdom';
import {ReaderReviewPanel, type ReaderReviewPanelOptions} from '../src/reader/review-panel.ts';
import {ReaderGenerationSettings} from '../src/reader/generation-settings.ts';
import type {ReaderWorkspace} from '../src/reader/contracts.ts';
import type {ReviewPort, ReviewRun} from '../src/reader/review-types.ts';
import type {WorkMapChoice} from '../src/reader/work-map-types.ts';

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

function fixture(t: TestContext, initial: ReviewRun | null, overrides: Partial<ReviewPort> = {}, resolver?: (service: ReviewPort) => ReaderReviewPanelOptions['resolveScope'], openGenerationSettings?: ReaderReviewPanelOptions['openGenerationSettings']) {
  const dom = new JSDOM('<main class="hermes-reader"><button id="entry">读完，开始复习</button><textarea id="editor">正在编辑</textarea></main>');
  const doc = dom.window.document, host = doc.querySelector('main')!, entry = doc.querySelector<HTMLButtonElement>('#entry')!;
  let saved = initial, current = true, closed = 0, flushed = 0;
  const requests: Array<{agent: string; replaces?: string; current: () => boolean}> = [];
  const inspections: string[] = [], ratings: Array<[number, string]> = [], settings: HTMLElement[] = [];
  const generationSettings: Array<[string, HTMLElement]> = [];
  let catalogReads = 0;
  const service: ReviewPort = {
    read: async (work, source) => {assert.equal(work, workId); assert.equal(source, sourceId); return saved;},
    agents: async work => {assert.equal(work, workId); catalogReads++; return [agent];},
    generate: async (work, origin, choice, options) => {
      assert.equal(work, workId); assert.equal(origin, workspace);
      assert.ok(options?.isCurrent?.());
      await options?.beforeCapture?.();
      requests.push({agent: choice.agentId, replaces: options?.replaceOperationId, current: options!.isCurrent!});
      return saved = deck({operationId: options?.replaceOperationId ? nextOp : firstOp, agent: choice});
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
    host, workspace, workId, service, resolveScope: resolver?.(service), beforeCapture: async () => {flushed++;}, isCurrent: () => current,
    onClose: () => {closed++; entry.focus();}, openSettings: element => {settings.push(element);},
    openGenerationSettings: (kind, source) => {generationSettings.push([kind,source]);openGenerationSettings?.(kind,source);},
  });
  t.after(() => {panel.dispose(); dom.window.close();});
  const q = <T extends HTMLElement = HTMLElement>(name: string) => host.querySelector<T>('[data-reader-review-' + name + ']');
  const button = (name: string) => {const element = q<HTMLButtonElement>(name); assert.ok(element, name); return element;};
  return {doc, host, panel, q, button, entry, requests, inspections, ratings, settings, generationSettings,
    get flushed() { return flushed; }, get closed() { return closed; }, get catalogReads() { return catalogReads; },
    deactivate() { current = false; }, event: (key: string, shiftKey = false) => new dom.window.KeyboardEvent('keydown', {key, shiftKey, bubbles: true, cancelable: true}),
  };
}

test('one click opens the article and dispatches to the sole Agent after capture; no second start action', async t => {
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

test('multiple Agents use only a verified preference or require a choice before generation', async t => {
  const catalog = async () => [agent, otherAgent];
  const preferred = fixture(t, null, {agents: catalog, preferredAgent: async () => ({...otherAgent})});
  const changed = fixture(t, null, {agents: catalog, preferredAgent: async () => ({...agent, profile: 'old'})});
  await tick();
  assert.deepEqual(preferred.requests.map(r => r.agent), ['other']);
  assert.equal(changed.requests.length, 0);
  const select = changed.q<HTMLSelectElement>('agent')!, generate = changed.button('generate');
  assert.ok(select && generate.disabled);
  select.value = otherAgent.identity;
  select.dispatchEvent(new changed.doc.defaultView!.Event('change', {bubbles: true}));
  generate.click(); generate.click();
  await tick();
  assert.deepEqual(changed.requests.map(r => r.agent), ['other']);
});

test('only a confirmed review-specific API default authorizes automatic card generation',async t=>{
 const api={...agent,connectionId:'reader-model-api',agentId:'reader-api',profile:'example/model',name:'模型 API'};
 for(const preference of [{agent:null,inherited:false},{agent:api,inherited:true},{agent:api,inherited:false}]){
  const h=fixture(t,null,{agents:async()=>[api],agentPreference:async()=>preference});
  await tick();
  if(preference.agent&&!preference.inherited){assert.deepEqual(h.requests.map(r=>r.agent),['reader-api']);continue;}
  assert.equal(h.requests.length,0);assert.equal(h.flushed,0);
  const picker=h.q<HTMLSelectElement>('agent')!;
  assert.ok(picker);picker.value=api.identity;picker.dispatchEvent(new h.doc.defaultView!.Event('change'));
  h.button('generate').click();await tick();
  assert.deepEqual(h.requests.map(r=>r.agent),['reader-api']);
 }
});

test('review generation settings recover an empty catalog and preselect the saved default without submitting', async t => {
  let agents: WorkMapChoice[] = [], preference: WorkMapChoice | null = null;
  const h = fixture(t, null, {agents: async () => agents, preferredAgent: async () => preference});
  await tick();
  const settings = h.button('generation-settings');
  assert.equal(settings.textContent, '题卡 AI 设置');
  settings.click();
  assert.deepEqual(h.generationSettings, [['review', settings]]);
  assert.equal(h.q('agent'), null);
  agents = [agent, otherAgent]; preference = otherAgent;
  h.panel.generationPreferenceChanged();
  await tick();
  assert.equal(h.q<HTMLSelectElement>('agent')!.value,otherAgent.identity);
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

test('an invalid, unavailable or unreadable review default requires an explicit choice even with one Agent', async t => {
  for (const preferredAgent of [async () => otherAgent, async () => {throw Error('配对已更改');}]) {
    const h = fixture(t, null, {preferredAgent});
    await tick();
    assert.deepEqual(h.requests, []);
    assert.equal(h.q<HTMLSelectElement>('agent')!.value, '');
    assert.ok(h.button('generate').disabled);
    assert.match(h.q('status')!.textContent!, /默认.*选择/);
  }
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
  assert.equal(h.q<HTMLSelectElement>('agent')!.value, otherAgent.identity);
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
  assert.equal(h.q<HTMLSelectElement>('agent')!.value,agent.identity);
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
    assert.equal(h.q<HTMLSelectElement>('agent')?.value,agent.identity);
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

test('no catalog or an old Bridge gives the paired settings and an explicit retry without generating', async t => {
  let offline = true;
  const h = fixture(t, null, {agents: async () => {if (offline) throw Error('请更新配套 Bridge'); return [];}});
  await tick();
  assert.match(h.q('status')!.textContent!, /更新.*Bridge/);
  const settings = h.button('settings'); settings.click();
  assert.deepEqual(h.settings, [settings]);
  offline = false; h.button('retry').click(); await tick();
  assert.match(h.q('status')!.textContent!, /Agent/); assert.ok(h.q('settings'));
  assert.equal(h.requests.length, 0);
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
  h.button('regenerate').click(); assert.equal(h.requests.length, 0);
  h.button('cancel-replace').click();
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

test('the review picker shows the real API or Hermes destination and only the active review scope; pending API checks use the Bridge receipt',async t=>{
  const api:WorkMapChoice={...agent,connectionId:'reader-model-api',agentId:'reader-api',name:'API · study.example',profile:'model-two',identity:'e'.repeat(64)};
  const hermes={...agent,agentId:api.agentId};const h=fixture(t,null,{agents:async()=>[api,hermes]},service=>async()=>({service,includesNotes:true}));
  const waiting=fixture(t,pending({agent:api}));const article=fixture(t,null,{agents:async()=>[api,hermes]});
  await tick();
  function select(view:typeof h,identity:string){const picker=view.q<HTMLSelectElement>('agent')!;picker.value=identity;picker.dispatchEvent(new view.doc.defaultView!.Event('change'));}
  assert.equal(h.q<HTMLSelectElement>('agent')?.querySelector<HTMLOptionElement>('[data-reader-generation-source="api"]')?.value,api.identity);
  select(h,api.identity);assert.match(h.q('destination')!.textContent!,/study\.example/);assert.match(h.q('destination')!.textContent!,/model-two/);assert.match(h.q('destination')!.textContent!,/原文.*本篇阅读笔记/);
  select(article,api.identity);assert.match(article.q('destination')!.textContent!,/原文/);assert.doesNotMatch(article.q('destination')!.textContent!,/笔记/);
  select(h,hermes.identity);assert.match(h.q('destination')!.textContent!,/Hermes.*阅读助手/);assert.doesNotMatch(h.q('destination')!.textContent!,/study\.example/);assert.deepEqual(h.requests,[]);
  assert.match(waiting.q('destination')!.textContent!,/study\.example/);assert.match(waiting.q('status')!.textContent!,/Bridge.*回执/);assert.doesNotMatch(waiting.q('status')!.textContent!,/Hermes/);
});
