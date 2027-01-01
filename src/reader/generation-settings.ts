import {ModelPicker,modelDisplay,type ShowModels,type ModelRow} from '../model-chat/model-picker.ts';
import {CodexConnection} from '../model-chat/subscription.ts';
import {bridgeSettingsPath,hermesConnectionLabel} from '../work/destinations.ts';
import {mountModelDialog} from './generation-settings-styles.ts';
import {trapDialogKey} from '../work/dialog-focus.ts';
import type {ReaderApiProvider} from '../bridge.ts';
import {ReaderProviderEditor, type ReaderModelProvidersPort} from './provider-editor.ts';
import {automaticReadingAgent,type ReadingModelCatalog,type ReadingEffort} from './generation-catalog.ts';
import type {GenerationAgentPreference as ModelPreference,ReadingSettingsSnapshot} from './generation-model-service.ts';
import {readingConnectionIssue} from './generation-diagnostics.ts';
import {generationReadIssue,sourceIssueMessage,type GenerationReadIssue,type GenerationSource} from './generation-catalog-status.ts';
import {sameReviewChoice} from './review-types.ts';
import type {WorkMapChoice} from './work-map-types.ts';

export type GenerationPurpose='map'|'review';
export interface GenerationAgentSettingsPort {
  settingsSnapshot?(workId:string,codex?:boolean,signal?:AbortSignal,afterSave?:boolean):Promise<ReadingSettingsSnapshot>;
  agents(workId:string):Promise<WorkMapChoice[]>;
  modelCatalog?(workId:string):Promise<ReadingModelCatalog>;
  preferredAgent?(workId:string):Promise<WorkMapChoice|null>;
  agentPreference?(workId:string):Promise<ModelPreference>;
  setPreferredAgent?(workId:string,agent:WorkMapChoice,isCurrent?:()=>boolean):Promise<void>;
}
export interface ReaderGenerationSettingsOptions {
  source:HTMLElement;
  host?:HTMLElement;
  embedded?:boolean;
  manageConnections?():void;
  pluginName?:string;
  workId?:string;
  workTitle?:string;
  initialPurpose?:GenerationPurpose;
  listWorks():Promise<readonly {id:string;title:string;unavailable?:boolean}[]>;
  models?:GenerationAgentSettingsPort;
  modelProviders?:ReaderModelProvidersPort;
  onModelApiSaved?():void;
  openConnectionSettings?(source:HTMLElement,onReturn:()=>void):void;
  onChange?(workId:string):void;
  onClose?():void;
}

export function generationSource(agent:WorkMapChoice):GenerationSource {
  if(agent.connectionId==='reader-codex')return 'codex';
  return agent.connectionId==='reader-model-api'?'api':'hermes';
}
export function generationTarget(agent:WorkMapChoice):string {
  if(generationSource(agent)==='api')return `${agent.name} · 模型 ${agent.profile}`;
  if(agent.connectionId==='reader-hermes'||agent.connectionId==='reader-codex')return `${agent.name} · ${agent.profile}`;
  return `Hermes · ${agent.name} · ${agent.profile} · ${agent.agentId}`;
}
export function generationDestination(agent:WorkMapChoice,material:string):string {
  return `生成时将${material}发送至 ${generationTarget(agent)}。`;
}
function modelLabel(agent:WorkMapChoice){
  if(generationSource(agent)!=='hermes')return agent.name+' · '+agent.profile;
  return agent.connectionId==='reader-hermes'?agent.name:'Hermes · '+agent.name;
}

interface WorkSelection {
  id:string;
  ticket:number;
  agents:WorkMapChoice[];
  sources?:ReadingModelCatalog['sources'];
  diagnostics?:ReadingModelCatalog['diagnostics'];
  reasoning?:ReadingModelCatalog['reasoning'];
  localAgentIdentity?:string;
  localModel?:ReadingModelCatalog['localModel'];
  catalogIssue?:GenerationReadIssue;
  catalogReady:boolean;
  preference?:ModelPreference;
  preferenceIssue?:string;
  loading:boolean;
  message:string;
}

const effortNames:Record<ReadingEffort,string>={
  none:'关闭',minimal:'最低',low:'低',medium:'中',high:'高',xhigh:'极高',max:'最大',ultra:'超高',
};
interface SettingsRead extends Partial<ReadingSettingsSnapshot> {catalogIssue?:GenerationReadIssue}
async function readSettings(service:GenerationAgentSettingsPort,id:string,codex:boolean|undefined,signal:AbortSignal,afterSave:boolean):Promise<SettingsRead>{
  const failure=(error:unknown)=>generationReadIssue(error,'未能读取阅读模型目录。请核对连接后刷新。');
  if(service.settingsSnapshot){
    try{return await service.settingsSnapshot(id,codex,signal,afterSave);}
    catch(error){return {catalogIssue:failure(error)};}
  }
  // Older ports expose two independent reads. Retain the saved label when only the catalog failed.
  const [catalog,preference]=await Promise.allSettled([
    Promise.resolve().then(async():Promise<ReadingModelCatalog>=>service.modelCatalog?
      service.modelCatalog(id):{agents:await service.agents(id)}),
    Promise.resolve().then(async():Promise<ModelPreference>=>service.agentPreference?service.agentPreference(id):
      {agent:await service.preferredAgent?.(id)??null,inherited:false}),
  ]);
  return {...(catalog.status==='fulfilled'?{catalog:catalog.value}:{catalogIssue:failure(catalog.reason)}),
    preference:preference.status==='fulfilled'?preference.value:undefined};
}

