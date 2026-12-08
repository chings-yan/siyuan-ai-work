import type {ReadingModelCatalog} from './generation-catalog.ts';
import {isValidDocumentRootId} from '../core.ts';
import type {StoragePort} from '../work/store.ts';
import {generationAgentMatches,record,validateChoice,type WorkMapChoice} from './work-map-types.ts';

export interface GenerationAgentPreference {
  agent: WorkMapChoice | null;
  inherited: boolean;
  conflict?: {map: WorkMapChoice; review: WorkMapChoice};
  unavailable?: WorkMapChoice;
}

export function sameGenerationChoice(a: WorkMapChoice, b: WorkMapChoice) {
  return generationAgentMatches(a,b) && a.identity === b.identity &&
    (a.connectionId !== 'hermes-a2a-local' || a.name === b.name);
}

interface SavedChoice {pairing: string; agent: WorkMapChoice}
interface SavedState {
  revision: number;
  selected?: SavedChoice;
  map?: SavedChoice;
  review?: SavedChoice;
}
interface Options<S> {
  storage: StoragePort;
  work(workId: string): Promise<void>;
  session(): Promise<S>;
  assertSession(session: S): void;
  catalog(workId: string, session: S): Promise<ReadingModelCatalog | WorkMapChoice[]>;
  withWriter?<T>(key: string, run: () => Promise<T>): Promise<T>;
}
interface Offer {pairing: string; agents: WorkMapChoice[]; baseline: string}
const selectionKey = (workId: string) => 'reader-generation-model-v1-' + workId;
const exact = (value: Record<string,unknown>, keys: string[]) =>
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value,key));

function decode(value: unknown, workId: string, source: string, unified = false) {
  const keys = ['schemaVersion','workId','pairing','agent'];
  if (unified) keys.push('revision');
  if (!record(value) || !exact(value,keys) || value.schemaVersion !== 1 || value.workId !== workId ||
      typeof value.pairing !== 'string' || !/^bridge:[a-f0-9]{64}$/.test(value.pairing) ||
      !record(value.agent) || !exact(value.agent,['agentId','profile','connectionId','installId','name','identity']) ||
      unified && (typeof value.revision !== 'number' || !Number.isSafeInteger(value.revision) || value.revision < 1)) {
    throw Error(source + '记录损坏或版本不兼容，原记录已保留。');
  }
  return {choice:{pairing:value.pairing,agent:validateChoice(value.agent)},revision:unified ? value.revision as number : 0};
}

function effective(state: SavedState, pairing: string): GenerationAgentPreference {
  const {selected,map,review} = state;
  if ([selected,map,review].some(entry => entry && entry.pairing !== pairing)) {
    throw Error('工作区阅读模型来自其他 Bridge 配对，请恢复原连接后核对。');
  }
  if (selected) return {agent:selected.agent,inherited:false};
  if (map && review && !sameGenerationChoice(map.agent,review.agent)) {
    return {agent:null,inherited:true,conflict:{map:map.agent,review:review.agent}};
  }
  const legacy = map ?? review;
  return {agent:legacy?.agent ?? null,inherited:!!legacy};
}

const conflictError = () => Error('旧导图与题卡使用不同的模型，请在阅读模型设置中为此工作区明确选择一次。');
const staleCatalog = () => Error('请刷新并从已核验的当前阅读模型目录重新选择。');
const unavailableError = (target: WorkMapChoice) => Error('已选阅读模型“' + target.name + ' · ' + target.profile + '”当前不可用，请在设置中重新选择。');

/** All map and review scopes share one Work record and Web Lock, with scope-specific live catalogs. */
export class ReaderGenerationModelService<S extends {pairing: string}> {
  private readonly offers = new Map<string,Offer>();
  private readonly baselines = new WeakMap<WorkMapChoice,{workId:string;offer:Offer}>();
  private readonly catalogReads = new Map<string,Promise<ReadingModelCatalog>>();

  constructor(private readonly options: Options<S>) {}

  private async read(workId: string): Promise<SavedState> {
    if (!isValidDocumentRootId(workId)) throw Error('Work 标识无效');
    const storage = this.options.storage;
    const current = await storage.loadData(selectionKey(workId));
    if (current !== undefined) {
      const {choice,revision} = decode(current,workId,'工作区阅读模型',true);
      return {revision,selected:choice};
    }
    const [map,review] = await Promise.all([
      storage.loadData('reader-map-agent-v1-' + workId),storage.loadData('reader-review-agent-v1-' + workId),
    ]);
    return {revision:0,map:map === undefined ? undefined : decode(map,workId,'旧导图默认模型').choice,
      review:review === undefined ? undefined : decode(review,workId,'旧题卡默认模型').choice};
  }

  private check(session: S, isCurrent?: () => boolean) {
    this.options.assertSession(session);
    if (isCurrent && !isCurrent()) throw Error('阅读模型设置已关闭或页面已切换，请重新选择。');
  }

