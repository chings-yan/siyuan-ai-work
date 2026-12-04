import { isValidDocumentRootId } from '../core.ts';
import type { ReaderAiContext } from '../reader/ai-context.ts';
import { LINKED_NOTES_ATTR } from '../reader/note-selection.ts';
import type { ReaderWorkContext } from '../reader/work-context.ts';
import type { CatalogDocument } from '../work/catalog.ts';
import type { WorkMaterials } from '../work/materials.ts';
import type { SiYuanWorkHost } from '../work/siyuan-host.ts';
import type { ModelChatContext, ModelChatMountContext, ModelChatScope } from './contracts.ts';

interface DockMaterials {
  workContext: Pick<ReaderWorkContext, 'load'>;
  materials: Pick<WorkMaterials, 'list'>;
  host: Pick<SiYuanWorkHost, 'getDocumentTitle' | 'getDocumentRoot' | 'getAttrs'>;
  article: Pick<ReaderAiContext, 'capture' | 'revalidate'>;
  readNativeText(id: string): Promise<string>;
  linkedReaderNotes(ids: readonly string[]): Promise<ReadonlySet<string>>;
  canInspectReader?(): boolean;
}
type ReadKernel = (path: string, body: Record<string, unknown>) => Promise<unknown>;
const invalid = () => new Error('无法核实当前工作区或原文的归属，请重新选择');
const unavailable = () => new Error('部分资料的归属或阅读笔记绑定暂不可核验，请使用仅提问或重新选择资料');
const changed = () => new Error('原文、资料归属或当前页面已变化，请核对后重新发送');
const safeTitle = (value: unknown): value is string => typeof value === 'string' && !!value.trim()
  && value.length <= 256 && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value);

/** A linked Reader note can be an ordinary document with no Reader attributes of its own.
 * Query only the candidate IDs, including links owned by a source outside the current Work. */
export async function linkedModelChatNotes(call: ReadKernel, ids: readonly string[]): Promise<ReadonlySet<string>> {
  const candidates = [...new Set(ids)], found = new Set<string>();
  if (!candidates.every(isValidDocumentRootId)) throw invalid();
  if (!candidates.length) return found;
  await call('/api/sqlite/flushTransaction', {});
  for (let start = 0; start < candidates.length; start += 100) {
    const batch = candidates.slice(start, start + 100);
    const values = batch.map(id => "'" + id + "'").join(',');
    const rows = await call('/api/query/sql', { stmt: "select distinct value as id from attributes where name='" +
      LINKED_NOTES_ATTR + "' and value in (" + values + ") limit " + (batch.length + 1) });
    if (!Array.isArray(rows) || rows.length > batch.length) throw unavailable();
    for (const row of rows) {
      if (!row || !batch.includes(row.id) || found.has(row.id)) throw unavailable();
      found.add(row.id);
    }
  }
  return found;
}

function originalText(raw: string): string {
  if (typeof raw !== 'string' || raw.length > 256_000 || /^\s*%PDF-/.test(raw)) throw unavailable();
  // Native Kramdown is inert text. No export, link expansion, embeds or asset fetches occur here.
  const text = raw.replace(/^[ \t]*\{:[^\r\n]*\}[ \t]*$/gm, '')
    .replace(/\bdata:[^\s)<>]+/gi, '[内嵌资源]').trim();
  if (!text || text.length > 60_000) throw new Error('当前原文为空或超过 60000 字符，请选择较短原文或仅提问');
  return text;
}

