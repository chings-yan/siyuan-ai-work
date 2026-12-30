import {modelRefreshIcon,modelRefreshState} from './refresh.ts';
import {BridgeError} from '../bridge.ts';
import {setChoices} from '../select-options.ts';
import type {ModelChatScope, ModelChatTarget} from './contracts.ts';
import type {ModelChatService} from './service.ts';
import {ChatPreferences,type Preference} from './preferences.ts';
import {CodexConnection} from './subscription.ts';
import {EffortField,type ReasoningOptions} from './effort.ts';

type Ports={
  service:Pick<ModelChatService,'catalog'|'codexSubscription'|'reasoning'>;
  preferences:ChatPreferences;
  context?:ModelChatScope;
  active?:()=>boolean;
  hermesStatus:()=>string;
  changed:()=>void;
};
export function mountAgentSettings(host:HTMLElement,ports:Ports){
  const {preferences,service,context}=ports;
  host.innerHTML=`<h3>默认助手</h3>
    <div class="sac-agent-scope" role="group" aria-label="应用范围">
      <button type="button" data-agent-global>全局默认</button>
      <button type="button" data-agent-local>${context?.kind==='document'?'本文档':'本项目'}</button>
    </div>
    <p>点「保存」后仅用于新对话。已有会话和阅读模型保持不变。</p>
    <label>对话方式<select aria-label="对话方式" data-agent-mode disabled></select></label>
    <label hidden>模型或 Agent<select aria-label="模型或 Agent" data-agent-model></select></label>
    <div data-agent-effort hidden></div>
    <p role="status" data-agent-status></p>
    <div data-agent-subscription hidden></div>
    <div><button type="button" data-agent-refresh hidden></button>
    <button type="button" data-settings-action="hermes" hidden>Hermes 连接</button>
    <button type="button" data-settings-action="model-providers" hidden>管理服务商</button>
    <button class="sac-settings-primary" type="button" data-agent-save disabled>保存</button></div>`;
  const get=<T extends HTMLElement=HTMLElement>(key:string)=>host.querySelector<T>('[data-agent-'+key+']')!;
  const mode=get<HTMLSelectElement>('mode'),model=get<HTMLSelectElement>('model'),save=get<HTMLButtonElement>('save');
  const status=get('status'),refresh=get<HTMLButtonElement>('refresh'),global=get<HTMLButtonElement>('global'),local=get<HTMLButtonElement>('local');
  modelRefreshIcon(refresh,'刷新可用模型和思考强度');
  const connect=host.querySelector<HTMLElement>('[data-settings-action="hermes"]')!;
  const providers=host.querySelector<HTMLElement>('[data-settings-action="model-providers"]')!;
  let pending:AbortController|undefined,disposed=false,writing=false,scope:ModelChatScope|undefined;
  let choices:ModelChatTarget[]=[],levels:Record<string,ReasoningOptions>|undefined;
  const selected=()=>choices.find(row=>row.identity===model.value);
  const hasModel=()=>!!mode.value&&mode.value!=='hermes';
  const sync=()=>{save.disabled=disposed||!!pending||writing||mode.disabled||hasModel()&&(!selected()||!effort.ready);};
  const savedNotice='已保存，新对话将使用此设置。';
  const effort=new EffortField(get('effort'),(target,signal)=>service.reasoning(target,signal),()=>{
    if(status.textContent===savedNotice)status.textContent='';
    sync();
  });
  const subscription=new CodexConnection(get('subscription'),service,()=>void load(),busy=>{refresh.disabled=busy;});
  const cancel=()=>{pending?.abort();pending=undefined;subscription.hide();effort.cancel();};
  const change=(saved?:Preference,explicit=false)=>{
    const target=selected();
    effort.set(target,target&&levels?.[target.identity],saved&&saved.kind!=='hermes'&&saved.identity===target?.identity?saved.reasoningEffort:'',explicit);
    sync();
  };
  async function load(saved?:Preference,explicit=false){
    cancel();modelRefreshState(refresh,false);
    const kind=mode.value;
    choices=[];levels=undefined;model.replaceChildren();model.parentElement!.hidden=true;
    effort.set();refresh.hidden=!hasModel();connect.hidden=kind!=='hermes';
    providers.hidden=kind!=='api'&&kind!=='openclaw';
    if(!hasModel()){
      status.textContent=kind==='hermes'?ports.hermesStatus()+'。打开会话后可查看该会话支持的模型设置。':scope?'沿用全局默认设置。':'新建时手动选择对话方式。';
      sync();return;
    }
    const request=pending=new AbortController();modelRefreshState(refresh,true);status.textContent='正在读取可用模型…';sync();
    try{
      const data=await service.catalog(kind==='codex'?'codex':'api',request.signal);
      if(pending!==request)return;
      choices=data.choices.filter(row=>row.kind===kind);
      levels=data.reasoning;
      if(kind==='codex'&&(data.managed||!choices.length&&['chat_codex_unavailable','chat_codex_login','chat_codex_unsupported'].includes(data.issue??'')))subscription.show(data.managed);
      const desired=saved&&saved.kind===kind&&saved.kind!=='hermes'?saved.identity:'';
      const missing=!!desired&&!choices.some(row=>row.identity===desired);
      const options=choices.map(row=>({value:row.identity,label:kind==='codex'?row.model:row.label+' · '+row.model}));
      if(missing)options.unshift({value:'',label:'请选择可用模型'});
      setChoices(model,options,missing?'':desired||options[0]?.value||'');
      model.parentElement!.hidden=!choices.length;
      status.textContent=missing?'原来的模型已不可用，请重新选择。':data.notice||(!choices.length?(kind==='codex'?'尚未读到可用模型。':'请先在「管理服务商」添加连接。'):'');
      change(saved,explicit);
    }catch(error){
      if(pending!==request)return;
      status.textContent=error instanceof BridgeError?error.message:'读取失败，请检查连接后刷新。';
      connect.hidden=false;
    }finally{if(pending===request){pending=undefined;modelRefreshState(refresh,false);sync();}}
  }
  function show(next?:ModelChatScope){
    if(disposed||writing)return;
    scope=next;const saved=preferences.exact(scope);
    global.setAttribute('aria-pressed',String(!scope));local.setAttribute('aria-pressed',String(!!scope));
    setChoices(mode,[{value:'',label:scope?'跟随全局':'每次新建时选择'},{value:'api',label:'模型对话 · API'},{value:'codex',label:'Codex · ChatGPT 订阅'},{value:'hermes',label:'Hermes'},{value:'openclaw',label:'OpenClaw'}],saved?.kind??'');
    mode.disabled=false;void load(saved);
  }
  global.parentElement!.hidden=!context;
  global.disabled=local.disabled=true;
  preferences.load().then(()=>{if(!disposed){global.disabled=local.disabled=false;show();}}).catch(()=>{if(!disposed)status.textContent='对话设置读取失败，请重新打开设置。';});
  global.onclick=()=>show();local.onclick=()=>show(context);
  mode.onchange=()=>void load(preferences.exact(scope),true);
  model.onchange=()=>{status.textContent='';change(undefined,true);};
  const draft=():Preference|undefined=>{
    if(!hasModel())return mode.value==='hermes'?{kind:'hermes'}:undefined;
    const target=selected();
    return target?{kind:target.kind,identity:target.identity,...(effort.value?{reasoningEffort:effort.value}:{})}:undefined;
  };
  refresh.onclick=()=>void load(draft()??preferences.exact(scope),true);
  save.onclick=async()=>{
    if(save.disabled||writing||disposed)return;
    if(scope&&ports.active&&!ports.active()){status.textContent='项目或文档已切换，请重新打开设置。';return;}
    const data=draft();if(hasModel()&&!data)return;
    writing=true;mode.disabled=model.disabled=refresh.disabled=true;get('effort').inert=true;sync();
    try{
      await preferences.save(scope,data);
      ports.changed();
      if(!disposed)status.textContent=savedNotice;
    }catch{if(!disposed)status.textContent='保存未确认，请重新打开设置核对。';}
    finally{writing=false;mode.disabled=model.disabled=refresh.disabled=false;get('effort').inert=false;sync();}
  };
  return ()=>{disposed=true;cancel();host.replaceChildren();};
}
