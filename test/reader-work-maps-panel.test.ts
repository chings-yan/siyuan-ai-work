import assert from 'node:assert/strict';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import {ReaderMapsPanel, readerMapsMarkup} from '../src/reader/maps-panel.ts';
import {readQualityTree} from '../src/reader/map-quality.ts';
import {BridgeError} from '../src/bridge.ts';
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
function fixture(changes: Partial<WorkMapPort> = {}, shared?: {dom: JSDOM; service: WorkMapPort; source: ReaderWorkspace}, isCurrentSource?:()=>boolean,
  scopes: Pick<ConstructorParameters<typeof ReaderMapsPanel>[0],'sourceExcerpt'|'sourceChapter'|'pdfSource'> = {}, standalone = false) {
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
    agents: async () => [agent], preferredAgent: async () => agent, current: async () => current,
    generate: async (work, source, choice, options) => {
      assert.equal(work, workId); assert.deepEqual(source, workspace);
      await options?.beforeCapture?.(); assert.ok(options?.isCurrent?.());
      submissions.push(choice); return current = {...draft(), agent:choice};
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
  const panel = new ReaderMapsPanel({element, state: () => state, workspace:source, workId, workMaps: service, isCurrentSource,...scopes,
    openGenerationSettings: standalone ? undefined : (kind, source) => {generationSettings.push([kind,source]);},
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
const microtasks = async () => {for(let i=0;i<40;i++)await Promise.resolve();};
function deferred<T>() {let resolve!: (value: T) => void; const promise = new Promise<T>(r => resolve = r); return {promise, resolve};}

test('restored whole-article preview leaves a usable full-document scope after saving or discarding',async()=>{
 for(const action of ['save','discard']){
  let current:WorkMapDraft|null={...draft(),scope:{kind:'article-document',sourceDigest:digest,analysisDigest:'c'.repeat(64)}};
  const h=fixture({current:async()=>current,save:async()=>{current=null;return first;},discard:async()=>{current=null;}});
  try{
   await settled();
   assert.equal(h.q<HTMLSelectElement>('[data-reader-work-map-scope-select]').value,'full-document');
   h.button('work-map-'+action).click();await settled();
   assert.equal(h.button('map-generate').disabled,false);
   h.button('map-generate').click();await settled();
   assert.equal(h.submissions.length,1);
  }finally{h.close();}
 }
});

test('new-map action preserves the preview until an explicit save or discard and never auto-submits',async()=>{
 for(const choice of ['save','discard']){
  let current:WorkMapDraft|null=draft();
  const actions:string[]=[];
  const h=fixture({current:async()=>current,save:async()=>{actions.push('save');current=null;return first;},discard:async()=>{actions.push('discard');current=null;}});
  try{
   await settled();
   assert.equal(h.button('map-generate').disabled,false);
   h.button('map-generate').click();await settled();
   assert.deepEqual(actions,[]);assert.deepEqual(h.submissions,[]);
   assert.ok(current?.preview);assert.equal(h.q('[data-reader-work-map-new]').hidden,false);
   h.button('work-map-new-cancel').click();assert.ok(current?.preview);
   h.button('map-generate').click();h.button('work-map-new-'+choice).click();await settled();
   assert.deepEqual(actions,[choice]);assert.deepEqual(h.submissions,[]);
   assert.equal(h.element.classList.contains('reader-map-reading'),false);
   assert.equal(h.button('map-generate').disabled,false);
   h.button('map-generate').click();await settled();assert.equal(h.submissions.length,1);
  }finally{h.close();}
 }
});

test('opening maps automatically restores the Work model after a temporary connection failure',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 let reads=0;
 const h=fixture({modelCatalog:async()=>{if(++reads===1)throw new TypeError('fetch failed');return {agents:[agent]};}});
 try{
  await microtasks();assert.equal(h.button('map-generate').disabled,true);
  assert.match(h.q('[data-reader-work-map-agent-status]').textContent!,/自动/);
  t.mock.timers.tick(5000);await microtasks();
  assert.equal(h.button('map-generate').disabled,false);assert.deepEqual(h.generationSettings,[]);
  assert.match(h.q('[data-reader-work-map-destination]').textContent!,/研究助手/);
  assert.equal(reads,2);assert.deepEqual(h.submissions,[]);
 }finally{h.close();}
});

test('authorization failure never loops or substitutes another model during restoration',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let reads=0;
 const h=fixture({modelCatalog:async()=>{reads++;throw new BridgeError('denied',401,'reader_bridge_unpaired');}});
 try{await microtasks();t.mock.timers.tick(60000);await microtasks();assert.equal(reads,1);assert.equal(h.button('map-generate').disabled,true);assert.deepEqual(h.submissions,[]);}finally{h.close();}
});

test('failed save during new-map preparation keeps the old preview and sends nothing',async()=>{
 const old=draft(),h=fixture({current:async()=>old,save:async()=>{throw Error('原生保存尚未确认');}});
 try{
  await settled();h.button('map-generate').click();h.button('work-map-new-save').click();await settled();
  assert.equal(h.q('[data-reader-map-canvas]').dataset.previewOperationId,old.operationId);
  assert.match(h.q('[data-reader-work-map-notice]').textContent!,/保存尚未确认/);
  assert.deepEqual(h.submissions,[]);assert.deepEqual(h.actions,[]);
 }finally{h.close();}
});

test('automatic model restoration is bounded and stops when the map view is left',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let reads=0;
 const h=fixture({modelCatalog:async()=>{reads++;throw new TypeError('offline');}});
 try{
  await microtasks();for(let i=0;i<5;i++){t.mock.timers.tick(5000);await microtasks();}
  assert.equal(reads,3);assert.equal(h.button('map-generate').disabled,true);
  h.panel.refresh();await microtasks();assert.equal(reads,4);
  h.q<HTMLButtonElement>('[data-reader-map-mode="outline"]').click();await microtasks();
  t.mock.timers.tick(30000);await microtasks();assert.equal(reads,4);assert.deepEqual(h.submissions,[]);
 }finally{h.close();}
});

test('waiting map shows elapsed time without inventing remote progress and clears its timer on close',async t=>{
 t.mock.timers.enable({apis:['setInterval','Date']});
 const response=deferred<WorkMapDraft>();let calls=0;
 const h=fixture({generate:async(_w,_s,_a,o)=>{calls++;o?.onProgress?.({stage:'waiting'});return response.promise;}});
 try{
  await settled();h.button('map-generate').click();await settled();
  t.mock.timers.tick(65000);
  const status=h.q('[data-reader-work-map-progress]');assert.match(status.textContent!,/1:05/);assert.match(status.textContent!,/等待.*返回/);assert.doesNotMatch(status.textContent!,/\d+%/);
  assert.equal(calls,1);h.panel.dispose();const text=status.textContent;t.mock.timers.tick(5000);assert.equal(status.textContent,text);
  response.resolve(draft());await settled();
 }finally{h.close();}
});
test('unconfirmed map checks the same request a bounded number of times without regenerating',async t=>{
 t.mock.timers.enable({apis:['setInterval','Date']});let sends=0,checks=0,current:WorkMapDraft|null=null;
 const h=fixture({current:async()=>current,generate:async()=>{sends++;return current=draft('pending');},inspect:async()=>{checks++;return current!;}});
 try{
  await settled();h.button('map-generate').click();await settled();
  for(let i=0;i<4;i++){t.mock.timers.tick(10000);await settled();}
  assert.equal(sends,1);assert.equal(checks,3);assert.match(h.q('[data-reader-work-map-draft-status]').textContent!,/未确认|未收到|待核对/);
  h.button('work-map-inspect').click();await settled();assert.equal(checks,4);assert.equal(sends,1);
 }finally{h.close();}
});
test('automatic map inspection reveals a late preview and stops on completion or leaving the panel',async t=>{
 t.mock.timers.enable({apis:['setInterval','Date']});let sends=0,checks=0,current:WorkMapDraft|null=null;
 const h=fixture({current:async()=>current,generate:async()=>{sends++;return current=draft('pending');},inspect:async()=>{checks++;return current=draft();}});
 try{
  await settled();h.button('map-generate').click();await settled();t.mock.timers.tick(10000);await settled();
  assert.equal(checks,1);assert.equal(sends,1);assert.equal(h.button('work-map-save').hidden,false);
  t.mock.timers.tick(40000);await settled();assert.equal(checks,1);
 }finally{h.close();}
 const pending=fixture({current:async()=>draft('pending'),inspect:async()=>{checks++;return draft('pending');}});
 try{await settled();pending.panel.dispose();t.mock.timers.tick(30000);await settled();assert.equal(checks,1);}finally{pending.close();}
});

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
// Exercise the rendered card, rather than SimpleMindMap's former private callback.
const mapView = (panel: ReaderMapsPanel) => {
  const world=(panel as unknown as {options:{element:HTMLElement}}).options.element.querySelector('.reader-canvas-world')!;
  return {click(node:{getData:()=>string}){const id=node.getData();const card=[...world.querySelectorAll<HTMLElement>('[data-reader-canvas-card]')].find(el=>el.dataset.readerCanvasCard===id);assert.ok(card,'canvas card '+id);card.click();}};
};

test('map evidence starts closed, opens on a node and can be closed without replacing the map',async()=>{
 const h=fixture({current:async()=>draft()});
 try{
  await settled();
  const inspector=h.q<HTMLElement>('[data-reader-map-inspector]'), canvas=h.q('[data-reader-map-canvas]');
  assert.equal(inspector.hidden,true);
  mapView(h.panel).click({getData:()=>'root'});
  assert.equal(inspector.hidden,false);
  assert.match(h.q('[data-reader-work-map-quote]').textContent!,/本篇合成引文/);
  inspector.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(inspector.hidden,true);assert.equal(h.q('[data-reader-map-canvas]'),canvas);
  h.button('map-evidence-toggle').click();assert.equal(inspector.hidden,false);
  h.button('map-evidence-close').click();assert.equal(inspector.hidden,true);
  assert.deepEqual(h.submissions,[]);assert.deepEqual(h.actions,[]);
 }finally{h.close();}
});

test('branch reading exposes the same full node text and evidence offline without changing a saved map',async()=>{
 const map=qualityMap(),before=JSON.stringify(map);
 const h=fixture({list:async()=>[map],load:async()=>map,agents:async()=>{throw Error('offline');}});
 try{
  await settled();
  h.q<HTMLButtonElement>('[data-reader-map-view="reading"]').click();
  const reading=h.q('[data-reader-map-reading-list]');
  assert.equal(reading.hidden,false);assert.equal(h.q('[data-reader-map-canvas]').hidden,true);
  assert.ok(reading.textContent!.includes(map.tree.children[0].text));
  const branch=h.q<HTMLSelectElement>('[data-reader-map-branch]');
  branch.value=map.tree.children[1].id;branch.dispatchEvent(new h.dom.window.Event('change'));
  assert.ok(reading.textContent!.includes(map.tree.children[1].text));
  assert.ok(!reading.textContent!.includes(map.tree.children[0].text));
  reading.querySelector<HTMLButtonElement>('[data-reader-map-node-evidence]')!.click();
  assert.equal(h.q('[data-reader-map-inspector]').hidden,false);
  assert.equal(h.q('[data-reader-work-map-context] mark').textContent,exactQuote);
  h.q<HTMLButtonElement>('[data-reader-map-view="graph"]').click();
  assert.equal(reading.hidden,true);assert.equal(h.q('[data-reader-map-canvas]').hidden,false);
  assert.equal(JSON.stringify(map),before);assert.deepEqual(h.actions,[]);assert.deepEqual(h.submissions,[]);
 }finally{h.close();}
});

test('a detached reading button cannot expose old evidence after another saved map is selected',async()=>{
 const h=fixture({list:async()=>[first,second],load:async(_,id)=>id===first.mapDocumentId?first:second});
 try{await settled();h.q<HTMLButtonElement>('[data-reader-map-view="reading"]').click();
  const old=h.q<HTMLButtonElement>('[data-reader-map-node-evidence]');
  h.select('ai-map-select',second.mapDocumentId);await settled();old.click();
  assert.equal(h.q('[data-reader-map-inspector]').hidden,true);assert.deepEqual(h.located,[]);
 }finally{h.close();}
});

test('scope selector requires a current source chapter or excerpt and binds the choice to the request',async()=>{
 const excerpt={documentId:workspace.sourceDocumentId,blockId:'20261120000000-block01',text:'左侧正文'};
 let selected:typeof excerpt|null=null;
 const heading={id:'20261120000000-head001',text:'限制条件'};
 const requests:WorkMapCaptureOptions[]=[];
 const h=fixture({generate:async(_work,_workspace,_agent,options)=>{
   requests.push(options!);return draft('pending');
 }},undefined,undefined,{sourceExcerpt:()=>selected,sourceChapter:()=>heading});
 try{
  await settled();
  h.select('work-map-scope-select','selection');assert.ok(h.button('map-generate').disabled);
  selected={...excerpt,documentId:workspace.notesDocumentId};h.panel.sourceScopeChanged();
  assert.ok(h.button('map-generate').disabled);
  selected=excerpt;h.panel.sourceScopeChanged();assert.equal(h.button('map-generate').disabled,false);
  assert.match(h.q('[data-reader-work-map-scope]').textContent!,/左侧正文/);
  h.select('work-map-scope-select','chapter');
  assert.match(h.q('[data-reader-work-map-destination]').textContent!,/限制条件/);
  h.button('map-generate').click();await settled();
  assert.deepEqual(requests.map(r=>r.scope),[{kind:'chapter',headingId:heading.id,headingTitle:heading.text}]);
 }finally{h.close();}
});

test('a saved map from another document requires deliberate selection and shows its original immutable scope',async()=>{
 const map={...second,scope:{kind:'chapter' as const,headingId:'20261120000000-head001',headingTitle:'重复测量'}};
 let reads=0;
 const h=fixture({list:async()=>[map],load:async()=>{reads++;return map;}});
 try{
  await settled();
  assert.equal(reads,0);
  assert.equal(h.q<HTMLSelectElement>('[data-reader-ai-map-select]').value,'');
  assert.match(h.q('[data-reader-map-empty]').textContent!,/本篇暂无/);
  h.select('ai-map-select',map.mapDocumentId);await settled();
  assert.equal(reads,1);
  assert.match(h.q('[data-reader-work-map-source]').textContent!,/其他资料.*另一篇原文.*重复测量/);
  assert.match(h.q('[data-reader-map-status]').textContent!,/已保存.*只读/);
 }finally{h.close();}
});

test('map generation settings recover an offline catalog and refresh only the next generation choice', async () => {
  const other = {...agent, name:'另一位助手', agentId:'next', identity:'c'.repeat(64)};
  let online = false;
  const picked: WorkMapChoice[] = [];
  const h = fixture({agents: async () => {if (!online) throw Error('配对未完成'); return [agent,other];},
    preferredAgent: async () => online ? other : null,
    generate: async (_work, _source, choice) => {picked.push(choice);return {...draft(),agent:choice};}});
  try {
    await settled();
    const settings = h.button('work-map-generation-settings');
    assert.equal(settings.textContent,'选择阅读模型');
    settings.click(); await settled();
    assert.deepEqual(h.generationSettings, [['map',settings]]);
    assert.deepEqual(picked, []);
    online = true; h.panel.generationPreferenceChanged(); await settled();
    assert.match(h.q('[data-reader-work-map-destination]').textContent!,/另一位助手/);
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
    assert.equal(h.button('work-map-save').textContent,'保存到当前项目');
    assert.equal(h.q('[data-reader-map-caption]').textContent,'AI 导图 · 当前项目');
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
    h.button('map-generate').click(); await settled();
    preferred=other;h.panel.generationPreferenceChanged();
    assert.deepEqual(sent,[agent]);
    receipt.resolve(draft('pending'));await settled();
    assert.equal(belongsToRequest,true);
    assert.match(h.q('[data-reader-work-map-destination]').textContent!,/研究助手/);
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
    assert.match(h.q('[data-reader-work-map-destination]').textContent!,/新助手/);
    assert.equal(h.button('map-generate').disabled,false);
    assert.deepEqual(h.submissions,[]);
  }finally{h.close();}
});

test('Work maps use the verified reading model, capture the current original, and wait for explicit save', async () => {
  const h = fixture();
  try {
    await settled();
    assert.equal(h.element.querySelector('[data-reader-work-map-agent]'),null);
    assert.equal(h.element.querySelector('[data-reader-work-map-default]'),null);
    assert.match(h.q('[data-reader-work-map-scope]').textContent!, /当前原文.*全文/);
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
    await settled(); h.button('map-generate').click(); await settled();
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

test('without a verified Work model even the only map target requires the shared picker', async () => {
  const other = {...agent, agentId:'other', name:'另一位助手', identity:'c'.repeat(64)};
  for (const preference of [
    {agent:null,inherited:false},
    {agent:null,inherited:false,unavailable:other},
    {agent:null,inherited:false,conflict:{map:agent,review:other}},
    {agent:{...agent,profile:'earlier-profile'},inherited:true},
  ]) {
    const h = fixture({agentPreference:async()=>preference});
    try {
      await settled();
      assert.equal(h.button('map-generate').disabled,true);
      assert.equal(h.element.querySelector('[data-reader-work-map-agent]'),null);
      assert.equal(h.element.querySelector('[data-reader-work-map-default]'),null);
      const pick=h.button('work-map-generation-settings');
      assert.equal(pick.textContent,'选择阅读模型');
      pick.click(); h.button('map-generate').click(); await settled();
      assert.deepEqual(h.generationSettings,[['map',pick]]); assert.deepEqual(h.submissions,[]);
      if ('conflict' in preference) assert.match(h.q('[data-reader-work-map-agent-status]').textContent!,/不同|不一致|冲突/);
      if ('unavailable' in preference) assert.match(h.q('[data-reader-work-map-agent-status]').textContent!,/另一位助手/);
    } finally {h.close();}
  }
});

test('a map click rechecks a destination changed in another window before capturing any material', async () => {
  const other={...agent,name:'新服务',agentId:'new',identity:'c'.repeat(64)};
  let selected=agent;
  const h=fixture({agents:async()=>[agent,other],agentPreference:async()=>({agent:selected,inherited:false})});
  try {
    await settled();
    assert.match(h.q('[data-reader-work-map-destination]').textContent!,/研究助手/);
    selected=other; h.button('map-generate').click(); await settled();
    assert.deepEqual(h.capture,[]); assert.deepEqual(h.submissions,[]);
    assert.match(h.q('[data-reader-work-map-destination]').textContent!,/新服务/);
    h.button('map-generate').click(); await settled();
    assert.deepEqual(h.submissions,[other]);
  } finally {h.close();}
});

test('a standalone map port without a settings owner still accepts a one-time catalog choice', async () => {
  const h=fixture({preferredAgent:undefined},undefined,undefined,{},true);
  try {
    await settled(); assert.ok(h.button('map-generate').disabled);
    h.select('work-map-agent',agent.identity); h.button('map-generate').click(); await settled();
    assert.deepEqual(h.submissions,[agent]);
    assert.equal(h.element.querySelector('[data-reader-work-map-default]'),null);
  } finally {h.close();}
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
    assert.equal(h.q('[data-reader-map-canvas]').dataset.mapDocumentId,first.mapDocumentId);
    h.select('ai-map-select',second.mapDocumentId); await settled();
    // JSDOM has no SVG geometry. Send the same node payload the real renderer emits on a node click.
    const click = (id: string) => mapView(h.panel).click({getData:()=>id});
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

test('a generation finishing after a material swap retains the preview for explicit comparison', async () => {
  const finished = deferred<void>();
  let current: WorkMapDraft | null = null, oldViewCurrent: (() => boolean) | undefined, generated = 0;
  const a = fixture({current:async () => current, generate:async (_, source, _agent, options) => {
    assert.equal(source.sourceDocumentId,workspace.sourceDocumentId);
    oldViewCurrent = options?.isCurrent; generated++; current = draft('pending');
    await finished.promise; return current = draft();
  }});
  try {
    await settled();a.button('map-generate').click();await settled();
    a.panel.dispose();a.element.remove();
    assert.equal(oldViewCurrent?.(),false);
    const source = {...workspace, sourceDocumentId:second.sourceDocumentId, sourceTitle:second.sourceTitle, workspaceId:second.workspaceId};
    const b = fixture({}, {dom:a.dom,service:a.service,source});
    try {
      await settled();
      assert.equal(b.button('work-map-inspect').hidden,false);
      finished.resolve();await settled();
      assert.equal(generated,1);
      assert.equal(b.q('[data-reader-map-canvas]').dataset.previewOperationId,undefined);
      assert.equal(b.button('work-map-save').hidden,true);
      assert.equal(b.button('work-map-preview').hidden,false);
      b.button('work-map-preview').click();await settled();
      assert.equal(b.q('[data-reader-map-canvas]').dataset.previewOperationId,first.operationId);
      assert.match(b.q('[data-reader-work-map-source]').textContent!, /其他资料.*当前原文/);
      assert.match(b.q('[data-reader-work-map-scope]').textContent!, /另一篇原文/);
    } finally {b.close();}
  } finally {a.close();}
});

test('map generation uses the selected chapter without a reading-focus field and detects a changed chapter during capture', async () => {
  const send = deferred<WorkMapDraft>();
  let chapter = {id:'20261120000000-head001',text:'开始观察'};
  let capture:WorkMapCaptureOptions|undefined, submittedSource:string|undefined;
  const h = fixture({generate:async (_, source, _agent, options) => {
    submittedSource = source.sourceDocumentId;
    capture = options;
    return send.promise;
  }},undefined,undefined,{sourceChapter:()=>chapter});
  try {
    await settled();
    const tools = h.q('[data-reader-work-map-tools]');
    assert.equal(tools.querySelector('[data-reader-work-map-focus]'),null);
    assert.doesNotMatch(tools.textContent!,/填写.{0,12}重点|阅读重点（可选）/);
    h.select('work-map-scope-select','chapter');
    h.button('map-generate').click(); await settled();
    assert.ok(capture);
    assert.equal(Object.hasOwn(capture,'focus'),false);
    assert.deepEqual(capture.scope,{kind:'chapter',headingId:chapter.id,headingTitle:chapter.text});
    assert.equal(submittedSource,workspace.sourceDocumentId);
    assert.ok(capture.isCurrent?.());
    chapter = {id:'20261120000000-head002',text:'另一章'};
    h.panel.sourceScopeChanged();
    assert.equal(capture.isCurrent?.(),false);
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
    const recordedFocus = h.q('[data-reader-work-map-recorded-focus]').textContent!;
    assert.match(recordedFocus,/生成时|历史|旧版/);
    assert.ok(recordedFocus.includes(focusText));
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

test('a confirmed rejected draft starts a new automatic map only on a click and leaves its historical focus behind', async () => {
  const rejected:WorkMapDraft = {...draft('pending'), state:'rejected', qualityVersion:2, focus:focusText, issue:'P05 的引文与原文不符'};
  const replacement = {...agent,agentId:'review',identity:'c'.repeat(64),name:'复核助手'};
  let current = rejected, selected:WorkMapChoice|null=null;
  const sends:Array<{agent:string; options?:WorkMapCaptureOptions}> = [];
  const h = fixture({current:async () => current, agents:async () => [replacement], preferredAgent:async()=>selected, generate:async (_,source,choice,options) => {
    assert.equal(source.sourceDocumentId,workspace.sourceDocumentId);
    await options?.beforeCapture?.();
    assert.ok(options?.isCurrent?.());
    sends.push({agent:choice.agentId,options});
    return current = {...draft('pending'), operationId:'08607f69-50a9-4a25-9036-32f873fec179', agent:choice};
  }});
  try {
    await settled();
    assert.match(h.q('[data-reader-work-map-draft-status]').textContent!,/P05/);
    assert.equal(h.button('work-map-inspect').hidden,true);
    assert.equal(h.button('work-map-save').hidden,true);
    const retry = h.button('work-map-regenerate');
    assert.ok(!retry.hidden && retry.disabled);
    assert.equal(h.button('work-map-generation-settings').textContent,'选择阅读模型');
    assert.doesNotMatch(h.q('[data-reader-work-map-draft-status]').textContent!,/阅读重点/);
    h.panel.refresh(); await settled();
    assert.equal(h.element.querySelector('[data-reader-work-map-focus]'),null);
    assert.equal(sends.length,0);
    selected=replacement; h.panel.generationPreferenceChanged(); await settled();
    retry.click(); retry.click();
    await settled();
    const doc=h.dom.window.document;
    assert.deepEqual(h.capture,[]);
    assert.match(doc.querySelector('[data-decision-message]')!.textContent!,/全文/);
    doc.querySelector<HTMLButtonElement>('[data-decision-cancel]')!.click();await settled();
    assert.deepEqual(h.capture,[]);assert.equal(sends.length,0);
    retry.click();doc.querySelector<HTMLButtonElement>('[data-decision-accept]')!.click();await settled();
    assert.deepEqual(h.capture,['source']);
    assert.deepEqual(sends.map(send=>send.agent),['review']);
    assert.equal(sends[0].options?.replaceRejectedOperationId,first.operationId);
    assert.equal(Object.hasOwn(sends[0].options!,'focus'),false);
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
    assert.ok(!h.q('[data-reader-work-map-tools]').textContent!.includes(focusText));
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

test('map destination follows the Work model while an API receipt retains the original model',async()=>{
  const identity='e'.repeat(64);
  const api:WorkMapChoice={...agent,connectionId:'reader-model-api',agentId:'reader-api-'+identity.slice(0,32),name:'团队 API · maps.example',profile:'model-one',identity};
  const hermes={...agent,agentId:api.agentId};
  let selected=api;
  const h=fixture({agents:async()=>[api,hermes],agentPreference:async()=>({agent:selected,inherited:false})});
  const waiting=fixture({agents:async()=>[hermes],preferredAgent:async()=>hermes,current:async()=>({...draft('pending'),agent:api})});
  try {
    await settled();
    const dest=h.q('[data-reader-work-map-destination]');
    assert.match(dest.textContent!,/maps\.example/);assert.match(dest.textContent!,/model-one/);
    assert.match(dest.textContent!,/原文全文发送/);assert.doesNotMatch(dest.textContent!,/阅读重点|笔记/);
    selected=hermes; h.panel.generationPreferenceChanged(); await settled();
    assert.match(dest.textContent!,/Hermes.*研究助手/);assert.doesNotMatch(dest.textContent!,/maps\.example/);assert.deepEqual(h.submissions,[]);
    assert.match(waiting.q('[data-reader-work-map-draft-status]').textContent!,/Bridge.*回执/);assert.doesNotMatch(waiting.q('[data-reader-work-map-draft-status]').textContent!,/Hermes/);
    assert.match(waiting.q('[data-reader-work-map-destination]').textContent!,/maps\.example/);
  }finally{h.close();waiting.close();}
});

test('inspecting a saved operation never adopts a result from a different model with the same operation ID', async () => {
  const original=draft('pending'),other={...agent,identity:'f'.repeat(64),name:'其他服务'};
  const h=fixture({current:async()=>original,inspect:async()=>({...draft(),agent:other})});
  try {
    await settled();h.button('work-map-inspect').click();await settled();
    assert.equal(h.q('[data-reader-map-canvas]').dataset.previewOperationId,undefined);
    assert.equal(h.button('work-map-inspect').hidden,false);
    assert.match(h.q('[data-reader-work-map-draft-status]').textContent!,/研究助手/);
  } finally {h.close();}
});

test('losing the Bridge before a map send clears the stale destination without capturing the article',async()=>{
  let online=true;
  const h=fixture({agentPreference:async()=>{
    if(!online)throw Error('Bridge 连接中断');
    return {agent,inherited:false};
  }});
  try {
    await settled();online=false;h.button('map-generate').click();await settled();
    assert.equal(h.capture.length,0);assert.equal(h.submissions.length,0);
    assert.equal(h.button('map-generate').disabled,true);
    assert.equal(h.button('work-map-generation-settings').textContent,'选择阅读模型');
    assert.match(h.q('[data-reader-work-map-agent-status]').textContent!,/Bridge/);
    assert.equal(h.q('[data-reader-work-map-destination]').hidden,true);
  } finally {h.close();}
});

test('choosing a scope that still lacks an excerpt keeps the verified model visible',async()=>{
  const h=fixture();
  try {
    await settled();h.select('work-map-scope-select','selection');
    assert.ok(h.button('map-generate').disabled);
    assert.match(h.q('[data-reader-work-map-scope]').textContent!,/选择文字/);
    assert.match(h.q('[data-reader-work-map-destination]').textContent!,/Hermes.*研究助手/);
  } finally {h.close();}
});

test('a pending native map points to its local receipt and an offline saved map shows its service',async()=>{
 const identity='3'.repeat(64);
 const native:WorkMapChoice={...agent,identity,connectionId:'reader-hermes',agentId:'hermes-studio-'+identity.slice(0,32),name:'Hermes Studio · example/model'};
 const pending:WorkMapDraft={...draft(),state:'pending',preview:undefined,agent:native};
 const h=fixture({current:async()=>pending});
 try{
  await settled();
  assert.match(h.button('work-map-inspect').textContent!,/本机 Bridge 回执/);
  assert.match(h.q('[data-reader-work-map-draft-status]').textContent!,/服务端可能已处理/);
 }finally{h.close();}
 const map=saved(first.mapDocumentId);
 map.agentIdentity=identity;
 map.generatedBy.agent={agentId:native.agentId,connectionId:native.connectionId,profile:native.profile,installId:null};
 const opened=fixture({list:async()=>[map],load:async()=>map});
 try{
  await settled();
  const summary=opened.q('[data-reader-work-map-source]').textContent!;
  assert.match(summary,/Hermes Studio/);
  assert.ok(!summary.includes(native.agentId));
  assert.ok(opened.q('[data-reader-work-map-provenance]').textContent!.includes(native.agentId));
 }finally{opened.close();}
});

const pdfScope={kind:'pdf-pages' as const,attachmentDocumentId:'20261203000000-pdf0001',assetPath:'assets/synthetic.pdf',fileDigest:'c'.repeat(64),totalPages:451,fromPage:449,toPage:451};
test('PDF map mode opens the real generation tools and submits the prepared physical range',async()=>{
  let captured:WorkMapCaptureOptions|undefined;
  const h=fixture({generate:async(_work,_source,_agent,options)=>{captured=options;throw Error('synthetic boundary reached');}},undefined,undefined,{pdfSource:()=>({scope:pdfScope,label:'PDF 第449—451页'})});
  try{h.panel.setDocumentActive(false);await settled();await settled();
    assert.equal(h.q<HTMLElement>('[data-reader-outline-tools]').hidden,true);
    assert.equal(h.button('map-generate').disabled,false);
    h.button('map-generate').click();await settled();await settled();
    assert.deepEqual(captured?.scope,pdfScope);
    assert.match(h.q('[data-reader-work-map-notice]').textContent!,/synthetic boundary reached/);
  }finally{h.close();}
});
test('PDF generation is disabled until a verified range is ready, then invalidates again on edit',async()=>{
  let scope:typeof pdfScope|null=null;
  const h=fixture({},undefined,undefined,{pdfSource:()=>({scope,label:'PDF 页码范围'})});
  try{h.panel.setDocumentActive(false);await settled();await settled();assert.equal(h.button('map-generate').disabled,true);
    scope=pdfScope;h.panel.sourceScopeChanged();assert.equal(h.button('map-generate').disabled,false);
    scope=null;h.panel.sourceScopeChanged();assert.equal(h.button('map-generate').disabled,true);
  }finally{h.close();}
});

test('saved map opens in reading view; generation setup can be reopened without losing the map or sending anything',async()=>{
 const h=fixture({list:async()=>[first],load:async()=>first});
 try{await settled();await settled();
  assert.equal(h.element.classList.contains('reader-map-reading'),true);
  const canvas=h.q('[data-reader-map-canvas]');assert.equal(canvas.dataset.mapDocumentId,first.mapDocumentId);
  const toggle=h.button('map-setup');assert.equal(toggle.getAttribute('aria-expanded'),'false');
  toggle.click();assert.equal(toggle.getAttribute('aria-expanded'),'true');assert.equal(h.element.classList.contains('reader-map-reading'),false);
  assert.equal(canvas.dataset.mapDocumentId,first.mapDocumentId);assert.deepEqual(h.submissions,[]);
  toggle.click();assert.equal(h.element.classList.contains('reader-map-reading'),true);assert.equal(canvas.dataset.mapDocumentId,first.mapDocumentId);
 }finally{h.close();}
});

test('switching map modes while source capture waits does not cancel the requested generation',async()=>{
 const capture=deferred<void>();let accepted=false;
 const h=fixture({generate:async(_w,_s,_a,o)=>{await capture.promise;assert.equal(o?.isCurrent?.(),true,'display mode is not source ownership');accepted=true;return draft();}});
 try{await settled();h.button('map-generate').click();await settled();h.q<HTMLButtonElement>('[data-reader-map-mode="outline"]').click();
  capture.resolve();await settled();assert.equal(accepted,true);h.q<HTMLButtonElement>('[data-reader-map-mode="ai"]').click();await settled();
 }finally{h.close();}
});
