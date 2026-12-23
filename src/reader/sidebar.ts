/** A Reader owns the live tool pane. Both placements borrow that exact pane,
 * including its controllers, draft, context checks and in-flight requests. */
export interface ReadingSurface {
  workId: string;
  sourceId: string;
  title: string;
  chooseWork(): void;
  place(host: HTMLElement | null): void;
}

interface ReaderSlot {
  workId: string;
  surface?: ReadingSurface;
}

interface DockOptions {
  root: HTMLElement;
  shell: HTMLElement;
  foreground(): HTMLElement | null;
  ensureWork(): void;
  close(): void;
  changed(): void;
}

function visible(root: HTMLElement) {
  if (!root.isConnected) return false;
  for (let node: HTMLElement | null = root; node; node = node.parentElement) {
    if (node.hidden || node.classList.contains('fn__none') || node.getAttribute('aria-hidden') === 'true' ||
        node.style.display === 'none' || node.style.visibility === 'hidden') return false;
  }
  return true;
}

class SidebarDock {
  reader?: ReaderSlot;
  workOverride?: ReaderSlot;
  surface?: ReadingSurface;
  private host?: HTMLElement;
  private back?: HTMLButtonElement;

  constructor(readonly options: DockOptions, private sync: () => void) {}

  private createHost() {
    const { root, close } = this.options;
    const host = root.ownerDocument.createElement('section');
    host.className = 'hermes-reader';
    host.dataset.readingSidebar = '';
    host.dataset.readerView = 'three-column';
    host.setAttribute('aria-label', '阅读工具');
    host.innerHTML = `<header class="reader-dock-header">
      <button type="button" data-sidebar-work title="切换阅读工作区"></button>
      <button type="button" data-sidebar-document title="打开原有工作对话与文档工具">文档协作</button>
      <button type="button" data-sidebar-return aria-label="收起独立侧栏" title="收起独立侧栏">›</button>
    </header><p role="status">请在阅读页选择资料，打开后将在这里继续。</p>`;
    host.querySelector<HTMLButtonElement>('[data-sidebar-work]')!.onclick = () => this.surface?.chooseWork();
    host.querySelector<HTMLButtonElement>('[data-sidebar-document]')!.onclick = () => this.showWork();
    host.querySelector<HTMLButtonElement>('[data-sidebar-return]')!.onclick = close;
    root.append(host);
    return host;
  }

  showReading() {
    this.workOverride = undefined;
    this.sync();
  }

  showWork() {
    this.workOverride = this.reader;
    this.sync();
  }

  release() {
    const surface = this.surface;
    this.surface = undefined;
    surface?.place(null);
    this.host?.remove();
    this.host = undefined;
  }

  render(reader?: ReaderSlot) {
    const { shell, ensureWork, changed } = this.options;
    if (this.reader !== reader) this.workOverride = undefined;
    this.reader = reader;
    if (reader && this.workOverride !== reader) {
      if (this.surface === reader.surface && this.host) return;
      this.release();
      this.back?.remove();
      this.back = undefined;
      const host = this.host = this.createHost();
      const work = host.querySelector<HTMLButtonElement>('[data-sidebar-work]')!;
      const surface = this.surface = reader.surface;
      work.textContent = surface?.title || '阅读工作区';
      work.disabled = !surface;
      host.dataset.work = reader.workId;
      shell.hidden = true;
      if (surface) {
        host.dataset.source = surface.sourceId;
        host.querySelector('p')!.remove();
        surface.place(host);
      }
      changed();
      return;
    }
    if (this.host) this.release();
    const wasHidden = shell.hidden;
    shell.hidden = false;
    ensureWork();
    if (wasHidden) changed();
    if (!reader) {
      this.back?.remove();
      this.back = undefined;
    } else if (!this.back) {
      const back = this.back = shell.ownerDocument.createElement('button');
      back.type = 'button';
      back.dataset.sidebarReading = '';
      back.textContent = '← 返回阅读侧栏';
      back.onclick = () => this.showReading();
      shell.querySelector('.sac-header')!.prepend(back);
    }
  }

  dispose() {
    this.release();
    this.back?.remove();
    this.back = undefined;
    this.reader = this.workOverride = undefined;
  }
}

/** One router per plugin installation. Native tabs, not work IDs, distinguish
 * two visible splits of a book. Never copy sessions into the document store. */
export class ReadingSidebars {
  private readers = new Map<HTMLElement, ReaderSlot>();
  private docks = new Map<HTMLElement, SidebarDock>();
  private syncing = false;

  constructor(private readonly openDock?: () => HTMLElement) {}

  register(panel: HTMLElement, workId: string) {
    const slot: ReaderSlot = { workId };
    this.readers.set(panel, slot);
    this.sync();
    return {
      toggle: this.openDock && (() => {
        if (this.readers.get(panel) !== slot) return;
        for (const dock of this.docks.values()) {
          if (dock.reader === slot && dock.surface) { dock.options.close(); return; }
        }
        const dock = this.docks.get(this.openDock!());
        if (dock?.options.foreground() === panel) dock.showReading();
      }),
      publish: (surface: ReadingSurface) => {
        if (this.readers.get(panel) !== slot || surface.workId !== workId) return;
        slot.surface = surface;
        this.sync();
      },
      dispose: () => {
        if (this.readers.get(panel) !== slot) return;
        this.readers.delete(panel);
        slot.surface = undefined;
        this.sync();
      }
    };
  }

