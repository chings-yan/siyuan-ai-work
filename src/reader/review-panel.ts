import {hermesConnectionLabel} from '../work/destinations.ts';
import {readerNoteId, type ReaderNotesHeading, type ReaderWorkspace} from './contracts.ts';
import {matchesShelfReview, reviewUsesNotes, sameReviewChoice, type ReviewPort, type ReviewRating, type ReviewRun, type ReviewSelection, type ShelfReview} from './review-types.ts';
import type {ReviewCard} from './review-cards.ts';
import type {StoragePort} from '../work/store.ts';
import {advanceStudy, continueStudy, currentCard, reconcileStudy, resumeStudy, roundEnd, startStudy, studyAnswerLimit, StudyJournal, type StudySession} from './study-session.ts';
import {usesBridgeReceipt,type WorkMapChoice} from './work-map-types.ts';
import {trapDialogKey} from '../work/dialog-focus.ts';
import type {OpenGenerationSettings} from './workspace.ts';
import {generationDestination, generationSource, generationTarget} from './generation-settings.ts';
import {resolveReadingModel, type ReadingModelResolution} from './generation-model.ts';
import {ReviewGenerationProgress} from './review-generation-progress.ts';

export interface ReaderReviewPanelOptions {
  rated?:(card:ReviewCard,known:boolean)=>void;
  host: HTMLElement;
  workId: string;
  workspace: ReaderWorkspace;
  noteTitle?: string;
  service: ReviewPort;
  resolveScope?: (isCurrent: () => boolean) => Promise<ReviewSelection>;
  beforeCapture: (includesNotes?: boolean) => Promise<void>;
  isCurrent: () => boolean;
  onClose: () => void;
  openSettings?: (source: HTMLElement) => void;
  openGenerationSettings?: OpenGenerationSettings;
  autoGenerate?:boolean;
  expectedOperationId?:string;
  savedReview?:ShelfReview;
  prepareMaterial?:()=>void;
  consentedModel?: WorkMapChoice | null;
  studyStorage?: StoragePort;
  locateEvidence?: (run: ReviewRun, index: number, passage: string, isCurrent: () => boolean) => Promise<void>;
  noteWrite?: {
    list: () => Promise<ReaderNotesHeading[]>;
    selected: () => string | null;
    save: (run: ReviewRun, index: number, headingId: string, text: string, isCurrent: () => boolean) => Promise<void>;
  };
}

const kindLabel = {recall: '要点回忆', explain: '理解解释', apply: '实际应用'};
const reason = (error: unknown) => error instanceof Error ? error.message : String(error);

export class ReaderReviewPanel {
  private readonly overlay: HTMLElement;
  private readonly dialog: HTMLElement;
  private readonly body: HTMLElement;
  private readonly status: HTMLElement;
  private readonly closeButton: HTMLButtonElement;
  private readonly generationSettingsButton?: HTMLButtonElement;
  private readonly scopeLabel: HTMLElement;
  private readonly destination: HTMLElement;
  private service: ReviewPort;
  private resolvedScope = false;
  private includesNotes = false;
  private disposed = false;
  private activeAction?: object;
  private agentPicker?: {replaces?: string};
  private autoStartRevision = 0;
  private run: ReviewRun | null = null;
  private study?: StudySession;
  private journal?: StudyJournal;
  private savedStudy?: StudySession;
  private saving?: {study: StudySession; promise: Promise<void>};
  private draftTimer?: ReturnType<typeof setTimeout>;
  private timer?: ReturnType<typeof setTimeout>;
  private automaticChecks = 0;
  private pendingCheckedByReader = false;
  private checksCompleted=0;
  private readonly generationProgress:ReviewGenerationProgress;

  constructor(private readonly options: ReaderReviewPanelOptions) {
    const doc = options.host.ownerDocument;
    this.service = options.service;
    this.overlay = doc.createElement('div');
    this.overlay.className = 'reader-overlay';
    this.dialog = this.element('section', 'panel');
    this.dialog.className = 'reader-dialog reader-review-dialog';
    this.dialog.setAttribute('role', 'dialog');
    this.dialog.setAttribute('aria-modal', 'true');
    this.dialog.setAttribute('aria-label', '阅读复习 · ' + options.workspace.sourceTitle);
    const header = doc.createElement('header'), heading = doc.createElement('div');
    const combined = options.savedReview ? !!options.savedReview.notesDocumentId : !!options.resolveScope;
    this.scopeLabel = this.element('span', 'label', combined ? this.combinedLabel() : '阅读复习 · 仅原文');
    this.scopeLabel.className = 'reader-eyebrow';
    const title = this.element('h2', 'title', options.workspace.sourceTitle);
    this.destination = this.element('p', 'destination');
    this.destination.hidden = true;
    heading.append(this.scopeLabel, title, this.destination);
    this.closeButton = this.element('button', 'close', '返回原文');
    this.closeButton.type = 'button';
    this.closeButton.className = 'reader-button';
    this.closeButton.onclick = () => this.close();
    const controls = this.element('div','header-actions');
    controls.append(this.closeButton);
    const openGenerationSettings = options.openGenerationSettings;
    if (openGenerationSettings) {
      const settings = this.generationSettingsButton = this.element('button','generation-settings','阅读模型');
      settings.type = 'button';
      settings.className = 'reader-button';
      settings.setAttribute('aria-haspopup','dialog');
      settings.onclick = () => {
        if (!this.current()) return;
        ++this.autoStartRevision;
        openGenerationSettings('review',settings);
      };
      controls.append(settings);
    }
    header.append(heading, controls);
    this.status = this.element('p', 'status');
    this.status.setAttribute('role', 'status');
    this.body = this.element('div', 'body');
    this.generationProgress=new ReviewGenerationProgress(doc);
    this.dialog.append(header, this.generationProgress.element, this.status, this.body);
    this.overlay.append(this.dialog);
    let composing = false;
    this.overlay.addEventListener('compositionstart', () => { composing = true; });
    this.overlay.addEventListener('compositionend', () => { composing = false; });
    this.overlay.addEventListener('keydown', event => {
      if (composing || event.isComposing || event.keyCode === 229) {
        if (event.key === 'Escape') event.stopPropagation();
        return;
      }
      const cancel = this.body.querySelector<HTMLButtonElement>('[data-reader-review-note-cancel]');
      if (event.key === 'Escape' && cancel) {
        event.preventDefault();
        event.stopPropagation();
        cancel.click();
        return;
      }
      trapDialogKey(event, this.dialog, false, () => this.close());
    });
    options.host.append(this.overlay);
    this.closeButton.focus();
    void this.action(() => this.load(options.autoGenerate===false?null:this.autoStartRevision));
  }

