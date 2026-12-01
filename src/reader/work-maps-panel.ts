import type {ReaderTreeNode, ReaderWorkspace} from './contracts.ts';
import {WorkMapEvidence, type MapLocation, type MapNodeLocation} from './work-map-evidence.ts';
export type {MapLocation,MapNodeLocation} from './work-map-evidence.ts';
import type {SavedWorkMap, WorkMapChoice, WorkMapDraft, WorkMapPort, WorkMapPreview, WorkMapSummary} from './work-map-types.ts';
import type {OpenGenerationSettings} from './workspace.ts';
import {generationDestination, generationSource, generationTarget} from './generation-settings.ts';

interface Options {
  element: HTMLElement;
  workId: string;
  workspace: ReaderWorkspace;
  service: WorkMapPort;
  openGenerationSettings?: OpenGenerationSettings;
  beforeCapture?: () => Promise<void>;
  isCurrentSource?: () => boolean;
  savedSelection: () => string | null;
  remember: (id: string) => void;
  refresh: () => void;
  draw: (map: WorkMapPreview | SavedWorkMap, preview: boolean, locate: MapNodeLocation, unreferenced: (node?: ReaderTreeNode) => void) => void;
  empty: (text: string) => void;
  locate: MapLocation;
}

type WorkMapListener = (workId: string, preference: boolean) => void;
const listeners = new WeakMap<WorkMapPort, Set<WorkMapListener>>();
const reason = (error: unknown) => error instanceof Error ? error.message : String(error);
function sameAgent(a: WorkMapChoice, b: WorkMapChoice) {
  return a.identity === b.identity && a.agentId === b.agentId && a.profile === b.profile &&
    a.connectionId === b.connectionId && a.installId === b.installId && a.name === b.name;
}
const toolsMarkup = [
  '<div class="reader-work-map-row"><label>生成来源<select class="reader-map-choice" data-reader-work-map-agent disabled><option value="">正在读取…</option></select></label>',
  '<button class="reader-button" data-reader-work-map-refresh title="重新读取生成来源、预览和已保存导图">刷新</button></div>',
  '<p data-reader-work-map-agent-status role="status" hidden></p>',
  '<p data-reader-work-map-scope></p>',
  '<p data-reader-work-map-destination hidden></p>',
  '<label class="reader-work-map-focus">阅读重点（可选）<input class="reader-map-choice" data-reader-work-map-focus type="text" maxlength="400" placeholder="结论在哪些条件下成立？" disabled></label>',
  '<div class="reader-work-map-actions"><button class="reader-button reader-primary" data-reader-map-generate disabled>生成 AI 导图</button>',
  '<button class="reader-button" type="button" aria-haspopup="dialog" data-reader-work-map-generation-settings hidden>导图 AI 设置</button>',
  '<button class="reader-button" data-reader-work-map-default hidden>设为导图默认</button></div>',
  '<p data-reader-work-map-default-status role="status" hidden></p>',
  '<p data-reader-work-map-draft-status role="status" hidden></p>',
  '<div class="reader-work-map-actions"><button class="reader-button" data-reader-work-map-inspect hidden>核对生成结果</button>',
  '<button class="reader-button reader-primary" data-reader-work-map-regenerate hidden>重新生成</button>',
  '<button class="reader-button" data-reader-work-map-preview hidden>查看待保存预览</button>',
  '<button class="reader-button reader-primary" data-reader-work-map-save hidden>保存到本 Work</button>',
  '<button class="reader-button" data-reader-work-map-discard hidden>放弃预览</button></div>',
  '<p data-reader-work-map-notice role="status" hidden></p>',
  '<p data-reader-work-map-list-status role="status" hidden></p>'
].join('');
/** The Bridge catalog, the local attempt and the Work archive can each be read independently. */
export class ReaderWorkMapsPanel {
  private readonly root: HTMLElement;
  private readonly evidence: WorkMapEvidence;
  private readonly savedSelect: HTMLSelectElement;
  private agents: WorkMapChoice[] = [];
  private agentIdentity = '';
  private agentChosen = false;
  private catalogReady = false;
  private catalogRevision = 0;
  private preferred: WorkMapChoice | null = null;
  private preferenceRevision = 0;
  private savingPreference = false;
  private refreshPreferenceAfterAction = false;
  private draft: WorkMapDraft | null = null;
  private draftReady = false;
  private rows: WorkMapSummary[] = [];
  private rowsReady = false;
  private prefersSaved = false;
  private savedId: string | null;
  private choiceRevision = 0;
  private inputRevision = 0;
  private displayKey: string | null = null;
  private displayRevision = 0;
  private readRevision = 0;
  private draftRevision = 0;
  private busy = false;
  private active = () => false;

