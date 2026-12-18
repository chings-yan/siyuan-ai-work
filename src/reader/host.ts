import { isValidDocumentRootId } from '../core.ts';
import { READER_ATTRS, type ReaderNativeDocument, type ReaderReadHost } from './types.ts';

const MAX_DOCUMENTS = 200;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const invalid = () => new Error('思源原生读取未能核实，请稍后重试');
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
function requireId(id: string): void { if (!isValidDocumentRootId(id)) throw new Error('需要有效的思源根文档 ID'); }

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
  constructor(private readonly request: typeof fetch = (input, init) => globalThis.fetch(input, init), options: { timeoutMs?: number } = {}) {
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
      if (controller.signal.aborted || response.status !== 200 || response.redirected || !response.body || Number(response.headers.get('content-length')) > MAX_RESPONSE_BYTES) throw invalid();
      const reader = response.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true });
      let bytes = 0, text = '', complete = false;
      try {
        while (true) {
          if (controller.signal.aborted) throw invalid();
          const chunk = await reader.read();
          if (controller.signal.aborted) throw invalid();
          if (chunk.done) break;
          bytes += chunk.value.byteLength;
          if (bytes > MAX_RESPONSE_BYTES) throw invalid();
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
    await this.read('/api/sqlite/flushTransaction');
    const value = await this.read('/api/query/sql', { stmt });
    if (!Array.isArray(value) || value.length >= limit) throw invalid();
    const rows = value.map(indexedDocument);
    if (new Set(rows.map(row => row.id)).size !== rows.length) throw invalid();
    return rows;
  }

  private async verify(row: IndexedDocument): Promise<ReaderNativeDocument> {
    const info = await this.read('/api/block/getBlockInfo', { id: row.id });
    if (!record(info) || info.rootID !== row.id || info.box !== row.box || info.path !== row.path) throw invalid();
    const attrs = await this.read('/api/attr/getBlockAttrs', { id: row.id });
    if (!record(attrs) || attrs.id !== row.id || attrs.type !== 'doc' || Object.values(attrs).some(value => typeof value !== 'string')) throw invalid();
    return { id: row.id, notebookId: row.box, path: row.path, attrs: { ...attrs } as Record<string, string> };
  }

  async readDocument(id: string): Promise<ReaderNativeDocument | null> {
    requireId(id);
    const rows = await this.rows(`select id, root_id, box, path, type from blocks where id = '${id}' limit 2`, 2);
    if (!rows.length) return null;
    if (rows[0].id !== id) throw invalid();
    return this.verify(rows[0]);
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
    for (let i = 0; i < rows.length; i += 4) {
      documents.push(...await Promise.all(rows.slice(i, i + 4).map(row => this.verify(row))));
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
