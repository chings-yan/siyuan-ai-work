import { markPluginRoot } from '../plugin-identity.ts';
import type { ReaderApiSettings, ReaderApiSettingsInput } from '../bridge.ts';
import { trapDialogKey } from '../work/dialog-focus.ts';
import { sameReviewChoice } from './review-types.ts';
import type { WorkMapChoice } from './work-map-types.ts';

export type GenerationPurpose = 'map' | 'review';
export interface GenerationAgentSettingsPort {
  agents(workId: string): Promise<WorkMapChoice[]>;
  preferredAgent?(workId: string): Promise<WorkMapChoice | null>;
  agentPreference?(workId: string): Promise<{agent: WorkMapChoice | null; inherited: boolean}>;
  setPreferredAgent?(workId: string, agent: WorkMapChoice, isCurrent?: () => boolean): Promise<void>;
}
export interface ReaderGenerationSettingsOptions {
  source: HTMLElement;
  host?: HTMLElement;
  pluginName?: string;
  workId?: string;
  workTitle?: string;
  initialPurpose?: GenerationPurpose;
  listWorks(): Promise<readonly {id: string; title: string; unavailable?: boolean}[]>;
  workMaps?: GenerationAgentSettingsPort;
  reviews?: GenerationAgentSettingsPort;
  modelApi?: {
    read(): Promise<ReaderApiSettings>;
    save(input: ReaderApiSettingsInput): Promise<ReaderApiSettings>;
  };
  onModelApiSaved?(): void;
  openConnectionSettings?(source: HTMLElement, onReturn: () => void): void;
  onChange?(workId: string, purpose: GenerationPurpose, reason: 'refresh' | 'save'): void;
  onClose?(): void;
}
interface AgentRow {
  workId: string; purpose: GenerationPurpose; service?: GenerationAgentSettingsPort;
  section: HTMLElement; title: HTMLElement; select: HTMLSelectElement; save: HTMLButtonElement;
  current: HTMLElement; status: HTMLElement; destination: HTMLElement;
  agents: WorkMapChoice[]; saved: WorkMapChoice | null; inherited: boolean; draft: WorkMapChoice | null;
  request: number; ready: boolean; needsChoice: boolean;
}
const uses = {
  map: {title: 'AI 导图', scope: '取材于当前原文，可填写阅读重点。', rules: '根据原文组织概念和层次，为关键节点保留可以回查的段落引文。'},
  review: {title: '复习题卡', scope: '可选原文与本篇阅读笔记。有笔记正文时结合两者出题，空白模板使用原文。也可选择仅原文。', rules: '提炼值得记住的要点，生成闭卷问题和参考答案。原文依据与笔记依据分别标出。'},
};
const purposes = ['map', 'review'] as const;
const reason = (error: unknown) => error instanceof Error ? error.message : String(error);
export function generationSource(agent: WorkMapChoice): 'api' | 'hermes' {
  return agent.connectionId === 'reader-model-api' ? 'api' : 'hermes';
}
export function generationTarget(agent: WorkMapChoice): string {
  return generationSource(agent) === 'api' ? `${agent.name} · 模型 ${agent.profile}` :
    `Hermes · ${agent.name} · ${agent.profile} · ${agent.agentId}`;
}
export function generationDestination(agent: WorkMapChoice, material: string): string {
  return `生成时将${material}发送至 ${generationTarget(agent)}。`;
}

interface ApiProposal { baseUrl: string; model: string; keyAction: 'replace' | 'keep' | 'none'; }
const keyActions = {replace: '使用新输入的密钥', keep: '沿用当前地址的密钥', none: '本机 API 使用无密钥连接'};
const apiFields = `
  <h3>接入模型 API</h3><p>本机 Bridge 的所有工作区共用此配置。保存后，可将此 API 设为某项用途的默认来源，也可在生成时单次选择。</p>
  <p data-reader-model-api-summary></p>
  <div class="reader-generation-api-actions"><button type="button" data-reader-model-api-edit disabled>编辑 API 配置</button>
    <button type="button" data-reader-model-api-reload>重新读取配置</button></div>
  <div data-reader-model-api-form hidden>
    <label>OpenAI 兼容 Base URL<input type="url" data-reader-model-api-url placeholder="https://api.example.com/v1" autocomplete="off" spellcheck="false"></label>
    <p>填写服务的基础地址，保留服务要求的 /v1 等路径。云服务使用 HTTPS，本机可使用 http://127.0.0.1:11434/v1。</p>
    <label>模型名<input type="text" data-reader-model-api-model autocomplete="off" spellcheck="false" placeholder="服务公布的模型标识"></label>
    <label>API 密钥<input type="password" data-reader-model-api-key autocomplete="new-password" spellcheck="false"></label>
    <p>密钥交给已配对的本机 Bridge 保管。保留同一地址时，留空沿用已存密钥。更换地址时请重新填写，本机免密服务可以留空。</p>
    <div class="reader-generation-api-actions"><button type="button" data-reader-model-api-preview>核对配置</button>
      <button type="button" data-reader-model-api-cancel>取消编辑</button></div>
    <p data-reader-model-api-proposal aria-live="polite" hidden></p><button type="button" data-reader-model-api-confirm disabled hidden>确认保存配置</button>
  </div><p data-reader-model-api-status role="status"></p>`;