  constructor(private readonly options: Options) {
    const {element} = options;
    this.root = element.querySelector<HTMLElement>('[data-reader-ai-generation]')!;
    this.root.className = 'reader-work-map-tools';
    this.root.dataset.readerWorkMapTools = '';
    this.root.innerHTML = toolsMarkup;
    const picker = element.querySelector<HTMLElement>('[data-reader-ai-map-picker]')!;
    element.insertBefore(this.root, picker);
    this.savedSelect = picker.querySelector('select')!;
    this.savedId = options.savedSelection();
    this.evidence = new WorkMapEvidence(picker);
    this.field('scope').textContent = '发送范围 · 当前原文《' + options.workspace.sourceTitle + '》全文';
    this.field<HTMLSelectElement>('agent').onchange = event => {
      this.agentIdentity = (event.currentTarget as HTMLSelectElement).value;
      this.agentChosen = true;
      ++this.inputRevision;
      this.buttons();
    };
    this.focusInput.oninput = () => {++this.inputRevision; this.buttons();};
    this.field<HTMLButtonElement>('refresh').onclick = () => {if (!this.busy && !this.savingPreference) options.refresh();};
    const openSettings = options.openGenerationSettings;
    if (openSettings) {
      const settings = this.field<HTMLButtonElement>('generation-settings');
      settings.hidden = false;
      settings.onclick = () => {
        if (this.active() && (options.isCurrentSource?.() ?? true)) openSettings('map',settings);
      };
    }
    if (options.service.preferredAgent && options.service.setPreferredAgent) {
      const button = this.field<HTMLButtonElement>('default');
      button.hidden = false;
      button.onclick = () => void this.setDefault();
    }
    this.generateButton.onclick = () => void this.action('generate');
    for (const action of ['regenerate','inspect','save','discard'] as const) {
      this.field<HTMLButtonElement>(action).onclick = () => void this.action(action);
    }
    this.field<HTMLButtonElement>('preview').onclick = () => {
      if (!this.active() || !this.draft?.preview) return;
      ++this.choiceRevision;
      this.prefersSaved = false;
      this.display();
    };
    const peers = listeners.get(options.service) ?? new Set<WorkMapListener>();
    peers.add(this.otherViewChanged);
    listeners.set(options.service, peers);
  }

  private field<T extends HTMLElement = HTMLElement>(name: string): T {
    return this.options.element.querySelector<T>('[data-reader-work-map-' + name + ']')!;
  }
  private get generateButton(): HTMLButtonElement {
    return this.root.querySelector<HTMLButtonElement>('[data-reader-map-generate]')!;
  }
  private get focusInput(): HTMLInputElement {
    return this.field<HTMLInputElement>('focus');
  }
  private say(name: string, text = '') {
    const field = this.field(name);
    field.textContent = text;
    field.hidden = !text;
  }
  private option(label: string, value: string) {
    const option = this.root.ownerDocument.createElement('option');
    option.value = value;
    option.textContent = label;
    return option;
  }
  private readonly otherViewChanged: WorkMapListener = (workId, preference) => {
    if (workId !== this.options.workId || !this.active()) return;
    if (preference) void this.readDefault(this.active);
    else this.readLocal();
  };
  private notifyOtherViews(preference = false) {
    for (const listener of listeners.get(this.options.service) ?? []) {
      if (listener !== this.otherViewChanged) listener(this.options.workId, preference);
    }
  }

  generationPreferenceChanged() {
    if (this.busy || this.savingPreference) {
      this.refreshPreferenceAfterAction = true;
      return;
    }
    this.refreshPreferenceAfterAction = false;
    this.agentChosen = false;
    this.agentIdentity = '';
    this.preferred = null;
    if (this.active()) {
      void this.readAgents(this.active);
      void this.readDefault(this.active);
    }
  }

