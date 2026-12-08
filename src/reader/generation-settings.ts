import {markPluginRoot} from '../plugin-identity.ts';
import {trapDialogKey} from '../work/dialog-focus.ts';
import type {ReaderApiProvider} from '../bridge.ts';
import {ReaderProviderEditor, type ReaderModelProvidersPort} from './provider-editor.ts';
import type {ReadingModelCatalog} from './generation-catalog.ts';
import {readingConnectionIssue} from './generation-diagnostics.ts';
import {generationReadIssue,sourceIssueMessage,type GenerationReadIssue,type GenerationSource} from './generation-catalog-status.ts';
import {sameReviewChoice} from './review-types.ts';
import type {WorkMapChoice} from './work-map-types.ts';

export type GenerationPurpose='map'|'review';
interface ModelPreference {
  agent:WorkMapChoice|null;
  inherited:boolean;
  conflict?:{map:WorkMapChoice;review:WorkMapChoice};
  unavailable?:WorkMapChoice;
}
export interface GenerationAgentSettingsPort {
  agents(workId:string):Promise<WorkMapChoice[]>;
  modelCatalog?(workId:string):Promise<ReadingModelCatalog>;
  preferredAgent?(workId:string):Promise<WorkMapChoice|null>;
  agentPreference?(workId:string):Promise<ModelPreference>;
  setPreferredAgent?(workId:string,agent:WorkMapChoice,isCurrent?:()=>boolean):Promise<void>;
}
export interface ReaderGenerationSettingsOptions {
  source:HTMLElement;
  host?:HTMLElement;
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
  return agent.connectionId==='reader-model-api'?'api':'hermes';
}
export function generationTarget(agent:WorkMapChoice):string {
  if(generationSource(agent)==='api')return `${agent.name} · 模型 ${agent.profile}`;
  if(agent.connectionId==='reader-hermes')return `${agent.name} · ${agent.profile}`;
  return `Hermes · ${agent.name} · ${agent.profile} · ${agent.agentId}`;
}
export function generationDestination(agent:WorkMapChoice,material:string):string {
  return `生成时将${material}发送至 ${generationTarget(agent)}。`;
}
function modelLabel(agent:WorkMapChoice){
  if(generationSource(agent)==='api')return agent.name+' · '+agent.profile;
  return agent.connectionId==='reader-hermes'?agent.name:'Hermes · '+agent.name;
}

interface WorkSelection {
  id:string;
  ticket:number;
  agents:WorkMapChoice[];
  sources?:ReadingModelCatalog['sources'];
  diagnostics?:ReadingModelCatalog['diagnostics'];
  reasoning?:ReadingModelCatalog['reasoning'];
  catalogIssue?:GenerationReadIssue;
  catalogReady:boolean;
  preference?:ModelPreference;
  loading:boolean;
  message:string;
}

