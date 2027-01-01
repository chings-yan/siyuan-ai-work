import {bridgeSettingsPath,pairActionLabel} from '../work/destinations.ts';
import {bindActionMenu} from '../work/action-menu.ts';
import {modelRefreshIcon,modelRefreshState} from './refresh.ts';
import {EffortField,effortLabel,type ReasoningOptions,type ReadEffort} from './effort.ts';
import type {Preference} from './preferences.ts';
import {setChoices,type Choice} from '../select-options.ts';
import {MessageRenderer, escapeMessage, markdownMarkup} from '../message-renderer.ts';
import {CodexConnection,type SubscriptionPort} from './subscription.ts';
import {BridgeError} from '../bridge.ts';
import {connectionHint} from '../connection-hint.ts';
import {markPluginRoot} from '../plugin-identity.ts';
import {ModelPicker,chatDisplay,chatMenu} from './model-picker.ts';
import type {ModelChatCatalog,ModelChatMountContext, ModelChatTarget} from './contracts.ts';
import type {ModelChatService} from './service.ts';
import {pdfQuestionEvidence,pdfQuestionCitationSource,renderPdfQuestionAnswer,type ReaderPdfQuestionEvidence} from '../reader/pdf-question.ts';

export interface ModelChatPanelOptions extends Partial<Omit<ModelChatMountContext,'scope'>> {
  element:HTMLElement;
  scope:ModelChatMountContext['scope'];
  defaultTarget?:()=>Preference|undefined;
  service:SubscriptionPort & {reasoning?:ReadEffort} & Pick<ModelChatService,'store'|'catalog'|'send'|'stop'|'busy'|'subscribe'|'changed'>;
  manageProviders?:(opener:HTMLElement,useCodex:()=>void)=>void|Promise<void>;
  openConnectionSettings?:(opener:HTMLElement)=>void;
  pluginName?:string;
}

type ConnectionAction=false|'pair'|'check';
type CatalogKind='api'|'codex';
type PickerRoute=CatalogKind|'accounts';
const method:Record<ModelChatTarget['kind'],string>={
  api:'标准 API · 服务商凭据', codex:'本机 Codex · ChatGPT 登录',openclaw:'本机 OpenClaw · 网关授权',
};
const methodHint:Record<ModelChatTarget['kind'],string>={
  api:'问题及所选资料将发送至这个服务商的 API 地址。',
  codex:'用 ChatGPT 登录，模型和额度由你的订阅决定。',
  openclaw:'本轮内容交给本机 OpenClaw。这个外部 Agent 的模型、套餐和工具由其宿主管理。',
};
function provider(target:ModelChatTarget) {
  if(target.kind!=='codex')return target.label;
  const suffix=' · '+target.model;
  return target.label.endsWith(suffix)?target.label.slice(0,-suffix.length)||target.label:target.label;
}
function setText(node:HTMLElement,value:string){if(node.textContent!==value)node.textContent=value;}

const layout=`<header class="mc-toolbar">
  <select data-mc-chat aria-label="会话列表"></select>
  <button type="button" data-mc-new aria-expanded="false">新建对话</button>
  <details data-mc-menu><summary>管理对话</summary><div class="mc-menu">
    <button type="button" data-mc-archived>已归档</button><button type="button" data-mc-archive>归档此对话</button>
    <button type="button" data-mc-restore hidden>恢复此对话</button><button type="button" data-mc-delete>从本地删除</button>
  </div></details></header>
  <section class="mc-confirm" data-mc-confirm hidden aria-label="确认删除本地对话"><p data-mc-question></p>
    <div class="mc-actions"><button type="button" data-mc-cancel-delete>取消</button><button type="button" data-mc-confirm-delete>确认删除</button></div></section>
  <section class="mc-picker" data-mc-picker aria-label="新对话的服务商与模型">
    <div data-mc-choice></div>
    <div hidden><div class="mc-routes" role="group" aria-label="接入方式">
      <button type="button" data-mc-api aria-pressed="true">已配置服务商</button>
      <button type="button" data-mc-accounts aria-pressed="false">本机账户</button>
    </div>
    <div class="mc-account-logins" data-mc-local-logins hidden>
      <button type="button" data-mc-codex aria-pressed="false">Codex · ChatGPT 订阅</button>
    </div>

    <div class="mc-fields" data-mc-fields><label>服务商<select data-mc-provider></select></label><label data-mc-auth-field>认证方式<select data-mc-auth></select></label>
      <label>模型或 Agent<select data-mc-model></select></label></div></div>
    <div class="mc-note" data-mc-subscription hidden></div><div data-mc-effort hidden></div>
    <p class="mc-note" data-mc-method-hint></p><p class="mc-notice" data-mc-catalog-status role="status"></p>
    <details class="mc-plans" data-mc-plans><summary>我的订阅如何接入？</summary>
      <p>MiniMax M Plan 可在「管理服务商」中用套餐专用密钥添加。GLM Coding Plan 和阿里云编程套餐可在套餐允许的交互场景使用已获授权的本机 OpenClaw。使用 ChatGPT 登录的 Codex 在「订阅计划」中选择。</p></details>
    <div class="mc-actions"><button type="button" data-mc-manage>管理服务商</button><button type="button" data-mc-refresh></button>
      <button type="button" data-mc-create class="mc-primary" disabled>开始对话</button><button type="button" data-mc-cancel-picker hidden>返回对话</button></div>
  </section>
  <details class="mc-binding" data-mc-binding><summary data-mc-source></summary><p data-mc-pinned-hint></p>
    <div class="mc-current-controls"><div data-mc-current-level hidden></div>
      <button type="button" data-mc-read-level>读取思考强度</button></div><button type="button" data-mc-save-level hidden>应用到本会话</button></details>
  <div class="mc-log" data-mc-log role="log" aria-label="聊天记录" aria-live="polite" aria-relevant="additions" tabindex="0"></div>
  <p class="mc-notice" data-mc-status role="status"></p>
  <div class="mc-actions mc-recovery"><button type="button" data-mc-connection hidden>检查连接</button><button type="button" data-mc-reread hidden>重新读取</button><button type="button" data-mc-recover hidden>继续编辑草稿</button>
    <button type="button" data-mc-save-draft hidden>用当前输入覆盖已存草稿</button><button type="button" data-mc-load-draft hidden>载入已存草稿</button>
    <button type="button" data-mc-discard-draft hidden>放弃当前输入并切换</button></div>
  <form class="mc-composer" data-mc-compose>
    <label class="mc-share">本轮资料<select data-mc-share></select></label>
    <textarea data-mc-input aria-label="聊天消息" placeholder="输入问题或继续追问…" rows="2" maxlength="12000"></textarea>
    <div class="mc-actions"><button type="button" data-mc-stop hidden>停止</button><button type="submit" data-mc-send class="mc-primary" disabled>发送</button></div>
  </form>`;

