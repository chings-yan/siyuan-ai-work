export type ContextRef = { documentId: string; blockId: string | null; kind: 'document' | 'block' };
export type ChatAdapter = 'serve' | 'studio' | 'legacy-api' | 'unresolved';
export type ChatState = 'creating' | 'pending' | 'ready' | 'unknown' | 'source-unknown';
export type LegacyChatLink = { chatId: string; workId: string; documentRootId: string; connectionId: string };
export type ChatLink = Omit<LegacyChatLink, 'workId'> & { workId: string | null; adapter: ChatAdapter; profile: string; storedSessionId: string | null; legacyCandidateId?: string; legacyBridgeUrl?: string; installId: string | null; title: string; state: ChatState };
export type LegacyChatClassification = { chatId: string; connectionId: string; adapter: 'studio' | 'legacy-api'; profile: string; storedSessionId: string; documentRootId: string; installId: null };
export type TaskLink = { taskId: string; workId: string; connectionId: string };
export type ResumeState = { workId: string; documentId: string; focusBlockId: string | null; chatId: string | null; taskId: string | null; updatedAt: string };
export type PendingOperation = { id: string; kind: 'work' | 'chat' | 'task' | 'write'; workId: string | null; state: 'unknown' | 'partial'; details: string; updatedAt: string };
export type StoragePort = { loadData(key: string): Promise<unknown> | unknown; saveData(key: string, value: unknown): Promise<unknown> | unknown };

type FormalV1 = { schema: 1; works: string[]; chats: LegacyChatLink[]; tasks: TaskLink[]; pins: Record<string, ContextRef[]> };
type Formal = { schema: 2; works: string[]; chats: ChatLink[]; tasks: TaskLink[]; pins: Record<string, ContextRef[]> };
type Resume = { schema: 1; items: Record<string, ResumeState> };
type Pending = { schema: 1; items: PendingOperation[] };
const FORMAL_V1 = 'work-formal-v1';
const FORMAL = 'work-formal-v2';
const RESUME = 'work-resume-v1';
const PENDING = 'work-pending-v1';