  private element<K extends keyof HTMLElementTagNameMap>(tag: K, field: string, text?: string): HTMLElementTagNameMap[K] {
    const node = this.options.host.ownerDocument.createElement(tag);
    node.setAttribute('data-reader-review-' + field, '');
    if (text !== undefined) node.textContent = text;
    return node;
  }

  private readonly current = () => !this.disposed && this.overlay.isConnected && this.options.isCurrent();
  private async action(job: () => Promise<void>) {
    if (!this.current() || this.activeAction) return;
    const action = this.activeAction = {};
    try {
      await job();
    } catch (error) {
      if (this.current() && this.activeAction === action) this.problem('无法打开本次复习。' + reason(error), '重新读取', () => this.load());
    } finally {
      if (this.activeAction === action) this.activeAction = undefined;
    }
  }

  private button(field: string, label: string, click: () => void, primary = false) {
    const button = this.element('button', field, label);
    button.type = 'button';
    button.className = primary ? 'reader-button reader-primary' : 'reader-button';
    button.onclick = () => {
      if (this.current() && !this.activeAction && this.body.contains(button) && !button.disabled) click();
    };
    return button;
  }

  private actions(...controls: HTMLElement[]) {
    const row = this.element('div', 'actions');
    row.append(...controls);
    return row;
  }

  private view(message: string, nodes: Element[] = [], focus = this.closeButton as HTMLElement) {
    const active = this.dialog.ownerDocument.activeElement;
    const moveFocus = this.dialog.contains(active) && active !== this.generationSettingsButton;
    clearTimeout(this.timer);
    this.generationProgress.hide();
    this.agentPicker = undefined;
    this.status.textContent = message;
    this.body.replaceChildren(...nodes);
    if (moveFocus) focus.focus();
  }

  private problem(message: string, label: string, retry: () => Promise<void>, settings = false) {
    const again = this.button('retry', label, () => void this.action(retry), true);
    const row = this.actions(again);
    if(this.options.prepareMaterial&&!this.options.savedReview)row.append(this.button('prepare','准备 / 分析原文',()=>this.options.prepareMaterial!()));
    if (settings) this.addSettings(row);
    if (!this.options.savedReview && this.run?.state === 'ready' && this.study) this.addReturnToRun(row);
    this.addRestore(row);
    this.view(message, [row], again);
  }

  private addReturnToRun(row: HTMLElement) {
    const original = this.run;
    if (!original) return;
    row.append(this.button('back',original.state === 'ready' ? '返回现有卡片' : '返回原记录',() => {
      this.showDestination(original.agent,true);
      void this.action(() => this.showRun(original));
    }));
  }

  private addSettings(row: HTMLElement) {
    const open = this.options.openSettings;
    if (!open || this.generationSettingsButton) return;
    const control = this.button('settings', hermesConnectionLabel, () => open(control));
    row.append(control);
  }

  private verify(run: ReviewRun, previous?: ReviewRun) {
    if (run.workId !== this.options.workId || run.sourceId !== this.options.workspace.sourceDocumentId ||
        reviewUsesNotes(run.reviewVersion ?? 1) !== this.includesNotes ||
        (this.includesNotes && (run.workspaceId !== this.options.workspace.workspaceId || run.notesDocumentId !== readerNoteId(this.options.workspace))) ||
        (previous && ((run.reviewVersion ?? 1) !== (previous.reviewVersion ?? 1) || run.operationId !== previous.operationId || run.workspaceId !== previous.workspaceId ||
          run.sourceDigest !== previous.sourceDigest || run.notesDigest !== previous.notesDigest || !sameReviewChoice(run.agent, previous.agent)))) {
      throw Error('复习记录与当前原文或原任务不符。');
    }
    if (run.state === 'ready' && (!run.cards.length || run.cards.length !== run.ratings.length)) {
      throw Error('卡片与复习进度不完整。');
    }
  }

