import {isArticleQuestionMaterial,type ArticleQuestionMaterial} from '../reader/article-whole.ts';
import { isValidDocumentRootId } from '../core.ts';
import { adoptionDigest as sha256Text } from '../work/answer-adoption.ts';
import type { StoragePort } from '../work/store.ts';
import { isModelChatTarget, type ModelChatScope, type ModelChatTarget } from './contracts.ts';
import {isReaderPdfQuestionMaterial,type ReaderPdfQuestionMaterial} from '../reader/pdf-question.ts';

export interface ModelChatMaterial { id: string; title: string }
export interface ModelChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sourceDocumentId: string | null;
  sources?: ModelChatMaterial[];
  pdf?:ReaderPdfQuestionMaterial;article?:ArticleQuestionMaterial;
}
export interface ModelChatPending {
  id: string;
  question: string;
  sourceDocumentId: string | null;
  state: 'sending' | 'unknown' | 'failed' | 'cancelled';
  pdf?:ReaderPdfQuestionMaterial;article?:ArticleQuestionMaterial;
}
export interface ModelChat {
  id: string;
  title: string;
  target: ModelChatTarget;
  lifecycle: 'active' | 'archived';
  draft: string;
  messages: ModelChatMessage[];
  pending: ModelChatPending | null;
}
export interface ModelChatSnapshot {
  scope: ModelChatScope;
  revision: number;
  activeChatId: string | null;
  chats: ModelChat[];
}
export interface ModelChatAttempt {
  id: string;
  title: string;
  target: ModelChatTarget;
  messages: ModelChatMessage[];
  question: string;
  sourceDocumentId: string | null;
}
export type ModelChatLock = <T>(name: string, run: () => Promise<T>, ifAvailable?: boolean) => Promise<T>;
type Outcome = Exclude<ModelChatPending['state'], 'sending'>;
const MAX_PROMPT = 12_000, MAX_ANSWER = 65_536, MAX_TURNS = 40, MAX_CHATS = 64;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const invalid = () => new Error('普通对话记录损坏或版本不兼容，请核对原记录');
const changed = () => new Error('对话或发送状态已变化，请刷新后核对');
const pending = () => new Error('这条发送仍待核对，请先处理上次发送');
const storageKey = (scope: ModelChatScope) => 'model-chat-v1-' + scope.kind + '-' + scope.id;
const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
const text = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max;
const content = (value: unknown, max: number): value is string => text(value, max) && value.trim().length > 0;
const title = (value: unknown): value is string => content(value, 256) && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value);
const sourceId = (value: unknown) => value === null || isValidDocumentRootId(value);

