import {
  BridgeError, checkedBridgeUrl, createBridgeClient,
  type BridgeConfig, type ReaderApiSettings, type ReaderApiSettingsInput,
} from '../bridge.ts';

type Pairing = Pick<BridgeConfig,'bridgeUrl'|'capabilityToken'>;
type Client = {
  readerApiSettings(): Promise<{data:ReaderApiSettings}>;
  saveReaderApiSettings(input:ReaderApiSettingsInput): Promise<{data:ReaderApiSettings}>;
};
const changed = () => Error('配对或设置已变化，请重新读取模型 API 设置后再保存');

/** A revision belongs to the Bridge that issued it. Another Bridge may have the same number. */
export class ReaderModelApiSettingsSession {
  private readonly lifetime = new AbortController();
  private loaded?: {pairing:Pairing; revision:number};
  private readTicket = 0;

  constructor(
    private readonly config:()=>Pairing,
    private readonly client:(config:BridgeConfig)=>Client = config=>createBridgeClient(config,''),
  ) {}

  private pairing(): Pairing {
    if (this.lifetime.signal.aborted) throw Error('阅读 AI 设置已关闭');
    const {bridgeUrl,capabilityToken}=this.config();
    if (!capabilityToken) throw Error('请先在 Hermes 连接设置中配对本机 Bridge，再配置模型 API');
    return {bridgeUrl:checkedBridgeUrl(bridgeUrl),capabilityToken};
  }

  private check(pairing:Pairing,ticket:number) {
    const current=this.pairing();
    if (this.readTicket!==ticket || current.bridgeUrl!==pairing.bridgeUrl || current.capabilityToken!==pairing.capabilityToken) throw changed();
  }

  private request(pairing:Pairing) {
    return this.client({...pairing,signal:AbortSignal.any([this.lifetime.signal,AbortSignal.timeout(12_000)])});
  }

  async read():Promise<ReaderApiSettings> {
    const ticket=++this.readTicket;
    this.loaded=undefined;
    const pairing=this.pairing();
    const {data}=await this.request(pairing).readerApiSettings();
    this.check(pairing,ticket);
    this.loaded={pairing,revision:data.revision};
    return data;
  }

  async save(input:ReaderApiSettingsInput):Promise<ReaderApiSettings> {
    const loaded=this.loaded, ticket=this.readTicket;
    if (!loaded || loaded.revision!==input.expectedRevision) throw changed();
    this.check(loaded.pairing,ticket);
    this.loaded=undefined;
    try {
      const {data}=await this.request(loaded.pairing).saveReaderApiSettings(input);
      this.check(loaded.pairing,ticket);
      this.loaded={pairing:loaded.pairing,revision:data.revision};
      return data;
    } catch (error) {
      this.check(loaded.pairing,ticket);
      if (error instanceof BridgeError && error.status===400) this.loaded=loaded;
      throw error;
    }
  }

  close() {
    this.loaded=undefined;
    this.lifetime.abort();
  }
}
