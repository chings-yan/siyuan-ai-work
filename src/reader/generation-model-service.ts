import {automaticReadingAgent,ReadingPairingChanged,type ReadingModelCatalog} from './generation-catalog.ts';
import {isValidDocumentRootId} from '../core.ts';
import type {StoragePort} from '../work/store.ts';
import {generationAgentMatches,record,validateChoice,type WorkMapChoice} from './work-map-types.ts';

export interface GenerationAgentPreference {
  agent: WorkMapChoice | null;
  inherited: boolean;
  conflict?: {map: WorkMapChoice; review: WorkMapChoice};
  unavailable?: WorkMapChoice;
  needsSelection?: boolean;
}

export interface ReadingSettingsSnapshot {
  catalog: ReadingModelCatalog;
  preference?: GenerationAgentPreference;
  preferenceIssue?: string;
}

export function sameGenerationChoice(a: WorkMapChoice, b: WorkMapChoice) {
  return generationAgentMatches(a,b) && a.identity === b.identity &&
    (a.connectionId !== 'hermes-a2a-local' || a.name === b.name);
}

interface SavedChoice {pairing: string; agent: WorkMapChoice}
interface SavedState {
  revision: number;
  previousConnection?: SavedState;
  selected?: SavedChoice;
  map?: SavedChoice;
  review?: SavedChoice;
}
interface Options<S> {
  storage: StoragePort;
  work(workId: string): Promise<void>;
  session(): Promise<S>;
  assertSession(session: S): void;
  catalog(workId: string, session: S, details?:boolean,codex?:boolean,signal?:AbortSignal): Promise<ReadingModelCatalog | WorkMapChoice[]>;
  withWriter?<T>(key: string, run: () => Promise<T>): Promise<T>;
}
interface Offer {pairing: string; baseline: string}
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
  if (state.previousConnection && !selected) throw new ReadingPairingChanged();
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
  // A retained selection must not pin the rest of a large model directory.
  // Keep a small fallback for callers passing copies instead of the offered object.
  private readonly offers = new Map<string,Offer & {agents: WorkMapChoice[]}>();
  private readonly baselines = new WeakMap<WorkMapChoice,{workId:string;offer:Offer;original:WorkMapChoice}>();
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

  // A second pairing must never inherit, mutate or erase a choice made on the original one.
  // Keep the ordinary storage path unchanged. All pairings still share the same Work lock.
  private keyFor(workId: string, pairing: string, state: SavedState) {
    return selectionKey(workId) + (state.previousConnection ? '-' + pairing.slice(7) : '');
  }
  private async forConnection(workId: string, pairing: string, state: SavedState): Promise<SavedState> {
    if (![state.selected,state.map,state.review].some(entry => entry && entry.pairing !== pairing)) return state;
    if (!/^bridge:[a-f0-9]{64}$/.test(pairing)) throw staleCatalog();
    const scoped: SavedState = {revision:0,previousConnection:state};
    const saved = await this.options.storage.loadData(this.keyFor(workId,pairing,scoped));
    if (saved === undefined) return scoped;
    const {revision,choice} = decode(saved,workId,'当前连接的阅读模型',true);
    if (choice.pairing !== pairing) throw staleCatalog();
    return {...scoped,revision,selected:choice};
  }
  private async stateFor(workId: string, session: S) {
    return this.forConnection(workId,session.pairing,await this.read(workId));
  }

  private async catalog(workId: string, session: S, mode:'ordinary'|'settings'|'fresh'='ordinary',codex=false,signal?:AbortSignal): Promise<ReadingModelCatalog> {
    signal?.throwIfAborted();
    const key = workId + '/' + session.pairing + '/' + mode + (codex?'/codex':'');
    // A dialog owns its abort signal. Shared probes are coalesced by the
    // companion, which knows whether another reader still needs the result.
    let request = signal ? undefined : this.catalogReads.get(key);
    if (!request) {
      request = Promise.resolve().then(async () => {
        const value = await this.options.catalog(workId,session,mode==='settings'||codex&&mode==='fresh',codex,signal);
        return Array.isArray(value) ? {agents:value} : value;
      });
      if (!signal && mode!=='fresh') this.catalogReads.set(key,request);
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
    const state = await this.stateFor(workId,session);
    const choice = state.selected?.agent;
    this.check(session);
    const catalog = await this.catalog(workId,session,'ordinary',choice?.connectionId==='reader-codex');
    this.check(session);
    effective(state,session.pairing);
    this.remember(workId,session,state,catalog);
    return catalog;
  }

  private remember(workId:string,session:S,state:SavedState,{agents}:ReadingModelCatalog) {
    const offer = {pairing:session.pairing,baseline:JSON.stringify(state)};
    const originals = agents.map(agent=>{
      const original = {...agent};
      this.baselines.set(agent,{workId,offer,original});
      return original;
    });
    this.offers.delete(workId);
    if (this.offers.size >= 8) this.offers.delete(this.offers.keys().next().value!);
    this.offers.set(workId,{...offer,agents:originals});
  }

  /** The picker reads one live catalog for both the list and the saved label.
   * A bad local record is never authority to send, or a reason to hide a good catalog. */
  async settingsSnapshot(workId:string,codex?:boolean,signal?:AbortSignal,afterSave=false):Promise<ReadingSettingsSnapshot> {
    await this.options.work(workId);
    const session=await this.options.session();
    let state:SavedState;
    try { state=await this.stateFor(workId,session); }
    catch {
      this.check(session);
      const catalog=await this.catalog(workId,session,'settings',codex,signal);
      return {catalog,preferenceIssue:'已读取可用模型，但未能核实工作区的选择记录。原记录已保留，请刷新后重试。'};
    }
    this.check(session);
    const useCodex=codex??(state.selected?.agent.connectionId==='reader-codex');
    // Saving already ran a live identity check. Rebind the UI to the new
    // revision using the companion's short-lived directory when possible.
    const catalog=await this.catalog(workId,session,useCodex&&afterSave?'ordinary':'settings',useCodex,signal);
    signal?.throwIfAborted();
    const preference=state.previousConnection && !state.selected
      ? {agent:null,inherited:false,needsSelection:true}
      : this.resolve(effective(state,session.pairing),catalog.agents);
    this.remember(workId,session,state,catalog);
    return {catalog,preference};
  }

  private resolve(preference:GenerationAgentPreference,catalog:WorkMapChoice[]):GenerationAgentPreference {
    const target=preference.agent;
    if(!target)return preference;
    const live=catalog.find(item=>sameGenerationChoice(item,target));
    return live?{...preference,agent:live}:{...preference,agent:null,unavailable:target};
  }

  async agentPreference(workId: string): Promise<GenerationAgentPreference> {
    await this.options.work(workId);
    const state = await this.read(workId);
    if (!state.selected && !state.map && !state.review) return {agent:null,inherited:false};
    const session = await this.options.session();
    const preference = effective(await this.forConnection(workId,session.pairing,state),session.pairing);
    this.check(session);
    if (!preference.agent) return preference;
    const {agents:catalog} = await this.catalog(workId,session,'ordinary',preference.agent.connectionId==='reader-codex');
    this.check(session);
    return this.resolve(preference,catalog);
  }

  async preferredAgent(workId: string): Promise<WorkMapChoice|null> {
    const result = await this.agentPreference(workId);
    if (result.conflict) throw conflictError();
    if (result.unavailable) throw unavailableError(result.unavailable);
    if (result.agent) return result.agent;
    // Whole-book analysis also resolves a model without the map/review UI.
    const session=await this.options.session();
    const local=automaticReadingAgent(await this.catalog(workId,session));
    if(!local)return null;
    const state=await this.read(workId);
    this.check(session);
    if(state.selected||state.map||state.review)throw staleCatalog();
    return local;
  }

  private offered(workId: string, session: S, choice: WorkMapChoice) {
    const earlier = this.baselines.get(choice);
    if (earlier) {
      if (earlier.workId !== workId || earlier.offer.pairing !== session.pairing ||
          !sameGenerationChoice(earlier.original,choice)) throw staleCatalog();
      return earlier.offer;
    }
    const offer = this.offers.get(workId);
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
      const {agents:catalog} = await this.catalog(workId,session,'fresh',choice.connectionId==='reader-codex');
      const live = catalog.find(item => sameGenerationChoice(item,choice));
      if (!live) throw staleCatalog();
      await this.options.work(workId);
      const previous = await this.stateFor(workId,session);
      if (!previous.previousConnection || previous.selected) effective(previous,session.pairing);
      this.check(session,isCurrent);
      if (previous.selected && sameGenerationChoice(previous.selected.agent,live)) return;
      if (JSON.stringify(previous) !== offer.baseline) throw Error('工作区阅读模型已变化，请刷新后重新选择。');
      const revision = previous.revision + 1;
      if (!Number.isSafeInteger(revision)) throw Error('阅读模型记录版本超出支持范围。');
      const value = {schemaVersion:1,workId,revision,pairing:session.pairing,agent:live};
      let writeError: unknown;
      try { await this.options.storage.saveData(this.keyFor(workId,session.pairing,previous),value); }
      catch (error) { writeError = error; }
      // A lost acknowledgement can still leave a committed record. Never infer success from a legacy value.
      const saved = await this.stateFor(workId,session);
      this.check(session);
      if (saved.revision !== revision || saved.selected?.pairing !== session.pairing || !sameGenerationChoice(saved.selected.agent,live)) {
        throw writeError ?? Error('工作区阅读模型写后核验失败，请重新打开设置核对。');
      }
    });
  }

  async checkGeneration(workId: string, session: S, agent: WorkMapChoice): Promise<void> {
    this.offered(workId,session,agent);
    const preference = effective(await this.stateFor(workId,session),session.pairing);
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