const dialog=`<section class="reader-generation-dialog" role="dialog" aria-modal="true" aria-label="阅读模型设置">
  <header><h2 data-reader-generation-title>阅读模型</h2><button type="button" data-reader-generation-close>关闭</button></header>
  <div class="reader-generation-body">
    <div data-reader-generation-home>
      <div class="reader-generation-work">
        <label data-reader-generation-work-field>工作区<select data-reader-generation-work></select></label>
        <p data-reader-generation-work-name hidden></p>
      </div>
      <p data-reader-generation-work-status role="status"></p>
      <form data-reader-generation-choice novalidate>
        <fieldset class="reader-generation-methods"><legend>接入方式</legend><div>
          <label><input type="radio" name="reader-generation-source" value="hermes" checked data-reader-generation-source="hermes">Hermes</label>
          <label><input type="radio" name="reader-generation-source" value="api" data-reader-generation-source="api">直接 API</label>
        </div></fieldset>
        <label data-reader-generation-hermes>Agent 或模型<select data-reader-generation-agent></select></label>
        <div class="reader-generation-api" data-reader-generation-api hidden>
          <div class="reader-generation-provider-label"><label>API 服务商<select data-reader-generation-provider></select></label>
            <button type="button" data-reader-provider-manage>管理服务商</button></div>
          <label>模型<select data-reader-generation-model></select></label>
        </div>
        <label>思考力度<select data-reader-generation-effort><option value="">模型默认</option></select></label>
        <p data-reader-generation-effort-hint></p>
        <div class="reader-generation-summary">
          <p data-reader-generation-current aria-live="polite"></p>
          <p>用于本工作区的全文分析、AI 导图和复习题卡。</p>
          <p data-reader-generation-destination></p>
        </div>
        <p data-reader-generation-status role="status" tabindex="-1"></p>
        <div class="reader-generation-source-actions" data-reader-generation-hermes-actions hidden>
          <button type="button" aria-expanded="false" data-reader-generation-hermes-help>Hermes 接入说明</button>
          <button type="button" data-reader-generation-use-api>改用直接 API</button>
        </div>
        <div class="reader-generation-help" data-reader-generation-help hidden></div>
        <div class="reader-generation-footer">
          <div><button type="button" data-reader-generation-refresh>刷新</button>
            <button type="button" data-reader-generation-connection>Hermes 连接设置</button></div>
          <button type="submit" class="reader-generation-primary" data-reader-generation-save disabled>使用此模型</button>
        </div>
      </form>
    </div>
    <div data-reader-provider-manager aria-label="API 服务商" hidden></div>
  </div></section>`;

export class ReaderGenerationSettings {
  private readonly root:HTMLElement;
  private readonly editor:ReaderProviderEditor;
  private readonly pending=new Map<string,Promise<void>>();
  private readonly unconfirmed=new Map<string,WorkMapChoice>();
  private work?:WorkSelection;
  private source:'hermes'|'api'='hermes';
  private providerId='';
  private draft:WorkMapChoice|null=null;
  private touched=false;
  private listing=0;
  private connection?:object;
  private refreshAfterEditing=false;
  private disposed=false;
  private readonly bodyKey=(event:KeyboardEvent)=>{
    const doc=this.root.ownerDocument;
    if(event.target===doc.body||event.target===doc.documentElement||event.target===doc)this.dialogKey(event);
  };

