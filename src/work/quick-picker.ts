import {taskLabels} from '../todos/labels.ts';
import { createProjectLabel, selectProjectLabel, workListLabel, workPlanLabel } from './destinations.ts';
import { bindDismissibleMenu } from './dismissible-menu.ts';
import { documentLinkName, documentLinkConfirmation } from './document-link.ts';

type QuickWork = { id: string; title: string; goal: string; group?:string; status: string; error?: string; hasReadingProgress?: boolean };
type CurrentDocument = { id: string; title: string };
type Intent = 'read' | 'tasks';
type OpenWorkAction = (id: string, isCurrent: () => boolean) => Promise<void>;
type PickerOptions = {
  taskIntegration?: boolean;
  load(): Promise<QuickWork[]>;
  hasReadingProgress?(id: string): Promise<boolean>;
  currentDocument(): CurrentDocument | null;
  currentWork(): string | null;
  enter: OpenWorkAction;
  read?: OpenWorkAction;
  tasks?: OpenWorkAction;
  settings?: OpenWorkAction;
  link(id: string, document: CurrentDocument, isCurrent: () => boolean): Promise<void>;
  create(): Promise<void>;
  browse(current: () => boolean): void | Promise<void>;
  status(message: string): void;
  confirm(message: string): boolean|Promise<boolean>;
};
const esc = (value: string) => value.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
const readingLabel = (work: QuickWork) => work.hasReadingProgress ? '继续阅读' : '阅读资料';

/** Each opening freezes its destination and source document. Linking remains an explicit choice. */
export class WorkQuickPicker {
  private readonly button: HTMLButtonElement;
  private readonly menu: HTMLElement;
  private readonly anchor: HTMLElement;
  private opener: HTMLButtonElement;
  private rows: QuickWork[] = [];
  private captured: CurrentDocument | null = null;
  private workAtOpen: string | null = null;
  private intent: Intent | null = null;
  private version = 0;
  private busy = false;
  private disposed = false;
  private dismiss = () => {};

  constructor(private readonly root: HTMLElement, private readonly options: PickerOptions) {
    this.button = root.querySelector<HTMLButtonElement>('[data-action="work-picker"]')!;
    this.menu = root.querySelector<HTMLElement>('[data-work-quick-menu]')!;
    this.anchor = root.querySelector<HTMLElement>('[data-work-quick-anchor]')!;
    this.opener = this.button;
    this.button.addEventListener('click', this.toggle);
    this.menu.addEventListener('click', this.click);
    this.menu.addEventListener('input', this.search);
  }

  openFor(intent: Intent): Promise<void> {
    return this.open(intent === 'tasks' && this.options.taskIntegration === false ? null : intent);
  }

  dispose(): void {
    this.disposed = true;
    this.close();
    this.button.removeEventListener('click', this.toggle);
    this.menu.removeEventListener('click', this.click);
    this.menu.removeEventListener('input', this.search);
  }

  private close(restoreFocus = false): void {
    this.dismiss();
    this.version++;
    this.menu.hidden = true;
    this.menu.replaceChildren();
    this.button.setAttribute('aria-expanded', 'false');
    this.intent = null;
    this.rows = [];
    this.captured = null;
    if (restoreFocus) this.opener.focus();
  }

  private current(version: number): boolean {
    return !this.disposed && this.root.isConnected && !this.menu.hidden && this.version === version;
  }

  private sameWork(): boolean {
    if (this.options.currentWork() === this.workAtOpen) return true;
    this.close(true);
    this.options.status('当前项目已变化，请重新选择项目');
    return false;
  }

  private toggle = (): void => {
    if (this.menu.hidden || this.intent) void this.open(null);
    else this.close();
  };

