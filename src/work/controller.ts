import {askDecision} from '../decision.ts';
import { isValidDocumentRootId } from '../core.ts';
import { foregroundNativeEditorPanel } from '../editor-context.ts';
import { decideNavigation, resolveCandidates } from './navigation.ts';
import { selectProjectLabel } from './destinations.ts';
import { workStatusLabels } from './status-ui.ts';
import { WorkService } from './service.ts';
import { SiYuanWorkHost } from './siyuan-host.ts';
import { WorkStore, type TaskLink } from './store.ts';
import { NativeTaskReader, shouldClearCurrentTask, type TaskView } from '../task/reader.ts';
import { bindDismissibleMenu } from './dismissible-menu.ts';

const esc = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export type ContextChoice = { mode: 'none' | 'selection' | 'document'; documentIds: string[] };
type CreateDraft = { documentId: string; goal: string; taskId: string; suggestions: TaskView[]; taskError: string; loading: boolean; submitting: boolean };
type WorkEntryGuard = { isCurrent: () => boolean; beforeSelect: () => Promise<void>; beforeOpen?:()=>Promise<void> };
type ChatScopeGuard = { isCurrent: () => boolean; beforeSceneChange: (workId: string | null) => void };
export type TaskDocument = { workId: string; taskId: string; documentId: string; completed?: true };
type NativeDocumentTab = { id: string; headElement: HTMLElement; panelElement: HTMLElement;
  model?: { editor?: { protyle?: { block?: { rootID?: string } } } } };

function nativeDocumentTab(opened: unknown): NativeDocumentTab | null {
  const tab = opened as Partial<NativeDocumentTab> | null;
  return typeof tab?.id === 'string' && tab.headElement?.nodeType === 1 && tab.panelElement?.nodeType === 1 ? tab as NativeDocumentTab : null;
}
function isSelectedNativeTab({ id, headElement, panelElement }: NativeDocumentTab): boolean {
  return headElement.isConnected && headElement.dataset.id === id && panelElement.dataset.id === id
    && headElement.matches('.layout-tab-bar .item--focus') && foregroundNativeEditorPanel(headElement.ownerDocument) === panelElement;
}
function nativeTabRoot(tab: NativeDocumentTab): string {
  return tab.model?.editor?.protyle?.block?.rootID || tab.panelElement.querySelector<HTMLElement>('.protyle-title[data-node-id]')?.dataset.nodeId || '';
}

export class WorkController {
  private workId: string | null = null;
  private documentId = '';
  // Browsing during a request must not move the standalone conversation's owner.
  private sceneDocumentId = '';
  private focusBlockId: string | null = null;
  private navigationSequence = 0;
  private disposed = false;
  private resumeAllowed = true;
  private transition = 0;
  private readonly restoringWorks=new Map<number,string>();
  private renderSequence = 0;
  private selectedDocuments = new Set<string>();
  private referenceCount=0;
  private contextMode: ContextChoice['mode'] = 'document';
  private homeOpen = false;
  private currentTaskId: string | null = null;
  private currentTaskTitle: string | null = null;
  private currentTaskIssue = '';
  private taskDocumentRoute?: { target: TaskDocument; navigation: number; connection?: string };
  private recentTasks: { kind: 'found'; value: TaskView[] } | { kind: 'unavailable'; reason: string } | null = null;
  private readonly recentTaskMenuVersions = new Map<HTMLElement, number>();
  private readonly recentTaskSearchTimers = new Map<HTMLElement,ReturnType<typeof setTimeout>>();
  private createDraft: CreateDraft | null = null;
  private changingReference = false;
  private resolveMessage = '';
  private choiceWorkIds: string[] = [];
  private saveTimer?: ReturnType<typeof setTimeout>;
  private firstQueuedAt = 0;
  private roots = new Set<HTMLElement>();
  private listeners=new Map<HTMLElement,{contextTarget:HTMLElement;click:(event:MouseEvent)=>void;change:(event:Event)=>void;input:(event:Event)=>void;taskInput:(event:Event)=>void;dismiss:()=>void;layout:()=>void}>();
  constructor(private readonly options: {
    host: SiYuanWorkHost; store: WorkStore; service: WorkService; taskReader: NativeTaskReader;
    taskIntegration?: boolean;
    readTaskLinks?: () => Promise<TaskLink[]>;
    currentDocumentId: () => string; currentFocusBlockId: () => string | null; currentChatId: () => string | null;
    currentConnection?: () => string;
    currentChat?: () => { title: string; linked: boolean } | null;
    isBusy: () => boolean; hasPendingWrite: () => boolean;
    canBrowseDocuments?: () => boolean;
    openDocument: (documentId: string, focusBlockId: string | null) => void | Promise<unknown>;
    onCreateTask?: (workId:string|null,documentId:string|null,current:()=>boolean)=>Promise<void>;
    onLinkTask?: (workId:string,current:()=>boolean)=>Promise<void>;
    onOpenPage?: (route: { kind: 'home' | 'list' } | {kind:'detail';workId:string;section?:'tasks'}) => void;
    onContextChanged?: (choice: ContextChoice) => void;
    onBeginCreate?: (documentId: string) => Promise<void>;
    onWorkChanged: (workId: string | null) => Promise<void>;
    onLinkCurrentChat: () => Promise<void>;
    status: (message: string) => void;
  }) {}
  get currentWorkId(): string | null { return this.workId; }
  /** A chat retained from another document is not an owner for this document's focus timer. */
  focusWorkForDocument(id:string):string|null {
    return this.isTransitioning ? null : this.resumeWorkForDocument(id);
  }
  private resumeWorkForDocument(id:string):string|null {
    return !this.disposed && this.resumeAllowed && !this.choiceWorkIds.length &&
      id===this.documentId && id===this.activeDocumentId ? this.workId : null;
  }
  private preparedOwner?: { navigation: number; documentId: string; workId: string };
  /** Opening a child from Home can establish a chat owner without starting focus or saving resume. */
  resolvedWorkForDocument(id:string):string|null {
    const owner = this.preparedOwner;
    if (!this.disposed && owner?.navigation === this.navigationVersion && owner.documentId === id &&
        owner.workId === this.workId) return owner.workId;
    return this.resumeWorkForDocument(id);
  }
  private get restoringCurrentWork(): boolean { return [...this.restoringWorks.values()].includes(this.workId || ''); }
  get isTransitioning(): boolean { return this.transition !== 0 || this.restoringCurrentWork; }
  get navigationVersion(): number { return this.navigationSequence; }
  get currentDocumentId(): string { return this.documentId; }
  get activeDocumentId(): string { return this.sceneDocumentId || this.documentId; }
  private get taskIntegration(): boolean { return this.options.taskIntegration !== false; }
  private requireTaskIntegration(): void { if (!this.taskIntegration) throw new Error('任务接入已暂停'); }
  get currentTask(): string | null { return this.taskIntegration ? this.currentTaskId : null; }
  get currentTaskDocument(): TaskDocument | null {
    const route = this.taskDocumentRoute;
    if (!this.taskIntegration || !route || route.navigation !== this.navigationSequence || route.connection !== this.options.currentConnection?.()) return null;
    const target = route.target;
    if (target.workId !== this.workId || (!target.completed && target.taskId !== this.currentTaskId)
      || target.documentId !== this.documentId || target.documentId !== this.options.currentDocumentId()) return null;
    return { ...target };
  }
  get contextChoice(): ContextChoice { return { mode: this.contextMode, documentIds: [...this.selectedDocuments] }; }
  restoreContext(choice: ContextChoice): void { this.contextMode=choice.mode; this.selectedDocuments=new Set(choice.documentIds); void this.renderAll(); }
  updateReferenceSummary(count:number):void {this.referenceCount=count;for(const root of this.roots){const value=root.querySelector<HTMLElement>('[data-context-references]');if(value){value.hidden=!count;value.textContent=' · 引用 '+count+' 项';}const mode=root.querySelector('[data-context-mode-label]');if(mode&&this.contextMode==='none')mode.textContent=this.selectedDocuments.size||count?'不附当前文档':'仅对话';}}
  clearOnceContext(): void { this.selectedDocuments.clear(); this.options.onContextChanged?.(this.contextChoice); this.renderAll(); }