  private combinedLabel() {
    return this.options.workspace.linkedNotesDocumentId && this.options.noteTitle
      ? '阅读复习 · 原文＋《' + this.options.noteTitle + '》'
      : '阅读复习 · 原文＋本篇阅读笔记';
  }

  private async load(autoStartRevision: number|null = null) {
    this.view('正在读取复习进度…');
    const {resolveScope, workId, workspace, savedReview} = this.options;
    // A shelf entry is an exact local deck. Every retry must revalidate that
    // deck, even if its journal was temporarily unreadable on the first open.
    if (savedReview) {
      if (!resolveScope || !this.options.studyStorage) throw Error('无法恢复这次复习，请从书架重新打开。');
      const scope = await resolveScope(this.current);
      if (!this.current()) return;
      const run = scope.saved;
      if (!run || !matchesShelfReview(savedReview,run) || run.workspaceId !== workspace.workspaceId ||
          (savedReview.notesDocumentId ?? savedReview.studyNotesDocumentId) !== readerNoteId(workspace))
        throw Error('原题卡已变化，请从书架重新打开。');
      this.service = scope.service;
      this.includesNotes = scope.includesNotes;
      this.verify(run,this.run ?? undefined);
      this.remember(run);
      await this.openStudy(run,'',true);
      return;
    }
    let saved: ReviewRun | null | undefined;
    if (resolveScope && !this.resolvedScope) {
      const scope = await resolveScope(this.current);
      if (!this.current()) return;
      this.service = scope.service;
      this.includesNotes = scope.includesNotes;
      saved = scope.saved;
      this.resolvedScope = true;
      this.scopeLabel.textContent = this.includesNotes ? this.combinedLabel() : '仅原文 · 暂无可用于出题的笔记正文';
      this.scopeLabel.title = '笔记取自本篇已写的段落、列表、引述和表格。自动章节、模板引导及含引用或嵌入的段落会跳过。';
    }
    if (saved === undefined) saved = await this.service.read(workId, workspace.sourceDocumentId);
    if (!this.current()) return;
    if (!this.run && this.options.expectedOperationId && this.options.expectedOperationId !== saved?.operationId)
      throw Error('原题卡已变化，请从“已有题卡”重新打开。');
    if (!saved) {
      this.run = null;
      await this.chooseAgent(undefined,autoStartRevision);
      return;
    }
    this.verify(saved);
    this.remember(saved);
    if (saved.state === 'pending') await this.inspect(saved, false);
    else await this.showRun(saved);
  }

  private remember(run: ReviewRun) {
    if (this.run?.operationId !== run.operationId) {
      if (this.journal) this.saveSoon();
      this.resetStudy();
      this.automaticChecks = 0;
      this.pendingCheckedByReader = false;
    }
    this.run = run;
    this.showDestination(run.agent, true);
  }

  private showDestination(agent?: WorkMapChoice, recorded = false) {
    if (this.generationSettingsButton) this.generationSettingsButton.textContent = agent ? '阅读模型' : '选择阅读模型';
    this.destination.hidden = !agent;
    this.destination.textContent = !agent ? '' : recorded ? '此次生成来源 · ' + generationTarget(agent) :
      generationDestination(agent, this.includesNotes ? '当前原文和本篇阅读笔记' : '当前原文');
  }

  generationPreferenceChanged() {
    if (!this.current()) return;
    ++this.autoStartRevision;
    const picker = this.agentPicker;
    if (!picker) return;
    // A catalog read can be superseded. Submitted generations and inspections retain their action.
    this.activeAction = undefined;
    void this.action(() => this.chooseAgent(picker.replaces, null));
  }

  private async chooseAgent(replaces?: string, autoStartRevision: number|null = this.autoStartRevision, confirmed?: WorkMapChoice) {
    this.showDestination(); this.view('正在核验阅读模型…');
    const picker = this.agentPicker = {replaces};
    const {workId,consentedModel} = this.options, service = this.service;
    const standalone = !this.generationSettingsButton && !service.agentPreference;
    const retry = () => this.chooseAgent(replaces,null);
    let resolution: ReadingModelResolution;
    try {
      resolution = await resolveReadingModel(service,workId,'题卡');
    } catch (error) {
      if (!this.current() || this.agentPicker !== picker) return;
      this.problem('无法核验阅读模型。' + reason(error),'刷新',retry,true);
      this.agentPicker = picker;
      return;
    }
    if (!this.current() || this.agentPicker !== picker) return;
    const {agents,agent,inherited,issue,unconfigured} = resolution;
    const legacySole = standalone && unconfigured && agents.length === 1 && agents[0].connectionId === 'hermes-a2a-local' ? agents[0] : null;
    const selected = agent ?? legacySole;
    if (selected && autoStartRevision === this.autoStartRevision) {
      // An explicit click names the displayed destination. Opening an old deck retains its original destination.
      const previous = replaces ? this.run?.agent : consentedModel;
      const knownTarget = previous === undefined || previous !== null && sameReviewChoice(selected,previous);
      const needsScopeConfirmation = (inherited || !!legacySole) && (this.includesNotes || generationSource(selected) === 'api');
      if (confirmed ? sameReviewChoice(selected,confirmed) : knownTarget && !needsScopeConfirmation) {
        await this.generate(selected,replaces);
        return;
      }
    }
    if (standalone && agents.length) {
      this.standaloneChoice(agents,selected,replaces,unconfigured ? '' : issue);
    } else if (selected) {
      this.showDestination(selected);
      const start = this.button('generate','生成复习卡片',() => void this.action(() =>
        this.chooseAgent(replaces,this.autoStartRevision,selected)),true);
      const row = this.actions(start);
      if (replaces) this.addReturnToRun(row);
      this.view('请核对接收模型和取材范围后生成。',[row],start);
    } else {
      this.problem(issue,'刷新',retry,true);
    }
    this.agentPicker = picker;
  }