  private async open(intent: Intent | null): Promise<void> {
    if (this.disposed) return;
    this.dismiss();
    const version = ++this.version;
    this.intent = intent;
    this.workAtOpen = this.options.currentWork();
    const doc = this.options.currentDocument();
    this.captured = doc ? {...doc} : null;
    this.rows = [];
    this.busy = false;
    this.opener = intent ? this.root.querySelector<HTMLButtonElement>(`[data-action="work-${intent}"]`)! : this.button;
    this.menu.hidden = false;
    this.button.setAttribute('aria-expanded', 'true');
    const dismiss = bindDismissibleMenu(this.anchor, this.menu, this.opener, () => this.close());
    const owner = this.root.ownerDocument;
    const focusOutside = (event:FocusEvent) => {
      const target = event.target as Element | null;
      if (!this.busy && target?.closest?.('dialog,[role="dialog"],.b3-dialog') && !this.anchor.contains(target)) this.close();
    };
    owner.addEventListener('focusin',focusOutside,true);
    this.dismiss = () => {
      owner.removeEventListener('focusin',focusOutside,true);
      dismiss();
      this.dismiss = () => {};
    };
    const heading = intent === 'read' ? '选择项目阅读资料' : intent === 'tasks' ? '选择项目查看任务' : selectProjectLabel;
    this.menu.setAttribute('aria-label', heading);
    const create=intent?'':`<button type="button" data-quick-action="create">${createProjectLabel}</button>`;
    this.menu.innerHTML = `<div class="sac-quick-heading"><h2>${heading}</h2>${create}<button type="button" data-quick-action="close" aria-label="关闭项目列表">×</button></div>
      <div data-quick-body><p role="status">正在读取项目…</p></div>`;
    const body = this.menu.querySelector<HTMLElement>('[data-quick-body]')!;
    try {
      const rows = await this.options.load();
      if (!this.current(version) || !this.sameWork()) return;
      this.rows = rows.map(row => ({...row}));
      this.render(body);
      this.menu.querySelector<HTMLInputElement>('[data-quick-search]')?.focus();
      if (intent !== 'tasks' && this.options.read && this.options.hasReadingProgress) {
        this.rows.forEach((row, index) => {
          if (!row.error && row.hasReadingProgress === undefined) void this.updateProgress(row, index, version);
        });
      }
    } catch (error) {
      if (!this.current(version)) return;
      body.innerHTML = `<p role="alert">项目列表读取失败：${esc(errorText(error))}</p><button type="button" data-quick-action="retry">重试</button>`;
      body.querySelector('button')?.focus();
    }
  }

  private async updateProgress(row: QuickWork, index: number, version: number): Promise<void> {
    let hasProgress: boolean;
    try { hasProgress = await this.options.hasReadingProgress!(row.id); }
    catch { return; } // Reading and task navigation remain available when progress cannot be read.
    if (!this.current(version) || !hasProgress) return;
    row.hasReadingProgress = true;
    const label = this.menu.querySelector<HTMLElement>(`[data-quick-progress="${index}"]`);
    if (label) {
      label.textContent = readingLabel(row);
      label.closest('button')?.setAttribute('aria-label', `${readingLabel(row)}：${row.title}`);
    }
  }

  private render(body: HTMLElement): void {
    const currentWork = this.rows.find(row => row.id === this.workAtOpen && !row.error);
    const documentContext = !this.intent && this.captured ? `<p class="sac-quick-context">可关联的当前文档：${esc(documentLinkName(this.captured))}</p>` : '';
    const settings = currentWork && this.options.settings ? `<button type="button" data-quick-action="settings" data-work-id="${esc(currentWork.id)}">${workPlanLabel}</button>` : '';
    body.innerHTML = `<label>查找项目<input data-quick-search aria-label="查找项目" placeholder="搜索名称、分组或目标"></label>
      ${documentContext}<div class="sac-quick-results">${this.results('')}</div>
      <p data-quick-status role="alert" hidden></p>
      ${this.intent ? '' : `<div class="sac-quick-footer">${settings}<button type="button" data-quick-action="browse">${workListLabel}</button></div>`}`;
  }