type Snapshot=Awaited<ReturnType<ModelChatPanelOptions['service']['store']['read']>>;
type Chat=Snapshot['chats'][number];
type LogItem={id:string;role:'user'|'assistant';content:string;author:string;canAdopt:boolean;sources?:{title:string}[];pdfSources?:ReaderPdfQuestionEvidence[];pdfSourceDocumentId?:string};
type Editor={id:string;saved:string;value:string;dirty:boolean;error:string;saving?:Promise<void>};

function message(item:LogItem,doc:Document){
  const assistant=item.role==='assistant';
  let body=assistant?markdownMarkup(item.content,doc):'<div class="mc-plain">'+escapeMessage(item.content)+'</div>';
  if(assistant&&item.pdfSources?.length){const pdf=doc.createElement('div');pdf.className='mc-plain';renderPdfQuestionAnswer(pdf,item.content,item.pdfSources,async()=>{},()=>{},item.pdfSourceDocumentId??'unavailable');body=pdf.outerHTML;}
  if(!assistant&&item.pdfSources?.length){const source=item.pdfSources.at(-1)!;body+='<p class="mc-sources">'+escapeMessage(source.title)+' · PDF 物理页 '+source.fromPage+'–'+source.toPage+'</p>';}
  const sources=item.sources?.length?'<p class="mc-sources">查阅资料 · '+item.sources.map(s=>escapeMessage(s.title)).join('、')+'</p>':'';
  const actions=assistant?'<div class="mc-actions"><button type="button" data-copy-reply>复制回复</button>'+
    (item.canAdopt?'<button type="button" data-mc-adopt="'+escapeMessage(item.id)+'" aria-haspopup="dialog">存入笔记</button>':'')+'</div>':'';
  return '<article class="mc-turn mc-'+item.role+'"><strong>'+escapeMessage(item.author)+'</strong>'+body+sources+actions+'</article>';
}

export class ModelChatPanel {
  private readonly root:HTMLElement;
  private readonly fields=new Map<string,HTMLElement>();
  private readonly knownCatalog=new Map<CatalogKind,{choices:ModelChatTarget[];notice:string;checkConnection:ConnectionAction;billing?:ModelChatCatalog['billing']}>();
  private wasVisible=false;
  private viewVersion=0;
  private mounted=false;
  private disposed=false;
  private route:PickerRoute='api';
  private catalog:ModelChatTarget[]=[];
  private readonly effort:EffortField;
  private readonly modelPicker:ModelPicker;
  private billing?:ModelChatCatalog['billing'];
  private readonly pinnedEffort:EffortField;
  private levels?:Record<string,ReasoningOptions>;
  private levelRead?:AbortController;
  private levelFor?:string;
  private levelChoice?:string;
  private preferred?:Preference;
  private applyDefault=false;
  private renderedTarget?:ModelChatTarget;
  private picked:Partial<Record<PickerRoute,ModelChatTarget>>={};
  private catalogNotice='';
  private checkConnection:ConnectionAction=false;
  private resumed?:{id:string;question:string};
  private probe?:AbortController;
  private catalogRead=false;
  private snapshot?:Snapshot;
  private readTicket=0;
  private readIssue='';
  private orphanDraft=false;
  private mode:'active'|'archived'='active';
  private selected='';
  private picker=false;
  private readonly subscription:CodexConnection;
  private actionBusy=false;
  private deleting='';
  private error='';
  private editor?:Editor;
  private draftEpoch=0;
  private timer?:ReturnType<typeof setTimeout>;
  private share:string;
  private renderer:MessageRenderer<LogItem>;
  private unsubscribe?:()=>void;
  private readonly releaseMenu:()=>void;
  private readonly submitting=new Set<string>();

