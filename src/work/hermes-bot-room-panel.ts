import { markPluginRoot, scopePluginStyles } from '../plugin-identity.ts';
import { trapDialogKey } from './dialog-focus.ts';
import {
  botRoomRefKey, botRoomStoredText, validBotRoomText, type BotRoomChoice, type BotRoomDetail, type BotRoomMessage,
} from './hermes-bot-rooms.ts';

export type HermesBotRoomPort = {
  listLinked(): Promise<BotRoomChoice[]>;
  discover(): Promise<BotRoomChoice[]>;
  open(room: BotRoomChoice): Promise<BotRoomDetail>;
  link(room: BotRoomChoice, current: () => boolean): Promise<void>;
  unlink(room: BotRoomChoice, current: () => boolean): Promise<void>;
  send(room: BotRoomChoice, message: BotRoomMessage, current: () => boolean): Promise<void>;
};
type Options = {
  port: HermesBotRoomPort;
  current: () => boolean;
  onClose?: () => void;
  invoker?: HTMLElement | null;
  signal?: AbortSignal;
  pluginName?: string;
};
type Notice = { text: string; error?: boolean };
function messageOf(error: unknown) {
  if (error instanceof TypeError && /fetch|network/i.test(error.message)) return '无法连接本机 Bridge，请检查服务和连接地址。';
  if (error instanceof Error && error.name === 'AbortError') return '连接请求已中断，请检查本机 Bridge 后刷新。';
  return error instanceof Error ? error.message : '暂时无法完成操作，请稍后重试。';
}
const preDispatchCodes = new Set([
  'hermes_bots_auth', 'hermes_bots_invalid', 'hermes_bots_offline', 'hermes_bots_pending', 'hermes_bots_read_only',
  'hermes_bots_stale', 'hermes_bots_storage', 'hermes_bots_timeout', 'hermes_bots_unconfigured', 'hermes_bots_unsupported',
  'auth_failed', 'invalid_bridge_url', 'invalid_header_value', 'work_bot_not_dispatched',
]);
const readOnlyReasons: Record<string, string> = {
  driver_unavailable: '群聊驱动尚未就绪。请在 Hermes Desktop 中检查驱动，再刷新群聊。',
  send_unsupported: '当前 Gateway 提供群聊查看。发送消息需要支持群聊发送的 Gateway。',
  remote_authority: '此群聊由另一台 Gateway 托管。请在托管该群聊的 Gateway 发送消息。',
  pending_unavailable: 'Bridge 暂时无法读取本地发送记录。请检查 Bridge 的数据目录，再刷新群聊。',
};
const messageKinds = new Set(['message', 'message.user', 'message.member']);

