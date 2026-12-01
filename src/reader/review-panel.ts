import {readerNoteId, type ReaderWorkspace} from './contracts.ts';
import {sameReviewChoice, type ReviewPort, type ReviewRun, type ReviewSelection} from './review-types.ts';
import type {WorkMapChoice} from './work-map-types.ts';
import {trapDialogKey} from '../work/dialog-focus.ts';
import type {OpenGenerationSettings} from './workspace.ts';
import {generationDestination, generationSource, generationTarget} from './generation-settings.ts';

export interface ReaderReviewPanelOptions {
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
  private readonly openingAutoStartRevision = 0;
  private autoStartRevision = this.openingAutoStartRevision;
  private run: ReviewRun | null = null;
  private practice: {label: string; indices: number[]; position: number} | null = null;
  private timer?: ReturnType<typeof setTimeout>;
  private automaticChecks = 0;
  private pendingCheckedByReader = false;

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
    this.scopeLabel = this.element('span', 'label', options.resolveScope ? this.combinedLabel() : '阅读复习 · 仅原文');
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
      const settings = this.generationSettingsButton = this.element('button','generation-settings','题卡 AI 设置');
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
    this.dialog.append(header, this.status, this.body);
    this.overlay.append(this.dialog);
    this.overlay.addEventListener('keydown', event => {
      if (!event.isComposing) trapDialogKey(event, this.dialog, false, () => this.close());
    });
    options.host.append(this.overlay);
    this.closeButton.focus();
    void this.action(() => this.load());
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
    this.agentPicker = undefined;
    this.status.textContent = message;
    this.body.replaceChildren(...nodes);
    if (moveFocus) focus.focus();
  }

  private problem(message: string, label: string, retry: () => Promise<void>, settings = false) {
    const again = this.button('retry', label, () => void this.action(retry), true);
    const row = this.actions(again);
    if (settings) this.addSettings(row);
    if (this.run?.state === 'ready') row.append(this.button('back', '返回现有卡片', () => this.showReady(this.run!)));
    this.addRestore(row);
    this.view(message, [row], again);
  }

  private addSettings(row: HTMLElement) {
    const open = this.options.openSettings;
    if (!open) return;
    const control = this.button('settings', '打开 Hermes 连接设置', () => open(control));
    row.append(control);
  }

  private verify(run: ReviewRun, previous?: ReviewRun) {
    if (run.workId !== this.options.workId || run.sourceId !== this.options.workspace.sourceDocumentId ||
        (run.reviewVersion === 3) !== this.includesNotes ||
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

  private async load() {
    this.view('正在读取复习进度…');
    const {resolveScope, workId, workspace} = this.options;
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
    if (!saved) {
      this.run = null;
      // Retrying the history read keeps the original permission from “读完，开始复习”.
      await this.chooseAgent(undefined, this.openingAutoStartRevision);
      return;
    }
    this.verify(saved);
    this.remember(saved);
    if (saved.state === 'pending') await this.inspect(saved, false);
    else this.showRun(saved);
  }

  private remember(run: ReviewRun) {
    if (this.run?.operationId !== run.operationId) {
      this.practice = null;
      this.automaticChecks = 0;
      this.pendingCheckedByReader = false;
    }
    this.run = run;
    this.showDestination(run.agent, true);
  }

  private showDestination(agent?: WorkMapChoice, recorded = false) {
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

  private async chooseAgent(replaces?: string, autoStartRevision: number|null = this.autoStartRevision) {
    this.showDestination(); this.view('正在查找出题来源…');
    const picker = this.agentPicker = {replaces};
    const {workId} = this.options, service = this.service;
    let agents: WorkMapChoice[], preference: WorkMapChoice | null;
    let reviewSpecific = false;
    let preferenceIssue = '';
    try {
      [agents, preference] = await Promise.all([
        service.agents(workId), (service.agentPreference ? service.agentPreference(workId).then(saved => {
          reviewSpecific = !saved.inherited;
          return saved.agent;
        }) : service.preferredAgent?.(workId))?.catch(error => {
          preferenceIssue = '默认出题 Agent 暂无法核验，请从当前目录选择。' + reason(error);
          return null;
        }) ?? null,
      ]);
    } catch (error) {
      if (!this.current() || this.agentPicker !== picker) return;
      this.problem('无法读取复习 Agent。' + reason(error) + '。请检查配套 Bridge 的版本和配对。', '重试', () => this.chooseAgent(replaces,autoStartRevision), true);
      this.agentPicker = picker;
      return;
    }
    if (!this.current() || this.agentPicker !== picker) return;
    if (!agents.length) {
      this.problem('暂无可用的复习来源。请在题卡 AI 设置接入模型 API，或为配套 Bridge 配置 Hermes A2A Agent。', '重新查找来源', () => this.chooseAgent(replaces,autoStartRevision), true);
      this.agentPicker = picker;
      return;
    }
    const verified = preference && agents.find(agent => sameReviewChoice(agent, preference));
    if (preference && !verified) preferenceIssue = '之前的默认出题 Agent 已不在当前目录，请重新选择。';
    const sole = agents.length === 1 ? agents[0] : null;
    const selected = verified || (!preferenceIssue && sole?.connectionId !== 'reader-model-api' ? sole : null);
    const mayUseDefault = selected?.connectionId !== 'reader-model-api' || (verified && reviewSpecific);
    if (autoStartRevision === this.autoStartRevision && selected && mayUseDefault) {
      await this.generate(selected, replaces);
      return;
    }
    const label = this.element('label', 'agent-label', '出题来源');
    const select = this.element('select', 'agent');
    const blank = this.element('option', 'placeholder', '请选择 Hermes Agent 或模型 API');
    blank.value = '';
    select.append(blank);
    for (const choice of agents) {
      const option = this.options.host.ownerDocument.createElement('option');
      option.value = choice.identity;
      option.dataset.readerGenerationSource = generationSource(choice);
      option.textContent = generationTarget(choice);
      select.append(option);
    }
    label.append(select);
    const start = this.button('generate', '生成复习卡片', () => {
      const chosen = agents.find(choice => choice.identity === select.value);
      if (chosen) void this.action(() => this.generate(chosen, replaces));
    }, true);
    if (selected) select.value = selected.identity;
    const showSelection = () => {
      const choice = agents.find(candidate => candidate.identity === select.value);
      this.showDestination(choice); start.disabled = !choice;
    };
    select.onchange = showSelection; showSelection();
    this.view(preferenceIssue, [label, this.actions(start)], select);
    this.agentPicker = picker;
  }

  private async generate(agent: WorkMapChoice, replaces?: string) {
    const {workspace, workId} = this.options, service = this.service;
    this.showDestination(agent);
    this.view(generationTarget(agent) + (this.includesNotes ? ' 正在结合原文和你的笔记出题…' : ' 正在从原文提炼要点并出题…'));
    let result: ReviewRun;
    try {
      result = await service.generate(workId, workspace, agent, {
        beforeCapture: () => this.options.beforeCapture(this.includesNotes), isCurrent: this.current, ...(replaces ? {replaceOperationId: replaces} : {}),
      });
      if (!this.current()) return;
      this.verify(result);
      if (result.workspaceId !== workspace.workspaceId || !sameReviewChoice(result.agent, agent)) throw Error('返回的复习任务与所选工作区或 Agent 不符。');
    } catch (error) {
      if (!this.current()) return;
      // A lost receipt can leave a durably reserved request. Read it before enabling any new submission.
      const saved = await service.read(workId, workspace.sourceDocumentId);
      if (!this.current()) return;
      const message = '生成结果尚未确认。' + reason(error);
      if (saved) {
        this.verify(saved);
        this.remember(saved);
        this.showRun(saved, message);
      } else {
        this.problem(message, '重新检查并出题', () => this.load(), true);
      }
      return;
    }
    this.remember(result);
    this.showRun(result);
  }

  private showRun(run: ReviewRun, message = '') {
    if (run.state === 'ready') {
      this.showReady(run);
      this.status.textContent = message;
    } else if (run.state === 'rejected') {
      this.problem('这次未能生成可复习的卡片。' + (run.issue || '请重新出题。'), this.includesNotes ? '按当前原文和笔记重新出题' : '按当前原文重新出题', () => this.chooseAgent(run.operationId));
    } else {
      this.showPending(run, message);
    }
  }

  private async inspect(original: ReviewRun, manual: boolean) {
    const api = generationSource(original.agent) === 'api';
    this.view(api ? '正在核对本机 Bridge 的 API 原回执…' : '正在核对原任务…');
    if (manual) this.pendingCheckedByReader = true;
    try {
      const result = await this.service.inspect(this.options.workId, original.sourceId, original.operationId, this.current);
      if (!this.current()) return;
      this.verify(result, original);
      this.remember(result);
      this.showRun(result);
    } catch (error) {
      if (this.current()) this.showPending(original, '原任务的结果尚未确认。' + reason(error) + (api ? '。请检查发起时的本机 Bridge 配对。' : '。请检查发起任务时的 Bridge 配对和 Agent。'));
    }
  }

  private showPending(run: ReviewRun, message: string) {
    const api = generationSource(run.agent) === 'api';
    const inspect = this.button('inspect', api ? '核对本机 Bridge 回执' : '核对原任务', () => void this.action(() => this.inspect(run, true)), true);
    const row = this.actions(inspect);
    if (message) this.addSettings(row);
    this.addRestore(row);
    if (this.pendingCheckedByReader) row.append(this.replaceButton(run));
    this.view(api ? 'API 响应尚未确认，服务端可能已处理。仅能核对本机 Bridge 的原回执；重新出题会发送一次新请求。' + (message ? ' ' + message : '') :
      message || '卡片尚未就绪，正在等待原任务的结果。', [row], inspect);
    if (message || this.pendingCheckedByReader || this.automaticChecks >= 3) return;
    const delay = 3000 * 2 ** this.automaticChecks++;
    this.timer = setTimeout(() => {
      if (this.current() && this.run?.operationId === run.operationId) void this.action(() => this.inspect(run, false));
    }, delay);
  }

  private replaceButton(run: ReviewRun) {
    const readyLabel = this.includesNotes ? '按当前原文和笔记重新出题' : run.reviewVersion === 2 ? '按当前原文重新出题' : '提炼本文要点，重新出题';
    const button = this.button('regenerate', run.state === 'pending' ? '放弃等待，重新出题' : readyLabel, () => {
      const message = run.state === 'pending'
        ? (generationSource(run.agent) === 'api' ? '原 API 请求可能已被处理。放弃等待并重新出题，会将本次材料再次发送至所选生成来源。' : '原任务可能仍在运行。重新出题会替换本地任务记录并向 Agent 发送一次新请求。')
        : '新题卡通过核验后，会替换这组卡片和已保存的自评。';
      this.confirm(button, 'replace', message, '确认重新出题', () => this.chooseAgent(run.operationId));
    });
    return button;
  }

  private confirm(origin: HTMLElement, kind: 'replace' | 'restore', message: string, label: string, proceed: () => Promise<void>) {
    const previous = Array.from(this.body.children), previousStatus = this.status.textContent || '';
    const cancel = this.button('cancel-' + kind, '取消', () => this.view(previousStatus, previous, origin));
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
      this.showReady(result);
    };
    const button = this.button('restore', '恢复上一组卡片', () => {
      if (original.state === 'pending') {
        this.confirm(button, 'restore', '新任务可能仍在运行。恢复上一组卡片和进度后，将停止核对本次新任务。', '确认恢复', restore);
      } else {
        void this.action(restore);
      }
    });
    row.append(button);
  }

  private showReady(run: ReviewRun) {
    const practice = this.practice;
    const index = practice ? practice.indices[practice.position] : run.ratings.findIndex(rating => rating === null);
    if (index === undefined || index < 0) {
      this.practice = null;
      this.showResult(run);
      return;
    }
    const card = run.cards[index];
    const total = practice ? practice.indices.length : run.cards.length;
    const position = practice ? practice.position + 1 : index + 1;
    const progress = this.element('div', 'progress', (practice ? practice.label + ' · ' : '') + '第 ' + position + ' / ' + total + ' 张 · ' + kindLabel[card.kind]);
    const meter = this.element('progress', 'meter');
    meter.max = total;
    meter.value = practice ? practice.position : run.ratings.filter(rating => rating !== null).length;
    meter.setAttribute('aria-label', '本轮已复习的卡片');
    progress.append(meter);
    const question = this.element('h3', 'question', card.question);
    question.tabIndex = -1;
    const label = this.element('label', 'response-label', '我的回答（可选）');
    const response = this.element('textarea', 'response');
    response.rows = 2;
    response.autocomplete = 'off';
    response.spellcheck = false;
    response.placeholder = '试着用自己的话回答';
    label.append(response);
    const reveal = this.button('reveal', '查看答案', () => {
      response.readOnly = true;
      const answer = this.element('p', 'answer', card.answer);
      const details = this.element('div', 'details');
      answer.tabIndex = -1;
      const distilled = run.reviewVersion === 2 || run.reviewVersion === 3;
      const takeaway = distilled ? card.takeaway : undefined;
      const sameAnswer = takeaway !== undefined && takeaway.trim() === card.answer.trim();
      details.append(this.element('h4', 'answer-label', sameAnswer ? '参考答案 · AI 提炼要点' : '参考答案'), answer);
      if (sameAnswer) answer.dataset.readerReviewTakeaway = '';
      else if (takeaway) details.append(this.element('h4', 'takeaway-label', 'AI 提炼要点'), this.element('p', 'takeaway', takeaway));
      details.append(this.element('h4', 'quote-label', '原文依据 · ' + card.passage), this.element('blockquote', 'quote', card.quote));
      if (distilled && card.support) {
        const source = card.support.passage.startsWith('N') ? '阅读笔记' : '补充依据';
        details.append(this.element('h4', 'support-label', source + ' · ' + card.support.passage), this.element('blockquote', 'support-quote', card.support.quote));
      }
      const rate = (value: 'known' | 'again') => void this.action(() => this.rate(run, index, value));
      const known = this.button('known', '记住了', () => rate('known'), true);
      const again = this.button('again', '再练一次', () => rate('again'));
      row.replaceWith(details, this.actions(again, known));
      answer.focus();
    }, true);
    const row = this.actions(reveal);
    const footer = this.element('footer', 'footer');
    footer.append(this.replaceButton(run));
    this.view('', [progress, question, label, row, footer], question);
    this.body.scrollTop = 0;
  }

  private async rate(run: ReviewRun, index: number, rating: 'known' | 'again') {
    const controls = this.body.querySelectorAll<HTMLButtonElement>('button');
    if (Array.from(controls).some(button => button === this.dialog.ownerDocument.activeElement)) {
      this.body.querySelector<HTMLElement>('[data-reader-review-answer]')?.focus();
    }
    controls.forEach(button => { button.disabled = true; });
    this.status.textContent = '正在保存复习进度…';
    try {
      const result = await this.service.rate(this.options.workId, run.sourceId, run.operationId, index, rating, this.current, run.ratings[index]);
      if (!this.current()) return;
      this.verify(result, run);
      if (result.state !== 'ready' || !result.ratings[index]) throw Error('尚未读回本张卡片的复习进度。');
      if (this.practice) this.practice.position++;
      this.remember(result);
      this.showReady(result);
    } catch (error) {
      if (!this.current()) return;
      controls.forEach(button => { button.disabled = false; });
      this.status.textContent = '复习进度未确认。' + reason(error);
      if (!this.body.querySelector('[data-reader-review-retry]')) {
        this.body.append(this.actions(this.button('retry', '重新读取进度', () => void this.action(() => this.load()))));
      }
    }
  }

  private showResult(run: ReviewRun) {
    const difficult = run.ratings.flatMap((rating, i) => rating === 'again' ? [i] : []);
    const result = this.element('div', 'result');
    const title = this.element('h3', 'result-title', '本轮复习完成');
    title.tabIndex = -1;
    result.append(title, this.element('p', 'counts', '共 ' + run.cards.length + ' 张 · 记住了 ' + (run.cards.length - difficult.length) + ' 张 · 待巩固 ' + difficult.length + ' 张'));
    const actions = this.actions();
    const practise = (label: string, indices: number[]) => {
      this.practice = {label, indices, position: 0};
      this.showReady(run);
    };
    if (difficult.length) actions.append(this.button('revisit', '再练待巩固的卡片', () => practise('待巩固', difficult), true));
    actions.append(this.button('revisit-all', '再练全部', () => practise('复练', run.cards.map((_, i) => i)), !difficult.length));
    actions.append(this.replaceButton(run));
    this.view('', [result, actions], title);
  }

  private close() {
    if (this.disposed) return;
    this.dispose();
    this.options.onClose();
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.timer);
    this.overlay.remove();
  }
}
