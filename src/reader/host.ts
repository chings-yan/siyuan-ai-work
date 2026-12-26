import { isValidDocumentRootId } from '../core.ts';
import { READER_ATTRS, type ReaderNativeDocument, type ReaderReadHost } from './types.ts';

const MAX_DOCUMENTS = 200;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
class ResponseTooLarge extends Error {}
const invalid = () => new Error('思源原生读取未能核实，请稍后重试');
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
function requireId(id: string): void { if (!isValidDocumentRootId(id)) throw new Error('需要有效的思源根文档 ID'); }
function blockAttrs(attrs: unknown, id: string): Record<string, string> {
  if (!record(attrs) || attrs.id !== id || Object.values(attrs).some(value => typeof value !== 'string')) throw invalid();
  return attrs as Record<string, string>;
}

/** 这里只检查版本底线；调用者仍须验证编辑器、PDF 和其他宿主能力。 */
export function supportsReaderVersion(version: string): boolean {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\+[\da-zA-Z.-]+)?$/.exec(version);
  if (!match) return false;
  const parts = match.slice(1, 4).map(Number);
  if (!parts.every(Number.isSafeInteger)) return false;
  const minimum = [3, 8, 10];
  for (let i = 0; i < 3; i++) if (parts[i] !== minimum[i]) return parts[i] > minimum[i];
  return true;
}

type IndexedDocument = { id: string; box: string; path: string };
export function indexedDocument(value: unknown): IndexedDocument {
  if (!record(value) || !isValidDocumentRootId(value.id) || value.root_id !== value.id || value.type !== 'd' || !isValidDocumentRootId(value.box) || typeof value.path !== 'string') throw invalid();
  const { id, box, path } = value as IndexedDocument;
  if (!path.startsWith('/') || !path.endsWith(`/${id}.sy`) || !path.slice(1, -3).split('/').every(isValidDocumentRootId)) throw invalid();
  return { id, box, path };
}

export class SiYuanReaderHost implements ReaderReadHost {
  private readonly timeoutMs: number;
  constructor(private readonly request: typeof fetch = (input, init) => globalThis.fetch(input, init), options: { timeoutMs?: number } = {}, private readonly flushIndex?:()=>Promise<unknown>) {
    this.timeoutMs = options.timeoutMs ?? 10000;
    if (!Number.isFinite(this.timeoutMs) || this.timeoutMs <= 0 || this.timeoutMs > 60000) throw invalid();
  }

