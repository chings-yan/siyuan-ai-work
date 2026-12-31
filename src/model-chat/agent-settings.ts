import {modelRefreshIcon,modelRefreshState} from './refresh.ts';
import {ModelPicker,chatDisplay,chatMenu,type ModelRow} from './model-picker.ts';
import type {ModelChatScope,ModelChatTarget,ModelChatCatalog} from './contracts.ts';
import type {ModelChatService} from './service.ts';
import {ChatPreferences,type Preference} from './preferences.ts';
import {EffortField} from './effort.ts';

type Ports={
  service:Pick<ModelChatService,'catalog'|'codexSubscription'|'reasoning'>;
  preferences:ChatPreferences;
  context?:ModelChatScope;
  active?:()=>boolean;
  hermesStatus:()=>string;
  changed:()=>void;
  manage?:()=>void;
};
export function mountAgentSettings(host:HTMLElement,ports:Ports){
  const {preferences,service,context}=ports;
  host.innerHTML=`<h3>新对话模型</h3>
    <div class="sac-agent-scope" role="group" aria-label="应用范围">
      <button type="button" data-agent-global>全局默认</button>
      <button type="button" data-agent-local>${context?.kind==='document'?'本文档':'本项目'}</button>
    </div>
    <div data-agent-picker></div><div data-agent-effort hidden></div>
    <p role="status" data-agent-status></p>
    <div><button type="button" data-agent-refresh hidden></button>
    <button class="sac-settings-primary" type="button" data-agent-save disabled>保存</button></div>`;
  const get=<T extends HTMLElement=HTMLElement>(key:string)=>host.querySelector<T>('[data-agent-'+key+']')!;
  const save=get<HTMLButtonElement>('save'),refresh=get<HTMLButtonElement>('refresh');
  const status=get('status'),global=get<HTMLButtonElement>('global'),local=get<HTMLButtonElement>('local');
  modelRefreshIcon(refresh,'刷新可用模型和思考强度');
  let scope:ModelChatScope|undefined,choice:Preference|undefined,selected:ModelChatTarget|undefined;
  let pending:AbortController|undefined,disposed=false,writing=false,ready=false;
  const savedNotice='已保存，新对话将使用此设置。';
  const sync=()=>{
    const busy=!!pending||writing||!ready;
    save.disabled=disposed||busy||!!choice&&choice.kind!=='hermes'&&(!selected||!effort.ready);
    picker.trigger.disabled=busy;global.disabled=local.disabled=writing||!ready;
    refresh.disabled=busy;refresh.hidden=!choice||choice.kind==='hermes';

  };
  const effort=new EffortField(get('effort'),(target,signal)=>service.reasoning(target,signal),()=>{if(status.textContent===savedNotice)status.textContent='';sync();});
  const cancel=()=>{pending?.abort();pending=undefined;picker.close(false);effort.cancel();modelRefreshState(refresh,false);};
  const defaults=():ModelRow[]=>[
    {key:'default',name:scope?'跟随全局':'每次新建时选择',origin:'',choose:()=>use()},
    {key:'hermes',name:'Hermes',origin:'模型由助手管理',group:'由助手管理',choose:()=>use({kind:'hermes'})},
  ];
  const use=(value?:Preference,target?:ModelChatTarget,catalog?:ModelChatCatalog)=>{
    choice=value;selected=target;
    status.textContent=value?.kind==='hermes'?ports.hermesStatus():'仅用于新对话，已有会话和阅读模型保持不变。';
    if(target)picker.set(chatDisplay(target,catalog?.billing?.[target.identity]));
    else if(value&&value.kind!=='hermes')picker.set({key:value.identity,name:'原模型',origin:value.kind==='codex'?'ChatGPT 订阅':value.kind==='api'?'API':'OpenClaw',unavailable:true});
    else picker.set(defaults()[value?1:0]);
    effort.set(target,target&&catalog?.reasoning?.[target.identity],value&&value.kind!=='hermes'?value.reasoningEffort:'');
    sync();
  };
  const picker=new ModelPicker(get('picker'),'新对话模型',(signal,show)=>chatMenu(signal,show,
    (kind,s)=>service.catalog(kind,s),(target,catalog)=>{
      const saved=preferences.exact(scope);
      use(saved&&saved.kind!=='hermes'&&saved.identity===target.identity?saved:{kind:target.kind,identity:target.identity},target,catalog);
    },defaults()),ports.manage);
  picker.set(undefined,true);
  async function load(value?:Preference){
    cancel();
    if(!value||value.kind==='hermes'){use(value);return;}
    const request=pending=new AbortController();
    modelRefreshState(refresh,true);status.textContent='正在核对已选模型…';sync();
    let result:ModelChatCatalog|undefined;
    try{result=await service.catalog(value.kind==='codex'?'codex':'api',request.signal);}catch{/* Keep the saved identity. */}
    if(pending!==request||disposed)return;
    pending=undefined;modelRefreshState(refresh,false);
    use(value,result?.choices.find(row=>row.identity===value.identity&&row.kind===value.kind),result);
  }
  function show(next?:ModelChatScope){
    if(disposed||writing||!ready)return;
    scope=next;
    global.setAttribute('aria-pressed',String(!scope));local.setAttribute('aria-pressed',String(!!scope));
    void load(preferences.exact(scope));
  }
  global.parentElement!.hidden=!context;global.disabled=local.disabled=true;
  preferences.load().then(()=>{ready=true;show();}).catch(()=>{if(!disposed)status.textContent='对话设置读取失败，请重新打开设置。';});
  global.onclick=()=>show();local.onclick=()=>show(context);
  const draft=():Preference|undefined=>selected?{kind:selected.kind,identity:selected.identity,...(effort.value?{reasoningEffort:effort.value}:{})}:choice;
  refresh.onclick=()=>void load(draft());
  save.onclick=async()=>{
    if(save.disabled||writing||disposed)return;
    if(scope&&ports.active&&!ports.active()){status.textContent='项目或文档已切换，请重新打开设置。';return;}
    writing=true;picker.close(false);get('effort').inert=true;sync();
    try{
      await preferences.save(scope,draft());
      ports.changed();
      if(!disposed)status.textContent=savedNotice;
    }catch{if(!disposed)status.textContent='保存未确认，请重新打开设置核对。';}
    finally{if(!disposed){get('effort').inert=false;writing=false;sync();}}
  };
  const dispose=()=>{disposed=true;cancel();picker.dispose();host.replaceChildren();};
  return Object.assign(dispose,{refresh:async()=>{if(ready&&!writing&&!disposed)await load(draft());}});
}