class ModelApiEditor {
  private snapshot?: ReaderApiSettings;
  private proposal?: ApiProposal;
  private revision = 0;
  private writing = false;
  private reread = false;
  constructor(private readonly root: HTMLElement, private readonly port: ReaderGenerationSettingsOptions['modelApi'],
    private readonly active: () => boolean, private readonly saved: () => void) {
    root.innerHTML = apiFields;
    this.field('edit').onclick = () => this.edit();
    this.field('reload').onclick = () => void this.reload();
    this.field('preview').onclick = () => this.preview();
    this.field('confirm').onclick = () => void this.save();
    this.field('cancel').onclick = () => { this.clearForm(); this.status(''); this.field('edit').focus(); };
    this.field('form').oninput = () => { this.clearProposal(); this.status(''); };
    if (!port) this.button('reload').disabled = true;
  }
  private field<T extends HTMLElement = HTMLElement>(name: string): T {
    return this.root.querySelector<T>('[data-reader-model-api-' + name + ']')!;
  }
  private button(name: string) { return this.field<HTMLButtonElement>(name); }
  private input(name: string) { return this.field<HTMLInputElement>(name); }
  private status(text: string) { this.field('status').textContent = text; }
  private clearProposal() {
    this.proposal = undefined;
    const summary = this.field('proposal'); summary.textContent = ''; summary.hidden = true;
    const confirm = this.button('confirm'); confirm.disabled = true; confirm.hidden = true;
  }
  private clearForm() {
    this.input('key').value = ''; this.input('url').value = ''; this.input('model').value = '';
    this.clearProposal(); this.field('form').hidden = true;
    this.button('edit').disabled = !this.snapshot || this.writing;
  }
  suspend() {
    ++this.revision; this.snapshot = undefined; this.reread = false; this.clearForm();
    this.field('summary').textContent = '';
  }
  private show(snapshot: ReaderApiSettings) {
    this.snapshot = snapshot;
    this.button('edit').disabled = false;
    this.field('summary').textContent = snapshot.configured ?
      `当前 API · ${snapshot.baseUrl} · 模型 ${snapshot.model} · ${snapshot.keyPresent ? '已配置密钥' : '无密钥'}` : '尚未配置模型 API。';
  }
  async reload() {
    this.suspend();
    if (!this.active()) return;
    if (!this.port) { this.status('请通过已配对的本机 Bridge 打开模型 API 配置。'); return; }
    if (this.writing) { this.reread = true; return; }
    this.status('正在读取本机 Bridge 的 API 配置…');
    const revision = this.revision;
    try {
      const snapshot = await this.port.read();
      if (revision !== this.revision || !this.active()) return;
      this.show(snapshot); this.status('');
    } catch {
      if (revision === this.revision && this.active()) this.status('未能读取配置。请检查 Hermes 连接设置中的本机 Bridge 配对和版本，再重新读取配置。');
    }
  }
  private edit() {
    if (!this.active() || !this.snapshot || this.writing) return;
    this.clearForm(); this.status(''); this.field('form').hidden = false; this.button('edit').disabled = true;
    this.input('url').value = this.snapshot.baseUrl; this.input('model').value = this.snapshot.model; this.input('url').focus();
  }
  private readProposal(): ApiProposal {
    const raw = this.input('url').value.trim(), model = this.input('model').value.trim();
    let parsed: URL;
    try { parsed = new URL(raw); } catch { throw Error('请填写完整的 http 或 https 基础地址。'); }
    if (parsed.username || parsed.password || /[?#]/.test(raw) || !['http:', 'https:'].includes(parsed.protocol)) {
      throw Error('基础地址只包含 HTTP 或 HTTPS 服务地址与路径。');
    }
    const local = parsed.hostname === 'localhost' || parsed.hostname === '[::1]' || /^127\.(\d+\.){2}\d+$/.test(parsed.hostname);
    if (!local && parsed.protocol !== 'https:') throw Error('云服务需要 HTTPS 地址；HTTP 仅限本机回环地址。');
    if (!model) throw Error('请填写服务公布的模型名。');
    const baseUrl = parsed.href.replace(/\/+$/, '');
    const snapshot = this.snapshot!;
    const keep = snapshot.configured && snapshot.keyPresent && snapshot.baseUrl.replace(/\/+$/, '') === baseUrl;
    const keyAction = this.input('key').value ? 'replace' : keep ? 'keep' : 'none';
    if (!local && keyAction === 'none') throw Error('首次配置或更换云服务地址需要输入此地址的 API 密钥。');
    return {baseUrl, model, keyAction};
  }
  private preview() {
    if (!this.active() || !this.snapshot || this.field('form').hidden || this.writing) return;
    this.clearProposal();
    try {
      const proposal = this.proposal = this.readProposal(), summary = this.field('proposal');
      summary.textContent = `待保存 · ${proposal.baseUrl} · 模型 ${proposal.model} · ${keyActions[proposal.keyAction]}。仅保存本机 Bridge 配置。`;
      summary.hidden = false; this.status(''); const confirm = this.button('confirm');
      confirm.hidden = false; confirm.disabled = false; confirm.focus();
    } catch (error) { this.status(reason(error)); }
  }
  private async save() {
    const previous = this.proposal, snapshot = this.snapshot;
    if (!this.active() || !snapshot || !this.port || !previous || this.writing) return;
    let current: ApiProposal;
    try { current = this.readProposal(); } catch { this.preview(); return; }
    if (current.baseUrl !== previous.baseUrl || current.model !== previous.model || current.keyAction !== previous.keyAction) { this.preview(); return; }
    const input: ReaderApiSettingsInput = {expectedRevision: snapshot.revision, baseUrl: current.baseUrl, model: current.model};
    if (current.keyAction !== 'keep') input.apiKey = this.input('key').value;
    this.writing = true; this.suspend(); const revision = this.revision;
    this.button('reload').disabled = true; this.status('正在保存本机 Bridge 配置…');
    try {
      const saved = await this.port.save(input);
      if (revision !== this.revision || !this.active()) return;
      this.show(saved); this.status('模型 API 配置已保存。可在工作区选择生成来源。'); this.field('edit').focus();
      this.saved();
    } catch {
      if (revision === this.revision && this.active()) this.status('保存未确认。请检查本机 Bridge 配对与配置版本，重新读取配置后再编辑。');
    } finally {
      this.writing = false; this.button('reload').disabled = false;
      if (this.reread && this.active()) void this.reload();
    }
  }
}

export class ReaderGenerationSettings {
  private readonly root: HTMLElement;
  private readonly works: HTMLSelectElement;
  private readonly api: ModelApiEditor;
  private readonly rows = new Map<GenerationPurpose, AgentRow>();
  private readonly saving = new Map<string, Promise<void>>();
  private workId = '';
  private listing = 0;
  private focusedPurpose?: GenerationPurpose;
  private connection?: object;
  private disposed = false;

