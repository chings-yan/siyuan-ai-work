import {clearTaskReceipt} from './todos/task-create.ts';
import {ScreenshotController} from './screenshot/controller.ts';
import {openTaskColors} from './work/task-color-dialog.ts';
import {collectTags} from './work/tag-directory.ts';
import {TaskColors} from './work/task-color.ts';
import {SavedFilters} from './todos/saved-filters.ts';
import {taskLabels} from './todos/labels.ts';
import {pageIcon} from './work/page-icons.ts';
import {mountQuickRail} from './work/quick-rail.ts';
import {ProjectVisibility} from './work/project-visibility.ts';
import {dockDestinations} from './work/work-scenes.ts';
import {bridgeSettingsPath, focusLabel, hermesConnectionLabel, hermesGroupLabel, linkHermesSessionLabel, manageHermesGroupsLabel, openGroupLabel, readingWorkLabel, shelfRoute, workListLabel, workListRoute, workPlanRoute } from './work/destinations.ts';
import type {PlanIntent} from './work/calendar-schedule.ts';
import {dueDays,homeTodoSource} from './work/calendar-due.ts';
import {BookIntake,locateBook} from './work/book-intake.ts';
import {ReadingShelf} from './work/shelf.ts';
import {todayKey as diaryToday} from './todos/date.ts';
import {DiaryNative} from './work/diary-native.ts';
import {DiaryTags} from './work/diary-tags.ts';
import {mountDiarySettings} from './work/diary-panel.ts';
import {chooseDailyNotebook,DailyNotes} from './work/daily-notes.ts';
import {CalendarHistory} from './work/calendar-history.ts';
import {CalendarPanel} from './work/calendar-panel.ts';
import {CalendarUsage} from './work/calendar-usage.ts';
import {drainLocal,journalId} from './work/local-journal.ts';
import {forgetRoom} from './work/room-memory.ts';
import {roomScopeKey} from './work/room-store.ts';
import pluginManifest from '../plugin.json';
import {DesktopBridge,DesktopBridgeError,privateAddress,privateEndpoint} from './work/desktop-bridge.ts';
import {bindPickerBounds} from './work/picker-bounds.ts';
import {pluginIdentity, markPluginRoot, scopePluginStyles} from './plugin-identity.ts';
import {ProjectColors} from './work/project-color.ts';
import {dropdown} from './work/surface.ts';
import {ChatPreferences} from './model-chat/preferences.ts';
import {mountModelSettings} from './model-chat/model-settings.ts';
import {mountAgentSettings} from './model-chat/agent-settings.ts';
import {ModelChatStore} from './model-chat/store.ts';
import {ModelChatService} from './model-chat/service.ts';
import {ModelChatPanel} from './model-chat/panel.ts';
import {DockModelChat} from './model-chat/dock.ts';
import {modelChatStyles} from './model-chat/styles.ts';
import {dockModelChatContext,linkedModelChatNotes} from './model-chat/materials.ts';
import {openModelChatProviders} from './model-chat/providers.ts';
import type {ModelChatMountContext,ModelChatScope} from './model-chat/contracts.ts';
import {ReaderAiContext} from './reader/ai-context.ts';
import {SessionModelControls} from './session-model-controls.ts';
import {MODEL_SETTINGS_CAPABILITY,readSessionModelSettings,updateSessionModelSettings,type SessionModelTarget} from './session-model-settings.ts';
import {resolveThreadRoute} from './bridge.ts';
import { CheckedPluginStorage } from './work/plugin-storage.ts';
import { WorkFocusTimer } from './work/focus-timer.ts';
import { TaskFocusController } from './work/focus-task.ts';
import { FOCUS_PANEL_CSS } from './work/focus-panel.ts';
import { WorkFocusShortcut, FOCUS_SHORTCUT_CSS } from './work/focus-shortcut.ts';
import {askDecision,chooseDecision,editDecision,cancelDecision} from './decision.ts';
import { documentLinkConfirmation } from './work/document-link.ts';
import { automaticHermes,localHermes,localProblem,oldBridgeGuidance,olderComponent,outdatedLocalBridge,unconfiguredDefaultServe,STUDIO_PARTIAL_READ_NOTICE,BridgeInspectionError,inspectLocalBridge,detectLocalBridge,validatedConnections,validConnectionId,connectionLabel,connectionAdvice,type BridgeInspection,type BridgeSettingsInput } from './work/connection-settings.ts';
import {parseCompanionMetadata,type CompanionMetadata} from './work/connection-report.ts';
import { SettingsDialog } from './work/settings-dialog.ts';
import { WorkQuickPicker } from './work/quick-picker.ts';
import {WorkbenchActionCenter,type Shortcut,type CenterTask,type CenterView} from './work/action-center.ts';
import { bindTodoCapture, selectedTodoSeed } from './todos/capture.ts';
import { TodoAlarms } from './todos/alarms.ts';
import { TodoDaily } from './todos/daily.ts';
import { TodoAssistant } from './todos/assistant.ts';
import { TodoHermes } from './todos/hermes.ts';
import { TodoPanel } from './todos/panel.ts';
import {readProjectTree} from './todos/project-tree.ts';
import { TodoService } from './todos/service.ts';
import { SiyuanTodoKernel } from './todos/siyuan.ts';
import type { TodoSeed,WorkGroupScope } from './todos/types.ts';
import {groupAttribute,readGroup} from './work/work-group.ts';
import { DocumentTaskLinks } from './task/document-links.ts';
import { DocumentAssociations } from './work/document-association.ts';
import { DocumentAssociationPanel } from './work/document-panel.ts';
import { WorkDockNavigation } from './work/dock-navigation.ts';
import { WorkGoalForm } from './work/goal-form.ts';
import { WorkCreateForm, WORK_CREATE_CSS } from './work/create-form.ts';
import { WorkCreator } from './work/create.ts';
import { WorkNativeTab } from './work/native-tab.ts';
import { WorkPage, WORK_PAGE_CSS, type WorkPageContext, type WorkPageRoute } from './work/page.ts';
import { WorkCatalog, WorkMaterials } from './work/catalog.ts';
import { SessionMemory, sessionChoices, sessionKey, sessionLabel, sessionDetails, stableChatTitle, type SessionChoice, type SessionChat, type HermesDraft } from './work/sessions.ts';
import {AnswerAdoptionController,type AdoptionSource} from './work/answer-adoption.ts';
import {SiYuanAnswerAdoptionNative} from './work/answer-adoption-native.ts';
import {AnswerAdoptionPanel} from './work/answer-actions.ts';
import { trapDialogKey } from './work/dialog-focus.ts';
import { MessageRenderer } from './message-renderer.ts';
import { Plugin, adaptHotkey, getAllEditor, getAllTabs, openTab, openWindow, Protyle, showMessage } from 'siyuan';
import { ReadingSidebars } from './reader/sidebar.ts';
import { ReaderFeature } from './reader/feature.ts';
import { supportsReaderVersion } from './reader/host.ts';
import {ReaderWorkContext} from './reader/work-context.ts';
import {ReaderKernel} from './reader/kernel.ts';
import {ReaderWorkDocuments} from './reader/work-documents.ts';
import { ReaderLibrary } from './reader/library.ts';
import { buildSnapshot, parseKramdownResponse, isValidDocumentRootId, type Snapshot } from './core.ts';
import { extractEditorContext, enrichEditorContext, RecentEditorObserver, recentEditorBlocks, selectActiveEditor, foregroundNativeTabPanel, foregroundNativeEditorPanel, readEditorDocumentTitle } from './editor-context.ts';
import { streamThreadChat } from './provider.ts';
import { DEFAULT_BRIDGE_URL, checkedBridgeUrl, BridgeError, BridgeRunRejectedError, bridgeErrorDiagnostic, validatedStudioReadWarning, createBridgeClient, bridgeMessagesToChat, readThreadMessages, resolveBridgeUrl, type ConnectionView, type ChatView } from './bridge.ts';
import { CSS } from './styles.ts';
import { ReferenceBasket } from './references.ts';
import { applyReferenceEdit, insertReferenceAtCaret, renumberReferenceMarkers } from './reference-composer.ts';
import { ReplyActivityStore, ReplyActivityPanel, REPLY_ACTIVITY_CSS, type ReplyActivity } from './work/reply-activity.ts';
import {KnowledgePanel,knowledgePanelCss,type KnowledgeScopeChoice} from './knowledge/panel.ts';
import {freezeKnowledgeScope,type KnowledgeScope,type KnowledgeDocument} from './knowledge/scope.ts';
import {boundedKnowledgeRead,type KnowledgeBlock} from './knowledge/search.ts';
import {HermesRoomTasks} from './work/room-tasks.ts';
import {createWorkBotRoomPort} from './work/hermes-bot-rooms.ts';
import {DockBotRooms, type DockRoom} from './work/dock-bot-rooms.ts';
import {ReplySyncController,pairedBridgeNamespace} from './work/reply-sync.ts';
import {ReplySyncPanel,REPLY_SYNC_CSS} from './work/reply-sync-panel.ts';
import {HERMES_HISTORY_SNAPSHOT_CAPABILITY} from './bridge.ts';
import { REFERENCE_PREVIEW_CSS } from './work/reference-preview.ts';
import { appendAssistantTurn, appendUserTurn, upsertAssistantTurn, newThread, switchThread, type ChatThread } from './chat.ts';
import { applyGeneratingState, applyMentionSelection, bindComposerResize, bindDockTools, clampMentionIndex, createChatShell, chatShellContents, filterMentionCandidates, isSendKey, mentionKeyAction, mentionQueryAtCursor, prepareOutgoingMessage, renderChatConnection, renderConnectionChoices, renderEmptyStateMarkup, renderMentionPickerMarkup, renderMessageMarkup, renderReferenceBasketMarkup, referenceMarker } from './ui.ts';
import { mountStudioPicker } from './studio-picker.ts';
import { HermesSessionDirectory, type DirectoryItem } from './hermes-directory.ts';
import { linkedSessionIds, sessionSummaries } from './hermes-session-list.ts';
import type {HermesBotRoomPort} from './work/hermes-bot-room-panel.ts';
import { connectionFailureMessage, connectionStatus } from './status.ts';
import { ReconnectController } from './reconnect.ts';
import {interruptedRead} from './transport.ts';
import { WorkStore, sharesWorkStorage, type ChatLink, type ContextRef } from './work/store.ts';
import { readWorkRows, WorkService, WORK_ATTR_BATCH_SIZE } from './work/service.ts';
import { SiYuanWorkHost } from './work/siyuan-host.ts';
import { WorkController, WORK_CSS, type ContextChoice } from './work/controller.ts';
import { buildContextPayload, refreshSelection, freezeRequest } from './work/context.ts';
import { parseProposal } from './work/proposal.ts';
import { NativeTaskReader } from './task/reader.ts';
import { applyApprovedProposal, WriteFailure, type FrozenProposal } from './work/write.ts';

import { sameRoomScope, type RoomScope } from './work/room-store.ts';

declare const window:any;
// Keep historical task relationships in storage while the external integration is retired.
const taskIntegration = false;