  private standaloneChoice(agents: WorkMapChoice[], selected: WorkMapChoice|null, replaces: string|undefined, issue: string) {
    const label = this.element('label','agent-label','阅读模型'), select = this.element('select','agent');
    const blank = this.element('option','placeholder','请选择阅读模型');
    blank.value = '';
    select.append(blank);
    for (const choice of agents) {
      const option = this.options.host.ownerDocument.createElement('option');
      option.value = choice.identity;
      option.textContent = generationTarget(choice);
      select.append(option);
    }
    label.append(select);
    const chosen = () => agents.find(choice => choice.identity === select.value);
    const start = this.button('generate','生成复习卡片',() => {
      const model = chosen();
      if (model) void this.action(() => this.generate(model,replaces));
    },true);
    select.value = selected?.identity ?? '';
    const showSelection = () => {this.showDestination(chosen());start.disabled = !chosen();};
    select.onchange = showSelection; showSelection();
    this.view(issue,[label,this.actions(start)],select);
  }

  private async generate(agent: WorkMapChoice, replaces?: string) {
    const {workspace, workId} = this.options, service = this.service;
    this.showDestination(agent);
    this.view(generationTarget(agent) + (this.includesNotes ? ' 正在结合原文和你的笔记出题…' : ' 正在从原文提炼要点并出题…'));
    this.checksCompleted=0;this.generationProgress.begin();
    let result: ReviewRun;
    try {
      result = await service.generate(workId, workspace, agent, {
        beforeCapture: () => this.options.beforeCapture(this.includesNotes), isCurrent: this.current, ...(replaces ? {replaceOperationId: replaces} : {}),
        onProgress:phase=>{if(this.current())this.generationProgress.show(phase);},
      });
      if (!this.current()) return;
      this.verify(result);
      if (result.workspaceId !== workspace.workspaceId || !sameReviewChoice(result.agent, agent)) throw Error('返回的复习任务与所选项目或 Agent 不符。');
    } catch (error) {
      if (!this.current()) return;
      // A lost receipt can leave a durably reserved request. Read it before enabling any new submission.
      const saved = await service.read(workId, workspace.sourceDocumentId);
      if (!this.current()) return;
      const message = '生成结果尚未确认。' + reason(error);
      if (saved) {
        this.verify(saved);
        this.remember(saved);
        await this.showRun(saved, message);
      } else {
        this.problem(message, '重新检查并出题', () => this.load(), true);
      }
      return;
    }
    this.remember(result);
    await this.showRun(result);
  }

  private async showRun(run: ReviewRun, message = '') {
    if (run.state === 'ready') {
      await this.openStudy(run, message);
    } else if (run.state === 'rejected') {
      this.problem('这次未能生成可复习的卡片。' + (run.issue || '请重新出题。'), this.includesNotes ? '按当前原文和笔记重新出题' : '按当前原文重新出题', () => this.chooseAgent(run.operationId));
    } else {
      this.showPending(run, message);
    }
  }

  private async inspect(original: ReviewRun, manual: boolean) {
    const localReceipt = usesBridgeReceipt(original.agent);
    this.view(localReceipt ? '正在核对本机 Bridge 的原回执…' : '正在核对原任务…');
    this.generationProgress.show('inspect',this.checksCompleted);
    if (manual) this.pendingCheckedByReader = true;
    try {
      const result = await this.service.inspect(this.options.workId, original.sourceId, original.operationId, this.current);
      if (!this.current()) return;
      this.verify(result, original);
      this.checksCompleted++;
      this.remember(result);
      await this.showRun(result);
    } catch (error) {
      if (this.current()) this.showPending(original, localReceipt ?
        '未能核对原回执。' + reason(error) + '。请检查发起请求时的本机 Bridge 配对。' :
        '原任务的结果尚未确认。' + reason(error) + '。请检查发起任务时的 Bridge 配对和 Agent。');
    }
  }

  private showPending(run: ReviewRun, message: string) {
    const localReceipt = usesBridgeReceipt(run.agent),source = generationSource(run.agent) === 'api' ? 'API' : 'Hermes';
    const inspect = this.button('inspect', localReceipt ? '核对本机 Bridge 回执' : '核对原任务', () => void this.action(() => this.inspect(run, true)), true);
    const row = this.actions(inspect);
    if (message) this.addSettings(row);
    this.addRestore(row);
    if (this.pendingCheckedByReader) row.append(this.replaceButton(run));
    this.view(localReceipt ? source + ' 响应尚未确认，服务端可能已处理。可核对本机 Bridge 的原回执。重新出题会发送一次新请求。' + (message ? ' ' + message : '') :
      message || '卡片尚未就绪，正在等待原任务的结果。', [row], inspect);
    if (message || this.pendingCheckedByReader || this.automaticChecks >= 3) {this.generationProgress.show('pending',this.checksCompleted);return;}
    const delay = 3000 * 2 ** this.automaticChecks++;
    this.generationProgress.show('pending',this.checksCompleted,Date.now()+delay);
    this.timer = setTimeout(() => {
      if (this.current() && this.run?.operationId === run.operationId) void this.action(() => this.inspect(run, false));
    }, delay);
  }