  attach(root: HTMLElement): void {
    this.detachRoot(root);
    const header = root.querySelector('.sac-header');
    if (!header) return;
    if(!root.querySelector('.sac-work')) {
    if(root.querySelector('[data-work-title]')) root.querySelector('[data-composer]')!.insertAdjacentHTML('beforebegin','<section class="sac-work sac-work-compact" data-chat-only aria-label="本轮资料"><div data-work-panel></div></section>');
    else header.insertAdjacentHTML('afterend', '<section class="sac-work" aria-label="项目"><div data-work-panel></div></section>');
    }
    this.roots.add(root);
    const contextTarget=root.querySelector<HTMLElement>('.sac-work')!;
    const window=root.ownerDocument.defaultView,fit=()=>this.fitRecentTaskMenu(root),ResizeObserverCtor=window?.ResizeObserver;
    const observer=ResizeObserverCtor?new ResizeObserverCtor(fit):null;observer?.observe(root);window?.addEventListener('resize',fit);
    const listeners={contextTarget,click:(event:MouseEvent)=>void this.onClick(root,event),change:(event:Event)=>this.onChange(event),input:(event:Event)=>this.onInput(event),taskInput:(event:Event)=>this.searchTaskMenu(root,event),dismiss:bindDismissibleMenu(root.querySelector('[data-recent-task-anchor]'),root.querySelector('[data-recent-task-menu]'),root.querySelector('[data-work-action="recent-tasks"]'),()=>this.closeRecentTaskMenu(root)),layout:()=>{observer?.disconnect();window?.removeEventListener('resize',fit);}};
    this.listeners.set(root,listeners);
    root.addEventListener('click',listeners.click);
    root.addEventListener('input',listeners.taskInput);
    contextTarget.addEventListener('change',listeners.change);
    contextTarget.addEventListener('input',listeners.input);
    this.renderAll();
  }
  detachRoot(root: HTMLElement): void { this.closeRecentTaskMenu(root);this.roots.delete(root); this.recentTaskMenuVersions.delete(root); const listeners=this.listeners.get(root);if(listeners){listeners.dismiss();listeners.layout();root.removeEventListener('click',listeners.click);root.removeEventListener('input',listeners.taskInput);listeners.contextTarget.removeEventListener('change',listeners.change);listeners.contextTarget.removeEventListener('input',listeners.input);this.listeners.delete(root);} }
  detach(): void { this.disposed=true;this.navigationSequence++;this.renderSequence++;if (this.saveTimer) clearTimeout(this.saveTimer); for(const root of [...this.roots])this.detachRoot(root); }
  async refreshFromEditor(): Promise<void> {
    const id = this.options.currentDocumentId();
    if (!id || id === this.documentId) return;
    await this.refreshDocument(id);
  }
  private async documentCandidates(documentId: string): Promise<string[]> {
    const path = await this.options.host.getDocumentPath(documentId);
    if (!path) throw new Error('文档暂时无法读取，请稍后重试');
    const parts = path.slice(1, -3).split('/');
    if (!path.startsWith('/') || !path.endsWith(`/${documentId}.sy`) || !parts.every(isValidDocumentRootId)) throw new Error('文档路径无效，无法确认所属项目');
    const marked: string[] = [];
    for (let i = 0; i < parts.length; i++) {
      const id = parts[i];
      if (i < parts.length - 1 && await this.options.host.getDocumentPath(id) !== `/${parts.slice(0, i + 1).join('/')}.sy`) throw new Error('父文档路径不一致，无法确认所属项目');
      const attrs = await this.options.host.getAttrs(id);
      if ('custom-ai-work-v0' in attrs && attrs['custom-ai-work-v0'] !== '1') throw new Error('无法识别项目标记，请检查原文档');
      if (await this.options.service.readWork(id)) marked.push(id);
    }
    // Register only after the entire exact tree has been verified.
    for (const id of marked) await this.options.store.registerWork(id);
    const workIds = await this.options.store.listWorks();
    const external: { workId: string; documentId: string }[] = [];
    for (const id of workIds) for (const ref of await this.options.service.listExternalDocuments(id)) external.push({ workId: id, documentId: ref });
    return [...new Set([...resolveCandidates(path, marked, [], documentId), ...external.filter(link => link.documentId === documentId).map(link => link.workId)])];
  }
  /** Explicit New/Associate resolves the opened document, never an unrelated retained Work. */
  async prepareChatScope(documentId: string, guard?: ChatScopeGuard): Promise<string | null> {
    if (!isValidDocumentRootId(documentId)) throw new Error('请先打开一个思源文档');
    if (this.isTransitioning) throw new Error('正在确认文档所属的项目，请稍后重试');
    const sequence = ++this.navigationSequence;
    this.checkNavigation(sequence);
    const check = () => {this.checkNavigation(sequence);if(guard&&!guard.isCurrent())throw new Error('文档、连接或视图已变化，请重新操作');};
    const candidates = await this.documentCandidates(documentId);
    check();
    if (this.options.currentDocumentId() !== documentId) throw new Error('文档已变化，请重新确认所属项目');
    if (candidates.length > 1 && (!this.workId || !candidates.includes(this.workId))) {
      this.choiceWorkIds = candidates;this.resolveMessage = '这篇文档关联了多个项目，请选择一个继续。';this.options.status(this.resolveMessage);void this.renderAll();
      throw new Error(this.resolveMessage);
    }
    const owner = candidates.includes(this.workId || '') ? this.workId : candidates[0] || null;
    if (owner) {
      if (owner !== this.workId) await this.selectWork(owner, false, sequence, () => guard?.beforeSceneChange(owner));
      check();
      this.preparedOwner = {navigation: sequence, documentId, workId: owner};
      return owner;
    }
    await this.flushResume();check();
    const changed = this.workId !== null || this.activeDocumentId !== documentId;
    if (changed) guard?.beforeSceneChange(null);
    this.workId = null;this.documentId = documentId;this.sceneDocumentId = documentId;this.resumeAllowed = false;
    this.currentTaskId = null;this.currentTaskTitle = null;this.currentTaskIssue = '';this.choiceWorkIds = [];this.resolveMessage = '';
    if (changed) await this.options.onWorkChanged(null);
    check();void this.renderAll();return null;
  }
  async refreshDocument(documentId: string): Promise<void> {
    if (this.disposed || !isValidDocumentRootId(documentId)) return;
    if (this.createDraft && this.createDraft.documentId !== documentId) this.createDraft = null;
    this.choiceWorkIds = [];
    const sequence = ++this.navigationSequence;
    const finishTransition=this.beginTransition(sequence);
    try {
      const candidates = await this.documentCandidates(documentId);
      if (sequence !== this.navigationSequence) return;
      const decision = decideNavigation({ currentWorkId: this.workId, busy: this.options.isBusy(), pendingWrite: this.options.hasPendingWrite() }, candidates);
      await this.flushResume();
      if (sequence !== this.navigationSequence) return;
      this.documentId = documentId;
      this.focusBlockId = this.options.currentFocusBlockId();
      this.resumeAllowed = Boolean(this.workId && candidates.includes(this.workId));
      if (decision.kind === 'switch') await this.selectWork(decision.workId, true, sequence);
      else if (decision.kind === 'choose') { this.choiceWorkIds = decision.workIds; this.resolveMessage = '这篇文档关联了多个项目，请选择一个继续。';this.options.status(this.resolveMessage); }
      else {
        this.choiceWorkIds = [];
        const protectedScene = this.options.isBusy() || this.options.hasPendingWrite();
        this.resolveMessage = protectedScene && (!this.workId || !candidates.includes(this.workId)) ? '回复或待处理的修改仍在原对话中。处理完后，可再切换项目。' : candidates.length ? '' : (this.workId ? '当前文档未关联到这个项目。' : '可直接围绕当前文档对话，无需选择项目。');
        if (!this.workId && !protectedScene && this.sceneDocumentId !== documentId) {this.sceneDocumentId = documentId;await this.options.onWorkChanged(null);}
        if(this.resolveMessage)this.options.status(this.resolveMessage);
      }
      if (this.workId && candidates.includes(this.workId)) this.queueResume();
      this.renderAll();
    } catch (error) {
      if (sequence !== this.navigationSequence) return;
      this.resolveMessage = `暂时无法确认文档所属的项目：${error instanceof Error ? error.message : String(error)}`;
      this.options.status(this.resolveMessage);
      this.renderAll();
    } finally {finishTransition();}
  }
  private beginTransition(sequence:number):()=>void {
    const ownsTransition=this.transition!==sequence;
    this.transition=sequence;
    return ()=>{if(ownsTransition&&this.transition===sequence)this.transition=0;};
  }
  private checkNavigation(sequence: number): void {
    if(this.disposed || sequence!==this.navigationSequence)throw new Error('导航已变化，请重新进入所选项目');
    if(this.options.isBusy() || this.options.hasPendingWrite())throw new Error('请等待回复生成结束，或处理完待确认的修改后，再切换项目。');
  }
  private checkDocumentNavigation(sequence: number): void {
    this.checkDocumentSequence(sequence);
    if(this.options.hasPendingWrite() || this.options.isBusy() && !this.options.canBrowseDocuments?.())throw new Error('请等待回复生成结束，或处理完待确认的修改后，再切换项目。');
  }
  private checkDocumentSequence(sequence: number): void {
    if(this.disposed || sequence!==this.navigationSequence)throw new Error('导航已变化，请重新打开所选文档');
  }
  async selectWork(workId: string, priorResumeFlushed = false, sequence = ++this.navigationSequence, beforeSceneChange?: () => void | Promise<void>): Promise<void> {
    this.checkNavigation(sequence);
    const finishTransition=this.beginTransition(sequence);
    try {
    if (!(await this.options.service.readWork(workId))) throw new Error('项目不存在或标记损坏');
    this.checkNavigation(sequence);
    if (this.workId === workId) return;
    const saved = await this.options.store.getResume(workId);
    this.checkNavigation(sequence);
    if (!priorResumeFlushed) await this.flushResume();
    this.checkNavigation(sequence);
    const preparing=beforeSceneChange?.();
    if(preparing){await preparing;this.checkNavigation(sequence);}
    this.resumeAllowed = priorResumeFlushed || this.documentId===workId;
    await this.restoreWorkScene(workId, saved?.taskId || null, sequence);
    if(this.disposed || sequence!==this.navigationSequence)return;
    this.queueResume();
    this.renderAll();
    if (this.taskIntegration && this.currentTaskId) void this.loadCurrentTaskTitle(workId, this.currentTaskId);
    } finally {finishTransition();}
  }
  private async restoreWorkScene(workId: string, taskId: string | null, sequence: number, afterRestore?: () => void): Promise<void> {
    const chat = this.options.currentChatId(), connection = this.options.currentConnection?.();
    const previous = { workId: this.workId, sceneDocumentId: this.sceneDocumentId, choiceWorkIds: this.choiceWorkIds,
      currentTaskId: this.currentTaskId, currentTaskTitle: this.currentTaskTitle, currentTaskIssue: this.currentTaskIssue,
      selectedDocuments: this.selectedDocuments, contextMode: this.contextMode, resolveMessage: this.resolveMessage };
    this.workId = workId;
    this.sceneDocumentId = '';
    this.choiceWorkIds = [];
    this.currentTaskId = taskId;
    this.currentTaskTitle = null;
    this.currentTaskIssue = '';
    this.selectedDocuments = new Set();
    this.resolveMessage = '';
    // A newer document navigation inside this Work must not unlock its pending session restore.
    this.restoringWorks.set(sequence,workId);
    try {await this.options.onWorkChanged(workId); afterRestore?.();}
    catch (error) {
      // A failed relationship read can leave the original chat active. Keep it in its verified scene.
      if (!this.disposed && this.workId === workId && chat === this.options.currentChatId() && connection === this.options.currentConnection?.()) {
        if (sequence === this.navigationSequence) Object.assign(this, previous);
        this.resumeAllowed = false;
        void this.renderAll();
      }
      throw error;
    }
    finally {this.restoringWorks.delete(sequence);}
    if (sequence !== this.navigationSequence && this.workId === workId && connection === this.options.currentConnection?.()) this.queueResume();
  }
  private async loadCurrentTaskTitle(workId: string, taskId: string): Promise<void> {
    let title: string | null = null;
    let issue = '';
    try {
      const checked = await this.options.taskReader.getTask(taskId);
      if (checked.kind === 'found') title = checked.value.title;
      else issue = checked.kind === 'unavailable' ? checked.reason : '任务已不存在，等待核对';
    } catch (error) { issue = error instanceof Error ? error.message : String(error); }
    if (this.workId !== workId || this.currentTaskId !== taskId) return;
    this.currentTaskTitle = title;
    this.currentTaskIssue = issue;
    this.renderAll();
  }
  noteFocus(): void {
    const id = this.options.currentDocumentId();
    if (!id || id !== this.documentId || !this.workId) return;
    const focus = this.options.currentFocusBlockId();
    if (focus !== this.focusBlockId) { this.focusBlockId = focus; this.queueResume(); }
  }
  noteChat(): void { if (this.workId) { this.queueResume(true); this.renderAll(); } }
  private queueResume(immediate = false): void {
    if (this.disposed || !this.resumeAllowed || !this.workId || !this.documentId) return;
    const now = Date.now();
    if (!this.firstQueuedAt) this.firstQueuedAt = now;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    const wait = immediate ? 0 : Math.min(800, Math.max(0, 3000 - (now - this.firstQueuedAt)));
    this.saveTimer = setTimeout(() => { void this.flushResume().catch(error => this.options.status(`保存最近位置失败：${error.message}`)); }, wait);
  }
  async flushResume(): Promise<void> {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = undefined; this.firstQueuedAt = 0;
    if (!this.resumeAllowed || !this.workId || !this.documentId || this.restoringCurrentWork) return;
    await this.options.store.saveResume({ workId: this.workId, documentId: this.documentId, focusBlockId: this.focusBlockId, chatId: this.options.currentChatId(), taskId: this.currentTaskId, updatedAt: new Date().toISOString() },{preserveTask:!this.taskIntegration});
  }
  async resumeWork(workId: string, entry?:WorkEntryGuard & {documentId:string}): Promise<void> {
    const sequence=++this.navigationSequence;
    if(entry)this.checkNavigation(sequence);else this.checkDocumentNavigation(sequence);
    const origin=entry&&{workId:this.workId,chat:this.options.currentChatId(),connection:this.options.currentConnection?.()};
    const finishTransition=this.beginTransition(sequence);
    try {
      const saved = await this.options.store.getResume(workId);
      if(entry&&(!entry.isCurrent()||saved?.workId!==workId||saved.documentId!==entry.documentId||!Number.isFinite(Date.parse(saved.updatedAt))))
        throw Error('上次协作文档已变化，请刷新首页。');
      let documentId = saved?.documentId || workId;
      if (!(await this.options.host.getDocumentPath(documentId))) {
        if(entry)throw Error('上次协作的文档不存在或暂不可读取，请刷新首页。');
        documentId=workId;
        if(!(await this.options.host.getDocumentPath(documentId)))throw Error('项目主文档不存在');
      }
      const focus=saved?.focusBlockId&&await this.options.host.getDocumentRoot(saved.focusBlockId)===documentId?saved.focusBlockId:null;
      this.checkDocumentNavigation(sequence);
      let guard:WorkEntryGuard|undefined;
      if(entry&&origin){
        const checkScene=()=>{
          this.checkNavigation(sequence);
          if(this.workId!==origin.workId||this.options.currentChatId()!==origin.chat||this.options.currentConnection?.()!==origin.connection)
            throw Error('项目或对话已切换，请重新打开协作文档。');
        };
        const verify=async()=>{
          checkScene();
          const work=await this.options.service.readWork(workId);
          if(work?.id!==workId||work.status!=='active')throw Error('项目状态已变化，请刷新首页。');
          await entry.beforeSelect();
          checkScene();
        };
        guard={isCurrent:entry.isCurrent,beforeSelect:verify,beforeOpen:async()=>{
          await verify();
          if(focus&&await this.options.host.getDocumentRoot(focus)!==documentId)throw Error('上次协作的位置已移动，请刷新首页。');
          checkScene();
        }};
      }
      await this.openWorkDocument(workId,documentId,focus,sequence,guard);
    } finally {finishTransition();}
  }
  async checkSelectableTask(taskId: string, workId: string): Promise<TaskView> {
    this.requireTaskIntegration();
    const checked = await this.options.taskReader.getTask(taskId);
    if (checked.kind === 'unavailable') throw new Error(`任务状态未知：${checked.reason}`);
    if (checked.kind === 'missing') throw new Error('所选任务已不存在');
    if (checked.value.id !== taskId) throw new Error('任务接口返回的 ID 不一致，请重新核对');
    if (checked.value.completed) throw new Error('推荐任务已完成；请选择其他任务或不关联任务');
    for (const id of await this.options.store.listWorks()) {
      if (id !== workId && (await this.options.store.listTasks(id)).some(link => link.taskId === taskId && link.connectionId === 'siyuan-native-local')) {
        throw new Error('此任务已关联其他项目，当前文档未改动');
      }
    }
    return { ...checked.value };
  }
  /** Only save the explicitly confirmed relation; selecting a task does not navigate or select a Chat. */
  async linkSelectedTask(workId: string, selected: TaskView, isCurrent: () => boolean): Promise<void> {
    this.requireTaskIntegration();
    const expected = Object.freeze({ ...selected });
    const checkCurrent = () => {
      if (this.disposed || !isCurrent()) throw new Error('页面或项目已变化，请重新核对任务');
      if (this.options.isBusy() || this.options.hasPendingWrite() || this.isTransitioning) throw new Error('生成、导航或待处理修改期间不能关联任务');
    };
    checkCurrent();
    if (!(await this.options.service.readWork(workId))) throw new Error('项目不存在或标记损坏');
    checkCurrent();
    const readConfirmedTask = async () => {
      const task = await this.checkSelectableTask(expected.id, workId);
      checkCurrent();
      if (task.title !== expected.title || task.documentId !== expected.documentId || task.projectId !== expected.projectId) {
        throw new Error('任务标题、任务插件中的项目或关联文档已变化，请重新选择并核对');
      }
      return task;
    };
    const checked = await readConfirmedTask();
    if (!(await this.options.service.readWork(workId))) throw new Error('项目不存在或标记损坏');
    checkCurrent();
    await this.options.store.linkTask({ taskId: checked.id, workId, connectionId: 'siyuan-native-local' }, {
      validate: async () => {
        checkCurrent();
        if (!(await this.options.service.readWork(workId))) throw new Error('项目不存在或标记损坏，请重新核对任务');
        checkCurrent();
        await readConfirmedTask();
      },
      checkCurrent,
    });
  }
  private async createFromDraft(root: HTMLElement): Promise<void> {
    const draft = this.createDraft;
    if (!draft || draft.submitting) return;
    draft.goal = root.querySelector<HTMLTextAreaElement>('[data-work-goal]')?.value ?? draft.goal;
    draft.taskId = this.taskIntegration ? root.querySelector<HTMLSelectElement>('[data-work-task]')?.value || '' : '';
    if (this.options.currentDocumentId() !== draft.documentId) throw new Error('当前文档已变化，请重新选择项目主文档');
    if (draft.taskId && !draft.suggestions.some(task => task.id === draft.taskId)) throw new Error('所选任务不在最近推荐中，请重新选择');
    draft.submitting = true;
    this.renderAll();
    let workCreated = false;
    try {
      if (draft.taskId) await this.checkSelectableTask(draft.taskId, draft.documentId);
      await this.options.service.createFromDocument({ documentId: draft.documentId, goal: draft.goal, approved: true });
      workCreated = true;
      this.createDraft = null;
      if (this.options.currentDocumentId() === draft.documentId) {
        await this.refreshDocument(draft.documentId);
        if (this.workId !== draft.documentId) await this.selectWork(draft.documentId);
      }
      if (draft.taskId) {
        await this.checkSelectableTask(draft.taskId, draft.documentId);
        await this.options.store.linkTask({ taskId: draft.taskId, workId: draft.documentId, connectionId: 'siyuan-native-local' });
        if (this.options.currentDocumentId() === draft.documentId && this.workId === draft.documentId) {
          this.currentTaskId = draft.taskId;
          this.currentTaskTitle = draft.suggestions.find(task => task.id === draft.taskId)?.title || null;
          this.currentTaskIssue = '';
          this.queueResume(true);
        }
      }
      this.options.status(this.options.currentDocumentId() !== draft.documentId ? '已用原文档新建项目，当前阅读位置不变' : !this.taskIntegration ? '已新建项目' : draft.taskId ? '已新建项目并关联所选任务' : '已新建项目，可稍后关联任务');
      this.renderAll();
    } catch (error) {
      if (!workCreated) {
        draft.submitting = false;
        if (this.createDraft === draft) this.renderAll();
        throw error;
      }
      this.createDraft = null;
      this.renderAll();
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(draft.taskId ? `已新建项目，但任务未关联：${message}` : `已新建项目，但界面恢复失败：${message}`);
    }
  }
  async beginCreate(documentId = this.options.currentDocumentId()): Promise<void> {
        if (this.options.onBeginCreate) { await this.options.onBeginCreate(documentId); return; }
        if (!documentId) throw new Error('请先打开一篇文档');
        if (this.createDraft) return;
        const draft: CreateDraft = { documentId, goal: '', taskId: '', suggestions: [], taskError: '', loading: this.taskIntegration, submitting: false };
        this.createDraft = draft;
        this.renderAll();
        if (!this.taskIntegration) return;
        try {
          const tasks = await this.options.taskReader.listRecent(5);
          if (this.createDraft !== draft) return;
          draft.suggestions = tasks.kind === 'found' ? tasks.value.filter(task => !task.completed) : [];
          draft.taskError = tasks.kind === 'unavailable' ? tasks.reason : '';
        } catch (error) {
          if (this.createDraft !== draft) return;
          draft.taskError = error instanceof Error ? error.message : String(error);
        }
        draft.loading = false;
        this.renderAll();
        return;
  }
  private async nativeTaskOwner(taskId: string): Promise<string | null> {
    const links = await (this.options.readTaskLinks?.() ?? this.options.store.listAllTasksReadOnly());
    const native = links.filter(link => link.taskId === taskId && link.connectionId === 'siyuan-native-local');
    if (native.length > 1) throw new Error('任务关联了多个项目，请先核对所属项目');
    return native[0]?.workId ?? null;
  }

