import {
  BridgeError, checkedBridgeUrl, createBridgeClient,
  type BridgeConfig, type ReaderApiProviders, type ReaderApiProviderChange,
  type ReaderModelsQuery, type ReaderDiscoveredModels,
} from '../bridge.ts';

type Pairing = Pick<BridgeConfig,'bridgeUrl'|'capabilityToken'>;
type Client = {
  readerApiProviders(): Promise<{data:ReaderApiProviders}>;
  saveReaderApiProviders(input:ReaderApiProviderChange): Promise<{data:ReaderApiProviders}>;
  discoverReaderModels(input:ReaderModelsQuery,signal?:AbortSignal): Promise<{data:ReaderDiscoveredModels}>;
};
const changed = () => Error('配对或设置已变化，请重新读取模型 API 设置后再保存');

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

  private pairing(): Pairing {
    if (this.lifetime.signal.aborted) throw Error('阅读模型设置已关闭');
    const {bridgeUrl,capabilityToken}=this.config();
    if (!capabilityToken) throw new BridgeError('请先在 Hermes 连接设置中配对本机 Bridge，再配置模型 API',401,'reader_bridge_unpaired');
    return {bridgeUrl:checkedBridgeUrl(bridgeUrl),capabilityToken};
  }

  private check(pairing:Pairing,ticket:number) {
    const current=this.pairing();
    if (this.readTicket!==ticket || current.bridgeUrl!==pairing.bridgeUrl || current.capabilityToken!==pairing.capabilityToken) throw changed();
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
    try {
      const {data}=await this.request(loaded.pairing).saveReaderApiProviders(input);
      this.check(loaded.pairing,ticket);
      this.loaded={pairing:loaded.pairing,revision:data.revision};
      return data;
    } catch (error) {
      this.check(loaded.pairing,ticket);
      if (error instanceof BridgeError && error.status===400) this.loaded=loaded;
      throw error;
    }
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
      if(error instanceof BridgeError&&error.code==='reader_api_conflict')this.loaded=undefined;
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