  constructor(private readonly options:ReaderGenerationSettingsOptions){
    const doc=options.source.ownerDocument;
    this.root=doc.createElement('div');this.root.className='reader-generation-overlay';this.root.dataset.readerGenerationSettings='';
    markPluginRoot(this.root,options.pluginName);this.root.innerHTML=dialog;
    (options.host??doc.body).append(this.root);
    const manager=this.root.querySelector<HTMLElement>('[data-reader-provider-manager]')!;
    this.editor=new ReaderProviderEditor(manager,options.modelProviders,()=>this.active(),()=>this.render(),()=>{
      if(this.work)void this.load(this.work);
      this.options.onModelApiSaved?.();
    },()=>this.closeProviders());
    for(const source of ['hermes','api'] as const){
      this.radio(source).onchange=()=>{if(this.radio(source).checked)this.changeSource(source);};
    }
    this.select('work').onchange=()=>{
      const selected=this.select('work').selectedOptions[0];
      if(options.workId||!selected||selected.disabled){this.select('work').value=this.work?.id??'';return;}
      this.chooseWork(selected.value);
    };
    this.select('agent').onchange=()=>this.pick('agent');
    this.select('model').onchange=()=>this.pick('model');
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
    this.button('refresh').onclick=()=>{
      if(!this.home())return;
      void this.editor.reload();if(this.work)void this.load(this.work);else void this.list();
    };
    this.button('hermes-help').onclick=()=>{
      const help=this.field('help');
      if(!this.home()||this.field('hermes-actions').hidden)return;
      if(!help.hidden){this.hideHelp();return;}
      help.innerHTML=`<p>Hermes 聊天和 EKKO 房间分别检查会话连接。这里列出 Bridge 已核验、可用于导图和题卡的 Agent 或模型。</p>
        <p><strong>Studio 或 Serve</strong>　打开「Hermes 连接设置」，核对本机 Bridge 配对和 Hermes 服务。返回后选择目录中的模型或 Agent。</p>
        <p><strong>专用阅读 Agent</strong>　在启动 Bridge 的环境设置本机阅读服务地址（HERMES_READER_A2A_URL）和 Agent 名单（HERMES_READER_A2A_AGENTS）。服务要求认证时，还需设置对应的 HERMES_READER_A2A_TOKEN。重启 Bridge 后点「刷新」。</p>`;
      help.hidden=false;this.button('hermes-help').setAttribute('aria-expanded','true');
    };
    this.button('use-api').onclick=()=>{
      if(!this.home()||this.field('hermes-actions').hidden)return;
      this.changeSource('api');
      (this.select('provider').disabled?this.manage():this.select('provider')).focus();
    };
    this.manage().onclick=()=>{
      if(!this.home())return;
      this.field('home').hidden=true;this.field('title').textContent='API 服务商';this.editor.open();
    };
    const connection=this.button('connection');connection.hidden=!options.openConnectionSettings;
    connection.onclick=()=>this.openConnection(connection);
    this.root.onkeydown=event=>this.dialogKey(event);
    doc.addEventListener('keydown',this.bodyKey,true);
    this.root.onclick=event=>{if(event.target===this.root)this.dispose();};
    this.field('work-field').hidden=!!options.workId;
    if(options.workId && options.workTitle?.trim()){
      this.workName(options.workTitle);this.chooseWork(options.workId);
    }else{
      this.chooseWork('');void this.list();
    }
    void this.editor.reload();this.focus();
  }
  private field<T extends HTMLElement=HTMLElement>(name:string):T {return this.root.querySelector<T>('[data-reader-generation-'+name+']')!;}
  private select(name:string){return this.field<HTMLSelectElement>(name);}
  private button(name:string){return this.field<HTMLButtonElement>(name);}
  private radio(source:'hermes'|'api'){return this.root.querySelector<HTMLInputElement>('[data-reader-generation-source="'+source+'"]')!;}
  private manage(){return this.root.querySelector<HTMLButtonElement>('[data-reader-provider-manage]')!;}
  private hideHelp(){
    const help=this.field('help');help.hidden=true;help.replaceChildren();
    this.button('hermes-help').setAttribute('aria-expanded','false');
  }
  private active(){return !this.disposed&&this.root.isConnected&&!this.root.hidden;}
  private dialogKey(event:KeyboardEvent){
    if(!event.isComposing&&this.active())trapDialogKey(event,this.root,false,()=>{
      if(this.field('home').hidden)this.editor.escape();else this.dispose();
    });
  }
  private home(){return this.active()&&!this.field('home').hidden;}
  private current(work:WorkSelection){return this.work===work&&this.active();}
  private option(value:string,text:string,disabled=false){
    const option=this.root.ownerDocument.createElement('option');option.value=value;option.textContent=text;option.disabled=disabled;return option;
  }
  private workName(title:string){const field=this.field('work-name');field.textContent='工作区 · '+title;field.hidden=false;}
  private async list(){
    const ticket=++this.listing,select=this.select('work'),status=this.field('work-status');
    select.replaceChildren(this.option('','选择工作区'));status.textContent='正在读取工作区…';
    try{
      const works=await this.options.listWorks();
      if(!this.active()||ticket!==this.listing)return;
      if(this.options.workId){
        const work=works.find(item=>item.id===this.options.workId);
        this.workName(work?.title||this.options.workId);
        if(!work||work.unavailable){status.textContent='当前工作区暂不可用，请刷新后核对。';return;}
        status.textContent='';this.chooseWork(work.id);
        if(this.root.ownerDocument.activeElement===this.button('close'))this.focus();
      }else{
        select.append(...works.map(work=>this.option(work.id,work.title+(work.unavailable?'（暂不可用）':''),work.unavailable)));
        status.textContent=works.some(work=>!work.unavailable)?'':'暂无可设置的工作区。';
      }
    }catch{if(this.active()&&ticket===this.listing)status.textContent='未能读取工作区，请刷新后重试。';}
  }
  private chooseWork(id:string){
    if(this.work||!this.touched)this.source='hermes';
    this.touched=false;this.draft=null;this.providerId='';
    this.work=id?{id,ticket:0,agents:[],catalogReady:false,loading:true,message:''}:undefined;
    this.render();if(this.work)void this.load(this.work);
  }
  private async load(work:WorkSelection,justSaved?:WorkMapChoice){
    const ticket=++work.ticket,current=()=>this.current(work)&&work.ticket===ticket;
    work.loading=true;work.message='';this.render();
    const service=this.options.models;
    if(!service){work.loading=false;work.catalogReady=false;this.render();return;}
    const writing=this.pending.get(work.id);
    if(writing){await writing.catch(()=>{});if(!current())return;}
    const [catalog,preference]=await Promise.allSettled([
      Promise.resolve().then(async():Promise<ReadingModelCatalog>=>service.modelCatalog?
        service.modelCatalog(work.id):{agents:await service.agents(work.id)}),
      Promise.resolve().then(async():Promise<ModelPreference>=>service.agentPreference?service.agentPreference(work.id):
        {agent:await service.preferredAgent?.(work.id)??null,inherited:false}),
    ]);
    if(!current())return;
    work.loading=false;work.catalogReady=catalog.status==='fulfilled';work.agents=catalog.status==='fulfilled'?catalog.value.agents:[];
    work.sources=catalog.status==='fulfilled'?catalog.value.sources:undefined;
    work.diagnostics=catalog.status==='fulfilled'?catalog.value.diagnostics:undefined;
    work.reasoning=catalog.status==='fulfilled'?catalog.value.reasoning:undefined;
    work.catalogIssue=catalog.status==='rejected'?generationReadIssue(catalog.reason,'未能读取阅读模型目录。请核对连接后刷新。'):undefined;
    work.preference=preference.status==='fulfilled'?preference.value:undefined;
    if(justSaved&&work.preference?.agent&&sameReviewChoice(work.preference.agent,justSaved))work.message='已保存模型选择。';
    const uncertain=this.unconfirmed.get(work.id);
    if(uncertain&&work.preference){
      this.unconfirmed.delete(work.id);
      if(work.preference.agent&&sameReviewChoice(work.preference.agent,uncertain)){
        this.options.onChange?.(work.id);work.message='已核实当前模型。';
      }
    }
    const focusSelection=!!justSaved&&this.home()&&this.root.ownerDocument.activeElement===this.field('status');
    this.render();
    if(focusSelection){
      const select=this.select(this.source==='api'?'model':'agent');
      (select.disabled?this.radio(this.source):select).focus();
    }
  }
  private clearMessage(){if(this.work)this.work.message='';}
  private changeSource(source:'hermes'|'api'){
    if(!this.home()||this.radio(source).disabled)return;
    this.source=source;this.touched=true;this.draft=null;this.providerId='';
    this.clearMessage();this.render();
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
    if(!this.home()||select.disabled||(field==='agent')!==(this.source==='hermes'))return;
    const choices=field==='agent'?this.work?.agents.filter(agent=>generationSource(agent)==='hermes'):
      this.optionsFor(this.editor.snapshot?.providers.find(p=>p.id===this.providerId)).map(item=>item.agent);
    this.touched=true;this.draft=choices?.find(agent=>agent?.identity===select.value)??null;
    this.clearMessage();this.render();
  }
  private verified(candidate:WorkMapChoice|null|undefined):WorkMapChoice|undefined {
    if(!candidate)return;
    const agent=this.work?.agents.find(item=>sameReviewChoice(item,candidate));
    if(agent&&(generationSource(agent)==='hermes'||this.providerFor(agent)))return agent;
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
    if(!pref)return work.loading?'':'当前模型暂时无法读取。';
    if(pref.conflict)return '原导图使用 '+modelLabel(pref.conflict.map)+'，原题卡使用 '+modelLabel(pref.conflict.review)+'。请选择一个共用模型。';
    const saved=pref.agent??pref.unavailable;
    if(!saved)return '尚未选择模型。';
    const suffix=this.verified(saved)||work.loading?'':this.canVerify(work,saved)?'（当前不可用）':'（暂时无法核验）';
    return '当前模型 · '+modelLabel(saved)+suffix;
  }
  private render(){
    const work=this.work,pref=work?.preference;
    const previously=pref?.agent??pref?.unavailable;
    const focusedRadio=this.root.ownerDocument.activeElement===this.radio(this.source);
    if(!this.touched&&previously)this.source=generationSource(previously);
    const api=this.source==='api',busy=!!work&&this.pending.has(work.id);
    this.radio('api').checked=api;this.radio('hermes').checked=!api;
    this.radio('api').disabled=busy;this.radio('hermes').disabled=busy;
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
    const available=work?.agents.filter(agent=>generationSource(agent)==='hermes'&&this.modelIdentity(agent)===agent.identity)??[];
    const targets=this.optionsFor(provider);
    const agentSelect=this.select('agent'),providerSelect=this.select('provider'),modelSelect=this.select('model');
    agentSelect.replaceChildren(this.option('','选择 Hermes Agent 或模型'),...available.map(agent=>{
      const duplicate=available.some(item=>item!==agent&&item.name===agent.name);
      return this.option(agent.identity,duplicate?generationTarget(agent):agent.name);
    }));
    providerSelect.replaceChildren(this.option('','选择 API 服务商'),...providers.map(item=>this.option(item.id,item.name)));
    modelSelect.replaceChildren(this.option('','选择模型'),...targets.map(({model,agent})=>
      this.option(model.identity,model.model+(agent?'':'（当前不可用）'),!agent)));
    agentSelect.value=!api&&choice?this.modelIdentity(choice):'';providerSelect.value=this.providerId;modelSelect.value=api&&choice?this.modelIdentity(choice):'';
    const canChoose=!!work&&!work.loading&&work.catalogReady&&!busy;
    agentSelect.disabled=api||!canChoose||!available.length;
    providerSelect.disabled=!api||!work||busy||!providers.length;
    modelSelect.disabled=!api||!canChoose||!targets.some(item=>item.agent);
    const effortSelect=this.select('effort'),levels=choice?work?.reasoning?.filter(r=>r.modelIdentity===this.modelIdentity(choice))??[]:[];
    const labels:Record<string,string>={low:'低 · 更快',medium:'中 · 均衡',high:'高 · 更深入',xhigh:'极高 · 更久'};
    effortSelect.replaceChildren(this.option('','模型默认'),...levels.map(r=>this.option(r.effort,labels[r.effort]??r.effort)));
    effortSelect.value=work?.reasoning?.find(r=>r.identity===choice?.identity)?.effort??'';
    effortSelect.disabled=!canChoose||!choice||!levels.length;
    this.field('effort-hint').textContent=!choice?'选择模型后可查看思考力度。':levels.length?
      '更高力度可能增加等待。按所选档位请求，是否生效取决于服务和模型支持；请求被拒绝时不会自动换档重试。':
      '当前连接未提供可调力度，沿用服务默认。可刷新目录或更新配套 Bridge。';
    this.manage().disabled=busy;
    this.button('save').disabled=!canChoose||!work?.preference||!this.options.models?.setPreferredAgent||!choice||
      !this.touched||!!this.unconfirmed.get(work.id)||!!pref?.agent&&sameReviewChoice(pref.agent,choice);
    this.field('current').textContent=work?this.currentLabel(work):'';
    const destination=this.field('destination');
    destination.textContent=choice?'生成时将导图所选范围的原文，或题卡所用的原文及选用的阅读笔记，发送至 '+
      modelLabel(choice)+(api&&provider?'（'+provider.baseUrl+'）':'')+'。':'';
    const sourceState=work?.sources?.[this.source],issue=work?.catalogIssue;
    const connectionIssue=!api&&work?readingConnectionIssue(work,work.preference?.unavailable):undefined;
    const blockedHermes=!!work&&!api&&!busy&&!work.loading&&!available.length&&(!issue||issue.source==='hermes');
    this.field('hermes-actions').hidden=!blockedHermes;
    if(!blockedHermes&&!this.field('help').hidden)this.hideHelp();
    this.button('connection').disabled=busy;
    const status=this.field('status');
    if(busy)status.textContent='正在保存模型选择…';
    else if(work&&this.unconfirmed.has(work.id))status.textContent='保存结果尚未确认，请刷新核对。';
    else if(work?.message)status.textContent=work.message;
    else if(work?.loading)status.textContent='正在读取模型…';
    else if(issue&&(!issue.source||issue.source===this.source))status.textContent=issue.message;
    else if(api&&this.editor.state!=='ready')status.textContent=this.editor.availabilityMessage;
    else if(connectionIssue)status.textContent=connectionIssue.message;
    else if(sourceState&&sourceState!=='ready')status.textContent=sourceIssueMessage(this.source,sourceState);
    else if(api&&!providers.length)status.textContent=sourceIssueMessage('api','unconfigured');
    else if(!work)status.textContent='选择工作区后，可为导图和题卡设置模型。';
    else if(!work.catalogReady)status.textContent=issue?.source?sourceIssueMessage(this.source,'unknown'):'未能读取阅读模型目录。请核对连接后刷新。';
    else if(!api&&!available.length)status.textContent=sourceIssueMessage('hermes',sourceState?'empty':'unknown');
    else if(api&&provider&&!targets.some(target=>target.agent))status.textContent='此服务商的模型在当前工作区暂不可用。请核对模型标识后刷新。';
    else if(!work.preference)status.textContent='未能核实本工作区当前的模型选择。请刷新后再保存。';
    else if(!choice)status.textContent=api?(provider?'请选择模型，再点「使用此模型」。':'请选择 API 服务商和模型，再点「使用此模型」。'):'请选择一个 Agent 或模型，再点「使用此模型」。';
    else status.textContent='';
  }
  private async save(){
    const work=this.work,service=this.options.models,choice=this.verified(this.draft);
    if(!work||!service?.setPreferredAgent||!choice||!this.home()||this.button('save').disabled||this.pending.has(work.id))return;
    const isCurrent=()=>this.current(work)&&this.home();
    const write=Promise.resolve().then(()=>{
      if(!isCurrent())throw Error('工作区已变化');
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
    void this.editor.reload();
  }
  private closeProviders(){
    this.editor.hide();this.field('home').hidden=false;this.field('title').textContent='阅读模型';
    this.render();this.manage().focus();
    if(this.refreshAfterEditing){this.refreshAfterEditing=false;void this.editor.reload();}
  }
  private openConnection(button:HTMLElement){
    if(!this.options.openConnectionSettings||!this.home()||this.connection)return;
    const ticket=this.connection={};this.root.hidden=true;this.editor.suspend();
    const back=()=>{
      if(this.disposed||this.connection!==ticket)return;
      this.connection=undefined;this.root.hidden=false;button.focus();
      if(this.work)void this.load(this.work);else void this.list();
      void this.editor.reload();
    };
    try{this.options.openConnectionSettings(button,back);}
    catch{back();if(this.active())this.field('work-status').textContent='未能打开连接设置。';}
  }
  focus(){
    if(!this.active())return;
    if(this.field('home').hidden){this.root.querySelector<HTMLElement>('[data-reader-provider-back]')!.focus();return;}
    if(!this.options.workId)this.select('work').focus();
    else if(this.work)this.radio(this.source).focus();
    else this.button('close').focus();
  }
  dispose(restoreFocus=true){
    if(this.disposed)return;
    this.disposed=true;this.connection=undefined;this.root.ownerDocument.removeEventListener('keydown',this.bodyKey,true);
    this.editor.suspend();this.root.remove();this.work=undefined;
    if(restoreFocus&&this.options.source.isConnected)this.options.source.focus();
    this.options.onClose?.();
  }
}

export {READER_GENERATION_SETTINGS_CSS} from './generation-settings-styles.ts';
