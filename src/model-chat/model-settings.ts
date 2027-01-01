import {bridgeSettingsLabel} from '../work/destinations.ts';
import {mountModelDialog} from '../reader/generation-settings-styles.ts';
import {ReaderProviderEditor} from '../reader/provider-editor.ts';
import {ReaderModelApiSettingsSession} from '../reader/model-api-settings-session.ts';
import {readLocal,changeLocal} from '../work/local-journal.ts';
import type {StoragePort} from '../work/store.ts';
import type {ReaderGenerationSettings} from '../reader/generation-settings.ts';
import type {mountAgentSettings} from './agent-settings.ts';

interface Ports{
  pluginName:string;
  storage:StoragePort;
  config:()=>{bridgeUrl:string;capabilityToken?:string};
  chat:(host:HTMLElement,manage:()=>void)=>ReturnType<typeof mountAgentSettings>;
  reading?:(host:HTMLElement,manage:()=>void)=>ReaderGenerationSettings|undefined;
  changed:()=>void;
}
const gpuKey='pending-gpu-plans-v1';
function plans(raw:unknown):string[]{
  if(raw===undefined||raw==='')return [];
  const record=raw as {schema?:unknown;items?:unknown};
  const items=record?.schema===1?record.items:raw;
  if(!Array.isArray(items)||items.length>16||items.some(n=>typeof n!=='string'||!n.trim()||n.length>60))throw Error();
  return items;
}

// Reservations are user-entered reminders only. No synthetic targets enter
// the catalog, even when a reservation has the same name as a connection.
export function gpuPlans(host:HTMLElement,storage:StoragePort,editor:Pick<ReaderProviderEditor,'startPlan'>){
  host.innerHTML=`<div data-plans></div><details><summary>登记已预订的 GPU</summary>
    <form><input maxlength="60" aria-label="GPU 计划名称" placeholder="计划名称"><button>登记</button></form>
    <p>仅在本机记录名称。部署完成并连接推理服务后，模型才会出现在选择器中。</p>
  </details><p role="status"></p>`;
  const doc=host.ownerDocument,list=host.querySelector('[data-plans]')!,input=host.querySelector('input')!,status=host.querySelector('[role=status]')!;
  let ticket=0;
  const sync=async(name?:string,remove=false)=>{
    const id=++ticket;
    try{
      const items=name?(await changeLocal(storage,gpuKey,raw=>{
        const before=plans(raw);
        return {schema:1,items:plans(remove?before.filter(item=>item!==name):[...new Set([...before,name])])};
      })).items:plans(await readLocal(storage,gpuKey));
      if(id!==ticket||!host.isConnected)return;
      if(name&&!remove)input.value='';
      list.replaceChildren();status.textContent='';
      for(const plan of items){
        const line=doc.createElement('div'),title=doc.createElement('span');
        title.textContent=plan+' · 待部署';
        const link=doc.createElement('button'),drop=doc.createElement('button');
        link.textContent='连接推理服务';link.onclick=()=>editor.startPlan(plan);
        drop.textContent='移除登记';drop.onclick=()=>void sync(plan,true);
        line.append(title,link,drop);list.append(line);
      }
    }catch{if(id===ticket)status.textContent='无法读取或保存登记，最多可记录 16 项。';}
  };
  host.querySelector('form')!.onsubmit=e=>{e.preventDefault();if(input.value.trim())void sync(input.value.trim());};
  void sync();
}

