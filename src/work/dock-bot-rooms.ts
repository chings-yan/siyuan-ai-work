import { hermesGroupLabel, manageHermesGroupsLabel } from './destinations.ts';
import { listBotRoomLinks, type BotRoomChoice } from './hermes-bot-rooms.ts';
import { mountHermesBotRooms, type HermesBotRoomPort } from './hermes-bot-room-panel.ts';
import { roomScopeKey, sameRoomScope, type RoomScope } from './room-store.ts';
import type { StoragePort } from './store.ts';

export type DockRoom = { scope: RoomScope; room: BotRoomChoice };
type Options = {
  pluginName?: string;
  scope(): RoomScope | null;
  storage: StoragePort;
  launch(initial?: DockRoom): void;
  settings(): void;
};

/** Room options are transient launchers. They never replace the selected chat or contain access IDs. */
export class DockBotRooms {
  private readonly select: HTMLSelectElement;
  private readonly entries = new WeakMap<HTMLOptionElement, DockRoom>();
  private readonly drafts = new Map<string, Map<string,string>>();
  private index?: { scope: RoomScope; group?: HTMLOptGroupElement };
  private panel?: { current: () => boolean; controller: AbortController };
  private disposed = false;

  constructor(private shell: HTMLElement, private options: Options) {
    this.select = shell.querySelector<HTMLSelectElement>('[data-thread-selector]')!;
    shell.addEventListener('click', this.click);
  }
  private click = (event: MouseEvent) => {
    const target = (event.target as Element).closest?.('[data-action=bind-hermes-room],[data-action=associate-hermes-room]');
    if (target && this.shell.contains(target)) this.options.launch();
  };
  selected() {
    const option = this.select.options[this.select.selectedIndex];
    return option && this.entries.get(option);
  }
  sync(invalidate = false) {
    if (this.disposed) return;
    if (this.panel && !this.panel.current()) this.close();
    const scope = this.options.scope();
    if (!invalidate && this.index && scope && sameRoomScope(this.index.scope, scope)) {
      this.attach();
      return;
    }
    this.index?.group?.remove();
    this.index = undefined;
    if (!scope) return;
    const index: NonNullable<DockBotRooms['index']> = { scope };
    this.index = index;
    // Reuse one local read across the dock's frequent redraws. No Gateway calls until the user asks.
    void listBotRoomLinks(this.options.storage, scope).then(rooms => {
      if (this.index !== index || !rooms.length) return;
      const doc = this.shell.ownerDocument, group = doc.createElement('optgroup');
      group.label = hermesGroupLabel;
      const names = new Map<string,number>();
      for (const {name} of rooms) names.set(name, (names.get(name) ?? 0) + 1);
      rooms.forEach((room,i) => {
        const option = doc.createElement('option');
        option.value = 'hermes-room-' + i;
        option.dataset.botRoomOption = '';
        option.title = room.name + ' · ' + room.ref.profile + ' · ' + room.ref.roomId;
        option.textContent = names.get(room.name)! > 1 ? option.title : room.name;
        this.entries.set(option, {scope,room});
        group.append(option);
      });
      index.group = group;
      this.attach();
    }).catch(() => {
      if (this.index !== index) return;
      // Keep ordinary sessions usable. The binding panel will retry the read and report the cause.
      const group = this.shell.ownerDocument.createElement('optgroup');
      group.label = hermesGroupLabel;
      const option = this.shell.ownerDocument.createElement('option');
      option.disabled = true; option.textContent = '无法读取已关联的群聊，请从「＋」选择「'+manageHermesGroupsLabel+'」重试';
      group.append(option); index.group = group; this.attach();
    });
  }
  private attach() {
    const group = this.index?.group;
    if (!group || group.parentElement === this.select) return;
    this.select.append(group);
    if (group.querySelector('[data-bot-room-option]')) this.select.disabled = false;
  }
  show(scope: RoomScope, title: string, initial: DockRoom | undefined, isCurrent: () => boolean,
       port: (current: () => boolean, signal: AbortSignal) => HermesBotRoomPort) {
    this.close();
    const controller = new AbortController();
    const key = roomScopeKey(scope);
    const drafts = this.drafts.get(key) ?? new Map<string,string>();
    const current = () => !controller.signal.aborted && !this.disposed && isCurrent();
    this.panel = { controller, current };
    try {
      mountHermesBotRooms(this.shell, {
        port: port(current, controller.signal), current, signal: controller.signal, pluginName: this.options.pluginName,
        invoker: initial ? this.select : this.shell.querySelector<HTMLElement>('[data-action=chat-actions-menu]'),
        memory: {storage:this.options.storage,scope:key},
        dock: { document: scope.workId === null, title, initialRoom: initial?.room, settings: this.options.settings, drafts },
        onClose: () => {
          if (!this.disposed && drafts.size) this.drafts.set(key,drafts);
          else this.drafts.delete(key);
          if (this.panel?.controller === controller) this.close();
        },
      });
    } catch (error) { this.close(); throw error; }
  }
  close() {
    const panel = this.panel;
    this.panel = undefined;
    panel?.controller.abort();
  }
  dispose() {
    this.disposed = true;
    this.drafts.clear();
    this.shell.removeEventListener('click', this.click);
    this.index = undefined;
    this.close();
  }
}
