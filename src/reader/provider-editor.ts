import {bridgeSettingsPath} from '../work/destinations.ts';
import {
  BridgeError, canonicalProviderBase, type ReaderApiProtocol, type ReaderApiProvider, type ReaderApiProviderChange,
  type ReaderApiProviders, type ReaderDiscoveredModels, type ReaderModelsQuery,
} from '../bridge.ts';
import {generationReadIssue,sourceIssueMessage} from './generation-catalog-status.ts';
import {providerAccessIssue} from './model-api-settings-session.ts';
import {ProviderModelPicker,providerModelLimit} from './provider-model-picker.ts';
import {codexPreset,customPreset,providerGroups,providerPresets,type ProviderPreset} from './provider-presets.ts';

import {CodexConnection,type SubscriptionPort} from '../model-chat/subscription.ts';

export interface ReaderModelProvidersPort extends SubscriptionPort {
  readonly codexManaged?:boolean;
  read():Promise<ReaderApiProviders>;
  save(change:ReaderApiProviderChange):Promise<ReaderApiProviders>;
  discover?(query:ReaderModelsQuery,signal?:AbortSignal):Promise<ReaderDiscoveredModels>;
  codex?(signal:AbortSignal):Promise<string[]>;
}

function codexReadIssue(error:unknown):string{
  if(error instanceof BridgeError){
    switch(error.code){
      case 'chat_codex_login':return '请在「阅读模型 → Codex」中用 ChatGPT 登录。';
      case 'chat_codex_unavailable':return '未找到已有登录。请在「阅读模型 → Codex」中用 ChatGPT 登录。';
      case 'chat_codex_unsupported':return '当前版本不兼容。请在「阅读模型 → Codex」中用 ChatGPT 登录。';
      case 'chat_codex_timeout':return '读取 Codex 模型超时，请稍后重试。';
      case 'model_chat_unsupported':return '请更新本机 Bridge 后再读取 Codex 模型。';
      case 'reader_api_conflict':return '服务商设置已变化，请重新打开服务商。';
      case 'auth_failed':case 'reader_api_pairing_changed':case 'reader_bridge_unpaired':
        return '请在「'+bridgeSettingsPath+'」中核对本机配对，再重新打开服务商。';
    }
  }
  return '未能读取本机 Codex 模型，请核对登录和连接后重试。';
}