export function mountModelSettings(host:HTMLElement,ports:Ports){
  host.innerHTML=`<div class="sac-agent-scope" role="group" aria-label="模型与连接">
      <button type="button" data-model-tab="choose" aria-pressed="true">选择模型</button>
      <button type="button" data-model-tab="manage" aria-pressed="false">订阅与连接</button>
    </div>
    <div data-model-choices><div data-reading-settings></div><div data-chat-settings></div></div>
    <div data-model-connections hidden></div>`;
  const field=(key:string)=>host.querySelector<HTMLElement>('[data-'+key+']')!;
  const choices=field('model-choices'),connections=field('model-connections');
  const [models,manage]=host.querySelectorAll<HTMLButtonElement>('[data-model-tab]');
  let disposeConnections:(()=>void)|undefined,editor:ReaderProviderEditor|undefined,disposed=false,origin:HTMLElement|undefined;
  function toggle(open:boolean){
    if(disposed||connections.hidden!==open||editor?.busy)return;
    choices.hidden=open;connections.hidden=!open;
    models.setAttribute('aria-pressed',String(!open));manage.setAttribute('aria-pressed',String(open));
    if(open){
      const focus=host.ownerDocument.activeElement as HTMLElement;
      origin=choices.contains(focus)?focus:undefined;
      disposeConnections=mountConnections();
      manage.focus();
    }else{
      disposeConnections?.();disposeConnections=undefined;editor=undefined;
      const target=origin;origin=undefined;
      models.focus();
      const refreshed=chat.refresh();
      void reading?.providersChanged();
      void refreshed.then(()=>{
        if(!disposed&&connections.hidden&&target?.isConnected&&host.ownerDocument.activeElement===models)target.focus();
      });
    }
  }
  const show=()=>toggle(true);
  const chat=ports.chat(field('chat-settings'),show);
  const reading=ports.reading?.(field('reading-settings'),show);
  models.onclick=()=>toggle(false);manage.onclick=show;
  const key=(e:KeyboardEvent)=>{
    if(e.key==='Escape'&&editor&&!e.isComposing&&!e.defaultPrevented){
      e.preventDefault();e.stopPropagation();if(!editor.busy)editor.escape();
    }
  };
  host.addEventListener('keydown',key);
  function mountConnections(){
    const root=host.ownerDocument.createElement('div');
    root.dataset.embedded='';
    root.innerHTML=`<section class="reader-generation-dialog"><div class="reader-generation-body">
      <div data-connection-summary><h3>订阅计划</h3>
      <button type="button" data-plan disabled>ChatGPT 订阅 · 检查登录</button>
      <div data-gpu></div>
      <h3>助手连接</h3><button type="button" data-settings-action="hermes">${bridgeSettingsLabel}</button>
      <h3>模型服务</h3></div>
      <div data-editor></div></div></section>`;
    const unmount=mountModelDialog(root,ports.pluginName,connections);
    const session=new ReaderModelApiSettingsSession(ports.config);
    const subscribe=root.querySelector<HTMLButtonElement>('[data-plan]')!;
    const area=root.querySelector<HTMLElement>('[data-editor]')!,summary=field('connection-summary');
    let changed=false;
    const current=editor=new ReaderProviderEditor(area,session,()=>!disposed&&root.isConnected,()=>{
      subscribe.disabled=!current.snapshot||current.busy;
    },()=>{
      changed=true;
      if(origin&&current.busy)queueMicrotask(()=>{if(!disposed&&editor===current)toggle(false);});
    },()=>toggle(false));
    area.querySelector<HTMLElement>('[data-reader-provider-back]')!.hidden=true;
    area.querySelector<HTMLElement>('[data-reader-provider-add]')!.textContent='添加连接';
    subscribe.onclick=()=>current.startPlan();
    gpuPlans(field('gpu'),ports.storage,current);
    const form=area.querySelector<HTMLElement>('[data-reader-provider-form]')!;
    const hideSummary=()=>{summary.hidden=!form.hidden;};
    const observer=new host.ownerDocument.defaultView!.MutationObserver(hideSummary);
    observer.observe(form,{attributes:true,attributeFilter:['hidden']});
    current.open();void current.reload();
    return ()=>{
      observer.disconnect();session.close();current.suspend();unmount();
      if(changed)ports.changed();
    };
  }
  const dispose=()=>{
    disposed=true;host.removeEventListener('keydown',key);
    reading?.dispose(false);chat();disposeConnections?.();host.replaceChildren();
  };
  return Object.assign(dispose,{resume(){
    if(!disposed&&editor&&!editor.busy)void editor.reload();
  }});
}