  private replaceButton(run: ReviewRun) {
    const readyLabel = this.includesNotes ? '按当前原文和笔记重新出题' : (run.reviewVersion ?? 1) > 1 ? '按当前原文重新出题' : '提炼本文要点，重新出题';
    const button = this.button('regenerate', run.state === 'pending' ? '放弃等待，重新出题' : readyLabel, () => {
      const message = run.state === 'pending'
        ? (usesBridgeReceipt(run.agent) ? '原请求可能已被处理。放弃等待并重新出题，会将本次材料再次发送至所选模型。' : '原任务可能仍在运行。重新出题会替换本地任务记录并向 Agent 发送一次新请求。')
        : '新题卡通过核验后，会替换这组卡片和已保存的自评。';
      this.confirm(button, 'replace', message, '确认重新出题', () => this.chooseAgent(run.operationId));
    });
    return button;
  }

  private confirm(origin: HTMLElement, kind: 'replace' | 'restore', message: string, label: string, proceed: () => Promise<void>) {
    const previous = Array.from(this.body.children), previousStatus = this.status.textContent || '';
    const cancel = this.button('cancel-' + kind, '取消', () => {this.view(previousStatus, previous, origin);if(this.run?.state==='pending')this.generationProgress.show('pending',this.checksCompleted);});
    const confirm = this.button('confirm-' + kind, label, () => void this.action(proceed), true);
    this.view(message, [this.actions(cancel, confirm)], cancel);
  }

  private addRestore(row: HTMLElement) {
    const {workId} = this.options, service = this.service, original = this.run;
    if (!original?.canRestore || !service.restore) return;
    const restore = async () => {
      this.view('正在恢复上一组卡片…');
      const result = await service.restore!(workId, original.sourceId, original.operationId, this.current);
      if (!this.current()) return;
      this.verify(result);
      if (result.state !== 'ready') throw Error('上一组卡片尚未恢复。');
      this.remember(result);
      await this.openStudy(result);
    };
    const button = this.button('restore', '恢复上一组卡片', () => {
      if (original.state === 'pending') {
        const message=usesBridgeReceipt(original.agent) ? '服务端可能已处理本次请求。恢复上一组卡片和进度后，将停止核对本次回执。' :
          '新任务可能仍在运行。恢复上一组卡片和进度后，将停止核对本次新任务。';
        this.confirm(button, 'restore', message, '确认恢复', restore);
      } else {
        void this.action(restore);
      }
    });
    row.append(button);
  }

  private resetStudy() {
    clearTimeout(this.draftTimer);
    this.study = this.savedStudy = undefined;
    this.journal = undefined;
    this.saving = undefined;
    this.closeButton.textContent = '返回原文';
  }

  private async openStudy(run: ReviewRun, message = '', reread = false) {
    try {
      if (!this.study || reread && this.options.studyStorage) {
        const journal = this.options.studyStorage && new StudyJournal(this.options.studyStorage, this.options.workId,
          this.options.workspace, run, this.dialog.ownerDocument.defaultView?.navigator.locks);
        const stored = journal ? await journal.load() : null;
        if (!this.current()) return;
        const initial = startStudy(run, 'new');
        // An interrupted write may leave the last verified snapshot intact. Keep
        // the current editor text when a progress check reads that same snapshot.
        const keepDraft = this.study && this.study !== this.savedStudy &&
          (!stored || JSON.stringify(stored) === JSON.stringify(this.savedStudy));
        this.journal = journal;
        this.savedStudy = stored ?? initial;
        if (!keepDraft) this.study = this.savedStudy;
      }
      const reconciled = this.options.savedReview ? resumeStudy(this.study!,run) : reconcileStudy(this.study!,run);
      // A lost grade acknowledgement can advance the cursor. Keep that
      // read-only recovery in memory until the reader actually changes it.
      if (this.options.savedReview && this.study === this.savedStudy) this.savedStudy = reconciled;
      this.study = reconciled;
      if (this.journal && this.study !== this.savedStudy) {
        await this.flushStudy();
        if (!this.current()) return;
      }
      this.showReady(run, message);
    } catch (error) {
      if (!this.current()) return;
      const issue = '无法读取本轮复习草稿。' + reason(error);
      if (this.study) this.studyProblem(issue);
      else this.problem(issue, '重新读取进度', () => this.reloadStudy());
    }
  }

  private async reloadStudy() {
    clearTimeout(this.draftTimer);
    if (this.options.savedReview) return this.load();
    try {
      const run = await this.service.read(this.options.workId,this.options.workspace.sourceDocumentId);
      if (!this.current()) return;
      if (!run) throw Error('找不到原卡组，请返回原文重新打开。');
      this.verify(run, run.operationId === this.run?.operationId ? this.run : undefined);
      this.remember(run);
      if (run.state === 'ready') await this.openStudy(run,'',true);
      else if (run.state === 'pending') await this.inspect(run,false);
      else await this.showRun(run);
    } catch (error) {
      if (this.current()) this.studyProblem('无法重新读取复习进度。' + reason(error));
    }
  }