function choiceLabel(work:WorkSelection,agent:WorkMapChoice){
  const local=work.localModel;
  if(agent.identity!==work.localAgentIdentity||!local?.model)return modelLabel(agent);
  return '本机 Hermes · '+(local.route==='auto'?'自动选择（参考 '+local.model+'）':local.model);
}

const dialog=`<section class="reader-generation-dialog" role="dialog" aria-modal="true" aria-label="阅读模型设置">
  <header><h2 data-reader-generation-title>阅读模型</h2><button type="button" data-reader-generation-close>关闭</button></header>
  <div class="reader-generation-body">
    <div data-reader-generation-home>
      <div class="reader-generation-work">
        <label data-reader-generation-work-field>项目<select data-reader-generation-work></select></label>
        <p data-reader-generation-work-name hidden></p>
      </div>
      <p data-reader-generation-work-status role="status"></p>
      <form data-reader-generation-choice novalidate>
        <div data-reader-generation-picker></div>
        <div hidden>
        <fieldset class="reader-generation-methods"><legend>接入方式</legend><div>
          <label><input type="radio" name="reader-generation-source" value="hermes" checked data-reader-generation-source="hermes">Hermes</label>
          <label><input type="radio" name="reader-generation-source" value="codex" data-reader-generation-source="codex">Codex</label>
          <label><input type="radio" name="reader-generation-source" value="api" data-reader-generation-source="api">直接 API</label>
        </div></fieldset>
        <label data-reader-generation-hermes><span data-reader-generation-agent-label>Agent 或模型</span><select data-reader-generation-agent></select></label>
        <div class="reader-generation-api" data-reader-generation-api hidden>
          <div class="reader-generation-provider-label"><label>API 服务商<select data-reader-generation-provider></select></label>
            <button type="button" data-reader-provider-manage>管理服务商</button></div>
          <label>模型<select data-reader-generation-model></select></label>
        </div>
        </div>
        <label data-reader-generation-effort-field hidden>思考强度<select data-reader-generation-effort><option value="">模型默认</option></select></label>
        <div data-reader-generation-effort-panel hidden>
          <button type="button" data-reader-generation-effort-info aria-expanded="false">
            <span>思考强度</span><strong data-reader-generation-effort-value></strong>
          </button>
          <div data-reader-generation-effort-details hidden>
            <p data-reader-generation-effort-levels></p>
            <p>本机 Hermes 共用阅读任务设置，不支持单次切换。要单独调整此项目，可选择支持调整思考强度的 Studio 模型或直接 API。</p>
            <button type="button" data-reader-generation-effort-api>查看其他模型</button>
          </div>
        </div>
        <p data-reader-generation-effort-hint></p>
        <div class="reader-generation-summary">
          <p data-reader-generation-current aria-live="polite"></p>
          <p><span data-reader-generation-apply-hint>点「使用此模型」保存选择。</span>本项目的导读、全文分析、AI 导图和题卡共用此模型。对话模型保持不变。</p>
          <p data-reader-generation-destination></p>
        </div>
        <div data-reader-generation-subscription hidden></div>
        <p data-reader-generation-status role="status" tabindex="-1"></p>
        <div class="reader-generation-source-actions" data-reader-generation-hermes-actions hidden>
          <button type="button" aria-expanded="false" data-reader-generation-hermes-help>Hermes 接入说明</button>
          <button type="button" data-reader-generation-use-api>查看可用模型</button>
        </div>
        <div class="reader-generation-help" data-reader-generation-help hidden></div>
        <div class="reader-generation-footer">
          <div><button type="button" data-reader-generation-refresh>刷新</button>
            <button type="button" data-reader-generation-connection>${hermesConnectionLabel}</button></div>
          <button type="submit" class="reader-generation-primary" data-reader-generation-save disabled>使用此模型</button>
          <button type="button" class="reader-generation-primary" data-reader-generation-done hidden>完成</button>
        </div>
      </form>
    </div>
    <div data-reader-provider-manager aria-label="API 服务商" hidden></div>
  </div></section>`;

export class ReaderGenerationSettings {
  private readonly root:HTMLElement;
  private readonly unmount:()=>void;
  private readonly editor:ReaderProviderEditor;
  private readonly subscription:CodexConnection;
  private readonly pending=new Map<string,Promise<void>>();
  private readonly unconfirmed=new Map<string,WorkMapChoice>();
  private work?:WorkSelection;
  private source:GenerationSource='hermes';
  private readonly picker:ModelPicker;
  private probe?:AbortController;
  private providerId='';
  private draft:WorkMapChoice|null=null;
  private touched=false;
  private listing=0;
  private connection?:object;
  private refreshAfterEditing=false;
  private disposed=false;
  private leftWindow=false;
  private readonly onBlur=()=>{this.leftWindow=this.home();};
  private readonly onFocus=()=>{
    if(!this.leftWindow)return;
    this.leftWindow=false;
    const work=this.work;
    if(!this.home()||!work||work.loading||this.pending.has(work.id)||this.source!=='hermes'||this.draft)return;
    if(work.localAgentIdentity||work.catalogIssue||work.sources?.hermes==='unreachable')void this.load(work);
  };
  private readonly bodyKey=(event:KeyboardEvent)=>{
    const doc=this.root.ownerDocument;
    if(event.target===doc.body||event.target===doc.documentElement||event.target===doc)this.dialogKey(event);
  };