  constructor(private readonly options:ModelChatPanelOptions) {
    this.root=options.element;
    const owner=this.root.closest<HTMLElement>('[data-hermes-plugin]')?.dataset.hermesPlugin;
    if(owner&&!options.pluginName)this.root.dataset.hermesPlugin=owner;else markPluginRoot(this.root,options.pluginName);
    this.root.dataset.modelChat='';this.root.classList.add('model-chat-panel');this.root.innerHTML=layout;
    this.releaseMenu=bindActionMenu(this.field<HTMLDetailsElement>('menu'));
    modelRefreshIcon(this.button('refresh'),'刷新模型目录');
    this.subscription=new CodexConnection(this.field('subscription'),options.service,()=>{
      if(this.live()&&this.route==='codex')void this.readCatalog();
    },busy=>{this.button('refresh').disabled=busy;});
    const reader=options.service.reasoning?.bind(options.service);
    this.effort=new EffortField(this.field('effort'),reader,()=>this.controls());
    this.modelPicker=new ModelPicker(this.field('choice'),'新对话模型',(signal,show)=>chatMenu(signal,show,
      (kind,s)=>this.options.service.catalog(kind,s),(target,directory)=>{
        if(!this.live()||!this.picker||this.actionBusy)return;
        this.probe?.abort();this.probe=undefined;this.subscription.hide();
        this.route=target.kind==='codex'?'codex':'api';
        this.billing=directory.billing;this.levels=directory.reasoning;
        this.catalogRead=true;this.catalog=directory.choices;this.catalogNotice=directory.notice||'';this.checkConnection=false;
        this.knownCatalog.set(this.route,{choices:this.catalog,notice:this.catalogNotice,billing:this.billing,checkConnection:false});
        this.picked[this.route]=target;this.renderCatalog(true);
      }),options.manageProviders?()=>void this.manage():undefined);
    this.pinnedEffort=new EffortField(this.field('current-level'),undefined,()=>this.controls());
    this.button('read-level').onclick=()=>void this.readLevel();
    this.button('save-level').onclick=()=>void this.saveLevel();
    this.share=options.initialShare??'none';
    this.renderer=new MessageRenderer(this.field('log'),message);
    this.updateShares();
    this.button('api').onclick=()=>void this.switchRoute('api');
    this.button('accounts').onclick=()=>{if(this.route==='api')void this.switchRoute('accounts');};
    this.button('codex').onclick=()=>{if(this.route!=='api')void this.switchRoute('codex');};
    this.button('refresh').onclick=()=>void this.refresh(true);
    this.button('manage').hidden=!options.manageProviders;
    this.button('manage').onclick=()=>void this.manage();
    this.select('provider').onchange=()=>{this.picked[this.route]=this.catalog.find(t=>provider(t)===this.select('provider').value);this.renderCatalog(true);};
    this.select('auth').onchange=()=>{this.picked[this.route]=this.catalog.find(t=>provider(t)===this.select('provider').value&&t.kind===this.select('auth').value);this.renderCatalog(true);};
    this.select('model').onchange=()=>{this.picked[this.route]=this.catalog.find(t=>t.identity===this.select('model').value);this.renderCatalog(true);};
    this.select('chat').onchange=()=>void this.selectChat(this.select('chat').value);
    this.button('new').onclick=()=>void this.showPicker();
    this.button('cancel-picker').onclick=()=>{this.viewVersion++;this.picker=false;this.render();this.button('new').focus();};
    this.button('create').onclick=()=>void this.create();
    this.button('archived').onclick=()=>void this.toggleArchive();
    this.button('archive').onclick=()=>void this.changeLifecycle('archive');
    this.button('restore').onclick=()=>void this.changeLifecycle('restore');
    this.button('delete').onclick=()=>this.confirmDeletion();
    this.button('cancel-delete').onclick=()=>{this.deleting='';this.render();this.field('menu').querySelector('summary')?.focus();};
    this.button('confirm-delete').onclick=()=>void this.changeLifecycle('delete');
    this.button('recover').onclick=()=>void this.recover();
    this.button('connection').onclick=()=>this.options.openConnectionSettings?.(this.button('connection'));
    this.button('reread').onclick=()=>{
      if(this.readIssue){void this.read();return;}
      const chat=this.selectedChat();if(chat)this.route=chat.target.kind==='codex'?'codex':'api';
      void this.refresh(true);
    };
    this.button('save-draft').onclick=()=>void this.resolveDraft(true);
    this.button('load-draft').onclick=()=>void this.resolveDraft(false);
    this.button('discard-draft').onclick=()=>{
      if(!this.orphanDraft||!this.editor)return;
      this.editor.dirty=false;this.editor.error='';this.orphanDraft=false;clearTimeout(this.timer);
      void this.read();
    };
    this.select('share').onchange=()=>{this.viewVersion++;this.share=this.select('share').value;this.controls();};
    this.input().oninput=()=>this.edit();
    this.input().onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.isComposing){e.preventDefault();void this.send();}};
    this.field<HTMLFormElement>('compose').onsubmit=e=>{e.preventDefault();void this.send();};
    this.button('stop').onclick=()=>{if(this.selected)this.options.service.stop(this.options.scope,this.selected);};
    this.field('log').onclick=e=>{
      const citation=(e.target as Element).closest?.<HTMLButtonElement>('[data-reader-pdf-answer-page]');
      if(citation){const id=citation.closest<HTMLElement>('[data-message-id]')?.dataset.messageId;if(id)void this.openPdfPage(id,Number(citation.dataset.readerPdfAnswerPage));return;}
      const button=(e.target as Element).closest?.('[data-mc-adopt]');
      const id=button?.closest<HTMLElement>('[data-message-id]')?.dataset.messageId;
      if(id)void this.adopt(id);
    };
    this.controls();
  }
  private field<T extends HTMLElement=HTMLElement>(name:string):T {
    let node=this.fields.get(name);
    if(!node){node=this.root.querySelector<HTMLElement>('[data-mc-'+name+']')!;this.fields.set(name,node);}
    return node as T;
  }
  private select(name:string){return this.field<HTMLSelectElement>(name);}
  private button(name:string){return this.field<HTMLButtonElement>(name);}
  private input(){return this.field<HTMLTextAreaElement>('input');}
  private selectedChat(){return this.snapshot?.chats.find(c=>c.id===this.selected&&c.lifecycle===this.mode);}
  private live(){return this.mounted&&!this.disposed&&this.root.isConnected&&(this.options.current?.()??true);}
  async open(){
    if(this.mounted||this.disposed)return;
    this.mounted=true;
    this.unsubscribe=this.options.service.subscribe(()=>{if(this.live())void this.read();});
    this.wasVisible=this.live();
    if(this.wasVisible){
      this.prepareDefaults();
      if(this.route==='codex'){
        await this.read();
        if(this.live()&&this.picker)await this.readCatalog();
      }else await this.refresh();
    }
  }
  visibilityChanged(){
    const visible=this.live();if(visible===this.wasVisible)return;
    this.wasVisible=visible;this.viewVersion++;this.readTicket++;
    if(!visible){
      this.modelPicker.close(false);this.closeMenu();this.subscription.hide();this.probe?.abort();this.probe=undefined;this.cancelLevel();this.effort.cancel();return;
    }
    if(this.route==='api'){void this.refresh();return;}
    this.catalog=[];this.catalogRead=false;this.knownCatalog.delete('codex');
    this.catalogNotice=this.route==='codex'?'请刷新目录，核对本机 Codex 登录和模型。':'';this.renderCatalog();
    void this.read();
  }
  /** The common provider editor refreshes all mounted panels. Only a local Codex action may probe its CLI. */
  async refresh(explicitCatalog=false){
    if(!this.live())return;
    await Promise.all([this.read(),this.route==='api'||explicitCatalog?this.readCatalog():Promise.resolve()]);
  }
  private async read(){
    const ticket=++this.readTicket,draftEpoch=this.draftEpoch;
    try{
      const snapshot=await this.options.service.store.read(this.options.scope);
      if(ticket!==this.readTicket||!this.live())return;
      const chats=snapshot.chats.filter(c=>c.lifecycle===this.mode);
      if(this.editor?.id===this.selected&&this.editor.dirty&&!chats.some(chat=>chat.id===this.selected)){
        clearTimeout(this.timer);this.orphanDraft=true;
        this.readIssue='这段对话已在别处归档或删除。请先复制未保存的输入，再切换对话。';
        this.controls();return;
      }
      this.orphanDraft=false;this.snapshot=snapshot;this.readIssue='';
      if(!chats.some(c=>c.id===this.selected)){
        this.selected=chats.find(c=>c.id===snapshot.activeChatId)?.id??chats[0]?.id??'';
        this.deleting='';
      }
      if(!chats.length&&this.mode==='active')this.picker=true;
      this.render(draftEpoch===this.draftEpoch);
    }catch(error){
      if(ticket!==this.readTicket||!this.live())return;
      this.readIssue=this.message(error,'无法读取本地聊天记录，请重新读取。');this.render(false);
    }
  }
  private message(error:unknown,fallback:string){
    if(error instanceof Error&&error.name==='AbortError')return '已停止本轮请求。';
    if(error instanceof Error&&error.name==='TimeoutError')return '等待回复超时。';
    const hint=connectionHint(error);
    if(hint)return hint;
    if(error instanceof BridgeError)return error.message;
    // Native validation messages are short, localized guidance. Transport or storage diagnostics can contain credentials.
    if(error instanceof Error&&/\p{Script=Han}/u.test(error.message)&&error.message.length<=240&&
       !/[\p{Cc}\p{Cf}]|[!-~]{18,}|bearer|api[ _-]?key|token[= :]/iu.test(error.message))return error.message;
    return fallback;
  }
  private render(syncDraft=true){
    const chat=this.selectedChat(),showPicker=this.picker&&this.mode==='active',chats=this.snapshot?.chats??[];
    const visible=chats.filter(c=>c.lifecycle===this.mode);
    setChoices(this.select('chat'),visible.map(c=>({value:c.id,label:c.title+' · '+c.target.model+(c.lifecycle==='archived'?' · 已归档':'')})),this.selected,this.mode==='archived'?'暂无已归档对话':'暂无模型对话');
    if(this.editor?.id!==chat?.id){
      if(this.editor){this.share=this.options.initialShare??'none';this.updateShares();}
      this.editor=chat?{id:chat.id,saved:chat.draft,value:chat.draft,dirty:false,error:''}:undefined;
      this.input().value=chat?.draft??'';
    }else if(chat&&this.editor&&syncDraft&&!this.editor.dirty&&!this.editor.saving&&this.input().value!==chat.draft){
      this.input().value=chat.draft;this.editor.saved=chat.draft;this.editor.value=chat.draft;
    }
    this.field('picker').hidden=!showPicker;
    if(!showPicker){this.modelPicker.close(false);this.subscription.hide();}
    this.button('new').setAttribute('aria-expanded',String(showPicker));
    this.button('cancel-picker').hidden=!chat;
    this.field('confirm').hidden=!this.deleting||this.deleting!==chat?.id;
    this.field('log').hidden=showPicker;
    this.field('compose').hidden=showPicker||!chat;
    this.field('binding').hidden=showPicker||!chat;
    setText(this.field('pinned-hint'),chat?methodHint[chat.target.kind]+' 更换模型请新建对话。':'');
    const strength=chat?.target.reasoningEffort;
    if(this.levelFor&&(this.levelFor!==chat?.id||this.levelChoice!==strength||showPicker||chat.lifecycle!=='active'))this.cancelLevel();
    this.button('read-level').hidden=!chat||chat.target.kind==='openclaw'||chat.lifecycle!=='active'||!this.options.service.reasoning;
    setText(this.button('archived'),this.mode==='archived'?'返回当前对话':'已归档（'+chats.filter(c=>c.lifecycle==='archived').length+'）');
    this.button('archive').hidden=chat?.lifecycle!=='active';this.button('restore').hidden=chat?.lifecycle!=='archived';
    this.button('delete').hidden=!chat;
    const source=this.options.sourceDocumentId?.();
    const pdfSources:ReaderPdfQuestionEvidence[]=[];
    const items:LogItem[]=chat?.messages.map(m=>{
      if(m.pdf)pdfSources.push(pdfQuestionEvidence(m.pdf));
      const shared=m.role==='user'?(m.pdf?[pdfQuestionEvidence(m.pdf)]:[]):pdfSources;
      return {
      id:m.id,role:m.role,content:m.content,author:m.role==='assistant'?chat.target.model:'你',
      canAdopt:chat.lifecycle==='active'&&!!this.options.adopt&&m.role==='assistant'&&!!source&&source===m.sourceDocumentId,...(m.sources?{sources:m.sources}:{}),
      ...(shared.length?{pdfSources:[...shared],...(this.options.openPdfPage&&source?{pdfSourceDocumentId:source}:{})}:{}),
    };})??[];
    if(chat?.pending)items.push({id:chat.pending.id+'-user',role:'user',content:chat.pending.question,author:'你',canAdopt:false});
    const empty=chat?'从第一条消息开始。':this.mode==='archived'?'还没有已归档的对话。':'';
    this.renderer.render(chat?.id??this.mode,items,'<p class="mc-empty">'+empty+'</p>');
    this.renderCatalog();this.controls();
  }
  private controls(){
    const chat=this.selectedChat(),busy=!!chat&&this.options.service.busy(this.options.scope,chat.id);
    const running=!!chat&&(busy||this.submitting.has(chat.id));
    const active=!!chat&&chat.lifecycle==='active'&&!this.picker&&!this.deleting;
    const locked=!active||running||!!chat?.pending||this.actionBusy||!!this.readIssue;
    this.input().disabled=!chat;this.input().readOnly=locked;
    const unavailable=this.share!=='none'&&!this.shareAvailable(this.share);
    const pinnedMissing=this.missing(chat);
    const record=chat&&this.knownCatalog.get(chat.target.kind==='codex'?'codex':'api');
    const strength=chat?.target.reasoningEffort;
    const billing=chat&&!pinnedMissing&&chat.target.kind==='api'?record?.billing?.[chat.target.identity]:undefined;
    const origin=chat&&(billing?chatDisplay(chat.target,billing).origin:provider(chat.target));
    setText(this.field('source'),chat?'当前会话 · '+origin+' · '+method[chat.target.kind]+' · '+chat.target.model+(strength?' · 思考强度 '+effortLabel(strength):''):'');
    const checkConnection=this.picker?this.checkConnection:record?.checkConnection;
    setText(this.button('connection'),checkConnection==='pair'?pairActionLabel:'检查连接');
    this.button('connection').hidden=!checkConnection||!this.options.openConnectionSettings;
    const retry=active&&!running&&!chat?.pending&&this.resumed?.id===chat?.id&&this.resumed?.question===this.input().value;
    setText(this.button('send'),retry?'重新发送':'发送');
    this.select('share').disabled=locked;
    this.button('send').disabled=locked||unavailable||pinnedMissing||!this.input().value.trim();
    this.button('send').hidden=running;this.button('stop').hidden=!running;this.button('stop').disabled=!busy;
    this.select('chat').disabled=this.actionBusy||!!this.deleting||!this.select('chat').value;
    this.button('new').disabled=this.actionBusy||!!this.deleting||!this.snapshot||!!this.readIssue;
    this.button('archived').disabled=this.actionBusy||!!this.deleting||!this.snapshot||!!this.readIssue;
    for(const key of ['archive','restore','delete'])this.button(key).disabled=!chat||!!chat.pending||running||this.actionBusy||!!this.readIssue;
    modelRefreshState(this.button('read-level'),!!this.levelRead,locked);
    this.button('save-level').disabled=!!this.levelRead||locked||!this.pinnedEffort.ready||this.pinnedEffort.value===(chat?.target.reasoningEffort??'');
    this.button('create').disabled=!this.effort.ready||!!this.probe||!this.catalog.some(t=>t.identity===this.picked[this.route]?.identity)||this.actionBusy||!this.snapshot||!!this.readIssue;
    this.button('recover').hidden=!active||!chat?.pending||running;this.button('recover').disabled=this.actionBusy||!!this.readIssue;
    this.button('reread').hidden=!this.readIssue&&(!pinnedMissing||this.picker);
    this.button('save-draft').hidden=!this.editor?.error;this.button('save-draft').disabled=this.actionBusy;
    this.button('load-draft').hidden=!this.editor?.error||this.orphanDraft;this.button('load-draft').disabled=this.actionBusy;
    if(this.orphanDraft)this.button('save-draft').hidden=true;
    this.button('discard-draft').hidden=!this.orphanDraft;
    this.button('confirm-delete').disabled=this.actionBusy;
    let status='';
    if(active&&running)status='正在等候回复…';
    else if(active&&chat?.pending)status={sending:'上次发送结果未确认。',unknown:'上次提问可能已送达，但回复未确认。',cancelled:'已停止等待，回复未确认。',failed:'上次提问未完成。'}[chat.pending.state]+'草稿已保留，不会自动重发。';
    else if(unavailable&&active)status='所选资料当前不可用，请重新选择本轮资料。';
    else if(pinnedMissing&&!this.picker&&chat)status=record?.notice||'原对话的模型已移除或身份已更改。请核对原服务商，或新建对话。';
    else if(retry)status='上次回复未确认，重新发送可能重复消耗额度。';
    const result=this.error&&chat?.pending?this.error+' '+status:this.error||status;
    setText(this.field('status'),this.readIssue||this.editor?.error||result);
  }
  private missing(chat?:Chat){
    if(!chat)return false;
    const record=this.knownCatalog.get(chat.target.kind==='codex'?'codex':'api');
    return !!record&&!record.choices.some(t=>t.identity===chat.target.identity);
  }
  private shareAvailable(id:string){
    const share=this.options.shares?.find(s=>s.id===id);
    return !!share&&!!this.options.prepare&&(share.available?.()??true);
  }
  updateShares(){
    const choices:Choice[]=[{value:'none',label:'仅问题和聊天历史'}];
    for(const item of this.options.shares??[]){
      if(item.id!=='none')choices.push({value:item.id,label:item.label,disabled:!this.shareAvailable(item.id)});
    }
    if(!choices.some(c=>c.value===this.share))this.share='none';
    setChoices(this.select('share'),choices,this.share,'仅问题和聊天历史');
    this.controls();
  }
  selectShare(id:string):boolean{
    if(!this.live())return false;
    this.updateShares();if(id!=='none'&&!this.shareAvailable(id))return false;
    if(id!==this.share)this.viewVersion++;
    this.share=id;this.select('share').value=id;this.controls();
    if(!this.input().disabled&&!this.input().readOnly)this.input().focus();return true;
  }
  private edit(){
    const editor=this.editor;
    if(!editor||this.input().readOnly)return;
    editor.value=this.input().value;editor.dirty=editor.value!==editor.saved||!!editor.saving;
    this.draftEpoch++;clearTimeout(this.timer);
    this.timer=setTimeout(()=>void this.flushDraft().catch(()=>{}),220);this.controls();
  }
  async flushDraft():Promise<void>{
    clearTimeout(this.timer);
    const editor=this.editor;
    if(!editor||!editor.dirty)return;
    if(editor.saving)return editor.saving;
    const save=async()=>{
      while(editor.dirty){
        const value=editor.value;
        await this.options.service.store.setDraft(this.options.scope,editor.id,value,editor.saved);
        editor.saved=value;editor.dirty=value!==editor.value;editor.error='';this.draftEpoch++;
      }
    };
    editor.saving=save().catch(error=>{editor.error=this.message(error,'未能保存草稿。输入已保留。');throw error;}).finally(()=>{
      editor.saving=undefined;if(this.live())this.controls();
    });
    return editor.saving;
  }
  private async resolveDraft(keepInput:boolean){
    const editor=this.editor;if(!editor?.error||this.actionBusy)return;
    const epoch=this.draftEpoch;
    await this.action(async()=>{
      const state=await this.options.service.store.read(this.options.scope),saved=state.chats.find(c=>c.id===editor.id);
      if(!this.live()||this.editor!==editor||!saved||epoch!==this.draftEpoch)return;
      editor.saved=saved.draft;
      if(keepInput){await this.flushDraft();return;}
      clearTimeout(this.timer);editor.value=saved.draft;editor.dirty=false;editor.error='';this.draftEpoch++;
      this.input().value=saved.draft;this.controls();
    });
    if(this.live()&&this.editor===editor)this.input().focus();
  }

  private cancelLevel(){
    this.levelRead?.abort();this.levelRead=undefined;this.levelFor=undefined;
    const read=this.button('read-level');
    read.classList.remove('sac-model-refresh');
    read.removeAttribute('title');read.removeAttribute('aria-label');
    read.textContent='读取思考强度';
    this.pinnedEffort.set();this.button('save-level').hidden=true;
  }
  private async readLevel(){
    const chat=this.selectedChat();
    if(!chat||!this.options.service.reasoning||this.button('read-level').disabled)return;
    this.cancelLevel();this.levelFor=chat.id;this.levelChoice=chat.target.reasoningEffort;
    const op=this.levelRead=new AbortController();
    this.button('read-level').textContent='正在读取…';this.controls();
    try{
      const options=await this.options.service.reasoning(chat.target,op.signal);
      if(this.levelRead!==op||!this.live())return;
      this.pinnedEffort.set(chat.target,options,chat.target.reasoningEffort);
      this.button('save-level').hidden=!options?.efforts.length&&!chat.target.reasoningEffort;
      modelRefreshIcon(this.button('read-level'),'刷新思考强度');
    }catch{
      if(this.levelRead===op)this.button('read-level').textContent='读取失败，重试';
    }finally{if(this.levelRead===op){this.levelRead=undefined;this.controls();}}
  }
  private async saveLevel(){
    const chat=this.selectedChat(),next=this.pinnedEffort.value;
    if(!chat||this.levelFor!==chat.id||this.button('save-level').disabled)return;
    await this.action(async()=>{
      await this.flushDraft();
      if(!this.live()||this.selectedChat()?.id!==chat.id||this.levelFor!==chat.id)return;
      await this.options.service.store.setEffort(this.options.scope,chat.id,chat.target,next);
    },true);
  }
  preferencesChanged(){
    if(!this.live()||!this.picker)return;
    this.picked={};this.route='api';this.prepareDefaults();void this.readCatalog();
  }
  private prepareDefaults(){
    const preferred=this.options.defaultTarget?.();
    this.preferred=preferred;this.applyDefault=!!preferred&&preferred.kind!=='hermes';
    if(this.applyDefault){this.route=preferred?.kind==='codex'?'codex':'api';delete this.picked[this.route];this.catalogRead=false;}
    else if(preferred?.kind==='hermes'){this.route='api';this.picked={};this.catalogRead=false;}
  }
  private async switchRoute(kind:PickerRoute){
    if(!this.live()||this.route===kind&&(this.probe||this.catalogRead))return;
    this.applyDefault=false;this.route=kind;await this.readCatalog();
  }
  private async readCatalog(){
    this.subscription.hide();
    this.checkConnection=false;
    this.modelPicker.close(false);this.billing=undefined;this.levels=undefined;this.renderedTarget=undefined;this.effort.cancel();
    this.probe?.abort();this.probe=undefined;
    const kind=this.route;
    if(kind==='accounts'){
      this.catalog=[];this.catalogRead=false;this.catalogNotice='';this.renderCatalog();return;
    }
    const probe=new AbortController();this.probe=probe;
    this.catalog=[];this.catalogRead=false;this.catalogNotice=kind==='codex'?'正在核对本机 Codex 登录和模型…':'正在读取已保存的服务商…';this.renderCatalog();
    try {
      const result=await this.options.service.catalog(kind,probe.signal);
      if(!this.live()||this.probe!==probe)return;
      this.billing=result.billing;this.levels=result.reasoning;
      this.catalogRead=true;this.catalog=result.choices.filter(t=>(t.kind==='codex')===(kind==='codex'));
      if(kind==='codex'&&!this.applyDefault&&!this.catalog.length&&this.picker&&this.options.service.codexSubscription&&
         ['chat_codex_unavailable','chat_codex_login','chat_codex_unsupported'].includes(result.issue??'')){
        this.subscription.show(result.managed);this.catalogNotice=result.managed?'登录已失效，请退出后重新登录。':'';
      }else this.catalogNotice=result.notice||(!this.catalog.length?(kind==='codex'?'本机 Codex 尚未列出可用模型。请在本机登录后刷新。':
        this.options.manageProviders?'展开模型列表可选择其他来源或添加连接。':'还没有可选模型。请在「设置 → 模型与连接」添加连接。'):'');
    } catch(error) {
      if(!this.live()||this.probe!==probe)return;
      const hint=connectionHint(error);
      const actionable=!!hint&&!(error instanceof BridgeError&&
        (error.status===429||error.code==='auth_failed'&&!error.message.includes('配对')));
      this.checkConnection=actionable&&(error instanceof BridgeError&&error.code==='bridge_pairing_required'?'pair':'check');
      this.catalogRead=true;
      this.catalogNotice=(hint??this.message(error,'暂时无法读取模型，请稍后刷新。'))+
        (this.checkConnection&&!this.options.openConnectionSettings?'请打开「'+bridgeSettingsPath+'」。':'');
    } finally {
      if(this.probe===probe){
        this.probe=undefined;
        if(this.live()){this.knownCatalog.set(kind,{choices:this.catalog,notice:this.catalogNotice,billing:this.billing,checkConnection:this.checkConnection});this.renderCatalog();}
      }
    }
  }
  private renderCatalog(explicit=false){
    this.button('api').setAttribute('aria-pressed',String(this.route==='api'));
    this.button('accounts').setAttribute('aria-pressed',String(this.route!=='api'));
    this.button('codex').setAttribute('aria-pressed',String(this.route==='codex'));
    this.field('local-logins').hidden=this.route==='api';
    this.field('fields').hidden=this.catalog.length===0;
    if(explicit)this.applyDefault=false;
    const preferred=this.preferred;
    const applying=this.applyDefault&&preferred&&preferred.kind!=='hermes';
    const saved=applying?preferred:this.picked[this.route];
    const target=saved?this.catalog.find(t=>t.identity===saved.identity):this.catalog[0];
    const visible=target??this.picked[this.route];
    this.modelPicker.set(visible?{...chatDisplay(visible,this.billing?.[visible.identity]),unavailable:!target&&!this.probe}:
      saved?{key:saved.identity,name:'原模型',origin:this.route==='codex'?'ChatGPT 订阅':'API',unavailable:!this.probe}:undefined,this.actionBusy);
    if(applying&&target&&!this.probe)this.applyDefault=false;
    const remembered=preferred&&preferred.kind!=='hermes'&&preferred.identity===target?.identity?preferred.reasoningEffort:'';
    // Catalog refreshes briefly empty the list. Retain even an explicit
    // "service default" for the same identity, and leave in-flight reads alone
    // when a draft/history change only redraws the panel.
    if(target&&(applying||explicit||target!==this.renderedTarget)){
      const effort=applying||explicit?remembered:this.effort.selectionFor(target.identity)??remembered;
      this.renderedTarget=target;
      this.effort.set(target,this.levels?.[target.identity],effort,explicit);
    }
    if(target)this.picked[this.route]=target;
    else if(!this.probe&&!this.field('effort').hidden)this.effort.set();
    const name=target?provider(target):'',kind=target?.kind??(this.route==='api'?'api':'codex');
    const groups=[...new Set(this.catalog.map(provider))];
    const targets=this.catalog.filter(t=>provider(t)===name),methods=[...new Set(targets.map(t=>t.kind))];
    const models=targets.filter(t=>t.kind===kind);
    const groupChoices=groups.map(p=>({value:p,label:p}));
    if(!target&&groups.length)groupChoices.unshift({value:'',label:'重新选择服务商'});
    setChoices(this.select('provider'),groupChoices,name,'暂无服务商');
    setChoices(this.select('auth'),methods.map(m=>({value:m,label:method[m]})),target?.kind??'',method[kind]);
    setChoices(this.select('model'),models.map(t=>({value:t.identity,label:t.model})),target?.identity??'','暂无可选模型');
    this.select('provider').disabled=!groups.length;this.select('auth').disabled=methods.length<=1;this.select('model').disabled=!models.length;
    this.field('auth-field').hidden=methods.length<=1;
    setText(this.field('method-hint'),target?methodHint[kind]:'');setText(this.field('catalog-status'),this.catalogNotice||(!target&&groups.length?'先前选择的模型已变化，请重新选择服务商。':''));
    this.button('refresh').hidden=this.route==='accounts';modelRefreshState(this.button('refresh'),!!this.probe);
    this.button('manage').hidden=true;this.field('plans').hidden=!!target;this.controls();
  }
  private async action(operation:()=>Promise<void>,notify=false){
    if(!this.live()||this.actionBusy)return false;
    this.actionBusy=true;this.error='';this.controls();let ok=false;
    try{await operation();ok=true;if(notify)this.options.service.changed();}
    catch(error){if(this.live())this.error=this.message(error,'操作未完成，请重新读取对话。');}
    finally{this.actionBusy=false;if(this.live())await this.read();}
    return ok&&this.live();
  }
  private async selectChat(id:string){
    const candidate=this.snapshot?.chats.find(c=>c.id===id&&c.lifecycle===this.mode);
    if(!candidate)return;this.viewVersion++;
    await this.action(async()=>{
      await this.flushDraft();if(!this.live())return;
      if(candidate.lifecycle==='active')await this.options.service.store.select(this.options.scope,id);
      this.selected=id;this.deleting='';this.picker=false;
    },candidate.lifecycle==='active');
  }
  private async showPicker(){
    this.viewVersion++;
    if(await this.action(async()=>{await this.flushDraft();if(this.live()){this.picker=true;this.mode='active';this.deleting='';}})){
      this.prepareDefaults();
      if(this.applyDefault||this.route==='api'&&!this.catalogRead&&!this.probe)await this.readCatalog();
      if(this.live()&&this.picker){
        this.modelPicker.trigger.focus();
      }
    }
  }
  private async create(){
    const target=this.catalog.find(t=>t.identity===this.picked[this.route]?.identity);
    if(!target||this.button('create').disabled||!this.picker)return;
    const effort=this.effort.value;this.effort.cancel();
    if(await this.action(async()=>{
      await this.flushDraft();
      if(!this.live()||this.probe||!this.catalog.includes(target))return;
      const chat=await this.options.service.store.create(this.options.scope,effort?{...target,reasoningEffort:effort}:target);
      this.selected=chat.id;this.mode='active';this.picker=false;this.deleting='';
    },true))this.input().focus();
  }
  private closeMenu(){this.field<HTMLDetailsElement>('menu').open=false;}
  private async toggleArchive(){
    this.viewVersion++;this.closeMenu();
    if(await this.action(async()=>{
      await this.flushDraft();if(!this.live())return;
      this.mode=this.mode==='archived'?'active':'archived';this.picker=false;this.deleting='';this.selected='';
    }))this.select('chat').focus();
  }
  private confirmDeletion(){
    const chat=this.selectedChat();if(!chat||this.button('delete').disabled)return;
    this.closeMenu();this.deleting=chat.id;
    setText(this.field('question'),'删除「'+chat.title+'」在此处的聊天记录和草稿？此操作无法撤销。');
    this.render(false);this.button('cancel-delete').focus();
  }
  private async changeLifecycle(change:'archive'|'restore'|'delete'){
    const chat=this.selectedChat();if(!chat||chat.pending||this.options.service.busy(this.options.scope,chat.id))return;
    if(change==='delete'&&this.deleting!==chat.id)return;
    this.viewVersion++;this.closeMenu();
    if(await this.action(async()=>{
      await this.flushDraft();if(!this.live()||chat.id!==this.selected)return;
      await this.options.service.store.lifecycle(this.options.scope,chat.id,change);
      this.deleting='';this.picker=false;this.selected=change==='restore'?chat.id:'';
      if(change==='restore')this.mode='active';
    },true))this.button('new').focus();
  }
  private async recover(){
    const chat=this.selectedChat(),pending=chat?.pending;
    if(!chat||!pending||this.button('recover').hidden||this.button('recover').disabled)return;
    if(await this.action(async()=>{
      await this.options.service.store.recover(this.options.scope,chat.id,pending.id);
      // This only unlocks the local draft. It cannot cancel a request already accepted upstream.
      this.resumed=pending.state==='failed'?undefined:{id:chat.id,question:pending.question};
    },true))this.input().focus();
  }
  private async send(){
    const chat=this.selectedChat(),draft=this.input().value,share=this.share;
    if(!chat||!this.live()||this.button('send').disabled||this.submitting.has(chat.id))return;
    const source=this.options.sourceDocumentId?.(),version=this.viewVersion;
    const current=()=>this.live()&&this.viewVersion===version&&this.selected===chat.id&&this.mode==='active'&&!this.picker&&this.share===share&&
      this.options.sourceDocumentId?.()===source&&(share==='none'||this.shareAvailable(share));
    this.error='';this.submitting.add(chat.id);this.controls();
    try{
      await this.flushDraft();if(!current())return;
      const prepare=share==='none'?undefined:()=>this.options.prepare!(share,draft);
      await this.options.service.send(this.options.scope,chat.id,draft,prepare,current);
      if(this.resumed?.id===chat.id)this.resumed=undefined;
    }catch(error){if(this.live()&&this.selected===chat.id)this.error=error instanceof Error&&error.name==='AbortError'?'':this.message(error,'本轮请求未获确认，请核对状态。');}
    finally{this.submitting.delete(chat.id);if(this.live())await this.read();}
  }
  private async adopt(id:string){
    const chat=this.selectedChat(),entry=chat?.messages.find(m=>m.id===id),source=this.options.sourceDocumentId?.();
    if(!chat||chat.lifecycle!=='active'||!entry||!source||entry.role!=='assistant'||entry.sourceDocumentId!==source||!this.options.adopt)return;
    const version=this.viewVersion;
    const current=()=>this.live()&&this.viewVersion===version&&this.selected===chat.id&&!this.picker&&this.options.sourceDocumentId?.()===source;
    if(!current())return;
    try{await this.options.adopt(chat.id,id,entry.content,current);}
    catch(error){if(current()){this.error=this.message(error,'未能打开保存回答的预览。');this.controls();}}
  }
  private async openPdfPage(messageId:string,page:number){
    const chat=this.selectedChat(),open=this.options.openPdfPage,source=this.options.sourceDocumentId?.();
    if(!this.live()||!chat||!open||!Number.isSafeInteger(page)||page<1||!source)return;
    const index=chat.messages.findIndex(message=>message.id===messageId&&message.role==='assistant');
    if(index<0)return;
    const materials=chat.messages.slice(0,index).flatMap(message=>message.pdf?[pdfQuestionEvidence(message.pdf)]:[]);
    const prior=pdfQuestionCitationSource(materials,page,source);
    if(!prior)return;
    const answer=chat.messages[index],version=this.viewVersion,current=()=>this.live()&&version===this.viewVersion&&this.selected===chat.id&&
      this.options.sourceDocumentId?.()===source&&this.selectedChat()?.messages.some(message=>message.id===answer.id&&message.role==='assistant'&&message.content===answer.content)===true;
    if(!current())return;
    try{await open(pdfQuestionEvidence(prior),page,current);}
    catch(error){if(current()){this.error=this.message(error,'PDF 原件或页码无法核验，请重新打开资料。');this.controls();}}
  }
  private async manage(){
    const version=this.viewVersion;
    let used=false;
    const useCodex=()=>{
      if(used||!this.live()||version!==this.viewVersion||!this.picker)return;
      used=true;
      void (this.route==='codex'?this.readCatalog():this.switchRoute('codex'));
      this.modelPicker.trigger.focus({preventScroll:true});
    };
    try{await this.options.manageProviders?.(this.modelPicker.trigger,useCodex);}
    catch{if(this.live()){this.catalogNotice='未能打开服务商设置。请核对本机 Bridge 连接。';this.renderCatalog();}}
  }
  dispose(){
    if(this.disposed)return;this.disposed=true;this.modelPicker.dispose();this.releaseMenu();this.subscription.hide();this.levelRead?.abort();this.effort.cancel();this.probe?.abort();clearTimeout(this.timer);this.unsubscribe?.();this.renderer.dispose();
    void this.flushDraft().catch(()=>{});
  }
}