// Only these two files can be written both through the checked port and
// through SiYuan's SDK. Keep its fallback snapshot current for either path.
export function sharesWorkStorage(key: string): boolean {
  return key === FORMAL || key === PENDING;
}
const emptyFormal = (): Formal => ({ schema: 2, works: [], chats: [], tasks: [], pins: {} });
const emptyResume = (): Resume => ({ schema: 1, items: {} });
const emptyPending = (): Pending => ({ schema: 1, items: [] });
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const missing = (value: unknown) => value === undefined || value === '';
const nonempty = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
const stringOrNull = (value: unknown) => value === null || nonempty(value);
const unique = (values: string[]) => new Set(values).size === values.length;
const invalidFormal = (): never => { throw new Error('正式关系数据损坏或版本不兼容；已停止写入，请先恢复备份'); };
function validateCommon(value: Record<string, unknown>): void {
  if (!Array.isArray(value.works) || !value.works.every(nonempty) || !unique(value.works)
    || !Array.isArray(value.chats) || !Array.isArray(value.tasks) || !isRecord(value.pins)) invalidFormal();
  const works = value.works as string[];
  const tasks = value.tasks as unknown[];
  const pins = value.pins as Record<string, unknown>;
  if (!tasks.every(x => isRecord(x) && nonempty(x.taskId) && nonempty(x.workId) && nonempty(x.connectionId) && works.includes(x.workId))) invalidFormal();
  if (!unique(tasks.map(x => { const task = x as TaskLink; return `${task.connectionId}\u0000${task.taskId}`; }))) invalidFormal();
  for (const refs of Object.values(pins)) {
    if (!Array.isArray(refs) || !refs.every(x => isRecord(x) && nonempty(x.documentId) && (x.blockId === null || nonempty(x.blockId)) && (x.kind === 'document' || x.kind === 'block'))) invalidFormal();
  }
}
function validateV1(value: unknown): FormalV1 {
  if (!isRecord(value) || value.schema !== 1) invalidFormal();
  const data = value as Record<string, unknown>;
  validateCommon(data);
  const works = data.works as string[];
  const chats = data.chats as unknown[];
  if (!chats.every(x => isRecord(x) && nonempty(x.chatId) && nonempty(x.workId) && nonempty(x.documentRootId) && nonempty(x.connectionId) && works.includes(x.workId))) invalidFormal();
  if (!unique(chats.map(x => (x as LegacyChatLink).chatId))) invalidFormal();
  return value as FormalV1;
}
function validateV2(value: unknown): Formal {
  if (!isRecord(value) || value.schema !== 2) invalidFormal();
  const data = value as Record<string, unknown>;
  validateCommon(data);
  const works = data.works as string[];
  const chats = data.chats as unknown[];
  const pins = data.pins as Record<string, unknown>;
  if (!chats.every(x => isRecord(x) && nonempty(x.chatId)
    // Explicit null extends modern v2 only; migrated legacy identities stay Work-owned.
    && (x.workId === null
      ? x.adapter !== 'unresolved' && x.state !== 'source-unknown' && x.legacyCandidateId === undefined && x.legacyBridgeUrl === undefined
      : nonempty(x.workId) && works.includes(x.workId))
    && nonempty(x.documentRootId) && nonempty(x.connectionId) && typeof x.adapter === 'string' && ['serve', 'studio', 'legacy-api', 'unresolved'].includes(x.adapter)
    && nonempty(x.profile) && stringOrNull(x.storedSessionId) && stringOrNull(x.installId) && nonempty(x.title)
    && typeof x.state === 'string' && ['creating', 'pending', 'ready', 'unknown', 'source-unknown'].includes(x.state)
    && (x.legacyCandidateId === undefined || nonempty(x.legacyCandidateId))
    && (x.legacyBridgeUrl === undefined || nonempty(x.legacyBridgeUrl))
    && (x.state !== 'source-unknown' || (x.adapter === 'unresolved' && x.storedSessionId === null && nonempty(x.legacyCandidateId)
      && (x.legacyBridgeUrl === undefined || x.legacyBridgeUrl === x.connectionId)))
    && (x.state !== 'ready' || (x.adapter !== 'unresolved' && nonempty(x.storedSessionId)))
    && !(x.adapter === 'serve' && x.state === 'ready' && !nonempty(x.installId)))) invalidFormal();
  if (!unique(chats.map(x => (x as ChatLink).chatId))) invalidFormal();
  for (const key of Object.keys(pins)) if (!chats.some(x => (x as ChatLink).chatId === key)) invalidFormal();
  return value as Formal;
}

export class WorkStore {
  private mutations: Promise<unknown> = Promise.resolve();
  private migration: Promise<Formal> | null = null;
  constructor(private readonly storage: StoragePort) {}