export default class HermesWorkbench extends Plugin {
 private readonly identity = pluginIdentity(this.name);
 private readonly projectVisibility=new ProjectVisibility(this.identity.key);
 private removeQuickRail?:()=>void;
 private workToolbarAdded = false;
 private todosToolbarAdded = false;
 private focusToolbarAdded = false;
 private focusShortcut?:WorkFocusShortcut;
 private dock:any; private floatingPanel?:HTMLElement; private styleElement?:HTMLStyleElement; private snapshot:Snapshot|null=null; private pendingProposal:FrozenProposal|null=null; private proposalNeedsReview=false; private recentBlockIds:string[]=[]; private observer?:RecentEditorObserver; private bridgeUrl=DEFAULT_BRIDGE_URL; private bridgeToken=''; private connectionText=connectionStatus({hasToken:false,syncOk:false}); private connectionOk=false; private connectionViews:ConnectionView[]=[]; private selectedConnectionId='serve-local'; private confirmedConnectionId?:string; private workLoadSeq=0; private newChatInFlight=false; private associationOpen=false; private associationRoot?:HTMLElement; private associationOverlay?:HTMLElement; private associationGeneration=0; private activeBindingKeys=new Set<string>(); private references=new ReferenceBasket(); private quoteSeq=0; private threads:ChatThread[]=[]; private activeThreadId=''; private pendingPinsByThread=new Map<string,ContextRef[]>(); private abortController?:AbortController; private sendInFlight=false; private activeRunPhase:'preparing'|'submitting'|null=null; private preSubmitCancelled=false; private activeRunChatId=''; private activeRunBridge?:{chatId:string;documentRootId:string;bridgeUrl:string;capabilityToken:string;runId?:string}; private mentionIndex=0; private mentionOpen=false; private readonly composingInputs=new WeakSet<HTMLTextAreaElement>(); private readonly mentionContexts=new WeakMap<HTMLElement,{textarea:HTMLTextAreaElement;explicit:boolean;current:()=>boolean}>(); private reconnectController?:ReconnectController;
 private associationDirectory?:HermesSessionDirectory;
 private readonly sessionMemory = new SessionMemory();
 private readonly replyActivities=new ReplyActivityStore();
 private readonly activityPanels=new Map<HTMLElement,ReplyActivityPanel>();
 private answerAdoption?:AnswerAdoptionController;
 private readonly adoptionPanels=new Map<HTMLElement,AnswerAdoptionPanel>();
 private readonly adoptionSources=new Map<HTMLElement,{key:string;current:()=>boolean}>();
 private readonly knowledgePanels=new Map<HTMLElement,KnowledgePanel>();
 private readonly replySyncPanels=new Map<HTMLElement,ReplySyncPanel>();
 private readonly workflowStorage=new CheckedPluginStorage({pluginName:this.name,appId:()=>{const id=(this.app as any)?.appId;if(typeof id!=='string'||!id)throw Error('宿主存储身份尚未就绪，请重新打开插件');return id;},onSaved:(key,value)=>{
  // Journals, OCR pages and transcripts are already read back from disk.
  // Mirroring every successful save pins all previously opened books here.
  if(!sharesWorkStorage(key))return;
  this.data??={};
  this.data[key]=structuredClone(value);
 }});
 private readonly chatPreferences=new ChatPreferences(this.workflowStorage);
 private readonly taskColors=new TaskColors(this.workflowStorage,this.identity.name,()=>this.todoService,{
  read:async()=>{
   const ids=await this.workStore.listWorksReadOnly(this.workflowStorage),rows=new Map<string,readonly string[]>();
   for(let i=0;i<ids.length;i+=WORK_ATTR_BATCH_SIZE){
    if(this.disposed)throw Error('工作台已关闭。');
    const batch=ids.slice(i,i+WORK_ATTR_BATCH_SIZE);
    const attrs=await this.workHost.getAttrsBatch(batch).catch(()=>new Map<string,Record<string,string>>());
    await readWorkRows(batch.filter(id=>!attrs.has(id)),4,async id=>{attrs.set(id,await this.workHost.getAttrs(id));});
    for(const id of batch)collectTags(rows,id,attrs.get(id)!);
   }
   return rows;
  },
  write:(id,tags,expected,current)=>this.workService.setTags(id,tags,expected,()=>!this.disposed&&current())
 });
 private readonly projectColors=new ProjectColors(this.workflowStorage,this.identity.name);
 private localChats?:ModelChatService;
 private readonly modelChatDocks=new Map<HTMLElement,DockModelChat>();
 private readonly modelChatPanels=new Set<ModelChatPanel>();
 private modelChatProviders?:ReturnType<typeof openModelChatProviders>;
 private readonly replySync=new ReplySyncController({storage:{loadData:key=>this.workflowStorage.loadData(key),saveData:(key,value)=>this.workflowStorage.saveData(key,value)},captureSource:async()=>{const url=this.bridgeUrl,token=this.bridgeToken;if(!token)return null;const namespace=await pairedBridgeNamespace(this.privateDesktop?.pairingOrigin??url,token);return {namespace,isCurrent:()=>!this.disposed&&this.bridgeUrl===url&&this.bridgeToken===token};},listTargets:async()=>{const links=await this.workStore.listAllChatsReadOnly(this.workflowStorage);return {links,unresolvedCount:links.filter(link=>link.adapter==='unresolved'||link.state!=='ready').length};},isTargetCurrent:link=>this.replyTargetCurrent(link),readSnapshot:(link,signal)=>this.readReplySnapshot(link,signal)});
 private readonly modelControls=new Map<HTMLElement,SessionModelControls>();
 private readonly unverifiedModelSettings=new Set<string>();
 private readonly modelSettingsWrites=new Map<string,{generation:number;pending:boolean}>();
 private modelControlsGenerating=false;
 private companionEvidence?:{url:string;token:string;metadata:CompanionMetadata|null};
 // Legacy routes acquire a registry identity only after their own authenticated read passes the source parser.
 private readonly modelSourceProofs=new Map<string,string>();
 private modelSourceKey(target:SessionModelTarget){const s=target.source;return JSON.stringify([target.bridgeUrl,target.capabilityToken,s.kind,s.profile,s.storedSessionId,s.installId,s.connectionId]);}
 private modelProofKey(target:SessionModelTarget){return JSON.stringify([this.modelSourceKey(target),target.route,target.documentRootId]);}
 private modelRemoteKey(target:SessionModelTarget){return target.route.kind==='legacy'?this.modelSourceProofs.get(this.modelProofKey(target)):this.modelSourceKey(target);}
 private modelViewIdentity(root:HTMLElement){const t=this.threads.find(thread=>thread.id===this.activeThreadId);return JSON.stringify([this.connectionIdentity(),this.bridgeUrl,this.bridgeToken,this.selectedConnectionId,this.confirmedConnectionId,this.workController.navigationVersion,this.workLoadSeq,this.workController.currentWorkId,this.currentDocumentId(),this.isHermesSurface(root),t&&[t.id,t.adapter,t.state,t.connectionId,t.profile,t.installId,t.storedSessionId,t.hermesSessionId,t.documentRootId,t.legacyBridgeUrl],this.companionEvidence]);}
 private syncModelControls(root:HTMLElement,refresh=false){
  const controls=this.modelControls.get(root);if(!controls)return;const key=this.modelViewIdentity(root),visible=this.isHermesSurface(root),thread=this.threads.find(t=>t.id===this.activeThreadId);let target:SessionModelTarget|null=null,notice='服务默认；建立远端会话后可读取设置。';
  if(thread&&(thread.storedSessionId||thread.hermesSessionId)){
   notice='会话来源待核对，设置暂不可用。';
   if((thread.adapter==='studio'||thread.adapter==='serve')&&thread.state==='ready'){
    try{const route=resolveThreadRoute(thread),evidence=this.companionEvidence;
     const capability=evidence?.url===this.bridgeUrl&&evidence.token===this.bridgeToken&&evidence.metadata?.capabilities.includes(MODEL_SETTINGS_CAPABILITY);
     if(route&&(route.kind==='legacy'||capability)){
      target={bridgeUrl:route.kind==='legacy'?route.bridgeUrl:this.bridgeUrl,capabilityToken:this.bridgeToken,documentRootId:thread.documentRootId,route,source:{connectionId:thread.connectionId||'',kind:thread.adapter,profile:thread.profile,storedSessionId:thread.storedSessionId||thread.hermesSessionId!,installId:thread.installId??null}};notice='';
     }else if(route)notice='升级配套后可读取会话设置，现有对话可继续使用。';
    }catch{notice='会话原始来源待核对，请刷新连接。';}
   }
  }
  if(thread?.documentRootId!==this.currentDocumentId())target=null;
  controls.setContext({key,visible,target,notice,unverified:target?this.unverifiedModelSettings.has(this.modelRemoteKey(target)??''):false,current:()=>!this.disposed&&root.isConnected&&this.modelControls.get(root)===controls&&this.modelViewIdentity(root)===key},refresh);
 }
 private updateModelLocks(){for(const controls of this.modelControls.values())controls.updateLocks();for(const root of this.chatViews.keys()){const button=root.querySelector<HTMLButtonElement>('[data-action="send-stop"]');if(button)button.disabled=[...this.modelControls.values()].some(control=>control.isSaving);}}
 private mountModelControls(root:HTMLElement,shell:HTMLElement){
  const controls=new SessionModelControls(shell.querySelector<HTMLElement>('[data-model-settings]')!,{
   read:readSessionModelSettings,update:updateSessionModelSettings,
   blocked:()=>this.chatBusy()||this.modelControlsGenerating||Boolean(this.pendingProposal)||Boolean(this.activeDraft?.pending)||this.workController.isTransitioning,
   onBusy:()=>this.updateModelLocks(),
   onRead:(target,settings)=>{this.modelSourceProofs.set(this.modelProofKey(target),this.modelSourceKey({...target,source:settings.source}));for(const panel of this.modelControls.keys())this.syncModelControls(panel);},
   onUnverified:target=>{const key=this.modelSourceKey(target),generation=(this.modelSettingsWrites.get(key)?.generation??0)+1;this.modelSettingsWrites.set(key,{generation,pending:true});this.unverifiedModelSettings.add(key);for(const panel of this.modelControls.keys())this.syncModelControls(panel);return generation;},
   onWriteSettled:(target,generation,verified)=>{const key=this.modelSourceKey(target),write=this.modelSettingsWrites.get(key);if(!write||write.generation!==generation)return;write.pending=false;if(verified)this.unverifiedModelSettings.delete(key);for(const panel of this.modelControls.keys())this.syncModelControls(panel);},
   // Snapshot all known sources: a legacy read may establish its source for the first time only after it returns.
   readGeneration:()=>new Map([...this.modelSettingsWrites].map(([key,write])=>[key,write.pending?null:write.generation])),
   onVerified:(target,started)=>{const key=this.modelSourceKey(target),write=this.modelSettingsWrites.get(key),generation=started.has(key)?started.get(key):0;if(generation===null||write?.pending||generation!==(write?.generation??0))return false;this.unverifiedModelSettings.delete(key);for(const panel of this.modelControls.keys())this.syncModelControls(panel);return true;},
   onSaved:target=>{for(const [panel,other] of this.modelControls){this.syncModelControls(panel);if(other!==controls&&other.target&&this.modelRemoteKey(other.target)===this.modelSourceKey(target))void other.refresh();}}
  });this.modelControls.set(root,controls);
 }
 private sharedSessionCapable(){const evidence=this.companionEvidence;return evidence?.url===this.bridgeUrl&&evidence.token===this.bridgeToken&&evidence.metadata?.capabilities.includes('hermes-shared-session-v1')===true;}
 private chatScopePreparationVersion=0;
 private disposed=false; private preparing=false; private accepting=false; private historyVersion=0; private snapshotVersion=0; private chatReadStatus?:{chatId:string;connection:string;ready:boolean};
  private historyFailure:{workId:string|null;connection:string;chatId:string;documentRootId:string}|null=null;
 private readonly viewCleanup=new Map<HTMLElement,()=>void>();
 private readonly dockRooms = new Map<HTMLElement, DockBotRooms>();
 private activeDraft?: HermesDraft;
 private readerChatRestore?:{workId:string;connection:string;chatId:string;thread:ChatThread;links:ChatLink[];navigation:number};
 private threadWorkId = ''; private threadConnection = ''; private workLoadVersion=0; private newChatBusy=false;
 private readonly sessionRows = new WeakMap<HTMLElement, SessionChoice[]>();
 private readonly statusRetry = new WeakMap<HTMLElement, () => Promise<void>>();
 private readonly operationNotices=new WeakMap<HTMLElement,string>();
 private readonly workStore = new WorkStore({ loadData: key => this.loadData(key), saveData: (key, value) => this.saveData(key, value) });
 private readonly chatViews = new Map<HTMLElement, HTMLElement>();
 private readonly workHost = new SiYuanWorkHost((path, body) => this.api(path, body));
 private readonly workService = new WorkService(this.workHost, this.workStore);
 private readonly focusTimer = new WorkFocusTimer({
  pluginName: this.identity.name,
  storage: this.workflowStorage,
  hasWork: async id => (await this.workStore.listWorksReadOnly(this.workflowStorage)).includes(id)
    && (await this.workHost.getAttrs(id))['custom-ai-work-v0'] === '1',
  onPeriodEnded: typeof showMessage === 'function'
    ? period => showMessage(period === 'focus' ? '本轮专注已完成，可以开始休息。' : '休息结束，可以开始下一轮专注。')
    : undefined,
 });
 private readonly roomTasks=new HermesRoomTasks();
 private actionCenter?:WorkbenchActionCenter;
 private centerTasks():CenterTask[]{
  const reader=this.readerFeature;
  const jobs:CenterTask[]=(reader?.aiTasks()??[]).map(t=>({
   id:t.id,kind:t.kind,title:t.title,location:t.workTitle,state:t.state,detail:t.detail,done:t.done,total:t.total,
   open:t.canOpen===false?undefined:()=>reader!.openAiTask(t.id),
   pause:t.canPause?()=>reader!.pauseAiTask(t.id):undefined,
   resume:t.canResume?()=>reader!.resumeAiTask(t.id):undefined,
   dismiss:t.restored?()=>reader!.dismissAiTask(t.id):undefined,
  }));
  for(const row of this.roomTasks.list())jobs.push({...row,kind:hermesGroupLabel});
  const origins={work:'项目',document:'文档',reader:'阅读'};
  for(const item of this.localChats?.running()??[]){
   jobs.push({id:'model-'+item.id,kind:'模型对话',title:origins[item.kind]+' · '+(item.title||'模型对话 '+item.id),
    state:'running',detail:'等待模型回复',stop:item.stop});
  }
  const connection=this.connectionIdentity();
  for(const activity of this.replyActivities.list(connection)){
   if(activity.acknowledged)continue;
   const {revision,state,target}=activity;
   jobs.push({id:'reply-'+revision,kind:'Hermes',title:target.link.title||'Hermes 对话',
    state:state==='waiting'?'running':state==='review'?'pending':'done',
    detail:state==='waiting'?'Hermes 正在回复':state==='review'?'回到原会话核对回复':'有新回复',
    open:state==='waiting'?undefined:async()=>{
     const row=this.replyActivities.list(this.connectionIdentity()).find(a=>a.revision===revision&&!a.acknowledged);
     if(!row||connection!==this.connectionIdentity())throw Error('会话或连接已变化，请重新打开任务。');
     await this.openReplyActivity(this.showChatDock('work'),row);
    }});
  }
  return jobs;
 }
 private showActions(view:CenterView='actions',ctx?:Parameters<typeof selectedTodoSeed>[1]){
  if(this.disposed)return;
  if(this.actionCenter){this.actionCenter.show(view);return;}
  const panel=foregroundNativeTabPanel(document);
  const scope=this.dockChatScope(document),reader=this.readerFeature;
  const work=scope?.kind==='work'?scope.id:undefined;
  const current=()=>{
   if(this.disposed||foregroundNativeTabPanel(document)!==panel)return false;
   const now=this.dockChatScope(document);
   return now?.kind===scope?.kind&&now?.id===scope?.id;
  };
  const shortcuts:Shortcut[]=[];
  const add=(label:string,hint:string,run:Shortcut['run'],keywords?:string)=>{
   shortcuts.push({label,hint,keywords,run:()=>{
    if(!current())throw Error('当前页面已切换，请重新打开快捷操作。');
    return run();
   }});
  };
  const selection=document.getSelection?.();
  const range=ctx?.range??(selection?.rangeCount===1?selection.getRangeAt(0):undefined);
  if(range&&!range.collapsed){
   const snapshot=range.cloneRange();
   add(taskLabels.fromSelection,'预览后保存',()=>{
    const seed=selectedTodoSeed(this.identity.key,{...ctx,range:snapshot});
    if(!seed.text)throw Error('请选择正文、消息或导图中的文字。');
    this.openTodos(seed);
   },'收集箱 选中文字添加待办');
  }
  if(work&&panel&&reader?.workIdForPanel(panel)===work){
   const shortcut=(label:string,attr:string,keywords?:string)=>{
    const button=panel.querySelector<HTMLButtonElement>('button[data-reader-'+attr+']');
    if(!button||button.hidden||button.disabled||button.getAttribute('aria-pressed')==='true')return;
    add(label,'当前阅读',()=>{
     if(!button.isConnected||!panel.contains(button)||button.disabled||button.hidden)throw Error('阅读内容已更新，请重新选择。');
     button.click();
    },keywords);
   };
   shortcut('原文＋笔记','view="source-notes"','双栏');
   shortcut('原文＋导图','view="source-map"','双栏 画布');
   shortcut('三栏阅读','view="three-column"');
   shortcut('阅读模型','toolbar-model','思考力度 Hermes');
   shortcut('精简笔记','structure','标题');
  }
  add('工作台首页','继续阅读、查看日程和任务',()=>this.openWorkPage({kind:'home'}),'项目首页');
  if(this.canReadInWorkbench())add('书架','查看已加入的书和最近阅读',()=>this.openWorkPage(shelfRoute),'阅读 续读');
  add('今日笔记','在工作台写今天的日记',()=>{void this.openDiary();},'日记 日志 daily note');
  add('日历','安排任务和查看使用记录',()=>this.openCalendar(),'排期 日程 阅读记录 时间 字数 活动 读书 月历');
  add(workListLabel,'查看和筛选所有项目',()=>this.openWorkPage(workListRoute),'管理项目 我的项目 全部项目 工作列表');
  add(taskLabels.tasks,'查看任务列表',()=>this.openTaskList(),'全部待办 任务管理');
  add(taskLabels.inbox,'未分配项目的未完成任务',()=>this.openTodos(),'待办收集箱');
  add(taskLabels.todayTasks,taskLabels.todayHint,()=>this.openTaskList('today'),'今日待办 今日任务');
  add(taskLabels.laterTasks,taskLabels.laterHint,()=>this.openTaskList('later'),'未来待办 待办计划');
  if(work){
   add(taskLabels.work,'当前项目',()=>this.openTodos({workId:work}),'任务');
   add('继续工作对话','Hermes',()=>this.openReaderWorkChat(work,current),'会话 私聊');
   if(reader&&this.canReadInWorkbench())add('阅读资料','当前项目',()=>reader.openWork(work),'读书');
  }
  if(scope){
   add(manageHermesGroupsLabel,'查看和关联群聊',()=>this.openDockRooms(this.showChatDock('work')),'Hermes 房间 Hermes Bot 群聊 打开群聊 进入 Hermes 群聊 读书群 成员 技能');
   add(linkHermesSessionLabel,'查找已有会话',()=>this.associateFromDock(this.showChatDock('work')),'关联已有会话 查找 私聊 群聊');
  }
  add('打开侧栏','工作台快捷入口与对话',()=>this.openWorkspaceSidebar(),'协作侧栏 右侧栏 工作对话');
  if(reader)add(readingWorkLabel,'从项目选择书或文章',()=>reader.open(),'读书 Reader 阅读首页 选择阅读资料');
  if(this.focusShortcut)add(focusLabel,'开始或查看专注',()=>this.focusShortcut?.toggle(),'专注计时');
  add('模型与连接','全局设置',()=>this.openSettings(document.activeElement as HTMLElement||document.body,'agents'),'对话设置 默认模型 思考强度 Codex OpenClaw');
  add(hermesConnectionLabel,'全局设置',()=>this.openSettings(document.activeElement as HTMLElement||document.body,'hermes'),'配对 Hermes 连接设置');
  this.actionCenter=new WorkbenchActionCenter({
   doc:document,name:this.name,shortcuts,
   captureTodo:draft=>{if(current())this.openTodos({draft,compose:true});},
   captureProjectTodo:work?draft=>{
    if(!current())throw Error('当前项目已切换，请重新打开快捷操作。');
    this.openTodos({workId:work,draft,compose:true});
   }:undefined,
   works:async signal=>(await this.selectableWorks(undefined,signal)).filter(w=>!w.unavailable).map(w=>({
    label:w.title,hint:w.id===work?'当前项目':'打开项目',run:()=>this.openWorkPage({kind:'detail',workId:w.id})
   })),
   tasks:()=>this.centerTasks(),restoreTasks:()=>reader?.restoreAiTasks(),
   observe:notify=>{
    const stop=reader?.observeAiTasks(notify),stopChat=this.localChats?.subscribe(notify),stopRooms=this.roomTasks.observe(notify);
    return ()=>{stop?.();stopChat?.();stopRooms();};
   },
   closed:()=>{this.actionCenter=undefined;},
   report:text=>{if(!this.disposed&&typeof showMessage==='function')showMessage(escapeHtml(text),5000,'error');},
  },view);
 }
 private readonly dailyDialog=new AbortController();
 private readonly dailyNotes=new DailyNotes({
  storage:this.workflowStorage,appId:()=>(this.app as any)?.appId||'',
  notebooks:()=>this.workHost.listNotebooks(),
  nativeNotebook:()=>{
   const local=(window as any).siyuan?.storage?.['local-dailynoteid'];
   return isValidDocumentRootId(local)?local:'';
  },
  choose:books=>chooseDailyNotebook(document,this.name,books,this.dailyDialog.signal),
  api:(path,body,signal)=>this.api(path,body,signal),
  open:async id=>{if(!this.disposed)await openTab({app:this.app,doc:{id}});},
  report:message=>{if(!this.disposed)showMessage(escapeHtml(message),5000,'error');},
  changed:()=>this.workTab?.refreshHomeCalendar()
 });
 private diaryConnecting=true;
 private readonly diaryTags=new DiaryTags({
  connecting:()=>this.diaryConnecting||!!this.resumePrivateStartup,
  storage:this.workflowStorage,
  native:new DiaryNative((path,body,signal)=>this.api(path,body,signal)),
  verify:async ref=>(await this.dailyNotes.resolve(ref.day,'existing',()=>!this.disposed,ref.book))?.id===ref.id,
  generate:(id,choice,paragraphs,signal)=>this.todoAssistant(id).diaryTags(choice,paragraphs,signal),
  report:message=>{if(!this.disposed&&typeof showMessage==='function')showMessage(escapeHtml(message),5000,'error');}
 });
 private async openDiary(day=diaryToday(),existing=false){
  if(this.disposed||!this.workTab)return false;
  try{await this.openWorkPage({kind:'home',diary:{day,existing}});return true;}
  catch{showMessage('暂时无法打开工作台，请稍后重试。',4000,'error');return false;}
 }
 private readonly dailyLinks={
  dates:(start:string,end:string)=>this.dailyNotes.dates(start,end),
  openExisting:(day:string,current:()=>boolean)=>current()?this.openDiary(day,true):Promise.resolve(false)
 };
 private readonly calendarHistory=new CalendarHistory(this.workflowStorage);
 private calendarUsage?:CalendarUsage;
 private calendarPanel?:CalendarPanel;
 private taskEditor?:CalendarPanel;
 private readonly editTask=(id:string,group?:WorkGroupScope,changed?:()=>void)=>{
  if(this.disposed||!this.calendarUsage)return;
  if(this.taskEditor){this.taskEditor.focus();return;}
  this.taskEditor=new CalendarPanel({...this.calendarOptions(document),plan:true,
   intent:{kind:'edit',id,group,fromTask:true},
   closed:()=>{this.taskEditor=undefined;},
   tasksChanged:()=>{if(!this.disposed){if(changed)changed();else this.workTab?.refreshHomeTodos(false,true);}},
   addTask:()=>{}
  });
 };
 private setupCalendar(){
  let preferences;
  try{
   const config=(window as any).siyuan?.config;
   const dir=config?.system?.workspaceDir;
   if(dir)preferences={storage:window.localStorage,key:'hwb-calendar-'+journalId([this.name,dir,config?.user?.userId??''])};
  }catch{/* Session controls remain usable if persistent settings are unavailable. */}
  this.calendarUsage=new CalendarUsage({doc:document,editor:()=>this.currentEditor(),history:this.calendarHistory,preferences});
 }
 // Verify just the owning root for a write. A group may have changed in
 // another window since the user opened the calendar or started a draft.
 private readonly verifyGroupWork=async(id:string,group:WorkGroupScope):Promise<boolean>=>{
  if(this.disposed||!isValidDocumentRootId(id)||!group.works.has(id))return false;
  const attrs=await this.workHost.getAttrs(id);
  if(this.disposed||attrs['custom-ai-work-v0']!=='1'||(Object.hasOwn(attrs,'id')&&attrs.id!==id))return false;
  return group.name ? readGroup(attrs)===group.name : !attrs[groupAttribute];
 };
 private calendarOptions(doc:Document):Pick<ConstructorParameters<typeof CalendarPanel>[0],'doc'|'name'|'usage'|'todos'|'history'|'works'|'projectNames'|'verifyGroupWork'|'taskColors'|'taskFocus'|'openTask'|'editTask'|'openSource'|'open'|'dailyNotes'>{
  this.projectColors.attach(doc);this.taskColors.attach(doc);
  return {name:this.name,doc,taskColors:this.taskColors,dailyNotes:this.dailyLinks,usage:this.calendarUsage!,todos:this.todoService,taskFocus:this.taskFocus,history:this.calendarHistory,projectNames:()=>this.workTab?.projectNames?.(),works:id=>this.taskProjects(id),verifyGroupWork:this.verifyGroupWork,
   openSource:async(id,current)=>{
    if(!await this.todoService.kernel.document(id))throw Error('来源已移动或暂时无法访问。');
    if(!this.disposed&&current())await openTab({app:this.app,doc:{id,action:['cb-get-focus']}});
   },
   editTask:this.editTask,
   openTask:async(id,current)=>{
    if(!await this.todoService.kernel.get(id))throw Error('任务已移除');
    if(!this.disposed&&current())await openTab({app:this.app,doc:{id,action:['cb-get-focus']}});
   },
   open:async(entry,current)=>{
    const valid=()=>!this.disposed&&current();
    if(!valid())return;
    if(entry.kind==='reading'){
     if(!this.readerFeature||!this.canReadInWorkbench())throw Error('阅读页暂不可用');
     await this.readerFeature.reopenReadingActivity(entry,valid);
    }else{
     if(!await this.workHost.getDocumentPath(entry.sourceId))throw Error('文档已移除');
     if(valid())await openTab({app:this.app,doc:{id:entry.sourceId}});
    }
   }
  };
 }
 private openCalendar(day?:string,plan=true,intent?:PlanIntent){
  if(this.disposed||!this.calendarUsage)return;
  if(this.calendarPanel){this.calendarPanel.focus();return;}
  if(!day&&plan&&!intent&&this.workTab?.focusScene?.('calendar'))return;
  const home=this.workTab?.calendarSelection?.();
  if(home&&!day&&plan&&!intent){
   day=home.day;plan=home.planning;intent={kind:'browse',view:home.view,category:home.category,group:home.group};
  }
  const browse=home&&day&&(!intent||intent.kind==='browse'||intent.kind==='day');
  let savedDay:string|undefined;
  this.calendarPanel=new CalendarPanel({...this.calendarOptions(document),initialDay:day,plan,intent,
   openProjectTimeline:this.workTab?(workId,day)=>{
    const panel=this.calendarPanel;if(!panel||this.disposed)return;
    const {view,category}=panel.snapshot();
    panel.dispose(false);
    void this.openWorkPage({kind:'detail',workId,section:'timeline',fromCalendar:{day,view,category,group:intent?.group?.name}})
      .catch(()=>{if(!this.disposed)showMessage('无法打开项目时间线，请从项目列表重试。',4000,'error');});
   }:undefined,
   tasksChanged:activityChanged=>this.workTab?.refreshHomeTodos(false,!activityChanged,savedDay),
   closed:(selected,changed,category,writing)=>{
    this.calendarPanel=undefined;
    if(day&&plan)savedDay=selected;
    if(browse&&this.workTab?.calendarSelection?.()?.group===home.group)
      this.workTab?.restoreCalendar(selected,category,changed,!!writing);
    else if(changed)this.workTab?.refreshHomeCalendar();
   },
   addTask:(selected,category)=>this.openTodos({compose:true,dueDay:selected,category,group:intent?.group}),
  });
 }
 private todoPanel?:TodoPanel;
 private todoDaily?:TodoDaily;
 private savedTodoFilters?:SavedFilters;
 private todoAlarms?:TodoAlarms;
 private readonly todoService=new TodoService(this.workflowStorage,new SiyuanTodoKernel(),undefined,{
  listNotebooks:()=>this.workHost.listNotebooks(),
  searchDocuments:(term,books)=>this.workHost.searchDocuments(term,books),
  open:async id=>{if(!this.disposed)await openTab({app:this.app,doc:{id,action:['cb-get-focus']}});}
 });
 private readonly taskFocus=new TaskFocusController(this.focusTimer,this.todoService);
 private todoConnection(){
  return {bridgeUrl:this.bridgeUrl,capabilityToken:this.disposed||this.settingsSaving||this.lastSettingsSaveOutcome==='unknown'?undefined:this.bridgeToken};
 }
 private readonly todoHermes=new TodoHermes(()=>({...this.todoConnection(),chatLinks:()=>this.workStore.listAllChatsReadOnly(this.workflowStorage)}));
 private screenshots?:ScreenshotController;
 private finishTagManager?:()=>void;
 private manageCaptureTags():Promise<void>{
  if(this.disposed||this.finishTagManager)return Promise.reject(Error('当前无法打开标签管理。'));
  return new Promise((resolve,reject)=>{
   const host=document.createElement('div');
   markPluginRoot(host,this.name);document.body.append(host);
   const finish=()=>{host.remove();this.finishTagManager=undefined;resolve();};
   this.finishTagManager=finish;
   try{
    this.taskColors.attach(document);
    openTaskColors(host,this.taskColors,[],undefined,undefined,false,undefined,finish);
   }catch(error){host.remove();this.finishTagManager=undefined;reject(error);}
  });
 }
 private startScreenshots(){
  if(this.screenshots||typeof window==='undefined'||this.disposed)return;
  this.screenshots=new ScreenshotController({
   window,name:this.identity.name,service:this.todoService,assistant:id=>this.todoAssistant(id),
   projects:async(signal,id)=>{
    const ids=await this.workStore.listWorksReadOnly(this.workflowStorage);
    const works=await this.workHost.selectableWorks(id?ids.filter(i=>i===id):ids,signal,true);
    return works.filter(p=>!p.unavailable&&!p.closed&&!(p.completed&&this.projectVisibility.hidden))
      .map(p=>({id:p.id,name:p.title,group:p.group}));
   },
   tags:()=>this.taskColors.directory(true),
   checkTag:name=>this.taskColors.checkTag(name),
   manageTags:()=>this.manageCaptureTags(),
   tagColor:name=>this.taskColors.tint(name),
   openTask:async id=>{if(!this.disposed)await openTab({app:this.app,doc:{id,action:['cb-get-focus']}});},
   changed:()=>{if(!this.disposed)this.workTab?.refreshHomeTodos(false,true)},
   report:text=>{if(!this.disposed&&typeof showMessage==='function')showMessage(text,5000,'error')}
  });
  this.screenshots.start();
 }
 private todoAssistant(documentRootId?:string){return new TodoAssistant(()=>({...this.todoConnection(),documentRootId}));}
 private dailyReminders(){
  if(this.todoDaily)return this.todoDaily;
  let storage:Storage|undefined,scope='';
  try{
   const config=(window as any).siyuan?.config;
   const dir=config?.system?.workspaceDir;
   if(typeof dir==='string'&&dir){
    scope=journalId([this.name,dir,config?.user?.userId??'']);
    this.taskColors.connect(window,scope);
    storage=window.localStorage;
   }
  }catch{/* Private or unavailable browser storage must never enable delivery. */}
  const daily=new TodoDaily({
    key:'hermes-todo-day-'+scope,storage,api:this.todoService,
    local:text=>{if(!this.disposed&&typeof showMessage==='function')showMessage(escapeHtml(text).replace(/\n/g,'<br>'),18000);},
    brief:(root,model,rows,today,signal)=>this.todoAssistant(root).brief(model,rows,today,signal),
    send:(target,message,signal)=>this.todoHermes.send(target,message,signal),
  });
  if(storage){
   this.savedTodoFilters=new SavedFilters(storage,'hwb-todo-filters-'+scope);
   daily.start(window);
   this.todoAlarms=new TodoAlarms({key:'hermes-todo-alarms-'+scope,name:this.name,storage,api:this.todoService,
    listen:this.listenTaskBlocks,
    editTask:async id=>this.editTask(id)
   });
   this.todoService.onCompleted=(id,old)=>this.todoAlarms?.completed(id,old);
   this.todoService.onChanged=state=>this.todoAlarms?.changed(state);
   this.todoAlarms.start(window);
  }
  return this.todoDaily=daily;
 }
 private unbindPickerBounds?:()=>void;
 private unbindTodos?:()=>void;
 private openTaskList(view:'all'|'today'|'later'='all',dockDocument?:Document){
  if(this.disposed)return;
  const home=this.workTab?.calendarSelection?.();
  if(dockDocument){
   // A foreground Work tab can change while a different chat keeps its draft.
   const panel=foregroundNativeTabPanel(dockDocument);
   const visibleWork=panel&&(this.workTab?.workIdForPanel(panel)??this.readerFeature?.workIdForPanel(panel));
   const workId=visibleWork??(panel&&home?null:this.workController.currentWorkId);
   if(workId)return this.openTodos({workId});
  }
  if(view==='all'&&this.workTab?.focusScene?.('tasks'))return;
  this.openTodos({view,...home?.group&&{group:home.group},...home?.category!==undefined&&{category:home.category}});
 }
 private readonly listenTaskBlocks=(fn:(event:CustomEvent)=>void)=>{
  this.eventBus.on('ws-main',fn);
  return ()=>this.eventBus.off('ws-main',fn);
 };
 private todoOptions(doc:Document):ConstructorParameters<typeof TodoPanel>[1]{
  this.projectColors.attach(doc);this.taskColors.attach(doc);
  return {
   taskColors:this.taskColors,taskFocus:this.taskFocus,
   taskFocusMs:id=>this.focusTimer.taskFocusMs(id),
   tools:{daily:this.dailyReminders(),hermes:this.todoHermes,assistant:root=>this.todoAssistant(root)},
   savedFilters:this.savedTodoFilters,
   name:this.name,doc,works:id=>this.taskProjects(id),verifyGroupWork:this.verifyGroupWork,
   openBlock:async id=>{if(!this.disposed)await openTab({app:this.app,doc:{id,action:['cb-get-focus']}});},
   viewTask:(id,changed)=>this.editTask(id,undefined,changed),
   listen:this.listenTaskBlocks
  };
 }
 private openTodos(seed:TodoSeed={}):void {
  if(this.disposed)return;
  if(this.todoPanel){this.todoPanel.focus();return;}
  if(!Object.keys(seed).length&&this.workTab?.focusScene?.('inbox'))return;
  const active=!seed.documentId && !seed.workId && !seed.text && foregroundNativeEditorPanel(document);
  if(active)seed={...seed,documentId:this.currentDocumentId()};
  this.todoPanel=new TodoPanel(this.todoService,this.todoOptions(document),seed,(added?:boolean)=>{
   this.todoPanel=undefined;
   if(added||!seed.compose)this.workTab?.refreshHomeTodos(added,!!seed.compose);
   if(seed.dueDay&&!this.workTab?.focusScene?.('calendar')){
    queueMicrotask(()=>this.openCalendar(seed.dueDay,false,{kind:'browse',category:seed.category,group:seed.group}));
   }
  });
 }
 private readonly taskReader = new NativeTaskReader();
 private readonly documentTaskLinks=new DocumentTaskLinks({loadData:key=>this.loadData(key),saveData:(key,value)=>this.saveData(key,value)});
 private readonly readerKernel=new ReaderKernel();
 private readonly readerDocuments=new ReaderWorkDocuments(this.readerKernel);
 private readonly originalDescendants=(id:string)=>this.supportsReaderKernel()?this.readerDocuments.list(id):this.workHost.listDescendantDocuments(id);
 private readonly catalogOriginals=(ids:string[])=>this.readerDocuments.readableDocuments(ids,this.supportsReaderKernel()?undefined:(path,body)=>this.api(path,body??{}));
 private readonly readerWorkContext=new ReaderWorkContext({taskIntegration,store:this.workStore,service:this.workService,host:this.workHost,taskReader:this.taskReader,taskLinks:this.documentTaskLinks,descendants:this.originalDescendants,readablePaths:ids=>this.readerDocuments.readablePaths(ids)});
 private readonly readingShelf=new ReadingShelf(this.workflowStorage,
  id=>this.readerFeature!.savedShelfPosition(id),ids=>this.readerKernel.read.readDocumentAttrs(ids),{
   works:()=>this.workStore.listWorksReadOnly(this.workflowStorage),
   names:ids=>this.readerDocuments.readablePaths(ids,undefined,'shelf')
  });
 private readonly readerLibrary=new ReaderLibrary({storage:this.workflowStorage,kernel:this.readerKernel});
 private readonly workMaterials=new WorkMaterials({storage:this.workflowStorage,inventory:{readableDocuments:this.catalogOriginals,sourcesWithReaderRecords:ids=>this.readerDocuments.sourcesWithReaderRecords(ids),sourcesWithPdfAttachments:ids=>this.readerDocuments.sourcesWithPdfAttachments(ids)},
  library:this.readerLibrary,context:this.readerWorkContext,canInspectReader:()=>this.supportsReaderKernel(),
  hasWork:async id=>(await this.workStore.listWorksReadOnly(this.workflowStorage)).includes(id)});
 private readonly documentAssociations=new DocumentAssociations({currentDocumentId:()=>this.currentDocumentId(),isBusy:()=>this.disposed||this.chatBusy()||Boolean(this.pendingProposal)||this.workController.isTransitioning,taskLinks:this.documentTaskLinks,taskReader:this.taskReader,store:this.workStore,host:this.workHost,service:this.workService});
 private readonly documentPanels=new Map<HTMLElement,DocumentAssociationPanel>();
 // The first dock activation can remove the active window marker before
 // SiYuan creates the dock. Retain only a weak anchor for that split.
 private dockOrigin?:WeakRef<HTMLElement>;
 private rememberDockWindow(){
  const panel=foregroundNativeTabPanel(document);
  this.dockOrigin=panel?new WeakRef(panel):undefined;
 }
 // Chromium focuses the option inside an open picker. Keep its navigation keys
 // out of enclosing dialogs, including their document-level Escape handlers.
 private readonly onPickerKey=(event:KeyboardEvent)=>{
  const option=event.target as Element|null;
  if(option?.tagName!=='OPTION'||!['Escape','Enter',' ','ArrowDown','ArrowUp','Home','End','PageDown','PageUp'].includes(event.key))return;
  if(option.closest<HTMLElement>('[data-hermes-plugin]')?.dataset.hermesPlugin===this.identity.key&&option.closest(dropdown))
   event.stopPropagation();
 };
 private readonly onDockPointer=(event:Event)=>{
  if(this.dockNavigation.size)return;
  const target=(event.target as Element)?.closest?.<HTMLElement>('.dock__item[data-type]');
  if(target?.dataset.type===this.identity.dockId)this.rememberDockWindow();
 };
 private readonly sidebars=new ReadingSidebars(()=>this.showChatDock());
 private readonly dockNavigation=new Map<HTMLElement,WorkDockNavigation>();
 private readonly openWorkbenchTab:typeof openTab=async options=>{
  try{
   const tab=await openTab(options);
   for(const nav of this.dockNavigation.values())nav.nativeOpened(tab?.panelElement);
   return tab;
  }catch(error){
   for(const nav of this.dockNavigation.values())nav.sync();
   throw error;
  }
 };
 private readonly workCreator = new WorkCreator(this.workHost,this.workStore,this.workService,this.taskReader,{taskIntegration});
 private readonly workCreateForm = new WorkCreateForm(this.workCreator,id=>this.openWorkPage({kind:'detail',workId:id}),()=>this.readWorkNotebookSetting(),async id=>{if(!(await this.workHost.getDocumentPath(id)))throw new Error('问题文档不存在或暂不可读取');await openTab({app:this.app,doc:{id}});},this.name,id=>this.workTab?.createdWork(id),workId=>this.openTodos({workId,compose:true}),this.projectColors);
  private readonly workGoalForm = new WorkGoalForm(this.workCreator,async()=>{this.workTab?.refresh();},this.name,async id=>{
  if(!await this.workHost.getDocumentPath(id))throw Error('项目主文档已移除或暂时无法读取。');
  if(!this.disposed)await openTab({app:this.app,doc:{id}});
 });
 private workTab?: WorkNativeTab;
 private readerFeature?: ReaderFeature;
 private settingsDialog?: SettingsDialog;
 private readonly desktopBridge=new DesktopBridge(this.name);
 // The alternate capability belongs to this machine. Keep the original
 // address and pairing on disk, even while using the embedded companion.
 private managedEndpoint?:string;
 private privateDesktop?:{id:string;sourceUrl:string;sourceToken:string;pairingOrigin?:string};
 private rejectedPairing?:string;
 private recoverLocalDesktop=false;
 private desktopRetry?:ReturnType<typeof setTimeout>;
 private resumePrivateStartup?:()=>Promise<void>;
 private pendingDesktop?:{report:BridgeInspection;id:string;offeredInstall?:string;resume:()=>Promise<void>};
 private settingsSaving=false;
 private lastSettingsInspection:BridgeInspection|null=null;
 // Local-only scope evidence; credentials never enter inspection reports or presentation.
 private settingsInspectionScopes=new WeakMap<BridgeInspection,{url:string;token:string;connectionId:string|undefined}>();
 private lastSettingsSaveOutcome:BridgeInspection['saveOutcome'];
 private settingsReportVersion=0;
 private lastSettingsReportVersion=0;
 private lastVerifiedSettingsWriteVersion=0;
 private chatConnectionVersion=0;
 private defaultWorkNotebookId='';
 private readonly quickPickers=new Map<HTMLElement,WorkQuickPicker>();
 private readonly workCatalog = new WorkCatalog({taskIntegration,store:this.workStore,sessionTitles:(id,links)=>this.listSessionChats(id,links),host:this.workHost,service:this.workService,
  materials:this.workMaterials,originalDescendants:this.originalDescendants,
  readableDocuments:this.catalogOriginals,canOpenReader:()=>this.canReadInWorkbench()});
 private readonly workController: WorkController = new WorkController({ taskIntegration, host: this.workHost, store: this.workStore, service: this.workService, taskReader: this.taskReader,
   currentDocumentId: () => this.currentDocumentId(), currentFocusBlockId: () => this.currentFocusBlockId(), currentChatId: () => this.activeThreadId || null,
   currentConnection:()=>this.connectionIdentity(),
   currentChat: (): { title: string; linked: boolean } | null => { const active=this.threads.find(thread=>thread.id===this.activeThreadId); return active ? { title:active.title||'当前对话', linked:Boolean(active.connectionId) } : null; },
   onOpenPage: route => { void this.openWorkPage(route); },
   onBeginCreate: id=>this.createWorkFromDock(id,'current'),
   onContextChanged: choice => {if(this.activeDraft)this.activeDraft.context=choice;},
   isBusy: () => this.chatBusy(), hasPendingWrite: () => Boolean(this.pendingProposal),
   canBrowseDocuments: () => this.activeRunPhase==='submitting' && Boolean(this.abortController) && !this.preparing && !this.accepting && !this.settingsSaving,
   openDocument: (id, focus) => openTab({ app: this.app, doc: { id: focus || id, action: focus ? ['cb-get-focus'] : [] } }),
   onWorkChanged: async id => { this.dockNavigation.forEach(nav=>nav.sync());await this.onWorkChanged(id); }, onLinkCurrentChat: () => this.linkCurrentChat(), status: message => this.chatViews.forEach((_view,root) => this.setStatus(root, message)) });
 private readonly attachEditor=(event:CustomEvent<{protyle?:{element?:Element;block?:{rootID?:string}}}>)=>{
  const native=event.detail?.protyle,root=native?.element;
  this.observer?.watch(root);
  if(root&&!root.closest('.hermes-reader')&&root===foregroundNativeEditorPanel(document))this.calendarUsage?.switched(native);
 };
 private readonly releaseEditor=(event:CustomEvent<{protyle?:{element?:Element}}>)=>{
  const root=event.detail?.protyle?.element;
  this.calendarUsage?.release(root);this.observer?.release(root);
 };
 private readonly onProtyleSwitch = (event?:CustomEvent<{protyle?:{element?:Element}}>) => {
  const editor=event?.detail?.protyle?.element;
  if((editor||document.activeElement)?.closest('.hermes-reader'))return;
  this.observer?.watch(editor);
  this.calendarUsage?.switched(event?.detail?.protyle);
  this.documentPanels.forEach(panel=>panel.documentChanged());this.knowledgePanels.forEach(panel=>panel.documentChanged());void this.workController.refreshFromEditor().then(() => {this.dockNavigation.forEach(nav=>nav.sync());}); };
 private readonly onEditorActivity = (event: Event) => { this.calendarUsage?.activity(event.target);const editor=(event.target as Element)?.closest?.('.protyle');if(editor&&!editor.closest('.hermes-reader')){this.observer?.watch(editor);this.workController.noteFocus();} };
 onload():void {
  this.todoService.checkTag=name=>this.taskColors.checkTag(name);
  this.todoService.rememberTags=names=>this.taskColors.remember(names);
  this.setupCalendar();
  void this.diaryTags.start().catch(()=>{if(!this.disposed&&typeof showMessage==='function')showMessage('提炼队列读取失败，请检查今日笔记设置。',5000,'error');});
  void this.chatPreferences.load().catch(()=>{});
  this.todoService.captureCompletion=id=>{
   const finish=this.taskFocus.captureCompletion(id);
   if(!finish)return;
   return async()=>{
    try{await finish();}
    catch{
     if(!this.disposed&&typeof showMessage==='function')
      showMessage('任务已更新，专注状态可能已变化，请核对顶部番茄钟。',5000,'info');
    }
   };
  };
  try {
   this.readerFeature=new ReaderFeature({
    openShelf:this.supportsReaderKernel()?()=>this.openWorkPage(shelfRoute):undefined,
    onShelfReading:entry=>this.readingShelf.remember(entry),bookShelf:this.readingShelf,
    onReadingActivity:(entry,root)=>this.calendarUsage?.reading(entry,root),
    plugin:this,library:this.readerLibrary,storage:this.workflowStorage,focusTimer:this.focusTimer,sidebars:this.sidebars,
    ai:{preferredConnection:choices=>{
     const id=this.confirmedConnectionId;
     if(!id||id!==this.selectedConnectionId)return;
     return this.connectionViews.find(view=>view.id===id)??choices.find(view=>view.id===id);
    },botRooms:(id,current,signal,local)=>this.hermesRoomPort({workId:id},current,signal,local),work:this.workStore.checkedChatPort(this.workflowStorage),pending:this.workStore.pendingPort(this.workflowStorage),config:()=>this.catalogConnection()},
    workContext:this.readerWorkContext,taskLabels:ids=>this.readerDocuments.readablePaths(ids),pdfSources:ids=>this.readerDocuments.sourcesWithPdfAttachments(ids),
    manageWorks:()=>this.openWorkPage(workListRoute),
    defaultChatMode:workId=>this.chatPreferences.mode({kind:'work',id:workId}),
    openAgentSettings:(source,id)=>this.openSettings(source,'agents',undefined,{kind:'work',id}),
    openModelChat:(host,context)=>this.openOrdinaryChat(host,context),
    onModelProvidersChanged:()=>this.refreshModelChatPanels(),
    readModelAnswer:(scope,chatId,messageId,sourceId)=>this.ordinaryChatService().answer(scope,chatId,messageId,sourceId),
    openWorkChat:(id,current)=>this.openReaderWorkChat(id,current),
    openWorkDetail:async(id,current)=>{if(current()&&!this.disposed)await this.openWorkPage({kind:'detail',workId:id});},
    openActions:view=>this.showActions(view),
    openWorkTodos:async(id,current)=>{if(current())this.openTodos({workId:id});},
    addReadingTask:async(workId,draft,blockId,current)=>{
     if(current()&&!this.disposed)this.openTodos({workId,compose:true,draft,blockId});
    },
    listGenerationWorks:id=>this.selectableWorks(id),
    openConnectionSettings:(source,onReturn)=>this.openSettings(source,'hermes',onReturn),currentDocumentId:()=>this.currentDocumentId(),
    sdk:{openTab:this.openWorkbenchTab,createProtyle:(element,options)=>new Protyle(this.app,element,options)}
   });
  }catch(error){console.error('Reader initialization failed',error);}
  this.addCommand?.({langKey:this.identity.key+'-quick-actions',langText:'快捷操作 · '+this.identity.displayName,hotkey:'⌥⇧K',callback:(ctx?:Parameters<typeof selectedTodoSeed>[1])=>this.showActions('actions',ctx)});
  this.addCommand?.({langKey:this.identity.key+'-ai-tasks',langText:'AI 任务 · '+this.identity.displayName,callback:()=>this.showActions('tasks')});
  this.addCommand?.({langKey:this.identity.key+'-sidebar',langText:'打开侧栏 · '+this.identity.displayName,callback:()=>this.openWorkspaceSidebar()});
  for(const [key,,label] of dockDestinations)this.addCommand?.({
   langKey:this.identity.key+'-'+key,langText:label+' · '+this.identity.displayName,callback:()=>this.openDestination(key)
  });
  this.dailyReminders();
  this.unbindPickerBounds=bindPickerBounds(document,this.identity.key);
  this.unbindTodos=bindTodoCapture(this,seed=>this.openTodos(seed));
  this.workTab=new WorkNativeTab(this,this.openWorkbenchTab,(element,context,editors)=>this.mountWorkPage(element,context,editors),getAllTabs,{taskIntegration});
  this.addIcons(`<symbol id="${this.identity.iconId}" viewBox="0 0 32 32"><path d="M6 5h4v9h12V5h4v22h-4v-9H10v9H6V5Z"/><path d="m27 1 1 2 2 1-2 1-1 2-1-2-2-1 2-1 1-2Z"/></symbol><symbol id="${this.identity.todosIconId}" viewBox="0 0 32 32"><path fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" d="m4 9 3 3 6-7m4 4h11M4 22l3 3 6-7m4 4h11"/></symbol><symbol id="${this.identity.focusIconId}" viewBox="0 0 32 32"><g fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><circle cx="16" cy="18" r="10.5"/><path d="M13 3h6m-3 1v3m8 3 2-2m-10 5v5l3 2"/></g></symbol>`);
  const style=document.createElement('style');
  style.textContent=scopePluginStyles([CSS,modelChatStyles,WORK_CSS,WORK_PAGE_CSS,FOCUS_PANEL_CSS,FOCUS_SHORTCUT_CSS,WORK_CREATE_CSS,REPLY_ACTIVITY_CSS,REFERENCE_PREVIEW_CSS,knowledgePanelCss,REPLY_SYNC_CSS].join('\n'),this.name);
  document.head.appendChild(style);this.styleElement=style;
  this.reconnectController=new ReconnectController({
   hasToken:()=>Boolean(this.bridgeToken),refresh:()=>this.syncHermesSessions(),
   shouldRetry:error=>interruptedRead(error)||error instanceof BridgeError&&
    (error.code==='service_offline'||[408,429,502,503,504].includes(error.status)),
   onFailure:error=>this.updateConnectionUI(false,error),onSuccess:()=>this.updateConnectionUI(true)
  });
  const plugin=this;
  window.addEventListener('keydown',this.onPickerKey,true);
  document.addEventListener('pointerdown',this.onDockPointer,true);
  this.dock=this.addDock({
   config:{position:'RightTop',size:{width:360,height:360},title:this.identity.dockTitle,icon:this.identity.iconId},
   data:{},type:this.identity.dockType,
   init:function(this:any){plugin.render(this.element);},destroy:function(this:any){plugin.disposeChatView(this.element);}
  });
  window.addEventListener('focus',this.checkLocalOwner);
  window.addEventListener('online',this.checkLocalOwner);
  document.addEventListener('visibilitychange',this.onConnectionVisibility);
  void this.restoreConnectionSettings().catch(error=>this.updateConnectionUI(false,error)).finally(()=>{this.diaryConnecting=false;});
  this.observer=new RecentEditorObserver(records=>{
   this.recentBlockIds=recentEditorBlocks(records,this.recentBlockIds);
  },document);
  this.eventBus.on('loaded-protyle-static',this.attachEditor);
  this.eventBus.on('loaded-protyle-dynamic',this.attachEditor);
  this.eventBus.on('destroy-protyle',this.releaseEditor);
  this.eventBus.on('switch-protyle',this.onProtyleSwitch);
  document.addEventListener('pointerup',this.onEditorActivity,true);document.addEventListener('keyup',this.onEditorActivity,true);
  window.setTimeout(()=>{if(!this.disposed)void this.workController.refreshFromEditor();},0);
 }
 onLayoutReady():void {
  if(this.disposed)return;
  this.startScreenshots();
  if(!this.removeQuickRail&&typeof document!=='undefined')
   this.removeQuickRail=mountQuickRail(document,this.identity.key,key=>this.openDestination(key),key=>this.shortcutLabel(key));
  // The original Work toolbar occupied SiYuan's implicit slot zero. Its saved visibility and order use that slot.
  if(!this.workToolbarAdded){
   const entry={id:this.identity.workToolbarId,icon:this.identity.iconId,title:this.identity.displayName+' · 工作台首页',position:'right' as const,callback:()=>{void this.openWorkPage({kind:'home'});}};
   this.addTopBar(entry);
   this.workToolbarAdded=true;
  }
  if(!this.todosToolbarAdded){
   const entry={id:this.identity.todosToolbarId,icon:this.identity.todosIconId,title:this.identity.displayName+' · '+taskLabels.tasks,
    position:'right' as const,callback:()=>this.openTaskList()};
   this.addTopBar(entry);
   this.todosToolbarAdded=true;
  }
  try{this.readerFeature?.onLayoutReady();}catch(error){console.error('Reader topbar initialization failed',error);}
  if(!this.focusToolbarAdded){
   const entry={id:this.identity.focusToolbarId,icon:this.identity.focusIconId,title:focusLabel,position:'right' as const,callback:()=>this.focusShortcut?.toggle()};
   const launcher=this.addTopBar(entry);
   this.focusToolbarAdded=true;
   if(launcher?.nodeType===1)this.focusShortcut=new WorkFocusShortcut(launcher,this.focusTimer,{
    pluginName:this.identity.name,listWorks:()=>this.selectableWorks(),contextWork:()=>this.focusContextWork(launcher.ownerDocument),
   });
  }
 }
 private async taskProjects(id?:string){
  const works=await this.selectableWorks(id);
  return this.projectVisibility.hidden?works:works.map(row=>row.completed?{id:row.id,title:row.title}:row);
 }
 private async selectableWorks(workId?:string,signal?:AbortSignal){
  const ids=await this.workStore.listWorksReadOnly(this.workflowStorage);
  return this.workHost.selectableWorks(workId?ids.filter(id=>id===workId):ids,signal);
 }
 private focusContextWork(doc:Document):string|null {
  const panel=foregroundNativeTabPanel(doc);
  if(!panel)return null;
  const work=this.readerFeature?.workIdForPanel(panel)??this.workTab?.workIdForPanel(panel);
  if(work)return work;
  if(!panel.matches('.protyle')||panel.closest('.hermes-reader'))return null;
  const current=this.currentEditor()?.protyle, id=current?.block?.rootID;
  if(!isValidDocumentRootId(id)||!current?.element||!panel.contains(current.element))return null;
  // The toolbar will only select the document itself when it is a registered Work.
  return this.workController.focusWorkForDocument(id)??id;
 }
 onunload():Promise<void>{
  this.screenshots?.dispose();this.screenshots=undefined;this.finishTagManager?.();
  this.removeQuickRail?.();this.removeQuickRail=undefined;
  this.projectColors.dispose();this.taskColors.dispose();
  if(typeof document!=='undefined'){cancelDecision(document);clearTaskReceipt(document,this.name);}
  const modelDrafts=Promise.allSettled([...this.modelChatPanels].map(panel=>panel.flushDraft()));
  this.actionCenter?.dispose();this.roomTasks.dispose();
  this.todoService.captureCompletion=undefined;this.taskFocus.dispose();
  this.todoService.onCompleted=undefined;
  this.todoService.onChanged=undefined;this.todoAlarms?.dispose();this.todoAlarms=undefined;
  this.todoDaily?.dispose();this.todoDaily=undefined;
  this.unbindPickerBounds?.();this.unbindPickerBounds=undefined;
  this.unbindTodos?.();this.unbindTodos=undefined;
  this.diaryTags.dispose();this.dailyDialog.abort();this.dailyNotes.dispose();
  this.taskEditor?.dispose(false);this.calendarPanel?.dispose(false);this.calendarUsage?.dispose();this.calendarUsage=undefined;
  const calendarUnload=this.calendarHistory.dispose();
  const todoUnload=this.todoPanel?.dispose();
  const readerUnload=this.readerFeature?.unload();this.readerFeature=undefined;
  window.removeEventListener('focus',this.checkLocalOwner);
  window.removeEventListener('online',this.checkLocalOwner);
  document.removeEventListener('visibilitychange',this.onConnectionVisibility);
  clearTimeout(this.desktopRetry);this.pendingDesktop=undefined;this.resumePrivateStartup=undefined;
  this.disposed=true;this.lastCatalogWake=undefined;this.modelChatProviders?.close();this.replySync.dispose();this.settingsDialog?.dispose();++this.workLoadVersion;++this.historyVersion;
  this.closeAssociation();this.workCreateForm.dispose();this.workGoalForm.dispose();
  this.workTab?.dispose();this.workTab=undefined;this.reconnectController?.unload();this.observer?.disconnect();this.styleElement?.remove();
  this.focusShortcut?.dispose();this.focusShortcut=undefined;this.focusTimer.dispose();
  window.removeEventListener('keydown',this.onPickerKey,true);
  document.removeEventListener('pointerdown',this.onDockPointer,true);
  this.eventBus.off('loaded-protyle-static',this.attachEditor);
  this.eventBus.off('loaded-protyle-dynamic',this.attachEditor);
  this.eventBus.off('destroy-protyle',this.releaseEditor);
  this.eventBus.off('switch-protyle',this.onProtyleSwitch);
  document.removeEventListener('pointerup',this.onEditorActivity,true);document.removeEventListener('keyup',this.onEditorActivity,true);
  const resume=this.workController.flushResume();
  this.workController.detach();
  for(const root of [...this.dockNavigation.keys()])this.disposeChatView(root);
  this.floatingPanel?.remove();this.references.clear();this.threads=[];this.dock=undefined;
  return Promise.all([calendarUnload,todoUnload,readerUnload,resume,modelDrafts,drainLocal(this.workflowStorage)]).finally(()=>this.localChats?.dispose()).then(()=>{});
 }
 private toggleFloatingPanel(){const existing=this.floatingPanel;if(existing?.isConnected){this.disposeChatView(existing);existing.remove();this.floatingPanel=undefined;return;}const panel=document.createElement('aside');panel.id=this.identity.floatingPanelId;panel.className='sac-floating';document.body.appendChild(panel);this.floatingPanel=panel;this.render(panel);}
 private bridgeClient(documentRootId:string){return createBridgeClient({bridgeUrl:this.bridgeUrl,capabilityToken:this.bridgeToken},documentRootId);}
 private threadFromLink(link:ChatLink,previous?:ChatThread):ChatThread{
  // Legacy chats carry their original endpoint. Keep their links intact on
  // disk, but never present them as sendable in an isolated desktop scope.
  const original=link.legacyBridgeUrl||(/^https?:\/\//.test(link.connectionId)?link.connectionId:undefined);
  const dormant=this.privateDesktop&&original&&original!==this.bridgeUrl;
  return {id:link.chatId,storedSessionId:link.storedSessionId||undefined,
   hermesSessionId:!dormant&&link.state==='ready'?link.storedSessionId||undefined:undefined,
   adapter:dormant?'unresolved':link.adapter,state:dormant?'source-unknown':link.state,
   profile:link.profile,installId:link.installId||undefined,legacyBridgeUrl:link.legacyBridgeUrl,
   documentRootId:link.documentRootId,connectionId:link.connectionId,title:link.title,
   messages:previous?.messages||[],createdAt:previous?.createdAt||new Date().toISOString()};
 }
 private chatLinkFromView(chat:ChatView,workId:string|null):ChatLink{
  if(!['serve','studio','legacy-api'].includes(chat.kind)||!['creating','pending','ready','unknown'].includes(chat.state)||!chat.chatId||!chat.connectionId||!chat.profile||!chat.documentRootId)throw new Error('Bridge Chat 响应不完整，不能保存正式关系');
  return {chatId:chat.chatId,workId,documentRootId:chat.documentRootId,connectionId:chat.connectionId,adapter:chat.kind,profile:chat.profile,storedSessionId:chat.storedSessionId,installId:chat.installId,title:chat.title,state:chat.state as ChatLink['state']};
 }
  private renderConnectionChoices(root:HTMLElement){const choice=root.querySelector<HTMLSelectElement>('[data-connection-choice]');if(choice){const id=this.selectedConnection()?.id||this.selectedConnectionId;choice.innerHTML=renderConnectionChoices(this.connectionViews,id);choice.value=id;}const disabled=this.associationOpen||this.newChatInFlight||this.selectedConnection()?.kind==='legacy-api';root.querySelectorAll<HTMLButtonElement>('[data-action="new-thread"],[data-action="chat-menu-new"]').forEach(button=>button.disabled=disabled);}
 private localRoute(){
  if(this.confirmedConnectionId&&this.confirmedConnectionId!==this.selectedConnectionId)return;
  return automaticHermes(this.connectionViews,this.confirmedConnectionId);
 }
 private selectedConnection(){return this.localRoute()??this.connectionViews.find(view=>view.id===this.selectedConnectionId);}
 private checkSelectedConnection(){const local=this.localRoute();if(local)return local;if(!this.confirmedConnectionId||this.confirmedConnectionId!==this.selectedConnectionId)throw Error('请先在「'+bridgeSettingsPath+'」选择服务并检查连接，再新建或关联');const connection=this.selectedConnection();if(!connection)throw new Error('所选 Hermes 连接不可用，请刷新连接');if(connection.kind!=='legacy-api'&&connection.state!=='ready')throw new Error('Hermes 服务未连接，请检查服务或显式选择其他连接');if(connection.state==='offline'||connection.state==='auth_missing'||connection.state==='auth_failed'||connection.state==='incompatible'||connection.state==='install_changed'||connection.state==='install_mismatch')throw new Error('所选 Hermes 连接不可用，请核对后重试');return connection;}
  private setAssociationOpen(root:HTMLElement,open:boolean){this.associationOpen=open;if(open)this.associationRoot=root;else if(this.associationRoot===root)this.associationRoot=undefined;this.updateAssociationButtons(open);}
 private invalidateAssociationFor(root?:HTMLElement){if(!root||this.associationRoot!==root)return;this.associationGeneration++;this.associationDirectory?.dispose();this.associationDirectory=undefined;this.associationOverlay?.remove();this.associationOverlay=undefined;this.setAssociationOpen(root,false);}
 private async priorUnknownCandidate(workId:string|null,documentRootId:string,connection:ConnectionView,storedSessionId:string):Promise<{chatId:string;state:string;link?:ChatLink}|null>{
  const links=workId?await this.workStore.listChats(workId):await this.workStore.listDocumentChats(documentRootId);
  const formal=links.find(link=>link.documentRootId===documentRootId&&link.connectionId===connection.id&&link.adapter===connection.kind&&link.profile===connection.profile&&link.installId===connection.installId&&link.storedSessionId===storedSessionId&&(!link.legacyBridgeUrl||link.legacyBridgeUrl===this.bridgeUrl));
  const pending=await this.workStore.listPending();
  const markers=[`connectionId=${connection.id}`,`documentRootId=${documentRootId}`,`storedSessionId=${storedSessionId}`];
  const unresolved=pending.find(item=>item.kind==='chat'&&item.workId===workId&&item.state==='unknown'&&markers.every(marker=>item.details.split(/\s+/).includes(marker)));
  return unresolved?{chatId:unresolved.id.replace(/^chat:/,''),state:'unknown'}:formal?{chatId:formal.chatId,state:formal.state,link:formal}:null;
 }
 private async recoverSharedCandidate(workId:string|null,documentRootId:string,connection:ConnectionView,storedSessionId:string,client:ReturnType<typeof createBridgeClient>,current:()=>boolean):Promise<{chatId:string;state:string;link?:ChatLink}|null>{
  const {data}=await client.listChats(connection.id);
  if(!current())return null;
  if(!Array.isArray(data))throw Error('Bridge 关联列表无效，请核对');
  const exact=data.filter(chat=>chat&&chat.documentRootId===documentRootId&&chat.connectionId===connection.id&&chat.kind===connection.kind&&chat.profile===connection.profile&&chat.installId===connection.installId&&chat.storedSessionId===storedSessionId);
  if(exact.length>1)throw Error('同文档存在多个会话入口，请核对原关系');
  const chat=exact[0];if(!chat)return null;
  if(typeof chat.chatId!=='string'||!chat.chatId||typeof chat.title!=='string'||!chat.title||!['creating','pending','ready','unknown'].includes(chat.state))throw Error('Bridge 关联证据不完整，请核对');
  if(chat.state!=='ready')return {chatId:chat.chatId,state:chat.state};
  // Recheck local unknown evidence after the read; a successful GET never clears it.
  const prior=await this.priorUnknownCandidate(workId,documentRootId,connection,storedSessionId);
  if(!current())return null;
  if(prior)return prior;
  const existing=await this.workStore.chatLink(chat.chatId);
  if(!current())return null;
  if(existing)throw Error(`会话 ${chat.chatId} 已有关联，请核对原项目`);
  const link=this.chatLinkFromView(chat,workId);
  try{await this.workStore.linkChat(link);}catch(error){
   await this.workStore.setPending({id:`chat:${chat.chatId}`,kind:'chat',workId,state:'unknown',details:`关联读回后本地保存未确认；chatId=${chat.chatId} connectionId=${connection.id} documentRootId=${documentRootId} storedSessionId=${storedSessionId}`,updatedAt:new Date().toISOString()});
   throw error;
  }
  return {chatId:chat.chatId,state:chat.state,link};
 }
  private async preserveUnstoredChat(root:HTMLElement,link:ChatLink,operation:string,showUi=true,activate=true):Promise<void>{
  const originScope=this.chatScopeKey(),originDocument=this.currentDocumentId(),originConnection=this.connectionIdentity(),originGeneration=this.workLoadSeq,originNavigation=this.workController.navigationVersion,originView=this.viewCleanup.get(root);
  const current=()=>showUi&&!this.disposed&&root.isConnected&&this.chatScopeKey()===originScope&&this.currentDocumentId()===originDocument&&this.connectionIdentity()===originConnection&&this.workLoadSeq===originGeneration&&this.workController.navigationVersion===originNavigation&&this.viewCleanup.get(root)===originView;
  const evidence=`${operation} 回执后本地正式关系保存失败；chatId=${link.chatId} connectionId=${link.connectionId} documentRootId=${link.documentRootId}${link.storedSessionId?` storedSessionId=${link.storedSessionId}`:''}`;
  let pendingSaved=false;
  try{await this.workStore.setPending({id:`chat:${link.chatId}`,kind:'chat',workId:link.workId,state:'unknown',details:evidence,updatedAt:new Date().toISOString()});pendingSaved=true;}catch{/* 显示 ID 供人工核对，不能重试外部写入 */}
   if(current()&&this.chatScopeCurrent(link.workId,link.documentRootId)){if(activate)this.saveDraft(root);const unknown={...link,state:'unknown' as const};this.threads=[...this.threads.filter(thread=>thread.id!==link.chatId),this.threadFromLink(unknown)];if(activate){this.activeThreadId=link.chatId;this.activateDraft();this.rememberThreads();}this.chatViews.forEach((_view,panel)=>{this.renderThreads(panel);if(activate)this.renderMessages(panel);});}
  if(current())this.setStatus(root,`${operation}已收到回复，但本地关联未能保存。会话编号为 ${link.chatId}${pendingSaved?'，已保留核对记录':'，核对记录也未保存'}。请先核对，勿重复操作。`);
 }
 private async linkCurrentChat():Promise<void>{
  const workId=this.workController.currentWorkId;
  const thread=this.ensureThread();
  if(!workId||!thread)throw new Error('请先选择项目和会话');
  if(thread.adapter==='unresolved')throw new Error('请先新建或关联 Hermes 会话。当前对话的来源尚未确认。');
  await this.workStore.linkChat({chatId:thread.id,workId,documentRootId:thread.documentRootId,connectionId:thread.connectionId!,adapter:thread.adapter,profile:thread.profile,storedSessionId:thread.storedSessionId||null,installId:thread.installId||null,title:thread.title,state:thread.state});
  this.workController.noteChat();
  this.chatViews.forEach((_view,root)=>this.setStatus(root,'当前会话已关联到项目'));
 }
 private async startNewChat(root:HTMLElement):Promise<void>{
  if(this.newChatInFlight)return;
  this.newChatInFlight=true;this.renderConnectionChoices(root);this.chatViews.forEach((_view,panel)=>this.renderConnectionChoices(panel));
  try{await this.startNewChatOnce(root);}finally{this.newChatInFlight=false;this.renderConnectionChoices(root);this.chatViews.forEach((_view,panel)=>this.renderConnectionChoices(panel));}
 }
 private async startNewChatOnce(root:HTMLElement):Promise<void>{
  const documentRootId=this.currentDocumentId();
  if(!documentRootId){this.setStatus(root,'请先打开一个思源文档');return;}
  if(this.chatBusy()||this.pendingProposal||this.workController.isTransitioning){this.setStatus(root,'请先处理正在生成或待接受的建议');return;}
  const preparation=this.prepareChatOperation(root,documentRootId);
  let workId:string|null;
  try{workId=await preparation.scope;}catch(error){if(preparation.isCurrent())this.setScopePreparationStatus(root,error instanceof Error?error.message:String(error));return;}
  if(!preparation.isCurrent())return;
  let connection:ConnectionView;
  try{connection=this.checkSelectedConnection();}catch(error){this.setStatus(root,error instanceof Error?error.message:String(error));return;}
  if(connection.kind==='legacy-api'){this.setStatus(root,'旧版 API 只能关联已有会话，无法新建会话');return;}
  const originConnection=this.connectionIdentity(),originGeneration=this.workLoadSeq,originNavigation=this.workController.navigationVersion,originView=this.viewCleanup.get(root);
  const isCurrent=()=>this.chatScopeCurrent(workId,documentRootId)&&root.isConnected&&originConnection===this.connectionIdentity()&&originGeneration===this.workLoadSeq&&originNavigation===this.workController.navigationVersion&&originView===this.viewCleanup.get(root);
  try{
   const links=workId?await this.workStore.listChats(workId):await this.workStore.listDocumentChats(documentRootId);
   const pending=await this.workStore.listPending();
   const unknown=links.find(link=>link.connectionId===connection.id&&link.documentRootId===documentRootId&&link.state==='unknown');
   const unresolved=pending.find(item=>item.kind==='chat'&&item.workId===workId&&item.id.startsWith('chat:')&&item.details.split(/\s+/).includes(`connectionId=${connection.id}`)&&item.details.split(/\s+/).includes(`documentRootId=${documentRootId}`));
   if(unknown||unresolved){if(isCurrent())this.setStatus(root,`上次新建的会话还未确认，编号为 ${unknown?.chatId||unresolved!.id.slice(5)}，请先核对结果，不能重复新建。`);return;}
  }catch(error){if(isCurrent())this.setStatus(root,`无法读取会话关联或上次创建记录，已停止新建：${error instanceof Error?error.message:String(error)}`);return;}
  if(!isCurrent())return;
  const old=this.ensureThread(),originalThread=this.activeThreadId;
  let oldPins:ContextRef[]=[];
  try{if(old)oldPins=await this.workStore.getPins(old.id);}catch(error){if(isCurrent())this.setStatus(root,`原会话的固定资料无法读取，已停止新建：${error instanceof Error?error.message:String(error)}`);return;}
  if(!isCurrent())return;
  const sameSource=()=>isCurrent()&&this.activeThreadId===originalThread&&!this.chatBusy()&&!this.pendingProposal;
  if(!sameSource())return;
  const carryPins=oldPins.length?await chooseDecision(root,{title:'沿用固定资料？',
   message:`当前对话有 ${oldPins.length} 项固定资料。可将它们一起带到新对话。`,accept:'沿用资料',cancel:'不沿用'}):false;
  if(carryPins===null||!sameSource())return;
  let handoff='';
  const generate=old?.state==='ready'&&old.storedSessionId?await chooseDecision(root,{title:'生成对话摘要？',
   message:'Hermes 将额外调用一次模型，总结当前对话。你可以在带入新对话前编辑摘要。',accept:'生成摘要',cancel:'跳过'}):false;
  if(generate===null||!sameSource())return;
  if(generate&&old){
   try{
    if(!this.snapshot||this.snapshot.documentId!==old.documentRootId)throw new Error('原会话缺少当前文档快照');
    const result=await streamThreadChat(old,'请为用户即将新建的对话生成 100–300 汉字的接力信息，只说明尚未写入文档但对继续讨论有用的事项；不要声称已修改正文。',this.snapshot,{bridgeUrl:this.bridgeUrl,capabilityToken:this.bridgeToken,documentRootId:old.documentRootId,references:[]},()=>{});
    if(!isCurrent())return;
    if(result.state!=='complete')throw new Error('接力信息结果未确认');
    if(!sameSource())return;
    const edited=await editDecision(root,{title:'检查对话摘要',message:'确认后将这段内容带到新对话。',accept:'带入新对话',cancel:'跳过'},result.text);
    if(edited===null||!sameSource())return;
    handoff=edited.trim();
   }catch(error){if(isCurrent())this.setStatus(root,`原会话暂不可用，新会话将不含先前讨论：${error instanceof Error?error.message:String(error)}`);}
  }
  if(!sameSource())return;
  const local=newThread(documentRootId,'新对话');
  let responseSeen=false;
  let acceptedLink:ChatLink|undefined,formalSaved=false;
  try{
   const {chat}=await this.bridgeClient(documentRootId).createChat(local.id,connection.id,local.title);
   responseSeen=true;
   if(chat.chatId!==local.id||chat.documentRootId!==documentRootId||chat.connectionId!==connection.id||chat.kind!==connection.kind||chat.profile!==connection.profile||chat.installId!==connection.installId)throw new Error('Bridge Chat 绑定与请求不符；请核对');
   const link=this.chatLinkFromView(chat,workId);acceptedLink=link;await this.workStore.linkChat(link);formalSaved=true;
   let pinsError:unknown;
   if(carryPins)try{await this.workStore.setPins(link.chatId,oldPins.map(x=>({...x})));}catch(error){pinsError=error;}
   if(!isCurrent()){return;}
   this.saveDraft(root);const thread=this.threadFromLink(link);this.threads.push(thread);this.activeThreadId=thread.id;this.activateDraft();this.rememberThreads();
   this.workController.noteChat();this.renderThreads(root);this.renderMessages(root);
   if(pinsError)this.setStatus(root,`新会话已保存，但固定资料未能沿用：${pinsError instanceof Error?pinsError.message:String(pinsError)}`);
   if(handoff){const textarea=root.querySelector<HTMLTextAreaElement>('textarea');if(textarea){textarea.value=`【用户确认的接力信息】\n${handoff}\n\n`;textarea.dispatchEvent(new Event('input',{bubbles:true}));}}
  }catch(error){
   if(acceptedLink&&!formalSaved){await this.preserveUnstoredChat(root,acceptedLink,'新建会话',isCurrent());return;}
   if(responseSeen||!(error instanceof BridgeError)||error.status>=500){
    const unknown:ChatLink={chatId:local.id,workId,documentRootId,connectionId:connection.id,adapter:connection.kind,profile:connection.profile,storedSessionId:null,installId:connection.installId,title:local.title,state:'unknown'};
    try{await this.workStore.linkChat(unknown);if(isCurrent()){this.saveDraft(root);this.threads.push(this.threadFromLink(unknown));this.activeThreadId=unknown.chatId;this.activateDraft();this.rememberThreads();this.renderThreads(root);this.renderMessages(root);}}
    catch{await this.preserveUnstoredChat(root,unknown,'新建会话',isCurrent());return;}
   }
   if(isCurrent())this.setStatus(root,`新会话 ${local.id} 结果待核对：${error instanceof Error?error.message:String(error)}；请勿重复点击新建。`);
  }
 }
  private async selectChat(root:HTMLElement,chatId:string,connectionId?:string):Promise<void>{
   if(this.chatBusy()||this.pendingProposal||this.workController.isTransitioning){this.setStatus(root,'请先处理当前生成、导航或修改建议');return;}
   const selected=this.threads.find(thread=>thread.id===chatId&&(!connectionId||thread.connectionId===connectionId));
   if(!selected){this.setStatus(root,'所选会话不属于当前项目，请重新选择');return;}
   this.saveDraft(root);++this.historyVersion;this.activeThreadId=chatId;this.activateDraft();await this.restoreDurableNotice();this.rememberThreads();this.workController.noteChat();
   this.chatViews.forEach((_view,panel)=>{this.renderThreads(panel);this.renderMessages(panel);});
   if(selected.adapter==='unresolved'||selected.state!=='ready'){this.setStatus(root,'对话来源或创建结果仍待确认，暂不能读取历史');return;}
   const generation=this.workLoadSeq;
   try{if(await this.loadThreadMessages(selected,generation)===false)return;if(this.activeThreadId===chatId&&generation===this.workLoadSeq){this.chatViews.forEach((_view,panel)=>this.renderMessages(panel));this.setStatus(root,'Hermes · 已连接');}}
   catch(error){if(this.activeThreadId===chatId&&generation===this.workLoadSeq)this.setStatus(root,`会话记录暂时无法读取：${error instanceof Error?error.message:String(error)}`);}
  }
 private async onWorkChanged(workId:string|null,isCurrent:()=>boolean=()=>true,onSelected?:(chatId:string)=>void):Promise<void>{
  if(!isCurrent())return;
  for(const dock of this.dockRooms.values())dock.close();
  for(const root of this.chatViews.keys())this.saveDraft(root);this.rememberThreads();
  const generation=++this.workLoadSeq,connection=this.connectionIdentity();++this.historyVersion;
  const documentId=this.workController.activeDocumentId||this.currentDocumentId(),scopeId=this.chatScopeKey(workId,documentId);
  const scope=this.sessionMemory.scope(scopeId,connection);
  const currentScope=()=>isCurrent()&&!this.disposed&&connection===this.connectionIdentity()&&generation===this.workLoadSeq&&this.workController.currentWorkId===workId&&(workId!==null||this.workController.activeDocumentId===documentId);
  this.chatViews.forEach((_view,root)=>{this.renderPendingChatNotice(root,'');this.setStatus(root,'');});
  const restore=this.readerChatRestore;
  const expected=restore?.workId===workId&&restore.connection===connection&&restore.navigation===this.workController.navigationVersion?restore:undefined;
  const links=expected?.links??(workId?await this.workStore.listChats(workId):await this.workStore.listDocumentChats(documentId));
  if(!currentScope())return;
  if(!links.length){const doc=documentId||workId!;const fresh=expected?.thread||scope.threads[0]||newThread(doc,'新对话');this.threads=[fresh];this.activeThreadId=fresh.id;}
  else{
   const previous=new Map(scope.threads.map(thread=>[thread.id,thread]));
   this.threads=links.map(link=>this.threadFromLink(link,previous.get(link.chatId)));
   const resume=workId&&!expected?await this.workStore.getResume(workId):null;
   if(!currentScope())return;
   const desired=[expected?.chatId,scope.selected,resume?.chatId].find(id=>id&&this.threads.some(thread=>thread.id===id));
   this.activeThreadId=desired||this.threads[0].id;
  }
  onSelected?.(this.activeThreadId);
  this.chatViews.forEach((_view,root)=>{this.renderThreads(root);this.renderMessages(root);});
  this.threadWorkId=scopeId;this.threadConnection=connection;this.activateDraft();await this.restoreDurableNotice(currentScope);if(!currentScope())return;this.rememberThreads();
  for(const link of links.filter(item=>item.state==='source-unknown')){
   if(!currentScope())return;
   const sourceBridgeUrl=link.legacyBridgeUrl||link.connectionId;
   if(this.privateDesktop&&sourceBridgeUrl!==this.bridgeUrl)continue;
   try{
    const client=createBridgeClient({bridgeUrl:sourceBridgeUrl,capabilityToken:this.bridgeToken},link.documentRootId);
    const classification=(await client.legacyBindings()).data.find(item=>item.chatId===link.chatId&&item.documentRootId===link.documentRootId&&item.storedSessionId===link.legacyCandidateId);
    if(!classification||!currentScope())continue;
    const previous=scope.threads.find(thread=>thread.id===link.chatId);
    const draft=previous?this.sessionMemory.draft(scopeId,this.draftIdentity(previous,connection),link.chatId):undefined;
    await this.workStore.resolveLegacyChat(link.chatId,classification,sourceBridgeUrl);
    const resolved=await this.workStore.chatLink(link.chatId);
    if(resolved){
     const current=currentScope();
     const selected=current&&this.activeThreadId===link.chatId;
     if(selected)for(const root of this.chatViews.keys())this.saveDraft(root);
     const updated=this.threadFromLink(resolved,scope.threads.find(thread=>thread.id===link.chatId)||previous);
     // A committed identity migration belongs to its original private scope even after navigation.
     if(draft)Object.assign(this.sessionMemory.draft(scopeId,this.draftIdentity(updated,connection),link.chatId),draft);
     scope.threads=scope.threads.map(thread=>thread.id===link.chatId?updated:thread);
     if(current){this.threads=scope.threads;if(selected)this.activateDraft();this.rememberThreads();this.chatViews.forEach((_view,root)=>this.renderThreads(root));}
    }
   }catch(error){if(currentScope()&&this.activeThreadId===link.chatId)this.chatViews.forEach((_view,root)=>this.setStatus(root,`原会话来源仍待确认：${error instanceof Error?error.message:String(error)}`));}
  }
  if(!currentScope())return;
  const active=this.threads.find(thread=>thread.id===this.activeThreadId);
  let historyIssue='';
  if(active&&active.adapter!=='unresolved')try{await this.loadThreadMessages(active,generation,currentScope);}catch(error){historyIssue=`会话记录暂时无法读取：${error instanceof Error?error.message:String(error)}`;}
  if(currentScope()){
   this.chatViews.forEach((_view,root)=>this.renderMessages(root));
   try{
    const pending=(await this.workStore.listPending()).filter(item=>item.kind==='chat'&&item.workId===workId&&item.state==='unknown'&&(workId!==null||links.some(link=>item.id===`chat:${link.chatId}`||item.id===`chat-run:${link.chatId}`)||item.details.split(/\s+/).includes(`documentRootId=${documentId}`)));
    if(currentScope()){const ids=pending.map(item=>item.id.replace(/^chat:/,'')).join('、');const issue=pending.length?`会话 ${ids} 的关联或发送结果待核对。没有自动关联或重发。`:'';this.chatViews.forEach((_view,root)=>{this.renderPendingChatNotice(root,issue);if(historyIssue)this.setStatus(root,historyIssue);});}
   }catch(error){if(currentScope())this.chatViews.forEach((_view,root)=>{this.renderPendingChatNotice(root,`待核对的会话暂时无法读取，已有会话仍可查看：${error instanceof Error?error.message:String(error)}`);if(historyIssue)this.setStatus(root,historyIssue);});}
  }
 }
 private async associateFromDock(root:HTMLElement){
  // A Reader or Work tab can be in front of a still-mounted document editor.
  // Do not associate the reader's choice with the last background document.
  const doc=root.ownerDocument,panel=foregroundNativeTabPanel(doc);
  const owner=()=>panel&&(this.readerFeature?.workIdForPanel?.(panel)??this.workTab?.workIdForPanel?.(panel));
  const target=owner();
  const pageCurrent=()=>foregroundNativeTabPanel(doc)===panel&&owner()===target;
  // Opening the Dock can overlap a refresh started by the active Reader.
  // Reuse the authenticated check, but never carry a choice into another scene.
  if(!this.selectedConnection()&&this.bridgeToken&&!this.settingsSaving&&!this.associationOpen){
   const navigation=this.workController.navigationVersion,origin=this.connectionIdentity();
   const selected=this.selectedConnectionId,confirmed=this.confirmedConnectionId,view=this.viewCleanup.get(root);
   await this.refreshConnection();
   if(!pageCurrent()||this.disposed||!root.isConnected||this.viewCleanup.get(root)!==view||
      this.workController.navigationVersion!==navigation||this.connectionIdentity()!==origin||
      this.selectedConnectionId!==selected||this.confirmedConnectionId!==confirmed)return;
  }
  return this.associateStudio(root,target||undefined,pageCurrent);
 }
 private async associateStudio(root:HTMLElement,targetWorkId?:string,pageCurrent:()=>boolean=()=>true){
  if(this.associationOpen)return;
  const documentRootId=targetWorkId||this.currentDocumentId();
  const preparation=this.prepareChatOperation(root,documentRootId,targetWorkId,pageCurrent);
  let workId:string|null;
  try{workId=await preparation.scope;}catch(error){if(preparation.isCurrent())this.setScopePreparationStatus(root,error instanceof Error?error.message:String(error));return;}
  if(!preparation.isCurrent())return;
  const originWorkId=this.workController.currentWorkId,originDocumentId=this.currentDocumentId(),bridgeUrl=this.bridgeUrl,bridgeToken=this.bridgeToken,selectedConnectionId=this.selectedConnectionId,confirmedConnectionId=this.confirmedConnectionId;
  if(!isValidDocumentRootId(documentRootId)){this.setStatus(root,'请先打开一个思源文档');return;}
  let connection:ConnectionView;
  try{connection=this.checkSelectedConnection();}catch(error){this.setStatus(root,error instanceof Error?error.message:String(error));return;}
  const client=this.bridgeClient(documentRootId),shared=this.sharedSessionCapable()&&connection.kind!=='legacy-api';
  const generation=++this.associationGeneration,navigation=this.workController.navigationVersion,sceneGeneration=this.workLoadSeq,originScope=this.chatScopeKey(),originView=this.viewCleanup.get(root);
  this.setAssociationOpen(root,true);
  const sceneCurrent=()=>!this.disposed&&pageCurrent()&&this.workController.navigationVersion===navigation&&this.workLoadSeq===sceneGeneration&&this.chatScopeKey()===originScope&&this.viewCleanup.get(root)===originView&&root.isConnected&&this.bridgeUrl===bridgeUrl&&this.bridgeToken===bridgeToken&&this.selectedConnectionId===selectedConnectionId&&this.confirmedConnectionId===confirmedConnectionId&&this.workController.currentWorkId===originWorkId&&this.currentDocumentId()===originDocumentId;
  const identity=JSON.stringify([connection.id,connection.kind,connection.profile,connection.installId]);
  const isCurrent=()=>{
   const active=this.selectedConnection();
   return sceneCurrent()&&this.associationRoot===root&&this.associationGeneration===generation&&!!active&&
    identity===JSON.stringify([active.id,active.kind,active.profile,active.installId]);
  };
  const overlay=document.createElement('div');overlay.className='sac-studio-picker sac-session-sheet';
  this.associationOverlay=overlay;
  const closePicker=()=>{if(this.associationRoot===root&&this.associationGeneration===generation&&this.associationOverlay===overlay)this.invalidateAssociationFor(root);};
  try{
   overlay.innerHTML=`<div role="dialog" aria-label="${linkHermesSessionLabel}" tabindex="-1">
    <div class="sac-session-heading"><strong>会话</strong><small data-session-source></small></div>
    <div class="sac-studio-body">
     <small data-studio-read-warning hidden></small>
     <section data-session-choices aria-label="Hermes 已有会话"></section>
     <small data-studio-feedback role="status" aria-live="polite" hidden></small>
     <details data-studio-diagnostic hidden><summary>诊断信息</summary><small data-studio-diagnostic-value></small></details>
    </div>
    <div class="sac-session-footer"><small data-session-scope></small><div class="sac-studio-actions">
     <button type="button" data-studio-cancel aria-label="取消关联">取消</button>
     <button type="button" data-studio-confirm disabled>确认关联</button>
    </div></div>
   </div>`;
   const confirm=overlay.querySelector<HTMLButtonElement>('[data-studio-confirm]')!,cancel=overlay.querySelector<HTMLButtonElement>('[data-studio-cancel]')!;
   const scope:RoomScope=workId===null?{workId:null,documentRootId}:{workId};
   const scopeName=workId?'本项目':'当前文档';
   const roomCurrent=()=>{
    const target=this.dockRoomScope(root.ownerDocument);
    return isCurrent()&&!!target&&sameRoomScope(target,scope);
   };
   const note=overlay.querySelector<HTMLElement>('[data-session-scope]')!;
   const source=overlay.querySelector<HTMLElement>('[data-session-source]')!;
   source.title=source.textContent=connection.displayName+' · '+connection.profile;
   const explain=(item?:DirectoryItem)=>{
    const group=item?.kind==='group';
    note.textContent=group?'群聊关联到'+scopeName+'，不会发送文档。':
     '关联到'+scopeName+'，'+(shared?'多篇文档将共用这段对话历史，草稿各自保留。':'保留当前对话和草稿。');
    confirm.textContent=group?(item.linked?openGroupLabel:'关联并打开'):'确认关联';
   };
   explain();
   const offerReady=(prior:{chatId:string;link?:ChatLink})=>{closePicker();if(sceneCurrent()){this.showAssociatedChatAction(root,prior.chatId,workId,'这篇文档已关联此对话，点击“打开对话”继续。');const button=root.querySelector<HTMLButtonElement>('[data-action="open-associated-chat"]');if(button&&prior.link){const expected=prior.link;button.onclick=()=>this.openReadyAssociatedChat(root,expected,sceneCurrent);}}};
   const diagnostic=overlay.querySelector<HTMLDetailsElement>('[data-studio-diagnostic]')!;
   const feedback=(message:string,error=false,cause?:unknown)=>{if(!isCurrent()){closePicker();return;}const region=overlay.querySelector<HTMLElement>('[data-studio-feedback]')!;region.setAttribute('role',error?'alert':'status');region.setAttribute('aria-live',error?'assertive':'polite');region.textContent=message;region.hidden=false;this.setStatus(root,message);const info=bridgeErrorDiagnostic(cause);diagnostic.open=false;diagnostic.hidden=info.status===undefined&&!info.code;diagnostic.querySelector('[data-studio-diagnostic-value]')!.textContent=[info.status===undefined?'':`HTTP ${info.status}`,info.code||''].filter(Boolean).join(' · ');};
   let selected='',room:Extract<DirectoryItem,{kind:'group'}>|undefined,port:HermesBotRoomPort|undefined,bindingInFlight=false;
   let candidate:Extract<DirectoryItem,{kind:'chat'}>|undefined;
   const candidateErrors=new Map<string,{message:string;cause:unknown;blocked:boolean}>();
   const showSelectionFeedback=()=>{if(!isCurrent())return;const saved=candidateErrors.get(selected);confirm.disabled=bindingInFlight||!room&&(!selected||Boolean(saved?.blocked));if(bindingInFlight)return;if(saved)feedback(saved.message,true,saved.cause);else{overlay.querySelector<HTMLElement>('[data-studio-feedback]')!.hidden=true;diagnostic.hidden=true;this.setStatus(root,'');}};
   const candidateError=(id:string,message:string,cause:unknown)=>{if(!isCurrent()){closePicker();return;}candidateErrors.set(id,{message,cause,blocked:cause instanceof BridgeError&&cause.status===409});showSelectionFeedback();};
   const cancelPicker=()=>{
    if(bindingInFlight)return;
    closePicker();
    if(sceneCurrent())root.querySelector<HTMLButtonElement>('[data-action=associate-studio]')?.focus({preventScroll:true});
   };
   const directory=this.associationDirectory=new HermesSessionDirectory({
    mode:'choose',name:this.identity.key+'-studio-session',linkedHeading:scopeName,
    host:overlay.querySelector<HTMLElement>('[data-session-choices]')!,current:isCurrent,back:cancelPicker,
    choose:item=>{
     candidate=item?.kind==='chat'?item:undefined;
     selected=candidate?.id??'';
     room=item?.kind==='group'?item:undefined;
     explain(item);showSelectionFeedback();
    }
   });
   cancel.addEventListener('click',cancelPicker);
   overlay.addEventListener('keydown',event=>{if(event.key==='Escape'&&!event.isComposing){event.preventDefault();cancelPicker();}});
   confirm.onclick=async()=>{
    if(!isCurrent()){closePicker();return;}
    if(bindingInFlight)return;
    if(room){
     const chosen=room;
     if(!port||!roomCurrent()){closePicker();return;}
     bindingInFlight=true;confirm.disabled=true;cancel.disabled=true;
     feedback('正在打开群聊…');
     try{
      if(!chosen.linked)await port.link(chosen.room,roomCurrent);
      if(!roomCurrent()){closePicker();return;}
      closePicker();
      if(sceneCurrent()){this.setStatus(root,'');await this.openDockRooms(root,{scope,room:chosen.room});}
     }catch{
      if(!roomCurrent()){closePicker();return;}
      bindingInFlight=false;cancel.disabled=false;showSelectionFeedback();
      if(room===chosen)feedback('暂时无法打开群聊，请重新查找并确认关联。',true);
     }
     return;
    }
    if(!selected||candidateErrors.get(selected)?.blocked)return;
    if(!candidate||candidate.id!==selected)return;
    const candidateId=candidate.id,candidateTitle=String(candidate.title||'Hermes 会话');
    bindingInFlight=true;confirm.disabled=true;cancel.disabled=true;
    feedback('正在确认关联，请等待原请求结果…');
    const bindingKey=`${workId}\u0000${documentRootId}\u0000${connection.id}\u0000${candidateId}`;
    if(this.activeBindingKeys.has(bindingKey)){feedback('该会话关联仍在处理中，请等待原请求结果');bindingInFlight=false;confirm.disabled=false;cancel.disabled=false;return;}
    try{
     let prior=await this.priorUnknownCandidate(workId,documentRootId,connection,candidateId);
     if(!isCurrent()){closePicker();bindingInFlight=false;return;}
     if(!prior&&shared)prior=await this.recoverSharedCandidate(workId,documentRootId,connection,candidateId,client,isCurrent);
     if(!isCurrent()){closePicker();bindingInFlight=false;return;}
     if(prior){
      if(prior.state==='ready'){
       offerReady(prior);
      }else{
       bindingInFlight=false;cancel.disabled=false;
       candidateError(candidateId,prior.state==='unknown'?'上次关联结果待核对，请先核对原对话，勿重复关联。':'此对话已有关联，尚未就绪，请先核对原对话，勿重复关联。',undefined);return;
      }
      bindingInFlight=false;confirm.disabled=false;cancel.disabled=false;return;
     }
    }
    catch(error){bindingInFlight=false;cancel.disabled=false;candidateError(candidateId,`未决关联检查失败，已阻止关联：${error instanceof Error?error.message:String(error)}`,error);return;}
    if(!isCurrent()){closePicker();bindingInFlight=false;return;}
    const local=newThread(documentRootId,candidateTitle);
    let attempted=false,responseSeen=false,formalSaved=false;
    let acceptedLink:ChatLink|undefined;
    try{
     if(!isCurrent()||workId&&!(await this.workService.readWork(workId)))throw new Error('项目或文档已切换，请重新选择');
     if(!isCurrent())throw new Error('页面或连接已变化，请重新选择');
     attempted=true;
     this.activeBindingKeys.add(bindingKey);
     const {chat}=await client.bindChat(local.id,connection.id,candidateId,local.title);
     responseSeen=true;
     if(chat.chatId!==local.id||chat.documentRootId!==documentRootId||chat.connectionId!==connection.id||chat.storedSessionId!==candidateId||chat.kind!==connection.kind||chat.profile!==connection.profile||chat.installId!==connection.installId)throw new Error('Bridge 关联响应与选择不符；请核对');
     const link=this.chatLinkFromView(chat,workId);acceptedLink=link;await this.workStore.linkChat(link);formalSaved=true;
     const showUi=isCurrent();closePicker();
     if(!showUi)return;
      const thread=this.threadFromLink(link);if(this.chatScopeCurrent(workId,documentRootId)){this.threads.push(thread);this.rememberThreads();this.chatViews.forEach((_view,panel)=>this.renderThreads(panel));}
      this.workTab?.refresh();this.showAssociatedChatAction(root,thread.id,workId,`对话已关联到${workId?'所选项目':'当前文档'}；当前对话未切换。可点击“打开对话”或在上方选择。`);
    }catch(error){
      if(shared&&error instanceof BridgeError&&error.status===409&&error.code==='session_claimed'&&isCurrent()){
       try{
        const recovered=await this.recoverSharedCandidate(workId,documentRootId,connection,candidateId,client,isCurrent);
        if(!isCurrent()){closePicker();return;}
        if(recovered?.state==='ready'){offerReady(recovered);return;}
        if(recovered){bindingInFlight=false;cancel.disabled=false;candidateError(candidateId,'此对话已有关联，结果待核对，请先核对原对话，勿重复关联。',error);return;}
       }catch(recoveryError){
        bindingInFlight=false;cancel.disabled=false;
        candidateError(candidateId,`已有会话入口，但读回未确认：${recoveryError instanceof Error?recoveryError.message:String(recoveryError)}；请核对原关联。`,error);return;
       }
      }
      if(acceptedLink&&!formalSaved){const showUi=isCurrent();closePicker();await this.preserveUnstoredChat(root,acceptedLink,'关联会话',showUi,false);return;}
     if(attempted&&(responseSeen||!(error instanceof BridgeError)||error.status>=500)){
      const unknown:ChatLink={chatId:local.id,workId,documentRootId,connectionId:connection.id,adapter:connection.kind,profile:connection.profile,storedSessionId:candidateId,installId:connection.installId,title:local.title,state:'unknown'};
       let showUi=false;
       try{await this.workStore.linkChat(unknown);showUi=isCurrent();closePicker();if(showUi&&this.chatScopeCurrent(workId,documentRootId)){this.threads.push(this.threadFromLink(unknown));this.rememberThreads();this.chatViews.forEach((_view,panel)=>this.renderThreads(panel));}}
       catch{const showUi=isCurrent();closePicker();await this.preserveUnstoredChat(root,unknown,'关联会话',showUi,false);return;}
       // Closing the picker invalidates isCurrent; retain only this freshly checked result,
       // and keep the independent scene guard for any synchronous rendering callbacks.
       if(showUi&&sceneCurrent())this.setStatus(root,'上次关联结果待核对，当前对话未切换；请先核对原对话，勿重复关联。');
       return;
     }else if(!attempted||(error instanceof BridgeError&&error.status<500)){bindingInFlight=false;cancel.disabled=false;}
      candidateError(candidateId,`关联结果需核对：${error instanceof Error?error.message:String(error)}；当前对话未切换。${error instanceof BridgeError&&error.status===409?'请核对已有对话和原关联；本窗口已阻止重复确认，可取消或改选。':''}`,error);
    }finally{if(attempted)this.activeBindingKeys.delete(bindingKey);}
   };
   mountStudioPicker(root,overlay);
   const dialog=overlay.querySelector<HTMLElement>('[role="dialog"]')!;
   dialog.focus({preventScroll:true});
   const notice=overlay.querySelector<HTMLElement>('[data-studio-read-warning]')!;
   await directory.load({
    connection,
    rooms:typeof client.botRooms==='function'&&roomCurrent()?(live,signal)=>
     port=this.hermesRoomPort(scope,()=>live()&&roomCurrent(),signal,connection.id==='hermes-local'):undefined,
    chats:async live=>{
     const [listed,linked]=await Promise.all([client.listCandidates(connection.id),
      linkedSessionIds(()=>this.workStore.listAllChatsReadOnly?.()??Promise.resolve([]),workId,documentRootId,connection,bridgeUrl)]);
     if(!live())return {rows:[]};
     const partial=connection.kind==='studio'&&validatedStudioReadWarning(listed.readWarning);
     notice.textContent=partial?STUDIO_PARTIAL_READ_NOTICE:'';
     notice.hidden=!partial;
     const candidates=sessionSummaries(listed.data);
     return {linksUnavailable:!linked,rows:candidates.map(row=>({...row,linked:!!linked?.has(row.id)}))};
    }
   });
   if(!isCurrent()){closePicker();return;}
   if(root.ownerDocument.activeElement===dialog)directory.focus();
  }catch(error){const showUi=isCurrent();closePicker();if(showUi&&sceneCurrent())this.setStatus(root,`读取候选对话失败：${error instanceof Error?error.message:String(error)}`);}
 }
 private actualConnection(){
  const thread=this.threads.find(t=>t.id===this.activeThreadId);
  return thread?.adapter&&thread.adapter!=='unresolved'?this.connectionViews.find(v=>v.id===thread.connectionId):this.selectedConnection();
 }
 private currentConnectionReady():boolean{
  const thread=this.threads.find(t=>t.id===this.activeThreadId),view=this.actualConnection();
  const read=this.chatReadStatus,readMatches=Boolean(thread&&read?.chatId===thread.id&&read.connection===this.connectionIdentity());
  if(readMatches&&!read?.ready)return false;
  if(thread?.legacyBridgeUrl||view?.kind==='legacy-api'&&view.state==='configured')return Boolean(readMatches&&read?.ready);
  return Boolean(view?.state==='ready'&&(!thread?.adapter||thread.adapter==='unresolved'||view.profile===thread.profile&&(thread.adapter!=='serve'||view.installId===thread.installId)));
 }
 private startingLocal=false;
 private lastLocalRead=0;
 private lastCatalogWake?:{connection:string;time:number;attempt:Promise<boolean>};
 // Only a previously owned listener may be resumed. Never create a pairing,
 // migrate an existing session or substitute an endpoint during a passive read.
 private catalogConnection(){
  const bridgeUrl=this.bridgeUrl,capabilityToken=this.bridgeToken,owner=this.privateDesktop;
  const privateRoute=!!owner;
  const resumeCatalog=async()=>{
   const current=()=>!this.disposed&&!this.settingsSaving&&!this.startingLocal&&!this.settingsDialog?.isBusy&&
    this.lastSettingsSaveOutcome!=='unknown'&&this.bridgeUrl===bridgeUrl&&this.bridgeToken===capabilityToken&&this.privateDesktop===owner;
   if(!capabilityToken||!current()||(!privateRoute&&bridgeUrl!==DEFAULT_BRIDGE_URL&&bridgeUrl!==this.managedEndpoint)||!this.desktopBridge.available())return false;
   const connection=this.connectionIdentity();
   const previous=this.lastCatalogWake;
   // Reader and the dock can lose their connection together. Share a single
   // ownership check and avoid repeatedly launching a worker on a failed port.
   if(previous?.connection===connection&&Date.now()-previous.time<10_000)
    return await previous.attempt&&current();
   const attempt=(async()=>{
    try{
     const result=await this.desktopBridge.ensure(owner?.sourceUrl??bridgeUrl,privateRoute?'restore':'resume',privateRoute?owner.id:capabilityToken);
     return result?.url===bridgeUrl&&result.token===capabilityToken&&(!privateRoute||result.recoveryId===owner.id);
    }catch{return false;}
   })();
   this.lastCatalogWake={connection,time:Date.now(),attempt};
   const resumed=await attempt;
   if(resumed&&this.lastCatalogWake?.attempt===attempt)this.lastCatalogWake=undefined;
   return resumed&&current();
  };
  return {bridgeUrl,capabilityToken,resumeCatalog,...(owner?.pairingOrigin?{pairingOrigin:owner.pairingOrigin}:{})};
 }
 private onConnectionVisibility=()=>{if(!document.hidden&&!this.connectionOk)this.checkLocalOwner();};
 // A failed initial read can leave no catalog at all. Recheck on foreground
 // even in that state, without polling forever or requiring another click.
 private checkLocalOwner=()=>{
  if(this.resumePrivateStartup){
   if(Date.now()-this.lastLocalRead>=1200)void this.resumePrivateStartup();
   return;
  }
  const pending=this.pendingDesktop;
  if(pending&&this.lastSettingsInspection===pending.report){
   if(Date.now()-this.lastLocalRead>=1200)void pending.resume();
   return;
  }
  if(!this.disposed&&this.bridgeToken&&!this.settingsSaving&&!this.startingLocal&&Date.now()-this.lastLocalRead>=1200&&
    (!this.connectionOk||Date.now()-this.lastLocalRead>=5000&&this.connectionViews.some(localHermes)))void this.refreshConnection();
 };
 private unavailableService(service:ConnectionView|undefined,bound:boolean){
  if(!service)return new BridgeError(bound?'原会话的服务已变更，请核对原连接':'请选择可用的 Hermes 服务',409,'service_missing');
  const meta=this.companionEvidence;
  if((localHermes(service)||!bound&&unconfiguredDefaultServe(service)&&!this.connectionViews.some(v=>v.state==='ready'))&&
     meta?.url===this.bridgeUrl&&meta.token===this.bridgeToken&&outdatedLocalBridge(this.connectionViews,meta.metadata?.bridgeVersion,pluginManifest.version)){
   return new BridgeError(this.componentChoice()==='bundled'?'旧版连接找不到 Hermes，请在「'+bridgeSettingsPath+'」点「修复连接」。':oldBridgeGuidance.join('。'),409,'local_bridge_outdated');
  }
  const transient=service.state==='offline'&&(!localHermes(service)||
   ['gateway_offline','gateway_read','timeout','launcher_missing','launcher_failed','package_query_failed','package_alias_missing'].includes(localProblem(service)));
  return new BridgeError(connectionAdvice(service),transient?503:409,transient?'service_offline':'service_unavailable');
 }
 private async syncHermesSessions():Promise<boolean>{
  if(this.disposed||this.chatBusy()||this.pendingProposal||this.workController.isTransitioning)return false;
  if(!this.bridgeUrl||!this.bridgeToken)throw new Error('Bridge 未配对');
  const connection=this.connectionIdentity(),selected=this.selectedConnectionId,confirmed=this.confirmedConnectionId,chatId=this.activeThreadId,workId=this.workController.currentWorkId,documentId=this.currentDocumentId(),generation=this.workLoadSeq,navigation=this.workController.navigationVersion;
  let version=++this.historyVersion;
  const current=()=>!this.disposed&&!this.chatBusy()&&!this.pendingProposal&&!this.workController.isTransitioning&&connection===this.connectionIdentity()&&selected===this.selectedConnectionId&&confirmed===this.confirmedConnectionId&&chatId===this.activeThreadId&&workId===this.workController.currentWorkId&&documentId===this.currentDocumentId()&&generation===this.workLoadSeq&&navigation===this.workController.navigationVersion&&version===this.historyVersion;
  try{
   this.lastLocalRead=Date.now();
   const reply=await createBridgeClient({...this.catalogConnection(),signal:AbortSignal.timeout(10000)},'').listConnections().catch(async error=>{
    // Only recover a rejected Bridge pairing. A model, session or Hermes
    // authorization failure must not trigger a switch to another service.
    if(!current()||!(error instanceof BridgeError)||error.status!==401)throw error;
    this.rejectedPairing=connection;
    if(!this.recoverLocalDesktop||this.bridgeUrl!==DEFAULT_BRIDGE_URL||this.settingsDialog?.isBusy||this.settingsSaving||this.lastSettingsSaveOutcome==='unknown')throw error;
    this.recoverLocalDesktop=false;
    this.startingLocal=true;this.settingsDialog?.startupChanged();
    let report:BridgeInspection|undefined;
    try{
     report=await this.recoverDesktop(()=>!this.disposed&&!this.settingsDialog?.isBusy,()=>{});
    }catch(cause){
     if((cause as {saveOutcome?:string})?.saveOutcome==='stale'&&connection===this.connectionIdentity())this.recoverLocalDesktop=true;
     throw cause;
    }finally{this.startingLocal=false;this.settingsDialog?.startupChanged(report);}
    if(report?.saveOutcome!=='saved'&&!(report?.saveOutcome==='bridge-only'&&this.recoveryReady(report)))throw error;
    // The commit already updated the connection scope. Discard this old read.
    return {data:report.connections,meta:report.evidence?.companion};
   });
   const views=validatedConnections(reply.data);
   if(!current())return false;
   this.rejectedPairing=undefined;
   this.companionEvidence={url:this.bridgeUrl,token:this.bridgeToken,metadata:parseCompanionMetadata(reply.meta)};
   this.connectionViews=views;
   if(views.some(v=>v.id==='hermes-local'&&v.kind==='serve')&&!this.settingsSaving&&this.lastSettingsSaveOutcome!=='unknown'){
    this.lastLocalRead=Date.now();
    // Use the authenticated list read, never infer reachability from a previous UI check.
    const report:BridgeInspection={url:this.bridgeUrl,bridgeAuthenticated:true,hermesReady:this.selectedConnection()?.state==='ready',
     message:'已核对本机连接',connections:views,selectedConnectionId:confirmed,
     evidence:{checkedAt:new Date().toISOString(),code:'ok',reads:[{attempt:1,step:'connections',httpStatus:null}],companion:this.companionEvidence.metadata}};
    this.settingsInspectionScopes.set(report,{url:this.bridgeUrl,token:this.bridgeToken,connectionId:confirmed});
    if(this.settingsDialog?.observeRuntime(report)!==false)this.lastSettingsInspection=report;
   }
   const thread=this.threads.find(t=>t.id===chatId);
   if(thread?.state==='ready'&&thread.adapter!=='unresolved'){
    const original=views.find(v=>v.id===thread.connectionId);
    if(!thread.legacyBridgeUrl&&(!original||original.state!=='ready'&&!(thread.adapter==='legacy-api'&&original.state==='configured')))throw this.unavailableService(original,true);
    const reading=this.loadThreadMessages(thread);
    // The owned history read advances historyVersion; newer competing reads invalidate this refresh.
    version=this.historyVersion;
    if(await reading===false)return false;
   }else if(this.selectedConnection()?.state!=='ready'){
    const service=this.confirmedConnectionId?this.selectedConnection():views.find(localHermes)??this.selectedConnection();
    throw this.unavailableService(service,false);
   }
   return current();
  }catch(error){if(!current())return false;throw error;}
 }
 private async loadThreadMessages(thread:ChatThread|undefined,generation=this.workLoadSeq,isCurrent:()=>boolean=()=>true):Promise<boolean>{
  if(!isCurrent())return false;
  if(!thread||!isValidDocumentRootId(thread.documentRootId))throw new Error('请先打开一个思源文档');
  const version=++this.historyVersion,connection=this.connectionIdentity(),workId=this.workController.currentWorkId,documentId=this.currentDocumentId(),navigation=this.workController.navigationVersion,selected=this.selectedConnectionId,confirmed=this.confirmedConnectionId;
  const current=()=>isCurrent()&&!this.disposed&&version===this.historyVersion&&connection===this.connectionIdentity()&&generation===this.workLoadSeq&&this.activeThreadId===thread.id&&this.workController.currentWorkId===workId&&this.currentDocumentId()===documentId&&this.workController.navigationVersion===navigation&&this.selectedConnectionId===selected&&this.confirmedConnectionId===confirmed;
  try{
   const data=await readThreadMessages(thread,{bridgeUrl:this.bridgeUrl,capabilityToken:this.bridgeToken});
   if(!data||!current())return false;
   const pendingItems=await this.workStore.listPending();
   if(!current())return false;
   const pending=pendingItems.some(item=>item.id===`chat-run:${thread.id}`);
   const messages=bridgeMessagesToChat(data.data).map((m,i)=>({id:m.id?`hermes-${thread.id}:remote:${m.id}`:`hermes-${thread.id}:index:${i}`,...(m.id?{remoteMessageId:m.id}:{}),role:m.role,content:m.content,references:[],status:'complete' as const}));
   this.chatReadStatus={chatId:thread.id,connection,ready:true};
   this.threads=this.threads.map(x=>x.id===thread.id?{...x,messages:pending?[...messages,...x.messages.filter(old=>!messages.some(remote=>remote.role===old.role&&remote.content===old.content))]:messages}:x);this.rememberThreads();
   return true;
  }catch(error){
   if(!current())return false;
   this.chatReadStatus={chatId:thread.id,connection,ready:false};throw error;
  }
 }
 private async ensureHermesSession(thread:ChatThread){if(thread.hermesSessionId)return thread.hermesSessionId;if(!this.bridgeUrl)throw new Error('未配置 Bridge 地址');if(!isValidDocumentRootId(thread.documentRootId))throw new Error('请先打开一个思源文档');const created=await this.bridgeClient(thread.documentRootId).createSession(`[思源] ${thread.title}`.slice(0,200),thread.id);const updated={...thread,hermesSessionId:created.session.id,connectionId:this.bridgeUrl,title:String(created.session.title||thread.title)};this.threads=this.threads.map(x=>x.id===thread.id?updated:x);return created.session.id;}
 private currentEditor(){return selectActiveEditor({document,editors:getAllEditor()});}
 private currentDocumentId(){const rootID=this.currentEditor()?.protyle?.block?.rootID||'';return isValidDocumentRootId(rootID)?rootID:'';}
 private currentFocusBlockId(){const editor=this.currentEditor();if(!editor)return null;const input=extractEditorContext({document,activeProtyle:editor.protyle?.element||null,rootID:this.currentDocumentId()});return input.focusBlockId||null;}
 private ensureThread():ChatThread|undefined{const existing=switchThread(this.threads,this.activeThreadId);if(existing)return existing;const documentRootId=this.currentDocumentId();if(!isValidDocumentRootId(documentRootId))return undefined;const thread=newThread(documentRootId,'当前对话');this.threads=[thread];this.activeThreadId=thread.id;return thread;}
 private openWorkspaceSidebar(){
  if(this.disposed)return;
  try{
   const dock=this.showChatDock();
   dock.querySelector<HTMLElement>('[data-dock-page=home]')?.focus({preventScroll:true});
  }catch{showMessage('侧栏暂时无法打开，请重试。',4000,'error');}
 }
 private openDestination(key:typeof dockDestinations[number][0]){
  if(this.disposed)return;
  switch(key){
   case 'home':return void this.openWorkPage({kind:'home'});
   case 'daily-note':return void this.openDiary();
   case 'calendar':return this.openCalendar();
   case 'works':return void this.openWorkPage(workListRoute);
   case 'todos':return this.openTaskList();
   case 'inbox':if(!this.workTab?.focusScene?.('inbox'))void this.openWorkPage({kind:'home',area:'inbox'});return;
  }
 }
 private shortcutLabel(key:string){
  const langKey=key==='shelf'?this.identity.readerCommand:this.identity.key+'-'+key;
  const command=this.commands?.find(c=>c.langKey===langKey);
  const value=command?.customHotkey??command?.hotkey;
  return value?(adaptHotkey?.(value)??value):'';
 }
 private render(root:HTMLElement){
  this.disposeChatView(root);
  markPluginRoot(root,this.name);root.innerHTML=createChatShell({empty:true});
  const shell=root.querySelector<HTMLElement>('.hwb-chat')!;
  const nav=root.ownerDocument.createElement('nav');
  nav.className='sac-dock-pages';
  nav.setAttribute('aria-label','工作台快捷入口');
  for(const [key,icon,label] of dockDestinations){
   const link=root.ownerDocument.createElement('button');
   link.type='button';link.dataset.dockPage=key;
   link.innerHTML=pageIcon(icon)+'<span>'+label+'</span>';
   link.setAttribute('aria-label',label);
   const hint=()=>{link.title=[label,this.shortcutLabel(key)].filter(Boolean).join(' · ');};
   hint();link.onmouseenter=hint;link.onfocus=hint;
   link.onclick=()=>this.openDestination(key);
   nav.append(link);
  }
  shell.before(nav);
  const changed=()=>{
   this.modelChatDocks.get(root)?.sync();
   if(!shell.hidden)this.dockRooms.get(root)?.sync();
  };
  const navigation=new WorkDockNavigation(shell,()=>this.workController.currentWorkId,undefined,()=>{
   this.sidebars.sync();changed();
  });
  const origin=this.dockOrigin?.deref();this.dockOrigin=undefined;
  if(origin?.isConnected)navigation.nativeOpened(origin);
  this.dockNavigation.set(root,navigation);
  this.sidebars.mount({root,shell,foreground:()=>navigation.foregroundPanel(),changed,
   ensureWork:()=>{
    if(!this.disposed&&!this.chatViews.has(root)&&this.dockNavigation.get(root)===navigation)this.mountWorkDock(root,shell);
   },
   close:()=>{
    if(root===this.floatingPanel){this.toggleFloatingPanel();return;}
    const item=[...root.ownerDocument.querySelectorAll<HTMLElement>('.dock__item--active[data-type]')].find(button=>button.dataset.type===this.identity.dockId);
    if(item)item.click();else this.sidebars.showWork(root);
   }
  });
 }
 private mountWorkDock(root:HTMLElement,shell:HTMLElement){
  shell.innerHTML=chatShellContents(taskIntegration);
  this.dockNavigation.get(root)?.bindButtons();
  this.workController.attach(root);
  this.mountModelChatDock(root,shell);
  const rooms=new DockBotRooms(shell,{
   pluginName:this.name,storage:this.workflowStorage,scope:()=>this.dockRoomScope(root.ownerDocument),
   launch:initial=>void this.openDockRooms(root,initial),settings:()=>this.openSettings(root,'hermes'),
  });
  this.dockRooms.set(root,rooms);
  rooms.sync();
  this.mountQuickPicker(root,shell);
  this.mountDocumentPanel(root,shell);
  this.activityPanels.set(root,new ReplyActivityPanel(shell,{rows:()=>this.replyActivities.list(this.connectionIdentity()),open:row=>this.openReplyActivity(root,row),acknowledge:row=>{this.replyActivities.acknowledge(row.key,row.revision);this.renderReplyActivities();}}));
  this.mountKnowledgePanel(root,shell);
  const reviewAdoption=root.ownerDocument.createElement('button');reviewAdoption.type='button';reviewAdoption.dataset.action='review-adoption';reviewAdoption.textContent='核对文档采纳';reviewAdoption.onclick=()=>{try{this.showAnswerAdoption(root);}catch(error){this.setStatus(root,error instanceof Error?error.message:'采纳记录暂不可读取');}};shell.querySelector('.sac-activity-tray')!.append(reviewAdoption);
  this.replySyncPanels.set(root,new ReplySyncPanel(shell.querySelector<HTMLElement>('.sac-activity-tray')!,{controller:this.replySync,openTarget:async link=>{await this.openReplyActivity(root,{key:'checked-history',revision:0,target:{connection:this.connectionIdentity(),link},state:'unread',acknowledged:false});}}));
  shell.dataset.surface='chat';this.chatViews.set(root,shell);this.mountModelControls(root,shell);
  const events=new (root.ownerDocument.defaultView as any).AbortController() as AbortController;
  this.bind(root,events.signal);
  const scope=this.dockChatScope(root.ownerDocument);
  if(scope&&this.chatPreferences.mode(scope)==='model'&&shell.dataset.dockView==='chat'&&!this.chatBusy())this.showModelConversation(root);
  root.querySelector<HTMLButtonElement>('[data-action="retry-connection"]')!.onclick=()=>void this.retryStatus(root);
  const resizeCleanup=bindComposerResize(root);
  const toolsCleanup=bindDockTools(root);
  this.viewCleanup.set(root,()=>{rooms.dispose();this.dockRooms.delete(root);events.abort();resizeCleanup();toolsCleanup();const area=root.querySelector<HTMLElement>('[data-messages]');if(area)this.messageRenderers.get(area)?.dispose();for(const el of root.querySelectorAll<HTMLElement>('*')){el.onclick=null;el.onchange=null;}});
  this.renderConnection(root);this.ensureThread();this.renderThreads(root);this.renderMessages(root);this.renderReferences(root);this.activateDraft();this.renderStatus(root);applyGeneratingState(root,this.chatBusy());void this.workController.refreshFromEditor();if(this.bridgeToken&&!this.connectionOk)void this.refreshConnection();
 }
 private bind(root:HTMLElement,signal?:AbortSignal){this.bindChatActions(root);
  let navigationRequest=0;
  root.querySelector<HTMLButtonElement>('[data-action="shortcut-center"]')!.onclick=()=>this.showActions();
  root.querySelector<HTMLButtonElement>('[data-action="ai-task-center"]')!.onclick=()=>this.showActions('tasks');
  root.querySelector<HTMLButtonElement>('[data-action="todo-inbox"]')?.addEventListener('click',()=>this.openTodos(),{signal});
  root.querySelector<HTMLButtonElement>('[data-action="quick-todos"]')?.addEventListener('click',()=>{
   ++navigationRequest;
   this.openTaskList('all',root.ownerDocument);
  },{signal});
  root.querySelector<HTMLButtonElement>('[data-action="agent-settings"]')!.onclick=()=>this.openSettings(root,'agents');
  root.querySelector<HTMLButtonElement>('[data-action="model-chat"]')!.onclick=()=>{try{this.showModelConversation(root);}catch(error){this.setScopePreparationStatus(root,error instanceof Error?error.message:'模型对话暂不可打开。');}};
  root.querySelector<HTMLButtonElement>('[data-action="hermes-chat"]')!.onclick=()=>this.showWorkConversation(root);
  root.querySelector<HTMLButtonElement>('[data-action="work-chat"]')!.addEventListener('click',event=>{
   event.stopPropagation();
   ++navigationRequest;
   try{
    const context=this.dockChatScope(root.ownerDocument);
    if(context&&this.chatPreferences.mode(context)==='model')this.showModelConversation(root);
    else this.showWorkConversation(root);
   }catch(error){this.setScopePreparationStatus(root,error instanceof Error?error.message:'工作对话暂不可打开');}
  },{signal});
  root.querySelector<HTMLButtonElement>('[data-action="work-read"]')!.addEventListener('click',()=>{
   const request=++navigationRequest,scene=this.iterationScene(root),workId=this.workController.currentWorkId,chat=this.activeThreadId;
   const current=()=>!this.disposed&&!signal?.aborted&&request===navigationRequest&&this.workController.currentWorkId===workId&&this.activeThreadId===chat;
   void this.openDockReading(root,workId,current).catch(error=>{
    if(current()&&this.iterationScene(root)===scene)this.setScopePreparationStatus(root,error instanceof Error?error.message:'项目暂不可打开');
   });
  },{signal});
  root.addEventListener('click',event=>{const button=(event.target as Element).closest<HTMLButtonElement>('[data-message-action]');if(button&&root.querySelector('[data-messages]')?.contains(button))void this.openAnswerWorkflow(root,button).catch(error=>this.setStatus(root,error instanceof Error?error.message:'回答操作未能打开'));},{signal});
  root.querySelector<HTMLButtonElement>('[data-action="reconnect-hermes"]')!.onclick=async()=>{const button=root.querySelector<HTMLButtonElement>('[data-action="reconnect-hermes"]')!;if(!this.isHermesSurface(root)||button.disabled)return;button.disabled=true;try{await this.retryHermesConnection();}finally{if(this.chatViews.has(root))button.disabled=false;}};
  root.querySelector<HTMLButtonElement>('[data-action="review-send"]')!.onclick=()=>void this.reviewSend(root);
  root.querySelector<HTMLButtonElement>('[data-action="confirm-send-reviewed"]')!.onclick=()=>{if(!this.isHermesSurface(root))return;this.setStatus(root,'人工核对不会解除共享服务未决请求；请继续核对原会话与 Bridge 执行状态。');};
 root.querySelector<HTMLButtonElement>('[data-action="associate-studio"]')!.onclick=()=>this.associateFromDock(root);root.querySelector<HTMLButtonElement>('[data-action="dismiss-status"]')!.onclick=()=>this.setStatus(root,'');root.querySelector<HTMLSelectElement>('[data-thread-selector]')!.onchange=()=>void this.selectSession(root);root.querySelector<HTMLButtonElement>('[data-action="toggle-settings"]')!.onclick=()=>this.openSettings(root);root.querySelector<HTMLButtonElement>('[data-action="add-reference"]')!.onclick=()=>this.addCurrentReference(root);root.querySelector<HTMLButtonElement>('[data-action="mention-reference"]')!.onclick=()=>this.openReferencePicker(root);root.querySelector<HTMLButtonElement>('[data-action="snapshot"]')!.onclick=()=>{if(!this.preparing)void this.takeSnapshot(root,true);};root.querySelector<HTMLButtonElement>('[data-action="send-stop"]')!.onclick=()=>{if(!this.isHermesSurface(root))return;if(this.sendInFlight)void this.stopCurrentRun(root);else void this.send(root);};const textarea=root.querySelector<HTMLTextAreaElement>('textarea')!; textarea.addEventListener('input',()=>{this.saveDraft(root);for(const other of this.chatViews.keys())if(other!==root){const input=other.querySelector<HTMLTextAreaElement>('[data-composer] textarea');if(input)input.value=textarea.value;}this.updateMentionPicker(root);},{signal});textarea.addEventListener('compositionstart',()=>{this.composingInputs.add(textarea);this.closeMentionPicker(root);},{signal});textarea.addEventListener('compositionend',()=>{this.composingInputs.delete(textarea);this.updateMentionPicker(root);},{signal}); textarea.addEventListener('keydown',event=>{const refs=this.currentMentionCandidates(root);const action=mentionKeyAction({key:event.key,index:this.mentionIndex,count:refs.length,open:this.mentionOpen,isComposing:event.isComposing||this.composingInputs.has(textarea)});if(action.kind==='move'){event.preventDefault();this.mentionIndex=action.index;this.renderMentionPicker(root,refs);return;}if(action.kind==='choose'){event.preventDefault();const chosen=refs[action.index];if(chosen){this.chooseMentionReference(root,chosen);}this.closeMentionPicker(root);return;}if(action.kind==='close'){event.preventDefault();this.closeMentionPicker(root);return;}if(!this.mentionOpen&&!this.composingInputs.has(textarea)&&isSendKey(event)){event.preventDefault();void this.send(root);}},{signal});root.querySelector<HTMLFormElement>('[data-composer]')!.addEventListener('submit',event=>{event.preventDefault();if(!this.mentionOpen)void this.send(root);},{signal});textarea.addEventListener('blur',()=>{window.setTimeout(()=>{if(!signal?.aborted&&root.ownerDocument.activeElement!==textarea&&!root.querySelector('.sac-mention-option:hover'))this.closeMentionPicker(root);},0);},{signal});root.ownerDocument.addEventListener('pointerdown',event=>{const target=event.target as Element;if(!root.querySelector('.sac-mention-wrap')?.contains(target)&&!root.querySelector('[data-action="mention-reference"]')?.contains(target))this.closeMentionPicker(root);},{signal});}
 private currentMentionCandidates(root:HTMLElement){const textarea=root.querySelector<HTMLTextAreaElement>('[data-composer] textarea')!;if(this.mentionContexts.get(root)?.explicit)return this.references.list();const match=mentionQueryAtCursor(textarea.value,textarea.selectionStart,this.mentionMarkers());if(!match)return [];return filterMentionCandidates(this.references.list(),match.query);}
 private mentionMarkers(){return this.references.list().map((ref,index)=>referenceMarker(ref,index+1));}
 private mentionNumbers(){return new Map(this.references.list().map((r,i)=>[r.id,i+1]));}
 private mentionScene(){return JSON.stringify([this.currentDocumentId(),this.activeThreadId,this.connectionIdentity(),this.selectedConnectionId,this.confirmedConnectionId,this.chatConnectionVersion,this.workController.navigationVersion,this.workController.currentWorkId,this.workLoadSeq,this.historyVersion]);}
 private rememberMentionContext(root:HTMLElement,explicit:boolean){
  const textarea=root.querySelector<HTMLTextAreaElement>('[data-composer] textarea')!,text=textarea.value,start=textarea.selectionStart,end=textarea.selectionEnd;
  const basket=this.references,draft=this.activeDraft,view=this.chatViews.get(root),cleanup=this.viewCleanup.get(root),scene=this.mentionScene();
  const context={textarea,explicit,current:()=>!this.disposed&&root.isConnected&&this.isHermesSurface(root)&&this.chatViews.has(root)&&this.chatViews.get(root)===view&&this.viewCleanup.get(root)===cleanup&&root.querySelector('[data-composer] textarea')===textarea&&this.references===basket&&this.activeDraft===draft&&this.mentionScene()===scene&&textarea.value===text&&textarea.selectionStart===start&&textarea.selectionEnd===end};
  for(const other of this.chatViews.keys())if(other!==root)this.closeMentionPicker(other);
  this.mentionContexts.set(root,context);this.mentionOpen=true;return context;
 }
 private openReferencePicker(root:HTMLElement){
  const textarea=root.querySelector<HTMLTextAreaElement>('[data-composer] textarea');if(!textarea||!this.isHermesSurface(root)||this.composingInputs.has(textarea))return;
  textarea.focus();this.mentionIndex=0;this.rememberMentionContext(root,true);this.renderMentionPicker(root,this.references.list());
 }
 private chooseMentionReference(root:HTMLElement,ref:ReturnType<ReferenceBasket['list']>[number],context=this.mentionContexts.get(root)){
  if(!context||this.mentionContexts.get(root)!==context||!this.mentionOpen||!context.current()||this.composingInputs.has(context.textarea))return;
  const number=this.references.numberOf(ref.id);if(number<1)return;
  const textarea=context.textarea,match=mentionQueryAtCursor(textarea.value,textarea.selectionStart,this.mentionMarkers());
  const result=match?applyMentionSelection(textarea.value,textarea.selectionStart,ref,number,this.mentionMarkers()):insertReferenceAtCaret(textarea,ref,number);
  applyReferenceEdit(textarea,result);
 }
 private updateMentionPicker(root:HTMLElement){const textarea=root.querySelector<HTMLTextAreaElement>('textarea')!;if(this.composingInputs.has(textarea)){this.closeMentionPicker(root);return;}const match=mentionQueryAtCursor(textarea.value,textarea.selectionStart,this.mentionMarkers());const refs=match?filterMentionCandidates(this.references.list(),match.query):[];if(match){this.rememberMentionContext(root,false);this.mentionIndex=clampMentionIndex(this.mentionIndex,refs.length);this.renderMentionPicker(root,refs);}else this.closeMentionPicker(root);}
 private renderMentionPicker(root:HTMLElement,refs:ReturnType<ReferenceBasket['list']>){const list=root.querySelector<HTMLElement>('[data-mention-list]')!;list.toggleAttribute('hidden',!this.mentionOpen);if(!this.mentionOpen)return;const context=this.mentionContexts.get(root);this.mentionIndex=clampMentionIndex(this.mentionIndex,refs.length);list.innerHTML=renderMentionPickerMarkup(refs,this.mentionIndex,this.mentionNumbers());list.querySelectorAll<HTMLButtonElement>('.sac-mention-option').forEach(option=>{option.addEventListener('pointerdown',event=>{event.preventDefault();const ref=refs.find(r=>r.id===option.dataset.referenceId);if(!ref||!context||this.mentionContexts.get(root)!==context)return;this.chooseMentionReference(root,ref,context);this.closeMentionPicker(root);});});}
 private closeMentionPicker(root:HTMLElement){if(this.mentionContexts.has(root))this.mentionOpen=false;this.mentionContexts.delete(root);const list=root.querySelector<HTMLElement>('[data-mention-list]');if(list)list.toggleAttribute('hidden',true);}
 private showAssociatedChatAction(root:HTMLElement,chatId:string,workId:string|null,message:string){this.setStatus(root,message);const button=root.querySelector<HTMLButtonElement>('[data-action="open-associated-chat"]');if(button){button.dataset.chatId=chatId;button.dataset.workId=workId||'';button.hidden=false;button.onclick=()=>this.openAssociatedChat(root);}}
 private async openReadyAssociatedChat(root:HTMLElement,expected:ChatLink,sceneCurrent:()=>boolean):Promise<void>{
  if(!sceneCurrent())return;
  const busy=()=>this.chatBusy()||this.pendingProposal||this.workController.isTransitioning;
  if(busy()){this.setStatus(root,'请先处理当前生成、导航或修改建议');return;}
  const button=root.querySelector<HTMLButtonElement>('[data-action="open-associated-chat"]'),action=button?.onclick,bridge=this.connectionIdentity(),view=this.viewCleanup.get(root);
  let navigation=this.workController.navigationVersion,generation=this.workLoadSeq,documentId=this.currentDocumentId(),workId=this.workController.currentWorkId,activeChat=this.activeThreadId,history=this.historyVersion;
  const sameView=()=>!this.disposed&&root.isConnected&&this.viewCleanup.get(root)===view&&this.connectionIdentity()===bridge&&button?.onclick===action;
  const current=()=>sameView()&&this.workController.navigationVersion===navigation&&this.workLoadSeq===generation&&this.currentDocumentId()===documentId&&this.workController.currentWorkId===workId&&this.activeThreadId===activeChat&&this.historyVersion===history;
  const readOriginal=async()=>{
   const link=await this.workStore.chatLink(expected.chatId);
   if(!current()||busy())return null;
   if(!link||link.state!=='ready'||(['chatId','workId','documentRootId','connectionId','adapter','profile','installId','storedSessionId','legacyBridgeUrl'] as const).some(key=>link[key]!==expected[key]))throw new Error('原会话的关联已变化或仍待确认，请重新核对');
   return link;
  };
  try{
   let link=await readOriginal();if(!link)return;
   if(expected.workId&&expected.workId!==workId){
    const entering=this.workController.enterWork(expected.workId);navigation=this.workController.navigationVersion;await entering;
    if(!sameView()||this.workController.navigationVersion!==navigation||this.workController.currentWorkId!==expected.workId||this.currentDocumentId()!==expected.documentRootId||busy())return;
    // Only this guarded Work navigation may replace the Chat/history snapshot before rereading.
    generation=this.workLoadSeq;documentId=this.currentDocumentId();workId=this.workController.currentWorkId;activeChat=this.activeThreadId;history=this.historyVersion;
    link=await readOriginal();if(!link)return;
   }
   if(!this.chatScopeCurrent(link.workId,link.documentRootId))throw new Error('当前文档或项目已变化，请重新核对原会话');
   const existing=this.threads.find(thread=>thread.id===link.chatId);
   if(existing){if(existing.documentRootId!==link.documentRootId||existing.connectionId!==link.connectionId||existing.profile!==link.profile||(existing.installId||null)!==link.installId||(existing.storedSessionId||null)!==link.storedSessionId||existing.legacyBridgeUrl!==link.legacyBridgeUrl||existing.adapter!==link.adapter||existing.state!=='ready')throw new Error('原会话的本地记录已变化，请重新核对');}
   else this.threads.push(this.threadFromLink(link));
   await this.selectChat(root,link.chatId,link.connectionId);
  }catch(error){if(current()&&!busy())this.setStatus(root,error instanceof Error?error.message:String(error));}
 }
 private async openAssociatedChat(root:HTMLElement):Promise<void>{
  const button=root.querySelector<HTMLButtonElement>('[data-action="open-associated-chat"]')!;
  try{if(button.dataset.workId&&button.dataset.workId!==this.workController.currentWorkId)await this.workController.enterWork(button.dataset.workId);
  if(button.dataset.chatId)await this.selectChat(root,button.dataset.chatId,button.dataset.connectionId);}catch(error){this.setStatus(root,error instanceof Error?error.message:String(error));}
 }
 private setStatus(root:HTMLElement,text:string,retry?:()=>Promise<void>){
  if(this.disposed||![...this.chatViews.keys()].some(view=>view===root||view.contains(root)))return;
  if(text==='Hermes · 已连接'){this.updateConnectionUI(true);return;}
  if(text.startsWith('Hermes · 未连接')){this.connectionOk=false;this.connectionText=text;this.renderConnection(root);}
  else this.operationNotices.set(root,text);
  if(retry)this.statusRetry.set(root,retry);else this.statusRetry.delete(root);
  this.renderStatus(root);
 }
 private renderPendingChatNotice(root:HTMLElement,text:string){const el=root.querySelector<HTMLElement>('[data-pending-chats]');if(el){el.textContent=text;el.toggleAttribute('hidden',!text);}const alert=root.querySelector<HTMLElement>('[data-status-alert]');if(alert)alert.toggleAttribute('hidden',!text&&!root.querySelector<HTMLElement>('[data-status]')?.textContent);}
 private renderConnection(root:HTMLElement){this.syncModelControls(root);this.renderReplyActivities();const inChat=this.isHermesSurface(root),connected=this.connectionOk&&this.currentConnectionReady();const badge=root.querySelector<HTMLElement>('[data-connection]');badge?.toggleAttribute('hidden',!inChat);const label=root.querySelector<HTMLElement>('[data-connection-label]');if(badge)badge.dataset.state=connected?'connected':(this.connectionText.includes('未连接')?'error':'disconnected');if(badge){const actual=this.actualConnection();badge.title=actual?`${connectionLabel(actual)}：${connectionAdvice(actual)}${!connected?'；原会话未连接，请重新连接':''}`:this.connectionText;}if(label)label.textContent=connected?'已连接':this.resumePrivateStartup?'等待恢复':!this.bridgeToken?'未配置':this.connectionText.includes('Studio 授权未通过')?'授权待更新':'未连接';const retry=root.querySelector<HTMLButtonElement>('[data-action="reconnect-hermes"]');if(retry)retry.hidden=!inChat||!this.bridgeToken||connected||(!this.connectionOk&&this.connectionText.includes('未连接')&&!this.operationNotices.get(root)&&!this.activeDraft?.pending);}
 private updateConnectionUI(syncOk:boolean,error?:unknown){if(this.disposed)return;const text=this.resumePrivateStartup?'正在等待本机连接恢复，原配对已保留。':connectionStatus({hasToken:Boolean(this.bridgeToken),syncOk,error});this.connectionText=text;this.connectionOk=syncOk;if(!syncOk){const actual=this.actualConnection();if(actual?.state==='ready')this.connectionViews=this.connectionViews.map(v=>v.id===actual.id?{...v,state:'offline'}:v);}this.chatViews.forEach((_view,root)=>{this.renderConnection(root);this.renderStatus(root);if(syncOk){this.ensureThread();this.renderThreads(root);this.renderMessages(root);}});}
 private refreshConnection(){if(!this.bridgeToken){this.updateConnectionUI(false);return Promise.resolve();}return this.reconnectController?.refreshNow()??Promise.resolve();}
 private renderThreads(root:HTMLElement){
  root=[...this.chatViews.keys()].find(container=>container===root||container.contains(root))||root;
  this.renderConnection(root);this.renderStatus(root);
  const select=root.querySelector<HTMLSelectElement>('[data-thread-selector]');
  if(!select||this.disposed||!this.chatViews.has(root))return;
  const workId=this.workController.currentWorkId;
  const chats=this.threads.map(t=>this.sessionChat(t,workId));
  const rows=sessionChoices(workId,chats);
  this.sessionRows.set(root,rows);
  const selected=rows.find(row=>row.link.chatId===this.activeThreadId);
  select.innerHTML=rows.length?`<optgroup label="AI 对话 · Hermes">${rows.map(row=>`<option value="${escapeHtml(sessionKey(row))}" title="${escapeHtml(sessionDetails(row))}" ${row===selected?'selected':''}>${escapeHtml(sessionLabel(row))}</option>`).join('')}</optgroup>`:'<option value="">暂无会话</option>';
  select.disabled=!rows.length;
  select.title=selected?sessionDetails(selected):'';
  this.dockRooms.get(root)?.sync();
 }
  private renderMessages(root:HTMLElement){const area=root.querySelector<HTMLElement>('[data-messages]')!;const thread=this.ensureThread();const failed=this.historyFailure;const historyUnavailable=thread?.hermesSessionId&&failed?.workId===this.workController.currentWorkId&&failed?.connection===this.connectionIdentity()&&failed?.chatId===thread.id&&failed?.documentRootId===thread.documentRootId;let renderer=this.messageRenderers.get(area);if(!renderer){renderer=new MessageRenderer<any>(area,(message,doc)=>renderMessageMarkup({...message,workflowActions:true,taskIntegration},doc));this.messageRenderers.set(area,renderer);}renderer.render(JSON.stringify([this.workController.currentWorkId,this.draftIdentity(),thread?.id]),thread?.messages||[],historyUnavailable?'<div class="sac-empty"><h2>历史暂不可读取</h2><p>已保留原对话的关联。恢复 Hermes 连接后重试，无需新建对话。</p></div>':renderEmptyStateMarkup());this.renderProposal(root);}
 private renderProposal(root:HTMLElement){
  let panel=root.querySelector<HTMLElement>('[data-proposal]');
  if(!panel){panel=document.createElement('section');panel.dataset.proposal='';panel.dataset.chatOnly='';panel.className='sac-proposal';root.querySelector('[data-messages]')?.after(panel);}
  const proposal=this.pendingProposal;
  if(!proposal||proposal.threadId!==this.activeThreadId){panel.hidden=true;panel.innerHTML='';return;}
  panel.hidden=false;
  panel.innerHTML=`<strong>修改建议 · ${proposal.items.length} 块</strong><small>目标文档 ${escapeHtml(proposal.targetDocumentId)}；接受前会核对文档根与原文。</small>${proposal.items.map(item=>`<details><summary>块 ${escapeHtml(item.blockId)}</summary><div>原文</div><pre>${escapeHtml(item.expectedOriginal)}</pre><div>建议</div><pre>${escapeHtml(item.replacement)}</pre></details>`).join('')}<div><button type="button" data-accept-proposal>接受并写入</button><button type="button" data-reject-proposal>放弃建议</button></div>`;
  panel.querySelector<HTMLButtonElement>('[data-accept-proposal]')!.onclick=()=>void this.accept(root);
  panel.querySelector<HTMLButtonElement>('[data-accept-proposal]')!.disabled=this.proposalNeedsReview||this.accepting;
  panel.querySelector<HTMLButtonElement>('[data-reject-proposal]')!.disabled=this.accepting;
  panel.querySelector<HTMLButtonElement>('[data-reject-proposal]')!.onclick=()=>{if(this.accepting)return;this.pendingProposal=null;this.proposalNeedsReview=false;for(const view of this.chatViews.keys())this.renderProposal(view);this.setStatus(root,'已关闭修改建议；如曾尝试写入，请按未决提示核对正文');};
 }
 private renderReferences(root:HTMLElement){const area=root.querySelector<HTMLElement>('[data-references]')!;const refs=this.references.list();this.workController.updateReferenceSummary?.(refs.length);area.toggleAttribute('hidden',refs.length===0);area.innerHTML=renderReferenceBasketMarkup(refs);area.querySelectorAll<HTMLButtonElement>('[data-remove-reference]').forEach(button=>button.onclick=()=>{const before=this.references.list();if(!this.references.remove(button.dataset.removeReference!))return;const textarea=root.querySelector<HTMLTextAreaElement>('[data-composer] textarea')!;const edit=renumberReferenceMarkers(textarea,before,this.references.list());if(edit.text!==textarea.value)applyReferenceEdit(textarea,edit,false);for(const viewRoot of this.chatViews.keys()){this.renderReferences(viewRoot);this.closeMentionPicker(viewRoot);}});}
 private async addCurrentReference(root:HTMLElement){
  if(!this.isHermesSurface(root))return;
  const basket=this.references,draft=this.activeDraft,documentRootId=this.currentDocumentId();
  if(!isValidDocumentRootId(documentRootId)){this.setStatus(root,'请先打开一个思源文档');return;}
  const textarea=root.querySelector<HTMLTextAreaElement>('[data-composer] textarea')!;
  const view=this.chatViews.get(root),cleanup=this.viewCleanup.get(root),thread=this.activeThreadId,connection=this.connectionIdentity(),selected=this.selectedConnectionId,confirmed=this.confirmedConnectionId,connectionVersion=this.chatConnectionVersion;
  const navigation=this.workController.navigationVersion,workId=this.workController.currentWorkId,generation=this.workLoadSeq,history=this.historyVersion;
  const current=()=>!this.disposed&&root.isConnected&&this.chatViews.has(root)&&this.chatViews.get(root)===view&&this.viewCleanup.get(root)===cleanup&&root.querySelector('[data-composer] textarea')===textarea&&this.isHermesSurface(root)&&this.references===basket&&this.activeDraft===draft&&this.activeThreadId===thread&&this.currentDocumentId()===documentRootId&&this.connectionIdentity()===connection&&this.selectedConnectionId===selected&&this.confirmedConnectionId===confirmed&&this.chatConnectionVersion===connectionVersion&&this.workController.navigationVersion===navigation&&this.workController.currentWorkId===workId&&this.workLoadSeq===generation&&this.historyVersion===history;
  const editor=this.currentEditor(),input=extractEditorContext({document:root.ownerDocument,activeProtyle:editor?.protyle?.element||null,rootID:documentRootId});
  if(!input.focusBlockId||!input.selection){this.setStatus(root,'请先选择要引用的文字');return;}
  try{
   const k=parseKramdownResponse(await this.api('/api/block/getBlockKramdown',{id:input.focusBlockId}));if(this.disposed)return;
   basket.add({id:`quote-${++this.quoteSeq}`,blockId:input.focusBlockId,documentRootId:input.documentId,documentTitle:input.title,selectedText:input.selection,startOffset:null,endOffset:null,capturedBlockKramdown:k,expectedOriginal:k,createdAt:new Date().toISOString()});
   // Capture belongs to the original basket; a late read must not repaint a new scene.
   if(current()){
    for(const viewRoot of this.chatViews.keys())this.renderReferences(viewRoot);
    this.setStatus(root,'');
   }
  }catch(e:any){if(current())this.setStatus(root,`加入引用失败：${e.message}`);}
 }
 private async takeSnapshot(root:HTMLElement,manual=false):Promise<Snapshot|null>{
  const version=++this.snapshotVersion,workId=this.workController.currentWorkId,chatId=this.activeThreadId,connection=this.connectionIdentity();
  const documentRootId=this.currentDocumentId();
  if(!isValidDocumentRootId(documentRootId)){this.setStatus(root,'请先打开一个思源文档');return null;}
  const current=()=>!this.disposed&&this.chatViews.has(root)&&version===this.snapshotVersion&&this.currentDocumentId()===documentRootId&&this.workController.currentWorkId===workId&&this.activeThreadId===chatId&&this.connectionIdentity()===connection;
  const editor=this.currentEditor();const input=extractEditorContext({document,activeProtyle:editor?.protyle?.element||null,rootID:documentRootId,recentBlockIds:this.recentBlockIds});
  try{const enriched=await enrichEditorContext(input,id=>this.api('/api/block/getBlockKramdown',{id}));if(!current())return null;this.snapshot=buildSnapshot(enriched,{maxChars:12000});if(manual)this.setStatus(root,'已重新读取当前文档。');return this.snapshot;}
  catch{if(current())this.setStatus(root,'无法读取当前文档，请重新打开文档后再试。');return null;}
 }
 private async prepareRequestSnapshot(root:HTMLElement,documentId:string,choice:ContextChoice,refs:ReturnType<ReferenceBasket['list']>):Promise<Snapshot>{
  const base=await this.takeSnapshot(root);
  if(!base||base.documentId!==documentId)throw new Error('发送前文档已切换，请重新核对本次资料');
  const items:{documentId:string;title:string;kind:'document'|'selection';text:string;blockId?:string}[]=[];
  if(choice.mode==='selection'){
   if(!base.focusBlockId||!base.selection)throw new Error('请先选择要发送的文字');
   const captured=base.nearby.find(x=>x.blockId===base.focusBlockId)?.sourceMarkdown;
   if(!captured)throw new Error('无法核对选区原始内容，请重新选择');
   const fresh=await this.readBlockMarkdown(base.focusBlockId);
   items.push({documentId,title:base.title,kind:'selection',blockId:base.focusBlockId,text:refreshSelection({selectedText:base.selection,originalBlock:captured},fresh)});
  }else if(choice.mode==='document'){
   items.push({documentId,title:base.title,kind:'document',text:await this.workHost.getDocumentMarkdown(documentId)});
  }
  for(const id of [...new Set(choice.documentIds)]){
   if(id===documentId&&choice.mode==='document')continue;
   items.push({documentId:id,title:await this.workHost.getDocumentTitle(id),kind:'document',text:await this.workHost.getDocumentMarkdown(id)});
  }
  for(const ref of refs){
   const fresh=await this.readBlockMarkdown(ref.blockId);
   refreshSelection({selectedText:ref.selectedText,originalBlock:ref.expectedOriginal},fresh);
  }
  const refLength=refs.reduce((total,ref)=>total+ref.selectedText.length+ref.blockId.length+ref.documentRootId.length+80,0);
  const contextText=buildContextPayload(items,120000-refLength);
  return {...base,contextText:contextText||'本次未附加文档正文'};
 }
 private setGenerating(root:HTMLElement,generating:boolean){this.modelControlsGenerating=generating;this.updateModelLocks();for(const panel of this.chatViews.keys())applyGeneratingState(panel,generating);if(!this.chatViews.has(root)&&root.isConnected)applyGeneratingState(root,generating);}
 private async stopCurrentRun(root:HTMLElement){
  if(!this.isHermesSurface(root))return;
  if(this.activeRunPhase==='preparing'){this.preSubmitCancelled=true;this.setStatus(root,'发送前已取消；草稿已保留，未请求 Hermes 停止');return;}
  const chatId=this.activeRunChatId;
  const thread=this.threads.find(item=>item.id===chatId);
  if(!chatId||!thread){this.setStatus(root,'本轮没有可确认的停止目标，请到 Hermes 核对');return;}
  if(thread.adapter!=='serve'){this.abortController?.abort();this.setStatus(root,'已请求停止原连接轮次；请核对 Hermes 最终状态');return;}
  try{
   const bridge=this.activeRunBridge;
   if(!bridge||bridge.chatId!==chatId||bridge.documentRootId!==thread.documentRootId)throw new Error('本轮连接身份不可确认');
   const result=await createBridgeClient({bridgeUrl:bridge.bridgeUrl,capabilityToken:bridge.capabilityToken},bridge.documentRootId).stopChat(chatId,bridge.runId);
   this.setStatus(root,result.state==='interrupted'?'Hermes 已确认本轮中断':result.state==='not_running'?'Bridge 未持有本轮活跃票据；请到 Hermes 核对':'无法确认仍是本轮，请到 Hermes 核对；未自动中断');
  }catch(error){this.setStatus(root,`停止结果未知，请到 Hermes 核对：${error instanceof Error?error.message:String(error)}`);}
 }
 private async send(root:HTMLElement){
  if(!this.isHermesSurface(root)||this.disposed||this.chatBusy())return;
  if(this.pendingProposal){this.setStatus(root,'请先接受或放弃待处理的修改建议');return;}
  const documentRootId=this.currentDocumentId();
  if(!isValidDocumentRootId(documentRootId)){this.setStatus(root,'请先打开一个思源文档');return;}
  const textarea=root.querySelector<HTMLTextAreaElement>('textarea')!;
  const draftText=textarea.value,text=draftText.trim();if(!text)return;
  const t=this.ensureThread();if(!t){this.setStatus(root,'请先打开一个思源文档');return;}
  if(t.adapter==='unresolved'||(t.state!=='ready'&&!(t.state==='pending'&&(t.adapter==='serve'||t.adapter==='studio')))){this.setStatus(root,'还在确认会话来源或上次发送结果，请稍后再试');return;}
  const frozenThread={...t};
  const frozenBridgeUrl=this.bridgeUrl,frozenBridgeToken=this.bridgeToken;
  const sendDocument=documentRootId,sendView=this.viewCleanup.get(root),sendScene=this.workLoadSeq;
  const sendDraft=this.activeDraft,sendReferences=this.references,sendChatView=this.chatViews.get(root),sendIdentity=this.mentionScene();
  const sendScopeId=this.threadWorkId,sendConnection=this.threadConnection;
  this.rememberThreads();
  const sendScope=sendConnection?this.sessionMemory.scope(sendScopeId,sendConnection):undefined;
  // Stream receipts keep updating the captured history even after another scope is activated.
  const updateOriginalThread=(change:(thread:ChatThread)=>ChatThread)=>{
   const current=this.threadWorkId===sendScopeId&&this.threadConnection===sendConnection;
   const threads=(current?this.threads:sendScope?.threads||[]).map(item=>item.id===t.id?change(item):item);
   if(sendScope)sendScope.threads=threads;
   if(current)this.threads=threads;
  };
  const sendCurrent=()=>!this.disposed&&root.isConnected&&this.viewCleanup.get(root)===sendView&&this.currentDocumentId()===sendDocument&&this.workLoadSeq===sendScene&&this.activeThreadId===frozenThread.id&&this.bridgeUrl===frozenBridgeUrl&&this.bridgeToken===frozenBridgeToken&&this.mentionScene()===sendIdentity&&this.activeDraft===sendDraft&&this.references===sendReferences&&this.chatViews.get(root)===sendChatView&&root.querySelector('[data-composer] textarea')===textarea&&this.isHermesSurface(root);
  this.sendInFlight=true;
  this.activeRunPhase='preparing';this.preSubmitCancelled=false;
  try{
  const legacyRoute=resolveThreadRoute(frozenThread)?.kind==='legacy';
  const workId=this.workController.currentWorkId;
  const choice=this.workController.contextChoice;
  const refs=this.references.list().map(x=>({...x}));
  const link=await this.workStore.chatLink(t.id);
  if(this.preSubmitCancelled)return;
  if(!workId&&frozenThread.documentRootId!==documentRootId){this.setStatus(root,'此文档仅供浏览；原对话属于其他文档，请返回原文档或在当前文档新建对话');return;}
  if(!link||link.workId!==workId||link.documentRootId!==frozenThread.documentRootId||link.connectionId!==frozenThread.connectionId||link.adapter!==frozenThread.adapter||link.profile!==frozenThread.profile||link.installId!==(frozenThread.installId??null)||link.storedSessionId!==(frozenThread.storedSessionId??null)||link.state!==frozenThread.state){this.setStatus(root,'会话关联已变化或缺失；草稿已保留，请核对后发送');return;}
  const pending=await this.workStore.listPending();
  if(this.preSubmitCancelled)return;
  if(pending.some(item=>item.id===`chat-run:${t.id}`)){this.setStatus(root,'上轮发送结果未核对；草稿已保留，不能重复提交');return;}
  const originalRefs=JSON.stringify(refs),originalChoice=JSON.stringify(choice);
  let snapshot:Snapshot;
  try{
   snapshot=await this.prepareRequestSnapshot(root,documentRootId,choice,refs);
   if(this.preSubmitCancelled)return;
   const current=this.threads.find(item=>item.id===t.id);
   if(this.workController.currentWorkId!==workId||this.activeThreadId!==frozenThread.id||this.currentDocumentId()!==documentRootId||this.bridgeUrl!==frozenBridgeUrl||this.bridgeToken!==frozenBridgeToken||current?.connectionId!==frozenThread.connectionId||current?.storedSessionId!==frozenThread.storedSessionId||current?.state!==frozenThread.state||JSON.stringify(this.references.list())!==originalRefs||JSON.stringify(this.workController.contextChoice)!==originalChoice)throw new Error('发送前项目、会话、连接或资料已变化；草稿已保留');
   const latest=await this.workStore.chatLink(t.id);
   if(this.preSubmitCancelled)return;
   if(!latest||latest.workId!==link.workId||latest.documentRootId!==link.documentRootId||latest.connectionId!==link.connectionId||latest.adapter!==link.adapter||latest.profile!==link.profile||latest.installId!==link.installId||latest.storedSessionId!==link.storedSessionId||latest.state!==link.state)throw new Error('发送前会话关联已变化；草稿已保留');
   if(textarea.value.trim()!==text)throw new Error('草稿在读取资料期间变化；请重新检查后发送');
  }catch(error){this.setStatus(root,error instanceof Error?error.message:String(error));return;}
  const request=freezeRequest({workId,chatId:frozenThread.id,connectionId:frozenThread.connectionId!,storedSessionId:frozenThread.storedSessionId??null,chatRootId:frozenThread.documentRootId,targetDocumentId:snapshot.documentId,documentId:snapshot.documentId,context:snapshot.contextText});
  const client=createBridgeClient({bridgeUrl:frozenBridgeUrl,capabilityToken:frozenBridgeToken},request.chatRootId);
  this.abortController=new AbortController();this.setGenerating(root,true);
  this.activeRunChatId=t.id;
  const activeRun:{chatId:string;documentRootId:string;bridgeUrl:string;capabilityToken:string;runId?:string}={chatId:t.id,documentRootId:request.chatRootId,bridgeUrl:frozenBridgeUrl,capabilityToken:frozenBridgeToken};
  this.activeRunBridge=activeRun;
  const intent={id:`chat-run:${t.id}`,kind:'chat' as const,workId,state:'unknown' as const,details:`Chat ${t.id} 发送意图已记录，结果待确认；attemptId=${crypto.randomUUID()}`,updatedAt:new Date().toISOString()};
  const assistantId=`stream-${Date.now()}`;
  let streamed='',accepted=false,consumedDraft=false,blockerDurable=false;
  const waitingNotice='消息已接受，正在等待回复';
  const activityConnection=this.connectionIdentity(),activityKey=JSON.stringify([activityConnection,t.id]);let activityRevision:number|undefined;
  const finishActivity=(state:'unread'|'review')=>{if(activityRevision!==undefined&&!this.disposed){this.replyActivities.update(activityKey,activityRevision,state,assistantId);this.renderReplyActivities();}};
  const renderObservedMessages=()=>{if(!this.disposed&&this.activeThreadId===t.id&&this.workController.currentWorkId===workId&&this.connectionIdentity()===activityConnection)for(const panel of this.chatViews.keys())if(panel.isConnected)this.renderMessages(panel);};
  const ownsMaterials=()=>JSON.stringify(sendReferences.list())===originalRefs&&JSON.stringify(this.workController.contextChoice)===originalChoice;
  const accept=()=>{if(accepted)return;accepted=true;if(sendCurrent()&&textarea.value===draftText&&ownsMaterials()){prepareOutgoingMessage(textarea);consumedDraft=true;}updateOriginalThread(item=>appendUserTurn(item,text,refs,{documentId:snapshot.documentId,focusBlockId:snapshot.focusBlockId,nearby:snapshot.nearby}));renderObservedMessages();if(sendCurrent())this.setStatus(root,waitingNotice);};
  const update=(content:string,status?:'complete'|'cancelled'|'error')=>{
   streamed=content;updateOriginalThread(item=>upsertAssistantTurn(item,assistantId,content,status));
   renderObservedMessages();
  };
  try{
   if(!frozenBridgeUrl)throw new Error('未配置 Bridge 地址');
   if(!frozenBridgeToken)throw new Error('Bridge 未配对');
   if(this.bridgeUrl!==frozenBridgeUrl||this.bridgeToken!==frozenBridgeToken)throw new Error('发送前 Bridge 配置已变化；草稿已保留');
   if(!legacyRoute){
    const {chat}=await client.chatForChat(request.chatId);
    if(this.preSubmitCancelled||this.abortController.signal.aborted)return;
    if(chat.chatId!==request.chatId||chat.documentRootId!==request.chatRootId||chat.connectionId!==request.connectionId||chat.kind!==link.adapter||chat.profile!==link.profile||chat.installId!==link.installId||chat.storedSessionId!==request.storedSessionId||chat.state!==link.state)throw new Error('Bridge Chat 身份或状态与正式关系不符；已阻止发送');
   }
   if(this.preSubmitCancelled||this.abortController.signal.aborted)return;
   if(this.bridgeUrl!==frozenBridgeUrl||this.bridgeToken!==frozenBridgeToken)throw new Error('发送前 Bridge 配置已变化；草稿已保留');
   await this.workStore.setPending(intent,{ifAbsent:true});
   blockerDurable=true;
   if(this.preSubmitCancelled||this.abortController.signal.aborted){
    try{await this.workStore.clearPending(`chat-run:${t.id}`,intent);blockerDurable=false;this.setStatus(root,'发送前已取消；草稿已保留，未提交');}
    catch{this.setStatus(root,'发送前已取消且未提交；未决阻塞记录清除失败，请人工核对，勿重复发送');}
    return;
   }
   if(this.bridgeUrl!==frozenBridgeUrl||this.bridgeToken!==frozenBridgeToken)throw new Error('发送前 Bridge 配置已变化；原未决记录已保留');
   if(this.preSubmitCancelled||this.abortController.signal.aborted)return;
   this.activeRunPhase='submitting';
   activityRevision=this.replyActivities.begin(activityKey,{connection:activityConnection,link});this.renderReplyActivities();
   const result=await streamThreadChat(frozenThread,text,snapshot,{bridgeUrl:frozenBridgeUrl,capabilityToken:frozenBridgeToken,documentRootId:request.chatRootId,references:refs},delta=>update(streamed+delta),this.abortController.signal,(event,raw,runId)=>{
    if(event==='run.started'&&runId&&this.activeRunBridge===activeRun)activeRun.runId=runId;
    if(event==='run.queued'||(event==='run.started'&&(frozenThread.adapter!=='serve'||typeof (raw as {userRowId?:unknown})?.userRowId==='number'))||(legacyRoute&&event==='message.delta'))accept();
   });
   if(!accepted&&result.state==='complete'&&legacyRoute)accept();
   let effectiveState=result.state==='complete'&&!accepted?'unknown':result.state;
   if(!legacyRoute){
    try{const {chat}=await client.chatForChat(t.id);
     if(chat.chatId!==request.chatId||chat.connectionId!==request.connectionId||chat.documentRootId!==request.chatRootId||chat.kind!==link.adapter||chat.profile!==link.profile||chat.installId!==link.installId||(request.storedSessionId!==null&&chat.storedSessionId!==request.storedSessionId))throw new Error('Bridge Chat 身份与冻结关系不符');
     if(result.state==='queued'&&chat.state==='ready')throw new Error('排队回执与 Bridge Chat 状态不符');
     if(chat.state==='ready'&&chat.storedSessionId){const confirmed=await this.workStore.confirmChatSession(link,chat.storedSessionId);if(activityRevision!==undefined)this.replyActivities.confirmTarget(activityKey,activityRevision,confirmed);updateOriginalThread(item=>this.threadFromLink(confirmed,item));}
     else if(effectiveState==='complete')effectiveState='unknown';
    }catch{await this.workStore.setPending({id:`chat-run:${t.id}`,kind:'chat',workId,state:'unknown',details:`Chat ${t.id} 持久会话同步未确认，须人工核对`,updatedAt:new Date().toISOString()});if(sendCurrent())this.setStatus(root,'发送后 Chat 身份同步未确认，已保留未决记录；请人工核对');return;}
   }
   if(effectiveState!=='complete')await this.workStore.setPending({id:`chat-run:${t.id}`,kind:'chat',workId,state:'unknown',details:`Chat ${t.id} 本轮状态 ${effectiveState}，须核对历史后继续`,updatedAt:new Date().toISOString()});
   else await this.workStore.clearPending(`chat-run:${t.id}`);
   if(effectiveState!=='complete'){
    const status=effectiveState==='queued'?'消息已排队；请核对 Hermes 会话后继续':effectiveState==='interrupted'?'Hermes 已确认本轮中断':'本轮结果未确认；请核对 Hermes 会话，勿重复发送';
    update(result.text||status,effectiveState==='interrupted'?'cancelled':'error');if(sendCurrent())this.setStatus(root,status);return;
   }
   this.workController.noteChat();
   const proposal=parseProposal(result.text,snapshot.nearby);
   if(proposal){this.pendingProposal={threadId:t.id,chatRootId:request.chatRootId,targetDocumentId:request.targetDocumentId,items:proposal.plan};this.proposalNeedsReview=false;update(proposal.text,'complete');}
   else update(result.text,'complete');
   finishActivity(result.text.trim()?'unread':'review');
   // Only consume the unchanged materials of the draft accepted by this request.
   if(consumedDraft&&sendCurrent()&&textarea.value===''&&ownsMaterials()){sendReferences.clear();this.workController.clearOnceContext();for(const panel of this.chatViews.keys())if(panel.isConnected)this.renderReferences(panel);}
   if(sendCurrent())this.updateConnectionUI(true);
  }catch(e:any){
   if(blockerDurable&&!legacyRoute&&!accepted&&e instanceof BridgeRunRejectedError){
    try{const retired=await this.workStore.clearPending(intent.id,intent);if(retired!==false){blockerDurable=false;if(activityRevision!==undefined)this.replyActivities.cancel(activityKey,activityRevision);this.renderReplyActivities();}
     if(sendCurrent())this.setStatus(root,`${e.message}${retired===false?'；原未决记录已变化，请核对，未清除':''}`);
    }catch{if(sendCurrent())this.setStatus(root,`${e.message}；本次未发送，未决记录清除失败，请核对`);}
    return;
   }
   if(!sendCurrent())return;
   if(blockerDurable){this.setStatus(root,e?.code==='studio_interaction_required'?`需在 Hermes Studio 处理；Chat ID：${t.id}。未决记录已保留。`:`本轮结果或后续状态未确认；Chat ID：${t.id}。原未决记录已保留，请人工核对，勿重复发送。`);return;}
   this.setStatus(root,`发送前检查或未决记录保存失败；草稿已保留，未提交：${e instanceof Error?e.message:String(e)}`);
  }finally{if(!this.disposed&&this.viewCleanup.get(root)===sendView&&this.operationNotices.get(root)===waitingNotice)this.setStatus(root,'');finishActivity('review');this.setGenerating(root,false);if(this.activeRunBridge===activeRun){this.abortController=undefined;this.activeRunChatId='';this.activeRunBridge=undefined;}}
  }catch(error){this.setStatus(root,`发送前无法核对会话：${error instanceof Error?error.message:String(error)}；草稿已保留`);}
  finally{this.sendInFlight=false;this.activeRunPhase=null;this.preSubmitCancelled=false;await this.restoreDurableNotice(sendCurrent);this.rememberThreads();}
 }

 private renderReplyActivities(){this.actionCenter?.refresh();for(const panel of this.activityPanels.values())panel.render();}
 private async openReplyActivity(root:HTMLElement,row:ReplyActivity):Promise<string>{
  const expected=row.target.link,connection=row.target.connection,view=this.viewCleanup.get(root);
  const available=()=>!this.disposed&&root.isConnected&&this.viewCleanup.get(root)===view&&this.connectionIdentity()===connection;
  const idle=()=>!this.chatBusy()&&!this.pendingProposal&&!this.workController.isTransitioning;
  const check=()=>{if(!available()||!idle())throw Error('当前视图、连接或操作状态已变化，请稍后重新打开原会话');};
  check();let navigation=this.workController.navigationVersion,activeChat=this.activeThreadId,history=this.historyVersion,generation=this.workLoadSeq;
  const sceneCurrent=()=>navigation===this.workController.navigationVersion&&activeChat===this.activeThreadId&&history===this.historyVersion&&generation===this.workLoadSeq;
  const ownScene=()=>{activeChat=this.activeThreadId;history=this.historyVersion;generation=this.workLoadSeq;};
  const readOriginal=async()=>{
   const link=await this.workStore.chatLink(expected.chatId);check();
   if(!sceneCurrent())throw Error('文档或会话选择已变化，请重新打开原会话');
   if(!link||!['ready','pending'].includes(link.state)||(['chatId','workId','documentRootId','connectionId','adapter','profile','installId','legacyBridgeUrl'] as const).some(key=>link[key]!==expected[key])||link.storedSessionId!==expected.storedSessionId)throw Error('原会话关系或身份已变化，请核对原关联；回复提示已保留');
   return link;
  };
  let link=await readOriginal();
  if(!this.chatScopeCurrent(link.workId,link.documentRootId)){
   const opening=link.workId?this.workController.openWorkDocument(link.workId,link.documentRootId):this.workController.openDocumentFromPage(link.documentRootId,null,available);
   navigation=this.workController.navigationVersion;await opening;check();
   if(navigation!==this.workController.navigationVersion||this.currentDocumentId()!==link.documentRootId)throw Error('原文档打开未确认，请重新核对');
   if(!link.workId){const preparation=this.prepareChatOperation(root,link.documentRootId,undefined,available);navigation=this.workController.navigationVersion;const owner=await preparation.scope;if(!preparation.isCurrent()||owner!==null)throw Error('原文档归属已变化，请核对原会话');}
   ownScene();link=await readOriginal();
  }
  if(!this.chatScopeCurrent(link.workId,link.documentRootId))throw Error('原文档或项目未确认，请重新核对');
  const thread=this.threads.find(item=>item.id===link.chatId);
  if(!thread||thread.connectionId!==link.connectionId||thread.documentRootId!==link.documentRootId||thread.adapter!==link.adapter||thread.profile!==link.profile||(thread.installId||null)!==link.installId||(thread.storedSessionId||null)!==link.storedSessionId||thread.legacyBridgeUrl!==link.legacyBridgeUrl)throw Error('原会话本地身份已变化，请重新核对');
  this.documentPanels.get(root)?.show('chat');
  if(this.activeThreadId!==link.chatId){await this.selectChat(root,link.chatId,link.connectionId);check();}
  else{this.renderThreads(root);this.renderMessages(root);}
  if(this.activeThreadId!==link.chatId)throw Error('原会话暂未打开，提示已保留');
  const area=root.querySelector<HTMLElement>('[data-messages]');
  if(area&&row.messageId)this.messageRenderers.get(area)?.revealMessage(row.messageId);
  return '已打开原会话；刷新后的历史请查看最近记录，阅读后可标为已查看。';
 }
 private async accept(root:HTMLElement){
  const source=this.pendingProposal;
  if(!source||this.proposalNeedsReview||this.chatBusy()||this.workController.isTransitioning)return;
  const proposal=structuredClone(source),connection=this.connectionIdentity(),navigation=this.workController.navigationVersion,workId=this.workController.currentWorkId,view=this.viewCleanup.get(root);
  const current=()=>!this.disposed&&root.isConnected&&this.viewCleanup.get(root)===view&&this.pendingProposal===source&&this.activeThreadId===proposal.threadId&&this.connectionIdentity()===connection&&this.workController.navigationVersion===navigation&&this.workController.currentWorkId===workId&&this.currentDocumentId()===proposal.chatRootId;
  const check=()=>{if(!current())throw Error('原会话、目标文档或视图已变化，请重新核对修改建议');};
  const render=()=>{if(!this.disposed)for(const panel of this.chatViews.keys())this.renderProposal(panel);};
  const report=(message:string)=>{if(!this.disposed&&root.isConnected&&this.viewCleanup.get(root)===view)this.setStatus(root,message);};
  const intent={id:`write:${proposal.threadId}:${proposal.targetDocumentId}`,kind:'write' as const,workId,state:'unknown' as const,details:`修改建议写入意图；目标文档=${proposal.targetDocumentId}，${proposal.items.length} 块；attemptId=${crypto.randomUUID()}。结果未确认时请核对原文，勿重复写入。`,updatedAt:new Date().toISOString()};
  let fenced=false,attempted=false;
  this.accepting=true;render();
  try{
   check();await this.workStore.setPending(intent,{ifAbsent:true});fenced=true;check();
   const result=await applyApprovedProposal(proposal,{
    getRoot:id=>this.workHost.getDocumentRoot(id),getMarkdown:id=>this.readBlockMarkdown(id),beforeWrite:check,
    updateMarkdown:async(id,markdown)=>{attempted=true;await this.api('/api/block/updateBlock',{id,data:markdown,dataType:'markdown'});},
   },true);
   check();if(!await this.workStore.clearPending(intent.id,intent))throw Error('未决记录已变化，不能确认本轮完成，请人工核对');
   fenced=false;this.pendingProposal=null;report(`已逐块写回 ${result.written} 块，读回校验通过`);
  }catch(error){
   let retained=attempted;
   if(fenced&&!attempted){try{retained=!await this.workStore.clearPending(intent.id,intent);}catch{retained=true;}}
   if(retained)this.proposalNeedsReview=true;
   const failure=error instanceof WriteFailure?error:null;
   report(attempted?`已尝试写入，结果需人工核对${failure?`（${failure.attempted}/${failure.total} 块已尝试）`:''}：${error instanceof Error?error.message:String(error)}；未决记录保留，勿重复写入。`:`未写入：${error instanceof Error?error.message:String(error)}${retained?'；未决记录未能解除，请先核对。':''}`);
  }finally{this.accepting=false;render();}
 }
 private readerReturn({label,route}:ReturnType<WorkPage['readerOrigin']>){
  return {label,projectId:route.kind==='detail'?route.workId:undefined,showProject:route.kind==='home',open:async(current:()=>boolean)=>{
   if(current()&&!this.disposed)await this.openWorkPage(route);
  }};
 }
 private async openWorkPage(route:WorkPageRoute):Promise<void>{
  const editor=this.currentEditor();
  const documentId=editor?.protyle?.block?.rootID||'';
  const input=editor&&isValidDocumentRootId(documentId)?extractEditorContext({document,activeProtyle:editor.protyle?.element,rootID:documentId}):null;
  const context:WorkPageContext|null=input?{documentId,title:input.title,focusBlockId:input.focusBlockId||null}:null;
  await this.workTab?.open(route,context);
 }
 private canReadInWorkbench():boolean{
  return !!this.readerFeature&&this.supportsReaderKernel();
 }
 private supportsReaderKernel():boolean{
  const version=window.siyuan?.config?.system?.kernelVersion;
  return typeof version!=='string'||supportsReaderVersion(version);
 }
 private async openDockReading(root:HTMLElement,workId=this.workController.currentWorkId,current=()=>true):Promise<void>{
  if(this.disposed||!root.isConnected)return;
  if(this.workController.isTransitioning)throw Error('项目正在切换，完成后请再打开。');
  if(!workId){await this.quickPickers.get(root)?.openFor('read');return;}
  if(!this.readerFeature)throw Error('阅读页暂不可用，请核对思源版本及插件加载状态。');
  await this.readerFeature.openWork(workId);
  if(root===this.floatingPanel&&current())root.hidden=true;
 }
 private ordinaryChatService(){
  return this.localChats??=new ModelChatService({store:new ModelChatStore(this.workflowStorage,this.identity.name),
   config:()=>({bridgeUrl:this.bridgeUrl,capabilityToken:this.bridgeToken}),
   verifyScope:async scope=>{
    if(!isValidDocumentRootId(scope.id)||await this.workHost.getDocumentRoot(scope.id)!==scope.id)throw Error('当前原生文档已变化，请重新打开。');
    if(scope.kind!=='document'&&(!(await this.workStore.listWorksReadOnly(this.workflowStorage)).includes(scope.id)
       ||(await this.workHost.getAttrs(scope.id))['custom-ai-work-v0']!=='1'))throw Error('此项目的正式归属已变化，请重新选择。');
   }});
 }
 private openOrdinaryChat(element:HTMLElement,context:ModelChatMountContext){
  const panel:ModelChatPanel=new ModelChatPanel({...context,element,defaultTarget:()=>this.chatPreferences.resolve(context.scope),pluginName:this.identity.name,service:this.ordinaryChatService(),
   openConnectionSettings:opener=>{
    const before=this.connectionIdentity();
    this.openSettings(opener,'hermes',()=>{
     if(!this.disposed&&this.modelChatPanels.has(panel)&&context.current()&&before!==this.connectionIdentity())
      void panel.refresh().catch(()=>{});
    });
   },
   current:()=>!this.disposed&&context.current(),manageProviders:(opener,useCodex)=>this.openChatProviders(opener,useCodex)});
  this.modelChatPanels.add(panel);
  void panel.open().catch(()=>{if(element.isConnected&&context.current())element.textContent='未能打开模型对话，请重开后核对本机记录。';});
  return {flushDraft:()=>panel.flushDraft(),dispose:()=>{this.modelChatPanels.delete(panel);panel.dispose();},
   updateShares:()=>panel.updateShares(),selectShare:(id:string)=>panel.selectShare(id),visibilityChanged:()=>panel.visibilityChanged()};
 }
 private refreshModelChatPanels(explicitCatalog=false){
  if(!this.disposed)for(const panel of this.modelChatPanels)void panel.refresh(explicitCatalog).catch(()=>{});
 }
 private openChatProviders(opener:HTMLElement,useCodex?:()=>void){
  this.modelChatProviders?.close();
  this.modelChatProviders=openModelChatProviders(opener,this.identity.name,()=>({bridgeUrl:this.bridgeUrl,capabilityToken:this.bridgeToken}),(changed,openingCodex)=>{
   this.modelChatProviders=undefined;
   if(this.disposed)return;
   if(!openingCodex||changed)this.refreshModelChatPanels();
   if(changed)this.readerFeature?.modelProvidersChanged();
  },()=>this.openSettings(opener,'hermes',()=>{if(opener.isConnected&&!this.disposed)this.openChatProviders(opener,useCodex);}),useCodex);
 }
 private dockChatScope(doc:Document):ModelChatScope|null{
  const panel=foregroundNativeTabPanel(doc);
  if(panel){
   const work=this.workTab?.workIdForPanel?.(panel)??this.readerFeature?.workIdForPanel?.(panel);
   if(work)return {kind:'work',id:work};
   if(!panel.matches('.protyle')||panel.closest('.hermes-reader'))return null;
  }
  const editor=this.currentEditor()?.protyle, id=editor?.block?.rootID;
  if(!panel&&doc.querySelector('.layout-tab-bar .item--focus[data-id]'))return null;
  if(!editor?.element?.isConnected||editor.element.closest('.fn__none,[hidden],[aria-hidden="true"]')||!isValidDocumentRootId(id)||panel&&!panel.contains(editor.element))return null;
  const work=this.workController.focusWorkForDocument(id);
  return work?{kind:'work',id:work}:{kind:'document',id};
 }
 private dockRoomScope(doc:Document):RoomScope|null{
  const target=this.dockChatScope(doc);
  if(!target||target.kind==='reader')return null;
  const workId=target.kind==='work'?target.id:this.workController.resolvedWorkForDocument(target.id);
  return workId?{workId}:{workId:null,documentRootId:target.id};
 }
 private hermesRoomPort(scope:RoomScope,visible:()=>boolean,signal:AbortSignal,preferLocal=this.confirmedConnectionId==='hermes-local'){
  const bridgeUrl=this.bridgeUrl,capabilityToken=this.bridgeToken;
  return createWorkBotRoomPort({roomTasks:this.roomTasks,
   ...(scope.workId===null?{...scope,hasDocument:async(id:string)=>!!await this.workHost.getDocumentPath(id)}:
    {...scope,hasWork:async(id:string)=>(await this.workStore.listWorksReadOnly(this.workflowStorage)).includes(id)&&!!await this.workService.readWork(id)}),
   storage:this.workflowStorage,client:createBridgeClient({bridgeUrl,capabilityToken,signal},''),
   preferLocal,
   current:()=>!this.disposed&&!this.settingsSaving&&visible()&&this.bridgeUrl===bridgeUrl&&this.bridgeToken===capabilityToken,
   onUnlink:key=>forgetRoom(this.workflowStorage,roomScopeKey(scope),key),
   onLinksChanged:()=>{for(const dock of this.dockRooms.values())dock.sync(true);},
  });
 }
 private async openDockRooms(root:HTMLElement,initial?:DockRoom){

  const dock=this.dockRooms.get(root),doc=root.ownerDocument;
  if(!dock||this.associationOpen)return;
  const origin=foregroundNativeTabPanel(doc);
  const visible=()=>!this.disposed&&root.isConnected&&this.dockRooms.get(root)===dock&&foregroundNativeTabPanel(doc)===origin;
  let current=visible;
  try{
   if(this.chatBusy()||this.pendingProposal||this.workController.isTransitioning)throw Error('请先完成当前发送、修改或项目切换。');
   const target=this.dockRoomScope(doc);
   if(!target)throw Error('请先打开一篇思源文档或进入项目，再关联 Hermes 群聊。');
   // Custom tabs own their Work. An ordinary document may have an unrelated chat retained on screen.
   let scope:RoomScope;
   if(origin&&!origin.matches('.protyle')&&target.workId!==null){
    scope=target;
   }else{
    const id=this.currentDocumentId();
    const preparation=this.prepareChatOperation(root,id,undefined,visible);
    current=preparation.isCurrent;
    const workId=await preparation.scope;
    if(!current())return;
    scope=workId?{workId}:{workId:null,documentRootId:id};
   }
   if(initial&&!sameRoomScope(initial.scope,scope))throw Error('群聊所属的文档或项目已变化，请重新选择。');
   const base=current,connection=this.connectionIdentity();
   current=()=>{
    if(!base()||this.settingsSaving||connection!==this.connectionIdentity())return false;
    const owner=this.dockRoomScope(doc);
    return !!owner&&sameRoomScope(owner,scope);
   };
   const id=scope.workId??scope.documentRootId;
   dock.sync(true);
   const title=await this.workHost.getDocumentTitle(id);
   if(!current())return;
   dock.show(scope,title||id,initial,current,(active,signal)=>this.hermesRoomPort(scope,active,signal));
  }catch(error){
   if(current())this.setScopePreparationStatus(root,error instanceof Error?error.message:'暂时无法打开 Hermes 群聊。');
  }
 }
 private mountModelChatDock(root:HTMLElement,shell:HTMLElement){
  const article=new ReaderAiContext(this.readerWorkContext);
  const dock=new DockModelChat(shell,()=>this.dockChatScope(root.ownerDocument),(element,scope,current)=>
   this.openOrdinaryChat(element,dockModelChatContext(scope,current,{
    workContext:this.readerWorkContext,materials:this.workMaterials,host:this.workHost,article,
    canInspectReader:()=>this.supportsReaderKernel(),
    linkedReaderNotes:ids=>linkedModelChatNotes((path,body)=>this.api(path,body),ids),
    readNativeText:async id=>{
     const data=await this.api('/api/block/getBlockKramdown',{id});
     if(!data||data.id!==id||typeof data.kramdown!=='string')throw Error('当前正文不可核验，请重新打开文档。');
     return data.kramdown;
    }
   })));
  this.modelChatDocks.set(root,dock);
 }
 private showModelConversation(root:HTMLElement){
  this.dockRooms.get(root)?.close();
  this.documentPanels.get(root)?.show('model-chat');
 }
 private showWorkConversation(root:HTMLElement):void{
  this.dockRooms.get(root)?.close();
  const shell=this.chatViews.get(root);
  if(shell&&shell.dataset.surface!=='chat'){
   shell.dataset.surface='chat';this.renderThreads(root);
  }
  this.documentPanels.get(root)?.show('chat');
 }
 private async openReaderWorkChat(workId:string,isCurrent:()=>boolean):Promise<void>{
  if(this.disposed||!isCurrent())return;
  const connection=this.connectionIdentity(),origin=this.workController.currentWorkId;
  const targetActive=()=>this.workController.currentWorkId===workId&&this.threadWorkId===workId&&this.threadConnection===connection&&this.threads.some(thread=>thread.id===this.activeThreadId);
  const reveal=()=>this.showWorkConversation(this.showChatDock('work'));
  const chooseChat=()=>this.openWorkPage({kind:'detail',workId,section:'sessions'});
  const blocked=()=>this.chatBusy()||this.pendingProposal||this.activeDraft?.pending||this.newChatInFlight||this.associationOpen;
  if(origin===workId){
   if(this.workController.isTransitioning)throw Error('项目正在切换，完成后可回到工作对话。');
   if(targetActive()){reveal();return;}
   if(blocked())throw Error('请先处理当前对话中的生成、关联或待核对操作。');
   return chooseChat();
  }
  if(blocked()||this.workController.isTransitioning)throw Error('请先处理当前对话中的生成、关联或待核对操作。');
  const navigation=this.workController.navigationVersion,generation=this.workLoadSeq,chat=this.activeThreadId;
  const current=()=>!this.disposed&&isCurrent()&&this.connectionIdentity()===connection&&this.workController.currentWorkId===origin&&this.workController.navigationVersion===navigation&&this.workLoadSeq===generation&&this.activeThreadId===chat&&!blocked();
  const [links,resume]=await Promise.all([this.workStore.listChats(workId),this.workStore.getResume(workId)]);
  if(!current())return;
  const memory=this.sessionMemory.scope(workId,connection);
  const id=memory.selected||resume?.chatId||(links.length===1?links[0].chatId:!links.length&&memory.threads.length===1?memory.threads[0].id:undefined);
  const original=links.find(link=>link.chatId===id);
  const remembered=memory.threads.find(thread=>thread.id===id);
  if(!id||(!original&&(links.length||!remembered)))return chooseChat();
  // Only this navigation may restore this exact thread. A removed/rebound link must never fall back to a new chat.
  const restore={workId,connection,chatId:id,thread:original?this.threadFromLink(original):remembered!,links,navigation:-1};
  const sameOrigin=()=>!this.disposed&&this.connectionIdentity()===connection&&this.workController.currentWorkId===origin
   &&this.workLoadSeq===generation&&this.activeThreadId===chat&&!blocked();
  try {
   const entering=this.workController.enterWork(workId,{
    isCurrent:()=>sameOrigin()&&isCurrent(),
    beforeSelect:async()=>{
     const fresh=await this.workStore.listChats(workId);
     const linked=fresh.find(link=>link.chatId===id);
     const bindingKeys=['workId','documentRootId','connectionId','adapter','profile','installId','storedSessionId','legacyBridgeUrl','state'] as const;
     const intact=original?linked&&bindingKeys.every(key=>original[key]===linked[key]):!fresh.length&&memory.threads.includes(remembered!);
     if(!sameOrigin()||this.workController.navigationVersion!==restore.navigation||!intact)throw Error('原对话关系已变化，请回到项目详情核对。');
     restore.links=fresh;this.readerChatRestore=restore;
    }
   });
   restore.navigation=this.workController.navigationVersion;await entering;
   if(this.disposed||this.connectionIdentity()!==connection||this.workController.navigationVersion!==restore.navigation)return;
   if(!targetActive()||this.activeThreadId!==id)throw Error('原对话已变化，请从项目详情重新核对。');
   reveal();
  }finally{if(this.readerChatRestore===restore)this.readerChatRestore=undefined;}
 }
 private showChatDock(target:'current'|'work'='current'):HTMLElement{
  if(!this.dockNavigation.size)this.rememberDockWindow();
  const item=[...document.querySelectorAll<HTMLElement>('.dock__item[data-type]')].find(button=>button.dataset.type===this.identity.dockId);
  if(item&&!item.classList.contains('dock__item--active'))item.click();
  let root=[...this.dockNavigation.keys()].find(element=>element!==this.floatingPanel&&element.isConnected&&!element.closest('.fn__none,[hidden],[aria-hidden="true"]'))||this.floatingPanel;
  if(!root?.isConnected){this.toggleFloatingPanel();root=this.floatingPanel;}
  if(!root)throw new Error('聊天侧栏暂不可打开，请重试');
  if(root===this.floatingPanel)root.hidden=false;
  this.sidebars.sync();
  // Explicit work/session commands still address the document conversation.
  if(target==='work')this.sidebars.showWork(root);
  return root;
 }
 private async preparePageSession(workId:string,association=false):Promise<HTMLElement>{
  if(this.disposed||this.chatBusy()||this.pendingProposal)throw new Error('当前生成或待处理修改期间不能切换会话；请先完成当前操作');
  if(association&&this.workController.currentWorkId!==workId)throw new Error('请先进入此项目，再关联会话。当前会话和草稿已保留。');
  if(this.workController.currentWorkId!==workId)await this.workController.enterWork(workId);
  if(this.disposed||this.chatBusy()||this.pendingProposal||this.workController.currentWorkId!==workId)throw new Error('当前项目或生成状态已变化，请重新打开会话');
  return this.showChatDock('work');
 }
 private mountWorkPage(element:HTMLElement,context:WorkPageContext|null,editors?:Protyle[]):WorkPage{
  markPluginRoot(element,this.name);
  const openMaterial=async(id:string,documentId:string,current:()=>boolean,mode:'document'|'pdf',selectedId=documentId)=>{
   if(this.disposed||!current())return;
   const reader=this.readerFeature;
   if(!reader)throw Error('阅读页暂不可用，请重新打开项目。');
   await reader.openWorkSource(id,documentId,this.readerReturn(page.readerOrigin(selectedId,undefined,id)),undefined,mode);
  };
  const checkStatus=async(id:string,expected:string,current:()=>boolean)=>{
   const canChange=()=>!this.disposed&&current()&&!this.chatBusy()&&!this.pendingProposal;
   if(!canChange())throw Error('请先处理正在回复或待接受的修改，再更改项目状态');
   const work=await this.workService.readWork(id);
   if(!work)throw Error('项目已移除或暂时无法读取');
   if(!canChange()||work.status!==expected)throw Error('页面或项目状态已变化，请刷新后重新确认');
  };
  const preview=homeTodoSource(this.todoService);
  const page:WorkPage=new WorkPage(element,{taskIntegration,projectVisibility:this.projectVisibility,catalog:this.workCatalog,context,focusTimer:this.focusTimer,projectColors:this.projectColors,
   scenes:{
    calendar:(host,state,group,closed)=>new CalendarPanel({
     ...this.calendarOptions(host.ownerDocument),host,initialDay:state.day,plan:state.planning,
     intent:{kind:'browse',view:state.view,category:state.category,group},closed,
     openProjectTimeline:(id,day)=>page.openProjectTimeline(id,day),
     addTask:(dueDay,category)=>this.openTodos({compose:true,dueDay,category,group})
    }),
    tasks:(host,seed,onSection,closed)=>new TodoPanel(this.todoService,{...this.todoOptions(host.ownerDocument),host,onSection},seed,closed)
   },
   homeCalendar:{history:this.calendarHistory,taskColors:this.taskColors,agenda:{...preview,dailyNotes:this.dailyLinks,verifyGroupWork:this.verifyGroupWork,reschedule:(...args)=>this.todoService.reschedule(...args)},
    enabled:()=>this.calendarUsage?.enabled??false,
    dueDays:(start,end,current,group,category)=>dueDays(preview,start,end,current,group,category)},
   graphService:this.todoService,projectService:this.todoService,
   verifyTransfer:async(id,group)=>{
    if(!(await this.workStore.listWorksReadOnly(this.workflowStorage)).includes(id))return false;
    if(group)return this.verifyGroupWork(id,group);
    const attrs=await this.workHost.getAttrs(id);
    return !this.disposed&&attrs['custom-ai-work-v0']==='1'&&(!Object.hasOwn(attrs,'id')||attrs.id===id);
   },
   shortcutLabel:key=>this.shortcutLabel(key),
   diaryGroups:async current=>{
    // Direct diary launch has no full catalog. Read only the registered
    // documents' attributes, never their children, tasks, chats or materials.
    const ids=await this.workStore.listWorksReadOnly(this.workflowStorage),names:string[]=[];
    for(let i=0;current()&&i<ids.length;i+=WORK_ATTR_BATCH_SIZE){
     const batch=ids.slice(i,i+WORK_ATTR_BATCH_SIZE);
     const attrs=await this.workHost.getAttrsBatch(batch).catch(()=>undefined);
     const missing=batch.filter(id=>!attrs?.has(id));
     const collect=(value:Record<string,string>)=>{
      if(value['custom-ai-work-v0']==='1'&&!(this.projectVisibility.hidden&&value['custom-ai-work-status']==='completed'))names.push(readGroup(value)??'');
     };
     for(const value of attrs?.values()??[])collect(value);
     if(missing.length)await readWorkRows(missing,4,async id=>{
      if(!current())return;
      const value=await this.workHost.getAttrs(id).catch(()=>undefined);
      if(value&&(!value.id||value.id===id))collect(value);
     });
    }
    return names;
   },
   diary:{
    notes:this.dailyNotes,editors,
    related:{service:this.diaryTags,settings:(source:HTMLElement)=>this.openSettings(source,'diary'),
     open:async(id:string)=>{if(!this.disposed&&isValidDocumentRootId(id))await openTab({app:this.app,doc:{id,action:['cb-get-focus']}});}},
    tasks:{service:this.todoService,storage:this.workflowStorage,taskColors:this.taskColors,projects:(id?:string)=>this.taskProjects(id),
     projectNames:()=>page.workNames(),openBlock:async(id:string)=>{if(!this.disposed)await openTab({app:this.app,doc:{id,action:['cb-get-focus']}});}},
    create:(host,id,ready)=>new Protyle(this.app,host,{blockId:id,rootId:id,action:[],
     render:{title:false,breadcrumb:false,gutter:true,scroll:true,background:false},after:ready}),
    openWindow:id=>openWindow({doc:{id}}),report:message=>{if(!this.disposed)showMessage(message,5000,'error');}
   },
   homeTodos:{service:preview,editTask:this.editTask,taskFocus:this.taskFocus,verifyGroupWork:this.verifyGroupWork,open:seed=>this.openTodos(seed),
    openBlock:async id=>{if(!this.disposed)await openTab({app:this.app,doc:{id,action:['cb-get-focus']}});}},
   pluginName:this.name,botRooms:(workId,pageCurrent,signal)=>this.hermesRoomPort({workId},pageCurrent,signal),
   shelf:this.canReadInWorkbench()?{
    intake:new BookIntake({
     creator:this.workCreator,service:this.workService,
     setup:async signal=>{
      const [works,notebooks,notebookId]=await Promise.all([
       this.selectableWorks(undefined,signal),this.workHost.listNotebooks(),this.readWorkNotebookSetting()
      ]);
      return {works:works.map(w=>this.projectVisibility.hidden?w:{id:w.id,title:w.title,unavailable:w.unavailable}),notebooks,notebookId};
     },
     search:async(q,boxes)=>{
      const docs=await this.workCreator.searchDocuments(q,boxes);
      const originals=await this.catalogOriginals(docs.map(d=>d.id));
      return docs.filter(d=>originals.has(d.id));
     },
     file:file=>this.readerFeature!.prepareShelfFile(file),
     locate:async choice=>{
      if(choice.file)await this.api('/api/sqlite/flushTransaction',{});
      return locateBook(choice,{
       ids:()=>this.workStore.listWorksReadOnly(this.workflowStorage),documents:this.readerDocuments,
       attrs:id=>this.workHost.getAttrs(id),query:stmt=>this.api('/api/query/sql',{stmt})
      });
     },
     reference:(work,doc,current)=>this.readerWorkContext.reference(work,doc,current),
     pin:(work,doc,title,current,pdf)=>this.readerFeature!.pinWorkBook(work,doc,title,current,pdf)
    }),
    bookPosition:(work,source)=>this.readerFeature!.bookPosition(work,source),
    readBook:async(work,source,current)=>{
     if(!this.disposed&&current())await this.readerFeature!.openWorkSource(work,source,this.readerReturn(page.readerOrigin(source)));
    },
    choose:()=>{void this.readerFeature?.open().catch(()=>showMessage('无法打开阅读项目列表，请重试。',5000,'error'));},
    start:(snapshot,home)=>this.readingShelf.start(snapshot,home),
    setOnShelf:(entry,on)=>this.readingShelf.setOnShelf(entry,on),
    review:(entry,current)=>this.readerFeature!.savedShelfReviews(entry,current),
    open:async(entry,current,review)=>{
     const active=()=>!this.disposed&&current();
     const origin=this.readerReturn(page.readerOrigin(entry.sourceId,entry.workspaceId));
     if(!entry.workId)await this.readingShelf.verifyStandalone(entry,active);
     if(active())await this.readerFeature!.reopenShelfReading(entry,active,origin,review);
    }
   }:undefined,
   recentReading:this.canReadInWorkbench()?(id,titleOf)=>this.readerFeature!.recentReading(id,titleOf):undefined,
   documentResumes:()=>this.workStore.listResume(),
   hasReadingProgress:id=>this.readerFeature?.hasReadingProgress(id)??Promise.resolve(false),actions:{
   todayNote:()=>{void this.openDiary();},openSidebar:()=>this.openWorkspaceSidebar(),
   calendar:(day,plan,intent)=>this.openCalendar(day,plan,intent),shortcuts:()=>this.showActions(),
   todos:workId=>this.openTodos({workId}),
   addTodo:workId=>this.openTodos({workId,compose:true}),
   modelChat:(id,current)=>{if(this.disposed||!current())return;const root=this.showChatDock('work');const scope=this.dockChatScope(root.ownerDocument);if(scope?.kind!=='work'||scope.id!==id)throw Error('请在此项目的详情页重新打开模型对话。');this.showModelConversation(root);},
   resumeReading:this.canReadInWorkbench()?(id,reading,current)=>this.readerFeature!.resumeReading(id,reading,()=>!this.disposed&&current(),this.readerReturn(page.readerOrigin(reading.sourceId))):undefined,
   resumeDocument:async(id,documentId,current)=>{
    await this.workController.resumeWork(id,{documentId,isCurrent:()=>!this.disposed&&current(),beforeSelect:async()=>{
     await this.readerWorkContext.assertReviewSource(id,documentId);
    }});
    if(!this.disposed&&this.workController.currentWorkId===id)this.showChatDock('work');
   },
   openReader:this.canReadInWorkbench()?async(id,current)=>{if(current()&&!this.disposed)await this.readerFeature?.openWork(id,this.readerReturn(page.readerOrigin()));}:undefined,
   classifyMaterial:(workId,row,next,current)=>this.workMaterials.classify(workId,row,next,()=>!this.disposed&&current()),
   resolveMaterial:(workId,row,current)=>this.workMaterials.resolve(workId,row,()=>!this.disposed&&current()),
   openSharedNote:async(documentId,current)=>{if(!this.disposed&&current())await openTab({app:this.app,doc:{id:documentId}});},
   openMaterial:this.canReadInWorkbench()?(id,documentId,current)=>openMaterial(id,documentId,current,'document'):undefined,
   openPdfMaterial:this.canReadInWorkbench()?(id,documentId,current,selectedId)=>openMaterial(id,documentId,current,'pdf',selectedId):undefined,
   addPdfMaterial:this.canReadInWorkbench()?async(workId,file,current)=>{
    if(this.disposed||!current())return;
    const reader=this.readerFeature;
    if(!reader)throw Error('阅读页暂不可用，请重新打开项目。');
    const sourceId=await reader.importWorkPdf(workId,file,current);
    await openMaterial(workId,sourceId,current,'pdf');
   }:undefined,
   addEpubMaterial:this.canReadInWorkbench()?async(workId,file,current,navigationCopy)=>{
    if(this.disposed||!current())return;
    const reader=this.readerFeature;
    if(!reader)throw Error('阅读页暂不可用，请重新打开项目。');
    const sourceId=await reader.importWorkEpub(workId,file,current,navigationCopy);
    await openMaterial(workId,sourceId,current,'document');
   }:undefined,
   startDocument:async(captured,pageCurrent)=>{
    const current=()=>!this.disposed&&pageCurrent();
    await this.workController.openDocumentFromPage(captured.documentId,captured.focusBlockId,current);
    if(current())this.showChatDock('work');
   },
   enter:async id=>{await this.workController.enterWork(id);this.showChatDock('work');},
   resume:async id=>{await this.workController.resumeWork(id);this.showChatDock('work');},
   openDocument:async(id,documentId,current)=>{
    const guard=current?{isCurrent:current,beforeSelect:async()=>{await this.readerWorkContext.assertReviewSource(id,documentId);}}:undefined;
    await this.workController.openWorkDocument(id,documentId,null,undefined,guard);this.showChatDock('work');
   },
   create:async (captured,mode,groups)=>{await this.workCreateForm.open(captured,mode,groups);},
   settings:()=>this.openSettings(element),
   readingModel:this.canReadInWorkbench()?(id,source)=>this.readerFeature?.openGenerationSettings(source,id):undefined,
   addGoal:(id,currentGoal,title)=>this.workGoalForm.open(id,title,currentGoal),
   setTags:(id,tags,expected,current)=>this.taskColors.assign(id,tags,expected,current),
   setPeriod:(id,period,expected,current)=>this.workService.setPeriod(id,period,expected,()=>!this.disposed&&current()),
   setGroup:(id,group,expected,current)=>this.workService.setGroup(id,group,expected,()=>!this.disposed&&current()),
   checkStatus,
   setStatus:async(id,status,expectedStatus,current)=>{
    const canChange=()=>!this.disposed&&current()&&!this.chatBusy()&&!this.pendingProposal;
    await checkStatus(id,expectedStatus,current);
    await this.workService.setStatus(id,status,true,{expectedStatus,isCurrent:canChange,
      beforeComplete:async()=>{
       const tree=await readProjectTree(this.todoService.kernel,await this.todoService.read(),id,canChange);
       if(tree.unfinished)throw Error('项目仍有 '+tree.unfinished+' 项任务未完成，请重新核对。');
      }});
    return true;
   },
   linkDocument:async(id,captured,pageCurrent=()=>true)=>{
    const currentPage=()=>!this.disposed&&pageCurrent();
    if(!currentPage())return false;
    if(this.chatBusy()||this.pendingProposal)throw new Error('生成或待处理修改期间不能关联资料');
    const current=this.currentDocumentId();
    if(current&&current!==captured.documentId)throw new Error('当前编辑器已切换文档；请重新从目标文档打开主页，再关联资料');
    const work=await this.workService.readWork(id);
    if(!currentPage())return false;
    if(!work)throw new Error('项目已移除，请刷新后重新选择');
    if(this.chatBusy()||this.pendingProposal||this.currentDocumentId()!==current)throw new Error('当前文档或会话状态已变化，请重新核对关联目标');
    if(!await askDecision(element,{title:'关联项目资料',accept:'关联资料',
      message:documentLinkConfirmation({id:captured.documentId,title:captured.title},work)}))return false;
    if(!currentPage())return false;
    const checkCurrent=()=>{
     if(!currentPage())throw new Error('资料选择已改变，请重新选择项目');
     if(this.chatBusy()||this.pendingProposal)throw new Error('当前会话状态已变化；未关联资料，请处理后重新确认');
     const after=this.currentDocumentId();
     if(after&&after!==captured.documentId)throw new Error('当前编辑器已切换文档；未关联旧文档');
    };
    checkCurrent();
    await this.workService.linkExternalDocument(id,captured.documentId,true,checkCurrent);
    return true;
   },
   newChat:async id=>{const root=await this.preparePageSession(id);await this.startNewChat(root);},
   associateChat:async(id,current)=>{const root=this.showChatDock('work');await this.associateStudio(root,id,current);},
   openChat:async(id,link)=>{const root=await this.preparePageSession(id);await this.selectChat(root,link.chatId,link.connectionId);},
  }});
  return page;
 }
 private disposeChatView(root:HTMLElement){
  root.querySelector(':scope > .sac-dock-pages')?.remove();
  this.dockNavigation.get(root)?.dispose();this.dockNavigation.delete(root);
  this.sidebars.unmount(root);
  this.modelChatDocks.get(root)?.dispose();this.modelChatDocks.delete(root);this.modelControls.get(root)?.dispose();this.modelControls.delete(root);this.adoptionPanels.get(root)?.dispose();this.adoptionPanels.delete(root);this.adoptionSources.delete(root);this.knowledgePanels.get(root)?.dispose();this.knowledgePanels.delete(root);this.replySyncPanels.get(root)?.dispose();this.replySyncPanels.delete(root);this.activityPanels.get(root)?.dispose();this.activityPanels.delete(root);this.settingsDialog?.dispose();this.documentPanels.get(root)?.dispose();this.documentPanels.delete(root);this.quickPickers.get(root)?.dispose();this.quickPickers.delete(root);this.statusRetry.delete(root);this.operationNotices.delete(root);if(this.associationRoot===root)this.closeAssociation();if(this.chatViews.has(root))this.saveDraft(root);this.viewCleanup.get(root)?.();this.viewCleanup.delete(root);this.workController.detachRoot(root);this.chatViews.delete(root);}
 private chatBusy(){return [...this.modelControls.values()].some(control=>control.isSaving)||this.settingsSaving||this.sendInFlight||this.preparing||Boolean(this.abortController)||this.accepting||Boolean(this.answerAdoption?.isBusy);}
 private bindChatActions(root:HTMLElement):void{
  root.querySelector<HTMLButtonElement>('[data-action="chat-menu-new"]')!.onclick=()=>{void this.startNewChat(root);};
  root.querySelector<HTMLButtonElement>('[data-action="open-associated-chat"]')!.onclick=()=>this.openAssociatedChat(root);
 }
 private updateAssociationButtons(disabled:boolean):void {
  for(const root of this.chatViews.keys()){
   root.querySelectorAll<HTMLButtonElement>('[data-action="associate-studio"],[data-action="associate-hermes-room"]').forEach(button=>button.disabled=disabled);
   this.renderConnectionChoices(root);
  }
 }
 private closeAssociation(){this.associationGeneration++;this.associationDirectory?.dispose();this.associationDirectory=undefined;this.associationOverlay?.remove();this.associationOverlay=undefined;this.associationRoot=undefined;this.associationOpen=false;this.updateAssociationButtons(false);}
 private chatScopeKey(workId=this.workController.currentWorkId,documentId=this.workController.activeDocumentId||this.currentDocumentId()){return workId||JSON.stringify(['document',documentId]);}
 private prepareChatOperation(root:HTMLElement,documentRootId:string,targetWorkId?:string,pageCurrent:()=>boolean=()=>true){
  const chatConnectionVersion=this.chatConnectionVersion;
  const operation=++this.chatScopePreparationVersion,documentId=this.currentDocumentId(),connection=this.connectionIdentity(),view=this.viewCleanup.get(root),selected=this.selectedConnectionId,confirmed=this.confirmedConnectionId;
  const targetIdentity=()=>{const target=this.selectedConnection();return target?JSON.stringify([target.id,target.kind,target.profile,target.installId]):'';},identity=targetIdentity();
  let workId=this.workController.currentWorkId,scene=this.chatScopeKey(),generation=this.workLoadSeq,navigation=this.workController.navigationVersion;
  const isCurrent=()=>!this.disposed&&pageCurrent()&&!this.settingsSaving&&this.chatConnectionVersion===chatConnectionVersion&&operation===this.chatScopePreparationVersion&&root.isConnected&&this.chatViews.has(root)&&this.viewCleanup.get(root)===view&&this.currentDocumentId()===documentId&&this.connectionIdentity()===connection&&this.selectedConnectionId===selected&&this.confirmedConnectionId===confirmed&&targetIdentity()===identity&&this.workController.navigationVersion===navigation&&this.workController.currentWorkId===workId&&this.chatScopeKey()===scene&&this.workLoadSeq===generation;
  const beforeSceneChange=(owner:string|null)=>{
   if(!isCurrent())throw new Error('文档、连接或视图已变化，请重新操作');
   // Only the controller's proven transition may own one scene load. An external
   // reload during that load increments the version again and invalidates this action.
   workId=owner;scene=this.chatScopeKey(owner,documentRootId);generation++;
  };
  const preparing=targetWorkId?Promise.resolve(targetWorkId):this.workController.prepareChatScope(documentRootId,{isCurrent,beforeSceneChange});
  // prepareChatScope increments navigation synchronously before its first read.
  navigation=this.workController.navigationVersion;
  return {scope:preparing,isCurrent};
 }
 private chatScopeCurrent(workId:string|null,documentId:string){return !this.disposed&&this.workController.currentWorkId===workId&&(workId!==null||this.workController.activeDocumentId===documentId)&&this.currentDocumentId()===documentId;}
 private connectionIdentity(){return this.sessionMemory.connection(this.bridgeUrl,this.bridgeToken);}
 private rememberThreads(){if(this.threadConnection){const scope=this.sessionMemory.scope(this.threadWorkId,this.threadConnection);scope.threads=this.threads;scope.selected=this.activeThreadId;}}
 private saveDraft(root:HTMLElement){if(!this.activeDraft)return;const textarea=root.querySelector<HTMLTextAreaElement>('[data-composer] textarea');if(textarea)this.activeDraft.text=textarea.value;}
 private activateBridgeScope():void{
  const scopeId=this.chatScopeKey(),connection=this.connectionIdentity(),scope=this.sessionMemory.scope(scopeId,connection);
  // A verified Bridge commit must not leave editable inputs attached to the old private draft.
  // Keep frozen Chat identities available while their authoritative reread is pending; history stays private.
  if(!scope.threads.length){scope.threads=this.threads.map(thread=>({...thread,messages:[]}));scope.selected=this.activeThreadId;}
  this.threads=scope.threads;this.activeThreadId=this.threads.some(thread=>thread.id===scope.selected)?scope.selected:this.threads[0]?.id||'';
  this.threadWorkId=scopeId;this.threadConnection=connection;this.activateDraft();this.rememberThreads();
  for(const root of this.chatViews.keys()){this.renderThreads(root);this.renderMessages(root);}
 }
 private activateDraft(){
  if(!this.threadConnection){this.threadWorkId=this.chatScopeKey();this.threadConnection=this.connectionIdentity();this.rememberThreads();}
  this.activeDraft=this.sessionMemory.draft(this.chatScopeKey(),this.draftIdentity(),this.activeThreadId);
  this.references=this.activeDraft.references;
  this.workController.restoreContext(this.activeDraft.context);
  for(const root of this.chatViews.keys()){const textarea=root.querySelector<HTMLTextAreaElement>('[data-composer] textarea');if(textarea)textarea.value=this.activeDraft.text;this.renderReferences(root);this.closeMentionPicker(root);this.operationNotices.delete(root);this.statusRetry.delete(root);this.renderStatus(root);this.syncModelControls(root,true);}
 }
 private setScopePreparationStatus(root:HTMLElement,message:string):void {
  this.setStatus(root,message);
 }
 private workflowIdle(root:HTMLElement):boolean{return !this.disposed&&root.isConnected&&this.chatViews.has(root)&&!this.chatBusy()&&!this.pendingProposal&&!this.workController.isTransitioning;}
 private async openAnswerWorkflow(root:HTMLElement,button:HTMLButtonElement):Promise<void>{
  if(!this.workflowIdle(root)||!this.isHermesSurface(root))throw Error('请先处理当前生成、导航或修改建议');
  const thread=this.threads.find(item=>item.id===this.activeThreadId),id=button.closest<HTMLElement>('[data-message-id]')?.dataset.messageId,message=thread?.messages.find(item=>item.id===id);
  if(!thread||!message||message.role!=='assistant'||message.status!=='complete'||!message.content.trim())throw Error('请先等待完整普通回答');
  const body=message.content,scene=this.iterationScene(root);
  const current=()=>this.iterationScene(root)===scene&&this.threads.find(item=>item.id===thread.id)?.messages.some(item=>item.id===id&&item.role==='assistant'&&item.status==='complete'&&item.content===body)===true;
  if(button.dataset.messageAction==='adopt'){
   const url=this.bridgeUrl,token=this.bridgeToken,documentId=this.currentDocumentId();if(!isValidDocumentRootId(documentId))throw Error('请先打开要追加的原文档');
   const namespace=await pairedBridgeNamespace(this.privateDesktop?.pairingOrigin??url,token);if(!current()||!this.workflowIdle(root)||url!==this.bridgeUrl||token!==this.bridgeToken)throw Error('回答来源已变化');
   const source:AdoptionSource={conversationKey:JSON.stringify(['hermes-answer-v1',namespace,thread.adapter,thread.connectionId,thread.profile,thread.installId||null,thread.storedSessionId||thread.id,thread.legacyBridgeUrl||null]),...(message.remoteMessageId?{messageId:message.remoteMessageId}:{}),role:'assistant',complete:true,content:body,documentId};
   const sourceCurrent=()=>current()&&!this.disposed&&root.isConnected&&this.chatViews.has(root)&&!this.settingsSaving&&!this.sendInFlight&&!this.preparing&&!this.abortController&&!this.accepting&&!this.pendingProposal&&!this.workController.isTransitioning;
   this.showAnswerAdoption(root,source,sourceCurrent);
  }
 }
 private getAnswerAdoption():AnswerAdoptionController {
  return this.answerAdoption??=new AnswerAdoptionController({storage:this.workflowStorage,pendingStore:this.workStore.pendingPort(this.workflowStorage),native:new SiYuanAnswerAdoptionNative({api:(path,body)=>this.api(path,body),document,lute:window.Lute}),isCurrent:source=>[...this.adoptionSources.values()].some(value=>value.key===JSON.stringify(source)&&value.current())});
 }
 private showAnswerAdoption(root:HTMLElement,source?:AdoptionSource,isCurrent?:()=>boolean):void{
  if(!this.workflowIdle(root))throw Error('请先处理当前操作，再核对文档采纳');
  const existing=this.adoptionPanels.get(root);if(existing){existing.focus();return;}
  const overlay=root.ownerDocument.createElement('div');markPluginRoot(overlay,this.name);overlay.className='sac-create-overlay';overlay.dataset.workbenchAnswerAdoption='';
  if(source&&isCurrent)this.adoptionSources.set(root,{key:JSON.stringify(source),current:isCurrent});
  root.ownerDocument.body.append(overlay);
  const panel=new AnswerAdoptionPanel(overlay,{controller:this.getAnswerAdoption(),source,target:source?{documentId:source.documentId,title:readEditorDocumentTitle(this.currentEditor()?.protyle?.element)||'当前文档'}:undefined,listNotebooks:()=>this.workHost.listNotebooks(),copyText:async text=>{const clipboard=root.ownerDocument.defaultView?.navigator.clipboard;if(!clipboard?.writeText)throw Error('剪贴板不可用，请选择原文复制');await clipboard.writeText(text);},isCurrent,onClose:()=>{overlay.remove();if(this.adoptionPanels.get(root)===panel){this.adoptionPanels.delete(root);this.adoptionSources.delete(root);}}});
  this.adoptionPanels.set(root,panel);overlay.querySelector<HTMLButtonElement>('[data-adoption-action="close"]')?.focus({preventScroll:true});
 }
 private iterationScene(root:HTMLElement):string {return JSON.stringify([this.disposed,root.isConnected,this.currentDocumentId(),this.workController.currentWorkId,this.workController.navigationVersion,this.workLoadSeq,this.activeThreadId,this.connectionIdentity(),root.querySelector<HTMLElement>('.hwb-chat')?.dataset.surface]);}
 private getKnowledgeScope(choice:KnowledgeScopeChoice,signal?:AbortSignal):Promise<KnowledgeScope>{return boundedKnowledgeRead(readSignal=>this.readKnowledgeScope(choice,readSignal),signal);}
 private async readKnowledgeScope(choice:KnowledgeScopeChoice,signal:AbortSignal):Promise<KnowledgeScope>{
  signal?.throwIfAborted();if(choice==='all')return freezeKnowledgeScope({kind:'all'});
  const documentId=this.currentDocumentId(),workId=this.workController.currentWorkId,navigation=this.workController.navigationVersion;
  const check=()=>{signal?.throwIfAborted();if(this.disposed||documentId!==this.currentDocumentId()||workId!==this.workController.currentWorkId||navigation!==this.workController.navigationVersion)throw Error('当前文档或项目已变化，请重新检索');};
  const host=new SiYuanWorkHost((path,body)=>{check();return this.api(path,body,signal);});const service=new WorkService(host,this.workStore);
  let ids=[documentId];
  if(choice==='work'){if(!workId)throw Error('当前没有选定项目，可检索当前文档');const children=await boundedKnowledgeRead(()=>host.listDescendantDocuments(workId),signal);check();const external=await boundedKnowledgeRead(()=>service.listExternalDocuments(workId),signal);check();ids=[documentId,workId,...children,...external];}
  const roots=[...new Set(ids.filter(isValidDocumentRootId))];if(!roots.length||roots.length>200)throw Error('请先选择有效且不超过 200 篇的文档范围');
  const documents:KnowledgeDocument[]=[];
  for(const rootId of roots){const info=await boundedKnowledgeRead(readSignal=>this.api('/api/block/getBlockInfo',{id:rootId},readSignal),signal);check();if(!info||info.rootID!==rootId||info.id!==undefined&&info.id!==rootId)throw Error('文档来源未核实');const title=await boundedKnowledgeRead(()=>host.getDocumentTitle(rootId),signal);check();documents.push({rootId,box:info.box,path:info.path,title});}
  return freezeKnowledgeScope({kind:'documents',documents});
 }
 private mountKnowledgePanel(root:HTMLElement,shell:HTMLElement):void {
  const panel=new KnowledgePanel(shell.querySelector<HTMLElement>('[data-knowledge-panel]')!,{api:(path,body,signal)=>this.api(path,body,signal),currentScene:()=>this.iterationScene(root),getScope:(choice,signal)=>this.getKnowledgeScope(choice,signal),addReference:(block,current)=>this.addKnowledgeReference(root,block,current),openDocument:async(_id,blockId,current)=>{if(this.disposed||!root.isConnected||!current()||this.chatBusy()||this.pendingProposal||this.workController.isTransitioning)throw Error('页面或当前操作已变化，请重新打开来源');await openTab({app:this.app,doc:{id:blockId,action:['cb-get-focus']}});}});
  this.knowledgePanels.set(root,panel);
 }
 private async addKnowledgeReference(root:HTMLElement,block:KnowledgeBlock,isCurrent:()=>boolean):Promise<void>{
  const current=()=>!this.disposed&&root.isConnected&&this.chatViews.has(root)&&isCurrent()&&!this.chatBusy()&&!this.pendingProposal&&!this.workController.isTransitioning;
  if(!current())throw Error('页面或操作状态已变化，引用未加入');
  this.references.add({id:`quote-${++this.quoteSeq}`,blockId:block.id,documentRootId:block.rootId,documentTitle:block.title,selectedText:block.markdown,startOffset:null,endOffset:null,capturedBlockKramdown:block.markdown,expectedOriginal:block.markdown,createdAt:new Date().toISOString()});
  for(const view of this.chatViews.keys())this.renderReferences(view);
 }
 private async replyTargetCurrent(expected:ChatLink):Promise<boolean>{
  const actual=(await this.workStore.listAllChatsReadOnly(this.workflowStorage)).find(link=>link.chatId===expected.chatId);
  return !this.disposed&&Boolean(actual)&&(['chatId','workId','documentRootId','connectionId','adapter','profile','installId','storedSessionId','legacyBridgeUrl','state'] as const).every(key=>actual![key]===expected[key]);
 }
 private async readReplySnapshot(link:ChatLink,signal:AbortSignal){
  const url=this.bridgeUrl,token=this.bridgeToken,evidence=this.companionEvidence;
  if(!evidence||evidence.url!==url||evidence.token!==token||!evidence.metadata?.capabilities.includes(HERMES_HISTORY_SNAPSHOT_CAPABILITY))throw Object.assign(Error('当前配套没有完整历史只读快照能力，请更新配套后检查；原会话仍可正常打开'),{code:'history_snapshot_unsupported'});
  if(!await this.replyTargetCurrent(link)||url!==this.bridgeUrl||token!==this.bridgeToken)throw Error('原会话关系或连接已变化');
  const snapshot=await createBridgeClient({bridgeUrl:url,capabilityToken:token},link.documentRootId).historySnapshotForChat(link.chatId,signal);
  if(!await this.replyTargetCurrent(link)||url!==this.bridgeUrl||token!==this.bridgeToken||signal.aborted)throw Error('原会话关系或连接已变化');
  return snapshot;
 }
 private async openWorkFromDock(root:HTMLElement,route:WorkPageRoute,current:()=>boolean):Promise<void>{
  if(this.disposed||!root.isConnected||!current())return;
  await this.openWorkPage(route);
  if(!this.disposed&&root===this.floatingPanel&&root.isConnected&&current())root.hidden=true;
 }
 private async createWorkFromDock(documentId:string|null=this.currentDocumentId(),mode:'blank'|'current'='blank'):Promise<void>{
  if(this.disposed)return;
  // WorkCreator.prepare resolves the frozen document's title once, after the dialog opens.
  await this.workCreateForm.open(documentId?{documentId,title:''}:null,mode);
 }
 private mountDocumentPanel(root:HTMLElement,shell:HTMLElement):void {
  const panel=new DocumentAssociationPanel(shell,{taskIntegration,
   currentDocument:()=>{const id=this.currentDocumentId();return id?{id,title:readEditorDocumentTitle(this.currentEditor()?.protyle?.element)}:null;},
   onViewChanged:view=>{this.dockNavigation.get(root)?.showDock(view);const panel=this.knowledgePanels.get(root),area=shell.querySelector<HTMLElement>('[data-knowledge-panel]');if(area)area.hidden=view!=='knowledge';if(view==='knowledge')panel?.show();else panel?.hide();},
   loadWorks:id=>this.documentAssociations.listWorks(id),linkWork:(id,work,current)=>this.documentAssociations.linkWork(id,work,current),
   openWork:(id,current)=>this.openWorkFromDock(root,{kind:'detail',workId:id},current),
   createWork:()=>this.createWorkFromDock(),confirm:(message,remove)=>askDecision(shell,{title:remove?'移除关联':'关联资料',message,accept:remove?'移除关联':'关联资料'}),
  });this.documentPanels.set(root,panel);
 }
 private mountQuickPicker(root:HTMLElement,shell:HTMLElement):void {
  const picker=new WorkQuickPicker(shell,{taskIntegration,
   load:async()=>readWorkRows(await this.workStore.listWorks(),4,async id=>{
    try{const work=await this.workService.readWork(id);return work?{id,title:work.title,goal:work.goal,group:work.group,status:work.status}:{id,title:id,goal:'',status:'',error:'项目已移除或主文档暂时无法读取'};}
    catch(error){return {id,title:id,goal:'',status:'',error:error instanceof Error?error.message:String(error)};}
   }),
   currentDocument:()=>{const id=this.currentDocumentId();if(!id)return null;return {id,title:readEditorDocumentTitle(this.currentEditor()?.protyle?.element)};},
   currentWork:()=>this.workController.currentWorkId,
   enter:(id,current)=>this.openWorkFromDock(root,{kind:'detail',workId:id},current),
   hasReadingProgress:id=>this.readerFeature?.hasReadingProgress(id)??Promise.resolve(false),
   read:async(id,current)=>{if(current())await this.openDockReading(root,id,current);},
   settings:(id,current)=>this.openWorkFromDock(root,workPlanRoute(id),()=>current()&&this.workController.currentWorkId===id),
   link:async(id,doc,current)=>{
    const navigation=this.workController.navigationVersion;
    const beforeWrite=()=>{
     if(this.disposed||!root.isConnected||!current()||this.workController.isTransitioning||navigation!==this.workController.navigationVersion)throw Error('文档或项目已变化，请重新确认关联。');
     if(this.chatBusy()||this.pendingProposal)throw Error('生成或待处理修改期间不能关联资料');
    };
    beforeWrite();
    await this.workService.linkExternalDocument(id,doc.id,true,beforeWrite);
   },
   create:()=>this.createWorkFromDock(),
   browse:current=>this.openWorkFromDock(root,workListRoute,current),
   status:message=>this.setScopePreparationStatus(root,message),
   confirm:message=>askDecision(shell,{title:'关联项目资料',message,accept:'关联资料'}),
  });
  this.quickPickers.set(root,picker);
 }
 private async restoreConnectionSettings(retry?:{id:string;preference:unknown;attempt:number}):Promise<void>{
  const url=this.bridgeUrl,token=this.bridgeToken,selected=this.selectedConnectionId,confirmed=this.confirmedConnectionId;
  // Startup successes and failures may both finish after an explicit settings action.
  const current=()=>!this.disposed&&!this.settingsSaving&&this.bridgeUrl===url&&this.bridgeToken===token&&this.selectedConnectionId===selected&&this.confirmedConnectionId===confirmed;
  let settings:Record<string,unknown>;
  try{settings=await this.readPluginSettings();}catch(error){if(!current())return;throw error;}
  if(!current())return;
  if(settings.hermesConnectionId!==undefined&&!validConnectionId(settings.hermesConnectionId))throw Error('Hermes 连接偏好格式错误，请核对设置');
  const sourceUrl=resolveBridgeUrl(settings),sourceToken=typeof settings.bridgeToken==='string'?settings.bridgeToken:'';
  const recoveryId=settings.desktopRecoveryId;
  if(retry&&(sourceToken||sourceUrl!==DEFAULT_BRIDGE_URL||recoveryId!==retry.id||settings.hermesConnectionId!==retry.preference))return;
  let restored;
  if(typeof recoveryId==='string'&&/^[a-f0-9]{64}$/.test(recoveryId)&&this.desktopBridge.available()){
   try{restored=await this.desktopBridge.ensure(sourceUrl,'restore',recoveryId,undefined,false,true);}
   catch(error){
    // A private pairing need not have a primary token. If its listener is
    // still booting there is no authenticated catalog yet to drive retries.
    if(!sourceToken&&current()&&['timeout','start_failed','setup_failed'].includes((error as DesktopBridgeError)?.code)){
     const attempt=retry?.attempt??0;
     this.lastLocalRead=Date.now();
     const resume=async()=>{
      if(this.resumePrivateStartup!==resume||!current()||this.settingsDialog?.isBusy||this.lastSettingsSaveOutcome==='unknown')return;
      this.resumePrivateStartup=undefined;
      clearTimeout(this.desktopRetry);
      try{await this.restoreConnectionSettings({id:recoveryId,preference:settings.hermesConnectionId,attempt:attempt+1});}
      catch(cause){if(current())this.updateConnectionUI(false,cause);}
     };
     this.resumePrivateStartup=resume;
     if(attempt<3){
      this.desktopRetry=setTimeout(resume,2000*2**attempt);
      this.desktopRetry.unref?.();
     }
     this.updateConnectionUI(false);
     return;
    }
   }
   if(!current())return;
  }
  this.privateDesktop=restored&&privateEndpoint(restored)&&restored.url!==sourceUrl&&restored.recoveryId===recoveryId&&typeof recoveryId==='string'
   ?{id:recoveryId,sourceUrl,sourceToken,pairingOrigin:restored.pairingOrigin}:undefined;
  this.managedEndpoint=undefined;
  this.bridgeUrl=this.privateDesktop?restored!.url:sourceUrl;
  this.bridgeToken=this.privateDesktop?restored!.token:sourceToken;
  this.recoverLocalDesktop=false;
  this.confirmedConnectionId=settings.hermesConnectionId as string|undefined;this.selectedConnectionId=this.confirmedConnectionId||'serve-local';
  if(!this.bridgeToken){
   this.updateConnectionUI(false);
   // Only bootstrap a clean desktop. A custom or incomplete pairing remains user-owned.
   if(!this.desktopBridge.available()||['bridgeToken','bridgeUrl','hermesConnectionId','desktopRecoveryId'].some(key=>Object.hasOwn(settings,key)))return;
   await this.startDefaultDesktopConnection();
   return;
  }
  if(!this.privateDesktop&&this.desktopBridge.available()){
   const resumeUrl=this.bridgeUrl,resumeToken=this.bridgeToken;
   // A local ownership receipt is required; copied settings alone never launch a service.
   let local;
   try{local=await this.desktopBridge.ensure(resumeUrl,'resume',resumeToken);}catch{/* Existing manual connections still use the normal read below. */}
   if(this.disposed||this.settingsSaving||this.bridgeUrl!==resumeUrl||this.bridgeToken!==resumeToken)return;
   if(local?.url===resumeUrl&&local.token===resumeToken)this.managedEndpoint=local.url;
   this.recoverLocalDesktop=local?.url===DEFAULT_BRIDGE_URL&&local.token===resumeToken&&!local.started;
  }
  await this.refreshConnection();
 }
 private async startDefaultDesktopConnection():Promise<void>{
  if(this.startingLocal)return;
  this.startingLocal=true;
  this.settingsDialog?.startupChanged();
  const url=this.bridgeUrl;
  let report:BridgeInspection|undefined;
  try{
   for(let attempt=0;attempt<3;attempt++){
    if(this.disposed||this.settingsSaving||this.bridgeUrl!==url||this.bridgeToken||this.confirmedConnectionId||
       this.settingsDialog?.isBusy||this.lastSettingsSaveOutcome==='unknown')return;
    try{
     report=await this.autoConnectDesktop({url,token:'',detect:false},()=>!this.disposed,()=>{});
     break;
    }catch(error){
     // SiYuan may restore an editor while the desktop helper is starting.
     // Only restart an invalidated pre-write check. An uncertain save is never replayed.
     if((error as {saveOutcome?:string})?.saveOutcome!=='stale'||attempt===2||this.disposed)throw error;
     await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)));
     if(this.disposed||this.bridgeToken)return;
     const saved=await this.readPluginSettings();
     if(['bridgeToken','bridgeUrl','hermesConnectionId'].some(key=>Object.hasOwn(saved,key)))return;
    }
   }
  }finally{
   this.startingLocal=false;
   if(!this.disposed)this.settingsDialog?.startupChanged(report);
  }
  if(!this.disposed&&this.bridgeToken)await this.refreshConnection();
 }
 private async readPluginSettings():Promise<Record<string,unknown>> {
  const settings=await this.loadData('settings');
  if(settings===undefined||settings===null||settings==='')return {};
  if(typeof settings!=='object'||Array.isArray(settings))throw new Error('插件设置格式错误，请先核对设置备份');
  return settings;
 }
 private async readWorkNotebookSetting():Promise<string> {
  const settings=await this.readPluginSettings();
  this.defaultWorkNotebookId=typeof settings.defaultWorkNotebookId==='string'?settings.defaultWorkNotebookId:'';
  return this.defaultWorkNotebookId;
 }
 private settingsGuard(expectedChat?:()=>string){
  const url=this.bridgeUrl,token=this.bridgeToken,selected=this.selectedConnectionId,confirmed=this.confirmedConnectionId,documentId=this.currentDocumentId(),workId=this.workController.currentWorkId,navigation=this.workController.navigationVersion,chatId=this.activeThreadId;
  return ()=>!this.disposed&&this.bridgeUrl===url&&this.bridgeToken===token&&this.selectedConnectionId===selected&&this.confirmedConnectionId===confirmed&&this.currentDocumentId()===documentId&&this.workController.currentWorkId===workId&&this.workController.navigationVersion===navigation&&this.activeThreadId===(expectedChat?expectedChat():chatId)&&!this.sendInFlight&&!this.preparing&&!this.abortController&&!this.accepting&&!this.pendingProposal&&!this.workController.isTransitioning;
 }
 private async inspectSettingsBridge(url:string,detect=false):Promise<BridgeInspection>{
  return this.inspectSettingsCandidate({url,token:'',detect},()=>true);
 }
 // The embedded instance's pairing stays bound to its own listener. In
 // particular, detection must not retry that credential at the default URL.
 private settingsPairing(input:BridgeSettingsInput){
  const bridgeUrl=input.url||this.bridgeUrl;
  const stored=this.privateDesktop&&bridgeUrl!==this.bridgeUrl
   ?(bridgeUrl===this.privateDesktop.sourceUrl?this.privateDesktop.sourceToken:''):this.bridgeToken;
  const inspect=input.detect&&!this.privateDesktop&&bridgeUrl!==this.managedEndpoint?detectLocalBridge:inspectLocalBridge;
  return {bridgeUrl,capabilityToken:input.token||stored,inspect};
 }
 private async inspectSettingsCandidate(input:BridgeSettingsInput,isCurrent:()=>boolean):Promise<BridgeInspection>{
  const pluginCurrent=this.settingsGuard(),current=()=>pluginCurrent()&&isCurrent();
  if(this.settingsSaving||!current())throw Object.assign(Error('请先完成当前操作，再检测连接'),{saveOutcome:'stale'});
  if(input.connectionId&&!validConnectionId(input.connectionId))throw Object.assign(Error('请选择检测到的有效服务'),{saveOutcome:'failed'});
  const {bridgeUrl,capabilityToken,inspect}=this.settingsPairing(input);
  const config={selectedConnectionId:input.connectionId||this.confirmedConnectionId,bridgeUrl,capabilityToken};
  const result=await inspect(config,fetch,current);
  if(!current())throw Object.assign(Error('文档、连接偏好或操作状态已变化，请重新检测'),{saveOutcome:'stale'});
  const inspection:BridgeInspection={...result,saveOutcome:'not-requested'};
  this.settingsInspectionScopes.set(inspection,{url:result.url,token:config.capabilityToken,connectionId:this.confirmedConnectionId});
  return inspection;
 }
 private async connectSettingsBridge(input:BridgeSettingsInput,isCurrent:()=>boolean=()=>true,recoveryId?:string,expectedLocal?:string,pairingOrigin?:string):Promise<BridgeInspection>{
  const pluginCurrent=this.settingsGuard(),current=()=>pluginCurrent()&&isCurrent();
  if(this.settingsSaving||!current())throw Object.assign(Error('请先完成当前生成、发送、导航或配对，再更改连接'),{saveOutcome:'stale'});
  if(input.connectionId&&!validConnectionId(input.connectionId))throw Object.assign(Error('请选择检测到的有效服务'),{saveOutcome:'failed'});
  const originalUrl=this.bridgeUrl,originalToken=this.bridgeToken,originalPreference=this.confirmedConnectionId;
  const previous=this.privateDesktop;
  const {bridgeUrl,capabilityToken:candidateToken,inspect}=this.settingsPairing(input);
  const retainedId=recoveryId??(bridgeUrl===originalUrl&&candidateToken===originalToken?previous?.id:undefined);
  // Invalidate late chat association results at the beginning of a replacement,
  // even when the final read fails or the address ultimately stays the same.
  this.chatConnectionVersion++;
  this.settingsSaving=true;let writeStarted=false,changed=false,result:BridgeInspection|undefined;
  const check=()=>{if(!current())throw Object.assign(Error(writeStarted?'设置可能已写入，但当前状态已变化；请重新打开设置核对，未切换当前会话':'文档、连接偏好或操作状态已变化，候选连接未保存，请重新核对'),{saveOutcome:writeStarted?'unknown':'stale'});};
  try{
   check();
   const config={selectedConnectionId:input.connectionId||originalPreference,bridgeUrl:checkedBridgeUrl(bridgeUrl),capabilityToken:candidateToken};
   result=await inspect(config,fetch,current);check();
   const firstPrivate=!!recoveryId&&!originalToken&&!previous;
   if(!result.bridgeAuthenticated&&(input.component==='bundled'||firstPrivate))return this.recoveryFailure(result,'recovery_unavailable');
   if(!result.bridgeAuthenticated){const inspection:BridgeInspection={...result,saveOutcome:'failed'};this.settingsInspectionScopes.set(inspection,{url:result.url,token:candidateToken,connectionId:originalPreference});return inspection;}
   if(expectedLocal&&!this.verifiedLocal(result,expectedLocal))return this.recoveryFailure(result,'recovery_unavailable');
   if(recoveryId&&(input.component==='bundled'||firstPrivate)){
    // First setup or explicit repair. Check the running bundle again
    // at commit. A missing Hermes session must not prevent direct models.
    if(!this.bundledVerified(result))return this.recoveryFailure(result,'recovery_unavailable');
   }else if(recoveryId&&!this.recoveryReady(result))return this.recoveryFailure(result,'recovery_offline');
   const saved=await this.readPluginSettings();check();
   const sourceToken=previous?.sourceToken??originalToken,sourceUrl=previous?.sourceUrl??originalUrl;
   if(firstPrivate&&(saved.desktopRecoveryId!==undefined&&saved.desktopRecoveryId!==recoveryId||saved.bridgeToken||saved.hermesConnectionId||resolveBridgeUrl(saved)!==sourceUrl))
    throw Object.assign(Error('原连接已变化，请重新检查。'),{saveOutcome:'stale'});
   if(input.component&&(saved.bridgeToken!==sourceToken||resolveBridgeUrl(saved)!==sourceUrl||saved.desktopRecoveryId!==previous?.id))
    throw Object.assign(Error('原连接已变化，请重新检查。'),{saveOutcome:'stale'});
   if((typeof saved.bridgeToken==='string'&&saved.bridgeToken!==sourceToken)||(typeof saved.bridgeUrl==='string'&&resolveBridgeUrl(saved)!==sourceUrl)||saved.hermesConnectionId!==originalPreference||
      previous&&saved.desktopRecoveryId!==previous.id)throw Error('连接设置或已保存偏好已变化，候选连接未保存，请重新核对');
   const candidate=result.connections?.find(v=>v.id===input.connectionId);
   // Legacy remains an explicit association destination, never a new-chat capability.
   const explicitLegacy=candidate?.kind==='legacy-api'&&['ready','configured'].includes(candidate.state);
   const confirmService=input.bridgeOnly!==true&&(result.hermesReady||explicitLegacy);
   const preference=confirmService?result.selectedConnectionId:originalPreference;
   const next:Record<string,unknown>={...saved,...(retainedId?{desktopRecoveryId:retainedId}:{bridgeUrl:result.url,bridgeToken:candidateToken}),...(preference?{hermesConnectionId:preference}:{})};
   if(!retainedId)delete next.desktopRecoveryId;
   this.workTab?.closeBotRooms?.();
   for(const dock of this.dockRooms.values())dock.close();
   check();writeStarted=true;
   await this.saveData('settings',next);check();
   const readback=await this.readPluginSettings();check();
   if(readback.bridgeUrl!==next.bridgeUrl||readback.bridgeToken!==next.bridgeToken||readback.desktopRecoveryId!==next.desktopRecoveryId||readback.hermesConnectionId!==preference)throw Error('设置写入结果未确认，请重新打开设置核对，未切换当前会话');
   changed=result.url!==originalUrl||candidateToken!==originalToken;
   this.rememberThreads();for(const root of this.chatViews.keys())this.saveDraft(root);
   if(changed)this.managedEndpoint=undefined;
   this.bridgeUrl=result.url;this.bridgeToken=candidateToken;
   this.privateDesktop=retainedId?{id:retainedId,sourceUrl,sourceToken,
    pairingOrigin:pairingOrigin??(retainedId===previous?.id?previous.pairingOrigin:undefined)}:undefined;
   this.rejectedPairing=undefined;
   this.recoverLocalDesktop=false;clearTimeout(this.desktopRetry);this.pendingDesktop=undefined;this.resumePrivateStartup=undefined;
   if(preference){this.confirmedConnectionId=preference;this.selectedConnectionId=preference;}
   result={...result,saveOutcome:confirmService?'saved':'bridge-only',message:`${result.message}。Bridge 配对已保存；${confirmService?'新建与关联目标已保留或确认':'原目标保持，未确认新的服务目标'}`};
   this.companionEvidence={url:this.bridgeUrl,token:this.bridgeToken,metadata:parseCompanionMetadata(result.evidence?.companion)};
   this.connectionViews=result.connections||this.connectionViews;this.connectionOk=this.currentConnectionReady();this.connectionText=result.message;
   if(changed){++this.historyVersion;++this.workLoadVersion;this.closeAssociation();this.activateBridgeScope();}
  }catch(error){
   const outcome=writeStarted?'unknown':(error as {saveOutcome?:string})?.saveOutcome||'failed';
   if(writeStarted)throw Object.assign(Error('设置保存结果未确认；请核对已保存设置，不要重复提交；未切换当前会话'),{saveOutcome:outcome});
   throw Object.assign(error instanceof Error?error:Error('连接确认未完成，请重新核对'),{saveOutcome:outcome});
  }finally{this.settingsSaving=false;}
  // A verified Bridge change restores that private scope; only its own Chat selection may change.
  let expectedChat=this.activeThreadId;
  const committedCurrent=this.settingsGuard(()=>expectedChat),currentCommitted=()=>committedCurrent()&&isCurrent();
  if(changed){
   if(!currentCommitted())throw Object.assign(Error('设置已保存，页面已变化；请重新核对连接'),{saveOutcome:'unknown'});
   try{await this.onWorkChanged(this.workController.currentWorkId,currentCommitted,chatId=>{expectedChat=chatId;});}catch{throw Object.assign(Error('设置已保存，会话范围读取未完成；请核对连接，未回写旧设置'),{saveOutcome:'unknown'});}
   if(!currentCommitted())throw Object.assign(Error('设置已保存，页面已变化；未更新原页面结果'),{saveOutcome:'unknown'});
  }
  for(const root of this.chatViews.keys()){this.renderConnectionChoices(root);this.renderConnection(root);this.renderStatus(root);}
  this.workTab?.refresh();this.settingsInspectionScopes.set(result!,{url:result!.url,token:candidateToken,connectionId:this.confirmedConnectionId});return result!;
 }
 private async rememberSettingsInspection(run:()=>Promise<BridgeInspection>,current:()=>boolean,confirming=false,input?:BridgeSettingsInput):Promise<BridgeInspection>{
  const version=++this.settingsReportVersion,scope=input?{url:input.url||this.bridgeUrl,token:input.token||this.bridgeToken,connectionId:this.confirmedConnectionId}:undefined;
  try{
   const result=await run();
   if(version===this.settingsReportVersion&&current()){
    const resolved=confirming&&(result.saveOutcome==='saved'||result.saveOutcome==='bridge-only');
    if(resolved)this.lastVerifiedSettingsWriteVersion=version;
    // A fresh read proves service state, never the outcome of an earlier unknown write.
    this.lastSettingsSaveOutcome=this.lastSettingsSaveOutcome==='unknown'&&!resolved?'unknown':result.saveOutcome;
    this.lastSettingsInspection=result;this.lastSettingsReportVersion=version;
   }
   return result;
  }catch(error){
   const outcome=(error as {saveOutcome?:BridgeInspection['saveOutcome']})?.saveOutcome;
   // Only a newer verified write resolves uncertainty; a newer blocked check cannot.
   const writeUnknown=outcome==='unknown'&&version>this.lastVerifiedSettingsWriteVersion;
   if(writeUnknown)this.lastSettingsSaveOutcome='unknown';
   // Keep newer read evidence, while remembering an older write's still-unknown outcome.
   if((version===this.settingsReportVersion&&current())||(writeUnknown&&version>this.lastSettingsReportVersion)){
    this.lastSettingsSaveOutcome=this.lastSettingsSaveOutcome==='unknown'?'unknown':outcome;
    this.lastSettingsInspection=error instanceof BridgeInspectionError?{url:'',message:'',bridgeAuthenticated:false,hermesReady:false,evidence:error.evidence,saveOutcome:this.lastSettingsSaveOutcome||'not-requested'}:null;
    if(this.lastSettingsInspection&&scope)this.settingsInspectionScopes.set(this.lastSettingsInspection,scope);
    this.lastSettingsReportVersion=version;
   }
   throw error;
  }
 }
 openSetting():void {if(!this.disposed)this.openSettings(document.activeElement as HTMLElement||document.body);}
 private verifiedLocal(report:BridgeInspection,expected?:string){
  if(!report.bridgeAuthenticated||!privateAddress(report.url))return;
  const local=automaticHermes(report.connections||[]);
  return local&&(!expected||local.installId===expected)?local:undefined;
 }
 private recoveryReady(report:BridgeInspection):boolean{
  return privateAddress(report.url)&&report.bridgeAuthenticated&&
   (report.hermesReady||Boolean(automaticHermes(report.connections||[],this.confirmedConnectionId)));
 }
 private recoveryFailure(report:BridgeInspection|undefined,code:'recovery_offline'|'recovery_unavailable',cause?:unknown):BridgeInspection{
  // The saved address is still unauthenticated. Retain only a safe reason
  // from the separate, verified private listener, never its token or URL.
  const local=report?.connections?.find(localHermes);
  const localIssue=code==='recovery_offline'&&local&&local.state!=='ready'?localProblem(local):undefined;
  const offeredLocal=Boolean(code==='recovery_offline'&&report&&this.verifiedLocal(report));
  const desktopIssue=cause instanceof DesktopBridgeError?cause.code:undefined;
  const failed:BridgeInspection={url:this.bridgeUrl,...(desktopIssue?{desktopIssue}:{}),...(offeredLocal?{offeredLocal}:{}),bridgeAuthenticated:false,hermesReady:false,saveOutcome:'failed',
   message:code==='recovery_offline'?'内置组件已就绪，正在等待 Hermes 服务。':cause instanceof DesktopBridgeError?cause.message:'本机配对未通过，请在「'+bridgeSettingsPath+'」重新连接。',
   evidence:{checkedAt:new Date().toISOString(),code,reads:report?.evidence?.reads||[],companion:report?.evidence?.companion??null,...(localIssue?{localIssue}:{})}};
  this.settingsInspectionScopes.set(failed,{url:this.bridgeUrl,token:this.bridgeToken,connectionId:this.confirmedConnectionId});
  return failed;
 }
 // Hermes and SiYuan often start together. Allow a short startup window for
 // the same verified instance, with no background loop once it is connected.
 private waitForDesktop(report:BridgeInspection,id:string,attempt:number,offeredInstall?:string):void{
  const delay=[2500,6000,12000,25000][attempt];
  if(this.disposed||report!==this.lastSettingsInspection)return;
  const identity=this.connectionIdentity(),target=this.confirmedConnectionId;
  clearTimeout(this.desktopRetry);
  const resume=async()=>{
   const current=()=>!this.disposed&&this.lastSettingsInspection===report&&!this.settingsSaving&&
    this.lastSettingsSaveOutcome!=='unknown'&&this.bridgeUrl===DEFAULT_BRIDGE_URL&&
    identity===this.connectionIdentity()&&target===this.confirmedConnectionId&&!this.startingLocal;
   if(!current())return;
   if(!this.settingsGuard()()||this.settingsDialog?.canResumeDesktop===false){
    if(delay)this.waitForDesktop(report,id,attempt+1,offeredInstall);return;
   }
   clearTimeout(this.desktopRetry);
   this.lastLocalRead=Date.now();
   this.startingLocal=true;this.settingsDialog?.startupChanged();
   let result:BridgeInspection|undefined;
   try{
    result=await this.recoverDesktop(()=>!this.disposed&&this.settingsDialog?.canResumeDesktop!==false,()=>{},undefined,{id,attempt:attempt+1});
   }catch{/* Never repeat an uncertain write or override a newer choice. */}
   finally{this.startingLocal=false;if(!this.disposed)this.settingsDialog?.startupChanged(result);}
   if(result?.saveOutcome==='saved'||result?.saveOutcome==='bridge-only')void this.refreshConnection();
  };
  // After bounded startup retries, one focus event brings the pending
  // listener back online even if there is no usable primary pairing.
  this.pendingDesktop={report,id,resume,offeredInstall};
  if(!delay)return;
  this.desktopRetry=setTimeout(resume,delay);
  this.desktopRetry.unref?.();
 }
 private async recoverDesktop(isCurrent:()=>boolean,progress:(message:string)=>void,original?:BridgeInspection,retry?:{id:string;attempt:number;explicitLocal?:string}):Promise<BridgeInspection>{
  const guard=this.settingsGuard(),current=()=>guard()&&isCurrent();
  const check=()=>{if(!current()||this.settingsSaving)throw Object.assign(Error('页面已变化，请重新检查连接'),{saveOutcome:'stale'});};
  check();
  const failed=(report:BridgeInspection)=>this.rememberSettingsInspection(async()=>report,isCurrent);
  let local,report:BridgeInspection;
  try{
   progress('正在启用内置连接…');
   local=await this.desktopBridge.ensure(DEFAULT_BRIDGE_URL,retry?'restore':'recover',retry?.id||'',message=>{if(current())progress(message);});
   check();
   if(!local||!privateEndpoint(local)||!local.recoveryId||!/^[a-f0-9]{64}$/.test(local.recoveryId)||retry&&retry.id!==local.recoveryId){
    return failed(original||this.recoveryFailure(undefined,'recovery_unavailable'));
   }
   progress('正在确认 Hermes 会话可用…');
   report=await this.inspectSettingsCandidate({url:local.url,token:local.token,detect:false},current);
   check();
  }catch(cause){
   check();return failed(this.recoveryFailure(original,'recovery_unavailable',cause));
  }
  // A refused saved service is never silently replaced. The in-place
  // alternative must still be the same installation at both verification reads.
  if(retry?.explicitLocal){
   const choice=this.verifiedLocal(report,retry.explicitLocal);
   if(!choice)return failed(this.recoveryFailure(report,'recovery_unavailable'));
   const input={url:local.url,token:local.token,detect:false,connectionId:choice.id};
   return this.rememberSettingsInspection(()=>this.connectSettingsBridge(input,isCurrent,local.recoveryId,retry.explicitLocal,local.pairingOrigin),isCurrent,true,input);
  }
  if(!this.recoveryReady(report)){
   const result=await failed(this.recoveryFailure(report,report.bridgeAuthenticated?'recovery_offline':'recovery_unavailable'));
   if(report.bridgeAuthenticated){
    this.lastLocalRead=Date.now();
    const retryable=report.connections?.some(v=>v.state==='offline'&&v.kind!=='legacy-api'&&
      (!this.confirmedConnectionId||v.id===this.confirmedConnectionId||localHermes(v)));
    const offered=this.verifiedLocal(report)?.installId||undefined;
    const oldBridge=outdatedLocalBridge(report.connections||[],report.evidence?.companion?.bridgeVersion,pluginManifest.version);
    this.waitForDesktop(result,local.recoveryId,retryable&&!offered&&!oldBridge?retry?.attempt||0:4,offered);
   }
   return result;
  }
  const connectionId=this.confirmedConnectionId||report.selectedConnectionId||automaticHermes(report.connections||[])?.id;
  const next={url:local.url,token:local.token,detect:false,connectionId};
  progress('正在记住本机连接…');
  return this.rememberSettingsInspection(()=>this.connectSettingsBridge(next,isCurrent,local.recoveryId,undefined,local.pairingOrigin),isCurrent,true,next);
 }
 private componentChoice():BridgeSettingsInput['component']{
  if(!this.desktopBridge.available()||this.lastSettingsSaveOutcome==='unknown')return;
  if(this.privateDesktop?.sourceToken)return 'original';
  if(!this.privateDesktop&&this.bridgeToken&&/^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):[1-9]\d{0,4}$/.test(this.bridgeUrl))return 'bundled';
 }
 private bundledVerified(result:BridgeInspection):boolean{
  return result.bridgeAuthenticated&&result.evidence?.code==='ok'&&
   result.evidence.companion?.bridgeVersion===pluginManifest.version;
 }
 private async switchDesktopComponent(input:BridgeSettingsInput,isCurrent:()=>boolean,progress:(message:string)=>void):Promise<BridgeInspection>{
  const guard=this.settingsGuard(),current=()=>guard()&&isCurrent();
  const check=()=>{
   if(!current()||!input.component||input.component!==this.componentChoice()||input.token||input.url!==this.bridgeUrl||this.settingsSaving)
    throw Object.assign(Error('连接已变化，请重新检查。'),{saveOutcome:'stale'});
  };
  check();
  // Returning uses the retained primary token only at its original address.
  const next:BridgeSettingsInput={url:this.privateDesktop?.sourceUrl??this.bridgeUrl,token:'',detect:false,bridgeOnly:true,component:input.component};
  if(input.component==='original'){
   progress('正在核对原连接…');
   return this.rememberSettingsInspection(()=>this.connectSettingsBridge(next,isCurrent),isCurrent,true,next);
  }
  progress('正在核对当前组件…');
  const primary=await this.inspectSettingsCandidate(next,current);
  check();
  if(!primary.bridgeAuthenticated||primary.evidence?.code!=='ok'||!olderComponent(primary.evidence.companion?.bridgeVersion,pluginManifest.version))
   return this.rememberSettingsInspection(async()=>primary,isCurrent);
  progress('正在启用内置组件…');
  const local=await this.desktopBridge.ensure(this.bridgeUrl,'recover','',message=>{if(current())progress(message);});
  check();
  if(!local||!privateEndpoint(local)||local.url===this.bridgeUrl||!local.recoveryId||!/^[a-f0-9]{64}$/.test(local.recoveryId)||!local.token||local.token===this.bridgeToken)
   throw new DesktopBridgeError('setup_failed');
  const candidate={...next,url:local.url,token:local.token};
  const verified=await this.inspectSettingsCandidate(candidate,current);
  check();
  if(!this.bundledVerified(verified))return this.rememberSettingsInspection(async()=>this.recoveryFailure(verified,'recovery_unavailable'),isCurrent);
  progress('正在保存内置连接…');
  return this.rememberSettingsInspection(()=>this.connectSettingsBridge(candidate,isCurrent,local.recoveryId,undefined,local.pairingOrigin),isCurrent,true,candidate);
 }
 private async autoConnectDesktop(input:BridgeSettingsInput,isCurrent:()=>boolean,progress:(message:string)=>void):Promise<BridgeInspection>{
  const guard=this.settingsGuard(),current=()=>guard()&&isCurrent();
  if(!current()||this.settingsSaving)throw Object.assign(Error('请先完成当前操作'),{saveOutcome:'stale'});
  if(input.component)return this.switchDesktopComponent(input,isCurrent,progress);
  const url=input.url||this.bridgeUrl;
  const pending=this.pendingDesktop;
  if(!input.token&&pending&&pending.report===this.lastSettingsInspection&&url===DEFAULT_BRIDGE_URL&&
     url===this.bridgeUrl&&this.lastSettingsSaveOutcome!=='unknown'&&this.desktopBridge.available()){
   return this.recoverDesktop(isCurrent,progress,undefined,{id:pending.id,attempt:0,
    explicitLocal:input.useLocal&&pending.report.offeredLocal?pending.offeredInstall:undefined});
  }
  const check=()=>{if(!current())throw Object.assign(Error('页面已变化，请重新检查连接'),{saveOutcome:'stale'});};
  // An explicitly supplied pairing belongs to this request only. Never discard
  // it for a saved fallback, or retry a rejected credential as a save operation.
  const inspect=async(token:string,address=url)=>{
   const result=await this.inspectSettingsCandidate({url:address,token,detect:false},current);
   check();
   return result;
  };
  const failure=(report:BridgeInspection,conflict=false)=>{
   check();
   if(conflict&&report.evidence?.code==='pairing_rejected'){
    report.evidence={...report.evidence,code:'pairing_conflict'};
    report.message='运行中的 Bridge 未接受本机配对。原连接和会话已保留。';
   }
   report.saveOutcome='failed';
   if(!input.token&&this.bridgeUrl===DEFAULT_BRIDGE_URL&&url===DEFAULT_BRIDGE_URL&&report.url===DEFAULT_BRIDGE_URL&&
      this.lastSettingsSaveOutcome!=='unknown'&&this.desktopBridge.available()&&
      (report.evidence?.code==='pairing_required'||report.evidence?.code==='pairing_conflict'&&
       report.evidence.reads.some(r=>r.step==='connections'&&r.httpStatus===401))){
    return this.recoverDesktop(isCurrent,progress,report);
   }
   return this.rememberSettingsInspection(async()=>report,isCurrent);
  };
  let candidate={url,token:this.settingsPairing(input).capabilityToken,detect:false};
  let inspected:BridgeInspection|undefined;
  if(!input.token&&this.privateDesktop&&url===this.bridgeUrl){
   const previous=this.privateDesktop;
   const local=await this.desktopBridge.ensure(previous.sourceUrl,'restore',previous.id,message=>{if(current())progress(message);},false,true);
   check();
   if(!local||!privateEndpoint(local)||local.recoveryId!==previous.id||local.token!==this.bridgeToken||
      local.url===previous.sourceUrl||(local.pairingOrigin??local.url)!==(previous.pairingOrigin??url))
    return failure(this.recoveryFailure(undefined,'recovery_unavailable'));
   if(local.url!==url){
    const moved={url:local.url,token:local.token,detect:false,connectionId:this.confirmedConnectionId};
    return this.rememberSettingsInspection(()=>this.connectSettingsBridge(moved,isCurrent,previous.id,undefined,local.pairingOrigin),isCurrent,true,moved);
   }
   inspected=await inspect(local.token);
   if(!inspected.bridgeAuthenticated)return failure(this.recoveryFailure(inspected,'recovery_unavailable'));
  }
  if(input.token){
   progress('正在验证所选配对…');
   inspected=await inspect(input.token);
  }else if(!inspected&&this.bridgeToken&&url===this.bridgeUrl){
   progress('正在核对已有连接…');
   try{inspected=await inspect(this.bridgeToken);}
   catch(error){
    if(!(error instanceof BridgeInspectionError)||error.evidence.code!=='health_unreachable')throw error;
   }
   // An origin refusal, unreadable response or service failure does not
   // justify trying another local pairing.
   if(inspected&&!inspected.bridgeAuthenticated&&
      (inspected.evidence?.reads.some(r=>r.httpStatus===403)||
       !['pairing_required','pairing_rejected'].includes(inspected.evidence?.code||'')))return failure(inspected);
  }
  check();
  const initial=!this.bridgeToken&&!this.confirmedConnectionId&&!this.privateDesktop&&url===DEFAULT_BRIDGE_URL&&url===this.bridgeUrl;
  let firstRecoveryId:string|undefined,desktopUrl:string|undefined,pairingOrigin:string|undefined;
  if(!input.token&&!inspected?.bridgeAuthenticated){
   const prior=inspected;
   progress('正在查找这台电脑的配对…');
   let local;
   try{local=await this.desktopBridge.ensure(url,'connect','',message=>{if(current())progress(message);},initial);}
   catch(error){
    check();
    // A standalone companion can have a private pairing file of its own.
    // Offer the file picker only after a successful health check.
    if((error as {code?:string})?.code==='pairing_file'){
     if(prior)return failure(prior,true);
     if(!this.bridgeToken){
      try{return failure(await inspect(''));}
      catch{check();} // Keep the specific local file error if no service is listening.
     }
    }
    throw error;
   }
   check();
   if(!local)throw new DesktopBridgeError('setup_failed');
   if(local.recoveryId){
    if(!initial||!privateEndpoint(local)||!/^[a-f0-9]{64}$/.test(local.recoveryId))throw new DesktopBridgeError('setup_failed');
    firstRecoveryId=local.recoveryId;pairingOrigin=local.pairingOrigin;
   }else desktopUrl=local.url;
   if(prior&&prior.url===local.url&&candidate.token===local.token&&!local.started)return failure(prior,true);
   candidate={url:local.url,token:local.token,detect:false};
   progress('正在验证本机配对…');
   inspected=await inspect(candidate.token,candidate.url);
  }
  if(!inspected)throw new DesktopBridgeError('setup_failed');
  if(firstRecoveryId&&!this.bundledVerified(inspected))return failure(this.recoveryFailure(inspected,'recovery_unavailable'));
  if(!inspected.bridgeAuthenticated)return failure(inspected,!input.token&&!inspected.evidence?.reads.some(r=>r.httpStatus===403));
  const ready=inspected.connections?.filter(view=>view.kind!=='legacy-api'&&view.state==='ready')||[];
  // An already paired instance cannot upgrade its launcher by saving the same pairing again.
  const saved=inspected.connections?.find(v=>v.id===this.confirmedConnectionId);
  if(!input.token&&this.bridgeToken&&candidate.url===this.bridgeUrl&&candidate.token===this.bridgeToken&&
    !ready.length&&this.lastSettingsSaveOutcome!=='unknown'&&(!this.confirmedConnectionId||unconfiguredDefaultServe(saved)||saved&&localHermes(saved))&&
    outdatedLocalBridge(inspected.connections||[],inspected.evidence?.companion?.bridgeVersion,pluginManifest.version)){
   return this.rememberSettingsInspection(async()=>inspected,isCurrent);
  }
  // Never silently switch an existing service or choose between multiple accounts.
  const connectionId=this.confirmedConnectionId|| (ready.length===1?ready[0].id:undefined);
  const next={...candidate,connectionId,bridgeOnly:!connectionId||!ready.some(view=>view.id===connectionId)};
  progress('正在保存并核对连接…');
  // connectSettingsBridge guards the old scope until commit and the new scope
  // after verified readback. The dialog guard must not freeze the old token.
  const result=await this.rememberSettingsInspection(()=>this.connectSettingsBridge(next,isCurrent,firstRecoveryId,undefined,pairingOrigin),isCurrent,true,next);
  if(desktopUrl===this.bridgeUrl&&candidate.token===this.bridgeToken)this.managedEndpoint=desktopUrl;
  return result;
 }
 private openSettings(root:HTMLElement,pane:'work'|'hermes'|'agents'|'diary'='work',onReturn?:()=>void,scope?:ModelChatScope):void {
  if(this.disposed||this.settingsDialog?.isBusy){onReturn?.();return;}
  this.settingsDialog?.dispose();
  const context=scope??this.dockChatScope(root.ownerDocument)??undefined;
  this.startScreenshots();
  this.settingsDialog=new SettingsDialog(root.ownerDocument,{
   mountDiary:!onReturn?host=>mountDiarySettings(host,this.diaryTags,this.todoAssistant()):undefined,
   mountScreenshot:!onReturn&&this.screenshots?(host,openInbox)=>this.screenshots!.mount(host,openInbox):undefined,
   mountModels:!onReturn?host=>mountModelSettings(host,{
    pluginName:this.name,storage:this.workflowStorage,
    config:()=>({bridgeUrl:this.bridgeUrl,capabilityToken:this.bridgeToken}),
    chat:(container,manage)=>mountAgentSettings(container,{manage,
    service:this.ordinaryChatService(),preferences:this.chatPreferences,context,
    active:()=>{
     if(scope)return root.isConnected;
     const now=this.dockChatScope(root.ownerDocument);
     return now?.kind===context?.kind&&now?.id===context?.id;
    },
    hermesStatus:()=>this.connectionOk?'已连接 Hermes':'请先检查 Hermes 连接',
    changed:()=>{for(const panel of this.modelChatPanels)panel.preferencesChanged();}
    }),
    reading:this.canReadInWorkbench()?(container,manage)=>this.readerFeature?.mountGenerationSettings(container,manage):undefined,
    changed:()=>{this.refreshModelChatPanels(true);this.readerFeature?.modelProvidersChanged();},
   }):undefined,
   onClose:onReturn,
   bridgeUrl:()=>this.bridgeUrl,bridgeStatus:()=>this.connectionText,pairingPresent:()=>Boolean(this.bridgeToken),
   pluginName:this.name,pluginVersion:()=>pluginManifest.version,confirmedKind:()=>this.connectionViews.find(view=>view.id===this.confirmedConnectionId)?.kind||null,lastInspection:()=>this.lastSettingsInspection,lastSaveOutcome:()=>this.lastSettingsSaveOutcome,
   connections:()=>this.connectionViews,currentConnection:()=>this.confirmedConnectionId||'',
   inspectionMatchesSaved:inspection=>{const scope=this.settingsInspectionScopes.get(inspection);return scope?scope.url===this.bridgeUrl&&scope.token===this.bridgeToken&&scope.connectionId===this.confirmedConnectionId:undefined;},
   save:async()=>{throw Error('请点击“使用此连接”保存设置');},
   inspectBridge:(input,current)=>this.rememberSettingsInspection(()=>this.inspectSettingsCandidate(input,current),current,false,input),
   connectBridge:(input,current)=>this.rememberSettingsInspection(()=>this.connectSettingsBridge(input,current),current,true,input),
   startingLocal:()=>this.startingLocal,usingPrivate:()=>!!this.privateDesktop,componentChoice:()=>this.componentChoice(),
   autoConnectBridge:this.desktopBridge.available()?(input,current,progress)=>this.autoConnectDesktop(input,current,progress):undefined,
   dailyNotebookId:()=>this.dailyNotes.notebook(),
   saveDailyNotebook:async(id,expected)=>{
    if(id&&!(await this.workHost.listNotebooks()).some(n=>n.id===id))throw Error('请选择已打开的笔记本。');
    await this.dailyNotes.setNotebook(id,expected);
   },
   inboxNotebook:async()=>{
    const {inbox,pendingInbox}=await this.todoService.read();
    return inbox?{book:inbox.box,created:true}:{book:pendingInbox?.box,created:false};
   },
   createInbox:async id=>{
    if(!(await this.workHost.listNotebooks()).some(n=>n.id===id))throw Error('请选择已打开的笔记本。');
    if(this.disposed)throw Error();
    return (await this.todoService.inbox(id)).box;
   },
   defaultNotebookId:()=>this.defaultWorkNotebookId,
   listNotebooks:async()=>{await this.readWorkNotebookSetting();return this.workHost.listNotebooks();},
   saveDefaultNotebook:async id=>{
    if(id&&!(await this.workHost.listNotebooks()).some(n=>n.id===id))throw new Error('请选择一个已打开的笔记本');
    const saved=await this.readPluginSettings();
    await this.saveData('settings',{...saved,defaultWorkNotebookId:id});
    this.defaultWorkNotebookId=id;
   },
   checkBridge:async url=>(await this.inspectSettingsBridge(url)).message,
   detectBridge:()=>this.inspectSettingsBridge(this.bridgeUrl,true),
  });
  this.settingsDialog.open(root,pane);
  this.checkLocalOwner();
 }
 private isHermesSurface(root:HTMLElement){const shell=root.matches('.hwb-chat')?root:root.querySelector<HTMLElement>('.hwb-chat');return !shell?.dataset.surface||shell.dataset.surface==='chat';}
 private renderStatus(root:HTMLElement){
  this.syncModelControls(root);
  const inChat=this.isHermesSurface(root),pending=inChat?this.activeDraft?.pending:undefined,retry=inChat?this.statusRetry.get(root):undefined;
  const text=this.operationNotices.get(root)||(!this.connectionOk?this.connectionText:'');
  const detail=!inChat?'':pending?pending.message+(this.operationNotices.get(root)?`\n${this.operationNotices.get(root)}`:''):text;
  root.querySelector<HTMLElement>('[data-action="review-send"]')?.toggleAttribute('hidden',!pending);
  root.querySelector<HTMLElement>('[data-action="confirm-send-reviewed"]')?.toggleAttribute('hidden',!pending);
  const el=root.querySelector<HTMLElement>('[data-status]'),alert=root.querySelector<HTMLElement>('[data-status-alert]');
  if(el)el.textContent=detail;if(alert)alert.toggleAttribute('hidden',!detail&&!root.querySelector<HTMLElement>('[data-pending-chats]')?.textContent);
  const retryButton=root.querySelector<HTMLButtonElement>('[data-action="retry-connection"]');
  if(retryButton){
   const setup=!this.bridgeToken&&!this.resumePrivateStartup&&!this.operationNotices.get(root);
   retryButton.hidden=Boolean(pending)||!detail||(!retry&&!setup&&!(text.startsWith('Hermes · 未连接')&&Boolean(this.bridgeToken)));
   retryButton.disabled=false;
   retryButton.textContent=retry?'重试读取对话':setup?'连接 Hermes':'重连';
   retryButton.setAttribute('aria-label',retry?'重新读取 Hermes 对话':setup?'连接 Hermes':'重新连接 Hermes');
  }
 }
 private async reviewSend(root:HTMLElement):Promise<void>{
  const draft=this.activeDraft,thread=this.ensureThread();if(!this.isHermesSurface(root)||!draft?.pending||!thread||this.chatBusy())return;
  const button=root.querySelector<HTMLButtonElement>('[data-action="review-send"]')!;if(button.disabled)return;button.disabled=true;
  let reviewVersion=this.historyVersion;
  const current=()=>this.historyVersion===reviewVersion&&this.isHermesSurface(root)&&this.activeDraft===draft&&this.chatViews.has(root);
  try{const reading=this.loadThreadMessages(thread);reviewVersion=this.historyVersion;if(await reading===false)return;if(current()){this.operationNotices.delete(root);this.renderMessages(root);this.renderStatus(root);}}
  catch(error){if(current())this.setStatus(root,`原会话读取失败：${connectionFailureMessage(error)}`);}
  finally{if(this.chatViews.has(root))button.disabled=false;}
 }
 // A normal refresh is read-only. Only an explicit retry after a catalog
 // refusal can repeat desktop pairing. Never replay a message or a model call.
 private async retryHermesConnection(){
  if(this.resumePrivateStartup){await this.resumePrivateStartup();return;}
  if(this.rejectedPairing!==this.connectionIdentity()||!this.desktopBridge.available()||
     this.lastSettingsSaveOutcome==='unknown'||this.bridgeUrl!==DEFAULT_BRIDGE_URL&&!this.privateDesktop)
   return this.refreshConnection();
  if(this.startingLocal||this.settingsSaving||this.settingsDialog?.isBusy||!this.settingsGuard()())return;
  this.startingLocal=true;
  this.settingsDialog?.startupChanged();
  let report:BridgeInspection|undefined;
  try{
   report=await this.autoConnectDesktop({url:this.bridgeUrl,token:'',detect:false},()=>!this.disposed&&!this.settingsDialog?.isBusy,()=>{});
  }catch(error){
   if((error as {saveOutcome?:string})?.saveOutcome!=='stale')this.updateConnectionUI(false,error);
   return;
  }finally{this.startingLocal=false;this.settingsDialog?.startupChanged(report);}
  if(report.bridgeAuthenticated&&['saved','bridge-only'].includes(report.saveOutcome||''))await this.refreshConnection();
  else this.updateConnectionUI(false,Error(report.offeredLocal?'已找到本机 Hermes。请在「'+bridgeSettingsPath+'」确认使用。':report.message));
 }
 private async retryStatus(root:HTMLElement):Promise<void>{
  const button=root.querySelector<HTMLButtonElement>('[data-action="retry-connection"]');
  if(!this.isHermesSurface(root)||!button||button.hidden||button.disabled)return;
  const retry=this.statusRetry.get(root);
  button.disabled=true;
  try{
   if(retry)await retry();
   else if(!this.bridgeToken&&!this.resumePrivateStartup)this.openSettings(button,'hermes');
   else await this.retryHermesConnection();
  }
  catch(error){this.setStatus(root,`重连失败：${connectionFailureMessage(error)}`,retry);}
  finally{if(this.chatViews.has(root))button.disabled=false;}
 }
 private async selectSession(root:HTMLElement){
  const room=this.dockRooms.get(root)?.selected();
  if(room){this.renderThreads(root);await this.openDockRooms(root,room);return;}
  const value=root.querySelector<HTMLSelectElement>('[data-thread-selector]')!.value;
  const choice=this.sessionRows.get(root)?.find(row=>sessionKey(row)===value);if(!choice)return;
  await this.selectChat(root,choice.link.chatId,choice.link.connectionId);
 }
 private renderChatViews(origin?:HTMLElement){
  if(this.disposed)return;
  const roots=new Set(this.chatViews.keys());
  for(const root of roots){this.renderMessages(root);this.renderReferences(root);}
 }
 private messageRenderers=new WeakMap<HTMLElement,MessageRenderer<any>>();
 private async restoreDurableNotice(isCurrent:()=>boolean=()=>true){const draft=this.activeDraft,chatId=this.activeThreadId,identity=this.draftIdentity();if(!draft)return;try{const pending=(await this.workStore.listPending()).find(item=>item.id===`chat-run:${chatId}`);if(!isCurrent()||this.disposed||this.activeDraft!==draft||identity!==this.draftIdentity())return;if(pending)draft.pending={kind:'unknown',message:pending.details};for(const root of this.chatViews.keys())this.renderStatus(root);}catch{if(isCurrent()&&this.activeDraft===draft){draft.pending={kind:'unknown',message:'未决请求记录无法读取，请核对后继续'};for(const root of this.chatViews.keys())this.renderStatus(root);}}}
 private draftIdentity(t=this.threads.find(x=>x.id===this.activeThreadId),connection=this.connectionIdentity()){return JSON.stringify([connection,t?.connectionId,t?.adapter,t?.profile,t?.installId]);}
 private sessionChat(t:ChatThread,workId:string|null):SessionChat{return {workId,chatId:t.id,documentRootId:t.documentRootId,connectionId:t.connectionId||'unresolved',adapter:t.adapter,profile:t.profile,installId:t.installId||null,storedSessionId:t.storedSessionId||null,title:t.title,state:t.state,local:!t.connectionId};}
 private listSessionChats(workId:string,links:SessionChat[]):SessionChat[]{const threads=this.threadWorkId===workId?this.threads:this.sessionMemory.peekThreads(workId,this.connectionIdentity());return links.map(link=>({...link,title:threads.find(t=>t.id===link.chatId&&t.connectionId===link.connectionId)?.title||link.title}));}
 private async readBlockMarkdown(id:string){return parseKramdownResponse(await this.api('/api/block/getBlockKramdown',{id}));}
 private async api(path:string,body:Record<string,unknown>,signal?:AbortSignal){const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});if(!r.ok)throw new Error(`SiYuan API ${r.status}`);const d:any=await r.json();if(d.code!==0)throw new Error(d.msg||'SiYuan API error');return d.data;}
}
function escapeHtml(value:string){return value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));}