  private async read(path: string, body: Record<string, unknown> = {}): Promise<unknown> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<never>((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new Error('思源原生读取超时')); }, this.timeoutMs);
    });
    const work = async () => {
      const response = await this.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin', mode: 'same-origin', cache: 'no-store', redirect: 'error', signal: controller.signal });
      if (controller.signal.aborted || response.status !== 200 || response.redirected || !response.body) throw invalid();
      if (Number(response.headers.get('content-length')) > MAX_RESPONSE_BYTES) throw new ResponseTooLarge('思源原生读取超出响应上限');
      const reader = response.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true });
      let bytes = 0, text = '', complete = false;
      try {
        while (true) {
          if (controller.signal.aborted) throw invalid();
          const chunk = await reader.read();
          if (controller.signal.aborted) throw invalid();
          if (chunk.done) break;
          bytes += chunk.value.byteLength;
          if (bytes > MAX_RESPONSE_BYTES) throw new ResponseTooLarge('思源原生读取超出响应上限');
          text += decoder.decode(chunk.value, { stream: true });
        }
        text += decoder.decode();
        const envelope: unknown = JSON.parse(text);
        if (controller.signal.aborted || !record(envelope) || envelope.code !== 0 || !Object.hasOwn(envelope, 'data')) throw invalid();
        // 3.8.10 的 SQL 成功信封保留完整性元数据；不能丢弃后把截断当完整枚举。
        if (path === '/api/query/sql') {
          const limit = envelope.limit;
          if (envelope.truncated !== false || typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 0 || !Array.isArray(envelope.data)) throw invalid();
          if (limit > 0 && envelope.data.length > limit) throw invalid();
        }
        complete = true;
        return envelope.data;
      } finally {
        if (!complete) { try { void reader.cancel().catch(() => {}); } catch { /* 流可能已经关闭。 */ } }
        try { reader.releaseLock(); } catch { /* 超时读取可能尚未完成。 */ }
      }
    };
    try { return await Promise.race([work(), expired]); }
    finally { if (timer !== undefined) clearTimeout(timer); controller.abort(); }
  }

  async version(): Promise<string> {
    const value = await this.read('/api/system/version');
    if (typeof value !== 'string' || value.length > 64) throw invalid();
    return value;
  }

  private async rows(stmt: string, limit: number): Promise<IndexedDocument[]> {
    // 刷新当前内核的待写索引；它不构成跨客户端事务或创建许可。
    await (this.flushIndex?.()??this.read('/api/sqlite/flushTransaction'));
    const value = await this.read('/api/query/sql', { stmt });
    if (!Array.isArray(value) || value.length >= limit) throw invalid();
    const rows = value.map(indexedDocument);
    if (new Set(rows.map(row => row.id)).size !== rows.length) throw invalid();
    return rows;
  }

  private async verifyLocation(row: IndexedDocument, id = row.id): Promise<void> {
    const info = await this.read('/api/block/getBlockInfo', { id });
    if (!record(info) || info.rootID !== row.id || info.box !== row.box || info.path !== row.path) throw invalid();
  }

  private async readBlockAttrs(ids: string[]): Promise<Record<string, Record<string, string>>> {
    if (!ids.length || ids.length > 50 || new Set(ids).size !== ids.length) throw invalid();
    ids.forEach(requireId);
    if (ids.length === 1) {
      const [id] = ids;
      return { [id]: blockAttrs(await this.read('/api/attr/getBlockAttrs', { id }), id) };
    }
    let batch: unknown;
    try {
      batch = await this.read('/api/attr/batchGetBlockAttrs', { ids });
    } catch (error) {
      // Preserve the individual document budget. Never retry missing keys,
      // malformed identities, permission failures, or transport errors.
      if (!(error instanceof ResponseTooLarge)) throw error;
      const middle = Math.floor(ids.length / 2);
      const first = await this.readBlockAttrs(ids.slice(0, middle));
      return Object.assign(first, await this.readBlockAttrs(ids.slice(middle)));
    }
    if (!record(batch) || Object.keys(batch).length !== ids.length) throw invalid();
    for (const id of ids) blockAttrs(batch[id], id);
    return batch as Record<string, Record<string, string>>;
  }

  async readDocumentAttrs(ids: string[], proofIds: string[] = []) {
    const attrs = await this.readBlockAttrs(proofIds.length ? [...ids,...proofIds] : ids);
    if (ids.some(id => attrs[id].type !== 'doc')) throw invalid();
    return attrs;
  }

  private async verify(row: IndexedDocument): Promise<ReaderNativeDocument> {
    await this.verifyLocation(row);
    const attrs = blockAttrs(await this.read('/api/attr/getBlockAttrs', { id: row.id }), row.id);
    if (attrs.type !== 'doc') throw invalid();
    return { id: row.id, notebookId: row.box, path: row.path, attrs };
  }

  private async documentRow(id: string) {
    requireId(id);
    const rows = await this.rows(`select id, root_id, box, path, type from blocks where id = '${id}' limit 2`, 2);
    if (!rows.length) return null;
    if (rows[0].id !== id) throw invalid();
    return rows[0];
  }

  async readDocument(id: string): Promise<ReaderNativeDocument | null> {
    const row = await this.documentRow(id);
    return row && this.verify(row);
  }

  async readCreationProof(id: string, proofId: string) {
    requireId(proofId);
    if (id === proofId) throw invalid();
    const row = await this.documentRow(id);
    if (!row) throw invalid();
    // Both native paths must still match the current index. Read attributes
    // together only after these checks, never across a root-attribute write.
    await Promise.all([this.verifyLocation(row),this.verifyLocation(row, proofId)]);
    const attrs = await this.readBlockAttrs([id, proofId]);
    if (attrs[id].type !== 'doc') throw invalid();
    return {document:{id,notebookId:row.box,path:row.path,attrs:attrs[id]},proof:attrs[proofId]};
  }

  private onlyCodeChild(rootId: string, blockId: string, row: unknown) {
    if (!record(row) || row.id !== blockId || row.type !== 'NodeCodeBlock') throw invalid();
    if (row.parentType === 'NodeDocument' && row.parentID !== rootId) throw invalid();
    return row.parentType === 'NodeDocument' && row.parentID === rootId &&
      row.previousID === '' && row.nextID === '';
  }

  async isOnlyCodeChild(rootId: string, blockId: string) {
    requireId(rootId);
    requireId(blockId);
    // SiYuan builds this from the live tree without serializing child
    // content and Markdown. Kramdown itself is read independently.
    const result = await this.read('/api/block/getBlockTreeInfos', { ids: [blockId] });
    if (!record(result) || Object.keys(result).length !== 1) throw invalid();
    return this.onlyCodeChild(rootId, blockId, result[blockId]);
  }

  async readCreationPayloadProofs(documents: ReaderNativeDocument[]) {
    if (documents.length !== 3) throw invalid();
    const roots = documents.map(doc => ({id:doc.id, box:doc.notebookId, path:doc.path}));
    const ids = documents.map(doc => doc.attrs[READER_ATTRS.payloadBlock]);
    const keys = [...roots.map(row => row.id), ...ids];
    keys.forEach(requireId);
    if (new Set(keys).size !== keys.length) throw invalid();
    // Each block must match its own root, notebook and indexed path before
    // requesting any attributes. No result is reused across a native write.
    await Promise.all(roots.map((row, i) => this.verifyLocation(row, ids[i])));
    const [attrs, trees] = await Promise.all([
      this.readBlockAttrs(ids),
      this.read('/api/block/getBlockTreeInfos', {ids}),
    ]);
    if (!record(trees) || Object.keys(trees).length !== ids.length) throw invalid();
    return new Map(roots.map(({id:rootId}, i) => {
      const blockId = ids[i];
      return [rootId, {rootId, blockId, attrs:attrs[blockId], onlyCode:this.onlyCodeChild(rootId, blockId, trees[blockId])}];
    }));
  }

  async readCreationTarget(id: string, parentId: string): Promise<ReaderNativeDocument> {
    requireId(id);
    requireId(parentId);
    if (id === parentId) throw invalid();
    // Include non-document blocks so a colliding block ID also stops creation.
    const rows = await this.rows(`select id, root_id, box, path, type from blocks where id in ('${id}', '${parentId}') limit 3`, 3);
    if (!rows.length || rows.some(row => row.id !== id && row.id !== parentId)) throw invalid();
    return this.verify(rows.find(row => row.id === id) ?? rows[0]);
  }

  async findRoleDocuments(sourceId: string): Promise<ReaderNativeDocument[]> {
    requireId(sourceId);
    const pageSize = 50;
    const readIndex = async () => {
      const all: IndexedDocument[] = [];
      let last = '';
      for (;;) {
        const page = await this.rows(`select distinct b.id, b.root_id, b.box, b.path, b.type from blocks b join attributes a on a.block_id = b.id where b.type = 'd' and a.name = '${READER_ATTRS.source}' and a.value = '${sourceId}' and b.id > '${last}' order by b.id limit ${pageSize}`, pageSize + 1);
        for (const row of page) {
          if (row.id <= last) throw invalid();
          last = row.id;
          all.push(row);
        }
        if (page.length < pageSize) return all;
      }
    };
    const rows = await readIndex();
    // A changing multi-page inventory cannot authorize creation of another shared Reader role.
    if (rows.length >= pageSize && JSON.stringify(rows) !== JSON.stringify(await readIndex())) throw invalid();
    const documents: ReaderNativeDocument[] = [];
    for (let i = 0; i < rows.length; i += pageSize) {
      const page = rows.slice(i, i + pageSize);
      for (let j = 0; j < page.length; j += 4) {
        await Promise.all(page.slice(j, j + 4).map(row => this.verifyLocation(row)));
      }
      const attrs = await this.readDocumentAttrs(page.map(row => row.id));
      for (const row of page) documents.push({ id: row.id, notebookId: row.box, path: row.path, attrs: attrs[row.id] });
    }
    return documents;
  }

  async listDirectDocuments(parentId: string): Promise<ReaderNativeDocument[]> {
    const parent = await this.readDocument(parentId);
    if (!parent) throw invalid();
    const value = await this.read('/api/filetree/listDocsByPath', { notebook: parent.notebookId, path: parent.path, maxListCount: 0, showHidden: true });
    if (!record(value) || value.box !== parent.notebookId || value.path !== parent.path || !Array.isArray(value.files) || value.files.length > MAX_DOCUMENTS) throw invalid();
    const ids = value.files.map(file => { if (!record(file) || !isValidDocumentRootId(file.id)) throw invalid(); return file.id as string; });
    if (new Set(ids).size !== ids.length) throw invalid();
    const documents: ReaderNativeDocument[] = [];
    for (const id of ids) {
      const child = await this.readDocument(id);
      if (!child || child.notebookId !== parent.notebookId || child.path !== `${parent.path.slice(0, -3)}/${id}.sy`) throw invalid();
      documents.push(child);
    }
    return documents;
  }
}
