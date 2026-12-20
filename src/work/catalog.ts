import { isValidDocumentRootId } from '../core.ts';
import type { SessionChat } from './sessions.ts';
import { readWorkRows, type WorkRecord, type WorkService } from './service.ts';
import type { TaskLink, ResumeState, WorkStore } from './store.ts';
import type { RoomLink } from './room-store.ts';
import type { NativeTaskReader, TaskLookup } from '../task/reader.ts';
import type { DocumentTaskLink } from '../task/document-links.ts';
import type { WorkMaterials, MaterialListing } from './materials.ts';
export { WorkMaterials } from './materials.ts';

export type CatalogRead<T> = { value: T; error?: never } | { value?: never; error: string };
export type CatalogDocument = {
  id: string; title: CatalogRead<string>; kind: 'root' | 'child' | 'external';
  sourceState?: 'verified' | 'excluded' | 'unverified'; readerEligible?: boolean;
};
export type CatalogWork = {
  id: string; record: CatalogRead<WorkRecord>; resume: CatalogRead<ResumeState | null>;
  documents: CatalogRead<CatalogDocument[]>; tasks: CatalogRead<(TaskLink & { lookup: TaskLookup })[]>;
  supplementalTaskLinks?: CatalogRead<DocumentTaskLink[]>;
  materials?: CatalogRead<MaterialListing>;
  chats: CatalogRead<SessionChat[]>; rooms: CatalogRead<RoomLink[]>;
};
export type CatalogSnapshot = { works: CatalogWork[]; continueWorks: CatalogWork[]; recentTasks: Awaited<ReturnType<NativeTaskReader['listRecent']>>; error?: string };
// Structural ports keep the catalog independent of the formal relationship schema.
export type CatalogPorts = {
  taskIntegration?: boolean;
  store: { listWorks(): Promise<string[]>; getResume(id: string): Promise<ResumeState | null>; listChats(id: string): Promise<SessionChat[]>; listTasks(id: string): Promise<TaskLink[]> } & Partial<Pick<WorkStore,'catalogLinks'|'catalogResumes'>>;
  sessionTitles?(id: string, links: SessionChat[]): SessionChat[];
  service: { readWork(id: string): Promise<WorkRecord | null>; listExternalDocuments(id: string): Promise<string[]> } & Partial<Pick<WorkService,'readCatalogWork'>>;
  host: { getDocumentPath(id: string): Promise<string | null>; getDocumentTitle(id: string): Promise<string>; listDescendantDocuments(id: string): Promise<string[]> };
  readableDocuments?(ids: string[]): Promise<ReadonlySet<string>>;
  materials?: WorkMaterials;
  originalDescendants?(id:string):Promise<string[]>;
  canOpenReader?(): boolean;
  readSupplementalTaskLinks?(documentIds: readonly string[]): Promise<DocumentTaskLink[]>;
  rooms: { listForWork(id: string): Promise<RoomLink[]>; catalogRooms?(): Promise<RoomLink[]> };
  taskReader?: Pick<NativeTaskReader, 'listRecent' | 'getTask'>;
};
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
async function read<T>(operation: () => Promise<T>): Promise<CatalogRead<T>> {
  try { return { value: await operation() }; } catch (error) { return { error: message(error) }; }
}

function byWork<T extends {workId:string|null}>(links:T[]) {
  const result = new Map<string,T[]>();
  for (const link of links) {
    if (link.workId===null) continue;
    const rows = result.get(link.workId);
    if(rows) rows.push(link); else result.set(link.workId,[link]);
  }
  return result;
}

// These promises belong to exactly one load. Concurrent refreshes never
// share stale relationships, and a failed room read cannot hide the works.
function catalogReaders({store,rooms}:CatalogPorts) {
  const formal = store.catalogLinks?.().then(({works,chats,tasks})=>({
    works,chats:byWork(chats),tasks:byWork(tasks),
  }));
  let resume: Promise<Record<string,ResumeState>>|undefined;
  let roomIndex: Promise<Map<string,RoomLink[]>>|undefined;
  return {
    listWorks: async()=>formal ? (await formal).works : store.listWorks(),
    listChats: async(id:string)=>formal ? (await formal).chats.get(id)??[] : store.listChats(id),
    listTasks: async(id:string)=>formal ? (await formal).tasks.get(id)??[] : store.listTasks(id),
    getResume: async(id:string)=>{
      if(!store.catalogResumes)return store.getResume(id);
      const items=await (resume??=store.catalogResumes());
      return Object.hasOwn(items,id)?items[id]:null;
    },
    listForWork: async(id:string)=>{
      if(!rooms.catalogRooms)return rooms.listForWork(id);
      const index=await (roomIndex??=rooms.catalogRooms().then(byWork));
      return index.get(id)??[];
    },
  };
}

