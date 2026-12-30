import {modelRefreshIcon,modelRefreshState} from './model-chat/refresh.ts';
import {effortLabel} from './model-chat/effort.ts';
import {modelSettingsError,modelSettingsLabel,sameModelSource,settingsFailure,type SessionModelSettings,type SessionModelTarget,type SessionModelChange} from './session-model-settings.ts';
export type ModelControlsContext={key:string;visible:boolean;target:SessionModelTarget|null;notice:string;current?:()=>boolean;unverified?:boolean};
export type ModelReadGeneration=ReadonlyMap<string,number|null>;
type Options={read:(target:SessionModelTarget,signal:AbortSignal)=>Promise<SessionModelSettings>;update:(target:SessionModelTarget,revision:string,change:SessionModelChange,signal:AbortSignal)=>Promise<SessionModelSettings>;blocked:()=>boolean;onBusy:(busy:boolean)=>void;onSaved:(target:SessionModelTarget)=>void;onUnverified?:(target:SessionModelTarget)=>number;onWriteSettled?:(target:SessionModelTarget,generation:number|undefined,verified:boolean)=>void;onRead?:(target:SessionModelTarget,settings:SessionModelSettings)=>void;readGeneration?:(target:SessionModelTarget)=>ModelReadGeneration;onVerified?:(target:SessionModelTarget,generation:ModelReadGeneration)=>boolean};
/** Owns only this small section. Composer nodes and selection never participate in a settings render. */
export class SessionModelControls{
 private context?:ModelControlsContext;private settings?:SessionModelSettings;private controller?:AbortController;private version=0;private disposed=false;private reading=false;private saving=false;private needsRefresh=false;private status='';
 private readonly model:HTMLSelectElement;private readonly reasoning:HTMLSelectElement;private readonly refreshButton:HTMLButtonElement;private readonly statusElement:HTMLElement;
 constructor(private readonly host:HTMLElement,private readonly options:Options){
  host.innerHTML='<label>模型 <select data-model-model aria-label="会话模型"></select></label><label hidden>思考 <select data-model-reasoning aria-label="会话思考等级"></select></label><button type="button" data-model-refresh></button><small data-model-status role="status" aria-live="polite"></small>';
  this.model=host.querySelector('[data-model-model]')!;this.reasoning=host.querySelector('[data-model-reasoning]')!;this.refreshButton=host.querySelector('[data-model-refresh]')!;this.statusElement=host.querySelector('[data-model-status]')!;
  modelRefreshIcon(this.refreshButton,'刷新会话模型和思考强度');
  this.model.onchange=()=>void this.change({kind:'model',value:this.model.value});this.reasoning.onchange=()=>void this.change({kind:'reasoning',value:this.reasoning.value});this.refreshButton.onclick=()=>void this.refresh();
 }
 get isSaving(){return this.saving;}
 get target(){return this.context?.target;}
 setContext(context:ModelControlsContext,refresh=false){
  if(this.disposed)return;const changed=context.key!==this.context?.key;if(changed)this.context=context;else Object.assign(this.context!,context);this.host.hidden=!context.visible;
  if(changed){this.version++;this.controller?.abort();this.controller=undefined;this.reading=false;this.setSaving(false);this.settings=undefined;this.needsRefresh=Boolean(context.unverified);this.status=context.notice;this.draw();if(context.visible&&context.target)void this.read(false);}
  else{this.updateLocks();this.showStatus();if(refresh&&!this.reading&&!this.saving&&context.visible&&context.target)void this.read(false);}
 }
 private live(version:number,context:ModelControlsContext){return !this.disposed&&version===this.version&&this.context===context&&(context.current?.()??true);}
 private setSaving(value:boolean){if(this.saving===value)return;this.saving=value;this.options.onBusy(value);}
 async refresh(){await this.read(true);}
 private async read(explicit:boolean){
  const context=this.context;if(this.disposed||!context?.target||!context.visible||this.saving||!(context.current?.()??true))return;
  this.controller?.abort();const controller=new AbortController();this.controller=controller;const version=++this.version;
  // A read can acknowledge only the settled write generation observed when it began.
  const generation=this.options.readGeneration?this.options.readGeneration(context.target):new Map();
  this.reading=true;this.status='正在读取会话设置…';this.updateLocks();this.showStatus();
  try{const settings=await this.options.read(context.target,controller.signal);if(!this.live(version,context))return;this.settings=settings;this.options.onRead?.(context.target,settings);this.status='';if(explicit)this.needsRefresh=!(this.options.onVerified?.({...context.target,source:settings.source},generation)??true);this.draw();}
  catch(error){if(!this.live(version,context))return;this.needsRefresh=true;this.settings=undefined;this.status=modelSettingsError(error);this.draw();}
  finally{if(this.live(version,context)){this.reading=false;this.controller=undefined;this.updateLocks();}}
 }
 private async change(change:SessionModelChange){
  const context=this.context,settings=this.settings;if(!context?.target||!settings||this.locked()||!(context.current?.()??true)){this.draw();return;}
  const supported=change.kind==='model'?settings.canSetModel&&settings.models.some(m=>m.key===change.value):settings.canSetReasoning&&settings.reasoningOptions?.includes(change.value);
  if(!supported){this.draw();return;}if(change.value===(change.kind==='model'?settings.current.modelKey:settings.current.reasoningEffort)){this.draw();return;}
  this.controller?.abort();const controller=new AbortController();this.controller=controller;const version=++this.version,target={...context.target,source:settings.source};
  this.status='正在保存并核验…';this.needsRefresh=true;this.setSaving(true);const generation=this.options.onUnverified?.(target);let verified=false;this.updateLocks();this.showStatus();
  try{const after=await this.options.update(target,settings.revision,change,controller.signal);if(!this.live(version,context))return;
   if(!sameModelSource(after.source,settings.source))throw settingsFailure('model_settings_source_mismatch');
   if(change.kind==='model'?after.current.modelKey!==change.value:change.value!==''&&after.current.reasoningEffort!==change.value)throw settingsFailure('model_settings_readback_failed');
   this.settings=after;this.needsRefresh=false;this.status='已保存并核验，下轮对话使用。';verified=true;this.draw();
  }catch(error){if(this.live(version,context)){this.status=modelSettingsError(error,true);this.draw();}}
  finally{this.options.onWriteSettled?.(target,generation,verified);if(this.live(version,context)){this.controller=undefined;this.setSaving(false);this.updateLocks();if(verified)this.options.onSaved(target);}}
 }
 private locked(){return this.disposed||!this.context?.target||!this.context.visible||!(this.context.current?.()??true)||!this.settings||this.settings.state!=='ready'||this.reading||this.saving||this.needsRefresh||this.context.unverified===true||this.options.blocked();}
 updateLocks(){const locked=this.locked();this.model.disabled=locked||!this.settings?.canSetModel;this.reasoning.disabled=locked||!this.settings?.canSetReasoning;modelRefreshState(this.refreshButton,this.reading,!this.context?.target||this.saving||!(this.context.current?.()??true));}
 private option(select:HTMLSelectElement,value:string,label:string,disabled=false){const option=this.host.ownerDocument.createElement('option');option.value=value;option.disabled=disabled;option.textContent=modelSettingsLabel(label);select.append(option);}
 private draw(){
  this.model.replaceChildren();this.reasoning.replaceChildren();const settings=this.settings;
  this.reasoning.parentElement!.hidden=!settings?.canSetReasoning||settings.state!=='ready'||!settings.reasoningOptions?.length;
  if(!settings){const local=this.context?.notice.startsWith('服务默认');this.option(this.model,'',local?'服务默认':'当前模型未知');this.option(this.reasoning,'',local?'服务默认':'当前等级未知');}
  else{const c=settings.current;
   for(const model of settings.models)this.option(this.model,model.key,`${model.label} · ${model.provider}`);
   if(c.modelKey===null||!settings.models.some(m=>m.key===c.modelKey))this.option(this.model,'__current',c.modelDefault?'服务默认':c.model===null?'当前模型未知':c.model||'服务默认',true);
   this.model.value=c.modelKey!==null&&settings.models.some(m=>m.key===c.modelKey)?c.modelKey:'__current';
   for(const effort of settings.reasoningOptions??[])this.option(this.reasoning,effort,effort===''?'服务默认':effortLabel(effort));
   if(c.reasoningEffort===null||!settings.reasoningOptions?.includes(c.reasoningEffort))this.option(this.reasoning,'__current',c.reasoningDefault?'服务默认':c.reasoningEffort===null?'当前等级未知':c.reasoningEffort?effortLabel(c.reasoningEffort):'服务默认',true);
   this.reasoning.value=c.reasoningEffort!==null&&settings.reasoningOptions?.includes(c.reasoningEffort)?c.reasoningEffort:'__current';
  }
  for(const select of [this.model,this.reasoning]){
   select.title=select.selectedOptions[0]?.textContent??'';
   // A long base-select label otherwise pushes the native arrow out of view.
   if('HTMLSelectedContentElement' in (select.ownerDocument.defaultView??{}))
    select.insertAdjacentHTML('afterbegin','<button type="button"><selectedcontent></selectedcontent></button>');
  }
  this.showStatus();this.updateLocks();
 }
 private showStatus(){
  const settings=this.settings;
  const hint=settings?.state==='ready'&&(settings.canSetModel||settings.canSetReasoning)?'当前会话的更改会立即保存，下轮对话生效。':settings?'仅可查看当前会话设置。':'';
  const current=this.settings?.current;const wire=this.settings?.reasoningMode==='requested'?`Hermes 请求等级${current?.reasoningEffortWire!==null?`；读回原生等级 ${modelSettingsLabel(current?.reasoningEffortWire??'未知')}`:'；原生等级未知'}`:'';const status=(this.context?.unverified||this.needsRefresh)&&(!this.status||this.status.startsWith('已保存'))?modelSettingsError({code:'model_settings_write_unknown'}):this.status||this.context?.notice||hint;this.statusElement.textContent=[status,wire].filter(Boolean).join(' ');}
 dispose(){if(this.disposed)return;this.disposed=true;this.version++;this.controller?.abort();this.setSaving(false);this.model.onchange=null;this.reasoning.onchange=null;this.refreshButton.onclick=null;}
}