  async assertTaskDocument(workId: string, taskId: string, documentId: string, isCurrent = () => true, expectedCompleted = false): Promise<TaskView> {
    this.requireTaskIntegration();
    if (!isValidDocumentRootId(workId) || !taskId.trim() || !isValidDocumentRootId(documentId)) throw new Error('项目、任务或文档标识无效');
    const sequence = this.navigationSequence, connection = this.options.currentConnection?.();
    const check = () => {
      this.checkDocumentSequence(sequence);
      if (!isCurrent() || this.options.currentConnection?.() !== connection) throw new Error('页面或连接已变化，请重新打开任务');
    };
    const checkOwner = async () => {
      const owner = await this.nativeTaskOwner(taskId);
      check();
      if (owner !== workId) throw new Error('任务与此项目的关联已变化，请刷新后核对');
    };
    check(); await checkOwner();
    const [work, path, checked] = await Promise.all([
      this.options.service.readWork(workId), this.options.host.getDocumentPath(documentId), this.options.taskReader.getTask(taskId),
    ]);
    check();
    if (work?.id !== workId) throw new Error('项目不存在或标记损坏，请刷新核对');
    if (checked.kind === 'unavailable') throw new Error(`任务状态暂不可读取：${checked.reason}`);
    if (checked.kind === 'missing') throw new Error('任务已不存在，请刷新核对');
    if (checked.value.id !== taskId) throw new Error('任务接口返回的 ID 不一致，请刷新核对');
    if (checked.value.completed !== expectedCompleted) throw new Error(checked.value.completed ? '任务已完成，请刷新后重新打开' : '任务已恢复为未完成，请刷新后重新打开');
    if (checked.value.documentId !== documentId) throw new Error('任务关联的原文档已变化，请刷新核对');
    if (!path) throw new Error('任务原文档不存在或暂不可读取');
    // A task plugin or document read may have suspended while another window changed ownership.
    await checkOwner();
    return checked.value;
  }

