import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, operationA, source, type Block } from './helpers/reader-native-fixture.ts';

const marker = 'custom-hermes-reader-template-key';
const owned = (blocks: Map<string, Block>, notes: string) => [...blocks.values()].filter(b => b.root === notes);

test('new template is three adjacent editable paragraphs inside the chosen chapter and keeps edited keyed paragraphs', async () => {
  const f = fixture('outline'), library = f.library(), w = await library.createWorkspace(source, '笔记', operationA);
  const [first, second] = await library.notesOutline(w);
  await library.insertTemplate(w, first.id);
  const before = owned(f.blocks, w.notesDocumentId);
  const inserted = before.slice(before.findIndex(b => b.id === first.id) + 1, before.findIndex(b => b.id === second.id));
  assert.deepEqual(inserted.map(b => [b.type, b.attrs[marker]]), [['p','core'],['p','understanding'],['p','quotes']]);
  for (const b of inserted) assert.match(b.markdown, /^\*\*[^*]+\*\* .+？/);
  const edited = inserted[0];
  edited.markdown = edited.content = '只留下了我改写过的段落。';
  await f.library().insertTemplate(w, first.id);
  assert.deepEqual(owned(f.blocks, w.notesDocumentId).map(b => b.id), before.map(b => b.id));
  assert.equal(f.blocks.get(edited.id)?.content, '只留下了我改写过的段落。');
  // Native editing can retain the marker when the reader changes the block type.
  edited.type = 'h'; edited.subType = 'h4'; edited.markdown = '#### '+edited.content;
  await f.library().insertTemplate(w, first.id);
  assert.deepEqual(owned(f.blocks,w.notesDocumentId).map(b => b.id), before.map(b => b.id));
});

test('missing paragraphs are filled alongside legacy unmarked and renamed keyed H3s without rewriting them', async () => {
  const f = fixture('outline'), library = f.library(), w = await library.createWorkspace(source, '笔记', operationA);
  const [, second] = await library.notesOutline(w);
  const blocks = [
    { id: '20261115000000-old0001', type: 'h', subType: 'h3', markdown: '### 核心观点', content: '核心观点', attrs: {} },
    { id: '20261115000000-own0001', type: 'p', markdown: '实际想法', content: '实际想法', attrs: {} },
    { id: '20261115000000-old0002', type: 'h', subType: 'h3', markdown: '### 自拟小标题', content: '自拟小标题', attrs: { [marker]: 'understanding' } },
  ];
  for (const b of blocks) f.blocks.set(b.id, { ...b, root: w.notesDocumentId, attrs: {id: b.id, ...b.attrs} as Record<string,string> });
  const original = structuredClone(owned(f.blocks, w.notesDocumentId));
  await library.insertTemplate(w, second.id);
  await library.insertTemplate(w, second.id);
  const after = owned(f.blocks, w.notesDocumentId);
  assert.deepEqual(after.slice(0,-1), original);
  assert.deepEqual([after.at(-1)?.type, after.at(-1)?.attrs[marker]], ['p','quotes']);
});

test('lost template receipts never replay writes, including native partial receipts', async () => {
  for (const partial of [false, true]) {
    const f = fixture('outline'), library = f.library(), w = await library.createWorkspace(source, '笔记', operationA);
    const [first] = await library.notesOutline(w), call = f.options.kernel.call;
    let writes = 0;
    f.options.kernel.call = async (path, body) => {
      if (path !== '/api/block/insertBlock') return call(path, body);
      writes++;
      const data = String(body?.data);
      await call(path, {...body, data: partial ? data.slice(0,data.indexOf('\n\n')) : data});
      throw Error('模板回执中断');
    };
    await assert.rejects(library.insertTemplate(w, first.id), /回执/);
    if (partial) await assert.rejects(f.library().insertTemplate(w, first.id), /未知|核验/);
    else await f.library().insertTemplate(w, first.id);
    assert.equal(writes, 1);
    assert.equal(owned(f.blocks,w.notesDocumentId).filter(b => b.attrs[marker]).length, partial ? 1 : 3);
  }
});

test('unknown template journal states never authorize a fresh insertion', async () => {
  const f = fixture('outline'), library = f.library(), w = await library.createWorkspace(source, '笔记', operationA);
  const [first] = await library.notesOutline(w), key = 'reader-v1-template-' + w.notesDocumentId + '-' + first.id;
  f.disk.set(key, {schemaVersion:1, notesId:w.notesDocumentId, headingId:first.id, operation:operationA, state:'unrecognized', ids:['20261115000000-old0001']});
  await assert.rejects(library.insertTemplate(w, first.id), /日志/);
  assert.equal(owned(f.blocks,w.notesDocumentId).filter(b => b.attrs[marker]).length, 0);
});

test('note capture removes only recognized scaffold and retains edits, replacements and appended prose', async () => {
  const mod = await import('../src/reader/note-template.ts').catch(() => null);
  assert.ok(mod?.authoredTemplateText, 'native template text extraction is available');
  const text = mod.authoredTemplateText;
  const guide = '作者最想说明什么？哪条依据最关键？';
  assert.equal(text('core', '核心观点 '+guide), '');
  assert.equal(text('core', '核心观点'+guide+'我认为证据尚少。'), '我认为证据尚少。');
  assert.equal(text('core', '核心观点\n'+guide+'\n  第一行\n第二行'), '第一行\n第二行');
  assert.equal(text('core', '核心观点：我不确定。'), '我不确定。');
  assert.equal(text('core', '作者提出哪两项证据？'), '作者提出哪两项证据？');
  assert.equal(text('quotes', '摘录本已经装订。'), '摘录本已经装订。');
  assert.equal(text(undefined, '核心观点 '+guide), '');
  assert.equal(text(undefined, guide), '');
  assert.equal(text(undefined, '核心观点 与上次不同。'), '核心观点 与上次不同。');
});