/** The host owns the Work/Bridge scope. Each navigation also invalidates the previous room's operations. */
export function mountHermesBotRooms(host: HTMLElement, options: Options): () => void {
  const doc = host.ownerDocument, { port } = options;
  const invoker = options.invoker ?? doc.activeElement as HTMLElement | null;
  const drafts = new Map<string, string>();
  const attempts = new Map<string, BotRoomMessage & { fromDraft: boolean }>(), sending = new Set<string>();
  const sameMessage = (a: BotRoomMessage | undefined | null, b: BotRoomMessage) => a?.messageId === b.messageId && a.text === b.text;
  let revision = 0, disposed = false, expired = false;
  let linked: BotRoomChoice[] = [];

  function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
    const result = doc.createElement(tag);
    if (text !== undefined) result.textContent = text;
    if (className) result.className = className;
    return result;
  }

  const overlay = el('div', undefined, 'sac-bot-rooms');
  overlay.dataset.hermesBotRooms = '';
  markPluginRoot(overlay, options.pluginName);
  const style = el('style', scopePluginStyles(PANEL_CSS, options.pluginName));
  const dialog = el('section', undefined, 'sac-bot-dialog');
  dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true'); dialog.setAttribute('aria-label', 'Hermes Bot 群聊');
  const header = el('header'), title = el('h2', 'Hermes Bot 群聊');
  const close = el('button', '关闭'); close.type = 'button'; close.dataset.botRoomAction = 'close';
  header.append(title, close);
  const feedback = el('p', undefined, 'sac-bot-feedback'); feedback.setAttribute('role', 'status');
  const body = el('div', undefined, 'sac-bot-body');
  dialog.append(header, feedback, body); overlay.append(style, dialog); host.append(overlay);

  function finish(restore: boolean) {
    if (disposed) return;
    disposed = true; revision++; drafts.clear(); attempts.clear(); sending.clear(); linked = [];
    options.signal?.removeEventListener('abort', abort); overlay.remove();
    options.onClose?.();
    if (restore && invoker?.isConnected && options.current()) invoker.focus({ preventScroll: true });
  }
  const abort = () => finish(false);
  close.onclick = () => finish(true);
  dialog.addEventListener('keydown', event => trapDialogKey(event, dialog, false, () => finish(true)));
  options.signal?.addEventListener('abort', abort, { once: true });

  function notice(value?: Notice) {
    feedback.setAttribute('role', value?.error ? 'alert' : 'status');
    feedback.textContent = value?.text ?? '';
  }
  function page(heading: string, working = false) {
    const hadFocus = body.contains(doc.activeElement);
    const top = el('div', undefined, 'sac-bot-page-heading');
    const h = el('h3', heading); h.tabIndex = -1; top.append(h);
    body.replaceChildren(top); body.scrollTop = 0;
    body.setAttribute('aria-busy', String(working)); notice();
    if (hadFocus) h.focus({ preventScroll: true });
    return top;
  }
  const live = (ticket: number) => !disposed && !expired && revision === ticket && overlay.isConnected
    && !options.signal?.aborted && options.current();
  function check(ticket: number): boolean {
    if (live(ticket)) return true;
    if (!disposed && !expired && revision === ticket) {
      expired = true; revision++; drafts.clear(); attempts.clear(); sending.clear(); linked = [];
      page('群聊已关闭'); notice({ text: '工作区或连接已切换，请从当前工作区重新打开群聊。', error: true }); close.focus();
    }
    return false;
  }
  function button(action: string, label: string, run: () => void) {
    const control = el('button', label); control.type = 'button'; control.dataset.botRoomAction = action;
    const ticket = revision;
    control.onclick = () => {
      if (!control.disabled && dialog.contains(control) && check(ticket)) run();
    };
    return control;
  }
  function identity(room: BotRoomChoice) {
    const { profile, authorityGatewayId, authorityEpoch, connectionId, installId, roomId } = room.ref;
    const detail = el('details', undefined, 'sac-bot-identity'); detail.append(el('summary', '群聊身份'));
    detail.append(el('p', '连接 ' + connectionId + ' · 档案 ' + profile + ' · 安装 ' + installId),
      el('p', '托管网关 ' + authorityGatewayId + ' · 托管版本 ' + authorityEpoch + ' · 群聊 ' + roomId));
    return detail;
  }
  function roomRow(room: BotRoomChoice, actions: HTMLButtonElement[]) {
    const row = el('li', undefined, 'sac-bot-row'); row.dataset.botRoomId = room.ref.roomId;
    const info = el('div'); info.append(el('strong', room.name), el('small', room.ref.profile + ' · ' + room.ref.roomId), identity(room));
    const controls = el('div', undefined, 'sac-bot-actions'); controls.append(...actions);
    row.append(info, controls); return row;
  }
  const back = () => button('back', '返回已关联群聊', () => { void directory(); });

  async function directory(result?: Notice) {
    const ticket = ++revision;
    page('本工作区已关联的群聊', true);
    notice({ text: '正在读取本工作区的群聊关联…' });
    try {
      const rooms = await port.listLinked();
      if (!check(ticket)) return;
      linked = rooms;
      const top = page('本工作区已关联的群聊');
      top.append(button('discover', '关联已有群聊', () => { void discover(); }));
      if (rooms.length) {
        const list = el('ul', undefined, 'sac-bot-list');
        for (const room of rooms) list.append(roomRow(room, [
          button('open', '进入群聊', () => { void open(room); }),
          button('unlink', '移除关联', () => confirmUnlink(room)),
        ]));
        body.append(list);
      } else body.append(el('p', '本工作区尚未关联 Hermes Bot 群聊。'));
      notice(result);
    } catch (error) {
      if (!check(ticket)) return;
      page('本工作区已关联的群聊').append(button('refresh', '重新读取关联', () => { void directory(); }));
      notice({ text: messageOf(error), error: true });
    }
  }
  async function discover() {
    const ticket = ++revision;
    page('关联已有群聊', true).append(back()); notice({ text: '正在读取当前 Hermes 连接可访问的群聊…' });
    try {
      const rooms = await port.discover();
      if (!check(ticket)) return;
      const top = page('关联已有群聊'); top.append(back());
      const existing = new Set(linked.map(room => botRoomRefKey(room.ref)));
      const candidates = rooms.filter(room => !existing.has(botRoomRefKey(room.ref)));
      if (!candidates.length) {
        body.append(el('p', rooms.length ? '可访问的群聊均已关联到本工作区。' : '当前连接没有可关联的群聊。可在 Hermes Desktop 中检查群聊和档案。'));
      } else {
        const list = el('ul', undefined, 'sac-bot-list');
        for (const room of candidates) list.append(roomRow(room, [button('link', '关联到本工作区', () => { void changeLink(room, true); })]));
        body.append(list);
      }
      body.append(button('refresh', '重新查找', () => { void discover(); }));
    } catch (error) {
      if (!check(ticket)) return;
      page('关联已有群聊').append(back()); notice({ text: messageOf(error), error: true });
      body.append(button('refresh', '重新查找', () => { void discover(); }));
    }
  }
  function confirmUnlink(room: BotRoomChoice) {
    revision++;
    page('移除群聊关联');
    body.append(el('p', '从本工作区移除“' + room.name + '”的关联？群聊和消息仍保存在 Hermes。'), identity(room));
    const actions = el('div', undefined, 'sac-bot-actions');
    actions.append(button('cancel-unlink', '取消', () => { void directory(); }),
      button('confirm-unlink', '确认移除关联', () => { void changeLink(room, false); })); body.append(actions);
  }
  async function changeLink(room: BotRoomChoice, add: boolean) {
    const ticket = ++revision;
    page(room.name, true); notice({ text: add ? '正在核对群聊并保存关联…' : '正在移除本工作区的关联…' });
    try {
      if (add) await port.link(room, () => live(ticket));
      else await port.unlink(room, () => live(ticket));
      if (!check(ticket)) return;
      await directory({ text: add ? '已关联“' + room.name + '”。' : '已移除“' + room.name + '”的工作区关联。' });
    } catch (error) {
      if (check(ticket)) await directory({ text: messageOf(error), error: true });
    }
  }

  async function open(room: BotRoomChoice, result?: Notice) {
    const ticket = ++revision;
    const previousHistory = body.querySelector<HTMLElement>('.sac-bot-messages');
    const reading = previousHistory && previousHistory.scrollHeight - previousHistory.scrollTop - previousHistory.clientHeight > 4
      ? previousHistory.scrollTop : null;
    page(room.name, true).append(back()); notice({ text: '正在核对群聊身份、群成员和消息记录…' });
    try {
      const detail = await port.open(room);
      if (!check(ticket)) return;
      const key = botRoomRefKey(room.ref);
      if (botRoomRefKey(detail.room.ref) !== key) throw Error('群聊身份已变化，请重新核对关联。');
      const attempt = attempts.get(key);
      if (attempt && detail.events.some(event => event.kind === 'message.user' && event.clientMessageId === attempt.messageId
        && event.text === botRoomStoredText(attempt.text))) {
        retire(key, attempt); result = { text: '已在群聊记录中核对到原消息。' };
      }
      const top = page(detail.room.name);
      top.append(back(), button('refresh', '刷新群聊', () => { void open(room); }));
      body.append(identity(detail.room), memberList(detail), history(detail), composer(room, detail));
      const log = body.querySelector<HTMLElement>('.sac-bot-messages');
      if (log) log.scrollTop = reading ?? log.scrollHeight;
      notice(result);
    } catch (error) {
      if (!check(ticket)) return;
      page(room.name).append(back(), button('refresh', '重新读取群聊', () => { void open(room); }));
      notice({ text: [result?.text, messageOf(error)].filter(Boolean).join(' '), error: true });
      const key = botRoomRefKey(room.ref), attempt = attempts.get(key), text = attempt?.text ?? drafts.get(key);
      if (text) body.append(retainedText(attempt ? '上次发送结果待核对' : '未发送的草稿', text));
    }
  }
  function memberList(detail: BotRoomDetail) {
    const section = el('section', undefined, 'sac-bot-section'); section.append(el('h4', '群成员'));
    if (!detail.room.members.length) section.append(el('p', '群成员名单为空。'));
    else {
      const list = el('ul', undefined, 'sac-bot-members'); list.dataset.botRoomMembers = '';
      for (const member of detail.room.members) {
        const item = el('li');
        const handle = member.handle.startsWith('@') ? member.handle : '@' + member.handle;
        const source = member.target?.kind === 'peer' ? '远端档案 ' + member.target.profile : '档案 ' + member.profile;
        item.append(el('strong', member.name), el('small', handle + ' · ' + source)); list.append(item);
      }
      section.append(list);
    }
    return section;
  }
  function history(detail: BotRoomDetail) {
    const section = el('section', undefined, 'sac-bot-section'); section.dataset.botRoomHistory = '';
    section.append(el('h4', '消息记录'));
    if (detail.historyTruncated) section.append(el('p', '这里显示部分记录，可在 Hermes Desktop 查看完整群聊。', 'sac-bot-hint'));
    if (detail.events.length) {
      const list = el('ol', undefined, 'sac-bot-messages'); list.tabIndex = 0; list.setAttribute('aria-label', '群聊消息记录');
      for (const event of detail.events) {
        const item = el('li'), byline = el('div', undefined, 'sac-bot-byline');
        if (!messageKinds.has(event.kind)) byline.append(el('small', '群聊动态'));
        if (event.author) byline.append(el('strong', event.author));
        const when = new Date(event.createdAt);
        if (event.createdAt > 0 && Number.isFinite(when.getTime())) {
          const time = el('time', when.toLocaleString('zh-CN')); time.dateTime = when.toISOString(); byline.append(time);
        }
        item.append(byline, el('p', event.text || '此记录没有可显示的文本。')); list.append(item);
      }
      section.append(list);
    } else section.append(el('p', detail.historyTruncated ? '本次读取范围内没有可显示的消息。' : '群聊暂无消息。'));
    return section;
  }
  function retainedText(heading: string, text: string) {
    const item = el('div', undefined, 'sac-bot-retained'); item.append(el('h4', heading), el('blockquote', text)); return item;
  }
  function retire(key: string, accepted: BotRoomMessage) {
    const attempt = attempts.get(key);
    if (!attempt || !sameMessage(attempt, accepted)) return;
    attempts.delete(key);
    if (attempt.fromDraft && drafts.get(key) === accepted.text) drafts.delete(key);
  }
  function composer(room: BotRoomChoice, detail: BotRoomDetail) {
    const section = el('section', undefined, 'sac-bot-compose'), key = botRoomRefKey(room.ref);
    const local = attempts.get(key), pending = detail.pending ?? local;
    if (pending) {
      section.append(retainedText('上次发送结果待核对', pending.text));
      if (sending.has(key)) section.append(el('p', '正在等待原消息的发送结果。'));
      else if (detail.canSend) section.append(button('retry-send', '用原消息重试', () => { void send(room, pending, true); }));
      if (local && !sameMessage(local, pending)) section.append(retainedText('本窗口另有一条待核对消息', local.text));
    }
    if (!detail.canSend) {
      const reason = detail.readOnlyReason && Object.hasOwn(readOnlyReasons, detail.readOnlyReason)
        ? readOnlyReasons[detail.readOnlyReason] : '当前连接仅支持查看群聊。';
      section.append(el('p', reason));
    }
    const draft = drafts.get(key);
    if (!detail.canSend || pending) {
      if (draft && draft !== pending?.text && draft !== local?.text) section.append(retainedText('未发送的草稿', draft));
      return section;
    }
    if (sending.has(key)) { section.append(el('p', '正在等待原消息的发送结果。')); return section; }
    const label = el('label', '发送到“' + detail.room.name + '”');
    const field = el('textarea'); field.dataset.botRoomDraft = ''; field.rows = 3; field.maxLength = 65536;
    field.value = draft ?? ''; label.append(field);
    const submit = button('send', '发送消息', () => {
      if (validBotRoomText(field.value)) void send(room, { messageId: crypto.randomUUID(), text: field.value }, false);
    });
    submit.disabled = !validBotRoomText(field.value);
    const ticket = revision, hint = el('p', undefined, 'sac-bot-hint');
    field.oninput = () => {
      if (!dialog.contains(field) || !check(ticket)) return;
      if (field.value) drafts.set(key, field.value); else drafts.delete(key);
      submit.disabled = !validBotRoomText(field.value);
      hint.textContent = submit.disabled && botRoomStoredText(field.value) ? '请检查字符编码，并将消息缩短至 64 KiB 以内。' : '';
    };
    section.append(label, hint, submit); return section;
  }
  async function send(room: BotRoomChoice, message: BotRoomMessage, retry: boolean) {
    const key = botRoomRefKey(room.ref);
    if (sending.has(key)) return;
    const previous = attempts.get(key), own = !previous || sameMessage(previous, message);
    if (own) attempts.set(key, { ...message, fromDraft: previous?.fromDraft ?? !retry });
    sending.add(key);
    const ticket = ++revision; let result: Notice;
    page(room.name, true).append(back()); notice({ text: '正在提交群消息…' });
    try {
      await port.send(room, { messageId: message.messageId, text: message.text }, () => live(ticket));
      if (own) retire(key, message);
      result = { text: 'Hermes 已接收这条消息。' };
    } catch (error) {
      const code = (error as {code?: string} | null)?.code ?? '';
      // A pre-dispatch error on a retry says nothing about an earlier ambiguous dispatch.
      if (!disposed && !expired && options.current() && own && sameMessage(attempts.get(key), message)
        && (code === 'hermes_bots_send_refused' || (!retry && preDispatchCodes.has(code)))) {
        attempts.delete(key);
        if (!drafts.has(key)) drafts.set(key, message.text);
      }
      result = { text: messageOf(error), error: true };
    } finally { sending.delete(key); }
    if (!check(ticket)) return;
    await open(room, result);
  }

  if (options.signal?.aborted) abort();
  else if (check(revision)) { close.focus({ preventScroll: true }); void directory(); }
  return abort;
}