  private flushStudy(): Promise<void> {
    clearTimeout(this.draftTimer);
    const journal = this.journal, study = this.study;
    if (!journal || !study || study === this.savedStudy) return Promise.resolve();
    if (this.saving?.study === study) return this.saving.promise;
    const promise = journal.save(study).then(() => { if (journal === this.journal) this.savedStudy = study; });
    const saving = this.saving = {study, promise};
    const done = () => { if (this.saving === saving) this.saving = undefined; };
    void promise.then(done, done);
    return promise;
  }

  private saveSoon(typing = false) {
    clearTimeout(this.draftTimer);
    if (!this.journal) return;
    const journal = this.journal;
    const save = () => void this.flushStudy().catch(error => {
      if (this.current() && journal === this.journal) this.studyProblem('本轮复习草稿未保存。' + reason(error));
    });
    if (typing) this.draftTimer = setTimeout(save, 300);
    else save();
  }

  private studyProblem(message: string) {
    this.status.textContent = message;
    if (!this.body.querySelector('[data-reader-review-retry]')) this.body.append(this.actions(
      this.button('retry', '重新读取进度', () => void this.action(() => this.reloadStudy()))));
  }

  private onCard(run: ReviewRun, index: number) {
    return this.current() && this.run?.operationId === run.operationId && !!this.study && currentCard(this.study) === index;
  }

  private async useCurrentStudy(run: ReviewRun, index: number, effect: (current: () => boolean) => Promise<void>) {
    const current = () => this.onCard(run,index);
    const guarded = async () => { if (current()) await effect(current); };
    await this.flushStudy();
    if (this.journal) await this.journal.guard(guarded);
    else await guarded();
  }

  private draftInput(field: string, run: ReviewRun, index: number) {
    const input = this.element('textarea', field);
    input.rows = 2;
    input.autocomplete = 'off';
    input.maxLength = studyAnswerLimit;
    input.value = this.study!.draft;
    input.placeholder = '用自己的话写一句';
    const capture = () => {
      if (this.body.contains(input) && this.onCard(run, index) && this.study!.draft !== input.value) {
        this.study = {...this.study!, draft: input.value};
        this.saveSoon(true);
      }
    };
    input.oninput = capture;
    input.addEventListener('compositionend',capture);
    return input;
  }

  private showReady(run: ReviewRun, message = '', focusField = '') {
    const study = this.study;
    if (!study) return;
    const index = currentCard(study);
    if (index === undefined) { this.showResult(run, study, message); return; }
    const card = run.cards[index], choice = card.format === 'choice';
    const total = roundEnd(study) - study.start, position = study.position - study.start + 1;
    const round = study.mode === 'again' ? '待巩固' : study.mode === 'all' ? '复练' : '本轮';
    const progress = this.element('div', 'progress');
    progress.append(this.element('span','position',round + ' · 第 ' + position + ' / ' + total + ' 题 · ' +
      (choice ? '单选' : card.format === 'brief' ? '一句话回想' : kindLabel[card.kind])),
      this.element('span','estimate',total === 1 ? '约 1 分钟' : total === 2 ? '约 2 分钟' : '约 2–3 分钟'));
    const meter = this.element('progress', 'meter');
    meter.max = total;
    meter.value = position - 1;
    meter.setAttribute('aria-label', '本轮已复习的卡片');
    progress.append(meter);
    const question = this.element('h3', 'question', card.question);
    question.tabIndex = -1;
    const nodes: HTMLElement[] = [progress, question];
    let response: HTMLTextAreaElement | undefined;
    if (choice && !study.revealed) {
      const choices = this.element('div','choices');
      choices.setAttribute('role','group');
      choices.setAttribute('aria-label','选择一个答案');
      card.choices.forEach((text, selected) => choices.append(this.button('choice', text, () => {
        this.study = {...this.study!, choice: selected, revealed: true};
        this.showReady(run, '', 'choice-feedback');
        this.saveSoon();
      })));
      nodes.push(choices);
    } else if (!choice) {
      const writing = this.element('details', 'writing');
      writing.open = !!study.draft && !study.revealed;
      const summary = this.element('summary','response-label',study.revealed ? '对照我的回答' : '写一句回答（可选）');
      response = this.draftInput('response',run,index);
      response.setAttribute('aria-label','我的回答');
      response.readOnly = study.revealed;
      writing.append(summary,response);
      if (!study.revealed || study.draft) nodes.push(writing);
    }
    if (study.revealed) {
      if (choice) {
        const right = study.choice === card.correctIndex;
        const feedback = this.element('div','choice-feedback');
        const result = this.element('strong','judgement',right ? '答对了' : '再看一眼');
        result.dataset.result = right ? 'known' : 'again';
        feedback.tabIndex = -1;
        feedback.append(result);
        if (!right) feedback.append(this.element('p','picked','你的选择 · ' + card.choices[study.choice!]));
        const correct = this.element('p','correct-label','正确选项 · ');
        correct.append(this.element('strong','correct',card.choices[card.correctIndex]));
        feedback.append(correct);
        nodes.push(feedback);
      }
      nodes.push(this.answerDetails(card, run, index));
      const record = (rating: ReviewRating) => void this.action(() => this.rate(run, index, rating));
      const actions = choice
        ? this.actions(this.button('next', position === total ? '完成本轮' : '下一张',
          () => record(study.choice === card.correctIndex ? 'known' : 'again'), true))
        : this.actions(this.button('known','记住了',() => record('known'),true),
          this.button('again','还要练习',() => record('again')));
      nodes.push(actions);
    } else if (!choice) {
      nodes.push(this.actions(this.button('reveal','想好了，查看答案',() => {
        this.study = {...this.study!, draft: response!.value, revealed: true};
        this.showReady(run, '', 'answer');
        this.saveSoon();
      },true)));
    }
    const footer = this.element('footer', 'footer');
    if (study.revealed && this.options.noteWrite) {
      if (study.noted.includes(index)) footer.append(this.element('span','note-saved','本题回答已写入笔记'));
      else footer.append(this.button('write-note', '把我的回答写进笔记', () => {
        void this.openNote(run,index).catch(error => {
          if (this.onCard(run,index)) this.showReady(run,'无法打开笔记。' + reason(error));
        });
      }));
    }
    if (!this.options.savedReview) footer.append(this.replaceButton(run));
    if (footer.childElementCount) nodes.push(footer);
    this.closeButton.textContent = this.journal ? '稍后继续' : '返回原文';
    const focus = focusField && nodes.map(node => node.matches('[data-reader-review-' + focusField + ']') ? node :
      node.querySelector<HTMLElement>('[data-reader-review-' + focusField + ']')).find(Boolean);
    this.view(message, nodes, focus || question);
    if (!focusField) this.body.scrollTop = 0;
  }

