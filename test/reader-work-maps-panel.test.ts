import assert from 'node:assert/strict';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import {ReaderMapsPanel, readerMapsMarkup} from '../src/reader/maps-panel.ts';
import {readQualityTree} from '../src/reader/map-quality.ts';
import {defaultWorkspaceUi} from '../src/reader/ui-state.ts';
import type {ReaderAiMap, ReaderLibraryPort, ReaderTreeNode, ReaderWorkspace} from '../src/reader/contracts.ts';
import type {SavedWorkMap, WorkMapCaptureOptions, WorkMapChoice, WorkMapDraft, WorkMapPort} from '../src/reader/work-map-types.ts';

const workId = '20261120000000-work001';
const workspace: ReaderWorkspace = {
  schemaVersion: 1, workspaceId: '20261120000000-read001', sourceDocumentId: '20261120000000-doc0001',
  sourceTitle: '当前原文', title: '阅读', notesDocumentId: '20261120000000-note001',
  outlineMapDocumentId: '20261120000000-map0001', containerId: '20261120000000-fold001',
  defaultAgent: null, state: 'ready'
};
const agent: WorkMapChoice = {
  agentId: 'research', name: '研究助手', profile: 'research-profile', connectionId: 'hermes-a2a-local', installId: null, identity: 'b'.repeat(64)
};
const digest = 'a'.repeat(64);
function saved(mapDocumentId: string, source = workspace): SavedWorkMap {
  return {
    schemaVersion: 1, kind: 'ai', title: '合成导图 ' + mapDocumentId, mapDocumentId,
    workspaceId: source.workspaceId, sourceDocumentId: source.sourceDocumentId, sourceTitle: source.sourceTitle,
    workId, operationId: 'a36af75c-6977-4da2-a54e-87d81d1df232', agentIdentity: agent.identity, scope: {kind:'full-document'},
    sourceSnapshotDigest: digest, tree: {id: 'root', text: '合成预览树', children: [{id:'inferred', text:'分析结论', sourceRefs:[], children:[]}], sourceRefs: [{kind:'document', documentId: source.sourceDocumentId,digest,quote:'本篇合成引文'}]},
    generatedBy: {agent: {agentId: agent.agentId, connectionId: agent.connectionId, installId: null, profile: agent.profile}, runId: 'run-from-Hermes', originChatId: 'session-for-map', generatedAt: '2026-11-20T08:00:00Z'}
  };
}
const first = saved('20261120000000-map0002');
const second = saved('20261120000000-map0003', {...workspace, sourceDocumentId: '20261120000000-doc0002', workspaceId: '20261120000000-read002', sourceTitle: '另一篇原文'});
function draft(state: 'pending' | 'preview' = 'preview'): WorkMapDraft {
  const {mapDocumentId, schemaVersion, kind, scope, ...preview} = first;
  return {workId, workspaceId: workspace.workspaceId, sourceDocumentId: workspace.sourceDocumentId, sourceTitle: workspace.sourceTitle,
    agent, operationId: first.operationId, state, ...(state === 'preview' ? {preview} : {})};
}
function fixture(changes: Partial<WorkMapPort> = {}, shared?: {dom: JSDOM; service: WorkMapPort; source: ReaderWorkspace}, isCurrentSource?:()=>boolean) {
  const dom = shared?.dom ?? new JSDOM(), element = dom.window.document.createElement('main');
  dom.window.document.body.append(element);
  element.innerHTML = readerMapsMarkup();
  const source = shared?.source ?? workspace;
  const state = defaultWorkspaceUi(source.workspaceId);
  state.rightTab = 'maps';
  state.mapMode = 'ai';
  let current: WorkMapDraft | null = null;
  const rows: SavedWorkMap[] = [], capture: string[] = [], submissions: WorkMapChoice[] = [], actions: string[] = [];
  const service: WorkMapPort = shared?.service ?? {
    agents: async () => [agent], current: async () => current,
    generate: async (work, source, choice, options) => {
      assert.equal(work, workId); assert.deepEqual(source, workspace);
      await options?.beforeCapture?.(); assert.ok(options?.isCurrent?.());
      submissions.push(choice); return current = draft();
    },
    inspect: async () => {actions.push('inspect');return current = draft();},
    save: async (work, operation) => {
      assert.equal(work, workId); assert.equal(operation, first.operationId);
      actions.push('save'); rows.push(first); current = null; return first;
    },
    discard: async (work, operation) => {
      assert.equal(work, workId); assert.equal(operation, first.operationId); actions.push('discard'); current = null;
    },
    list: async () => rows, load: async (_, id) => rows.find(map => map.mapDocumentId === id)!, ...changes
  };
  const located: string[] = [];
  const generationSettings: Array<[string, HTMLElement]> = [];
  const panel = new ReaderMapsPanel({element, state: () => state, workspace:source, workId, workMaps: service, isCurrentSource,
    openGenerationSettings: (kind, source) => {generationSettings.push([kind,source]);},
    beforeCapture: async () => {capture.push('source');}, persist: patch => Object.assign(state, patch),
    locate: ref => {located.push(ref.documentId);}, library: {} as ReaderLibraryPort});
  const q = <T extends HTMLElement = HTMLElement>(selector: string) => {
    const node = element.querySelector<T>(selector); assert.ok(node, 'missing ' + selector); return node;
  };
  const button = (name: string) => q<HTMLButtonElement>('[data-reader-' + name + ']');
  const select = (name: string, value: string) => {
    const node = q<HTMLSelectElement>('[data-reader-' + name + ']'); node.value = value;
    node.dispatchEvent(new dom.window.Event('change', {bubbles: true}));
  };
  return {dom, service, element, panel, q, button, select, capture, submissions, actions, rows, located, generationSettings,
    close() {panel.dispose();element.remove();if (!shared) dom.window.close();}};
}
const settled = () => new Promise<void>(resolve => setTimeout(resolve, 0));
function deferred<T>() {let resolve!: (value: T) => void; const promise = new Promise<T>(r => resolve = r); return {promise, resolve};}

