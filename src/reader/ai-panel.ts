import {bindActionMenu} from '../work/action-menu.ts';
import {connectionHint} from '../connection-hint.ts';
import {SessionModelControls} from '../session-model-controls.ts';
import {readSessionModelSettings,updateSessionModelSettings,modelSettingsError,settingsFailure,sameModelSource} from '../session-model-settings.ts';
import {setChoices} from '../select-options.ts';
import {bridgeSettingsPath,hermesConnectionLabel,manageHermesGroupsLabel} from '../work/destinations.ts';
import {aiTaskChanged} from './ai-task-labels.ts';
import {askDecision} from '../decision.ts';
import {mountHermesBotRooms} from '../work/hermes-bot-room-panel.ts';
import type {BotRoomChoice} from '../work/hermes-bot-rooms.ts';
import {ReaderSessionDirectory,type ReaderDirectoryPosition} from './hermes-directory.ts';
import type {ReaderAiService} from './ai-service.ts';
import type {ReaderAiChat,ReaderAiState} from './ai-store.ts';
import {ReaderChatConnections} from './chat-connections.ts';
import type {ReaderExcerpt,ReaderQuestionScope} from './ai-context.ts';
import type {ModelChatMountContext,ModelChatScope} from '../model-chat/contracts.ts';
import type {ReaderChapterAnswer} from './contracts.ts';
import {renderPdfQuestionAnswer,type ReaderPdfQuestionScope,type ReaderPdfQuestionEvidence} from './pdf-question.ts';
export type ReaderNoteAnswer=ReaderChapterAnswer;
const historyPageSize=60;

export type ReaderChatMode='hermes'|'model';
interface ReaderModelPanel {
 dispose():void;
 visibilityChanged?():void;
 updateShares?():void;
 selectShare?(id:string):void;
 flushDraft?():Promise<void>;
}
export interface ReaderModelChatOptions {
 defaultChatMode?:(workId:string)=>ReaderChatMode;
 openAgentSettings?:(source:HTMLElement,workId:string)=>void;
 openModelChat?:(host:HTMLElement,context:ModelChatMountContext)=>ReaderModelPanel;
 readModelAnswer?:(scope:ModelChatScope,chatId:string,messageId:string,sourceId:string)=>Promise<{
  chatId:string;sessionId:string;messageId:string;content:string;
 }>;
}

interface QuestionPanelOptions {
 settings?:(source:HTMLElement)=>void;
 element:HTMLElement;
 mode:ReaderChatMode;
 current:()=>boolean;
 visible:()=>boolean;
 onMode:(mode:ReaderChatMode)=>void;
 onError:(error:unknown)=>void;
 hermes?:(host:HTMLElement,active:()=>boolean)=>ReaderAiPanel;
 model?:(host:HTMLElement,active:()=>boolean)=>ReaderModelPanel;
}

/** Only a deliberate model choice mounts the local chat. The native editors stay in place. */
export class ReaderQuestionPanel {
 private mode:ReaderChatMode;
 private readonly hermesHost:HTMLElement;
 private modelHost?:HTMLElement;
 private hermes?:ReaderAiPanel;
 private model?:ReaderModelPanel;
 private disposed=false;
 private changing=false;
 private generation=0;
 constructor(private readonly options:QuestionPanelOptions){
  const root=options.element;
  this.mode=options.model?options.mode:'hermes';
  if(options.model){
   root.classList.add('reader-question-panel');
   root.innerHTML=`<div class="reader-chat-modes" role="group" aria-label="阅读问答服务">
    <button type="button" class="reader-button" data-reader-chat-mode="hermes">Hermes</button>
    <button type="button" class="reader-button" data-reader-chat-mode="model" title="选择服务商与模型，在当前项目讨论这篇资料">模型对话</button>
    ${options.settings?'<button type="button" class="reader-button" data-reader-agents title="对话设置" aria-label="对话设置">⚙</button>':''}
   </div><div class="reader-chat-content" data-reader-hermes-chat></div><div class="reader-chat-content" data-reader-model-chat hidden></div>`;
   const settings=root.querySelector<HTMLButtonElement>('[data-reader-agents]');
   if(settings)settings.onclick=()=>options.settings?.(settings);
   this.hermesHost=root.querySelector('[data-reader-hermes-chat]')!;
   this.modelHost=root.querySelector('[data-reader-model-chat]')!;
   for(const button of root.querySelectorAll<HTMLButtonElement>('[data-reader-chat-mode]')){
    button.onclick=()=>void this.choose(button.dataset.readerChatMode as ReaderChatMode);
   }
  }else this.hermesHost=root;
  this.renderMode();
 }
 async revealQuestion(id:string,attemptId:string){
  await this.choose('hermes');
  if(this.disposed||this.changing||this.mode!=='hermes'||!this.hermes||!this.options.current())
   throw Error('请先打开阅读问答。');
  await this.hermes.revealQuestion(id,attemptId);
 }
 private async choose(mode:ReaderChatMode){
  if(this.disposed||this.changing||this.mode===mode||!this.options.current())return;
  this.changing=true;
  try{
   await this.flushDraft();
   if(this.disposed||!this.options.current())return;
   this.generation++;
   if(this.mode==='model'){
    this.model?.dispose();this.model=undefined;this.modelHost?.replaceChildren();
   }
   this.mode=mode;this.options.onMode(mode);
  }catch(error){this.options.onError(error);}
  finally{this.changing=false;if(!this.disposed)this.renderMode();}
 }
 private renderMode(){
  if(this.modelHost){this.hermesHost.hidden=this.mode!=='hermes';this.modelHost.hidden=this.mode!=='model';}
  for(const button of this.options.element.querySelectorAll<HTMLButtonElement>('[data-reader-chat-mode]')){
   button.setAttribute('aria-pressed',String(button.dataset.readerChatMode===this.mode));
  }
  if(this.mode==='hermes'&&!this.hermes){
   if(this.options.hermes)this.hermes=this.options.hermes(this.hermesHost,()=>this.mode==='hermes'&&!this.changing);
   else this.hermesHost.textContent='当前没有可用的 Hermes 连接，可选择模型对话。';
  }
  this.visibilityChanged();
 }
 visibilityChanged(){
  this.hermes?.visibilityChanged();
  this.model?.visibilityChanged?.();
  if(this.disposed||this.changing||this.mode!=='model'||this.model||!this.modelHost||!this.options.model||!this.options.visible()||!this.options.current())return;
  const generation=this.generation;
  const active=()=>!this.disposed&&!this.changing&&this.mode==='model'&&this.generation===generation&&this.options.visible()&&this.options.current();
  this.model=this.options.model(this.modelHost,active);
 }
 useExcerpt(excerpt:ReaderExcerpt){
  if(this.mode==='model')this.model?.selectShare?.('selection');
  else this.hermes?.useExcerpt(excerpt);
 }
 updateShares(){this.hermes?.updateShares();this.model?.updateShares?.();}
 async flushDraft(){await Promise.all([this.hermes?.flushDraft(),this.model?.flushDraft?.()]);}
 dispose(){
  if(this.disposed)return;
  this.disposed=true;
  this.model?.dispose();this.hermes?.dispose();
 }
}