  private results(query: string): string {
    const needle = query.trim().toLocaleLowerCase();
    return this.rows.map((row, index) => {
      if (!`${row.title} ${row.goal} ${row.group??''}`.toLocaleLowerCase().includes(needle)) return '';
      const id = esc(row.id), title = esc(row.title);
      const summary = `<strong>${title}${this.workAtOpen === row.id && !row.error ? ' · 当前' : ''}</strong><small>${esc([row.group,row.goal].filter(Boolean).join(' · ')||'未设置目标')}</small>`;
      const progress = `<span data-quick-progress="${index}">${readingLabel(row)}</span>`;
      if (row.error) return `<div class="sac-quick-row">${summary}<small role="alert">${esc(row.error)}</small></div>`;
      if (this.intent) {
        const label = this.intent === 'tasks' ? taskLabels.work : readingLabel(row);
        return `<button type="button" class="sac-quick-choice" data-quick-action="${this.intent}" data-work-id="${id}" aria-label="${label}：${title}">${summary}${this.intent === 'read' ? progress : '<span>项目任务</span>'}</button>`;
      }
      const read = this.options.read ? `<button type="button" data-quick-action="read" data-work-id="${id}" aria-label="${readingLabel(row)}：${title}">${progress}</button>` : '';
      const link = this.captured && this.captured.id !== row.id ? `<button type="button" data-quick-action="link" data-work-id="${id}" aria-label="关联当前文档到${title}">关联当前文档</button>` : '';
      return `<div class="sac-quick-row">${summary}<div>${read}<button type="button" data-quick-action="enter" data-work-id="${id}" aria-label="进入项目：${title}">进入项目</button>${link}</div></div>`;
    }).join('') || '<p role="status">没有符合条件的项目</p>';
  }

  private search = (event: Event): void => {
    const input = event.target as HTMLInputElement;
    if (!input.matches('[data-quick-search]')) return;
    const list = this.menu.querySelector<HTMLElement>('.sac-quick-results');
    if (list) list.innerHTML = this.results(input.value);
  };

  private click = (event: Event): void => {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-quick-action]');
    if (!button || !this.current(this.version) || !this.menu.contains(button)) return;
    const action = button.dataset.quickAction;
    if (action === 'tasks' && this.options.taskIntegration === false) return;
    if (action === 'close') { this.close(true); return; }
    if (this.busy || !this.sameWork()) return;
    if (action === 'retry') { void this.open(this.intent); return; }
    if (action === 'browse') { void this.browse(); return; }
    if (action === 'create') {
      this.close(true);
      const version = this.version;
      void this.options.create().catch(error => {
        if (!this.disposed && this.version === version && this.root.isConnected) this.options.status(errorText(error));
      });
      return;
    }
    const row = this.rows.find(item => item.id === button.dataset.workId && !item.error);
    if (row && (!this.intent || this.intent === action)) void this.choose(action, row);
  };

  private async browse(): Promise<void> {
    const version=this.version;
    const current=()=>this.current(version)&&this.options.currentWork()===this.workAtOpen;
    this.busy=true;
    try {
      await this.options.browse(current);
      if(current())this.close();
    } catch(error) {
      if(current())this.options.status(errorText(error));
    } finally {
      if(this.version===version)this.busy=false;
    }
  }

  private async choose(action: string | undefined, row: QuickWork): Promise<void> {
    const version = this.version, current = () => this.current(version);
    this.busy = true;
    try {
      if (action === 'read' || action === 'tasks' || action === 'settings') {
        const run = this.options[action];
        if (!run || (action === 'settings' && row.id !== this.options.currentWork())) return;
        await run(row.id, current);
      } else if (action === 'enter') {
        await this.options.enter(row.id, () => current() && this.options.currentWork() === this.workAtOpen);
      } else if (action === 'link') {
        const doc = this.captured;
        if (!doc || this.options.currentDocument()?.id !== doc.id) throw Error('当前文档已变化，请重新打开项目列表关联');
        const answer=this.options.confirm(documentLinkConfirmation(doc, row));
        if (!(typeof answer==='boolean'?answer:await answer)) return;
        if (!current() || !this.sameWork()) return;
        if (this.options.currentDocument()?.id !== doc.id) throw Error('当前文档已变化，请重新核对关联目标');
        const originalWork = this.workAtOpen;
        const linkCurrent = () => current() && this.options.currentWork() === originalWork && this.options.currentDocument()?.id === doc.id;
        await this.options.link(row.id, doc, linkCurrent);
        if (linkCurrent()) this.options.status(`“${documentLinkName(doc)}”已关联到“${row.title}”`);
      } else return;
      if (current()) this.close(action === 'link');
    } catch (error) {
      if (!current()) return;
      const message = errorText(error);
      const notice = this.menu.querySelector<HTMLElement>('[data-quick-status]');
      if (notice) { notice.textContent = message; notice.hidden = false; }
      this.options.status(message);
    } finally {
      if (this.version === version) this.busy = false;
    }
  }
}