  private async catalog(workId: string, session: S, fresh = false): Promise<ReadingModelCatalog> {
    const key = workId + '/' + session.pairing;
    let request = fresh ? undefined : this.catalogReads.get(key);
    if (!request) {
      request = Promise.resolve().then(async () => {
        const value = await this.options.catalog(workId,session);
        return Array.isArray(value) ? {agents:value} : value;
      });
      if (!fresh) this.catalogReads.set(key,request);
    }
    try {
      const catalog = await request;
      this.check(session);
      return structuredClone(catalog);
    } finally {
      if (this.catalogReads.get(key) === request) this.catalogReads.delete(key);
    }
  }

  async agents(workId: string): Promise<WorkMapChoice[]> {
    return (await this.modelCatalog(workId)).agents;
  }

  async modelCatalog(workId: string): Promise<ReadingModelCatalog> {
    await this.options.work(workId);
    const session = await this.options.session();
    const catalog = await this.catalog(workId,session), agents=catalog.agents;
    const state = await this.read(workId);
    effective(state,session.pairing);
    this.check(session);
    const offer = {pairing:session.pairing,agents:structuredClone(agents),baseline:JSON.stringify(state)};
    this.offers.set(workId,offer);
    for (const agent of agents) this.baselines.set(agent,{workId,offer});
    return catalog;
  }

  async agentPreference(workId: string): Promise<GenerationAgentPreference> {
    await this.options.work(workId);
    const state = await this.read(workId);
    if (!state.selected && !state.map && !state.review) return {agent:null,inherited:false};
    const session = await this.options.session(), preference = effective(state,session.pairing);
    this.check(session);
    if (!preference.agent) return preference;
    const target = preference.agent;
    const {agents:catalog} = await this.catalog(workId,session);
    this.check(session);
    const live = catalog.find(item => sameGenerationChoice(item,target));
    return live ? {...preference,agent:live} : {...preference,agent:null,unavailable:target};
  }

  async preferredAgent(workId: string): Promise<WorkMapChoice|null> {
    const result = await this.agentPreference(workId);
    if (result.conflict) throw conflictError();
    if (result.unavailable) throw unavailableError(result.unavailable);
    return result.agent;
  }

  private offered(workId: string, session: S, choice: WorkMapChoice) {
    const earlier = this.baselines.get(choice);
    if (earlier && earlier.workId !== workId) throw staleCatalog();
    const offer = earlier?.offer ?? this.offers.get(workId);
    if (!offer || offer.pairing !== session.pairing || !offer.agents.some(item => sameGenerationChoice(item,choice))) {
      throw staleCatalog();
    }
    return offer;
  }

  private async locked<T>(workId: string, mode: LockMode, run: () => Promise<T>): Promise<T> {
    const key = selectionKey(workId);
    if (this.options.withWriter) return this.options.withWriter(key,run);
    if (!globalThis.navigator?.locks) throw Error('当前环境缺少阅读模型写入锁，请重新打开工作区。');
    return navigator.locks.request('hermes-' + key,{mode},run);
  }

  async setPreferredAgent(workId: string, agent: WorkMapChoice, isCurrent?: () => boolean): Promise<void> {
    const choice = validateChoice(agent);
    await this.options.work(workId);
    const session = await this.options.session(), offer = this.offered(workId,session,agent);
    await this.locked(workId,'exclusive',async () => {
      this.check(session,isCurrent);
      const {agents:catalog} = await this.catalog(workId,session,true);
      const live = catalog.find(item => sameGenerationChoice(item,choice));
      if (!live) throw staleCatalog();
      await this.options.work(workId);
      const previous = await this.read(workId);
      effective(previous,session.pairing);
      this.check(session,isCurrent);
      if (previous.selected && sameGenerationChoice(previous.selected.agent,live)) return;
      if (JSON.stringify(previous) !== offer.baseline) throw Error('工作区阅读模型已变化，请刷新后重新选择。');
      const revision = previous.revision + 1;
      if (!Number.isSafeInteger(revision)) throw Error('阅读模型记录版本超出支持范围。');
      const value = {schemaVersion:1,workId,revision,pairing:session.pairing,agent:live};
      let writeError: unknown;
      try { await this.options.storage.saveData(selectionKey(workId),value); }
      catch (error) { writeError = error; }
      // A lost acknowledgement can still leave a committed record. Never infer success from a legacy value.
      const saved = await this.read(workId);
      this.check(session);
      if (saved.revision !== revision || saved.selected?.pairing !== session.pairing || !sameGenerationChoice(saved.selected.agent,live)) {
        throw writeError ?? Error('工作区阅读模型写后核验失败，请重新打开设置核对。');
      }
    });
  }

  async checkGeneration(workId: string, session: S, agent: WorkMapChoice): Promise<void> {
    this.offered(workId,session,agent);
    const preference = effective(await this.read(workId),session.pairing);
    this.check(session);
    if (preference.conflict) throw conflictError();
    if (preference.agent && !sameGenerationChoice(preference.agent,agent)) {
      throw Error('工作区的阅读模型已变化，请重新核对当前选择后生成。');
    }
  }

  /** Hold the shared selection lock only through the POST handoff, never while awaiting the model. */
  async dispatch<T>(workId: string, session: S, agent: WorkMapChoice, start: () => Promise<T>): Promise<T> {
    return this.locked(workId,'shared',async () => {
      await this.checkGeneration(workId,session,agent);
      return start();
    });
  }
}