  private answerDetails(card: ReviewCard, run: ReviewRun, index: number) {
    const details = this.element('div','details');
    const takeaway = (run.reviewVersion ?? 1) > 1 ? card.takeaway : undefined;
    const same = takeaway !== undefined && takeaway.trim() === card.answer.trim();
    const answer = this.element('p','answer',card.answer);
    answer.tabIndex = -1;
    details.append(this.element('h4','answer-label', card.format === 'choice' ? '为什么' : same ? '参考答案 · AI 提炼要点' : '参考答案'),answer);
    const evidence = this.element('details','evidence');
    const fromNotes = card.support?.passage.startsWith('N');
    evidence.append(this.element('summary','evidence-summary',fromNotes ? '查看原文和笔记依据' : '查看原文依据'));
    if (same) answer.dataset.readerReviewTakeaway = '';
    else if (takeaway) evidence.append(this.element('h4','takeaway-label','AI 提炼要点'),this.element('p','takeaway',takeaway));
    const locate = this.options.locateEvidence;
    const cite = (text: string, passage: string, quote: string, supporting: boolean) => {
      evidence.append(this.element('h4',supporting ? 'support-label' : 'quote-label',text + ' · ' + passage),
        this.element('blockquote',supporting ? 'support-quote' : 'quote',quote));
      if (locate) evidence.append(this.button('locate',passage.startsWith('N') ? '定位笔记' : '定位原文',() => void this.action(async () => {
        const current = () => this.onCard(run,index);
        try {
          await this.useCurrentStudy(run,index,active => locate(run,index,passage,active));
          if (current()) this.finishClose();
        } catch (error) {
          if (current()) this.status.textContent = '未能定位引句。' + reason(error);
        }
      })));
    };
    cite('原文依据',card.passage,card.quote,false);
    if (card.support) cite(fromNotes ? '阅读笔记' : '补充依据',card.support.passage,card.support.quote,true);
    details.append(evidence);
    return details;
  }

  private async rate(run: ReviewRun, index: number, rating: ReviewRating) {
    if (!this.onCard(run,index)) return;
    const before = this.study!.grading?.before;
    const expected = before === undefined ? run.ratings[index] : before;
    this.study = {...this.study!, grading: {before: expected, rating}};
    this.body.querySelector<HTMLElement>('[data-reader-review-answer]')?.focus();
    this.body.querySelectorAll<HTMLButtonElement>('button').forEach(button => { button.disabled = true; });
    this.status.textContent = '正在保存复习进度…';
    try {
      await this.flushStudy();
      if (!this.onCard(run,index)) return;
      const result = await this.service.rate(this.options.workId, run.sourceId, run.operationId, index, rating, this.current, expected);
      if (!this.onCard(run,index)) return;
      this.verify(result,run);
      if (result.state !== 'ready' || result.ratings[index] !== rating) throw Error('本题进度已变化，请重新读取。');
      this.remember(result);
      // Combined decks can contain notebook-only material. Keep those in the original note scope.
      if(!reviewUsesNotes(result.reviewVersion??1))this.options.rated?.(result.cards[index],rating==='known');
      this.study = reconcileStudy(advanceStudy(this.study!),result);
      await this.flushStudy();
      if (this.current()) this.showReady(result);
    } catch (error) {
      if (!this.current()) return;
      this.showReady(this.run!);
      this.studyProblem('复习进度未确认。' + reason(error));
    }
  }