  private async formal(): Promise<Formal> {
    const value = await this.storage.loadData(FORMAL);
    if (!missing(value)) return structuredClone(validateV2(value));
    if (!this.migration) this.migration = this.migrateV1().finally(() => { this.migration = null; });
    return structuredClone(await this.migration);
  }
  private async readLegacyFormal(storage = this.storage): Promise<Formal> {
    const legacy = await storage.loadData(FORMAL_V1);
    const migrated = missing(legacy) ? emptyFormal() : (() => {
      const old = validateV1(legacy);
      const chats: ChatLink[] = old.chats.map(x => ({ ...x, adapter: 'unresolved', profile: 'default', storedSessionId: null, legacyCandidateId: x.chatId, legacyBridgeUrl: x.connectionId, installId: null, state: 'source-unknown', title: 'Hermes 对话' }));
      return { schema: 2 as const, works: structuredClone(old.works), chats, tasks: structuredClone(old.tasks), pins: structuredClone(old.pins) };
    })();
    validateV2(migrated);
    return migrated;
  }
  private async migrateV1(): Promise<Formal> {
    const migrated = await this.readLegacyFormal();
    await this.storage.saveData(FORMAL, migrated);
    return migrated;
  }
  private async saveFormal(data: Formal): Promise<void> {
    validateV2(data);
    await this.storage.saveData(FORMAL, data);
  }
  private async resume(): Promise<Resume> {
    const value = await this.storage.loadData(RESUME);
    return isRecord(value) && value.schema === 1 && isRecord(value.items) ? value as Resume : emptyResume();
  }
  private async pending(storage = this.storage): Promise<Pending> {
    const value = await storage.loadData(PENDING);
    if (value === undefined || value === null || value === '') return emptyPending();
    if (!isRecord(value) || value.schema !== 1 || !Array.isArray(value.items)) throw new Error('未决操作数据损坏；已停止写入');
    return structuredClone(value as Pending);
  }
  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.mutations.then(task, task);
    this.mutations = next.then(() => undefined, () => undefined);
    return next;
  }
  async listWorks(): Promise<string[]> { return [...(await this.formal()).works]; }
  /** Per-refresh projection. Never use this snapshot to authorize a mutation. */
  async catalogLinks() {
    const {works, chats, tasks} = await this.formal();
    return {works, chats, tasks};
  }
  async catalogResumes(): Promise<Record<string, ResumeState>> { return (await this.resume()).items; }
  async registerWork(workId: string): Promise<void> {
    await this.enqueue(async () => { const data = await this.formal(); if (!data.works.includes(workId)) { data.works.push(workId); await this.saveFormal(data); } });
  }
  async listChats(workId: string): Promise<ChatLink[]> { return (await this.formal()).chats.filter(x => x.workId === workId); }
  /** Inspection reads one validated relationship snapshot and never creates or migrates the file. */
  private async readFormalReadOnly(storage: StoragePort): Promise<Formal> {
    const value = await storage.loadData(FORMAL);
    return missing(value) ? this.readLegacyFormal(storage) : validateV2(value);
  }
  async listWorksReadOnly(storage = this.storage): Promise<string[]> {
    return [...(await this.readFormalReadOnly(storage)).works];
  }
  async listAllChatsReadOnly(storage = this.storage): Promise<ChatLink[]> {
    return structuredClone((await this.readFormalReadOnly(storage)).chats);
  }
  async listAllTasksReadOnly(storage = this.storage): Promise<TaskLink[]> {
    return structuredClone((await this.readFormalReadOnly(storage)).tasks);
  }
  async listDocumentChats(documentRootId: string): Promise<ChatLink[]> { return (await this.formal()).chats.filter(x => x.workId === null && x.documentRootId === documentRootId); }
  async chatLink(chatId: string): Promise<ChatLink | null> { return (await this.formal()).chats.find(x => x.chatId === chatId) ?? null; }
  /** Strict Reader operations share this instance's queue without the SDK read-cache fallback. */
  checkedChatPort(storage: StoragePort) {
    const run = <T>(operation:(store:WorkStore)=>Promise<T>,check:()=>void=()=>{}) => this.enqueue(async()=>{
      const strict:StoragePort={
        loadData:async key=>{check();const value=await storage.loadData(key);check();return value;},
        saveData:async(key,value)=>{check();await storage.saveData(key,value);check();const readback=await storage.loadData(key);check();if(JSON.stringify(readback)!==JSON.stringify(value))throw new Error('Work 正式关系写后读回不一致');}
      };
      check();const result=await operation(new WorkStore(strict));check();return result;
    });
    const unique=async(store:WorkStore,link:ChatLink)=>{
      if(!link.storedSessionId)return;
      const aliases=(await store.listAllChatsReadOnly()).filter(c=>c.chatId!==link.chatId&&c.storedSessionId===link.storedSessionId&&c.connectionId===link.connectionId&&c.adapter===link.adapter&&c.profile===link.profile&&c.installId===link.installId);
      if(aliases.length)throw new Error('此权威历史已属于其他聊天；独立 Reader 会话不能共用');
    };
    const binding=<T>(operation:(store:WorkStore)=>Promise<T>,check?:()=>void)=>{
      const execute=()=>run(operation,check);
      if(!globalThis.navigator?.locks)return execute();
      return navigator.locks.request('hermes-reader-ai-canonical-v1',{ifAvailable:true},async lock=>{if(!lock)throw new Error('另一个窗口正在核对会话绑定，请稍后重试');return execute();});
    };
    return {
      listWorks:()=>run(s=>s.listWorksReadOnly()),
      chatLink:(id:string)=>run(s=>s.chatLink(id)),
      listAllChatsReadOnly:()=>run(s=>s.listAllChatsReadOnly()),
      linkChat:(link:ChatLink,check?:()=>void)=>binding(async s=>{await unique(s,link);return s.linkChat(link);},check),
      confirmChatSession:(expected:ChatLink,storedSessionId:string,check?:()=>void)=>binding(async s=>{await unique(s,{...expected,storedSessionId});return s.confirmChatSession(expected,storedSessionId);},check)
    };
  }
  async linkChat(link: ChatLink | LegacyChatLink): Promise<void> {
    await this.enqueue(async () => {
      const data = await this.formal(); const existing = data.chats.find(x => x.chatId === link.chatId);
      if (existing) {
        if (existing.workId !== link.workId || existing.documentRootId !== link.documentRootId || existing.connectionId !== link.connectionId
          || ('adapter' in link && (existing.adapter !== link.adapter || existing.profile !== link.profile
            || existing.storedSessionId !== link.storedSessionId || existing.installId !== link.installId))) throw new Error('Chat 已有主 Work 或绑定根，不能覆盖');
        return;
      }
      if (link.workId === null) {
        if (!('adapter' in link)) invalidFormal();
      } else if (!data.works.includes(link.workId)) throw new Error('Work 不存在');
      const next: ChatLink = 'adapter' in link ? { ...link } : { ...link, adapter: 'unresolved', profile: 'default', storedSessionId: null, legacyCandidateId: link.chatId, legacyBridgeUrl: link.connectionId, installId: null, state: 'source-unknown', title: 'Hermes 对话' };
      data.chats.push(next); await this.saveFormal(data);
    });
  }
  async confirmChatSession(expected: ChatLink, storedSessionId: string): Promise<ChatLink> {
    return this.enqueue(async () => {
      const data = await this.formal();
      const current = data.chats.find(x => x.chatId === expected.chatId);
      if (!current || !nonempty(storedSessionId) || current.workId !== expected.workId || current.documentRootId !== expected.documentRootId
        || current.connectionId !== expected.connectionId || current.adapter !== expected.adapter || current.profile !== expected.profile
        || current.installId !== expected.installId || (current.storedSessionId !== null && current.storedSessionId !== storedSessionId)
        || !['pending','ready'].includes(current.state)) throw new Error('Chat 持久会话身份与正式关系不符；已停止写入');
      const confirmed = { ...current, storedSessionId, state:'ready' as const };
      if (current.state !== 'ready' || current.storedSessionId !== storedSessionId) {
        data.chats[data.chats.indexOf(current)] = confirmed;
        await this.saveFormal(data);
      }
      return confirmed;
    });
  }
  async resolveLegacyChat(chatId: string, classification: LegacyChatClassification, sourceBridgeUrl: string): Promise<void> {
    await this.enqueue(async () => {
      const data = await this.formal();
      const link = data.chats.find(x => x.chatId === chatId);
      if (!link || classification.chatId !== chatId || classification.documentRootId !== link.documentRootId
        || sourceBridgeUrl !== (link.legacyBridgeUrl || (link.state === 'source-unknown' ? link.connectionId : undefined)) || !nonempty(link.legacyCandidateId)
        || classification.storedSessionId !== link.legacyCandidateId
        || classification.profile !== 'default' || classification.installId !== null
        || !((classification.adapter === 'studio' && classification.connectionId === 'studio-default')
          || (classification.adapter === 'legacy-api' && classification.connectionId === 'legacy-api'))) throw new Error('旧 Chat 来源证据不符；已停止写入');
      if (link.state !== 'source-unknown') {
        if (link.adapter === classification.adapter && link.connectionId === classification.connectionId && link.profile === classification.profile && link.storedSessionId === classification.storedSessionId && link.installId === classification.installId) return;
        throw new Error('旧 Chat 来源已有不同分类；已停止写入');
      }
      const index = data.chats.indexOf(link);
      data.chats[index] = { ...link, legacyBridgeUrl: sourceBridgeUrl, adapter: classification.adapter, connectionId: classification.connectionId, profile: classification.profile, storedSessionId: classification.storedSessionId, installId: classification.installId, state: 'ready' };
      await this.saveFormal(data);
    });
  }
  async assertChatSendable(chatId: string): Promise<ChatLink> {
    const link = await this.chatLink(chatId);
    if (!link || link.adapter === 'unresolved' || link.state !== 'ready') throw new Error('Chat 来源或结果待确认，不能发送');
    return link;
  }
  async getPins(chatId: string): Promise<ContextRef[]> { return [...((await this.formal()).pins[chatId] ?? [])]; }
  async setPins(chatId: string, refs: ContextRef[]): Promise<void> {
    await this.enqueue(async () => {
      const data = await this.formal();
      if (!data.chats.some(x => x.chatId === chatId)) throw new Error('Chat 未正式关联');
      data.pins[chatId] = refs.map(x => ({ ...x })); await this.saveFormal(data);
    });
  }
  async linkTask(link: TaskLink, guard?: { validate: () => Promise<void>; checkCurrent: () => void }): Promise<void> {
    await this.enqueue(async () => {
      const data = await this.formal();
      if (guard) { await guard.validate(); guard.checkCurrent(); }
      const existing = data.tasks.find(x => x.taskId === link.taskId && x.connectionId === link.connectionId);
      if (existing) { if (existing.workId !== link.workId) throw new Error('Task 已有主 Work'); return; }
      if (!data.works.includes(link.workId)) throw new Error('Work 不存在');
      data.tasks.push(link); await this.saveFormal(data);
    });
  }
  async listTasks(workId: string): Promise<TaskLink[]> { return (await this.formal()).tasks.filter(x => x.workId === workId); }
  async getResume(workId: string): Promise<ResumeState | null> { return (await this.resume()).items[workId] ?? null; }
  async listResume(): Promise<ResumeState[]> { return Object.values((await this.resume()).items); }
  async saveResume(state: ResumeState, options?: {preserveTask: boolean}): Promise<void> {
    await this.enqueue(async () => {
      const data = await this.resume();
      const taskId = options?.preserveTask ? data.items[state.workId]?.taskId ?? null : state.taskId;
      data.items[state.workId] = {...state,taskId};
      await this.storage.saveData(RESUME,data);
    });
  }
  async listPending(): Promise<PendingOperation[]> { return [...(await this.pending()).items]; }
  async setPending(item: PendingOperation, options?: {ifAbsent:boolean}): Promise<void> {
    return this.setPendingUsing(this.storage, item, options);
  }
  async clearPending(id: string, expected?: PendingOperation): Promise<boolean> {
    return this.clearPendingUsing(this.storage, id, expected);
  }
  /** New durable workflows use uncached I/O but keep the original instance mutation queue. */
  pendingPort(storage: StoragePort): Pick<WorkStore, 'listPending' | 'setPending' | 'clearPending'> {
    return { listPending: async () => [...(await this.pending(storage)).items],
      setPending: (item, options) => this.setPendingUsing(storage, item, options),
      clearPending: (id, expected) => this.clearPendingUsing(storage, id, expected) };
  }
  private async setPendingUsing(storage: StoragePort, item: PendingOperation, options?: {ifAbsent:boolean}): Promise<void> {
    await this.enqueue(async () => { const data = await this.pending(storage); if (options?.ifAbsent && data.items.some(x => x.id === item.id)) throw new Error('原未决记录仍待核对，已阻止覆盖'); data.items = [...data.items.filter(x => x.id !== item.id), item]; await storage.saveData(PENDING, data); });
  }
  private async clearPendingUsing(storage: StoragePort, id: string, expected?: PendingOperation): Promise<boolean> {
    return this.enqueue(async () => {
      const data = await this.pending(storage), current = data.items.find(x => x.id === id);
      if (expected && (!current || JSON.stringify(current) !== JSON.stringify(expected))) return false;
      data.items = data.items.filter(x => x.id !== id); await storage.saveData(PENDING, data); return true;
    });
  }
}