function fields(value: unknown, keys: string[]): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
function checkedScope(value: unknown): ModelChatScope {
  if (!fields(value, ['kind', 'id']) || (value.kind !== 'work' && value.kind !== 'reader' && value.kind !== 'document')
      || !isValidDocumentRootId(value.id)) throw invalid();
  return { kind: value.kind, id: value.id };
}
function materials(value: unknown): value is ModelChatMaterial[] {
  return Array.isArray(value) && value.length <= 4
    && value.every(item => fields(item, ['id', 'title']) && isValidDocumentRootId(item.id) && title(item.title))
    && new Set(value.map(item => item.id)).size === value.length;
}
function validPending(value: unknown): value is ModelChatPending {
  const keys=['id','question','sourceDocumentId','state'];
  if(value&&typeof value==='object'&&Object.hasOwn(value,'pdf'))keys.push('pdf');
  if(value&&typeof value==='object'&&Object.hasOwn(value,'article'))keys.push('article');
  return fields(value, keys) && uuid(value.id)
    && content(value.question, MAX_PROMPT) && sourceId(value.sourceDocumentId)
    && (!Object.hasOwn(value,'article')||!Object.hasOwn(value,'pdf')&&isArticleQuestionMaterial(value.article)&&value.article.documentId===value.sourceDocumentId)
    && (!Object.hasOwn(value,'pdf')||isReaderPdfQuestionMaterial(value.pdf)&&value.pdf.documentId===value.sourceDocumentId)
    && (value.state === 'sending' || value.state === 'unknown' || value.state === 'failed' || value.state === 'cancelled');
}
function validMessage(value: unknown, role: ModelChatMessage['role']): value is ModelChatMessage {
  const keys = ['id', 'role', 'content', 'sourceDocumentId'];
  if (role === 'assistant' && value && typeof value === 'object' && Object.hasOwn(value, 'sources')) keys.push('sources');
  if(role==='user'&&value&&typeof value==='object'&&Object.hasOwn(value,'pdf'))keys.push('pdf');
  if(role==='user'&&value&&typeof value==='object'&&Object.hasOwn(value,'article'))keys.push('article');
  return fields(value, keys) && value.role === role && typeof value.id === 'string'
    && content(value.content, role === 'user' ? MAX_PROMPT : MAX_ANSWER) && sourceId(value.sourceDocumentId)
    && (!Object.hasOwn(value,'article')||!Object.hasOwn(value,'pdf')&&isArticleQuestionMaterial(value.article)&&value.article.documentId===value.sourceDocumentId)
    && (!Object.hasOwn(value,'pdf')||isReaderPdfQuestionMaterial(value.pdf)&&value.pdf.documentId===value.sourceDocumentId)
    && (!Object.hasOwn(value, 'sources') || (materials(value.sources) && value.sources.length > 0));
}
function validChat(value: unknown, operations: Set<string>): value is ModelChat {
  if (!fields(value, ['id', 'title', 'target', 'lifecycle', 'draft', 'messages', 'pending']) || !uuid(value.id)
      || !title(value.title) || !isModelChatTarget(value.target) || (value.lifecycle !== 'active' && value.lifecycle !== 'archived')
      || !text(value.draft, MAX_PROMPT) || !Array.isArray(value.messages)
      || value.messages.length > MAX_TURNS * 2 || value.messages.length % 2 !== 0) return false;
  for (let i = 0; i < value.messages.length; i += 2) {
    const user: unknown = value.messages[i], answer: unknown = value.messages[i + 1];
    if (!validMessage(user, 'user') || !validMessage(answer, 'assistant')) return false;
    const id = user.id.slice(0, 36);
    if (!uuid(id) || user.id !== id + '-user' || answer.id !== id + '-assistant'
        || user.sourceDocumentId !== answer.sourceDocumentId || operations.has(id)) return false;
    operations.add(id);
  }
  if (value.pending === null) return true;
  if (!validPending(value.pending) || value.lifecycle !== 'active' || operations.has(value.pending.id)
      || value.pending.question !== value.draft || value.messages.length === 2 * MAX_TURNS) return false;
  operations.add(value.pending.id);
  return true;
}
function journalDigest(record: object): Promise<string> {
  const canonical = JSON.stringify(record, (_key, entry: unknown) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry;
    const row = entry as Record<string, unknown>;
    return Object.fromEntries(Object.keys(row).sort().map(key => [key, row[key]]));
  });
  return sha256Text(canonical);
}
async function decode(value: unknown, scope: ModelChatScope, plugin: string): Promise<ModelChatSnapshot> {
  if (value === undefined) return { scope, revision: 0, activeChatId: null, chats: [] };
  if (!fields(value, ['schemaVersion', 'plugin', 'scope', 'revision', 'activeChatId', 'chats', 'checksum'])
      || value.schemaVersion !== 1 || value.plugin !== plugin || typeof value.revision !== 'number'
      || typeof value.checksum !== 'string' || !/^[a-f0-9]{64}$/.test(value.checksum)
      || !Number.isSafeInteger(value.revision) || value.revision < 1 || !Array.isArray(value.chats)
      || value.chats.length > MAX_CHATS) throw invalid();
  const savedScope = checkedScope(value.scope);
  if (savedScope.kind !== scope.kind || savedScope.id !== scope.id) throw invalid();
  const operations = new Set<string>();
  const chats: unknown[] = value.chats;
  if (!chats.every(item => validChat(item, operations)) || new Set(chats.map(c => c.id)).size !== chats.length) throw invalid();
  const active = chats.filter(c => c.lifecycle === 'active');
  if (active.length ? !uuid(value.activeChatId) || !active.some(c => c.id === value.activeChatId) : value.activeChatId !== null) throw invalid();
  const state = { scope, revision: value.revision, activeChatId: value.activeChatId as string | null, chats: structuredClone(chats) };
  if (await journalDigest({ schemaVersion: 1, plugin, ...state }) !== value.checksum) throw invalid();
  return state;
}
function sameJson(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const entries = Object.entries(a);
  return entries.length === Object.keys(b).length && entries.every(([key, value]) =>
    Object.hasOwn(b, key) && sameJson(value, (b as Record<string, unknown>)[key]));
}
function findChat(state: ModelChatSnapshot, id: string) {
  const chat = state.chats.find(c => c.id === id);
  if (!chat) throw changed();
  return chat;
}
function editableChat(state: ModelChatSnapshot, id: string) {
  const chat = findChat(state, id);
  if (chat.lifecycle !== 'active') throw changed();
  if (chat.pending) throw pending();
  return chat;
}
function checkDraft(chat: ModelChat, expectedDraft: string | undefined): void {
  if (expectedDraft !== undefined && chat.draft !== expectedDraft) throw new Error('草稿已在另一窗口更改，请刷新后核对');
}
async function nativeLock<T>(name: string, run: () => Promise<T>, ifAvailable = false): Promise<T> {
  if (!globalThis.navigator?.locks) throw new Error('当前环境缺少普通对话的跨窗口写入锁');
  return navigator.locks.request(name, { mode: 'exclusive', ifAvailable }, async lock => {
    if (!lock) throw new Error('另一个窗口仍在处理这次发送，请稍后核对');
    return run();
  });
}