export function dockModelChatContext(input: ModelChatScope, current: () => boolean, deps: DockMaterials): ModelChatMountContext {
  const { kind, id } = input;
  if ((kind !== 'work' && kind !== 'document') || !isValidDocumentRootId(id)) throw invalid();
  const check = () => { if (!current()) throw changed(); };
  async function nativeTitle(docId: string): Promise<string | null> {
    check();
    const [root, attrs, title] = await Promise.all([
      deps.host.getDocumentRoot(docId), deps.host.getAttrs(docId), deps.host.getDocumentTitle(docId),
    ]);
    check();
    if (root !== docId || !attrs || attrs.id !== docId || attrs.type !== 'doc' || !safeTitle(title)) throw invalid();
    if (Object.keys(attrs).some(name => name.startsWith('custom-hermes-reader-'))) return null;
    return title;
  }
  async function assertDocument(docId: string, expectedTitle?: string): Promise<string> {
    const title = await nativeTitle(docId);
    if (title === null || (expectedTitle !== undefined && title !== expectedTitle)) throw changed();
    return title;
  }
  async function loadWork() {
    check();
    const view = await deps.workContext.load(id, { tasks: false });
    check();
    if (view.work.id !== id || !view.materials.some(row => row.kind === 'root' && row.documentId === id)) throw invalid();
    return view;
  }
  async function allowed() {
    if (deps.canInspectReader?.() === false) throw unavailable();
    const view = await loadWork();
    if (view.issues.some(issue => !issue.startsWith('任务关系暂不可读：'))) throw unavailable();
    const docs: CatalogDocument[] = [];
    for (const row of view.materials) {
      if (row.kind === 'reference') continue;
      if ((row.kind !== 'child' && row.kind !== 'root') || (row.kind === 'root') !== (row.documentId === id)
          || !isValidDocumentRootId(row.documentId) || !safeTitle(row.title)) throw unavailable();
      docs.push({ id: row.documentId, kind: row.kind, title: { value: row.title }, sourceState: 'verified', readerEligible: true });
    }
    const members = new Map(docs.map(doc => [doc.id, doc]));
    if (members.size !== docs.length) throw unavailable();
    const [listing, linked] = await Promise.all([deps.materials.list(id, docs), deps.linkedReaderNotes([...members.keys()])]);
    check();
    if (listing.issues.length || deps.canInspectReader?.() === false) throw unavailable();
    const excluded = new Set(linked), eligible = new Map<string, string>();
    for (const row of listing.items) {
      if (row.workId !== id || !isValidDocumentRootId(row.id)) throw unavailable();
      if (row.derived || (row.category !== 'document' && row.category !== 'appendix')) {
        excluded.add(row.id);
        if (row.derived?.role === 'reader-pdf' && row.derived.pdf?.primary) excluded.add(row.derived.sourceDocumentId);
        continue;
      }
      const member = members.get(row.id);
      if (!member || row.sourceState !== 'verified' || row.kind !== member.kind || !safeTitle(row.title.value)
          || row.title.value !== member.title.value || eligible.has(row.id)) throw unavailable();
      eligible.set(row.id, row.title.value);
    }
    for (const sensitive of excluded) eligible.delete(sensitive);
    return eligible;
  }
  async function readOriginal(docId: string, title: string) {
    await assertDocument(docId, title);
    if (kind === 'work') { await deps.article.revalidate(id, docId); check(); }
    // A pure native read of this exact root preserves authored references as inert text.
    const first = await deps.readNativeText(docId);
    check();
    const text = originalText(first);
    if (first !== await deps.readNativeText(docId)) throw changed();
    check();
    if (kind === 'work') { await deps.article.revalidate(id, docId); check(); }
    await assertDocument(docId, title);
    return text;
  }
  async function prepare(shareId: string): Promise<ModelChatContext> {
    check();
    if (shareId === 'none') {
      const revalidate = async () => { if (kind === 'work') await loadWork(); else await assertDocument(id); };
      await revalidate();
      return { title: '仅问题和聊天历史', text: '', sourceDocumentId: null, revalidate };
    }
    if (kind === 'document' && shareId === 'document') {
      const title = await assertDocument(id), text = await readOriginal(id, title);
      return { title, text, sourceDocumentId: id, revalidate: async () => {
        if (await readOriginal(id, title) !== text) throw changed();
      } };
    }
    if (kind !== 'work' || shareId !== 'work-materials') throw invalid();
    await allowed();
    const offered = new Map<string, string>(), opened = new Map<string, string>();
    function verifyOffered(rows: Map<string, string>) {
      for (const [key, title] of offered) {
        if (rows.get(key) !== title) throw changed();
      }
    }
    return { title: '本工作区内的文档', text: '', sourceDocumentId: null,
      revalidate: async () => {
        verifyOffered(await allowed());
        for (const [key, text] of opened) {
          if (await readOriginal(key, offered.get(key)!) !== text) throw changed();
        }
        // A plain document can become another Reader's private note while its native body is read.
        if (opened.size) verifyOffered(await allowed());
      },
      tools: {
        search: async query => {
          if (typeof query !== 'string' || query.length > 128) throw invalid();
          const entries = await allowed(), phrase = query.trim().toLocaleLowerCase();
          verifyOffered(entries);
          const candidates = [...entries].filter(([, title]) => title.toLocaleLowerCase().includes(phrase)).slice(0, 12);
          const matches = await Promise.all(candidates.map(async ([key, title]) => {
            const actual = await nativeTitle(key);
            if (actual === null) return null;
            if (actual !== title) throw changed();
            return { id: key, title };
          }));
          check();
          const results = matches.filter(row => row !== null);
          for (const row of results) offered.set(row.id, row.title);
          return results;
        },
        read: async key => {
          const title = offered.get(key);
          if (!title || (await allowed()).get(key) !== title) throw changed();
          const text = await readOriginal(key, title);
          if ((await allowed()).get(key) !== title || (opened.has(key) && opened.get(key) !== text)) throw changed();
          opened.set(key, text);
          return { id: key, title, text };
        },
      },
    };
  }
  const shares = kind === 'work'
    ? [{ id: 'work-materials', label: '查阅本工作区内的文档', available: () => deps.canInspectReader?.() !== false }]
    : [{ id: 'document', label: '共享当前文档的原文' }];
  return { scope: { kind, id }, shares, current, prepare };
}