  async enterTaskDocument(workId: string, taskId: string, documentId: string, isCurrent = () => true, afterNativeOpen = isCurrent, expectedCompleted = false): Promise<void> {
    this.requireTaskIntegration();
    if (!isCurrent() || this.disposed) throw new Error('页面已变化，请重新打开任务');
    if (this.isTransitioning) throw new Error('项目正在切换，请稍后重新打开任务');
    this.checkNavigation(this.navigationSequence);
    const sequence = ++this.navigationSequence, connection = this.options.currentConnection?.();
    const originWork = this.workId, originChat = this.options.currentChatId(), originDocument = this.options.currentDocumentId();
    let current = isCurrent;
    const check = (expectedWork: string | null, expectedChat: string | null, expectedDocument?: string) => {
      this.checkNavigation(sequence);
      if (!current() || connection !== this.options.currentConnection?.() || this.workId !== expectedWork
        || this.options.currentChatId() !== expectedChat || expectedDocument !== undefined && this.options.currentDocumentId() !== expectedDocument) {
        throw new Error('页面、文档或对话已变化，请重新打开任务');
      }
    };
    const verify = () => this.assertTaskDocument(workId, taskId, documentId, current, expectedCompleted);
    const finishTransition = this.beginTransition(sequence);
    try {
      await verify();
      check(originWork, originChat, originDocument);
      // The current task may have finished in the native task plugin since the last Resume.
      if (expectedCompleted && originWork === workId && this.currentTaskId === taskId) {
        this.currentTaskId = null; this.currentTaskTitle = null; this.currentTaskIssue = '';
      }
      if (this.saveTimer) {
        await this.flushResume();
        check(originWork, originChat, originDocument);
        await verify();
        check(originWork, originChat, originDocument);
      }
      const tab = nativeDocumentTab(await this.openNativeDocument(documentId, null, sequence));
      if (tab) {
        // SiYuan resolves openTab with the selected tab before its Protyle has a root ID.
        current = () => afterNativeOpen() && isSelectedNativeTab(tab);
        const deadline = Date.now() + 5000;
        for (;;) {
          check(originWork, originChat);
          const active = this.options.currentDocumentId(), root = nativeTabRoot(tab);
          if (active && active !== documentId || root && root !== documentId) throw new Error('原生文档已变化，请重新打开任务');
          if (active === documentId && root === documentId) break;
          if (Date.now() >= deadline) throw new Error('原生文档编辑器尚未就绪，请重新打开任务');
          await new Promise<void>(resolve => setTimeout(resolve, 25));
        }
        current = () => afterNativeOpen() && isSelectedNativeTab(tab) && nativeTabRoot(tab) === documentId;
      } else current = afterNativeOpen;
      check(originWork, originChat, documentId);
      let task = await verify();
      check(originWork, originChat, documentId);
      if (originWork !== workId) {
        // Keep Resume disabled until the target Work has restored its own conversation and the task still belongs to it.
        await this.restoreWorkScene(workId, null, sequence, () => {
          if (sequence === this.navigationSequence && originChat && this.options.currentChatId() === originChat) {
            throw new Error('仍选中了原项目的对话，请重新核对目标项目');
          }
        });
        const restoredChat = this.options.currentChatId();
        check(workId, restoredChat, documentId);
        task = await verify();
        check(workId, restoredChat, documentId);
      }
      const target: TaskDocument = { workId, taskId, documentId };
      if (task.completed) target.completed = true;
      else { this.currentTaskId = taskId; this.currentTaskTitle = task.title; this.currentTaskIssue = ''; }
      this.taskDocumentRoute = { target, navigation: sequence, connection };
      this.resumeAllowed = true; this.queueResume(true); void this.renderAll();
    } finally { finishTransition(); }
  }