/** Authoritative local ordinary-chat journal. The checked storage belongs to this plugin installation. */
export class ModelChatStore {
  private disposed = false;
  private readonly leases = new Map<string, { name: string; release(): void; finished: Promise<void> }>();
  constructor(private readonly storage: StoragePort, private readonly pluginName: string, private readonly lock: ModelChatLock = nativeLock) {
    if (!/^[a-z0-9_-]{1,160}$/.test(pluginName)) throw invalid();
  }

  private async load(scope: ModelChatScope): Promise<ModelChatSnapshot> {
    return decode(await this.storage.loadData(storageKey(scope)), scope, this.pluginName);
  }
  async read(scope: ModelChatScope): Promise<ModelChatSnapshot> {
    const state = await this.load(checkedScope(scope));
    // Only the dispatcher knows that an unanswered request is live. A reopened view must never replay it.
    for (const chat of state.chats) {
      if (chat.pending?.state === 'sending' && this.leases.get(chat.pending.id)?.name !== this.leaseName(state.scope, chat.id))
        chat.pending.state = 'unknown';
    }
    return state;
  }
  private async update(scope: ModelChatScope, change: (state: ModelChatSnapshot) => void | false): Promise<ModelChatSnapshot> {
    const key = storageKey(scope);
    return this.lock(this.pluginName + ':' + key, async () => {
      if (this.disposed) throw changed();
      const state = await this.load(scope);
      if (this.disposed) throw changed();
      if (change(state) === false) return state;
      state.revision++;
      if (!Number.isSafeInteger(state.revision)) throw invalid();
      const payload = { schemaVersion: 1, plugin: this.pluginName, ...state };
      const record = { ...payload, checksum: await journalDigest(payload) };
      // Reserve space for a worst-case JSON-escaped answer and four source labels for each active send.
      const reserved = state.chats.filter(c => c.pending?.state === 'sending').length * (6 * MAX_ANSWER + 8192);
      if (new TextEncoder().encode(JSON.stringify(record)).length + reserved > MAX_FILE_BYTES)
        throw new Error('此范围的普通对话存储已满，请先整理已保存的对话');
      await this.storage.saveData(key, structuredClone(record));
      if (!sameJson(record, await this.storage.loadData(key))) throw new Error('普通对话写后读回未能核实，请刷新核对原操作');
      return state;
    });
  }