const fields = `
  <div class="reader-provider-toolbar">
    <button type="button" data-reader-provider-back>返回模型选择</button>
    <button type="button" data-reader-provider-reload>重新读取</button>
  </div>
  <div data-reader-provider-list>
    <ul class="reader-provider-list" data-reader-provider-entries></ul>
    <button type="button" data-reader-provider-add>添加服务商</button>
  </div>
  <form data-reader-provider-form hidden novalidate>
    <div class="reader-provider-directory" data-reader-provider-directory>
      <label>查找服务商<input type="search" data-reader-provider-search placeholder="搜索名称、地区或套餐" autocomplete="off"></label>
      <label data-reader-provider-preset-label>服务商预设<select data-reader-provider-preset></select></label>
      <p role="status" data-reader-provider-search-status></p>
      <div class="reader-provider-search-actions" data-reader-provider-search-actions hidden>
        <button type="button" data-reader-provider-clear-search>清除搜索</button>
        <button type="button" data-reader-provider-use-custom hidden>使用自定义服务</button>
      </div>
    </div>
    <div class="reader-generation-help" data-reader-provider-codex hidden>
      <p data-reader-provider-codex-help></p>
      <div data-reader-provider-subscription hidden></div>
      <details><summary>在哪里使用？</summary>
        <p>在「阅读模型 → Codex」选择模型，供导读、导图和题卡使用。</p>
        <p>在「模型对话 → 新建对话 → 本机账户」选择 Codex。</p>
        <p>「任务 → AI 与提醒」支持 AI 写入和每日提醒的 Codex 简报。</p>
      </details>
      <p class="reader-provider-model-list" data-reader-provider-codex-status role="status"></p>
    </div>
    <fieldset class="reader-provider-draft" data-reader-provider-draft aria-label="连接及模型">
    <p class="reader-provider-guide"><span data-reader-provider-preset-help></span>
      <a data-reader-provider-doc hidden target="_blank" rel="noopener noreferrer" tabindex="0">官方接入文档 ↗</a></p>
    <label>服务商名称<input type="text" maxlength="128" data-reader-provider-name autocomplete="off" placeholder="我的本地模型"></label>
    <label>额度来源<select data-reader-provider-billing>
      <option value="">待核对 · API 可能单独计费</option><option value="plan">订阅计划 · 含已部署的 GPU</option>
      <option value="metered">按量计费</option><option value="local">本地运行</option></select></label>
    <label>接口协议<select data-reader-provider-protocol>
      <option value="openai-chat">OpenAI Chat Completions</option><option value="openai-responses">OpenAI Responses</option>
      <option value="anthropic-messages">Anthropic Messages</option></select></label>
    <label>API 基础地址<input type="url" maxlength="2048" data-reader-provider-url autocomplete="off" spellcheck="false" placeholder="https://api.example.com/v1"></label>
    <label><span data-reader-provider-key-label>API 密钥</span><input type="password" maxlength="4096" data-reader-provider-key autocomplete="new-password" spellcheck="false"></label>
    <p data-reader-provider-key-hint></p>
    <div class="reader-provider-model-picker">
      <button type="button" data-reader-provider-discover>检查连接并读取模型</button>
      <p data-reader-provider-discovery-status role="status"></p>
      <fieldset data-reader-provider-choices hidden>
        <legend>选择用于文本对话的模型</legend>
        <label hidden data-reader-provider-model-filter-label>筛选模型<input type="search" data-reader-provider-model-filter autocomplete="off" spellcheck="false"></label>
        <div class="reader-provider-model-list" data-reader-provider-choice-list></div>
        <p role="status" data-reader-provider-filter-status></p>
      </fieldset>
    </div>
    <label>模型标识（每行一个，最多 32 个）<textarea rows="3" data-reader-provider-models spellcheck="false" placeholder="服务商公布的模型标识"></textarea></label>
    </fieldset>
    <div class="reader-generation-actions"><button type="button" data-reader-provider-cancel>取消</button>
      <button type="button" class="reader-generation-primary" data-reader-provider-codex-action hidden>读取本机 Codex 模型</button>
      <button type="submit" class="reader-generation-primary" data-reader-provider-save>保存服务商</button></div>
  </form>
  <div data-reader-provider-removal hidden>
    <p data-reader-provider-remove-question></p>
    <div class="reader-generation-actions"><button type="button" data-reader-provider-cancel-remove>取消</button>
      <button type="button" data-reader-provider-confirm-remove>确认移除</button></div>
  </div>
  <p role="status" tabindex="-1" data-reader-provider-status></p>`;

export class ReaderProviderEditor {
  snapshot?:ReaderApiProviders;
  state:'loading'|'ready'|'unavailable'|'unsupported'='loading';
  get availabilityMessage(){
    return this.message || (this.state==='loading'?'正在读取服务商…':'未能读取服务商。请核对本机连接后重新读取。');
  }
  private ticket=0;
  private writing=false;
  private reread=false;
  private previousRevision?:number;
  private editing?:ReaderApiProvider|'new';
  private removing?:ReaderApiProvider;
  private message='';
  private preset=customPreset;
  private codexRead?:AbortController;
  private readonly subscription:CodexConnection;
  private readonly picker:ProviderModelPicker;

