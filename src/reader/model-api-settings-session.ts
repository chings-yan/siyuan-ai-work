import {bridgeSettingsPath} from '../work/destinations.ts';
import {
  BridgeError, checkedBridgeUrl, createBridgeClient,
  type BridgeConfig, type ReaderApiProviders, type ReaderApiProviderChange,
  type ReaderModelsQuery, type ReaderDiscoveredModels,
} from '../bridge.ts';

import {subscriptionStep,type SubscriptionAction,type SubscriptionPort} from '../model-chat/subscription.ts';
type Pairing = Pick<BridgeConfig,'bridgeUrl'|'capabilityToken'>;
type Client = SubscriptionPort & {
  modelChatCatalog?(kind:'codex',signal:AbortSignal):Promise<{choices:{kind:string;model:string}[];issue?:string;managed?:boolean}>;
  readerApiProviders(): Promise<{data:ReaderApiProviders}>;
  saveReaderApiProviders(input:ReaderApiProviderChange): Promise<{data:ReaderApiProviders}>;
  discoverReaderModels(input:ReaderModelsQuery,signal?:AbortSignal): Promise<{data:ReaderDiscoveredModels}>;
};
const changed = () => new BridgeError('设置已变化，请重新读取服务商。',409,'reader_api_conflict');

/** These failures invalidate the editor's whole snapshot. A provider rejecting
 * its own API key is a different, correctable error (reader_api_models_auth). */
export function providerAccessIssue(error:unknown):string|undefined {
  if(!(error instanceof BridgeError))return;
  // Older Bridges use 403 for an unknown provider route. They still allow
  // manually entered models when only the directory route is missing.
  if(error.code==='reader_api_unsupported'||error.code==='reader_api_models_auth')return;
  if(error.code==='reader_api_pairing_changed')return '本机配对已变化，请重新读取服务商。';
  if(error.code==='invalid_bridge_url')return '本机地址无效，请在「'+bridgeSettingsPath+'」中核对后重新读取。';
  if(error.code==='reader_api_conflict'||error.status===409)return '服务商设置已变化，请重新读取后再编辑。';
  if(error.code==='reader_bridge_unpaired')return '请先在「'+bridgeSettingsPath+'」中配对本机 Bridge，再重新读取服务商。';
  if(error.code==='auth_failed'||error.status===401||error.status===403)
    return '本机 Bridge 拒绝了配对凭证。请在「'+bridgeSettingsPath+'」中核对后重新读取。';
}

/** A revision belongs to the Bridge that issued it. Another Bridge may have the same number. */
export class ReaderModelApiSettingsSession {
  private readonly lifetime = new AbortController();
  private loaded?: {pairing:Pairing; revision:number};
  private readTicket = 0;
  private discoveryTicket = 0;

  constructor(
    private readonly config:()=>Pairing,
    private readonly client:(config:BridgeConfig)=>Client = config=>createBridgeClient(config,''),
  ) {}

  private pairing(): Required<Pairing> {
    if (this.lifetime.signal.aborted) throw Error('阅读模型设置已关闭');
    const {bridgeUrl,capabilityToken}=this.config();
    if (!capabilityToken) throw new BridgeError('请先在「'+bridgeSettingsPath+'」中配对本机 Bridge，再配置模型 API',401,'reader_bridge_unpaired');
    return {bridgeUrl:checkedBridgeUrl(bridgeUrl),capabilityToken};
  }

  private check(pairing:Pairing,ticket:number) {
    if(this.readTicket!==ticket)throw changed();
    try{
      const current=this.pairing();
      if(current.bridgeUrl!==pairing.bridgeUrl || current.capabilityToken!==pairing.capabilityToken)
        throw new BridgeError('本机配对已变化',409,'reader_api_pairing_changed');
    }catch(error){
      if(this.loaded?.pairing===pairing)this.loaded=undefined;
      throw error;
    }
  }

