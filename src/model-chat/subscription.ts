import {bridgeSettingsPath} from '../work/destinations.ts';
import {BridgeError} from '../bridge.ts';

export type SubscriptionAction='prepare'|'login'|'disconnect';
export type SubscriptionPort={
  codexSubscription?(action:SubscriptionAction,signal:AbortSignal):Promise<void>;
};

// Keep both halves of a click on one verified local service. A settings
// change between download and browser launch must never redirect the login.
type Pairing={bridgeUrl:string;capabilityToken:string};
const prepared=new WeakMap<AbortSignal,Pairing>();
export async function subscriptionStep(origin:Pairing,client:SubscriptionPort,action:SubscriptionAction,signal:AbortSignal){
  signal.throwIfAborted();
  if(action==='login'){
    const saved=prepared.get(signal);
    prepared.delete(signal);
    if(!saved||saved.bridgeUrl!==origin.bridgeUrl||saved.capabilityToken!==origin.capabilityToken)
      throw new BridgeError('连接已更换，请重新登录。',409,'reader_api_pairing_changed');
  }
  if(!client.codexSubscription)throw new BridgeError('请先在「'+bridgeSettingsPath+'」中修复连接。',404,'model_chat_unsupported');
  await client.codexSubscription(action,signal);
  signal.throwIfAborted();
  if(action==='prepare')prepared.set(signal,{bridgeUrl:origin.bridgeUrl,capabilityToken:origin.capabilityToken});
}

// One small, user-initiated flow shared by settings, Reader, chat and tasks.
// Never mount a timer or start an authorization when a directory is read.
export class CodexConnection {
  private owner?:AbortController;
  private mode?:'login'|'disconnect';
  constructor(private readonly host:HTMLElement,private readonly port:SubscriptionPort|undefined,
    private readonly refresh:()=>void,private readonly busy?:(pending:boolean)=>void,private readonly checkLinked=false){
    host.hidden=true;
  }
  hide(){
    if(!this.mode)return;
    this.owner?.abort();this.owner=undefined;
    this.mode=undefined;this.host.replaceChildren();this.host.hidden=true;
    this.busy?.(false);
  }
  show(managed=false){
    const mode=managed?'disconnect':'login';
    if(!this.port?.codexSubscription||this.mode===mode)return;
    this.hide();this.mode=mode;
    const host=this.host,doc=host.ownerDocument;
    const note=doc.createElement('p'),btn=doc.createElement('button');
    note.setAttribute('role','status');note.style.cssText='font-size:12px;line-height:1.5;margin:4px 0 8px;overflow-wrap:anywhere';
    btn.type='button';
    if(managed)btn.dataset.codexDisconnect='';
    else{btn.dataset.codexConnect='';btn.className='reader-generation-primary to-primary';}
    const reset=()=>{
      note.textContent=managed?'只退出读 · 行，不会取消订阅或删除已生成的内容。':'首次登录会下载 OpenAI 官方组件（约 161–174 MB）。登录仅用于读 · 行。';
      btn.textContent=managed?'退出登录':'用 ChatGPT 登录';
      btn.removeAttribute('aria-busy');
    };
    reset();host.append(note,btn);host.hidden=false;
    btn.onclick=async()=>{
      if(host.hidden||!host.isConnected||this.mode!==mode)return;
      if(this.owner){
        this.owner.abort();this.owner=undefined;this.busy?.(false);reset();
        note.textContent='已取消。';return;
      }
      const owner=this.owner=new AbortController(),signal=owner.signal;
      const run=(action:SubscriptionAction)=>this.port!.codexSubscription!(action,signal);
      this.busy?.(true);
      btn.setAttribute('aria-busy','true');
      btn.textContent=managed?'正在退出…':'取消';
      btn.disabled=managed;
      try{
        if(managed)await run('disconnect');
        else{
          note.textContent='正在准备官方组件，首次下载可能需要几分钟…';
          await run('prepare');
          if(signal.aborted||!host.isConnected)return;
          note.textContent='请在浏览器中登录 ChatGPT。完成后会自动读取模型。';
          await run('login');
        }
        if(signal.aborted||!host.isConnected)return;
        this.hide();this.refresh();
      }catch(error){
        if(signal.aborted||!host.isConnected)return;
        btn.disabled=false;reset();
        note.textContent=error instanceof BridgeError?error.message:'未能完成连接，请核对本机服务后重试。';
        if(error instanceof BridgeError&&error.code==='chat_codex_linked'){
          if(this.checkLinked){this.hide();this.refresh();}
          else{
            this.show(true);
            this.host.querySelector('p')!.textContent='已经登录，但未找到可用模型。可以先刷新，或退出后重新登录。';
          }
        }
      }finally{
        if(this.owner===owner){this.owner=undefined;this.busy?.(false);}
      }
    };
  }
}