const focusText = '哪些条件会限制结论？';
const exactQuote = '只有样本充足时';
const contextBefore = '# 背景\n开头也写到' + exactQuote + '。\n\n# 复核实验\n在复核实验中，';
const surroundingText = contextBefore + exactQuote + '才观察到差异。<img src=x> 本研究没有对照组。\n\n# 结论\n其他条件仍需复核。';
function qualityMap(unheaded = false): SavedWorkMap {
  const evidence = {passage:'P2', quote:exactQuote, children:[]};
  const output = JSON.stringify({version:2,title:'样本与结果',root:{text:'结论的适用范围',role:'topic',children:[
    {text:'干预使得效果提高了30%',role:'claim',...evidence},
    {text:'样本量是必要条件',role:'caveat',...evidence},
    {text:'小样本可能遗漏效应',role:'inference',...evidence},
    {text:'其他可复核的方向',role:'inference',children:[]}
  ]}});
  const sourceText = unheaded ? surroundingText.replace(/^# [^\n]+\n/gm,'') : surroundingText;
  return {...first,...readQualityTree(output,workspace.sourceDocumentId,digest,sourceText,focusText)};
}
const mapView = (panel: ReaderMapsPanel) => (panel as unknown as {map:{click(node:{getData:()=>string}):void}}).map;
function inputFocus(h:ReturnType<typeof fixture>, value:string) {
  const input = h.q<HTMLInputElement>('[data-reader-work-map-focus]');
  input.value = value;
  input.dispatchEvent(new h.dom.window.Event('input', {bubbles:true}));
  return input;
}

test('map generation settings recover an offline catalog and refresh only the next generation choice', async () => {
  const other = {...agent, name:'另一位助手', agentId:'next', identity:'c'.repeat(64)};
  let online = false;
  const picked: WorkMapChoice[] = [];
  const h = fixture({agents: async () => {if (!online) throw Error('配对未完成'); return [agent,other];},
    preferredAgent: async () => online ? other : null,
    generate: async (_work, _source, choice) => {picked.push(choice);return {...draft(),agent:choice};}});
  try {
    await settled();
    const focus = inputFocus(h, focusText), settings = h.button('work-map-generation-settings');
    assert.equal(settings.textContent,'导图 AI 设置');
    settings.click(); await settled();
    assert.deepEqual(h.generationSettings, [['map',settings]]);
    assert.deepEqual(picked, []);
    online = true; h.panel.generationPreferenceChanged(); await settled();
    assert.equal(h.q<HTMLInputElement>('[data-reader-work-map-focus]'),focus);
    assert.equal(focus.value,focusText);
    assert.equal(h.q<HTMLSelectElement>('[data-reader-work-map-agent]').value,other.identity);
    assert.deepEqual(picked, []);
    h.button('map-generate').click(); h.button('map-generate').click(); await settled();
    assert.deepEqual(picked,[other]);
  } finally {h.close();}
});

test('map generation settings retain the open preview and its original Agent when the default changes', async () => {
  const other = {...agent, name:'下一位助手', agentId:'next', identity:'c'.repeat(64)};
  const h = fixture({agents: async () => [agent,other], current: async () => draft(),
    preferredAgent: async () => other});
  try {
    await settled();
    const preview = h.q('[data-reader-map-canvas]'), provenance = h.q('[data-reader-work-map-provenance]');
    assert.match(provenance.textContent!, /research/);
    h.button('work-map-generation-settings').click(); h.panel.generationPreferenceChanged(); await settled();
    assert.equal(h.q('[data-reader-map-canvas]'),preview);
    assert.equal(preview.dataset.previewOperationId,first.operationId);
    assert.equal(h.q('[data-reader-work-map-provenance]'),provenance);
    assert.match(provenance.textContent!, /research/);
    assert.equal(h.button('work-map-save').disabled,false);
    assert.deepEqual([...h.actions,...h.submissions],[]);
  } finally {h.close();}
});

test('a map default saved during generation takes effect after the original request returns', async () => {
  const other = {...agent, name:'下一位助手', agentId:'next', identity:'c'.repeat(64)};
  const receipt = deferred<WorkMapDraft>();
  const sent: WorkMapChoice[] = [];
  let preferred = agent, belongsToRequest = false;
  const h = fixture({agents:async()=>[agent,other],preferredAgent:async()=>preferred,
    generate:async(_work,_workspace,choice,options)=>{
      sent.push(choice);
      const result=await receipt.promise;
      belongsToRequest=!!options?.isCurrent?.();
      return result;
    }});
  try {
    await settled();
    h.button('map-generate').click();
    preferred=other;h.panel.generationPreferenceChanged();
    assert.deepEqual(sent,[agent]);
    receipt.resolve(draft('pending'));await settled();
    assert.equal(belongsToRequest,true);
    assert.equal(h.q<HTMLSelectElement>('[data-reader-work-map-agent]').value,other.identity);
    assert.match(h.q('[data-reader-work-map-draft-status]').textContent!,/研究助手.*待核对/);
    assert.equal(h.button('work-map-inspect').disabled,false);
    assert.deepEqual(sent,[agent]);
  } finally {h.close();}
});

test('an older map catalog cannot overwrite the default already loaded after saving settings', async () => {
  const other = {...agent,name:'新助手',agentId:'next',identity:'c'.repeat(64)};
  const stale = deferred<WorkMapChoice[]>();
  let reads=0, preferred=agent;
  const h=fixture({agents:()=>++reads===1?stale.promise:Promise.resolve([other]),preferredAgent:async()=>preferred});
  try{
    await settled(); preferred=other; h.panel.generationPreferenceChanged(); await settled();
    stale.resolve([agent]); await settled();
    assert.equal(h.q<HTMLSelectElement>('[data-reader-work-map-agent]').value,other.identity);
    assert.equal(h.button('map-generate').disabled,false);
    assert.deepEqual(h.submissions,[]);
  }finally{h.close();}
});

test('Work map generation requires a catalog selection, captures the current original, and waits for explicit save', async () => {
  const h = fixture();
  try {
    await settled();
    assert.ok(h.button('map-generate').disabled);
    assert.match(h.q('[data-reader-work-map-scope]').textContent!, /当前原文.*全文/);
    h.select('work-map-agent', agent.identity);
    assert.equal(h.button('map-generate').disabled, false);
    h.button('map-generate').click(); h.button('map-generate').click();
    await settled();
    assert.deepEqual(h.capture, ['source']); assert.deepEqual(h.submissions, [agent]); assert.deepEqual(h.actions, []);
    assert.equal(h.q('[data-reader-map-canvas]').dataset.previewOperationId, first.operationId);
    assert.match(h.q('[data-reader-work-map-provenance]').textContent!, /research/);
    assert.match(h.q('[data-reader-work-map-provenance]').textContent!, /run-from-Hermes/);
    h.button('work-map-save').click(); h.button('work-map-save').click();
    await settled();
    assert.deepEqual(h.actions, ['save']); assert.equal(h.rows.length, 1);
    assert.equal(h.q('[data-reader-map-canvas]').dataset.mapDocumentId, first.mapDocumentId);
    assert.equal(h.q('[data-reader-map-canvas]').dataset.previewOperationId, undefined);
  } finally { h.close(); }
});

test('a disconnected catalog leaves a local preview, explicit discard and multiple saved Work maps usable', async () => {
  let current: WorkMapDraft | null = draft();
  const h = fixture({
    agents: async () => {throw Error('Bridge 版本过旧');}, current: async () => current,
    list: async () => [first, second], load: async (_, id) => id === first.mapDocumentId ? first : second,
    discard: async () => {current = null;}
  });
  try {
    await settled();
    assert.equal(h.q('[data-reader-map-canvas]').dataset.previewOperationId, first.operationId);
    assert.match(h.q('[data-reader-work-map-agent-status]').textContent!, /Bridge/);
    assert.equal(h.button('map-generate').disabled, true);
    h.select('ai-map-select', second.mapDocumentId); await settled();
    assert.equal(h.q('[data-reader-map-canvas]').dataset.mapDocumentId, second.mapDocumentId);
    assert.match(h.q('[data-reader-work-map-source]').textContent!, /另一篇原文/);
    assert.match(h.q('[data-reader-work-map-source]').textContent!, /其他资料/);
    assert.equal(h.button('work-map-save').hidden, true);
    h.button('work-map-preview').click();
    assert.equal(h.q('[data-reader-map-canvas]').dataset.previewOperationId, first.operationId);
    h.button('work-map-discard').click(); await settled();
    assert.equal(current, null); assert.equal(h.q('[data-reader-map-canvas]').dataset.previewOperationId, undefined);
    assert.equal(h.q<HTMLSelectElement>('[data-reader-ai-map-select]').options.length, 3);
  } finally {h.close();}
});

test('reopening an uncertain generation only inspects the existing attempt', async () => {
  let current: WorkMapDraft | null = null, attempts = 0, inspections = 0;
  const h = fixture({
    generate: async () => {attempts++; current = draft('pending'); throw Error('连接中断');},
    current: async () => current, inspect: async () => {inspections++; return current = draft();}
  });
  try {
    await settled(); h.select('work-map-agent', agent.identity); h.button('map-generate').click(); await settled();
    assert.equal(attempts, 1); assert.equal(h.button('map-generate').disabled, true);
    h.panel.refresh(); await settled();
    assert.equal(h.button('work-map-inspect').hidden, false); assert.equal(inspections, 0);
    h.button('work-map-inspect').click(); h.button('work-map-inspect').click(); await settled();
    assert.equal(inspections, 1); assert.equal(attempts, 1);
    assert.equal(h.q('[data-reader-map-canvas]').dataset.previewOperationId, first.operationId);
  } finally {h.close();}
});

test('late map or catalog reads never replace a later material selection or outline view', async () => {
  const slow = deferred<SavedWorkMap>(), catalog = deferred<WorkMapChoice[]>();
  const h = fixture({agents: () => catalog.promise, list: async () => [first, second], load: async (_, id) => id === first.mapDocumentId ? slow.promise : second});
  try {
    await settled();
    h.select('ai-map-select', second.mapDocumentId); await settled();
    assert.equal(h.q('[data-reader-map-canvas]').dataset.mapDocumentId, second.mapDocumentId);
    slow.resolve(first); await settled();
    assert.equal(h.q('[data-reader-map-canvas]').dataset.mapDocumentId, second.mapDocumentId);
    h.q<HTMLButtonElement>('[data-reader-map-mode="outline"]').click();
    catalog.resolve([agent]); await settled();
    assert.equal(h.q('[data-reader-map-mode="outline"]').getAttribute('aria-selected'), 'true');
    assert.equal(h.q('[data-reader-map-canvas]').dataset.mapDocumentId, undefined);
    assert.ok(h.q('[data-reader-work-map-tools]').hidden);
  } finally {h.close();}
});

test('only an explicit Work map default is restored, and a one-map choice does not write it', async () => {
  const other = {...agent, agentId:'review', profile:'review-profile', identity:'c'.repeat(64), name:'复核助手'};
  let preference = agent;
  const writes: string[] = [];
  const port = {
    agents: async () => [agent,other], preferredAgent: async () => preference,
    setPreferredAgent: async (work: string, choice: WorkMapChoice) => {assert.equal(work,workId);writes.push(choice.agentId);preference = choice;}
  };
  const h = fixture(port);
  try {
    await settled();
    const picker = h.q<HTMLSelectElement>('[data-reader-work-map-agent]');
    assert.equal(picker.value, agent.identity);
    h.select('work-map-agent', other.identity); assert.deepEqual(writes, []);
    h.button('work-map-default').click(); h.button('work-map-default').click(); await settled();
    assert.deepEqual(writes, ['review']);
    h.select('work-map-agent', agent.identity); assert.deepEqual(writes, ['review']);
  } finally {h.close();}
  const reopened = fixture(port);
  try {
    await settled();
    assert.equal(reopened.q<HTMLSelectElement>('[data-reader-work-map-agent]').value, other.identity);
  } finally {reopened.close();}
});

test('a missing or changed default never selects a substitute, and a slow preference preserves a later manual selection', async () => {
  const unavailable = {...agent, profile: 'different-profile'};
  const port = {agents: async () => [agent], setPreferredAgent: async () => {}};
  const h = fixture({...port, preferredAgent: async () => unavailable});
  try {
    await settled();
    assert.equal(h.q<HTMLSelectElement>('[data-reader-work-map-agent]').value,'');
    assert.match(h.q('[data-reader-work-map-default-status]').textContent!, /重新选择/);
    h.select('work-map-agent',agent.identity);
    assert.equal(h.button('map-generate').disabled, false);
  } finally {h.close();}
  const slow = deferred<WorkMapChoice|null>();
  const other = {...agent, agentId:'second', identity:'d'.repeat(64)};
  const next = fixture({...port, agents: async () => [agent,other], preferredAgent: () => slow.promise});
  try {
    await settled(); next.select('work-map-agent',other.identity);
    slow.resolve(agent); await settled();
    assert.equal(next.q<HTMLSelectElement>('[data-reader-work-map-agent]').value,other.identity);
  } finally {next.close();}
});

test('a saved map survives an earlier archive read finishing after explicit save', async () => {
  const early = deferred<SavedWorkMap[]>(), records = [second];
  let reads = 0;
  const h = fixture({current: async () => draft(), list: async () => ++reads===1 ? early.promise : records,
    load: async (_, id) => records.find(row => row.mapDocumentId === id)!,
    save: async () => {records.push(first); return first;}});
  try {
    await settled(); h.button('work-map-save').click(); await settled();
    early.resolve([second]); await settled();
    assert.equal(h.q('[data-reader-map-canvas]').dataset.mapDocumentId,first.mapDocumentId);
    assert.equal(h.q<HTMLSelectElement>('[data-reader-ai-map-select]').options.length,3);
  } finally {h.close();}
});

test('selecting an inference clears the previous node quotation and foreign map references never move the current source', async () => {
  const h = fixture({list: async () => [second,first], load: async (_, id) => id === first.mapDocumentId ? first : second});
  try {
    await settled();
    // JSDOM has no SVG geometry. Send the same node payload the real renderer emits on a node click.
    const click = (id: string) => (h.panel as unknown as {map:{click(node:{getData:()=>string}):void}}).map.click({getData:()=>id});
    click('root');
    assert.match(h.q('[data-reader-work-map-quote]').textContent!, /本篇合成引文/);
    assert.match(h.q('[data-reader-work-map-quote]').textContent!, /另一篇原文/);
    assert.deepEqual(h.located,[]);
    click('inferred');
    assert.doesNotMatch(h.q('[data-reader-work-map-quote]').textContent!, /本篇合成引文/);
    assert.match(h.q('[data-reader-work-map-quote]').textContent!, /未定位.*引文/);
    h.select('ai-map-select',first.mapDocumentId); await settled(); click('root');
    assert.match(h.q('[data-reader-work-map-quote]').textContent!, /本篇合成引文/);
    assert.deepEqual(h.located,[]);
  } finally {h.close();}
});

test('an explicitly abandoned pending attempt does not inspect or resubmit the remote operation', async () => {
  let pending: WorkMapDraft|null = draft('pending');
  const abandoned: string[] = [];
  const h = fixture({current: async () => pending, discard: async (_, op) => {abandoned.push(op);pending=null;}});
  try {
    await settled();
    assert.match(h.button('work-map-discard').textContent!, /放弃本地请求/);
    assert.match(h.q('[data-reader-work-map-draft-status]').textContent!, /Hermes.*仍可能完成/);
    h.button('work-map-discard').click();await settled();
    assert.deepEqual(abandoned,[first.operationId]); assert.deepEqual(h.actions,[]); assert.deepEqual(h.submissions,[]);
    assert.equal(h.button('work-map-inspect').hidden,true);
  } finally {h.close();}
});

test('an uncertain native save explains the pending write and reuses its original operation', async () => {
  const state: WorkMapDraft = {...draft(), savePending:true};
  const savedOperations: string[] = [];
  const h = fixture({current: async () => state,
    discard: async () => {throw Error('原生保存已经开始');},
    save: async (_, id) => {savedOperations.push(id);return first;}});
  try {
    await settled();
    assert.match(h.q('[data-reader-work-map-draft-status]').textContent!, /上次保存待核对/);
    assert.match(h.button('work-map-save').textContent!, /核对保存/);
    assert.match(h.button('work-map-discard').textContent!, /核对.*放弃/);
    h.button('work-map-discard').click(); await settled();
    assert.match(h.q('[data-reader-work-map-notice]').textContent!, /保存已经开始/);
    assert.ok(h.button('map-generate').disabled);
    assert.equal(h.q('[data-reader-map-canvas]').dataset.previewOperationId,first.operationId);
    h.button('work-map-save').click(); await settled();
    assert.deepEqual(savedOperations,[first.operationId]);
    assert.equal(h.q('[data-reader-map-canvas]').dataset.mapDocumentId,first.mapDocumentId);
  } finally {h.close();}
});

test('a generation finishing after a material swap restores the original preview in the new view', async () => {
  const finished = deferred<void>();
  let current: WorkMapDraft | null = null, oldViewCurrent: (() => boolean) | undefined, generated = 0;
  const a = fixture({current:async () => current, generate:async (_, source, _agent, options) => {
    assert.equal(source.sourceDocumentId,workspace.sourceDocumentId);
    oldViewCurrent = options?.isCurrent; generated++; current = draft('pending');
    await finished.promise; return current = draft();
  }});
  try {
    await settled();a.select('work-map-agent',agent.identity);a.button('map-generate').click();await settled();
    a.panel.dispose();a.element.remove();
    assert.equal(oldViewCurrent?.(),false);
    const source = {...workspace, sourceDocumentId:second.sourceDocumentId, sourceTitle:second.sourceTitle, workspaceId:second.workspaceId};
    const b = fixture({}, {dom:a.dom,service:a.service,source});
    try {
      await settled();
      assert.equal(b.button('work-map-inspect').hidden,false);
      finished.resolve();await settled();
      assert.equal(generated,1);
      assert.equal(b.q('[data-reader-map-canvas]').dataset.previewOperationId,first.operationId);
      assert.match(b.q('[data-reader-work-map-source]').textContent!, /其他资料.*当前原文/);
      assert.match(b.q('[data-reader-work-map-scope]').textContent!, /另一篇原文/);
    } finally {b.close();}
  } finally {a.close();}
});

test('optional focus is bounded, belongs to the current original and invalidates capture when edited', async () => {
  const send = deferred<WorkMapDraft>();
  let capture:WorkMapCaptureOptions|undefined, submittedSource:string|undefined;
  const h = fixture({generate:async (_, source, _agent, options) => {
    submittedSource = source.sourceDocumentId;
    capture = options;
    return send.promise;
  }});
  try {
    await settled();
    h.select('work-map-agent',agent.identity);
    const input = inputFocus(h,'字'.repeat(401));
    assert.equal(input.maxLength,400);
    assert.ok(h.button('map-generate').disabled);
    inputFocus(h,' ' + focusText + ' ');
    h.button('map-generate').click();
    assert.equal(capture?.focus,focusText);
    assert.equal(submittedSource,workspace.sourceDocumentId);
    assert.ok(capture?.isCurrent?.());
    inputFocus(h,'另一种读法');
    assert.equal(capture?.isCurrent?.(),false);
    send.resolve(draft());
    await settled();
    assert.equal(h.q('[data-reader-map-canvas]').dataset.previewOperationId,undefined);
  } finally {h.close();}
});

test('both preview and offline saved map show local role counts and evidence at the checked occurrence', async () => {
  const map = qualityMap();
  const [claim,caveat,inference,open] = map.tree.children;
  const current = {...draft(), preview:map, focus:focusText, qualityVersion:2 as const};
  const h = fixture({current:async () => current, list:async () => [map], load:async () => map,
    agents:async () => {throw Error('offline');}});
  try {
    await settled();
    const disclosure = h.q<HTMLDetailsElement>('[data-reader-work-map-quality]');
    assert.ok(!disclosure.hidden && !disclosure.open);
    disclosure.querySelector('summary')!.click();
    assert.ok(disclosure.open);
    assert.match(disclosure.textContent!,new RegExp(focusText));
    assert.match(h.q('[data-reader-work-map-roles]').textContent!,/原文主张\s*1.*条件与局限\s*1.*AI 推论\s*2/);
    assert.match(h.q('[data-reader-work-map-coverage]').textContent!,/1\s*\/\s*3/);
    assert.match(h.q('[data-reader-work-map-uncited]').textContent!,/背景.*结论/);
    const previewView = mapView(h.panel);
    previewView.click({getData:()=>inference.id});
    assert.equal(h.q('[data-reader-work-map-role]').textContent,'AI 推论');
    assert.match(h.q('[data-reader-work-map-passage]').textContent!,/P2/);
    assert.match(h.q('[data-reader-work-map-passage]').textContent!,/复核实验/);
    assert.match(h.q('[data-reader-work-map-quote]').textContent!,/生成时/);
    const context = h.q('[data-reader-work-map-context]');
    assert.equal(context.textContent,surroundingText);
    assert.equal(context.querySelector('mark')!.textContent,exactQuote);
    assert.equal(context.querySelector('mark')!.previousSibling!.textContent,contextBefore);
    assert.equal(context.querySelector('img'),null);
    previewView.click({getData:()=>claim.id});
    const hints = h.q('[data-reader-work-map-review-hints]');
    assert.match(hints.textContent!,/核对这个因果判断/);
    assert.match(hints.textContent!,/核对数字或换算/);
    previewView.click({getData:()=>open.id});
    assert.equal(h.q('[data-reader-work-map-role]').textContent,'AI 推论');
    assert.doesNotMatch(h.q('[data-reader-work-map-quote]').textContent!,/P2/);
    assert.doesNotMatch(h.q('[data-reader-work-map-quote]').textContent!,/核对这个因果判断|核对数字或换算/);
    assert.match(h.q('[data-reader-work-map-quote]').textContent!,/未定位.*引文/);
    h.select('ai-map-select',map.mapDocumentId);
    await settled();
    assert.equal(h.q('[data-reader-map-canvas]').dataset.mapDocumentId,map.mapDocumentId);
    assert.equal(h.q('[data-reader-work-map-quote]').hidden,true);
    previewView.click({getData:()=>inference.id});
    assert.equal(h.q('[data-reader-work-map-quote]').hidden,true);
    mapView(h.panel).click({getData:()=>caveat.id});
    assert.equal(h.q('[data-reader-work-map-role]').textContent,'条件与局限');
    assert.equal(h.q('[data-reader-work-map-context] mark').textContent,exactQuote);
    assert.deepEqual(h.located,[]);
  } finally {h.close();}
});

test('a long claim citing one letter gets a short-quotation prompt and can still be saved', async () => {
  const source = '访谈记录的代号为 O。参与者各自讲述了实际操作中的困难。';
  const output = JSON.stringify({version:2,title:'访谈记录',root:{role:'topic',text:'流程设计',children:[
    {role:'claim',text:'参与者对流程设计与实际操作之间差异的多种解释需要结合访谈记录的背景来理解',quote:'O',passage:'P1',children:[]}
  ]}});
  const preview = {...first,...readQualityTree(output,workspace.sourceDocumentId,digest,source,'')};
  const h = fixture({current:async () => ({...draft(),preview})});
  try {
    await settled();
    mapView(h.panel).click({getData:()=>preview.tree.children[0].id});
    const hints = h.q('[data-reader-work-map-review-hints]').textContent!;
    assert.match(hints,/引文很短.*核对它能否支撑整条观点/);
    assert.doesNotMatch(hints,/因果|数字/);
    assert.equal(h.q('[data-reader-work-map-context] mark').textContent,'O');
    assert.ok(!h.button('work-map-save').hidden && !h.button('work-map-save').disabled);
  } finally {h.close();}
});

test('unheaded and legacy maps omit a section fraction and unsupported role counts', async () => {
  const map = qualityMap(true);
  const h = fixture({list:async () => [map,second], load:async (_,id) => id===map.mapDocumentId?map:second});
  try {
    await settled();
    const coverage = h.q('[data-reader-work-map-coverage]');
    assert.match(coverage.textContent!,/未.*章|无.*章/);
    assert.doesNotMatch(coverage.textContent!,/\d\s*\/\s*\d/);
    h.select('ai-map-select',second.mapDocumentId);
    await settled();
    assert.ok(h.q('[data-reader-work-map-quality]').hidden);
    assert.match(h.q('[data-reader-work-map-provenance]').textContent!,/旧版/);
    mapView(h.panel).click({getData:()=>'inferred'});
    assert.doesNotMatch(h.q('[data-reader-work-map-quote]').textContent!,/AI 推论|条件与局限/);
  } finally {h.close();}
});

test('a confirmed rejected draft can be replaced only on a click with an available agent and edited focus', async () => {
  const rejected:WorkMapDraft = {...draft('pending'), state:'rejected', qualityVersion:2, focus:focusText, issue:'P05 的引文与原文不符'};
  const replacement = {...agent,agentId:'review',identity:'c'.repeat(64),name:'复核助手'};
  let current = rejected;
  const sends:Array<{agent:string; focus?:string; replaced?:string}> = [];
  const h = fixture({current:async () => current, agents:async () => [replacement], generate:async (_,source,choice,options) => {
    assert.equal(source.sourceDocumentId,workspace.sourceDocumentId);
    await options?.beforeCapture?.();
    assert.ok(options?.isCurrent?.());
    sends.push({agent:choice.agentId,focus:options?.focus,replaced:options?.replaceRejectedOperationId});
    return current = {...draft('pending'), operationId:'08607f69-50a9-4a25-9036-32f873fec179', agent:choice,focus:options?.focus};
  }});
  try {
    await settled();
    assert.match(h.q('[data-reader-work-map-draft-status]').textContent!,/P05/);
    assert.equal(h.button('work-map-inspect').hidden,true);
    assert.equal(h.button('work-map-save').hidden,true);
    const retry = h.button('work-map-regenerate');
    assert.ok(!retry.hidden && retry.disabled);
    assert.ok(!h.q<HTMLSelectElement>('[data-reader-work-map-agent]').disabled);
    const input = h.q<HTMLInputElement>('[data-reader-work-map-focus]');
    assert.equal(input.value,focusText);
    inputFocus(h,'复核样本量');
    h.panel.refresh(); await settled();
    assert.equal(input.value,'复核样本量');
    assert.deepEqual(sends,[]);
    h.select('work-map-agent',replacement.identity);
    retry.click(); retry.click();
    await settled();
    assert.deepEqual(h.capture,['source']);
    assert.deepEqual(sends,[{agent:'review',focus:'复核样本量',replaced:first.operationId}]);
    assert.ok(retry.hidden);
    assert.equal(h.button('work-map-inspect').hidden,false);
    assert.deepEqual(h.actions,[]);
  } finally {h.close();}
});

test('a rejected draft belonging to another material can be discarded without generating or borrowing its focus', async () => {
  const rejected:WorkMapDraft = {...draft('pending'), state:'rejected', focus:focusText, sourceDocumentId:second.sourceDocumentId,
    workspaceId:second.workspaceId, sourceTitle:second.sourceTitle, issue:'引文无效',qualityVersion:2};
  const h = fixture({current:async () => rejected});
  try {
    await settled();
    assert.equal(h.q<HTMLInputElement>('[data-reader-work-map-focus]').value,'');
    assert.ok(h.button('work-map-regenerate').hidden);
    h.button('work-map-regenerate').click();
    assert.deepEqual(h.submissions,[]);
    assert.match(h.q('[data-reader-work-map-draft-status]').textContent!,/另一篇原文/);
    assert.match(h.q('[data-reader-work-map-draft-status]').textContent!,/选择资料/);
    h.button('work-map-discard').click();await settled();
    assert.deepEqual(h.actions,['discard']);
  } finally {h.close();}
});
test('a rejected result cannot start a retry while its source is switching', async () => {
  const rejected:WorkMapDraft = {...draft('pending'), state:'rejected', issue:'无法定位引文', focus:focusText, qualityVersion:2};
  let sourceActive = true;
  const h = fixture({current:async () => rejected},undefined,()=>sourceActive);
  try {
    await settled();
    h.select('work-map-agent',agent.identity);
    sourceActive = false;
    h.button('work-map-regenerate').click();
    await settled();
    assert.deepEqual(h.submissions,[]);
    assert.deepEqual(h.capture,[]);
    assert.equal(h.q('[data-reader-map-canvas]').dataset.previewOperationId,undefined);
  } finally {h.close();}
});

test('the original workspace reopens a verified Work map with the same evidence and no generation', async () => {
  const map = qualityMap();
  const {workId:_work, operationId:_operation, sourceTitle:_title, agentIdentity:_identity, ...ordinaryPayload} = map;
  const legacy = {...ordinaryPayload,mapDocumentId:second.mapDocumentId};
  const dom = new JSDOM(), root = dom.window.document.createElement('main');
  dom.window.document.body.append(root);root.innerHTML=readerMapsMarkup();
  const state = defaultWorkspaceUi(workspace.workspaceId);
  state.rightTab='maps';state.mapMode='ai';
  const located:ReaderTreeNode['sourceRefs']=[];
  const library:Pick<ReaderLibraryPort,'listAiMaps'|'loadAiMap'> = {listAiMaps:async()=>[map,legacy].map(({title,mapDocumentId})=>({title,mapDocumentId})),
    loadAiMap:async (_:ReaderWorkspace,id:string):Promise<ReaderAiMap>=>id===map.mapDocumentId?map:legacy};
  const panel = new ReaderMapsPanel({element:root, workspace, library:library as ReaderLibraryPort, state:()=>state,persist:patch=>Object.assign(state,patch),
    locate:ref=>{located.push(ref);}});
  try {
    await settled();
    mapView(panel).click({getData:()=>map.tree.children[2].id});
    assert.equal(located.length,0);
    assert.equal(root.querySelector('[data-reader-work-map-role]')?.textContent,'AI 推论');
    assert.equal(root.querySelector('[data-reader-work-map-context] mark')?.textContent,exactQuote);
    assert.match(root.querySelector('[data-reader-work-map-roles]')?.textContent??'',/原文主张\s*1.*AI 推论\s*2/);
    assert.ok(root.querySelector<HTMLButtonElement>('[data-reader-map-generate]')?.disabled);
    assert.equal(root.querySelector('[data-reader-work-map-save]'),null);
    const select=root.querySelector<HTMLSelectElement>('[data-reader-ai-map-select]')!;
    select.value=legacy.mapDocumentId;select.dispatchEvent(new dom.window.Event('change'));
    await settled();
    mapView(panel).click({getData:()=>legacy.tree.children[2].id});
    assert.equal(located.length,1);
    assert.equal(located[0].passage,undefined);
    assert.equal(root.querySelector('[data-reader-work-map-role]'),null);
    assert.equal(root.querySelector('[data-reader-work-map-context]'),null);
    assert.ok(root.querySelector('[data-reader-work-map-quality]')?.closest('[hidden]'));
  } finally {panel.dispose();dom.window.close();}
});

test('map destination discloses the selected service, model and data and keeps API receipt checks local',async()=>{
  const api:WorkMapChoice={...agent,connectionId:'reader-model-api',agentId:'reader-api',name:'API · maps.example',profile:'model-one',identity:'e'.repeat(64)};
  const hermes={...agent,agentId:api.agentId};const h=fixture({agents:async()=>[api,hermes]});
  const waiting=fixture({agents:async()=>[hermes],preferredAgent:async()=>hermes,current:async()=>({...draft('pending'),agent:api})});
  try{await settled();const sel=h.q<HTMLSelectElement>('[data-reader-work-map-agent]');
    assert.equal(sel.value,'');assert.equal(sel.querySelector<HTMLOptionElement>('[data-reader-generation-source="api"]')?.value,api.identity);
    h.select('work-map-agent',api.identity);const dest=h.q('[data-reader-work-map-destination]');
    assert.match(dest.textContent!,/maps\.example/);assert.match(dest.textContent!,/model-one/);assert.match(dest.textContent!,/原文.*阅读重点/);
    h.select('work-map-agent',hermes.identity);assert.match(dest.textContent!,/Hermes.*研究助手/);assert.doesNotMatch(dest.textContent!,/maps\.example/);assert.deepEqual(h.submissions,[]);
    assert.match(waiting.q('[data-reader-work-map-draft-status]').textContent!,/Bridge.*回执/);assert.doesNotMatch(waiting.q('[data-reader-work-map-draft-status]').textContent!,/Hermes/);
    assert.match(waiting.q('[data-reader-work-map-destination]').textContent!,/maps\.example/);
  }finally{h.close();waiting.close();}
});