  private request(pairing:Pairing) {
    return this.client({...pairing,signal:AbortSignal.any([this.lifetime.signal,AbortSignal.timeout(12_000)])});
  }

  async read():Promise<ReaderApiProviders> {
    const ticket=++this.readTicket;
    this.loaded=undefined;
    const pairing=this.pairing();
    const {data}=await this.request(pairing).readerApiProviders();
    this.check(pairing,ticket);
    this.loaded={pairing,revision:data.revision};
    return data;
  }

  async save(input:ReaderApiProviderChange):Promise<ReaderApiProviders> {
    const loaded=this.loaded, ticket=this.readTicket;
    if (!loaded || loaded.revision!==input.expectedRevision) throw changed();
    this.check(loaded.pairing,ticket);
    ++this.discoveryTicket;
    this.loaded=undefined;
    // A write already left the editor. A later change of Bridge cannot tell
    // us whether the original Bridge accepted it.
    const verifyReply=()=>{
      try{this.check(loaded.pairing,ticket);}
      catch{throw Error('保存结果尚未确认');}
    };
    let data:ReaderApiProviders;
    try {
      ({data}=await this.request(loaded.pairing).saveReaderApiProviders(input));
    } catch (error) {
      verifyReply();
      if (error instanceof BridgeError && error.status===400) this.loaded=loaded;
      throw error;
    }
    verifyReply();
    this.loaded={pairing:loaded.pairing,revision:data.revision};
    return data;
  }

  codexManaged=false;
  async codexSubscription(action:SubscriptionAction,signal:AbortSignal){
    const pairing=this.pairing(),ticket=this.readTicket;
    const active=AbortSignal.any([this.lifetime.signal,signal]);
    const client=this.client({...pairing,signal:active});
    active.throwIfAborted();
    await subscriptionStep(pairing,client,action,signal);
    active.throwIfAborted();
    this.check(pairing,ticket);
    if(action!=='prepare')this.codexManaged=action==='login';
  }

  // Login stays in the official CLI. Only the initiating dialog may use the
  // catalog, and only display names leave this read-only operation.
  async codex(signal:AbortSignal):Promise<string[]> {
    const loaded=this.loaded,ticket=this.readTicket;
    if(!loaded)throw changed();
    const check=()=>{
      signal.throwIfAborted();
      this.check(loaded.pairing,ticket);
      if(this.loaded!==loaded)throw changed();
    };
    check();
    const client=this.request(loaded.pairing);
    if(!client.modelChatCatalog)throw new BridgeError('请更新本机 Bridge。',404,'model_chat_unsupported');
    const catalog=await client.modelChatCatalog('codex',signal).finally(check);
    this.codexManaged=catalog.managed===true;
    if(catalog.issue)throw new BridgeError('暂时无法读取 Codex 模型。',409,catalog.issue);
    return [...new Set(catalog.choices.filter(target=>target.kind==='codex').map(target=>target.model))];
  }

  async discover(input:ReaderModelsQuery,signal?:AbortSignal):Promise<ReaderDiscoveredModels> {
    const loaded=this.loaded, readTicket=this.readTicket;
    if(!loaded||loaded.revision!==input.expectedRevision)throw changed();
    const discoveryTicket=++this.discoveryTicket;
    const check=()=>{
      this.check(loaded.pairing,readTicket);
      if(this.loaded!==loaded||discoveryTicket!==this.discoveryTicket)throw changed();
      if(signal?.aborted)throw new DOMException('已取消读取模型列表','AbortError');
    };
    check();
    let data:ReaderDiscoveredModels;
    try{
      ({data}=await this.request(loaded.pairing).discoverReaderModels(input,signal));
    }catch(error){
      check();
      if(providerAccessIssue(error))this.loaded=undefined;
      throw error;
    }
    check();
    return data;
  }

  close() {
    this.loaded=undefined;
    this.lifetime.abort();
  }
}