export async function loadSupplementalTaskLinks(works: readonly CatalogWork[], readLinks: NonNullable<CatalogPorts['readSupplementalTaskLinks']>): Promise<void> {
  type Scope = { work: CatalogWork; documents: Set<string>; links: DocumentTaskLink[] };
  const owners = new Map<string, Scope | undefined>();
  for (const work of works) {
    if (!isValidDocumentRootId(work.id) || work.record.value?.id !== work.id || !work.documents.value || !work.tasks.value) {
      work.supplementalTaskLinks = {error: work.record.error ?? work.documents.error ?? work.tasks.error ?? '工作区身份暂不可核对'};
      continue;
    }
    const documents = new Set(work.documents.value.filter(doc =>
      doc.sourceState !== 'excluded' && doc.sourceState !== 'unverified' && doc.title.value?.trim() && isValidDocumentRootId(doc.id)).map(doc => doc.id));
    if (!documents.size && work.documents.value.some(doc => doc.sourceState === 'unverified')) {
      work.supplementalTaskLinks = {error: '资料的原文身份暂不可核验'};
      continue;
    }
    const scope: Scope = {work, documents, links: []};
    work.supplementalTaskLinks = {value: scope.links};
    for (const task of work.tasks.value) {
      if (task.connectionId !== 'siyuan-native-local') continue;
      const verified = documents.size > 0 && !owners.has(task.taskId) && task.workId === work.id
        && task.lookup.kind === 'found' && task.lookup.value.id === task.taskId;
      owners.set(task.taskId, verified ? scope : undefined);
    }
  }
  const scopes = new Set([...owners.values()].filter((scope): scope is Scope => !!scope));
  if (!scopes.size) return;
  const ids = new Set([...scopes].flatMap(scope => [...scope.documents]));
  const result = await read(() => readLinks([...ids]));
  if (!result.value) {
    for (const {work} of scopes) work.supplementalTaskLinks = {error: result.error};
    return;
  }
  for (const link of result.value) {
    const scope = owners.get(link.taskId);
    if (link.connectionId === 'siyuan-native-local' && scope?.documents.has(link.documentId)) scope.links.push(link);
  }
}