  constructor(private readonly options:ReaderGenerationSettingsOptions){
    const doc=options.source.ownerDocument;
    this.root=doc.createElement('div');this.root.dataset.readerGenerationSettings='';
    this.root.innerHTML=dialog;
    this.unmount=mountModelDialog(this.root,options.pluginName,options.host);
    if(options.embedded){
      this.root.dataset.embedded='';
      const section=this.root.querySelector('section')!;
      section.removeAttribute('role');section.removeAttribute('aria-modal');
      this.button('close').hidden=true;
    }
    this.picker=new ModelPicker(this.field('picker'),'阅读模型',(signal,show)=>this.menu(signal,show),
      options.manageConnections??(()=>this.manage().click()));
    const manager=this.root.querySelector<HTMLElement>('[data-reader-provider-manager]')!;
    this.subscription=new CodexConnection(this.field('subscription'),options.modelProviders,()=>{
      if(this.home()&&this.work&&this.source==='codex')void this.load(this.work);
    },busy=>{this.button('refresh').disabled=busy;});
    this.editor=new ReaderProviderEditor(manager,options.modelProviders,()=>this.active(),()=>this.render(),()=>{
      if(this.work&&this.source!=='codex')void this.load(this.work);
      this.options.onModelApiSaved?.();
    },()=>this.closeProviders(),()=>{
      this.closeProviders();this.changeSource('codex');this.picker.trigger.focus();
    },'在阅读模型中使用');
    for(const source of ['hermes','codex','api'] as const){
      this.radio(source).onchange=()=>{if(this.radio(source).checked)this.changeSource(source);};
    }
    this.select('work').onchange=()=>{
      const selected=this.select('work').selectedOptions[0];
      if(options.workId||!selected||selected.disabled){this.select('work').value=this.work?.id??'';return;}
      this.chooseWork(selected.value);
    };
    this.select('agent').onchange=()=>this.pick('agent');
    this.select('model').onchange=()=>this.pick('model');
    this.button('effort-info').onclick=()=>this.showEffortDetails(this.field('effort-details').hidden);
    this.button('effort-api').onclick=()=>{
      if(!this.home()||this.field('effort-details').hidden||this.radio('api').disabled)return;
      this.picker.open();
    };
    this.select('effort').onchange=()=>{
      if(!this.home()||this.select('effort').disabled)return;
      const current=this.verified(this.touched?this.draft:this.work?.preference?.agent);
      if(!current)return;
      const modelIdentity=this.modelIdentity(current),effort=this.select('effort').value;
      const identity=effort?this.work?.reasoning?.find(r=>r.modelIdentity===modelIdentity&&r.effort===effort)?.identity:modelIdentity;
      this.draft=this.work?.agents.find(a=>a.identity===identity)??null;this.touched=true;this.clearMessage();this.render();
    };
    this.select('provider').onchange=()=>{
      if(!this.home()||this.source!=='api'||this.select('provider').disabled)return;
      this.touched=true;this.draft=null;
      this.providerId=this.editor.snapshot?.providers.find(p=>p.id===this.select('provider').value)?.id??'';
      this.clearMessage();this.render();
    };
    this.field<HTMLFormElement>('choice').onsubmit=event=>{event.preventDefault();void this.save();};
    this.button('close').onclick=()=>this.dispose();
    this.button('done').onclick=()=>this.dispose();
    this.button('refresh').onclick=()=>{
      if(!this.home())return;
      if(this.source!=='codex')void this.editor.reload();
      if(this.work)void this.load(this.work);else void this.list();
    };
    this.button('hermes-help').onclick=()=>{
      const help=this.field('help');
      if(!this.home()||this.field('hermes-actions').hidden)return;
      if(!help.hidden){this.hideHelp();return;}
      help.innerHTML=`<p>这里列出 Bridge 已核验、可用于导读、导图和题卡的 Agent 或模型。</p>
        <p><strong>Studio 或 Serve</strong>　打开「${hermesConnectionLabel}」，核对本机 Bridge 配对和 Hermes 服务。返回后选择目录中的模型或 Agent。</p>
        <p><strong>专用阅读 Agent</strong>　在启动 Bridge 的环境设置本机阅读服务地址（HERMES_READER_A2A_URL）和 Agent 名单（HERMES_READER_A2A_AGENTS）。服务要求认证时，还需设置对应的 HERMES_READER_A2A_TOKEN。重启 Bridge 后点「刷新」。</p>`;
      help.hidden=false;this.button('hermes-help').setAttribute('aria-expanded','true');
    };
    this.button('use-api').onclick=()=>{
      if(!this.home()||this.field('hermes-actions').hidden)return;
      this.picker.open();
    };
    this.manage().onclick=()=>{
      if(!this.home())return;
      this.field('home').hidden=true;this.field('title').textContent='订阅与连接';this.editor.open();
    };
    const connection=this.button('connection');connection.hidden=!options.openConnectionSettings;
    connection.onclick=()=>this.openConnection(connection);
    if(!options.embedded){
    this.root.onkeydown=event=>this.dialogKey(event);
    doc.addEventListener('keydown',this.bodyKey,true);
    doc.defaultView?.addEventListener('blur',this.onBlur);
    doc.defaultView?.addEventListener('focus',this.onFocus);
    this.root.onclick=event=>{if(event.target===this.root)this.dispose();};
    }
    this.field('work-field').hidden=!!options.workId;
    if(options.workId && options.workTitle?.trim()){
      this.workName(options.workTitle);this.chooseWork(options.workId);
    }else{
      this.chooseWork('');void this.list();
    }
    void this.editor.reload();if(!options.embedded)this.focus();
  }
  private field<T extends HTMLElement=HTMLElement>(name:string):T {return this.root.querySelector<T>('[data-reader-generation-'+name+']')!;}
  private select(name:string){return this.field<HTMLSelectElement>(name);}
  private button(name:string){return this.field<HTMLButtonElement>(name);}
  private radio(source:GenerationSource){return this.root.querySelector<HTMLInputElement>('[data-reader-generation-source="'+source+'"]')!;}
  private manage(){return this.root.querySelector<HTMLButtonElement>('[data-reader-provider-manage]')!;}
  private hideHelp(){
    const help=this.field('help');help.hidden=true;help.replaceChildren();
    this.button('hermes-help').setAttribute('aria-expanded','false');
  }
  private active(){return !this.disposed&&this.root.isConnected&&!this.root.hidden;}
  private showEffortDetails(expanded:boolean){
    this.field('effort-details').hidden=!expanded;
    this.button('effort-info').setAttribute('aria-expanded',String(expanded));
  }
  private dialogKey(event:KeyboardEvent){
    if(!event.isComposing&&this.active())trapDialogKey(event,this.root,false,()=>{
      if(this.field('home').hidden)this.editor.escape();
      else if(!this.field('effort-details').hidden){this.showEffortDetails(false);this.button('effort-info').focus();}
      else this.dispose();
    });
  }
  private home(){return this.active()&&!this.field('home').hidden;}
  private current(work:WorkSelection){return this.work===work&&this.active();}
  private option(value:string,text:string,disabled=false){
    const option=this.root.ownerDocument.createElement('option');option.value=value;option.textContent=text;option.disabled=disabled;return option;
  }
  private workName(title:string){const field=this.field('work-name');field.textContent='项目 · '+title;field.hidden=false;}
  private async list(){
    const ticket=++this.listing,select=this.select('work'),status=this.field('work-status');
    select.replaceChildren(this.option('','选择项目'));status.textContent='正在读取项目…';
    try{
      const works=await this.options.listWorks();
      if(!this.active()||ticket!==this.listing)return;
      if(this.options.workId){
        const work=works.find(item=>item.id===this.options.workId);
        this.workName(work?.title||this.options.workId);
        if(!work||work.unavailable){status.textContent='当前项目暂不可用，请刷新后核对。';return;}
        status.textContent='';this.chooseWork(work.id);
        if(this.root.ownerDocument.activeElement===this.button('close'))this.focus();
      }else{
        select.append(...works.map(work=>this.option(work.id,work.title+(work.unavailable?'（暂不可用）':''),work.unavailable)));
        status.textContent=works.some(work=>!work.unavailable)?'':'暂无可设置的项目。';
      }
    }catch{if(this.active()&&ticket===this.listing)status.textContent='未能读取项目，请刷新后重试。';}
  }
  private chooseWork(id:string){
    this.picker.close(false);this.subscription.hide();
    this.probe?.abort();
    if(this.work||!this.touched){this.source='hermes';this.touched=false;}
    this.draft=null;this.providerId='';
    this.work=id?{id,ticket:0,agents:[],catalogReady:false,loading:true,message:''}:undefined;
    this.render();if(this.work)void this.load(this.work);
  }
  private async load(work:WorkSelection,justSaved?:WorkMapChoice){
    this.probe?.abort();
    const probe=this.probe=new AbortController();
    const ticket=++work.ticket,current=()=>this.current(work)&&work.ticket===ticket&&!probe.signal.aborted;
    work.loading=true;work.message='';this.render();
    const service=this.options.models;
    if(!service){work.loading=false;work.catalogReady=false;this.render();return;}
    const writing=this.pending.get(work.id);
    if(writing){await writing.catch(()=>{});if(!current())return;}
    // On initial open the saved Work decides. A deliberate source change
    // reads only the requested directory, with no implicit subscription use.
    const initialFocus=!this.options.embedded&&this.options.workId&&work.ticket===1;
    const codex=this.touched||work.preference||justSaved?this.source==='codex':undefined;
    const {catalog,catalogIssue,preference,preferenceIssue}=await readSettings(service,work.id,codex,probe.signal,!!justSaved);
    if(!current())return;
    work.loading=false;work.catalogReady=!!catalog;work.agents=catalog?.agents??[];
    work.sources=catalog?.sources;work.diagnostics=catalog?.diagnostics;
    work.reasoning=catalog?.reasoning;work.localAgentIdentity=catalog?.localAgentIdentity;work.localModel=catalog?.localModel;
    work.catalogIssue=catalogIssue;work.preference=preference;work.preferenceIssue=preferenceIssue;
    if(catalog&&work.preference&&!work.preference.needsSelection&&!work.preference.conflict&&!work.preference.agent){
      const local=automaticReadingAgent(catalog),prior=work.preference.unavailable;
      if(local&&!prior)work.preference={agent:local,inherited:false};
      // Never redirect private reading material to another model without confirmation.
      else if(local&&prior?.connectionId==='reader-hermes'&&prior.agentId.startsWith('hermes-studio-')&&
        !this.touched&&!this.unconfirmed.has(work.id)&&!justSaved){
        this.source='hermes';this.draft=local;this.touched=true;
        work.message='原 Studio 模型暂不可用。本机 Hermes 已就绪，点「使用此模型」切换此项目。';
      }
    }
    if(justSaved&&work.preference?.agent&&sameReviewChoice(work.preference.agent,justSaved))work.message='已保存模型选择。';
    if(this.source==='hermes'&&!this.draft&&work.preference?.agent&&generationSource(work.preference.agent)==='hermes')this.touched=false;
    const uncertain=this.unconfirmed.get(work.id);
    if(uncertain&&work.preference){
      this.unconfirmed.delete(work.id);
      if(work.preference.agent&&sameReviewChoice(work.preference.agent,uncertain)){
        this.options.onChange?.(work.id);work.message='已核实当前模型。';
      }
    }
    const focusSelection=!!justSaved&&this.home()&&this.root.ownerDocument.activeElement===this.field('status');
    this.render();
    if(focusSelection||initialFocus&&this.button('close')===this.root.ownerDocument.activeElement){
      this.picker.trigger.focus();
    }
  }
  private clearMessage(){if(this.work)this.work.message='';}
  private changeSource(source:GenerationSource){
    if(!this.home()||this.radio(source).disabled)return;
    const saved=this.work?.preference?.agent??this.work?.preference?.unavailable;
    const switchCatalog=(source==='codex')!==(this.source==='codex');
    this.source=source;this.touched=!saved||generationSource(saved)!==source;this.draft=null;this.providerId='';
    this.clearMessage();
    if(this.work&&(switchCatalog||this.work.loading))void this.load(this.work);
    else this.render();
  }
  private display(agent:WorkMapChoice,catalog:ReadingModelCatalog|undefined=this.work){
    const kind=generationSource(agent),provider=kind==='api'?this.providerFor(agent):undefined;
    const local=catalog?.localAgentIdentity===agent.identity?catalog.localModel?.model:undefined;
    return {key:this.modelIdentity(agent),...modelDisplay(kind,kind==='hermes'?local||agent.name:agent.profile,
      kind==='hermes'?local?'Hermes':'Hermes · '+agent.profile:provider?.name||agent.name,provider?.billing)};
  }
  private async menu(signal:AbortSignal,show:ShowModels){
    const work=this.work,service=this.options.models;
    if(!work||!service||!this.home()){show([],'先选择项目。');return;}
    const rows:ModelRow[]=[],seen=new Set<string>();
    const add=(catalog:ReadingModelCatalog,other?:SettingsRead)=>{
      const variants=new Set(catalog.reasoning?.filter(item=>item.modelIdentity!==item.identity).map(item=>item.identity));
      for(const choice of catalog.agents){
        const source=generationSource(choice);
        if(seen.has(choice.identity)||variants.has(choice.identity)||source==='api'&&!this.providerFor(choice))continue;
        seen.add(choice.identity);
        const label=this.display(choice,catalog);
        rows.push({...label,choose:()=>{
          if(!this.current(work)||!this.home()||work.loading||this.pending.has(work.id))return;
          if(other){
            // Switch snapshots as a unit. Each offer carries the revision and
            // pairing seen by its own lookup, checked again by setPreferredAgent.
            work.agents=catalog.agents;work.sources=catalog.sources;work.diagnostics=catalog.diagnostics;
            work.reasoning=catalog.reasoning;work.localModel=catalog.localModel;work.localAgentIdentity=catalog.localAgentIdentity;
            work.catalogReady=true;work.catalogIssue=other.catalogIssue;
            work.preference=other.preference;work.preferenceIssue=other.preferenceIssue;
          }
          this.draft=choice;this.source=source;this.touched=true;this.providerId=this.providerFor(choice)?.id??'';
          this.clearMessage();this.render();
        }});
      }
    };
    add(work);
    if(!service.settingsSnapshot){show(rows);return;}
    show(rows,'',true);
    const other=await readSettings(service,work.id,this.source!=='codex',signal,false);
    if(signal.aborted||!this.current(work))return;
    if(other.catalog)add(other.catalog,other);
    show(rows,other.catalogIssue?'部分连接未能读取，请检查连接。':'');
  }
  private providerFor(agent:WorkMapChoice){
    return this.editor.snapshot?.providers.find(p=>p.models.some(model=>model.identity===this.modelIdentity(agent)&&model.model===agent.profile));
  }
  private modelIdentity(agent:WorkMapChoice){return this.work?.reasoning?.find(r=>r.identity===agent.identity)?.modelIdentity??agent.identity;}
  private optionsFor(provider?:ReaderApiProvider){
    return (provider?.models??[]).map(model=>{
      const agent=this.work?.agents.find(item=>generationSource(item)==='api'&&item.identity===model.identity&&item.profile===model.model);
      return {model,agent};
    });
  }
  private pick(field:'agent'|'model'){
    const select=this.select(field);
    if(!this.home()||select.disabled||(field==='agent')!==(this.source!=='api'))return;
    const choices=field==='agent'?this.work?.agents.filter(agent=>generationSource(agent)===this.source):
      this.optionsFor(this.editor.snapshot?.providers.find(p=>p.id===this.providerId)).map(item=>item.agent);
    this.touched=true;this.draft=choices?.find(agent=>agent?.identity===select.value)??null;
    if(field==='agent'&&!this.draft&&this.work?.preference?.agent&&generationSource(this.work.preference.agent)===this.source)this.touched=false;
    this.clearMessage();this.render();
  }
  private verified(candidate:WorkMapChoice|null|undefined):WorkMapChoice|undefined {
    if(!candidate)return;
    const agent=this.work?.agents.find(item=>sameReviewChoice(item,candidate));
    if(agent&&(generationSource(agent)!=='api'||this.providerFor(agent)))return agent;
  }
  private canVerify(work:WorkSelection,agent:WorkMapChoice){
    if(work.loading||!work.catalogReady)return false;
    const source=generationSource(agent);
    if(source==='api'){
      if(this.editor.state!=='ready')return false;
      if(!this.providerFor(agent))return true;
    }
    const state=work.sources?.[source];
    return state?state==='ready'||state==='empty'||state==='unconfigured':work.agents.some(item=>generationSource(item)===source);
  }
  private currentLabel(work:WorkSelection){
    const pref=work.preference;
    if(!pref)return work.loading||work.preferenceIssue||work.catalogIssue?'':'当前模型暂时无法读取。';
    if(pref.needsSelection)return '已保留原连接的模型选择。';
    if(pref.conflict)return '原导图使用 '+modelLabel(pref.conflict.map)+'，原题卡使用 '+modelLabel(pref.conflict.review)+'。请选择一个共用模型。';
    const saved=pref.agent??pref.unavailable;
    if(!saved)return '';
    const suffix=generationSource(saved)!==this.source||this.verified(saved)||work.loading?'':this.canVerify(work,saved)?'（当前不可用）':'（暂时无法核验）';
    return '当前模型 · '+choiceLabel(work,saved)+suffix;
  }
  private renderEffort(work:WorkSelection|undefined,choice:WorkMapChoice|undefined,canChoose:boolean){
    const select=this.select('effort'),levels=choice?work?.reasoning?.filter(r=>r.modelIdentity===this.modelIdentity(choice))??[]:[];
    const localModel=work?.localModel;
    const local=!!choice&&choice.identity===work?.localAgentIdentity&&!levels.length&&!localModel?.unsupported&&
      (localModel?.configured!==undefined||!!localModel?.levels?.length);
    this.field('effort-panel').hidden=!local;
    this.field('effort-field').hidden=!levels.length;
    select.disabled=!canChoose||!levels.length;
    const labels:Record<string,string>={low:'低 · 更快',medium:'中 · 均衡',high:'高 · 更深入',xhigh:'极高 · 更久'};
    select.replaceChildren(this.option('','模型默认'),...levels.map(r=>this.option(r.effort,labels[r.effort]??r.effort)));
    select.value=work?.reasoning?.find(r=>r.identity===choice?.identity)?.effort??'';
    if(!local)this.showEffortDetails(false);
    const details=local?work?.localModel:undefined;
    const value=details?.configured;
    this.field('effort-value').textContent=!local?'':value?effortNames[value]+' · Hermes 阅读设置':
      value===null?'跟随 Hermes 默认':'由 Hermes 管理';
    const levelsText=details?.levels?.map(level=>effortNames[level]).join('、');
    const model=details?.route==='auto'?'参考模型':'模型';
    this.field('effort-levels').textContent=!local?'':(value===undefined?'服务未报告阅读任务的当前档位。':'')+
      (levelsText?model+'声明的档位为'+levelsText+'。':'服务未报告具体可用档位。');
    this.button('effort-api').disabled=!canChoose;
    this.field('effort-hint').textContent=levels.length&&this.source!=='codex'?
      '选择越高，等待可能越久。是否生效取决于服务和模型支持。':
      '';
  }
  private render(){
    const work=this.work,pref=work?.preference;
    const previously=pref?.agent??pref?.unavailable;
    const focusedRadio=this.root.ownerDocument.activeElement===this.radio(this.source);
    if(!this.touched&&previously)this.source=generationSource(previously);
    const api=this.source==='api',codex=this.source==='codex',busy=!!work&&this.pending.has(work.id);
    for(const method of ['hermes','codex','api'] as const){
      const radio=this.radio(method);radio.checked=this.source===method;radio.disabled=busy;
    }
    this.field('agent-label').textContent=codex?'订阅模型 · ChatGPT':'Agent 或模型';
    if(focusedRadio&&!this.touched&&!busy&&this.home())this.radio(this.source).focus();
    this.field('api').hidden=!api;this.field('hermes').hidden=api;
    const desired=this.touched?this.draft:pref?.agent,choice=this.verified(desired);
    if(this.draft&&!choice&&work&&this.canVerify(work,this.draft)){
      this.draft=null;work.message='此前选中的模型已不可用，请重新选择。';
    }
    if(!this.touched)this.providerId=choice&&api?this.providerFor(choice)?.id??'':'';
    const providers=this.editor.snapshot?.providers??[];
    const provider=providers.find(item=>item.id===this.providerId);
    if(this.editor.state==='ready'&&!provider)this.providerId='';
    const available=api?[]:work?.agents.filter(agent=>generationSource(agent)===this.source&&this.modelIdentity(agent)===agent.identity)??[];
    const targets=this.optionsFor(provider);
    const agentSelect=this.select('agent'),providerSelect=this.select('provider'),modelSelect=this.select('model');
    agentSelect.replaceChildren(this.option('',work?.loading?'正在读取模型…':available.length?(codex?'选择 Codex 模型':'选择 Hermes Agent 或模型'):'暂无可用阅读模型',!!choice),...available.map(agent=>{
      if(codex)return this.option(agent.identity,agent.profile);
      const duplicate=available.some(item=>item!==agent&&item.name===agent.name);
      return this.option(agent.identity,duplicate?generationTarget(agent):work&&agent.identity===work.localAgentIdentity?choiceLabel(work,agent):agent.name);
    }));
    providerSelect.replaceChildren(this.option('','选择 API 服务商'),...providers.map(item=>this.option(item.id,item.name)));
    modelSelect.replaceChildren(this.option('','选择模型'),...targets.map(({model,agent})=>
      this.option(model.identity,model.model+(agent?'':'（当前不可用）'),!agent)));
    agentSelect.value=!api&&choice?this.modelIdentity(choice):'';providerSelect.value=this.providerId;modelSelect.value=api&&choice?this.modelIdentity(choice):'';
    const canChoose=!!work&&!work.loading&&work.catalogReady&&!busy;
    agentSelect.disabled=api||!canChoose||!available.length;
    providerSelect.disabled=!api||!work||busy||!providers.length;
    modelSelect.disabled=!api||!canChoose||!targets.some(item=>item.agent);
    const displayed=choice??(!this.touched?previously:undefined);
    this.picker.set(displayed?{...this.display(displayed),unavailable:!choice&&!work?.loading}:undefined,busy||!!work?.loading);
    this.renderEffort(work,choice,canChoose);
    this.manage().disabled=busy;
    const applied=canChoose&&!!choice&&!!pref?.agent&&sameReviewChoice(pref.agent,choice)&&!this.unconfirmed.has(work.id);
    this.button('done').hidden=!!this.options.embedded||!applied;this.button('save').hidden=applied;
    this.button('save').disabled=!canChoose||!work?.preference||!this.options.models?.setPreferredAgent||!choice||
      !this.touched||!!this.unconfirmed.get(work.id)||applied;
    this.field('current').textContent=work?this.currentLabel(work):'';
    this.field('current').hidden=applied;
    const destination=this.field('destination');
    destination.textContent=choice?'所选原文和复习时选用的阅读笔记将发送至 '+
      (applied&&choice.identity===work?.localAgentIdentity?'本机 Hermes 配置的模型':work?choiceLabel(work,choice):modelLabel(choice))+
      (api&&provider?'（'+provider.baseUrl+'）':'')+(codex?'，使用订阅额度。':'。'):'';
    const sourceState=work?.sources?.[this.source],issue=work?.catalogIssue;
    const offerLogin=codex&&!!this.options.modelProviders?.codexSubscription&&!!work&&!work.loading&&!issue&&
      !available.length&&['unauthorized','unconfigured','unsupported','empty'].includes(sourceState??'');
    if(offerLogin&&!this.options.embedded&&this.touched)this.subscription.show();
    else this.subscription.hide();
    if(offerLogin){this.field('hermes').hidden=true;this.button('save').hidden=true;}
    this.field('apply-hint').hidden=this.button('save').hidden||this.button('save').disabled;
    const connectionIssue=this.source==='hermes'&&work?readingConnectionIssue(work,work.preference?.unavailable):undefined;
    const blockedHermes=!!work&&this.source==='hermes'&&!busy&&!work.loading&&!available.length&&(!issue||issue.source==='hermes');
    this.field('hermes-actions').hidden=!blockedHermes||!!this.options.embedded;
    if(!blockedHermes&&!this.field('help').hidden)this.hideHelp();
    this.button('connection').disabled=busy;
    this.button('connection').hidden=!!this.options.embedded||!this.options.openConnectionSettings||(codex&&!issue);
    const status=this.field('status');
    if(busy)status.textContent='正在保存模型选择…';
    else if(work&&this.unconfirmed.has(work.id))status.textContent='保存结果尚未确认，请刷新核对。';
    else if(work?.message)status.textContent=work.message;
    else if(work?.loading)status.textContent='正在读取模型…';
    else if(issue&&(!issue.source||issue.source===this.source))status.textContent=issue.message;
    else if(issue&&codex)status.textContent=issue.source==='api'?'本机 Bridge 未能核验已保存的服务配置，请检查「模型服务商」后刷新。':'无法从本机 Bridge 读取 Codex，请检查配对后刷新。';
    else if(work?.preferenceIssue)status.textContent=work.preferenceIssue;
    else if(api&&this.editor.state!=='ready')status.textContent=this.editor.availabilityMessage;
    else if(connectionIssue)status.textContent=connectionIssue.message;
    else if(offerLogin)status.textContent=sourceState==='empty'?'当前账号未列出文本模型，请核对订阅。':'请在「订阅与连接」中用 ChatGPT 登录。';
    else if(sourceState&&sourceState!=='ready')status.textContent=sourceIssueMessage(this.source,sourceState);
    else if(api&&!providers.length)status.textContent=sourceIssueMessage('api','unconfigured');
    else if(!work)status.textContent='先选择要设置阅读模型的项目。';
    else if(!work.catalogReady)status.textContent=issue?.source?sourceIssueMessage(this.source,'unknown'):'未能读取阅读模型目录。请核对连接后刷新。';
    else if(!api&&!available.length)status.textContent=sourceIssueMessage(this.source,sourceState?'empty':'unknown');
    else if(api&&provider&&!targets.some(target=>target.agent))status.textContent='此服务商的模型在当前项目暂不可用。请核对模型标识后刷新。';
    else if(!work.preference)status.textContent='未能核实本项目当前的模型选择。请刷新后再保存。';
    else if(work.preference.needsSelection)status.textContent='当前连接与原连接不同。请选择模型，点击「使用此模型」后仅对当前连接和项目生效。';
    else if(!choice&&codex)status.textContent='选择模型后，生成将使用 Codex 订阅额度。';
    else if(!choice)status.textContent=api?(provider?'请选择模型，再点「使用此模型」。':'请选择模型，再点「使用此模型」。'):'请选择一个 Agent 或模型，再点「使用此模型」。';
    else status.textContent='';
  }
  private async save(){
    const work=this.work,service=this.options.models,choice=this.verified(this.draft);
    if(!work||!service?.setPreferredAgent||!choice||!this.home()||this.button('save').disabled||this.pending.has(work.id))return;
    const isCurrent=()=>this.current(work)&&this.home();
    const write=Promise.resolve().then(()=>{
      if(!isCurrent())throw Error('项目已变化');
      return service.setPreferredAgent!(work.id,choice,isCurrent);
    });
    if(this.field('choice').contains(this.root.ownerDocument.activeElement)){
      const status=this.field('status');status.textContent='正在保存模型选择…';status.focus();
    }
    this.pending.set(work.id,write);this.render();
    let confirmed=false;
    try{
      await write;
      confirmed=true;
      if(this.current(work)){
        work.preference={agent:choice,inherited:false};work.message='已保存模型选择。';
        this.draft=null;this.touched=false;
      }
    }catch{
      if(this.current(work))this.unconfirmed.set(work.id,choice);
    }finally{
      if(this.pending.get(work.id)===write)this.pending.delete(work.id);
      if(this.current(work)){
        // Each catalog offer is bound to the Work revision that preceded this save.
        if(confirmed)void this.load(work,choice);else this.render();
      }
    }
    if(confirmed)this.options.onChange?.(work.id);
  }
  providersChanged(){
    if(!this.active())return;
    // Keep a visible editor and its revision intact until the person leaves it.
    if(!this.home()){this.refreshAfterEditing=true;return;}
    this.picker.close(false);
    if(this.work&&this.source==='codex')void this.load(this.work);
    void this.editor.reload();
  }
  private closeProviders(){
    this.editor.hide();this.field('home').hidden=false;this.field('title').textContent='阅读模型';
    this.render();this.picker.trigger.focus();
    if(this.refreshAfterEditing){this.refreshAfterEditing=false;void this.editor.reload();}
  }
  private openConnection(button:HTMLElement){
    if(!this.options.openConnectionSettings||!this.home()||this.connection)return;
    this.probe?.abort();
    const ticket=this.connection={};this.root.hidden=true;this.editor.suspend();
    const back=()=>{
      if(this.disposed||this.connection!==ticket)return;
      this.connection=undefined;this.root.hidden=false;button.focus();
      if(this.work)void this.load(this.work);else void this.list();
      void this.editor.reload();
    };
    try{this.options.openConnectionSettings(button,back);}
    catch{back();if(this.active())this.field('work-status').textContent='未能打开「'+bridgeSettingsPath+'」。';}
  }
  focus(){
    if(!this.active())return;
    if(this.field('home').hidden){this.root.querySelector<HTMLElement>('[data-reader-provider-back]')!.focus();return;}
    if(!this.options.workId)this.select('work').focus();
    else if(this.work&&!this.picker.trigger.disabled)this.picker.trigger.focus();
    else this.button('close').focus();
  }
  dispose(restoreFocus=true){
    if(this.disposed)return;
    this.disposed=true;this.connection=undefined;this.root.ownerDocument.removeEventListener('keydown',this.bodyKey,true);
    this.root.ownerDocument.defaultView?.removeEventListener('blur',this.onBlur);
    this.root.ownerDocument.defaultView?.removeEventListener('focus',this.onFocus);
    this.picker.dispose();this.subscription.hide();this.probe?.abort();this.editor.suspend();this.unmount();this.work=undefined;
    if(restoreFocus&&this.options.source.isConnected)this.options.source.focus();
    this.options.onClose?.();
  }
}

export {READER_GENERATION_SETTINGS_CSS} from './generation-settings-styles.ts';