  open(current: () => boolean) {
    this.active = current;
    this.options.element.classList.add('reader-show-work-maps');
    this.displayKey = null;
    this.say('notice');
    this.renderRows();
    this.readLocal();
    void this.readAgents(current);
    void this.readDefault(current);
  }
  hide() {
    this.active = () => false;
    ++this.displayRevision;
    this.evidence.hide();
    this.options.element.classList.remove('reader-show-work-maps');
  }
  dispose() {
    this.hide();
    listeners.get(this.options.service)?.delete(this.otherViewChanged);
  }
  private async readAgents(current: () => boolean) {
    const {service, workId} = this.options, select = this.field<HTMLSelectElement>('agent');
    const revision = ++this.catalogRevision;
    this.agents = [];
    this.catalogReady = false;
    select.replaceChildren(this.option('正在读取 Agent…', ''));
    this.say('agent-status');
    this.buttons();
    try {
      const agents = await service.agents(workId);
      if (!current() || revision !== this.catalogRevision) return;
      this.agents = agents;
      this.catalogReady = true;
      select.replaceChildren(this.option(agents.length ? '选择 Hermes Agent 或模型 API' : '暂无可用生成来源', ''),
        ...agents.map(agent => {
          const option = this.option(generationTarget(agent), agent.identity); option.dataset.readerGenerationSource = generationSource(agent); return option;
        }));
      if (!agents.some(agent => agent.identity === this.agentIdentity)) this.agentIdentity = '';
      select.value = this.agentIdentity;
      this.applyDefault();
      if (!agents.length) this.say('agent-status', '请在导图 AI 设置中接入模型 API，或在配套 Bridge 配置 Hermes A2A Agent，然后刷新。');
    } catch (error) {
      if (!current() || revision !== this.catalogRevision) return;
      this.agentIdentity = '';
      select.replaceChildren(this.option('Agent 目录暂不可用', ''));
      this.say('agent-status', '无法读取生成来源。' + reason(error) + '。请在导图 AI 设置中检查本机 Bridge 配对与来源配置，然后刷新。');
    }
    this.buttons();
  }

  private async readDefault(current: () => boolean) {
    const {service,workId} = this.options;
    if (!service.preferredAgent) return;
    const revision = ++this.preferenceRevision;
    this.preferred = null;
    if (!this.agentChosen) {
      this.agentIdentity = '';
      this.field<HTMLSelectElement>('agent').value = '';
    }
    this.say('default-status');
    this.buttons();
    try {
      const choice = await service.preferredAgent(workId);
      if (!current() || revision !== this.preferenceRevision) return;
      this.preferred = choice;
      this.applyDefault();
    } catch (error) {
      if (!current() || revision !== this.preferenceRevision) return;
      this.say('default-status', '默认 Agent 暂无法读取：' + reason(error) + '。可在目录中选择生成 Agent。');
    }
    this.buttons();
  }
  private applyDefault() {
    const preferred = this.preferred;
    if (!preferred || !this.catalogReady) return;
    const available = this.agents.find(a => sameAgent(a, preferred));
    if (!this.agentChosen) {
      this.agentIdentity = available?.identity ?? '';
      this.field<HTMLSelectElement>('agent').value = this.agentIdentity;
    }
    this.say('default-status', available ? '本 Work 的导图默认来源 · ' + generationTarget(available) :
      '之前的导图默认来源“' + generationTarget(preferred) + '”已不在当前目录，请重新选择。');
  }
  private async setDefault() {
    const {service,workId} = this.options, active = this.active;
    const choice = this.agents.find(a => a.identity === this.agentIdentity);
    if (!active() || this.busy || this.savingPreference || !choice || !service.setPreferredAgent) return;
    ++this.preferenceRevision;
    this.savingPreference = true;
    this.buttons();
    try {
      await service.setPreferredAgent(workId,choice);
      if (!active()) return;
      this.preferred = choice;
      this.applyDefault();
    } catch (error) {
      if (active()) this.say('default-status', '默认 Agent 未确认：' + reason(error) + '。请刷新后核对。');
    } finally {
      this.savingPreference = false;
      if (this.refreshPreferenceAfterAction) this.generationPreferenceChanged();
      if (this.active()) {
        if (!active()) void this.readDefault(this.active);
        this.buttons();
      }
      this.notifyOtherViews(true);
    }
  }