export class WorkCatalog {
  constructor(private readonly ports: CatalogPorts) {}
  get hasMaterialCatalog():boolean{return !!this.ports.materials;}
  private get taskReader() { return this.ports.taskIntegration === false ? undefined : this.ports.taskReader; }
  private async work(id: string, index?: ReturnType<typeof catalogReaders>): Promise<CatalogWork> {
    const { host, service, sessionTitles } = this.ports;
    const store = index ?? this.ports.store, rooms = index ?? this.ports.rooms;
    const taskReader = this.taskReader;
    const shared=service.readCatalogWork?.(id);
    const [record, resume, documents, tasks, chats, roomLinks] = await Promise.all([
      read(async () => { const work = shared ? (await shared).work : await service.readWork(id); if (!work) throw new Error('Work 文档缺失或标记已移除，请核对'); return work; }),
      read(async () => {
        const saved = await store.getResume(id);
        if (!saved || saved.workId !== id || !isValidDocumentRootId(saved.documentId) || !Number.isFinite(Date.parse(saved.updatedAt))) return null;
        return await host.getDocumentPath(saved.documentId) ? saved : null;
      }),
      read(async () => {
        const [children, external] = await Promise.all([this.ports.originalDescendants?.(id)??host.listDescendantDocuments(id), shared?shared.then(row=>row.external):service.listExternalDocuments(id)]);
        const descendants=new Set(children);
        return readWorkRows([...new Set([id, ...children, ...external])],8,async documentId => ({ id: documentId,
          title: await read(async () => { const root = shared && documentId===id ? (await shared).work : null; const title = root?.title ?? await host.getDocumentTitle(documentId); if (!title) throw new Error('文档名称暂不可读取'); return title; }),
          kind: documentId === id ? 'root' as const : descendants.has(documentId) ? 'child' as const : 'external' as const,
        }));
      }),
      taskReader ? read(async () => readWorkRows(await store.listTasks(id),8,async link => ({ ...link,
        lookup: link.connectionId === 'siyuan-native-local' ? await taskReader.getTask(link.taskId) : { kind: 'unavailable' as const, reason: '任务属于其他连接，请在原连接核对' },
      }))) : {value: []},
      read(async () => {
        const links = await store.listChats(id);
        return sessionTitles ? sessionTitles(id,links) : links;
      }), read(() => rooms.listForWork(id)),
    ]);
    return { id, record, resume, documents, tasks, chats, rooms: roomLinks };
  }
  private async classifySources(works: CatalogWork[]): Promise<void> {
    const { readableDocuments } = this.ports;
    if (!readableDocuments) return;
    const documents = works.flatMap(work => work.documents.value ?? []);
    const ids = [...new Set(documents.map(doc => doc.id).filter(isValidDocumentRootId))];
    const readable = ids.length ? (await read(async () => {
      const verified = await readableDocuments(ids);
      return new Set(ids.filter(id => verified.has(id)));
    })).value : undefined;
    const canOpen = this.ports.canOpenReader?.() ?? true;
    for (const work of works) {
      const validWork = work.record.value?.id === work.id;
      for (const doc of work.documents.value ?? []) {
        if (!readable || !validWork) doc.sourceState = 'unverified';
        else doc.sourceState = readable.has(work.id) && readable.has(doc.id) ? 'verified' : 'excluded';
        doc.readerEligible = canOpen && doc.sourceState === 'verified' && !!doc.title.value;
      }
    }
  }
  private async loadMaterialDetails(works: CatalogWork[]): Promise<void> {
    const {readSupplementalTaskLinks} = this.ports;
    await this.classifySources(works);
    if (this.taskReader && readSupplementalTaskLinks) await loadSupplementalTaskLinks(works, readSupplementalTaskLinks);
  }
  async load(workId?:string,includeMaterials=false): Promise<CatalogSnapshot> {
    if (workId !== undefined) {
      const recentTasks = {kind:'unavailable' as const, reason:'当前页只读取这个工作区的待办'};
      const match = await read(async () => {
        if (!(await this.ports.store.listWorks()).includes(workId)) throw new Error('工作区已移除或尚未关联，请重新选择。');
        return this.work(workId);
      });
      if (!match.value) return {works:[],continueWorks:[],recentTasks,error:match.error};
      await this.loadMaterialDetails([match.value]);
      const work=match.value,materials=this.ports.materials;
      if(includeMaterials&&materials){
        work.materials=await read(async()=>{
          if(work.record.value?.id!==workId||!work.documents.value)throw Error(work.record.error??work.documents.error??'工作区身份无法核验');
          return materials.list(workId,work.documents.value);
        });
      }
      return {works:[match.value],continueWorks:[],recentTasks};
    }
    const reader = this.taskReader;
    const index = catalogReaders(this.ports);
    const [ids, recent] = await Promise.all([read(index.listWorks),
      reader ? read(() => reader.listRecent(5,{allowPartial:true})) : {value:undefined, error:'任务接入已暂停'}]);
    const recentTasks = recent.value ?? { kind: 'unavailable' as const, reason: recent.error! };
    if (ids.error) return { works: [], continueWorks: [], recentTasks, error: ids.error };
    const works = await readWorkRows(ids.value!,4,id=>this.work(id,index));
    await this.loadMaterialDetails(works);
    const continueWorks = works.filter(row => row.record.value?.status === 'active' && row.resume.value)
      .sort((a,b) => Date.parse(b.resume.value!.updatedAt) - Date.parse(a.resume.value!.updatedAt));
    return { works, continueWorks, recentTasks };
  }
}
