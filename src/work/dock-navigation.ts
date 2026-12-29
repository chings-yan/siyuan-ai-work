type DockView = 'chat' | 'associations' | 'knowledge' | 'model-chat';
const tabPanel = '.layout-tab-container > [data-id]';
const tabHeader = '.layout-tab-bar .item--focus[data-id]';

/** Project SiYuan's foreground surface onto the three buttons in this instance's Dock. */
export class WorkDockNavigation {
  private readonly doc: Document;
  private readonly key: string | undefined;
  private buttons: HTMLButtonElement[] = [];
  private readonly observer?: MutationObserver;
  private dockFocus?: { view: DockView | null; panel: HTMLElement | null };
  private nativeFocus = false;
  private nativeAnchor: Element | null = null;
  private disposed = false;

  constructor(private readonly shell: HTMLElement, private readonly currentWork: () => string | null,
    private readonly taskEditor?: () => Element | null, private readonly scopeChanged?:()=>void) {
    this.doc = shell.ownerDocument;
    this.key = shell.closest<HTMLElement>('[data-hermes-plugin]')?.dataset.hermesPlugin;
    if (shell.firstElementChild) this.bindButtons();
    for (const event of ['focusin', 'pointerdown', 'click']) this.doc.addEventListener(event, this.interact, true);
    const Observer = this.doc.defaultView?.MutationObserver;
    if (Observer) {
      this.observer = new Observer(changes => {
        const relevant = changes.some(change => {
          const element = change.target as Element;
          if (change.type === 'childList') return element.matches?.('.layout-tab-bar,.layout-tab-container');
          if (element.contains(shell) && (change.attributeName === 'class' || change.attributeName === 'hidden' || change.attributeName === 'aria-hidden')) return true;
          if (change.attributeName !== 'class') return change.attributeName==='data-model-chat-work' || element === shell || element.matches?.(tabPanel);
          return element.matches?.('[data-type="wnd"],.layout-tab-bar > [data-id],.layout-tab-container > [data-id],.layout__tab--active');
        });
        if (relevant) this.sync();
      });
      this.observer.observe(this.doc.body, { subtree: true, childList: true, attributes: true,
        attributeFilter: ['class', 'hidden', 'aria-hidden', 'data-work-tasks-id', 'data-reader-work-id', 'data-model-chat-work', 'data-surface'] });
    }
    this.sync();
  }

  bindButtons() {
    this.buttons = [...this.shell.querySelectorAll<HTMLButtonElement>('.sac-dock-tabs button[data-action]')];
  }

  foregroundPanel(): HTMLElement | null {
    const wnd = this.doc.querySelector('.layout__wnd--active') ?? (this.nativeAnchor?.isConnected && this.nativeAnchor.closest('[data-type="wnd"]'));
    const selected = (wnd || this.doc).querySelectorAll<HTMLElement>(tabHeader);
    // Opening a Custom can leave the Dock's active class in place. The selected header
    // and its visible panel share the native tab ID, including when the same tab is reused.
    const matches: HTMLElement[] = [];
    for (const head of selected) {
      const panels = head.closest('[data-type="wnd"]')?.querySelectorAll<HTMLElement>(tabPanel) ?? [];
      const match = [...panels].find(panel => panel.dataset.id === head.dataset.id && !panel.closest('.fn__none,[hidden],[aria-hidden="true"]'));
      if (match) matches.push(match);
    }
    if (selected.length) {
      if (matches.length !== 1) return null;
      if (wnd) this.nativeAnchor = matches[0];
      return matches[0];
    }
    const panel = this.nativeAnchor?.closest<HTMLElement>(tabPanel + ',.hermes-reader[data-hermes-plugin],[data-work-tasks-id]');
    return !wnd && panel?.isConnected && !panel.closest('.fn__none,[hidden],[aria-hidden="true"]') ? panel : null;
  }

  showDock(view: DockView): void {
    this.nativeFocus = false;
    this.dockFocus = { view, panel: this.foregroundPanel() };
    this.sync();
  }
  nativeOpened(anchor?: Element | null): void {
    this.dockFocus = undefined;
    this.nativeFocus = true;
    this.nativeAnchor = anchor?.ownerDocument === this.doc
      ? anchor.closest(tabPanel + ',.hermes-reader[data-hermes-plugin],[data-work-tasks-id],[data-type="wnd"]') : null;
    this.sync();
  }
  sync(): void {
    if (this.disposed) return;
    if (!this.nativeAnchor?.isConnected) this.nativeAnchor = null;
    if (this.dockFocus?.panel && !this.dockFocus.panel.isConnected) this.dockFocus = undefined;
    this.scopeChanged?.();
    if (this.shell.hidden || !this.buttons.length) return;
    const panel = this.foregroundPanel(), dock = this.doc.querySelector('.layout__tab--active');
    const shortcut = this.shell.querySelector<HTMLButtonElement>('[data-action="read-task-document"]');
    if (shortcut) {
      const editor = this.taskEditor?.();
      shortcut.hidden = !editor?.isConnected || !!editor.closest('.fn__none,[hidden],[aria-hidden="true"]')
        || !!(panel && !panel.contains(editor)) || !!this.shell.dataset.surface && this.shell.dataset.surface !== 'chat' || (this.shell.dataset.dockView ?? 'chat') !== 'chat';
    }
    if (this.dockFocus && panel && this.dockFocus.panel !== panel) {
      this.dockFocus = undefined;
      this.nativeFocus = true;
    }
    let action: string | null = null;
    if (this.dockFocus || (!this.nativeFocus && dock?.contains(this.shell))) {
      const view = this.dockFocus ? this.dockFocus.view : this.shell.dataset.dockView ?? 'chat';
      if ((view === 'chat' || view === 'model-chat') && (!this.shell.dataset.surface || this.shell.dataset.surface === 'chat')) action = 'work-chat';
    } else if ((!dock || this.nativeFocus) && panel && this.key && panel.dataset.hermesPlugin === this.key) {
      const id = this.currentWork();
      if (id && panel.dataset.readerWorkId === id) action = 'work-read';
      if (id && panel.dataset.workTasksId === id) action = 'work-tasks';
    }
    for (const button of this.buttons) {
      if (button.dataset.action === action) {
        if (button.getAttribute('aria-current') !== 'page') button.setAttribute('aria-current', 'page');
      } else if (button.hasAttribute('aria-current')) button.removeAttribute('aria-current');
    }
  }
  private interact = (event: Event): void => {
    const element = event.target as Element | null;
    if (!element?.closest || element.closest('[data-reading-sidebar]')) return;
    if (this.shell.contains(element)) {
      if (element.closest('[data-dock-model-chat],[data-action="model-chat"]')) this.showDock('model-chat');
      else if (element.closest('[data-chat-only],[data-thread-selector]')) this.showDock('chat');
      else if (element.closest('[data-dock-tools-menu],[data-document-associations],[data-knowledge-panel]')) {
        this.nativeFocus = false; this.dockFocus = { view: null, panel: this.foregroundPanel() }; this.sync();
      }
    } else if (element.closest('.dockPanel,.hwb-chat')) {
      this.nativeFocus = false; this.dockFocus = { view: null, panel: this.foregroundPanel() }; this.sync();
    } else if (element.closest('[data-type="wnd"],.layout-tab-bar,.layout-tab-container,.hermes-reader,.sac-work-page')) {
      this.nativeOpened(element);
    }
  };
  dispose(): void {
    this.disposed = true; this.observer?.disconnect();
    for (const event of ['focusin', 'pointerdown', 'click']) this.doc.removeEventListener(event, this.interact, true);
  }
}