  private readLocal() {
    const active = this.active, revision = ++this.readRevision;
    const draftRevision = ++this.draftRevision;
    const current = () => active() && revision === this.readRevision;
    this.draftReady = false;
    this.buttons();
    void this.readDraft(() => current() && draftRevision === this.draftRevision);
    void this.readRows(current);
  }
  private async readDraft(current: () => boolean) {
    try {
      const draft = await this.options.service.current(this.options.workId);
      if (!current()) return;
      if (draft && draft.workId !== this.options.workId) throw Error('草稿归属与当前 Work 不符');
      this.acceptDraft(draft);
      this.display();
    } catch (error) {
      if (!current()) return;
      this.draftReady = false;
      this.buttons();
      this.say('draft-status', '无法读取本 Work 的待保存预览：' + reason(error) + '。请刷新后核对。');
    }
  }
  private sameOrigin(draft:WorkMapDraft) {
    const {workspace} = this.options;
    return draft.workspaceId === workspace.workspaceId && draft.sourceDocumentId === workspace.sourceDocumentId;
  }
  private acceptDraft(draft:WorkMapDraft|null) {
    ++this.draftRevision;
    if (draft && this.sameOrigin(draft) && this.draft?.operationId !== draft.operationId && draft.focus !== undefined) {
      this.focusInput.value = draft.focus;
    }
    this.draft = draft;
    this.draftReady = true;
  }
  private async readRows(current: () => boolean, justSaved?: SavedWorkMap) {
    try {
      const rows = await this.options.service.list(this.options.workId);
      if (!current()) return;
      this.rows = justSaved && !rows.some(row => row.mapDocumentId === justSaved.mapDocumentId) ? [justSaved,...rows] : rows;
      this.rowsReady = true;
      this.say('list-status');
      this.renderRows();
      this.display();
    } catch (error) {
      if (!current()) return;
      this.say('list-status', '无法读取本 Work 的已保存导图：' + reason(error) + '。请点击“刷新”重试。');
      if (!this.rowsReady && !this.draft?.preview) this.options.empty('已保存导图列表暂时无法读取。');
    }
  }
  private renderRows() {
    this.savedSelect.replaceChildren(this.option(this.rows.length ? '选择本 Work 的已保存导图' : this.rowsReady ? '本 Work 暂无已保存图' : '正在读取已保存导图…', ''),
      ...this.rows.map(row => this.option(row.title + ' · ' + row.sourceTitle, row.mapDocumentId)));
    this.savedSelect.disabled = !this.rows.length;
  }
  selectSaved(id: string) {
    if (!this.active()) return;
    ++this.choiceRevision;
    this.prefersSaved = !!id;
    if (id && this.rows.some(row => row.mapDocumentId === id)) {
      this.savedId = id;
      this.options.remember(id);
    }
    this.display();
  }

  /** A draft and an archive entry can both exist. Saving always targets the visible preview. */
  private display(saved?: SavedWorkMap) {
    if (!this.active()) return;
    const row = this.rows.find(item => item.mapDocumentId === this.savedId) ?? this.rows[0];
    const preview = this.draft?.state === 'preview' ? this.draft.preview : undefined;
    const showPreview = !!preview && (!this.prefersSaved || !row);
    this.savedSelect.value = showPreview ? '' : row?.mapDocumentId ?? '';
    this.buttons(showPreview);
    const key = showPreview ? 'preview/' + preview.operationId : row ? 'saved/' + row.mapDocumentId : '';
    if (key && key === this.displayKey) return;
    this.displayKey = key;
    const revision = ++this.displayRevision;
    this.evidence.hide();
    if (showPreview) {
      this.draw(preview, true);
    } else if (row) {
      if (saved?.mapDocumentId === row.mapDocumentId) this.draw(saved, false);
      else {
        this.options.empty('正在读取《' + row.title + '》…');
        const active = this.active;
        void this.openSaved(row, () => active() && this.displayRevision === revision);
      }
    } else {
      this.options.empty(this.draft?.state === 'pending' ? (generationSource(this.draft.agent) === 'api' ? '等待核对本机 Bridge 的 API 回执。' : '等待核对 Hermes 的生成结果。') :
        this.draft?.state === 'rejected' ? '此次生成未产生可保存的导图。' :
        this.rowsReady ? '本 Work 暂无已保存的 AI 导图。' : '正在读取本 Work 的导图…');
    }
  }
  private async openSaved(row: WorkMapSummary, current: () => boolean) {
    try {
      const map = await this.options.service.load(this.options.workId, row.mapDocumentId);
      if (!current()) return;
      if (map.workId !== this.options.workId || map.mapDocumentId !== row.mapDocumentId ||
          map.sourceDocumentId !== row.sourceDocumentId || map.workspaceId !== row.workspaceId || map.kind !== 'ai') {
        throw Error('导图归属与所选成果不符');
      }
      this.draw(map, false);
    } catch (error) {
      if (current()) this.options.empty('无法打开这张导图：' + reason(error) + '。请刷新或选择其他成果。');
    }
  }
  private draw(map: WorkMapPreview | SavedWorkMap, preview: boolean) {
    const name = preview ? this.draft?.agent.name : this.agents.find(a => a.identity === map.agentIdentity)?.name;
    const {select,unreferenced} = this.evidence.show(map,this.options.workspace.sourceDocumentId,this.options.locate,name);
    this.options.draw(map,preview,select,unreferenced);
  }