  private showResult(run: ReviewRun, study: StudySession, message: string) {
    this.closeButton.textContent = '返回原文';
    const end = roundEnd(study), remaining = study.indices.length - end;
    const graded = study.indices.length ? study.indices.slice(study.start,end) : run.cards.map((_,i) => i);
    const known = graded.filter(i => run.ratings[i] === 'known').length;
    const difficult = graded.filter(i => run.ratings[i] === 'again').length;
    const result = this.element('div','result');
    const title = this.element('h3','result-title',study.indices.length ? '本轮复习完成' : '这组卡片已复习');
    title.tabIndex = -1;
    result.append(title,this.element('p','counts','已复习 ' + graded.length + ' 张 · 记住了 ' + known + ' 张 · 待巩固 ' + difficult + ' 张'));
    const actions = this.actions();
    const practise = (session: StudySession) => {
      this.study = reconcileStudy(session,run);
      this.showReady(run);
      this.saveSoon();
    };
    if (remaining) actions.append(this.button('continue','继续剩余 ' + remaining + ' 张',() => practise(continueStudy(study)),true));
    else {
      if (run.ratings.includes('again')) actions.append(this.button('revisit','再练待巩固的卡片',
        () => practise(startStudy(run,'again',study.noted)),true));
      actions.append(this.button('revisit-all','再练全部',() => practise(startStudy(run,'all',study.noted)),!run.ratings.includes('again')));
    }
    if (!this.options.savedReview) actions.append(this.replaceButton(run));
    this.view(message,[result,actions],title);
  }

  private async openNote(run: ReviewRun, index: number) {
    const writer = this.options.noteWrite!;
    const cancel = this.button('note-cancel','取消',() => this.showReady(run,'','write-note'));
    const editing = () => this.onCard(run,index) && this.body.contains(cancel);
    this.view('正在读取笔记章节…',[this.actions(cancel)],cancel);
    let headings: ReaderNotesHeading[];
    try { headings = await writer.list(); }
    catch (error) {
      if (editing()) this.view('无法读取目标笔记章节。' + reason(error),[this.actions(cancel)],cancel);
      return;
    }
    if (!editing()) return;
    if (!headings.length) {
      this.view('这份笔记暂时没有可写入的章节。',[this.actions(cancel)],cancel);
      return;
    }
    const target = this.options.noteTitle || '本篇阅读笔记';
    const destination = () => this.element('p','note-target','目标笔记 · ' + target);
    const label = this.element('label','note-heading-label','写入位置');
    const select = this.element('select','note-heading');
    if (headings.length > 1) select.append(this.element('option','note-placeholder','请选择章节'));
    if (select.options[0]) select.options[0].value = '';
    for (const heading of headings) {
      const option = this.element('option','note-option',heading.text);
      option.value = heading.id;
      select.append(option);
    }
    const selected = writer.selected();
    select.value = headings.find(heading => heading.id === selected)?.id ?? (headings.length === 1 ? headings[0].id : '');
    label.append(select);
    const own = this.element('label','note-text-label','我的回答');
    const input = this.draftInput('note-text',run,index);
    own.append(input);
    const title = this.element('h3','note-question',run.cards[index].question);
    const preview = this.button('note-preview','预览写入内容',() => {
      const heading = headings.find(candidate => candidate.id === select.value);
      if (!heading || !input.value.trim() || input.value.length > studyAnswerLimit) return;
      const text = input.value.trim();
      const confirm = this.button('note-confirm','确认写入笔记',() => void this.action(async () => {
        confirm.disabled = true;
        this.status.textContent = '正在写入笔记…';
        try {
          await this.useCurrentStudy(run,index,current => writer.save(run,index,heading.id,text,current));
        } catch (error) {
          if (this.onCard(run,index)) {
            confirm.disabled = false;
            this.status.textContent = '笔记写入尚未确认。' + reason(error);
          }
          return;
        }
        if (!this.onCard(run,index)) return;
        this.study = {...this.study!, noted:[...this.study!.noted,index]};
        this.showReady(run,'已写入《' + target + '》 · ' + heading.text);
        this.saveSoon();
      }),true);
      this.view('核对后写入笔记。',[destination(),this.element('p','note-section',heading.text),
        this.element('p','note-content',text),this.actions(confirm,this.button('note-edit','继续编辑',edit),cancel)],confirm);
    },true);
    const validate = () => { preview.disabled = !select.value || !input.value.trim() || input.value.length > studyAnswerLimit; };
    input.addEventListener('input',validate);
    input.addEventListener('compositionend',validate);
    select.onchange = validate;
    const edit = () => {
      validate();
      this.view('',[title,destination(),label,own,this.actions(preview,cancel)],input);
    };
    edit();
  }

  private close() {
    if (this.disposed) return;
    if (this.journal && this.savedStudy !== this.study) {
      const snapshot = this.study;
      void this.flushStudy().then(() => {
        if (!this.current()) return;
        if (this.study !== snapshot) this.close();
        else this.finishClose();
      }).catch(error => {
        if (!this.current()) return;
        this.studyProblem('本轮复习草稿尚未确认保存。' + reason(error));
        if (!this.body.querySelector('[data-reader-review-leave-unsaved]')) this.body.append(this.actions(
          this.button('leave-unsaved','仍然返回原文（草稿可能未保存）',() => {
            this.resetStudy();
            this.finishClose();
          })));
      });
      return;
    }
    this.finishClose();
  }

  private finishClose() {
    if (this.disposed) return;
    this.dispose();
    this.options.onClose();
  }

  dispose() {
    if (this.disposed) return;
    void this.flushStudy().catch(() => {});
    this.disposed = true;
    clearTimeout(this.timer);
    this.generationProgress.dispose();
    this.overlay.remove();
  }
}