  async create(scope: ModelChatScope, target: ModelChatTarget, name?: string): Promise<ModelChat> {
    if (!isModelChatTarget(target) || (name !== undefined && !title(name))) throw new Error('模型身份或对话名称无效');
    const binding = structuredClone(target), id = crypto.randomUUID();
    const state = await this.update(checkedScope(scope), state => {
      if (state.chats.length >= MAX_CHATS) throw new Error('此范围的普通对话数量已达上限，请先整理已有对话');
      state.chats.push({ id, title: name ?? ('对话 ' + (state.revision + 1)), target: binding,
        lifecycle: 'active', draft: '', messages: [], pending: null });
      state.activeChatId = id;
    });
    return findChat(state, id);
  }
  async select(scope: ModelChatScope, chatId: string): Promise<void> {
    await this.update(checkedScope(scope), state => {
      if (findChat(state, chatId).lifecycle !== 'active') throw changed();
      if (state.activeChatId === chatId) return false;
      state.activeChatId = chatId;
    });
  }
  async setEffort(scope:ModelChatScope,chatId:string,expected:ModelChatTarget,value:string):Promise<void> {
    const target={...expected};
    if(value)target.reasoningEffort=value;
    else delete target.reasoningEffort;
    if(!isModelChatTarget(target))throw Error('无效的思考强度。');
    await this.update(checkedScope(scope),state=>{
      const chat=editableChat(state,chatId);
      if(chat.target.identity!==expected.identity||chat.target.reasoningEffort!==expected.reasoningEffort)throw changed();
      if(chat.target.reasoningEffort===target.reasoningEffort)return false;
      // A strength change never rebinds an existing transcript to another model or service.
      if(value)chat.target.reasoningEffort=value;else delete chat.target.reasoningEffort;
    });
  }
  async setDraft(scope: ModelChatScope, chatId: string, draft: string, expectedDraft?: string): Promise<void> {
    if (!text(draft, MAX_PROMPT)) throw new Error('草稿过长，请将问题控制在 12000 字以内');
    await this.update(checkedScope(scope), state => {
      const chat = editableChat(state, chatId);
      if (chat.draft === draft) return false;
      checkDraft(chat, expectedDraft);
      chat.draft = draft;
    });
  }
  async lifecycle(scope: ModelChatScope, chatId: string, action: 'archive' | 'restore' | 'delete'): Promise<void> {
    await this.update(checkedScope(scope), state => {
      const chat = findChat(state, chatId);
      if (chat.pending) throw pending();
      switch (action) {
        case 'archive':
          if (chat.lifecycle !== 'active') throw changed();
          chat.lifecycle = 'archived';
          break;
        case 'restore':
          if (chat.lifecycle !== 'archived') throw changed();
          chat.lifecycle = 'active';
          state.activeChatId = chatId;
          return;
        case 'delete':
          state.chats = state.chats.filter(c => c.id !== chatId);
          break;
        default: throw changed();
      }
      if (state.activeChatId === chatId) state.activeChatId = state.chats.find(c => c.lifecycle === 'active')?.id ?? null;
    });
  }