const PANEL_CSS = `
.sac-bot-rooms{position:fixed;inset:0;z-index:200;display:grid;place-items:center;padding:14px;background:rgba(0,0,0,.36)}
.sac-bot-dialog{box-sizing:border-box;display:flex;flex-direction:column;width:min(680px,100%);max-height:min(88vh,800px);min-width:0;border:1px solid var(--b3-border-color,#ddd);border-radius:12px;background:var(--b3-theme-background,#fff);color:var(--b3-theme-on-background,#222);box-shadow:var(--b3-dialog-shadow,0 12px 36px rgba(0,0,0,.18));font-size:14px;line-height:1.55;overflow-wrap:anywhere}
.sac-bot-dialog>header,.sac-bot-page-heading,.sac-bot-actions,.sac-bot-byline{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.sac-bot-dialog>header{padding:14px 18px;border-bottom:1px solid var(--b3-border-color,#ddd)}
.sac-bot-dialog h2,.sac-bot-dialog h3,.sac-bot-dialog h4,.sac-bot-dialog p{margin:0}
.sac-bot-dialog h2{flex:1;font-size:19px}.sac-bot-dialog h3{flex:1 1 190px;font-size:16px}.sac-bot-dialog h4{font-size:14px;margin-bottom:7px}
.sac-bot-dialog button,.sac-bot-dialog textarea{box-sizing:border-box;max-width:100%;font:inherit;color:inherit;border:1px solid var(--b3-border-color,#ddd);border-radius:6px;background:var(--b3-theme-surface,#f6f6f6);padding:5px 10px}
.sac-bot-dialog button,.sac-bot-dialog summary{cursor:pointer}.sac-bot-dialog button:disabled{opacity:.55;cursor:default}
.sac-bot-dialog button:focus-visible,.sac-bot-dialog summary:focus-visible,.sac-bot-dialog textarea:focus-visible{outline:2px solid var(--b3-theme-primary,#3676bc);outline-offset:2px}
.sac-bot-dialog button[data-bot-room-action=send],.sac-bot-dialog button[data-bot-room-action=link]{background:var(--b3-theme-primary,#3676bc);color:var(--b3-theme-on-primary,#fff)}
.sac-bot-body{padding:16px 18px;overflow:auto;overscroll-behavior:contain;min-height:0;min-width:0}
.sac-bot-page-heading{margin-bottom:12px}.sac-bot-body>p,.sac-bot-body>.sac-bot-actions{margin:10px 0}
.sac-bot-dialog .sac-bot-feedback{margin:10px 18px 0}.sac-bot-feedback:empty{display:none}.sac-bot-feedback[role=alert]{color:var(--b3-theme-error,#ad3131)}
.sac-bot-list,.sac-bot-members,.sac-bot-messages{list-style:none;margin:0;padding:0}
.sac-bot-row{display:flex;gap:12px;flex-wrap:wrap;align-items:start;padding:11px 0;border-top:1px solid var(--b3-border-color,#ddd)}
.sac-bot-row>div:first-child{flex:1 1 165px;min-width:0}
.sac-bot-dialog small,.sac-bot-identity,.sac-bot-byline time,.sac-bot-hint{font-size:12px;color:var(--b3-theme-on-surface,#666)}
.sac-bot-dialog small{display:block}.sac-bot-identity{margin-top:4px}.sac-bot-identity summary{width:fit-content}
.sac-bot-section,.sac-bot-compose{border-top:1px solid var(--b3-border-color,#ddd);margin-top:14px;padding-top:12px}
.sac-bot-members{display:flex;flex-wrap:wrap;gap:6px}.sac-bot-members li{padding:4px 9px;border-radius:6px;background:var(--b3-theme-surface,#f6f6f6)}
.sac-bot-messages{max-height:min(36vh,320px);overflow:auto;overscroll-behavior:contain;padding-right:4px}
.sac-bot-messages li{padding:8px 0}.sac-bot-messages li+li{border-top:1px solid var(--b3-border-color,#ddd)}
.sac-bot-messages p,.sac-bot-retained blockquote{white-space:pre-wrap}
.sac-bot-compose label{display:block;font-weight:600}.sac-bot-compose textarea{display:block;width:100%;min-height:64px;resize:vertical;margin:6px 0;font-weight:400;background:var(--b3-theme-background,#fff)}
.sac-bot-retained blockquote{margin:6px 0 9px;border-left:3px solid var(--b3-border-color,#ddd);padding-left:10px}
`;