  constructor(private readonly root:HTMLElement, private readonly port:ReaderModelProvidersPort|undefined,
    private readonly active:()=>boolean, private readonly updated:()=>void,
    private readonly catalogChanged:()=>void, private readonly back:()=>void, private readonly useCodex?:()=>void,codexActionLabel='在模型对话中使用') {
    root.innerHTML=fields;
    this.field('codex-help').textContent=codexPreset.help;
    const codexAction=this.button('codex-action');
    this.subscription=new CodexConnection(this.field('subscription'),port,()=>{
      this.catalogChanged();void this.openCodex();
    },busy=>{codexAction.disabled=busy;},true);
    if(useCodex)codexAction.textContent=codexActionLabel;
    else if(port?.codexSubscription){
      codexAction.classList.remove('reader-generation-primary');
      codexAction.textContent='检查已有登录';
    }
    codexAction.onclick=()=>void this.openCodex();
    this.picker=new ProviderModelPicker(root,port,()=>this.discoveryQuery(),()=>this.canEdit(),error=>{
      const issue=providerAccessIssue(error);
      if(!issue)return false;
      const focus=this.field('form').contains(this.root.ownerDocument.activeElement);
      this.snapshot=undefined;this.state='unavailable';this.message=issue;
      this.resetForm();this.renderList();this.updated();
      if(focus&&this.visible())this.button('reload').focus();
      return true;
    });
    this.button('add').onclick=()=>this.edit('new');
    this.button('reload').onclick=()=>void this.reload();
    this.button('back').onclick=()=>this.back();
    this.button('cancel').onclick=()=>this.cancel();
    this.button('cancel-remove').onclick=()=>this.cancel();
    this.button('confirm-remove').onclick=()=>{
      if(this.removing && this.snapshot)void this.write({action:'remove',expectedRevision:this.snapshot.revision,id:this.removing.id});
    };
    this.field<HTMLFormElement>('form').onsubmit=event=>{
      event.preventDefault();
      if(!this.canEdit()||!this.snapshot)return;
      try{void this.write(this.proposal());}
      catch(error){this.status((error as Error).message);}
    };
    const search=this.input('search'),select=this.field<HTMLSelectElement>('preset');
    search.oninput=()=>this.renderPresets();
    search.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();if(!select.disabled)select.focus();}};
    this.button('clear-search').onclick=()=>{
      search.value='';this.renderPresets();search.focus();
    };
    this.button('use-custom').onclick=()=>{
      if(this.editing!=='new'||this.button('use-custom').hidden)return;
      this.choosePreset(customPreset);this.input('name').focus();
    };
    const changeDestination=()=>{
      this.picker.reset();
      this.input('key').value='';
      this.field<HTMLSelectElement>('billing').value='';
      if(this.editing==='new'&&this.preset!==customPreset){
        this.input('search').value='';this.describePreset(customPreset);this.renderPresets();
      }
      this.keyHint();this.status('');
    };
    this.input('url').oninput=()=>{
      if(this.preset!==customPreset||this.editing!=='new')changeDestination();
      else{this.picker.reset();this.input('key').value='';this.keyHint();this.status('');}
    };
    this.field<HTMLSelectElement>('protocol').onchange=changeDestination;
    this.input('key').oninput=()=>this.picker.reset();
    select.onchange=()=>{
      const selected=providerPresets.find(p=>p.id===select.value);
      if(this.editing!=='new'||!this.visible()||this.writing||!selected)return;
      this.choosePreset(selected);
    };
    this.field('form').oninput=()=>this.status('');
  }

  private field<T extends HTMLElement=HTMLElement>(name:string):T {return this.root.querySelector<T>('[data-reader-provider-'+name+']')!;}
  private button(name:string){return this.field<HTMLButtonElement>(name);}
  private input(name:string){return this.field<HTMLInputElement>(name);}
  private models(){return this.field<HTMLTextAreaElement>('models');}
  private visible(){return this.active()&&!this.root.hidden;}
  private canEdit(){return !!this.editing&&this.preset!==codexPreset&&this.visible()&&!this.writing&&!this.field<HTMLFieldSetElement>('draft').disabled;}
  private resetCodex(){
    this.subscription.hide();
    this.codexRead?.abort();this.codexRead=undefined;
    const button=this.button('codex-action');
    button.removeAttribute('aria-busy');button.removeAttribute('aria-disabled');
    this.field('codex-status').textContent='';
  }
  private async openCodex(){
    const available=()=>this.visible()&&this.editing==='new'&&this.preset===codexPreset&&!this.field('codex').hidden;
    if(!available()||this.codexRead)return;
    if(this.useCodex){this.useCodex();return;}
    const status=this.field('codex-status'),button=this.button('codex-action');
    if(!this.port?.codex){status.textContent='当前连接无法读取 Codex 模型，请在模型对话中查看。';return;}
    this.subscription.hide();
    const request=this.codexRead=new AbortController();
    button.setAttribute('aria-busy','true');button.setAttribute('aria-disabled','true');
    status.textContent='正在读取本机 Codex 模型…';
    try{
      const models=await this.port.codex(request.signal);
      if(this.codexRead!==request||!available())return;
      if(!Array.isArray(models)||models.length>512||!models.every(name=>typeof name==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(name)))throw Error();
      if(this.port.codexManaged)this.subscription.show(true);
      else if(!models.length)this.subscription.show();
      status.textContent=models.length?'已连接 · '+[...new Set(models)].join('、'):'没有可用的 Codex 文本模型，请检查 ChatGPT 账号的订阅。';
    }catch(error){
      if(this.codexRead===request&&available()){
        if(this.port.codexSubscription&&error instanceof BridgeError&&
            ['chat_codex_login','chat_codex_unsupported','chat_codex_unavailable'].includes(error.code??'')){
          this.subscription.show(this.port.codexManaged);
          status.textContent=this.port.codexManaged?'当前登录已失效，请退出后重新登录。':
            error.code==='chat_codex_login'?'还没登录。点「用 ChatGPT 登录」即可。':'未找到已有登录。点「用 ChatGPT 登录」即可。';
        }else status.textContent=codexReadIssue(error);
      }
    }finally{
      if(this.codexRead===request){
        this.codexRead=undefined;
        button.removeAttribute('aria-busy');button.removeAttribute('aria-disabled');
      }
    }
  }
  private status(message:string){this.field('status').textContent=message;}
  private protocol(){return this.field<HTMLSelectElement>('protocol').value as ReaderApiProtocol;}
  private choosePreset(preset:ProviderPreset){
    if(preset!==this.preset)this.fillPreset(preset);
    this.input('search').value='';this.renderPresets();this.keyHint();this.status('');
  }
  private renderPresets(){
    const doc=this.root.ownerDocument,select=this.field<HTMLSelectElement>('preset');
    const term=this.input('search').value.trim().normalize('NFKC').toLowerCase();
    const matches=providerPresets.filter(p=>[p.label,p.id,p.keywords,p.group].join(' ').normalize('NFKC').toLowerCase().includes(term));
    select.replaceChildren();
    const other=!matches.includes(this.preset);
    if(other){
      const prompt=doc.createElement('option');prompt.value='';prompt.textContent=matches.length?'请选择匹配的服务商':'无匹配服务商';
      prompt.disabled=true;
      select.append(prompt);
    }
    for(const group of providerGroups){
      const entries=matches.filter(p=>p.group===group);
      if(!entries.length)continue;
      const opts=doc.createElement('optgroup');opts.label=group;
      for(const entry of entries){
        const option=doc.createElement('option');option.value=entry.id;option.textContent=entry.label;opts.append(option);
      }
      select.append(opts);
    }
    select.value=other?'':this.preset.id;
    select.disabled=!matches.length;
    if(term&&matches.length)select.size=Math.min(8,Math.max(2,matches.length+select.childElementCount));
    else select.removeAttribute('size');
    const draft=this.field<HTMLFieldSetElement>('draft'),codex=this.preset===codexPreset;
    const showCodex=codex&&!other;
    if(!showCodex&&!this.field('codex').hidden)this.resetCodex();
    if(showCodex&&this.field('codex').hidden&&!this.useCodex)this.subscription.show(this.port?.codexManaged);
    this.field('codex').hidden=this.button('codex-action').hidden=!showCodex;
    this.button('cancel').textContent=codex?'返回':'取消';
    if(other&&!draft.disabled)this.picker.reset();
    draft.disabled=draft.hidden=other||codex;
    this.button('save').disabled=this.button('save').hidden=other||codex;
    this.field('search-actions').hidden=!term;
    this.button('clear-search').textContent=other?'返回「'+this.preset.label+'」'+(codex?'':'草稿'):'清除搜索';
    this.button('use-custom').hidden=!!matches.length||this.preset===customPreset;
    this.field('search-status').textContent=term?(matches.length?'找到 '+matches.length+' 个预设。':'没有匹配的预设。'):'';
  }
  private describePreset(preset:ProviderPreset){
    this.preset=preset;
    this.field('key-label').textContent=preset.keyLabel??'API 密钥';
    this.field('preset-help').textContent=preset.help;
    const link=this.field<HTMLAnchorElement>('doc');
    if(preset.doc)link.href=preset.doc;else link.removeAttribute('href');
    link.hidden=!preset.doc;
    this.models().placeholder=preset.example?'例如 '+preset.example:'服务商公布的文本模型标识';
  }
  private fillPreset(preset:ProviderPreset){
    this.picker.reset();
    this.input('key').value='';this.input('url').value=preset.baseUrl;
    this.input('name').value=preset.name??preset.label;this.models().value=preset.model??'';
    this.field<HTMLSelectElement>('protocol').value=preset.protocol??'openai-chat';
    this.field<HTMLSelectElement>('billing').value=preset.group==='订阅套餐'?'plan':preset.group==='本地运行'?'local':preset.group==='云端 API'?'metered':'';
    this.describePreset(preset);
  }
  private resetForm(){
    this.input('search').value='';this.fillPreset(customPreset);this.renderPresets();this.field('directory').hidden=true;
    this.field('key-hint').textContent='';this.field('remove-question').textContent='';
    this.editing=undefined;this.removing=undefined;
    this.field('form').hidden=true;this.field('removal').hidden=true;this.field('list').hidden=false;
    this.button('reload').hidden=false;
  }
  private rowButton(id:string,name:'edit'|'remove'){
    return [...this.field('entries').children].find(row=>(row as HTMLElement).dataset.providerId===id)
      ?.querySelector<HTMLButtonElement>('[data-reader-provider-'+name+']');
  }
  private renderList(){
    const doc=this.root.ownerDocument,entries=this.field('entries');
    entries.replaceChildren();
    for(const provider of this.snapshot?.providers??[]){
      const row=doc.createElement('li');row.dataset.readerProviderEntry='';row.dataset.providerId=provider.id;
      row.innerHTML=`<div class="reader-provider-info"><strong></strong><p></p><p></p></div>
        <div class="reader-provider-row-actions"><button type="button" data-reader-provider-edit>编辑</button>
          <button type="button" data-reader-provider-remove>移除</button></div>`;
      row.querySelector('strong')!.textContent=provider.name;
      const [url,models]=row.querySelectorAll('p');url.textContent=(provider.billing==='plan'?'订阅计划':provider.billing==='metered'?'按量计费':provider.billing==='local'?'本地运行':'API 连接')+' · '+provider.baseUrl;
      models.textContent=provider.models.map(item=>item.model).join('、');
      const [edit,remove]=row.querySelectorAll('button');
      edit.setAttribute('aria-label','编辑 '+provider.name);remove.setAttribute('aria-label','移除 '+provider.name);
      edit.onclick=()=>this.edit(provider);remove.onclick=()=>this.confirmRemoval(provider);
      entries.append(row);
    }
    this.button('add').disabled=!this.snapshot || this.snapshot.providers.length>=16 || this.writing;
    this.button('reload').disabled=!this.port || this.writing;
    this.status(this.message || (this.snapshot?.providers.length===0?'尚未添加 API 服务商。':''));
  }
  startPlan(label?:string){
    if(!this.visible()||this.writing||this.editing||this.removing)return;
    this.edit('new',!label);
    if(!this.editing)return;
    if(!label){this.choosePreset(codexPreset);void this.openCodex();return;}
    this.input('name').value=label;
    this.field<HTMLSelectElement>('billing').value='plan';
    this.input('url').focus();
  }
  get busy(){return this.writing;}
  open(){
    this.root.hidden=false;this.resetForm();this.renderList();
    (this.button('add').disabled?this.button('back'):this.button('add')).focus();
  }
  hide(){this.resetForm();this.root.hidden=true;}
  suspend(){
    ++this.ticket;this.reread=false;this.snapshot=undefined;this.previousRevision=undefined;this.state='unavailable';
    this.message='';this.resetForm();this.renderList();
  }
  async reload(){
    const ticket=++this.ticket;this.resetForm();this.snapshot=undefined;
    this.state=this.port?'loading':'unavailable';this.message=this.port?'正在读取服务商…':'请先连接本机 Bridge，再配置 API 服务商。';
    this.renderList();this.updated();
    if(!this.active()||!this.port)return;
    if(this.writing){this.reread=true;return;}
    try{
      const snapshot=await this.port.read();
      if(ticket!==this.ticket || !this.active())return;
      const changed=this.previousRevision!==undefined && this.previousRevision!==snapshot.revision;
      this.previousRevision=snapshot.revision;this.snapshot=snapshot;this.state='ready';this.message='';
      this.renderList();this.updated();if(changed)this.catalogChanged();
    }catch(error){
      if(ticket!==this.ticket || !this.active())return;
      this.state=error instanceof BridgeError&&error.code==='reader_api_unsupported'?'unsupported':'unavailable';
      this.message=providerAccessIssue(error)??generationReadIssue(error,'未能读取 API 服务商。请核对本机 Bridge 后重新读取。').message;
      this.renderList();this.updated();
    }
  }
  private edit(provider:ReaderApiProvider|'new',checkingSubscription=false){
    if(!this.visible() || !this.snapshot || this.writing)return;
    if(provider!=='new'&&!this.snapshot.providers.includes(provider))return;
    if(provider==='new'&&!checkingSubscription&&this.snapshot.providers.length>=16)return;
    this.resetForm();this.editing=provider;this.field('list').hidden=true;this.field('form').hidden=false;this.button('reload').hidden=true;
    this.field('directory').hidden=provider!=='new';
    if(provider!=='new'){
      this.field<HTMLSelectElement>('billing').value=provider.billing??'';
      this.input('name').value=provider.name;this.input('url').value=provider.baseUrl;
      this.field<HTMLSelectElement>('protocol').value=provider.protocol??'openai-chat';
      this.models().value=provider.models.map(item=>item.model).join('\n');
    }
    this.keyHint();this.status('');this.input('name').focus({preventScroll:provider==='new'});
  }
  private savedBinding(baseUrl:string){
    const old=this.editing&&this.editing!=='new'?this.editing:undefined;
    return old&&old.baseUrl===baseUrl&&(old.protocol??'openai-chat')===this.protocol()?old:undefined;
  }
  private baseUrl(){
    const raw=this.input('url').value.trim(),existing=this.editing==='new'?undefined:this.editing;
    const base=canonicalProviderBase(raw,{protocol:this.protocol(),existing});
    if(base)return base;
    if(/\/(?:chat\/completions|responses|messages|models)\/?$/i.test(raw))throw Error('请填写 API 基础地址，移除末尾的接口名称。');
    if(/^http:\/\//i.test(raw))throw Error('请填写完整的本机 HTTP 基础地址，例如 http://127.0.0.1:8000/v1。云服务需使用 HTTPS。');
    throw Error('请填写完整的 API 基础地址，例如 https://api.example.com/v1。');
  }
  private keyHint(){
    let stored=false;
    try{stored=!!this.savedBinding(this.baseUrl())?.keyPresent;}catch{/* Incomplete address. */}
    this.field('key-hint').textContent=stored?'留空可使用此地址及协议已保存的密钥。':'密钥保存在本机 Bridge。本机免密 HTTP 服务可留空。';
  }
  private confirmRemoval(provider:ReaderApiProvider){
    if(!this.visible()||this.writing||!this.snapshot?.providers.includes(provider))return;
    this.resetForm();this.removing=provider;this.field('list').hidden=true;this.field('removal').hidden=false;this.button('reload').hidden=true;
    this.field('remove-question').textContent='移除「'+provider.name+'」？使用它的项目需要重新选择模型。';
    this.status('');this.button('cancel-remove').focus();
  }
  cancel(){
    const id=this.removing?.id || (this.editing && this.editing!=='new'?this.editing.id:undefined);
    const action=this.removing?'remove':'edit';
    this.resetForm();this.renderList();(id?this.rowButton(id,action):this.button('add'))?.focus();
  }
  escape(){if(!this.writing&&(this.editing||this.removing))this.cancel();else this.back();}

  private credentials(baseUrl:string):{apiKey?:string}{
    const value=this.input('key').value;
    if(value && (value.length>4096 || /[^\x21-\x7e]/.test(value)))throw Error('请核对 API 密钥，避免空格或换行。');
    if(value && (this.input('url').value.includes(value)||new URL(baseUrl).host.includes(value.toLowerCase())))throw Error('请仅在 API 密钥栏填写密钥。');
    if(!value&&this.savedBinding(baseUrl)?.keyPresent)return {};
    if(!value&&!baseUrl.startsWith('http://'))throw Error('请为此 HTTPS 地址填写 API 密钥。');
    return {apiKey:value};
  }
  private discoveryQuery():ReaderModelsQuery{
    const baseUrl=this.baseUrl(),credentials=this.credentials(baseUrl);
    const saved=credentials.apiKey===undefined?this.savedBinding(baseUrl):undefined;
    return {expectedRevision:this.snapshot!.revision,baseUrl,protocol:this.protocol(),...(saved?{id:saved.id}:{}),...credentials};
  }
  private proposal():ReaderApiProviderChange {
    const snapshot=this.snapshot!,old=this.editing!=='new'?this.editing:undefined;
    const name=this.input('name').value.trim(),baseUrl=this.baseUrl();
    const normalized=(text:string)=>text.normalize('NFKC').toLowerCase();
    if(!old&&snapshot.providers.length>=16)throw Error('最多保存 16 个服务商。');
    if(!name || name.length>128 || /[\p{Cc}\p{Cs}\p{Cf}\p{Zl}\p{Zp}]/u.test(name))throw Error('请填写有效的服务商名称。');
    if(snapshot.providers.some(item=>item.id!==old?.id&&normalized(item.name)===normalized(name)))throw Error('此服务商名称已被使用，请换一个名称。');
    const models=this.picker.selected();
    if(!models.length || models.length>providerModelLimit)throw Error('请填写 1 至 32 个模型标识，每行一个。');
    if(models.some(model=>model.length>128 || /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(model)))throw Error('请核对模型标识，每个最多 128 个字符。');
    if(new Set(models).size!==models.length)throw Error('模型标识重复，请每个模型只填写一次。');
    const credentials=this.credentials(baseUrl),protocol=this.protocol();
    if(credentials.apiKey&&[name,...models].some(field=>field.includes(credentials.apiKey!)))throw Error('请仅在 API 密钥栏填写密钥。');
    const includeProtocol=protocol!=='openai-chat'||old?.protocol!==undefined;
    const billing=this.field<HTMLSelectElement>('billing').value;
    return {action:'save',expectedRevision:snapshot.revision,...(billing==='plan'||billing==='local'||billing==='metered'?{billing}:{}),...(old?{id:old.id}:{}),name,baseUrl,models,...(includeProtocol?{protocol}:{}),...credentials};
  }
  private async write(input:ReaderApiProviderChange){
    if(!this.visible()||this.writing||!this.port||!this.snapshot)return;
    const previous=this.snapshot;
    let correctDraft=false;
    this.writing=true;const ticket=++this.ticket;
    // Discard the key and the discovered directory immediately. Keep non-secret
    // fields hidden until we know whether validation rejected this exact draft.
    this.picker.reset();this.input('key').value='';
    this.field('form').hidden=true;this.field('removal').hidden=true;
    this.snapshot=undefined;this.state='loading';this.message='正在保存服务商…';this.renderList();this.updated();
    const status=this.field('status');status.focus();
    try{
      const snapshot=await this.port.save(input);
      if(ticket!==this.ticket || !this.active())return;
      this.previousRevision=snapshot.revision;this.snapshot=snapshot;this.state='ready';
      this.message=input.action==='remove'?'已移除服务商。':'已保存服务商。';
      this.catalogChanged();
    }catch(error){
      if(ticket!==this.ticket || !this.active())return;
      const issue=providerAccessIssue(error);
      if(!issue&&error instanceof BridgeError&&error.status===400){
        this.snapshot=previous;this.state='ready';
        correctDraft=input.action==='save'&&!!this.editing&&this.visible();
        this.message=correctDraft?'未保存。请核对名称、地址、模型标识和密钥。'+(input.action==='save'&&input.apiKey?'新输入的密钥已清空。':''):
          '未保存。请重新读取服务商后再试。';
      }else{
        this.state=error instanceof BridgeError&&error.code==='reader_api_unsupported'?'unsupported':'unavailable';
        this.message=issue??(this.state==='unsupported'?sourceIssueMessage('api','unsupported'):'保存结果尚未确认，请重新读取服务商后核对。');
      }
    }finally{
      this.writing=false;
      if(this.active()&&this.reread){this.reread=false;void this.reload();}
      else if(ticket===this.ticket && this.active()){
        if(correctDraft)this.field('form').hidden=false;
        else this.resetForm();
        this.renderList();this.updated();
        if(correctDraft)this.message='';
        if(this.visible()&&this.root.ownerDocument.activeElement===status){
          if(correctDraft)status.scrollIntoView?.({block:'nearest'});
          else (this.state==='ready'&&!this.button('add').disabled?this.button('add'):this.button('reload')).focus();
        }
      }
    }
  }
}