  private leaseName(scope: ModelChatScope, chatId: string): string {
    if (!uuid(chatId)) throw changed();
    return this.pluginName + ':' + storageKey(scope) + ':chat:' + chatId;
  }
  private async release(id: string): Promise<void> {
    const lease = this.leases.get(id);
    if (!lease) return;
    this.leases.delete(id);
    lease.release();
    // An unavailable lock also ends the request; its rejection goes to the original claimant.
    await lease.finished.catch(() => {});
  }
  private async hold(name: string, id: string): Promise<void> {
    if (this.disposed) throw changed();
    let entered!: () => void, release!: () => void;
    const granted = new Promise<void>(resolve => { entered = resolve; });
    const untilRelease = new Promise<void>(resolve => { release = resolve; });
    // Keep a separate per-chat Web Lock through dispatch. A tab crash releases this lock in the browser.
    const finished = this.lock(name, async () => { entered(); await untilRelease; }, true);
    this.leases.set(id, { name, release, finished });
    try {
      await Promise.race([granted, finished]);
      if (this.disposed) throw changed();
    } catch (error) {
      await this.release(id);
      throw error;
    }
  }
  async begin(scope: ModelChatScope, chatId: string, question: string, sourceDocumentId: string | null = null,
              expectedDraft?: string,pdf?:ReaderPdfQuestionMaterial,article?:ArticleQuestionMaterial): Promise<ModelChatAttempt> {
    const location = checkedScope(scope);
    if (!content(question, MAX_PROMPT) || !sourceId(sourceDocumentId)) throw new Error('问题或原文标识无效，请核对后再发送');
    const prepared=pdf===undefined?undefined:structuredClone(pdf),book=article===undefined?undefined:structuredClone(article);
    if(book&&(!isArticleQuestionMaterial(book)||book.documentId!==sourceDocumentId||prepared||await sha256Text(book.text)!==book.digest||await sha256Text(book.documentContext)!==book.analysisDigest))throw Error('整本问答资料无法核验');
    if(prepared&&(!isReaderPdfQuestionMaterial(prepared)||prepared.documentId!==sourceDocumentId||await sha256Text(prepared.text)!==prepared.digest))throw Error('PDF 问答的文字或物理页范围无法核验。');
    const id = crypto.randomUUID();
    await this.hold(this.leaseName(location, chatId), id);
    try {
      const next = await this.update(location, state => {
        const chat = editableChat(state, chatId);
        checkDraft(chat, expectedDraft);
        if (chat.messages.length >= MAX_TURNS * 2) throw new Error('此对话已有 40 轮已保存的问答，请新建对话继续');
        chat.draft = question;
        chat.pending = { id, question, sourceDocumentId, state: 'sending',...(prepared?{pdf:prepared}:{}),...(book?{article:book}:{}) };
      });
      if (this.disposed) throw changed();
      const chat = findChat(next, chatId);
      return { id, title: chat.title, target: chat.target, messages: chat.messages, question, sourceDocumentId };
    } catch (error) {
      await this.release(id);
      throw error;
    }
  }
  private async settle(scope: ModelChatScope, chatId: string, id: string,
                       change: (chat: ModelChat, intent: ModelChatPending) => void): Promise<void> {
    const location = checkedScope(scope), owner = this.leases.get(id);
    if (!owner || owner.name !== this.leaseName(location, chatId)) throw changed();
    try {
      await this.update(location, state => {
        const chat = findChat(state, chatId);
        if (this.leases.get(id) !== owner || chat.pending?.id !== id || chat.pending.state !== 'sending') throw changed();
        change(chat, chat.pending);
      });
    } finally { await this.release(id); }
  }
  async complete(scope: ModelChatScope, chatId: string, id: string, answer: string,
                 sources: readonly ModelChatMaterial[] = []): Promise<void> {
    if (!content(answer, MAX_ANSWER) || !materials(sources)) throw new Error('回答或已读材料清单无效，请核对这次发送');
    const confirmedSources = sources.map(({ id, title }) => ({ id, title }));
    await this.settle(scope, chatId, id, (chat, intent) => {
      const sourceDocumentId = intent.sourceDocumentId;
      chat.messages.push({ id: id + '-user', role: 'user', content: intent.question, sourceDocumentId,...(intent.pdf?{pdf:intent.pdf}:{}),...(intent.article?{article:intent.article}:{}) },
        { id: id + '-assistant', role: 'assistant', content: answer, sourceDocumentId,
          ...(confirmedSources.length ? { sources: confirmedSources } : {}) });
      chat.draft = '';
      chat.pending = null;
    });
  }
  async fail(scope: ModelChatScope, chatId: string, id: string, outcome: Outcome): Promise<void> {
    if (outcome !== 'unknown' && outcome !== 'failed' && outcome !== 'cancelled') throw changed();
    await this.settle(scope, chatId, id, (_chat, intent) => { intent.state = outcome; });
  }
  async recover(scope: ModelChatScope, chatId: string, id: string): Promise<void> {
    const location = checkedScope(scope);
    await this.lock(this.leaseName(location, chatId), async () => {
      await this.update(location, state => {
        const chat = findChat(state, chatId);
        if (!chat.pending || chat.pending.id !== id) throw changed();
        chat.pending = null;
      });
    }, true);
  }
  async dispose(): Promise<void> {
    this.disposed = true;
    await Promise.all([...this.leases.keys()].map(id => this.release(id)));
  }
}