  async enterTask(taskId: string): Promise<void> {
    this.requireTaskIntegration();
        const sequence=++this.navigationSequence;this.checkNavigation(sequence);
        const finishTransition=this.beginTransition(sequence);
        try {
        const checked = await this.options.taskReader.getTask(taskId);
        this.checkNavigation(sequence);
        if (checked.kind === 'unavailable') throw new Error(`任务状态未知：${checked.reason}`);
        if (checked.kind === 'missing') throw new Error('任务已不存在，当前项目和对话未改动');
        if (checked.value.completed) { if (this.currentTaskId === taskId) { this.currentTaskId = null; this.currentTaskTitle = null; this.currentTaskIssue = ''; this.queueResume(true); } throw new Error('任务已完成，当前项目保持不变'); }
        if (!checked.value.documentId) throw new Error('任务没有关联文档；请先在任务插件中关联文档，本次未跳转');
        const linkedDocument = await this.options.host.getDocumentPath(checked.value.documentId) ? checked.value.documentId : null;
        this.checkNavigation(sequence);
        if (!linkedDocument) throw new Error('任务关联的文档不存在或暂不可读取；本次未跳转');
        const owner = await this.nativeTaskOwner(taskId);
        this.checkNavigation(sequence);
        if (!owner) {
          await this.openTaskDocumentOnly(linkedDocument,sequence);
          this.currentTaskId = null; this.currentTaskTitle = null; this.currentTaskIssue = ''; this.queueResume(true);
          this.options.status('已打开任务文档。任务未关联项目，可在项目中选择「关联已有任务」。');
          this.renderAll(); return;
        }
        let workIssue = '';
        try { if (!(await this.options.service.readWork(owner))) workIssue = '找不到项目标记'; }
        catch (error) { workIssue = error instanceof Error ? error.message : String(error); }
        this.checkNavigation(sequence);
        if (workIssue) {
          await this.openTaskDocumentOnly(linkedDocument,sequence);
          this.options.status(`已打开任务文档，但无法读取关联的项目信息：${workIssue}。未切换项目，任务关联保持不变`);
          this.renderAll(); return;
        }
        this.checkNavigation(sequence);
        await this.openWorkDocument(owner, linkedDocument, null, sequence);
        this.checkNavigation(sequence);
        this.currentTaskId = taskId; this.currentTaskTitle = checked.value.title; this.currentTaskIssue = ''; this.queueResume(true);
        this.renderAll(); return;
        } finally {finishTransition();}
  }
  private async openTaskDocumentOnly(documentId:string,sequence:number):Promise<void> {
    await this.openDocumentKeepingWork(documentId,null,sequence,()=>this.checkNavigation(sequence));
  }
  async openDocumentFromPage(documentId:string,focusBlockId:string|null,isCurrent:()=>boolean):Promise<void> {
    if(!isValidDocumentRootId(documentId))throw new Error('请先打开一个思源文档');
    if(!isCurrent())throw new Error('页面已变化，请重新打开所选文档');
    const sequence=++this.navigationSequence;
    const check=()=>{this.checkDocumentNavigation(sequence);if(!isCurrent())throw new Error('页面已变化，请重新打开所选文档');};
    check();const finishTransition=this.beginTransition(sequence);
    try {
      const path=await this.options.host.getDocumentPath(documentId);
      if(!path)throw new Error('文档不存在或暂不可读取');
      check();
      const focus=focusBlockId&&await this.options.host.getDocumentRoot(focusBlockId)===documentId?focusBlockId:null;
      check();
      // Opening Home's captured document only browses; native ownership and explicit chat preparation remain authoritative.
      // Reuse the path for the local picker only. An actual room operation still checks every candidate.
      if(this.workId && resolveCandidates(path,[this.workId],[]).length)
        this.preparedOwner={navigation:sequence,documentId,workId:this.workId};
      await this.openDocumentKeepingWork(documentId,focus,sequence,check);
    } finally {finishTransition();}
  }
  private async openDocumentKeepingWork(documentId:string,focus:string|null,sequence:number,check:()=>void,afterOpen=check,verify?:()=>Promise<void>):Promise<void> {
    await this.flushResume();
    check();
    if(verify){await verify();check();}
    await this.openNativeDocument(documentId, focus, sequence);
    afterOpen();
  }
  private async openNativeDocument(documentId:string,focus:string|null,sequence:number):Promise<unknown> {
    const previous={documentId:this.documentId,focusBlockId:this.focusBlockId,resumeAllowed:this.resumeAllowed};
    // Freeze the native target before its switch event; this task does not establish Work ownership.
    this.documentId=documentId;this.focusBlockId=focus;this.resumeAllowed=false;
    try {return await this.options.openDocument(documentId,focus);}
    catch(error){
      if(!this.disposed&&sequence===this.navigationSequence&&this.options.currentDocumentId()===previous.documentId){
        this.documentId=previous.documentId;this.focusBlockId=previous.focusBlockId;this.resumeAllowed=previous.resumeAllowed;
      }
      throw error;
    }
  }
  async enterWork(workId: string, guard?: WorkEntryGuard): Promise<void> { await this.openWorkDocument(workId, workId,null,undefined,guard); }
  async openWorkDocument(workId: string, documentId: string, focus: string | null = null, sequence = ++this.navigationSequence, guard?: WorkEntryGuard): Promise<void> {
    const beforeOpen=()=>{this.checkDocumentNavigation(sequence);if(guard&&!guard.isCurrent())throw Error('阅读页面或原对话已变化，请重新核对。');};
    beforeOpen();const browseOnly=this.options.isBusy();const finishTransition=this.beginTransition(sequence);
    try {
    if (!(await this.options.service.readWork(workId))) throw new Error('项目不存在或标记损坏');
    if (!(await this.options.host.getDocumentPath(documentId))) throw new Error('文档不存在或暂不可读取');
    this.checkDocumentNavigation(sequence);
    // Native editor readiness precedes lazy chat creation in onWorkChanged.
    await this.openDocumentKeepingWork(documentId,focus,sequence,beforeOpen,()=>this.checkDocumentSequence(sequence),guard?.beforeOpen);
    if(browseOnly || this.options.isBusy() || this.options.hasPendingWrite()){
      this.choiceWorkIds=[];
      this.resolveMessage='文档已打开，回复或待处理的修改仍在原项目。处理完后，请重新进入这个项目。';
      this.options.status(this.resolveMessage);this.renderAll();return;
    }
    await this.selectWork(workId, true, sequence,guard?.beforeSelect);
    this.checkNavigation(sequence);this.resumeAllowed=true;
    this.queueResume();
    } finally {finishTransition();}
  }
  private closeRecentTaskMenu(root:HTMLElement):void {
    const timer=this.recentTaskSearchTimers.get(root);if(timer)clearTimeout(timer);this.recentTaskSearchTimers.delete(root);
    root.querySelector<HTMLElement>('[data-recent-task-menu]')?.setAttribute('hidden','');
    root.querySelector('[data-work-action="recent-tasks"]')?.setAttribute('aria-expanded','false');
    this.recentTaskMenuVersions.set(root,(this.recentTaskMenuVersions.get(root)||0)+1);
  }
  private fitRecentTaskMenu(root:HTMLElement):void {
    const menu=root.querySelector<HTMLElement>('[data-recent-task-menu]');if(!menu||menu.hidden)return;
    const bottom=Math.min(root.getBoundingClientRect().bottom,root.ownerDocument.defaultView?.innerHeight||Infinity);
    const space=Math.max(0,bottom-menu.getBoundingClientRect().top-8);
    menu.style.setProperty('--sac-task-menu-space',`${space}px`);menu.dataset.short=String(space<360);
  }
  private async toggleRecentTaskMenu(root: HTMLElement): Promise<void> {
    const menu=root.querySelector<HTMLElement>('[data-recent-task-menu]');
    const button=root.querySelector<HTMLButtonElement>('[data-work-action="recent-tasks"]');
    if(!menu||!button)return;
    const version=(this.recentTaskMenuVersions.get(root)||0)+1;
    this.recentTaskMenuVersions.set(root,version);
    menu.hidden=!menu.hidden;
    button.setAttribute('aria-expanded',String(!menu.hidden));
    if(menu.hidden)return;
    menu.innerHTML=`<header class="sac-task-menu-header"><div><strong>任务</strong><small>来自任务笔记管理</small></div><button type="button" data-work-action="close-tasks" aria-label="关闭任务菜单">×</button></header><label>查找未完成任务<input data-recent-task-search placeholder="搜索任务标题或备注" maxlength="100"></label><div data-recent-task-results><small role="status">正在读取最近任务…</small></div><footer class="sac-task-menu-footer">${this.workId&&this.options.onOpenPage?'<button type="button" data-work-action="manage-tasks">管理项目任务</button>':''}${this.options.onCreateTask||this.workId&&this.options.onLinkTask?`<details class="sac-task-menu-actions"><summary>${this.workId&&this.options.onLinkTask?'新建或关联任务':'新建任务'}</summary><div>${this.options.onCreateTask?'<button type="button" data-work-action="create-task">在任务插件中新建</button>':''}${this.workId&&this.options.onLinkTask?'<button type="button" data-work-action="link-task">关联已有任务</button>':''}</div></details>`:''}</footer>`;
    this.fitRecentTaskMenu(root);
    menu.querySelector<HTMLInputElement>('[data-recent-task-search]')?.focus();
    await this.loadTaskMenu(root,'',version);
  }
  private searchTaskMenu(root:HTMLElement,event:Event):void {
    const input=event.target as HTMLInputElement;if(!this.taskIntegration||!input.matches('[data-recent-task-search]'))return;
    const menu=root.querySelector<HTMLElement>('[data-recent-task-menu]');if(!menu||menu.hidden)return;
    const timer=this.recentTaskSearchTimers.get(root);if(timer)clearTimeout(timer);
    const version=(this.recentTaskMenuVersions.get(root)||0)+1;this.recentTaskMenuVersions.set(root,version);
    const query=input.value.trim(),results=menu.querySelector<HTMLElement>('[data-recent-task-results]');if(results)results.innerHTML='<small role="status">正在读取任务…</small>';
    this.recentTaskSearchTimers.set(root,setTimeout(()=>void this.loadTaskMenu(root,query,version),150));
  }
  private async loadTaskMenu(root:HTMLElement,query:string,version:number):Promise<void> {
    const menu=root.querySelector<HTMLElement>('[data-recent-task-menu]');if(!menu||menu.hidden||this.disposed||!this.roots.has(root)||this.recentTaskMenuVersions.get(root)!==version)return;
    let result:Awaited<ReturnType<NativeTaskReader['listRecent']>>;
    try { result=query?await this.options.taskReader.search(query):await this.options.taskReader.listRecent(5); }
    catch(error) { result={kind:'unavailable',reason:error instanceof Error?error.message:String(error)}; }
    if(this.disposed||!this.roots.has(root)||menu.hidden||this.recentTaskMenuVersions.get(root)!==version)return;
    if(!query)this.recentTasks=result;
    const titles=new Map<string,string>();
    if(result.kind==='found')await Promise.all(result.value.filter(task=>task.documentId).map(async task=>{const id=task.documentId!;try{titles.set(id,await this.options.host.getDocumentTitle(id));}catch{titles.set(id,'文档名称暂不可读取');}}));
    if(this.disposed||!this.roots.has(root)||menu.hidden||this.recentTaskMenuVersions.get(root)!==version)return;
    const results=menu.querySelector<HTMLElement>('[data-recent-task-results]');if(results)results.innerHTML=`<small class="sac-task-menu-result-label">${query?'搜索结果（最多 30 条）':'最近未完成任务 · 最多 5 条'}</small>${result.kind==='found'?result.value.map(task=>`<article class="sac-task-menu-row" data-task-id="${esc(task.id)}"><strong>${esc(task.title)}</strong><small>${task.documentId?`文档：${esc(titles.get(task.documentId)||'名称暂未读到')}`:'没有关联文档'}</small>${task.documentId?`<button type="button" data-work-action="task" data-task-id="${esc(task.id)}">打开关联文档</button>`:''}</article>`).join('')||'<small>暂无匹配的未完成任务</small>':`<small role="status">任务暂不可读取：${esc(result.reason)}</small>`}`;
  }
  private async changeReference(root:HTMLElement,action:'link'|'unpin',pinId?:string):Promise<void>{
    if(this.changingReference)return;
    const owner=this.listeners.get(root),workId=this.workId,sequence=this.navigationSequence;
    const current=()=>!!owner&&!this.disposed&&root.isConnected&&this.listeners.get(root)===owner&&
      sequence===this.navigationSequence&&workId===this.workId;
    if(!current())return;
    this.changingReference=true;
    try{
      if(action==='link'){
        const documentId=this.documentId;
        if(!workId||!documentId||workId===documentId||documentId!==this.options.currentDocumentId())return;
        const check=()=>{
          if(!current()||documentId!==this.documentId||documentId!==this.options.currentDocumentId())
            throw Error('项目或文档已变化，请重新关联。');
        };
        if(!await askDecision(root,{title:'关联当前文档',accept:'关联文档',
          message:'将当前文档作为外部资料关联到当前项目。原文档的位置和内容都会保留。'}))return;
        check();
        await this.options.service.linkExternalDocument(workId,documentId,true,check);
        if(current()&&documentId===this.options.currentDocumentId())await this.refreshDocument(documentId);
        return;
      }
      const chatId=this.options.currentChatId(),connection=this.options.currentConnection?.();
      if(!chatId||!pinId)return;
      const sameChat=()=>current()&&this.options.currentChatId()===chatId&&this.options.currentConnection?.()===connection;
      if(!await askDecision(root,{title:'取消固定资料',accept:'取消固定',cancel:'保留固定',
        message:'此资料将从当前对话的固定列表中移除。已发送的内容仍可能保留在对话历史中。'}))return;
      if(!sameChat())return;
      const pins=await this.options.store.getPins(chatId);
      if(!sameChat())throw Error('项目、对话或连接已变化，请重新移除资料。');
      if(pins.some(x=>x.documentId===pinId))
        await this.options.store.setPins(chatId,pins.filter(x=>x.documentId!==pinId));
      if(sameChat())void this.renderAll();
    }finally{this.changingReference=false;}
  }
  private async onClick(root: HTMLElement, event: MouseEvent): Promise<void> {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-work-action]');
    if (!button) return;
    try {
      const action = button.dataset.workAction;
      if (!this.taskIntegration && ['recent-tasks','close-tasks','create-task','link-task','manage-tasks','task'].includes(action || '')) return;
      if (action === 'choose-owner') {
        const workId = button.dataset.workId || '';
        if (!this.choiceWorkIds.includes(workId)) throw new Error('文档归属候选已变化，请重新核对');
        const documentId = this.options.currentDocumentId(),sequence = ++this.navigationSequence;
        this.checkNavigation(sequence);
        const candidates = await this.documentCandidates(documentId);
        this.checkNavigation(sequence);
        if (documentId !== this.options.currentDocumentId() || !candidates.includes(workId)) throw new Error('文档归属候选已变化，请重新核对');
        await this.flushResume();this.checkNavigation(sequence);
        this.documentId = documentId;this.focusBlockId = this.options.currentFocusBlockId();
        await this.selectWork(workId, true, sequence);return;
      }
      if (action === 'recent-tasks') { await this.toggleRecentTaskMenu(root); return; }
      if(action==='close-tasks'){this.closeRecentTaskMenu(root);root.querySelector<HTMLButtonElement>('[data-work-action="recent-tasks"]')?.focus();return;}
      if(action==='create-task'||action==='link-task'){
        const workId=this.workId,documentId=this.options.currentDocumentId()||null,navigation=this.navigationSequence;
        const current=()=>!this.disposed&&this.roots.has(root)&&navigation===this.navigationSequence&&workId===this.workId;
        this.closeRecentTaskMenu(root);
        if(action==='create-task')await this.options.onCreateTask?.(workId,documentId,current);
        else if(workId)await this.options.onLinkTask?.(workId,current);
        return;
      }
      if(action==='manage-tasks'&&this.workId){this.closeRecentTaskMenu(root);this.options.onOpenPage?.({kind:'detail',workId:this.workId,section:'tasks'});return;}

      if(action==='manage' && this.options.onOpenPage){this.options.onOpenPage(this.workId?{kind:'detail',workId:this.workId}:{kind:'home'});return;}
      if ((action === 'home' || action === 'list' || action === 'select') && this.options.onOpenPage) { this.options.onOpenPage({kind:'home'}); return; }
      if (action === 'home') {
        this.homeOpen = !this.homeOpen;
        if (this.homeOpen && this.taskIntegration) {
          this.recentTasks = await this.options.taskReader.listRecent(5);
          if (this.currentTaskId) {
            const checked = await this.options.taskReader.getTask(this.currentTaskId);
            if (shouldClearCurrentTask(this.currentTaskId, this.currentTaskId, checked)) { this.currentTaskId = null; this.currentTaskTitle = null; this.currentTaskIssue = ''; this.queueResume(true); }
            else if (checked.kind === 'found') { this.currentTaskTitle = checked.value.title; this.currentTaskIssue = ''; }
            else if (checked.kind === 'unavailable') this.currentTaskIssue = checked.reason;
          }
        }
        this.renderAll(); return;
      }
      if (action === 'create') { await this.beginCreate(); return; }
      if (action === 'cancel-create') {
        if (this.createDraft?.submitting) return;
        this.createDraft = null; this.renderAll(); return;
      }
      if (action === 'confirm-create') { await this.createFromDraft(root); return; }
      if (action === 'resume') { await this.resumeWork(button.dataset.workId || this.workId || ''); return; }
      if (action === 'select') { await this.enterWork(button.dataset.workId || ''); return; }
      if (action === 'link'||action === 'unpin') {
        await this.changeReference(root,action,button.dataset.documentId);return;
      }
      if (action === 'link-chat') { await this.options.onLinkCurrentChat(); this.renderAll(); return; }
      if (action === 'task') { this.closeRecentTaskMenu(root); await this.enterTask(button.dataset.taskId || ''); return; }
      if (action === 'pin') {
        const chatId = this.options.currentChatId();
        if (!chatId) throw new Error('请先选择并连接一个对话');
        const workId=this.workId,connection=this.options.currentConnection?.(),documents=[...this.selectedDocuments];
        const pins = await this.options.store.getPins(chatId);
        if(this.disposed||!this.roots.has(root)||this.workId!==workId||this.options.currentChatId()!==chatId||this.options.currentConnection?.()!==connection)throw new Error('项目、对话或连接已变化，请重新固定资料');
        const next = [...pins, ...documents.filter(id => !pins.some(x => x.documentId === id)).map(documentId => ({ documentId, blockId: null, kind: 'document' as const }))];
        await this.options.store.setPins(chatId, next);
        if(this.disposed||!this.roots.has(root)||this.workId!==workId||this.options.currentChatId()!==chatId||this.options.currentConnection?.()!==connection)return;
        this.options.status('资料已固定到当前对话。每次发送前仍需勾选。');
        this.renderAll(); return;
      }
    } catch (error) { this.options.status(error instanceof Error ? error.message : String(error)); }
  }
  private onChange(event: Event): void {
    const target = event.target as HTMLInputElement;
    if (target.matches('[data-work-task]')) { if (this.taskIntegration && this.createDraft) this.createDraft.taskId = target.value; return; }
    if (target.matches('[data-context-mode]')) this.contextMode = target.value as ContextChoice['mode'];
    if (target.matches('[data-work-doc]')) { if (target.checked) this.selectedDocuments.add(target.value); else this.selectedDocuments.delete(target.value); }
    this.options.onContextChanged?.(this.contextChoice);
    this.renderAll();
  }
  private onInput(event: Event): void {
    const target = event.target as HTMLTextAreaElement;
    if (target.matches('[data-work-goal]') && this.createDraft) this.createDraft.goal = target.value;
  }
  private async renderAll(): Promise<void> {
    const sequence = ++this.renderSequence;
    const work = this.workId ? await this.options.service.readWork(this.workId).catch(() => null) : null;
    let workIds: string[] = [];
    try { workIds = await this.options.store.listWorks(); }
    catch (error) { this.resolveMessage = error instanceof Error ? error.message : String(error); }
    const docs = work ? [...new Set([work.id, ...(await this.options.host.listDescendantDocuments(work.id).catch(() => [])), ...(await this.options.service.listExternalDocuments(work.id).catch(() => []))])] : [];
    const titles = await Promise.all(docs.map(async id => [id, await this.options.host.getDocumentTitle(id).catch(() => id)] as const));
    const pins = this.options.currentChatId() ? await this.options.store.getPins(this.options.currentChatId()!).catch(() => []) : [];
    const resumables = this.homeOpen ? await Promise.all(workIds.map(async id => ({ id, title: await this.options.host.getDocumentTitle(id).catch(() => id), resume: await this.options.store.getResume(id) }))) : [];
    const choices = await Promise.all(this.choiceWorkIds.map(async id => ({ id, title: await this.options.host.getDocumentTitle(id).catch(() => id) })));
    const draft = this.createDraft;
    const draftTitle = draft ? await this.options.host.getDocumentTitle(draft.documentId).catch(() => draft.documentId) : '';
    const chat = this.options.currentChat?.() || null;
    if (sequence !== this.renderSequence) return;
    for (const root of this.roots) {
      const panel = root.querySelector<HTMLElement>('[data-work-panel]'); if (!panel) continue;
      const workTitle=root.querySelector<HTMLElement>('[data-work-title]');
      if(workTitle){
        workTitle.textContent=work?.title||selectProjectLabel;
        workTitle.title=work?.title||selectProjectLabel;
        const picker=workTitle.closest('button');
        picker?.toggleAttribute('data-has-work',!!work);
        picker?.setAttribute('aria-label',work?`当前项目 ${work.title}，切换项目`:selectProjectLabel);
        const open=panel.querySelector<HTMLDetailsElement>('[data-context-details]')?.open||false;
        const mode=this.contextMode==='document'?'当前文档全文':this.contextMode==='selection'?'当前选区':this.selectedDocuments.size||this.referenceCount?'不附当前文档':'仅对话';
        const needsDoc=this.contextMode!=='none';
        const documentTitle=needsDoc&&this.documentId?await this.options.host.getDocumentTitle(this.documentId).catch(()=>this.documentId):'';
        const description=needsDoc&&!documentTitle?'请先打开文档':mode;
        const titleSuffix=documentTitle?' · '+esc(documentTitle):'';
        if(sequence!==this.renderSequence)return;
        panel.innerHTML=`<details data-context-details ${open?'open':''}><summary>本轮资料：<span data-context-mode-label>${esc(description)}</span>${titleSuffix}${this.selectedDocuments.size?` · 已选 ${this.selectedDocuments.size} 篇`:''}<span data-context-references ${this.referenceCount?'':'hidden'}> · 引用 ${this.referenceCount} 项</span></summary>
          ${this.resolveMessage?`<small role="status">${esc(this.resolveMessage)}</small>`:''}
          ${choices.length?`<div class="sac-work-actions">${choices.map(choice=>`<button type="button" data-work-action="choose-owner" data-work-id="${esc(choice.id)}">${esc(choice.title)}</button>`).join('')}</div>`:''}
          <div class="sac-work-context">${(['document','selection','none'] as const).map(value=>`<label><input type="radio" data-context-mode name="work-context-${esc(root.id||'dock')}" value="${value}" ${this.contextMode===value?'checked':''}>${value==='document'?'当前文档全文':value==='selection'?'当前选区':'仅对话'}</label>`).join('')}</div>
          <small>本轮发送：${esc(needsDoc?description:'不附当前文档')}${titleSuffix}${this.selectedDocuments.size?'；文档：'+esc([...this.selectedDocuments].map(id=>titles.find(t=>t[0]===id)?.[1]||id).join('、')):''}。引用见下方。发送前会重新读取原文，最多 12 万字符。模型可接收的字数可能更少。</small>
          ${titles.map(([id,title])=>`<label><input type="checkbox" data-work-doc value="${esc(id)}" ${this.selectedDocuments.has(id)?'checked':''}>${esc(title)}</label>`).join('')}
          ${docs.length?'<button type="button" data-work-action="pin">固定到当前对话</button>':''}
          <details><summary>当前对话已固定的资料 (${pins.length}) · 不会自动发送</summary>${pins.map(x=>`<div>${esc(titles.find(t=>t[0]===x.documentId)?.[1]||x.documentId)} <button type="button" data-work-action="unpin" data-document-id="${esc(x.documentId)}">移除</button></div>`).join('')}<small>移除不会清除已发送的历史内容。</small></details></details>`;
        continue;
      }
      panel.innerHTML = `<div class="sac-work-bar"><button type="button" data-work-action="home">工作台首页</button><strong>当前项目</strong>${work ? `<button type="button" data-work-action="resume">继续上次工作</button>` : ''}</div>
        <div class="sac-work-current" aria-label="当前项目${this.taskIntegration?'、任务':''}与对话">
           <div class="sac-work-current-row" data-work-current><span class="sac-work-kind">项目</span><div><strong>${esc(work?.title || '未选择项目')}</strong><small>资料和目标保存在思源文档中</small></div></div>
          ${this.taskIntegration ? `<div class="sac-work-current-row" data-task-current><span class="sac-work-kind">任务 · 可选</span><div><strong title="${esc(this.currentTaskId || '')}">${esc(this.currentTaskId ? this.currentTaskTitle || '已关联任务（名称待核对）' : '未关联任务')}</strong><small>${esc(this.currentTaskId ? this.currentTaskIssue ? `任务状态暂不可核对：${this.currentTaskIssue}` : '即使没有任务，也能使用项目' : '可从最近未完成任务选择，也可以一直跳过')}</small></div></div>` : ''}
          <div class="sac-work-current-row" data-chat-current><span class="sac-work-kind">对话</span><div><strong>${esc(chat ? chat.linked ? chat.title : '尚未关联对话' : '未选择对话')}</strong><small>${esc(chat?.linked ? '对话已关联此项目，可在上方切换' : '在上方新建或关联已有对话')}</small></div></div>
        </div>
        <small>${esc(this.resolveMessage || (work ? `目标：${work.goal || '未填写'} · ${workStatusLabels[work.status]}` : '打开思源文档即可新建项目'))}</small>
        ${choices.length ? `<div class="sac-work-actions">${choices.map(x => `<button type="button" data-work-action="select" data-work-id="${esc(x.id)}">${esc(x.title)}</button>`).join('')}</div>` : ''}
        <div class="sac-work-actions">${draft ? '' : '<button type="button" data-work-action="create">用当前文档新建项目</button>'}${work && this.documentId !== work.id ? '<button type="button" data-work-action="link">关联当前文档</button>' : ''}${work ? '<button type="button" data-work-action="link-chat">将当前对话关联到此项目</button>' : ''}</div>
         ${draft ? `<div class="sac-work-create"><strong>新建项目</strong><small>当前文档：${esc(draftTitle)}。${this.taskIntegration?'目标和任务都可选。':'可填写项目目标。'}</small><label>目标（可选）<textarea data-work-goal ${draft.submitting ? 'disabled' : ''}>${esc(draft.goal)}</textarea></label>${this.taskIntegration ? `<label>关联任务（可选）<select data-work-task ${draft.submitting ? 'disabled' : ''}><option value="">不关联任务，稍后再选</option>${draft.suggestions.map(task => `<option value="${esc(task.id)}" ${draft.taskId === task.id ? 'selected' : ''}>${esc(task.title)}</option>`).join('')}</select></label><small>${draft.loading ? '正在读取最近未完成任务…' : draft.taskError ? `暂时无法读取最近任务：${esc(draft.taskError)}。可先新建项目，稍后关联任务。` : draft.suggestions.length ? '这里只列出最近未完成的任务。关联不会创建或修改任务。' : '暂无未完成任务，可稍后关联。'}</small>` : ''}<div class="sac-work-actions"><button type="button" data-work-action="confirm-create" ${draft.submitting ? 'disabled' : ''}>新建项目</button><button type="button" data-work-action="cancel-create" ${draft.submitting ? 'disabled' : ''}>取消</button></div></div>` : ''}
        <div class="sac-work-context"><span>本轮资料（模型可接收的字数未知）</span><label><input type="radio" data-context-mode name="work-context-${esc(root.id || 'dock')}" value="document" ${this.contextMode === 'document' ? 'checked' : ''}>当前文档全文</label><label><input type="radio" data-context-mode name="work-context-${esc(root.id || 'dock')}" value="selection" ${this.contextMode === 'selection' ? 'checked' : ''}>当前选区</label><label><input type="radio" data-context-mode name="work-context-${esc(root.id || 'dock')}" value="none" ${this.contextMode === 'none' ? 'checked' : ''}>仅对话</label></div>
        ${docs.length ? `<details><summary>项目资料（勾选本轮要发送的文档）</summary>${titles.map(([id, title]) => `<label><input type="checkbox" data-work-doc value="${esc(id)}" ${this.selectedDocuments.has(id) ? 'checked' : ''}>${esc(title)}</label>`).join('')}<button type="button" data-work-action="pin">固定到当前对话</button></details>` : ''}
        ${pins.length ? `<details><summary>当前对话已固定的资料 (${pins.length})</summary>${pins.map(x => `<div>${esc(titles.find(t => t[0] === x.documentId)?.[1] || x.documentId)} <button type="button" data-work-action="unpin" data-document-id="${esc(x.documentId)}">移除</button></div>`).join('')}</details>` : ''}
        ${this.homeOpen ? `<div class="sac-work-home"><strong>项目列表</strong><small>选择「查看」切换项目，选择「继续」返回上次阅读位置。</small>${resumables.sort((a,b) => (b.resume?.updatedAt || '').localeCompare(a.resume?.updatedAt || '')).map(x => `<div>${esc(x.title)} <button type="button" data-work-action="select" data-work-id="${esc(x.id)}">查看</button>${x.resume ? `<button type="button" data-work-action="resume" data-work-id="${esc(x.id)}">继续</button>` : ''}</div>`).join('') || '<small>暂无项目</small>'}${this.taskIntegration ? `<strong>最近未完成任务（可选）</strong><small>任务来自「任务笔记管理」。打开任务可能会切换到关联的项目或文档。</small>${this.recentTasks?.kind === 'found' ? this.recentTasks.value.map(task => `<div>${esc(task.title)} <button type="button" data-work-action="task" data-task-id="${esc(task.id)}">进入任务</button></div>`).join('') || '<small>暂无未完成任务</small>' : `<small>${esc(this.recentTasks?.reason || '任务接口未连接')}</small>`}<small>这里仅供查看。请在「任务笔记管理」中新建或修改任务。</small>` : ''}</div>` : ''}`;
    }
  }
}