export interface ReaderPdfQuestionsOptions {
 scope:()=>ReaderPdfQuestionScope|null;
 label:()=>string;
 openPage:(evidence:ReaderPdfQuestionEvidence,page:number,isCurrent?:()=>boolean)=>Promise<void>;
}
interface Options {
  memory?:import('../work/room-memory.ts').RoomMemoryScope;
  reading?:NonNullable<Parameters<typeof mountHermesBotRooms>[1]['reading']>;
  capture?:(text:string)=>void;
  sourceExcerpt?:()=>ReaderExcerpt|null;excerptChapter?:()=>string;
  workTitle?:string;pluginName?:string;pdf?:ReaderPdfQuestionsOptions;isCurrentSource?:()=>boolean;adoptAnswer?:(answer:ReaderNoteAnswer,verify:()=>Promise<void>,current:()=>boolean)=>Promise<void>;element:HTMLElement;workId:string;service:ReaderAiService;source:()=>{id:string;title:string};beforeCapture?:()=>Promise<void>;isVisible?:()=>boolean;openConnectionSettings?:(source:HTMLElement)=>void}
/** A view only: switching materials disposes this DOM, never the Work-owned remote session. */
export class ReaderAiPanel {
 private disposed=false;private generation=0;private selectedId:string|null=null;private renderedId:string|null=null;private loadedId:string|null=null;
 private unsubscribe:()=>void;private timer?:ReturnType<typeof setTimeout>;private dirty=false;private editRevision=0;private saving?:Promise<void>;private actionBusy=false;private localNotice='';private state?:ReaderAiState;
 private modelControls?:SessionModelControls;
 private modelKey?:string;
 private modelGeneration=0;
 private viewEpoch=0;
 private excerpt?:ReaderExcerpt;
 private directory?:ReaderSessionDirectory;
 private suspendedDirectory?:ReaderDirectoryPosition;
 private openingFromDirectory=false;
 private offerDirectory=true;
 private rooms?:AbortController;
 private readonly roomDrafts=new Map<string,string>();
 private readonly releaseMenu:()=>void;
 private readonly connections:ReaderChatConnections;private viewMode:'active'|'archived'='active';
 constructor(private readonly options:Options){
  const root=options.element;root.classList.add('reader-ai-panel');
  root.innerHTML=`<div class="reader-ai-core" aria-busy="true">
   <header class="reader-ai-header"><strong data-reader-ai-heading hidden>会话</strong><button type="button" class="reader-button" data-reader-ai-existing aria-expanded="false">查找会话</button><button type="button" class="reader-button" data-reader-ai-rooms title="${manageHermesGroupsLabel}" aria-label="${manageHermesGroupsLabel}">管理群聊</button><button class="reader-button" data-reader-ai-refresh title="检查 Hermes 连接">刷新连接</button></header>
   <div class="reader-ai-connect"><label><select data-reader-ai-connection aria-label="Hermes 连接"><option value="">正在读取连接…</option></select></label><button class="reader-button" data-reader-ai-new disabled>＋新会话</button></div>
   <div class="reader-ai-connection-help" hidden><div data-reader-ai-connection-status role="status" aria-live="polite"></div><button class="reader-button" data-reader-ai-settings hidden>${hermesConnectionLabel}</button></div>
   <section class="reader-ai-directory" aria-label="Hermes 已有会话" hidden></section>
   <div class="reader-ai-home">
   <div class="reader-ai-session"><select data-reader-ai-chat aria-label="当前聊天会话"><option value="">尚无会话</option></select><button class="reader-button" data-reader-ai-archived>已归档</button><details><summary>管理对话</summary><div><button data-reader-ai-archive>归档会话</button><button data-reader-ai-delete>从 Reader 删除</button></div></details></div>
   <div class="reader-ai-meta"><p class="reader-ai-binding" data-reader-ai-binding></p><button type="button" class="reader-button" data-reader-ai-restore hidden>恢复并继续</button></div><div class="reader-ai-history" data-reader-ai-history tabindex="0" aria-label="聊天消息"></div>
   <div class="reader-ai-notice" data-reader-ai-notice role="status"></div><button class="reader-button reader-ai-recover" data-reader-ai-recover hidden>刷新消息</button>
   <details class="reader-session-model" hidden><summary>当前会话模型</summary><div class="sac-model-settings"></div></details>
   <div class="reader-ai-composer"><label>本轮资料范围<select data-reader-ai-scope aria-label="本轮资料范围"><option value="document">当前资料全文</option><option value="selection">原文选区</option><option value="none">仅提问</option></select></label><p class="reader-ai-scope" data-reader-ai-source></p><textarea data-reader-ai-draft aria-label="阅读问题" placeholder="针对资料提问…" rows="3" maxlength="12000"></textarea><div class="reader-ai-send-row"><button class="reader-button" data-reader-ai-stop disabled>停止</button><button class="reader-button reader-primary" data-reader-ai-send disabled>发送</button></div></div>
   <details class="reader-ai-capabilities"><summary>可用范围</summary><p>可在「${bridgeSettingsPath}」中检查连接。可只发送原文中选定的一段。阅读问答不会取用阅读笔记。仅提问仍沿用本聊天历史。</p><p>问答可使用思源文档、导入后的 EPUB 和已准备的 PDF 页。长资料完成全文分析后，可结合整份资料提问。AI 导图与复习题卡共用项目的阅读模型。Hermes 同会话切换 Agent 的完整历史连续性尚未验证。</p></details></div></div>`;
  if(options.pdf){
   this.q<HTMLSelectElement>('[data-reader-ai-scope]').innerHTML='<option value="pdf-pages">PDF 当前分析资料</option><option value="none">仅提问</option>';
   this.q('[data-reader-ai-draft]').setAttribute('placeholder','针对已读取的 PDF 页码提问…');
   const capabilities=this.q('.reader-ai-capabilities');
   capabilities.replaceChildren();const summary=root.ownerDocument.createElement('summary');summary.textContent='可用范围';
   const detail=root.ownerDocument.createElement('p');detail.textContent='只发送已读取的物理页范围，最多 60000 字符；不代表已理解整本书。空白或扫描页没有可供问答的文字。引用可点回原 PDF。仅提问继续沿用本聊天历史；不会读取阅读笔记。';capabilities.append(summary,detail);
  }
  this.q<HTMLDetailsElement>('.reader-session-model').ontoggle=()=>this.syncModels();
  this.releaseMenu=bindActionMenu(this.q<HTMLDetailsElement>('.reader-ai-session details'));
  this.connections=new ReaderChatConnections({root,workId:options.workId,service:options.service,isVisible:options.isVisible,openConnectionSettings:options.openConnectionSettings,changed:reload=>{this.buttons();this.directory?.sync(reload);this.offerFirstView();}});
  const existing=this.q<HTMLButtonElement>('[data-reader-ai-existing]');
  existing.onclick=()=>void this.action(async()=>{await this.flushDraft();if(this.live())this.showDirectory(!this.directory);});
  const groups=this.q<HTMLButtonElement>('[data-reader-ai-rooms]');
  groups.hidden=!options.service.botRooms;
  groups.onclick=()=>void this.action(async()=>{await this.flushDraft();this.openRooms();});
  this.q<HTMLButtonElement>('[data-reader-ai-new]').onclick=()=>{const choice=this.connections.selected;if(!choice||!this.connections.canCreate)return;void this.action(async()=>{await this.flushDraft();if(this.directory)this.showDirectory(false);this.selectedId=null;this.loadedId=null;this.viewMode='active';const c=await options.service.create(options.workId,choice.id,choice);this.selectedId=c.id;},true);};
  this.q<HTMLButtonElement>('[data-reader-ai-archived]').onclick=()=>void this.action(async()=>{await this.flushDraft();this.viewMode=this.viewMode==='active'?'archived':'active';this.selectedId=null;this.loadedId=null;});
  this.q<HTMLSelectElement>('[data-reader-ai-chat]').onchange=()=>{const id=this.q<HTMLSelectElement>('[data-reader-ai-chat]').value;void this.action(async()=>{await this.flushDraft();this.selectedId=id;this.loadedId=null;if(this.state?.chats.find(c=>c.id===id)?.lifecycle==='active')await options.service.select(options.workId,id);});};
  this.q<HTMLButtonElement>('[data-reader-ai-archive]').onclick=()=>void this.changeLifecycle('archived');
  this.q<HTMLButtonElement>('[data-reader-ai-restore]').onclick=()=>void this.changeLifecycle('active');
  this.q<HTMLButtonElement>('[data-reader-ai-delete]').onclick=()=>void this.changeLifecycle('deleted-local');
  this.q<HTMLButtonElement>('[data-reader-ai-recover]').onclick=()=>void this.action(async()=>{const c=this.current();if(!c)return;
   if(!c.run&&c.bindingState!=='creating'){if(!this.historyRead?.waiting)this.readHistory(c.id);return;}
   await options.service.recover(options.workId,c.id);this.historyRead=undefined;},true);
  this.q<HTMLSelectElement>('[data-reader-ai-scope]').onchange=()=>{this.scopeLabel();this.buttons();};
  this.q<HTMLTextAreaElement>('textarea').oninput=()=>{this.dirty=true;this.editRevision++;clearTimeout(this.timer);this.timer=setTimeout(()=>void this.flushDraft().catch(e=>this.notice(e)),300);this.buttons();};
  this.q<HTMLButtonElement>('[data-reader-ai-send]').onclick=()=>void this.send();
  this.q<HTMLButtonElement>('[data-reader-ai-stop]').onclick=()=>{if(this.selectedId)void options.service.stop(options.workId,this.selectedId).catch(e=>this.notice(e));};
  this.unsubscribe=options.service.subscribe((id,streamChatId)=>{
   if(id!==options.workId||this.disposed)return;
   if(streamChatId){if(streamChatId===this.selectedId)this.schedulePartial();return;}
   void this.render().catch(e=>this.notice(e));
  });
  this.scopeLabel();void this.render().catch(e=>this.notice(e));this.visibilityChanged();
 }
 private live(){return !this.disposed&&this.options.element.isConnected&&(this.options.isVisible?.()??true)&&(this.options.isCurrentSource?.()??true);}
 async revealQuestion(id:string,attemptId:string){
  const available=()=>this.live()&&!this.rooms&&!this.openingFromDirectory&&(!this.actionBusy||this.selectedId===id);
  if(!available())throw Error('当前问答正在切换或群聊已打开，请先返回阅读问答。');
  const before=this.selectedId,revision=this.editRevision;
  await this.flushDraft();
  const lifecycle=await this.options.service.verifyQuestionTask(this.options.workId,id,attemptId);
  if(!available()||lifecycle==='deleted-local'||before!==this.selectedId||revision!==this.editRevision)
   throw Error(aiTaskChanged('原会话或草稿'));
  this.offerDirectory=false;this.suspendedDirectory=undefined;
  if(this.directory)this.showDirectory(false);
  this.viewMode=lifecycle;
  this.selectedId=id;
  this.localNotice='';
  // The sender owns both the stream and its history check. Showing its
  // current local state must not start another remote request.
  this.loadedId=id;
  await this.render();
  if(this.selectedId!==id)throw Error(aiTaskChanged('原会话'));
 }
 private offerFirstView(){
  if(!this.offerDirectory||!this.state||!this.live()||this.rooms||this.directory||this.actionBusy)return;
  const resume=this.suspendedDirectory;
  this.suspendedDirectory=undefined;
  this.offerDirectory=false;
  if(resume&&resume.workId===this.options.workId&&resume.sourceId===this.options.source().id){
   this.showDirectory(true,!this.current(),resume);
  }else if(!this.current())this.showDirectory(true,true);
 }
 private showDirectory(show:boolean,initial=false,resume?:ReaderDirectoryPosition){
  this.directory?.dispose();this.directory=undefined;this.openingFromDirectory=false;
  this.connections.showDirectory(show);
  this.q('.reader-ai-home').hidden=show;
  if(show)this.closeModels();
  this.q('.reader-ai-directory').hidden=!show;
  const header=this.q('.reader-ai-header'),connection=this.q('.reader-ai-connect');
  this.q('.reader-ai-core').classList.toggle('reader-ai-browsing',show);
  this.q('[data-reader-ai-heading]').hidden=!initial;
  // Keep one set of focusable controls. The chooser puts account management
  // below the results and retains the same selection and event handlers.
  const create=this.q('[data-reader-ai-new]'),refresh=this.q('[data-reader-ai-refresh]');
  create.hidden=show&&!initial;
  const archives=this.state?.chats.filter(c=>c.lifecycle==='archived').length??0;
  const button=this.q('[data-reader-ai-existing]');
  button.hidden=initial&&!archives;
  button.textContent=initial?'已归档 ('+archives+')':show?'返回问答':'查找会话';
  button.setAttribute('aria-expanded',String(show));
  const groups=this.q('[data-reader-ai-rooms]');
  if(show){header.append(create);connection.append(groups,refresh);}
  else{header.append(groups,refresh);connection.append(create);}
  this.buttons();
  if(!show)return;
  this.directory=new ReaderSessionDirectory({
   host:this.q('.reader-ai-directory'),service:this.options.service,workId:this.options.workId,sourceId:this.options.source().id,
   current:()=>this.live(),selected:()=>this.connections.selected,checking:()=>this.connections.isChecking,
   busy:value=>{this.openingFromDirectory=value;this.buttons();},
   back:initial&&!archives?undefined:()=>{this.showDirectory(false);button.focus({preventScroll:true});},
   enterRoom:room=>this.openRooms(room),
   opened:chat=>{
    this.showDirectory(false);
    this.viewMode=chat.lifecycle==='archived'?'archived':'active';
    this.selectedId=chat.id;this.loadedId=null;this.localNotice='';
    void this.render().then(()=>this.q('[data-reader-ai-history]').focus()).catch(e=>this.notice(e));
   }
  },resume);
  if(!initial&&!resume)this.directory.focus();
 }
 private openRooms(initialRoom?:BotRoomChoice){
  const {service,workId,element,workTitle,pluginName,openConnectionSettings}=this.options;
  if(!service.botRooms||this.rooms||!this.live())return;
  this.showDirectory(false);
  this.closeModels();
  const controller=this.rooms=new AbortController();
  const current=()=>this.rooms===controller&&!controller.signal.aborted&&this.live();
  const home=this.q('.reader-ai-core'),invoker=this.q('[data-reader-ai-rooms]');
  const close=()=>{
   if(this.rooms!==controller)return;
   this.rooms=undefined;home.hidden=false;controller.abort();
   this.offerDirectory=!this.current();this.offerFirstView();
  };
  try{
   const port=service.botRooms(workId,current,controller.signal,this.connections.selected?.id==='hermes-local');
   home.hidden=true;
   mountHermesBotRooms(element,{port,current,signal:controller.signal,pluginName,invoker,onClose:close,
    memory:this.options.memory,reading:this.options.reading,
    dock:{reader:true,initialRoom,document:false,title:workTitle??'当前项目',drafts:this.roomDrafts,settings:()=>openConnectionSettings?.(invoker)}});
  }catch(error){close();throw error;}
 }
 private q<T extends HTMLElement=HTMLElement>(selector:string):T{return this.options.element.querySelector<T>(selector)!;}
 private notice(e:unknown){if(this.disposed||e instanceof Error&&e.name==='ReaderAiStaleReadError')return;this.q('.reader-ai-core').removeAttribute('aria-busy');this.localNotice=connectionHint(e)??(e instanceof Error?e.message:'请求未完成，请在「'+bridgeSettingsPath+'」中检查连接');this.q('[data-reader-ai-notice]').textContent=this.localNotice;}
 private async action(run:()=>Promise<void>,recheckConnection=false){if(this.disposed||this.actionBusy)return;this.actionBusy=true;this.q<HTMLDetailsElement>('.reader-ai-session details').open=false;this.localNotice='';this.buttons();try{await run();}catch(e){this.notice(e);if(recheckConnection)void this.connections.refresh();}finally{this.actionBusy=false;if(!this.disposed)await this.render().catch(e=>this.notice(e));}}
 private current():ReaderAiChat|undefined{return this.state?.chats.find(c=>c.id===this.selectedId&&c.lifecycle!=='deleted-local');}
 visibilityChanged(){
  this.connections.visibilityChanged();
  if(!this.live()){
   this.viewEpoch++;
   this.q<HTMLDetailsElement>('.reader-ai-session details').open=false;
   this.closeModels();
   if(this.directory){
    this.suspendedDirectory=this.directory.position();
    this.showDirectory(false);
   }
   this.rooms?.abort();this.offerDirectory=true;
  }else this.offerFirstView();
 }
 updateShares(){if(!this.disposed){this.scopeLabel();this.buttons();}}
 useExcerpt(excerpt:ReaderExcerpt){
  if(this.disposed || excerpt.documentId!==this.options.source().id)return;
  this.suspendedDirectory=undefined;
  if(this.directory)this.showDirectory(false);this.rooms?.abort();
  this.excerpt=this.options.sourceExcerpt?excerpt:{...excerpt};this.q<HTMLSelectElement>('[data-reader-ai-scope]').value='selection';
  this.scopeLabel();this.buttons();
  const draft=this.q<HTMLTextAreaElement>('textarea');
  if(!draft.disabled)draft.focus();else this.q<HTMLSelectElement>('[data-reader-ai-connection]').focus();
 }
 private scopeLabel(){
  const source=this.options.source(),kind=this.q<HTMLSelectElement>('[data-reader-ai-scope]').value;
  const label=this.q('[data-reader-ai-source]');
  // A changed or cleared selection must never resurrect when returning to the old article.
  if(this.excerpt&&(this.excerpt.documentId!==source.id||
     this.options.sourceExcerpt&&this.options.sourceExcerpt()!==this.excerpt))this.excerpt=undefined;
  if(kind==='pdf-pages'){
   label.textContent=this.options.pdf?.label()??'请先读取当前 PDF 的物理页范围。';
  }else if(kind==='selection'){
   const chapter=this.options.excerptChapter?.();
   label.textContent=this.excerpt?'仅附上《'+source.title+'》'+(chapter?' · '+chapter:'')+'的选段 · '+this.excerpt.text:
    '选中一段原文，再点「就选段提问」。';
  }else label.textContent=kind==='document'?'将发送：'+source.title+' · 全文范围（长文使用分析及原文引句，不含笔记）':'仅发送问题，沿用当前聊天记录。';
 }
 private closeModels(){
  ++this.modelGeneration;this.modelKey=undefined;
  const controls=this.modelControls;this.modelControls=undefined;
  controls?.dispose();
  const details=this.q<HTMLDetailsElement>('.reader-session-model');
  if(details){details.open=false;details.querySelector('.sac-model-settings')?.replaceChildren();}
 }
 private syncModels(){
  if(this.disposed)return;
  const chat=this.current(),details=this.q<HTMLDetailsElement>('.reader-session-model');
  const eligible=!!chat&&chat.lifecycle==='active'&&!!this.options.service.modelTarget;
  details.hidden=!eligible;
  if(!eligible||!details.open||!this.live()||this.rooms||this.directory){
   if(this.modelKey)this.closeModels();
   return;
  }
  const key=JSON.stringify([chat.id,chat.storedSessionId,chat.bindingState,chat.pairingNamespace]);
  if(this.modelKey===key){this.modelControls?.updateLocks();return;}
  if(this.modelControls){this.closeModels();return;}
  const host=this.q('.reader-session-model .sac-model-settings');
  if(!chat.storedSessionId||chat.bindingState!=='ready'){
   host.textContent='此会话还未在 Hermes 建立。首次回复后可读取设置。';return;
  }
  const id=chat.id,{workId,service}=this.options;
  const generation=++this.modelGeneration;this.modelKey=key;
  const current=()=>this.live()&&this.modelGeneration===generation&&this.selectedId===id&&details.open;
  const blocked=()=>this.actionBusy||!!service.view(id,0).busy||!!this.current()?.run;
  host.textContent='正在核对会话…';
  void service.modelTarget(workId,id).then(target=>{
   if(!current())return;
   const verify=async(signal:AbortSignal)=>{
    const fresh=await service.modelTarget(workId,id);
    if(signal.aborted||!current()||fresh.bridgeUrl!==target.bridgeUrl||fresh.capabilityToken!==target.capabilityToken||
       !sameModelSource(fresh.source,target.source))throw settingsFailure('model_settings_source_mismatch');
   };
   const controls=this.modelControls=new SessionModelControls(host,{
    read:async(t,signal)=>{const result=await readSessionModelSettings(t,signal);await verify(signal);return result;},
    update:async(t,revision,change,signal)=>{
     await verify(signal);if(blocked())throw settingsFailure('session_busy');
     const result=await updateSessionModelSettings(t,revision,change,signal);
     await verify(signal);return result;
    },
    blocked,onBusy:()=>{if(current())this.buttons();},onSaved:()=>{}
   });
   controls.setContext({key,visible:true,target,notice:'',current});
  }).catch(error=>{if(current())host.textContent=modelSettingsError(error);});
 }
 private buttons(){if(this.disposed)return;const c=this.current(),activity=c?this.options.service.view(c.id,0):undefined,busy=this.actionBusy||!!activity?.busy;
  this.syncModels();
  const target=this.connections.selected;
  this.q('.reader-ai-meta').hidden=!c||(c.lifecycle==='active'&&c.connection.id===target?.id&&c.pairingNamespace===target.pairingNamespace&&c.connection.profile===target.profile&&c.connection.installId===target.installId);
  for(const key of ['existing','rooms'])this.q<HTMLButtonElement>('[data-reader-ai-'+key+']').disabled=this.actionBusy||this.openingFromDirectory;
  this.q<HTMLButtonElement>('[data-reader-ai-new]').disabled=this.actionBusy||this.openingFromDirectory||!this.connections.canCreate;
  const missingExcerpt=this.q<HTMLSelectElement>('[data-reader-ai-scope]').value==='selection' && this.excerpt?.documentId!==this.options.source().id;
  const missingPdf=this.q<HTMLSelectElement>('[data-reader-ai-scope]').value==='pdf-pages'&&!this.options.pdf?.scope();
  this.q<HTMLButtonElement>('[data-reader-ai-send]').disabled=!!this.modelControls?.isSaving||missingExcerpt||missingPdf||busy||!c||c.lifecycle!=='active'||c.bindingState==='creating'||!!c.run||!this.q<HTMLTextAreaElement>('textarea').value.trim();
  this.q<HTMLTextAreaElement>('textarea').disabled=busy||!c||c.lifecycle!=='active'||!!c.run||c.bindingState==='creating';
  this.q<HTMLButtonElement>('[data-reader-ai-stop]').disabled=!activity?.canStop;
  for(const key of ['archive','restore','delete','recover'])this.q<HTMLButtonElement>('[data-reader-ai-'+key+']').disabled=busy||!c;
  const menu=this.q<HTMLDetailsElement>('.reader-ai-session details');
  menu.hidden=!c;if(!c)menu.open=false;
  this.q('.reader-ai-composer').hidden=!c||c.lifecycle!=='active';
  this.q('[data-reader-ai-recover]').hidden=!c||(!c.run&&c.bindingState!=='creating'&&!!this.historyRead?.error);
  const refresh=this.q<HTMLButtonElement>('[data-reader-ai-recover]');
  const historyOnly=c&&!c.run&&c.bindingState!=='creating';
  refresh.textContent=historyOnly?this.historyRead?.waiting?'读取中…':'刷新消息':
    c?.bindingState==='creating'?'恢复原对话':'检查是否收到回复';
  if(historyOnly&&this.historyRead?.waiting)refresh.disabled=true;
  this.q('[data-reader-ai-restore]').hidden=c?.lifecycle!=='archived';this.q('[data-reader-ai-archive]').hidden=c?.lifecycle==='archived';
 }
 async flushDraft(){clearTimeout(this.timer);if(this.saving)await this.saving;if(!this.dirty||!this.renderedId)return;
  const id=this.renderedId,text=this.q<HTMLTextAreaElement>('textarea').value,revision=this.editRevision;
  const saving=this.options.service.draft(this.options.workId,id,text);this.saving=saving;
  try{await saving;if(revision===this.editRevision)this.dirty=false;}finally{if(this.saving===saving)this.saving=undefined;}
 }
 private async send(){
  if(!this.live()||this.modelControls?.isSaving||this.q<HTMLButtonElement>('[data-reader-ai-send]').disabled)return;
  const id=this.selectedId;if(!id)return;
  const source=this.options.source().id,kind=this.q<HTMLSelectElement>('[data-reader-ai-scope]').value;
  const pdfScope=kind==='pdf-pages'?this.options.pdf?.scope():undefined;
  const scope:ReaderQuestionScope|undefined=pdfScope?{...pdfScope}:kind==='selection'?this.excerpt:kind==='document'?'document':kind==='none'?'none':undefined;
  if(!scope || typeof scope==='object' && 'documentId' in scope && scope.documentId!==source){this.notice(kind==='pdf-pages'?'请先读取当前 PDF 的物理页范围。':'请在本篇原文重新选择要讨论的文字。');return;}
  const epoch=this.viewEpoch;
  const current=()=>this.live() && this.viewEpoch===epoch && this.options.source().id===source && this.selectedId===id &&
    this.q<HTMLSelectElement>('[data-reader-ai-scope]').value===kind && (kind!=='selection'||this.excerpt===scope&&(!this.options.sourceExcerpt||this.options.sourceExcerpt()===scope)) &&
    (kind!=='pdf-pages'||JSON.stringify(this.options.pdf?.scope())===JSON.stringify(scope));
  await this.action(async()=>{
   await this.flushDraft();
   if(!current())return;
   await this.options.service.send(this.options.workId,id,source,scope,this.options.beforeCapture,current);
  },true);
 }
 private async adopt(chatId:string,messageId:string,content:string){
  const {workId,service,adoptAnswer}=this.options;if(!adoptAnswer)return;
  const source=this.options.source().id;
  const current=()=>!this.disposed && this.selectedId===chatId && this.options.source().id===source && (this.options.isVisible?.()??true) && (this.options.isCurrentSource?.()??true);
  const read=async()=>{
   if(!current())throw Error('阅读资料或会话已切换，请重新预览。');
   const answer=await service.answerForNotes(workId,chatId,source,messageId);
   if(!current() || answer.content!==content)throw Error('回答或目标已变化，请重新预览。');
   return answer;
  };
  await this.action(async()=>{
   const answer=await read();
   await adoptAnswer(answer,async()=>{
    const fresh=await read();if(fresh.sessionId!==answer.sessionId)throw Error('回答的历史会话已变化。');
   },current);
  });
 }
 private async changeLifecycle(next:'active'|'archived'|'deleted-local'){
  const chat=this.current();
  if(!chat||!this.live())return;
  const {id,lifecycle}=chat,source=this.options.source().id,revision=this.editRevision;
  const current=()=>this.live()&&this.options.source().id===source&&this.selectedId===id&&
    this.current()?.lifecycle===lifecycle&&this.editRevision===revision&&!this.rooms&&!this.directory;
  await this.action(async()=>{
   // action() closes the overflow menu. Its summary remains visible while
   // the user decides and remains a valid focus target on cancellation.
   if(next==='deleted-local'&&!await askDecision(this.q('.reader-ai-session summary'),{
    title:'从 Reader 删除会话？',accept:'从本地删除',danger:true,
    message:'仅从 Reader 本地删除此聊天。Hermes 远端历史和项目绑定仍会保留。笔记、附件和导图不会删除。'
   }))return;
   if(!current())return;
   await this.flushDraft();
   if(!current())return;
   await this.options.service.lifecycle(this.options.workId,id,next);
   if(this.disposed)return;
   this.selectedId=next==='active'?id:null;this.viewMode='active';this.renderedId=null;this.loadedId=null;
  });
 }
 private historyLimit=historyPageSize;
 private prependOffset?:number;
 private historyRead?:{id:string;waiting:boolean;error?:string};
 private readHistory(id:string){
  this.loadedId=id;
  const read:NonNullable<ReaderAiPanel['historyRead']>={id,waiting:true};
  this.historyRead=read;
  const current=()=>!this.disposed&&this.historyRead===read&&this.selectedId===id;
  void this.options.service.history(this.options.workId,id).catch(error=>{
   if(!current()||error instanceof Error&&error.name==='ReaderAiStaleReadError')return;
   read.error=connectionHint(error)??(error instanceof Error&&!(error instanceof TypeError)?error.message:'请检查 Hermes 连接后重试。');
  }).finally(()=>{
   if(!current())return;
   read.waiting=false;
   void this.render().catch(e=>this.notice(e));
  });
 }
 // Deltas change only the live reply. Keep history, selection, citations and the draft intact.
 private partialFrame?:number;
 private schedulePartial(){
  if(this.partialFrame!==undefined)return;
  const update=()=>{
   this.partialFrame=undefined;
   if(this.disposed||!this.selectedId||this.renderedId!==this.selectedId)return;
   const {busy,partial}=this.options.service.view(this.selectedId,0);
   if(!busy||!partial)return;
   const history=this.q('[data-reader-ai-history]');
   const bottom=history.scrollHeight-history.scrollTop-history.clientHeight<48;
   let stream=history.querySelector<HTMLElement>('.reader-ai-stream');
   if(!stream){
    history.querySelector('.reader-ai-empty')?.remove();
    stream=history.ownerDocument.createElement('article');stream.className='reader-ai-message reader-ai-stream';
    history.insertBefore(stream,history.querySelector('.reader-ai-history-issue'));
   }
   stream.textContent=partial;
   if(bottom)history.scrollTop=history.scrollHeight;
  };
  const win=this.options.element.ownerDocument.defaultView;
  if(win?.requestAnimationFrame)this.partialFrame=win.requestAnimationFrame(update);else update();
 }
 private emptyHistory(history:HTMLElement,chat:ReaderAiChat|undefined,archives:ReaderAiChat[]){
  const doc=history.ownerDocument,p=doc.createElement('p');
  p.className='reader-ai-empty';history.append(p);
  if(!chat&&archives.length){
   p.textContent='已归档的阅读会话';
   for(const item of archives){
    const open=doc.createElement('button');open.type='button';open.className='reader-ai-archive-row';
    open.dataset.readerAiOpenArchived='';
    const title=doc.createElement('span');title.textContent=this.chatLabel(item);
    const hint=doc.createElement('span');hint.textContent='查看记录';
    open.append(title,hint);
    open.onclick=()=>void this.action(async()=>{
     await this.flushDraft();this.viewMode='archived';this.selectedId=item.id;this.loadedId=null;
    });
    history.append(open);
   }
  }else if(!chat)p.textContent='点「查找会话」打开 Hermes 私聊或读书群。';
  else if(chat.run||chat.bindingState==='creating')p.textContent='正在等待确认上次操作的结果。';
  else if(this.historyRead?.waiting)p.textContent='正在读取历史消息…';
  else p.textContent=chat.lifecycle==='archived'?'此归档会话没有可显示的消息。':'提一个问题，开始讨论当前资料。';
 }
 private chatLabel(chat:ReaderAiChat){
  return chat.title==='Reader 阅读问答'?chat.lastScope?.title||'阅读问答':chat.title;
 }
 private async render(){const gen=++this.generation,state=await this.options.service.state(this.options.workId);if(this.disposed||gen!==this.generation)return;this.state=state;
  this.q('.reader-ai-core').removeAttribute('aria-busy');
  const archives=state.chats.filter(c=>c.lifecycle==='archived');
  if(!archives.length)this.viewMode='active';
  const visible=this.viewMode==='archived'?archives:state.chats.filter(c=>c.lifecycle==='active');
  if(!visible.some(c=>c.id===this.selectedId))this.selectedId=this.viewMode==='active'?state.activeChatId??visible.at(-1)?.id??null:visible[0]?.id??null;
  this.q('.reader-ai-session').hidden=!visible.length;
  this.q('[data-reader-ai-archived]').hidden=!archives.length;
  this.q('[data-reader-ai-archived]').textContent=this.viewMode==='archived'?'返回会话':`已归档 (${archives.length})`;
  const select=this.q<HTMLSelectElement>('[data-reader-ai-chat]');
  const choices=visible.map((c,i)=>({value:c.id,label:`${i+1}. ${this.chatLabel(c)}${c.lifecycle==='archived'?' · 已归档':''}`}));
  if(!this.selectedId)choices.unshift({value:'',label:this.viewMode==='archived'?'暂无已归档会话':'选择连接，创建独立会话'});
  setChoices(select,choices,this.selectedId??'');
  const changedChat=this.renderedId!==this.selectedId;
  if(changedChat){this.historyLimit=historyPageSize;this.prependOffset=undefined;}
  const c=this.current(),activity=c?this.options.service.view(c.id,this.historyLimit):undefined,input=this.q<HTMLTextAreaElement>('textarea');
  if(!c||this.historyRead?.id!==c.id)this.historyRead=undefined;
  if(c&&c.bindingState!=='creating'&&!activity?.busy&&this.loadedId!==c.id)this.readHistory(c.id);
  if(this.renderedId!==this.selectedId||!this.dirty&&!this.saving){input.value=c?.draft??'';this.dirty=false;this.renderedId=this.selectedId;}
  this.q('[data-reader-ai-binding]').textContent=c?(c.lifecycle==='archived'?'已归档 · 只读 · ':'')+c.connection.displayName+' · '+c.connection.profile:'';
  const history=this.q('[data-reader-ai-history]'),bottom=history.scrollHeight-history.scrollTop-history.clientHeight<48;history.replaceChildren();
  if(c&&activity?.earlier){
   const earlier=history.ownerDocument.createElement('button');
   earlier.type='button';earlier.className='reader-button reader-ai-earlier';earlier.dataset.readerAiEarlier='';
   earlier.textContent='查看更早的消息 · 还有 '+activity.earlier+' 条';
   earlier.onclick=()=>{
    if(this.disposed||this.selectedId!==c.id||!history.contains(earlier))return;
    earlier.disabled=true;
    this.prependOffset=history.scrollHeight-history.scrollTop;
    this.historyLimit+=historyPageSize;
    void this.render().catch(e=>this.notice(e));
   };
   history.append(earlier);
  }
  for(const m of activity?.messages??[]){if(m.role==='system')continue;const row=history.ownerDocument.createElement('article');row.className='reader-ai-message reader-ai-message-'+m.role;const label=history.ownerDocument.createElement('strong'),body=history.ownerDocument.createElement('div');label.textContent=m.role==='user'?'你':'Hermes';body.textContent=m.content;row.append(label,body);
   const pdfSources=activity?.pdfSources?.[m.id]??[];
   if(m.role==='assistant'&&this.options.pdf&&pdfSources.length)renderPdfQuestionAnswer(body,m.content,pdfSources,async(evidence,page)=>{
    const chatId=c?.id;
    const current=()=>{
     if(!chatId||this.disposed||this.actionBusy||this.selectedId!==chatId||this.options.source().id!==evidence.documentId||
        !(this.options.isCurrentSource?.()??true)||!(this.options.isVisible?.()??true))return false;
     const view=this.options.service.view(chatId);
     return view.messages.some(row=>row.id===m.id&&row.role==='assistant'&&row.content===m.content)&&
      !!view.pdfSources[m.id]?.some(source=>JSON.stringify(source)===JSON.stringify(evidence));
    };
    if(!current())throw Error('阅读资料或会话已变化，请重新打开原回答。');
    await this.options.pdf!.openPage(evidence,page,current);
   },error=>this.notice(error),this.options.source().id);
   if(m.role==='user'&&pdfSources.length){const source=pdfSources.at(-1)!,detail=history.ownerDocument.createElement('small');detail.textContent=source.title+' · PDF 物理页 '+source.fromPage+'–'+source.toPage;row.append(detail);}
   if(m.role==='assistant' && c && this.options.adoptAnswer && activity?.answerSources?.[m.id]===this.options.source().id){
    const save=history.ownerDocument.createElement('button');save.type='button';save.className='reader-button reader-answer-save';
    save.dataset.readerAiAdopt=m.id;save.textContent='存入笔记';save.setAttribute('aria-haspopup','dialog');
    save.disabled=!!c.run||!!activity?.busy||this.actionBusy;
    save.onclick=()=>void this.adopt(c.id,m.id,m.content);row.append(save);
    if(this.options.capture){
      const keep=history.ownerDocument.createElement('button');keep.type='button';keep.className=save.className;
      keep.textContent='记想法';keep.disabled=save.disabled;
      keep.onclick=()=>{if(this.live())this.options.capture?.(m.content);};row.append(keep);
    }
   }
   history.append(row);}
  if(activity?.partial){const p=history.ownerDocument.createElement('article');p.className='reader-ai-message reader-ai-stream';p.textContent=activity.partial;history.append(p);}
  const read=this.historyRead;
  history.setAttribute('aria-busy',String(!!read?.waiting));
  if(c&&read?.error){
   const issue=history.ownerDocument.createElement('div');issue.className='reader-ai-history-issue';issue.setAttribute('role','status');
   issue.textContent=(history.childElementCount?'消息没有更新。':'暂时无法读取历史消息。')+read.error;
   const retry=history.ownerDocument.createElement('button');retry.type='button';retry.className='reader-button';retry.textContent='重新读取';
   retry.dataset.readerAiRetryHistory='';retry.disabled=!!activity?.busy||this.actionBusy;
   retry.onclick=()=>{if(this.historyRead===read&&this.selectedId===c.id)void this.action(async()=>this.readHistory(c.id));};
   issue.append(retry);history.append(issue);
  }else if(!history.childElementCount)this.emptyHistory(history,c,archives);
  if(this.prependOffset!==undefined){
   history.scrollTop=history.scrollHeight-this.prependOffset;
   this.prependOffset=undefined;
  }else if(changedChat||bottom&&c)history.scrollTop=c?history.scrollHeight:0;
  const unresolved=c?.run&&!activity?.busy;
  this.q('[data-reader-ai-notice]').textContent=unresolved?
   (this.localNotice?this.localNotice+' ':'')+'上次回复未确认。草稿已保留，不会自动重发。':
   this.localNotice||activity?.notice||(c?.bindingState==='creating'?'还不能确认对话是否已创建。请恢复原对话。':'');
  this.scopeLabel();this.buttons();this.offerFirstView();

 }
 dispose(){
  if(this.disposed)return;
  this.releaseMenu();this.closeModels();
  if(this.partialFrame!==undefined)this.options.element.ownerDocument.defaultView?.cancelAnimationFrame(this.partialFrame);
  void this.flushDraft().catch(()=>{});this.disposed=true;
  this.directory?.dispose();this.directory=undefined;this.suspendedDirectory=undefined;
  this.rooms?.abort();this.roomDrafts.clear();this.connections.dispose();clearTimeout(this.timer);this.unsubscribe();this.generation++;
 }
}