  mount(options: DockOptions) {
    this.unmount(options.root);
    const dock = new SidebarDock(options, () => this.sync());
    this.docks.set(options.root, dock);
    // SiYuan can initialize the ordinary dock before attaching its container.
    if (!options.root.isConnected && !this.readers.size) dock.render();
    this.sync();
  }

  unmount(root: HTMLElement) {
    const dock = this.docks.get(root);
    if (!dock) return;
    this.docks.delete(root);
    dock.dispose();
    this.sync();
  }

  showWork(root: HTMLElement) { this.docks.get(root)?.showWork(); }

  sync() {
    if (this.syncing || !this.docks.size) return;
    this.syncing = true;
    try {
      if (this.docks.size === 1) {
        const dock = this.docks.values().next().value!;
        if (!visible(dock.options.root)) { dock.dispose(); return; }
        const panel = this.readers.size ? dock.options.foreground() : null;
        dock.render(panel && visible(panel) ? this.readers.get(panel) : undefined);
        return;
      }
      // SiYuan may briefly keep the floating fallback and the real dock alive.
      // Release the former host before attaching the same DOM to its successor.
      const targets = new Map<SidebarDock, ReaderSlot>();
      const claimed = new Set<ReaderSlot>();
      for (const [root, dock] of this.docks) {
        if (!visible(root) || !this.readers.size) continue;
        const panel = dock.options.foreground();
        const reader = panel && visible(panel) && this.readers.get(panel);
        if (!reader || claimed.has(reader)) continue;
        targets.set(dock, reader);
        claimed.add(reader);
      }
      for (const dock of this.docks.values()) {
        if (dock.surface && dock.surface !== targets.get(dock)?.surface) dock.release();
      }
      for (const [root, dock] of this.docks) {
        if (visible(root)) dock.render(targets.get(dock));
        else dock.dispose();
      }
    } finally { this.syncing = false; }
  }
}

/** The editors never move. Source + map keeps the canvas beside the source
 * and lends just the question pane to the dock. All other modes lend the
 * entire tools column. Do not mutate saved widths, order or the active tab. */
export class ReaderToolsPlacement {
  private readonly pane: HTMLElement;
  private readonly questions: HTMLElement;
  private readonly columns: HTMLElement;
  private questionHost?: HTMLElement;
  private dock?: HTMLElement;

  constructor(private readonly root: HTMLElement) {
    this.columns = root.querySelector('[data-reader-columns]')!;
    this.pane = this.columns.querySelector('[data-reader-right]')!;
    this.questions = this.pane.querySelector('[data-reader-panel="ai"]')!;
  }

  updateMode(mapOnly: boolean) {
    if (this.dock) this.place(this.dock, mapOnly);
  }
  get external() { return !!this.dock; }
  get externalColumn() { return !!this.dock && !this.questionHost; }
  get tools() { return this.pane; }

  query<T extends HTMLElement>(selector: string): T | null {
    return this.root.querySelector<T>(selector) ?? this.dock?.querySelector<T>(selector) ?? null;
  }

  place(host: HTMLElement | null, mapOnly: boolean) {
    if (this.dock === (host ?? undefined) && !!this.questionHost === (!!host && mapOnly)) return;
    if (this.questionHost) {
      this.move(this.pane, this.questions, this.pane.querySelector('[data-reader-panel="maps"]'));
      this.questionHost.remove();
      this.questionHost = undefined;
      this.questions.removeAttribute('aria-label');
      this.questions.setAttribute('role', 'tabpanel');
    }
    this.dock = host ?? undefined;
    if (host && !mapOnly) {
      this.move(host, this.pane);
    } else {
      this.move(this.columns, this.pane);
      if (host) {
        const wrap = this.questionHost = host.ownerDocument.createElement('aside');
        wrap.className = 'reader-column reader-right';
        host.append(wrap);
        this.move(wrap, this.questions);
        this.questions.setAttribute('role', 'region');
        this.questions.setAttribute('aria-label', '阅读问答');
      }
    }
    this.guideChanged();
  }

  guideChanged() {
    this.dock?.classList.toggle('reader-guide-open', this.root.classList.contains('reader-guide-open'));
  }

  private move(parent: HTMLElement, child: HTMLElement, before: Element | null = null) {
    if (child.parentElement === parent) return;
    // Chromium's state-preserving move also keeps the live IME, focus and scroll.
    const move = (parent as HTMLElement & { moveBefore?(child: Node, before: Node | null): void }).moveBefore;
    if (parent.isConnected && child.isConnected && move) {
      move.call(parent, child, before);
      return;
    }
    const active = child.ownerDocument.activeElement as HTMLElement | null;
    parent.insertBefore(child, before);
    if (active && child.contains(active) && parent.isConnected) active.focus({ preventScroll: true });
  }
}