export const WORK_CSS = `.sac-work{padding:8px 10px;border-bottom:1px solid var(--b3-border-color);max-height:38vh;overflow:auto;font-size:12px}.sac-work-bar,.sac-work-actions{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.sac-work-bar strong{flex:1;min-width:90px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sac-work-current{display:grid;gap:5px;margin-top:7px}.sac-work-current-row{display:grid;grid-template-columns:72px minmax(0,1fr);gap:6px;align-items:start;padding:5px 6px;border:1px solid var(--b3-border-color);border-radius:6px;background:var(--b3-theme-surface)}.sac-work-kind{color:var(--b3-theme-primary);font-weight:600}.sac-work-current-row strong{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sac-work-current-row small{margin:2px 0 0!important}.sac-work button{border:1px solid var(--b3-border-color);border-radius:5px;background:var(--b3-theme-background);color:var(--b3-theme-on-background);padding:3px 6px;cursor:pointer}.sac-work small{display:block;color:var(--b3-theme-on-surface);margin:5px 0}.sac-work-context,.sac-work details,.sac-work-home,.sac-work-create{margin-top:7px}.sac-work-context label,.sac-work details label{display:inline-flex;align-items:center;margin-right:8px;gap:3px}.sac-work details label,.sac-work-create label{display:flex}.sac-work-create{padding:7px;border:1px solid var(--b3-border-color);border-radius:6px}.sac-work-create label{flex-direction:column;gap:4px;margin-top:6px}.sac-work-create textarea,.sac-work-create select{width:100%;box-sizing:border-box;border:1px solid var(--b3-border-color);border-radius:5px;background:var(--b3-theme-background);color:var(--b3-theme-on-background);padding:5px;font:inherit}.sac-work-create textarea{min-height:56px;resize:vertical}.sac-work input{accent-color:var(--b3-theme-primary)}.sac-work-home>div{padding:3px 0}`;