  private buttons(showPreview = this.draft?.state === 'preview' && !!this.draft.preview && (!this.prefersSaved || !this.rows.length)) {
    const draft = this.draft, pending = draft?.state === 'pending', rejected = draft?.state === 'rejected';
    const preview = draft?.state === 'preview' && !!draft.preview, savePending = !!draft?.savePending;
    const canReplace = rejected && this.sameOrigin(draft);
    const busy = this.busy || this.savingPreference, unlocked = this.draftReady && !busy;
    const selected = this.agents.find(a => a.identity === this.agentIdentity);
    this.say('destination', draft && !canReplace ? '此次生成来源 · ' + generationTarget(draft.agent) :
      selected ? generationDestination(selected, '当前原文全文和填写的阅读重点') : '');
    const lockedInputs = busy || (!!draft && !canReplace);
    this.field<HTMLSelectElement>('agent').disabled = lockedInputs || !this.agents.length;
    this.focusInput.disabled = lockedInputs || !this.draftReady;
    const canGenerate = unlocked && !!selected && this.focusInput.value.length <= this.focusInput.maxLength;
    this.generateButton.hidden = !!rejected;
    this.generateButton.disabled = !canGenerate || !!draft;
    const regenerate = this.field<HTMLButtonElement>('regenerate');
    regenerate.hidden = !canReplace;
    regenerate.disabled = !canReplace || !canGenerate;
    this.field<HTMLButtonElement>('refresh').disabled = busy;
    const defaultButton = this.field<HTMLButtonElement>('default');
    const isDefault = !!selected && !!this.preferred && sameAgent(selected,this.preferred);
    defaultButton.disabled = busy || !selected || isDefault;
    defaultButton.textContent = isDefault ? '已设为导图默认' : '设为导图默认';
    const inspect = this.field<HTMLButtonElement>('inspect'), save = this.field<HTMLButtonElement>('save');
    const apiPending = !!pending && generationSource(draft.agent) === 'api';
    inspect.textContent = apiPending ? '核对本机 Bridge 回执' : '核对生成结果';
    const discard = this.field<HTMLButtonElement>('discard'), open = this.field<HTMLButtonElement>('preview');
    inspect.hidden = !pending; save.hidden = !showPreview; open.hidden = !preview || showPreview;
    discard.hidden = !rejected && !pending && !showPreview;
    save.textContent = savePending ? '继续保存 / 核对保存' : '保存到本 Work';
    discard.textContent = rejected ? '放弃此次结果' : pending ? '放弃本地请求' : savePending ? '核对并尝试放弃预览' : '放弃预览';
    for (const button of [inspect, save, discard]) button.disabled = !unlocked;
    if (this.draftReady) {
      const label = draft ? '《' + draft.sourceTitle + '》 · ' + generationTarget(draft.agent) : '';
      const retryHelp = canReplace ? '可调整阅读重点，选择 Agent 后重新生成。' : '要重新生成，请通过“选择资料”打开这篇原文。';
      this.say('draft-status', apiPending ? label + ' 的响应尚未确认。服务端可能已处理，仅能核对本机 Bridge 的原回执。放弃本地请求后可以重新生成，每次新生成都会重新发送原文。' :
        pending ? label + ' 的上次生成结果待核对。放弃仅清除此 Work 的本地请求，Hermes 仍可能完成原任务。' :
        rejected ? label + ' 的生成结果未通过核验。' + (draft.issue ? draft.issue + ' ' : '') + retryHelp :
        savePending ? label + ' 上次保存待核对。继续保存会核对同一份成果。只有确认尚未开始原生写入，才能放弃预览。' :
        preview ? label + ' 的预览尚未保存。' : '');
    }
  }
  private async action(kind: 'generate' | 'regenerate' | 'inspect' | 'save' | 'discard') {
    const {service, workId, workspace} = this.options, active = this.active, draft = this.draft;
    const agent = this.agents.find(a => a.identity === this.agentIdentity);
    if (!active() || this.busy || this.savingPreference || !this.draftReady) return;
    if (kind === 'generate' ? !!draft : !draft) return;
    const generating = kind === 'generate' || kind === 'regenerate';
    const focus = this.focusInput.value.trim(), revision = this.inputRevision;
    const inputsCurrent = () => active() && this.inputRevision === revision && this.agentIdentity === agent?.identity &&
      this.focusInput.value.trim() === focus && (this.options.isCurrentSource?.() ?? true);
    if (generating && (!agent || this.focusInput.value.length > this.focusInput.maxLength || !inputsCurrent())) return;
    if (kind === 'regenerate' && (draft?.state !== 'rejected' || !this.sameOrigin(draft))) return;
    if (kind === 'inspect' && draft?.state !== 'pending') return;
    if (kind === 'save' && (!draft?.preview || this.field('save').hidden)) return;
    const choice = this.choiceRevision;
    const progress = {generate: '正在生成导图…', regenerate: '正在重新生成导图…', inspect: draft && generationSource(draft.agent) === 'api' ? '正在核对本机 Bridge 的原回执…' : '正在核对原任务…', save: '正在保存并读回…', discard: draft?.savePending ? '正在核对原生保存状态…' : '正在放弃本地草稿…'};
    this.busy = true;
    this.buttons();
    this.say('notice', progress[kind]);
    try {
      if (generating || kind === 'inspect') {
        const result = kind === 'inspect' ? await service.inspect(workId) :
          await service.generate(workId, workspace, agent!, {focus, beforeCapture:this.options.beforeCapture, isCurrent:inputsCurrent,
            ...(kind === 'regenerate' ? {replaceRejectedOperationId:draft!.operationId} : {})});
        if (!active()) return;
        if (generating && !inputsCurrent()) {
          ++this.draftRevision;
          this.draftReady = false;
          this.say('notice', '原文、Agent 或阅读重点已变化。请刷新核对本 Work 的生成结果。');
          return;
        }
        if (result.workId !== workId || (kind === 'inspect' && result.operationId !== draft!.operationId) ||
            (generating && (!this.sameOrigin(result) || !sameAgent(result.agent,agent!)))) throw Error('生成结果归属不符');
        this.acceptDraft(result);
        if (choice === this.choiceRevision && result.preview) this.prefersSaved = false;
        this.say('notice');
        this.display();
      } else if (kind === 'save') {
        const map = await service.save(workId, draft!.operationId);
        if (!active()) return;
        if (map.workId !== workId || map.operationId !== draft!.operationId) throw Error('保存结果与预览不符');
        this.acceptDraft(null);
        this.rows = [map, ...this.rows.filter(row => row.mapDocumentId !== map.mapDocumentId)];
        this.rowsReady = true;
        this.renderRows();
        if (choice === this.choiceRevision) {
          this.savedId = map.mapDocumentId; this.prefersSaved = true;
          this.options.remember(map.mapDocumentId);
        }
        this.say('notice', '已保存到本 Work。');
        this.display(map);
        const revision = ++this.readRevision;
        void this.readRows(() => active() && revision === this.readRevision, map);
      } else {
        await service.discard(workId, draft!.operationId);
        if (!active()) return;
        this.acceptDraft(null);
        this.say('notice', draft!.state === 'rejected' ? '已放弃此次结果。' : draft!.state === 'pending' ? '已放弃本地请求。' : '已放弃预览。');
        this.display();
      }
    } catch (error) {
      if (active()) {
        this.say('notice', reason(error));
        this.readLocal();
      }
    } finally {
      this.busy = false;
      if (this.refreshPreferenceAfterAction) this.generationPreferenceChanged();
      if (this.active()) {
        if (!active()) this.readLocal();
        this.buttons();
      }
      this.notifyOtherViews();
    }
  }
}