  constructor(private readonly options: ReaderGenerationSettingsOptions) {
    const doc = options.source.ownerDocument;
    const root = this.root = doc.createElement('div');
    markPluginRoot(root, options.pluginName);
    root.className = 'reader-generation-overlay';
    root.dataset.readerGenerationSettings = '';
    root.innerHTML = `<section class="reader-generation-dialog" role="dialog" aria-modal="true" aria-label="阅读 AI 设置">
      <header><h2>阅读 AI 设置</h2><button type="button" data-reader-generation-close>关闭</button></header>
      <div class="reader-generation-body">
        <div class="reader-generation-work"><label>工作区<select data-reader-generation-work></select></label><p data-reader-generation-work-name hidden></p>
          <button type="button" data-reader-generation-refresh>刷新 Agent 目录</button></div>
        <p data-reader-generation-work-status role="status"></p>
        <section data-reader-model-api aria-label="接入模型 API"></section>
        <p>默认生成来源按工作区和用途保存。Hermes 使用所选 Agent 的 profile 和推理模型，模型 API 使用本机 Bridge 中保存的地址与模型。</p>
        <div data-reader-generation-rows></div>
        <details data-reader-generation-help><summary>首次配置 Hermes 阅读 Agent</summary>
          <ol><li>在「Hermes 连接设置」中配置并配对本机 Bridge。</li><li>在 Hermes 运行 <code>hermes gateway setup</code> 启用 A2A，为阅读 Agent 配置 profile 和推理模型。</li>
          <li>在 Bridge 进程中设置 <code>HERMES_READER_A2A_URL</code> 为可访问的 A2A 服务地址，<code>HERMES_READER_A2A_AGENTS</code> 为 A2A 公布的 Agent 标识（slug），多个用逗号分隔。配对和服务凭证仅保留在配套本机环境。</li>
          <li>重新启动 Bridge，返回这里刷新 Agent 目录，然后为所需用途保存默认 Agent。</li></ol></details>
        <button type="button" data-reader-generation-connection>Hermes 连接设置</button>
      </div></section>`;
    this.works = this.find<HTMLSelectElement>('[data-reader-generation-work]');
    this.works.onchange = () => {
      const selected = this.works.selectedOptions[0];
      if (!selected || selected.disabled || options.workId) { this.works.value = this.workId; return; }
      this.chooseWork(selected.value);
    };
    this.find('[data-reader-generation-close]').onclick = () => this.dispose();
    this.find('[data-reader-generation-refresh]').onclick = () => {
      void this.api.reload();
      if (this.workId) this.rows.forEach(row => void this.load(row, true));
      else void this.list();
    };
    const connection = this.find<HTMLButtonElement>('[data-reader-generation-connection]');
    connection.hidden = !options.openConnectionSettings;
    connection.onclick = () => this.openConnection(connection);
    root.onkeydown = event => { if (!event.isComposing && !root.hidden) trapDialogKey(event, root, false, () => this.dispose()); };
    root.onclick = event => { if (event.target === root) this.dispose(); };
    (options.host ?? doc.body).append(root);
    this.api = new ModelApiEditor(this.find('[data-reader-model-api]'), options.modelApi,
      () => !this.disposed && root.isConnected && !root.hidden, () => {
        this.rows.forEach(row => void this.load(row, false));
        options.onModelApiSaved?.();
      });
    void this.api.reload();
    this.works.closest('label')!.hidden = !!options.workId;
    this.focusedPurpose = options.workId ? options.initialPurpose : undefined;
    if (options.workId && options.workTitle?.trim()) {
      this.showWorkName(options.workTitle);
      this.chooseWork(options.workId);
    } else {
      this.chooseWork('');
      void this.list();
    }
    this.focus();
  }
  private find<T extends HTMLElement = HTMLElement>(selector: string): T { return this.root.querySelector<T>(selector)!; }
  private option(value: string, text: string) {
    const el = this.root.ownerDocument.createElement('option'); el.value = value; el.textContent = text; return el;
  }
  private showWorkName(title: string) {
    const name = this.find('[data-reader-generation-work-name]'); name.hidden = false; name.textContent = '工作区 · ' + title;
  }
  private async list() {
    const generation = ++this.listing, status = this.find('[data-reader-generation-work-status]');
    status.textContent = '正在读取工作区…';
    this.works.replaceChildren(this.option('', '选择工作区'));
    try {
      const choices = await this.options.listWorks();
      if (this.disposed || generation !== this.listing) return;
      if (this.options.workId) {
        const work = choices.find(item => item.id === this.options.workId);
        this.showWorkName(work?.title || this.options.workId);
        if (!work || work.unavailable) { status.textContent = '当前工作区暂不可用，请刷新后核对。'; return; }
        status.textContent = ''; this.chooseWork(work.id);
        if (this.root.ownerDocument.activeElement === this.find('[data-reader-generation-close]')) this.focusInitialPurpose();
        return;
      }
      for (const work of choices) {
        const entry = this.option(work.id, work.title + (work.unavailable ? '（暂不可用）' : '')); entry.disabled = !!work.unavailable; this.works.append(entry);
      }
      status.textContent = choices.some(work => !work.unavailable) ? '' : '暂无可设置的工作区。可在工作台建立工作区后刷新。';
    } catch (error) {
      if (!this.disposed && generation === this.listing) status.textContent = '工作区读取失败。' + reason(error);
    }
  }
  private chooseWork(workId: string) {
    this.workId = workId;
    this.rows.clear();
    const container = this.find('[data-reader-generation-rows]'); container.replaceChildren();
    if (!workId) return;
    for (const purpose of purposes) {
      const row = this.createRow(purpose, workId); this.rows.set(purpose, row); container.append(row.section); void this.load(row, false);
    }
  }
  private createRow(purpose: GenerationPurpose, workId: string): AgentRow {
    const section = this.root.ownerDocument.createElement('section'), use = uses[purpose];
    section.dataset.readerGenerationPurpose = purpose; section.setAttribute('aria-label', use.title);
    section.innerHTML = `<h3 tabindex="-1">${use.title}</h3><p>${use.scope}</p>
      <div class="reader-generation-choice"><label>默认生成来源<select data-reader-generation-agent aria-label="${use.title}默认生成来源" disabled></select></label>
        <button type="button" data-reader-generation-save aria-label="保存${use.title}默认生成来源" disabled>保存默认</button></div>
      <p data-reader-generation-destination></p><p data-reader-generation-current></p><p data-reader-generation-status role="status"></p>
      <details><summary>内置生成规则</summary><p>${use.rules}</p></details>`;
    const row: AgentRow = {purpose, workId, section, service: purpose === 'map' ? this.options.workMaps : this.options.reviews,
      title: section.querySelector('h3')!, select: section.querySelector('select')!, save: section.querySelector('button')!,
      current: section.querySelector('[data-reader-generation-current]')!, status: section.querySelector('[data-reader-generation-status]')!,
      destination: section.querySelector('[data-reader-generation-destination]')!,
      agents: [], saved: null, inherited: false, draft: null, request: 0, ready: false, needsChoice: false};
    row.select.onchange = () => {
      if (!this.current(row) || row.select.disabled) return;
      row.draft = row.agents.find(agent => agent.identity === row.select.value) ?? null;
      row.needsChoice = !row.draft;
      this.controls(row);
    };
    row.save.onclick = () => void this.save(row);
    return row;
  }
  private current(row: AgentRow) { return !this.disposed && this.rows.get(row.purpose) === row; }
  private key(row: AgentRow) { return row.workId + ':' + row.purpose; }
  private controls(row: AgentRow) {
    const saving = this.saving.has(this.key(row));
    const choice = row.agents.find(agent => agent.identity === row.select.value);
    row.destination.textContent = row.ready && choice ? generationDestination(choice, row.purpose === 'map' ?
      '当前原文和可选的阅读重点' : '当前原文，以及合并出题时的本篇阅读笔记') : '';
    row.select.disabled = !row.ready || !row.agents.length || saving;
    row.save.disabled = row.select.disabled || !row.service?.setPreferredAgent || !choice ||
      (!row.inherited && !!row.saved && sameReviewChoice(choice, row.saved));
  }
  private savedLabel(row: AgentRow) {
    return row.saved ? (row.inherited ? '沿用导图默认' : '当前默认') + ' · ' + generationTarget(row.saved) : '尚未设置默认生成来源';
  }
  private async load(row: AgentRow, notify: boolean) {
    const generation = ++row.request;
    const current = () => this.current(row) && row.request === generation;
    const service = row.service;
    row.ready = false; this.controls(row); row.status.textContent = '正在读取 Agent 目录和默认设置…';
    if (!service) { row.status.textContent = '此用途的 Agent 服务暂不可用。'; return; }
    const pending = this.saving.get(this.key(row));
    if (pending) { await pending.catch(() => {}); if (!current()) return; }
    const [catalog, preference] = await Promise.allSettled([
      Promise.resolve().then(() => service.agents(row.workId)),
      Promise.resolve().then(async () => service.agentPreference ? service.agentPreference(row.workId) :
        {agent: await service.preferredAgent?.(row.workId) ?? null, inherited: false}),
    ]);
    if (!current()) return;
    row.agents = catalog.status === 'fulfilled' ? catalog.value : [];
    row.saved = preference.status === 'fulfilled' ? preference.value.agent : null;
    row.inherited = preference.status === 'fulfilled' && preference.value.inherited;
    row.current.textContent = preference.status === 'fulfilled' ? this.savedLabel(row) : '原默认设置暂未核实';
    const match = (candidate: WorkMapChoice | null) => candidate && row.agents.find(agent => sameReviewChoice(agent, candidate));
    const verified = match(row.saved);
    if (row.draft && !match(row.draft) && catalog.status === 'fulfilled') {
      row.draft = null; row.needsChoice = true;
    }
    row.select.replaceChildren(this.option('', '选择 Hermes Agent 或模型 API'), ...row.agents.map(agent => {
      const option = this.option(agent.identity, generationTarget(agent)); option.dataset.readerGenerationSource = generationSource(agent); return option;
    }));
    row.select.value = match(row.draft)?.identity ?? (row.needsChoice ? '' : verified?.identity ?? '');
    const issues: string[] = [];
    if (catalog.status === 'rejected') issues.push('无法读取 Agent 目录。' + reason(catalog.reason));
    else if (!row.agents.length) issues.push('暂无可用 Hermes Agent 或模型 API。请接入模型 API 或完成首次 Hermes 配置。');
    if (preference.status === 'rejected') issues.push('读取默认设置失败。' + reason(preference.reason) + '。选定 Agent 后保存会替换该用途的原默认设置。');
    else if (row.saved && !verified && catalog.status === 'fulfilled') issues.push('已保存的 Agent 当前不在目录中。原设置已保留，可选择新的 Agent 后保存。');
    if (row.needsChoice && row.agents.length) issues.push('请从当前目录重新选择。');
    if (!service.setPreferredAgent) issues.push('当前服务未提供默认设置写入。');
    row.status.textContent = issues.join(' ');
    row.ready = catalog.status === 'fulfilled'; this.controls(row);
    if (notify && catalog.status === 'fulfilled' && preference.status === 'fulfilled') this.options.onChange?.(row.workId, row.purpose, 'refresh');
    if (!row.select.disabled && this.focusedPurpose === row.purpose && this.root.ownerDocument.activeElement === row.title) {
      this.focusedPurpose = undefined; row.select.focus();
    }
  }
  private async save(row: AgentRow) {
    if (!this.current(row) || this.root.hidden || row.save.disabled) return;
    const service = row.service, choice = row.agents.find(agent => agent.identity === row.select.value);
    const selected = row.draft ?? (row.inherited ? row.saved : null);
    if (!service?.setPreferredAgent || !choice || !selected || !sameReviewChoice(choice, selected)) return;
    const key = this.key(row);
    if (this.saving.has(key)) return;
    const isCurrent = () => this.current(row) && this.root.isConnected && !this.root.hidden;
    const write = Promise.resolve().then(() => {
      if (!isCurrent()) throw Error('工作区设置入口已变化');
      return service.setPreferredAgent!(row.workId, choice, isCurrent);
    });
    this.saving.set(key, write); this.controls(row); row.status.textContent = '正在保存默认 Agent…';
    try {
      await write;
    } catch (error) {
      if (this.current(row)) row.status.textContent = '保存失败。' + reason(error);
      return;
    } finally {
      this.saving.delete(key); if (this.current(row)) this.controls(row);
    }
    if (this.current(row)) {
      row.saved = choice; row.inherited = false; row.draft = null; row.current.textContent = this.savedLabel(row);
      row.status.textContent = '本工作区的默认 Agent 已保存。'; this.controls(row);
      const review = this.rows.get('review');
      if (row.purpose === 'map' && review && (review.inherited || !review.saved)) void this.load(review, false);
    }
    this.options.onChange?.(row.workId, row.purpose, 'save');
  }
  private openConnection(button: HTMLElement) {
    if (!this.options.openConnectionSettings || this.disposed || this.connection) return;
    this.api.suspend();
    const ticket = this.connection = {}; this.root.hidden = true;
    const back = () => {
      if (this.disposed || this.connection !== ticket) return;
      this.connection = undefined; this.root.hidden = false; button.focus(); void this.api.reload();
    };
    try { this.options.openConnectionSettings(button, back); }
    catch (error) { back(); if (!this.disposed) this.find('[data-reader-generation-work-status]').textContent = '无法打开 Hermes 连接设置。' + reason(error); }
  }
  private focusInitialPurpose(): boolean {
    const row = this.focusedPurpose && this.rows.get(this.focusedPurpose);
    if (!row || this.root.hidden) return false;
    (row.select.disabled ? row.title : row.select).focus(); return true;
  }
  focus() {
    if (this.disposed || this.root.hidden || this.focusInitialPurpose()) return;
    if (this.options.workId) this.find('[data-reader-generation-close]').focus(); else this.works.focus();
  }
  dispose(restoreFocus = true) {
    if (this.disposed) return;
    this.disposed = true; this.connection = undefined; this.api.suspend(); this.root.remove(); this.rows.clear();
    if (restoreFocus && this.options.source.isConnected) this.options.source.focus();
    this.options.onClose?.();
  }
}

export const READER_GENERATION_SETTINGS_CSS = `
.reader-generation-overlay{position:fixed;inset:0;z-index:10002;display:grid;place-items:center;padding:14px;background:var(--b3-mask-background,color-mix(in srgb,var(--b3-theme-on-background) 35%,transparent))}
.reader-generation-overlay[hidden],.reader-generation-dialog [hidden]{display:none!important}
.reader-generation-dialog,.reader-generation-dialog *{box-sizing:border-box}
.reader-generation-dialog{display:flex;flex-direction:column;width:min(100%,560px);max-height:calc(100% - 4px);min-height:0;background:var(--b3-theme-background);color:var(--b3-theme-on-background);border:1px solid var(--b3-border-color);border-radius:14px;box-shadow:var(--b3-dialog-shadow);font:14px/1.5 var(--b3-font-family,sans-serif);overflow:hidden}
.reader-generation-dialog>header,.reader-generation-work,.reader-generation-choice{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px}
.reader-generation-dialog>header{padding:14px 18px;border-bottom:1px solid var(--b3-border-color)}
.reader-generation-dialog h2,.reader-generation-dialog h3,.reader-generation-dialog p{margin:0}
.reader-generation-dialog h2{font-size:19px}.reader-generation-dialog h3{font-size:16px}
.reader-generation-body{display:grid;align-content:start;min-height:0;gap:12px;padding:16px 18px;overflow:auto;overscroll-behavior:contain;overflow-wrap:anywhere}
.reader-generation-body [data-reader-generation-purpose]{display:grid;gap:7px;padding-block:14px;border-top:1px solid var(--b3-border-color)}
.reader-generation-body [data-reader-model-api]{display:grid;min-width:0;gap:7px;border:1px solid var(--b3-border-color);border-radius:9px;padding:12px}
.reader-generation-body [data-reader-model-api-form]{display:grid;min-width:0;gap:8px}.reader-generation-api-actions{display:flex;flex-wrap:wrap;gap:6px}
.reader-generation-body [data-reader-model-api-form]>button{justify-self:start}.reader-generation-body [data-reader-model-api-proposal]{padding:8px;border-inline-start:2px solid var(--b3-theme-primary)}
.reader-generation-body p,.reader-generation-body summary,.reader-generation-body ol{color:var(--b3-theme-on-surface);font-size:13px}
.reader-generation-body p:empty{display:none}.reader-generation-body [data-reader-generation-work-name]{font-weight:600;color:var(--b3-theme-on-background)}
.reader-generation-body label{display:grid;min-width:0;gap:3px;font-size:12px;color:var(--b3-theme-on-surface)}
.reader-generation-choice{align-items:end}.reader-generation-choice label,.reader-generation-work label{flex:1 1 145px}
.reader-generation-dialog input,.reader-generation-dialog select,.reader-generation-dialog button{min-width:0;max-width:100%;padding:5px 10px;min-height:32px;border:1px solid var(--b3-border-color);border-radius:7px;background:var(--b3-theme-background);color:var(--b3-theme-on-background);font:inherit}
.reader-generation-dialog select{width:100%}.reader-generation-dialog button,.reader-generation-dialog summary{cursor:pointer}
.reader-generation-dialog button:hover:not(:disabled){background:var(--b3-list-hover)}.reader-generation-dialog button:disabled{opacity:.5;cursor:default}
.reader-generation-dialog :focus-visible{outline:2px solid var(--b3-theme-primary);outline-offset:2px}
.reader-generation-body>button{justify-self:start}.reader-generation-body code{overflow-wrap:anywhere}.reader-generation-body ol{margin:6px 0 0;padding-inline-start:22px}
`;
