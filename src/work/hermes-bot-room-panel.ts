import type { HermesRoomTasks,RoomTaskPhase } from './room-tasks.ts';
import {RoomMemory,type RoomMemoryScope} from './room-memory.ts';
import type {BotRoomEvent,BotRoomTarget,RoomControl,RoomSkill,RoomSkillInput,RoomSkillResult} from './hermes-bot-rooms.ts';
import {mountRoomCommands} from './room-commands.ts';
import { markPluginRoot, scopePluginStyles } from '../plugin-identity.ts';
import { trapDialogKey } from './dialog-focus.ts';
import { readingTurns, renderReadingTurn } from './room-reading.ts';
import {
  botRoomRefKey, botRoomStoredText, validBotRoomText, type BotRoomChoice, type BotRoomDetail, type BotRoomListing, type BotRoomMessage,
} from './hermes-bot-rooms.ts';

export type HermesBotRoomPort = {
  roomTasks?:HermesRoomTasks;
  roomCurrent?:()=>boolean;
  listLinked(): Promise<BotRoomChoice[]>;
  discover(): Promise<BotRoomListing[]>;
  open(room: BotRoomChoice): Promise<BotRoomDetail>;
  follow?(room:BotRoomChoice,afterSeq:number,visible:()=>boolean):Promise<BotRoomDetail|{working:boolean}>;
  link(room: BotRoomChoice, current: () => boolean): Promise<void>;
  unlink(room: BotRoomChoice, current: () => boolean): Promise<void>;
  send(room: BotRoomChoice, message: BotRoomMessage, current: () => boolean): Promise<void>;
  skills?(room:BotRoomChoice,member:BotRoomTarget|null,current:()=>boolean):Promise<RoomSkill[]>;
  skill?(room:BotRoomChoice,input:RoomSkillInput,current:()=>boolean):Promise<RoomSkillResult>;
  control?(room:BotRoomChoice,input:RoomControl,current:()=>boolean):Promise<string>;
};
type Options = {
  port: HermesBotRoomPort;
  memory?:RoomMemoryScope;
  reading?:{
    draft?:string;
    start?:string;
    visit?:(room:BotRoomChoice,turn:string)=>void;
    capture?:(room:BotRoomChoice,event:BotRoomEvent,start:string)=>void;
  };
  current: () => boolean;
  dock?: { reader?: boolean; returnLabel?: string; document: boolean; title: string; initialRoom?: BotRoomChoice; settings: () => void; drafts: Map<string,string> };
  onClose?: () => void;
  invoker?: HTMLElement | null;
  signal?: AbortSignal;
  pluginName?: string;
};
type Notice = { text: string; error?: boolean; follow?:boolean };
function messageOf(error: unknown) {
  if (error instanceof TypeError && /fetch|network/i.test(error.message)) return '无法连接本机 Bridge，请检查服务和连接地址。';
  if (error instanceof Error && error.name === 'AbortError') return '连接请求已中断，请检查本机 Bridge 后刷新。';
  return error instanceof Error ? error.message : '暂时无法完成操作，请稍后重试。';
}
const preDispatchCodes = new Set([
  'hermes_bots_auth', 'hermes_bots_invalid', 'hermes_bots_offline', 'hermes_bots_pending', 'hermes_bots_read_only',
  'hermes_bots_stale', 'hermes_bots_storage', 'hermes_bots_timeout', 'hermes_bots_unconfigured', 'hermes_bots_unsupported',
  'auth_failed', 'invalid_bridge_url', 'invalid_header_value', 'work_bot_not_dispatched', 'hermes_bots_roster',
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
  const doc = host.ownerDocument, { port, dock } = options;
  const owner = dock?.document ? '本文档' : '本工作区';
  const invoker = options.invoker ?? doc.activeElement as HTMLElement | null;
  const drafts = dock?.drafts ?? new Map<string, string>();
  const attempts = new Map<string, BotRoomMessage & { fromDraft: boolean }>(), sending = new Set<string>();
  const sameMessage = (a: BotRoomMessage | undefined | null, b: BotRoomMessage) => a?.messageId === b.messageId && a.text === b.text;
  let revision = 0, disposed = false, expired = false;
  let followTimer:ReturnType<typeof setTimeout>|undefined;
  let linked: BotRoomChoice[] = [];
  let memory:RoomMemory|undefined;
  let memoryRoom='';
  let start=options.reading?.start,proposed=options.reading?.draft;
  function flushRoom(){
    clearTimeout(followTimer);followTimer=undefined;
    if(!memory)return;
    const key=memoryRoom,held=drafts.get(key);
    void memory.flush().then(()=>{
      // Persistent drafts need not be pinned in the dock for the rest of the session.
      if(held&&drafts.get(key)===held&&!attempts.has(key))drafts.delete(key);
    }).catch(()=>{});
    memory=undefined;memoryRoom='';
  }

  function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
    const result = doc.createElement(tag);
    if (text !== undefined) result.textContent = text;
    if (className) result.className = className;
    return result;
  }

  const overlay = el('div', undefined, dock ? 'sac-bot-dock' : 'sac-bot-rooms');
  overlay.dataset.hermesBotRooms = '';
  markPluginRoot(overlay, options.pluginName);
  const style = el('style', scopePluginStyles(PANEL_CSS, options.pluginName));
  const dialog = el('section', undefined, 'sac-bot-dialog');
  dialog.setAttribute('role', dock ? 'region' : 'dialog');
  if (!dock) dialog.setAttribute('aria-modal', 'true');
  const header = el('header'), title = el('h2', dock?.reader ? 'Hermes 群聊' : dock ? 'Hermes 房间' : 'Hermes Bot 群聊');
  dialog.setAttribute('aria-label', title.textContent!);
  const close = el('button', dock?.returnLabel ?? (dock?.reader ? '返回问答' : dock ? '返回对话' : '关闭')); close.type = 'button'; close.dataset.botRoomAction = 'close';
  const heading = el('div'); heading.append(title);
  if (dock) {
    const label = el('small', (dock.document ? '文档' : '工作区') + ' · ' + dock.title);
    label.title = label.textContent!; heading.append(label);
  }
  header.append(heading, close);
  const feedback = el('p', undefined, 'sac-bot-feedback'); feedback.setAttribute('role', 'status');
  const body = el('div', undefined, 'sac-bot-body');
  dialog.append(header, feedback, body); overlay.append(style, dialog); host.append(overlay);

  const project=port.roomTasks?.track(()=>!disposed&&!expired&&overlay.isConnected&&
    !options.signal?.aborted&&options.current()&&(port.roomCurrent?.()??true));

  function release() {
    project?.();
    flushRoom();
    // A submitted message belongs to the Bridge journal. Never restore it as a fresh editable draft.
    if (!dock) drafts.clear();
    else for (const [key,attempt] of attempts) {
      if (attempt.fromDraft && drafts.get(key) === attempt.text) drafts.delete(key);
    }
    attempts.clear(); sending.clear(); linked = [];
  }
  function finish(restore: boolean) {
    if (disposed) return;
    disposed = true; revision++; release();
    options.signal?.removeEventListener('abort', abort); overlay.remove();
    const focus = restore && invoker?.isConnected && options.current();
    options.onClose?.();
    if (focus) invoker?.focus({ preventScroll: true });
  }
  const abort = () => finish(false);
  close.onclick = () => finish(true);
  dialog.addEventListener('keydown', event => {
    if (!event.isComposing && (!dock || event.key === 'Escape')) trapDialogKey(event, dialog, false, () => finish(true));
  });
  options.signal?.addEventListener('abort', abort, { once: true });

  function notice(value?: Notice) {
    feedback.setAttribute('role', value?.error ? 'alert' : 'status');
    feedback.textContent = value?.text ?? '';
  }
  function page(heading: string, working = false, phase?:RoomTaskPhase) {
    project?.(heading,phase);
    flushRoom();
    const hadFocus = body.contains(doc.activeElement);
    const top = el('div', undefined, 'sac-bot-page-heading');
    const h = el('h3', heading); h.tabIndex = -1; top.append(h);
    body.replaceChildren(top); body.scrollTop = 0; delete body.dataset.conversation;
    body.setAttribute('aria-busy', String(working)); notice();
    if (hadFocus) h.focus({ preventScroll: true });
    return top;
  }
  const live = (ticket: number) => !disposed && !expired && revision === ticket && overlay.isConnected
    && !options.signal?.aborted && options.current();
  function check(ticket: number): boolean {
    if (live(ticket)) return true;
    if (!disposed && !expired && revision === ticket) {
      expired = true; revision++; release();
      page('群聊已关闭'); notice({ text: '文档、工作区或连接已切换，请重新打开群聊。', error: true }); close.focus();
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
  const shortDate = new Intl.DateTimeFormat('zh-CN', {month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
  function roomRow(room: BotRoomListing, actions: HTMLButtonElement[]) {
    const row = el('li', undefined, 'sac-bot-row'); row.dataset.botRoomId = room.ref.roomId;
    const info = el('div'); info.append(el('strong', room.name));
    if (dock) {
      const details = identity(room);
      const summary = details.querySelector('summary')!;
      summary.textContent = room.updatedAt
        ? (room.memberCount === undefined ? '' : room.memberCount + ' 位成员 · ') + shortDate.format(room.updatedAt) + ' 更新'
        : room.ref.profile + ' · ' + room.ref.roomId;
      summary.title = room.ref.profile + ' · ' + room.ref.roomId;
      if (room.updatedAt && duplicateNames.has(room.name)) info.append(el('small', summary.title));
      info.append(details);
    } else info.append(el('small', room.ref.profile + ' · ' + room.ref.roomId), identity(room));
    const controls = el('div', undefined, 'sac-bot-actions'); controls.append(...actions);
    row.append(info, controls); return row;
  }
  const duplicateNames = new Set<string>();
  function roomList(rooms: BotRoomListing[], actions: (room: BotRoomChoice) => HTMLButtonElement[]) {
    const seen = new Set<string>();
    duplicateNames.clear();
    for (const {name} of rooms) { if (seen.has(name)) duplicateNames.add(name); seen.add(name); }
    const list = el('ul', undefined, 'sac-bot-list');
    const empty = el('p', '没有匹配的房间，试试其他名称或房间 ID。', 'sac-bot-hint');
    const more = button('more', '显示更多', () => draw(limit + 30));
    let limit = 30, filtered = rooms;
    function draw(count: number) {
      limit = count;
      list.replaceChildren(...filtered.slice(0, limit).map(room => roomRow(room, actions(room))));
      empty.hidden = filtered.length > 0;
      more.hidden = filtered.length <= limit;
    }
    if (rooms.length > 5) {
      const input = el('input'); input.type = 'search'; input.placeholder = '搜索房间名称或 ID';
      input.setAttribute('aria-label', input.placeholder);
      input.oninput = () => {
        const query = input.value.trim().toLowerCase();
        filtered = rooms.filter(r => r.name.toLowerCase().includes(query) || r.ref.roomId.toLowerCase().includes(query));
        draw(30);
      };
      body.append(input);
    }
    body.append(list, empty, more);
    draw(30);
  }
  const back = () => button('back', dock ? '房间列表' : '返回已关联群聊', () => { void directory(); });
  const directoryTitle = dock ? '已绑定' : '本工作区已关联的群聊';
  const discoverTitle = dock?.reader ? '选择已有群聊' : dock ? '选择要绑定的房间' : '关联已有群聊';
  function connectionHelp() {
    if (dock) body.append(button('settings', 'Hermes 连接设置', () => { finish(false); dock.settings(); }));
  }

  async function directory(result?: Notice, firstVisit = false) {
    const ticket = ++revision;
    page(directoryTitle, true);
    notice({ text: '正在读取' + owner + '的房间…' });
    try {
      const rooms = await port.listLinked();
      if (!check(ticket)) return;
      linked = rooms;
      if (dock && firstVisit && !rooms.length) return discover();
      const top = page(directoryTitle);
      top.append(button('discover', dock ? '＋ 绑定房间' : discoverTitle, () => { void discover(); }));
      if (rooms.length) {
        roomList(rooms, room => [
          button('open', dock ? '进入' : '进入群聊', () => { void open(room); }),
          button('unlink', dock ? '解绑' : '移除关联', () => confirmUnlink(room)),
        ]);
      } else body.append(el('p', owner + '尚未关联 Hermes Bot 群聊。'));
      notice(result);
    } catch (error) {
      if (!check(ticket)) return;
      page(directoryTitle).append(button('refresh', '重新读取关联', () => { void directory(); }));
      notice({ text: messageOf(error), error: true });
    }
  }
  async function discover() {
    const ticket = ++revision;
    page(discoverTitle, true).append(back()); notice({ text: '正在读取当前 Hermes 连接可访问的群聊…' });
    try {
      const rooms = await port.discover();
      if (!check(ticket)) return;
      const top = page(discoverTitle);
      if (!dock || linked.length) top.append(back());
      const existing = new Set(linked.map(room => botRoomRefKey(room.ref)));
      const candidates = rooms.filter(room => !existing.has(botRoomRefKey(room.ref)));
      if (!candidates.length) {
        body.append(el('p', rooms.length ? '可访问的群聊均已关联到' + owner + '。' : '当前连接没有可关联的群聊。请在 Hermes 的同一档案中检查群聊。仅保存在旧版桌面端的群聊无法绑定。'));
        if (!rooms.length) connectionHelp();
      } else {
        if (dock?.reader) body.append(el('p', '绑定到本工作区，进入时不会发送原文或笔记。', 'sac-bot-hint'));
        else if (dock) body.append(el('p', '绑定到' + owner + '，之后可从会话列表直接进入。绑定时不会发送文档内容。', 'sac-bot-hint'));
        roomList(candidates, room => [button('link', dock?.reader ? '绑定并进入' : dock ? '绑定' : '关联到本工作区', () => { void changeLink(room, true); })]);
      }
      body.append(button('refresh', '重新查找', () => { void discover(); }));
    } catch (error) {
      if (!check(ticket)) return;
      page(discoverTitle).append(back()); notice({ text: messageOf(error), error: true });
      body.append(button('refresh', '重新查找', () => { void discover(); }));
      connectionHelp();
    }
  }
  function confirmUnlink(room: BotRoomChoice) {
    revision++;
    page('解除房间绑定');
    body.append(el('p', '从' + owner + '解绑“' + room.name + '”？会清除这个关联下的本机群聊草稿和阅读位置。群聊和消息仍保存在 Hermes。'), identity(room));
    const actions = el('div', undefined, 'sac-bot-actions');
    actions.append(button('cancel-unlink', '取消', () => { void directory(); }),
      button('confirm-unlink', '确认解绑', () => { void changeLink(room, false); })); body.append(actions);
  }
  async function changeLink(room: BotRoomChoice, add: boolean) {
    const ticket = ++revision;
    page(room.name, true); notice({ text: add ? '正在核对并绑定房间…' : '正在解除绑定…' });
    try {
      if (add) await port.link(room, () => live(ticket));
      else {
        await port.unlink(room, () => live(ticket));
        drafts.delete(botRoomRefKey(room.ref));
      }
      if (!check(ticket)) return;
      if (add && dock?.reader) return open(room);
      await directory({ text: (add ? '已绑定“' : '已解绑“') + room.name + '”。' });
    } catch (error) {
      if (check(ticket)) await directory({ text: messageOf(error), error: true });
    }
  }

  async function open(room: BotRoomChoice, result?: Notice) {
    const ticket = ++revision;
    const previousHistory = body.querySelector<HTMLElement>('.sac-bot-messages');
    const reading = previousHistory && previousHistory.scrollHeight - previousHistory.scrollTop - previousHistory.clientHeight > 4
      ? previousHistory.scrollTop : null;
    const key=botRoomRefKey(room.ref);
    const checking=sending.has(key)?'sending':attempts.has(key)?'pending':result?.follow?'waiting':undefined;
    page(room.name, true, checking).append(back()); notice({ text: '正在核对群聊身份、群成员和消息记录…' });
    try {
      const roomStore = options.memory && new RoomMemory(options.memory,botRoomRefKey(room.ref),e=>{
        if(live(ticket)) notice({text:messageOf(e),error:true});
      });
      let readError='';
      const [detail,saved] = await Promise.all([port.open(room),roomStore?.read().catch(e=>{readError=messageOf(e);return undefined;})]);
      if (!check(ticket)) return;
      if (botRoomRefKey(detail.room.ref) !== key) throw Error('群聊身份已变化，请重新核对关联。');
      const attempt = attempts.get(key);
      if (attempt && detail.events.some(event => event.kind === 'message.user' && event.clientMessageId === attempt.messageId
        && event.text === botRoomStoredText(attempt.text))) {
        retire(key, attempt); result = { text: '已在群聊记录中核对到原消息。' };
      }
      const phase = sending.has(key)?'sending':detail.pending||attempts.has(key)?'pending':
        detail.activity?.working||result?.follow&&detail.activity&&port.follow?'waiting':undefined;
      const top = page(detail.room.name,false,phase);
      if(saved){
        memory=roomStore;memoryRoom=key;
        if(!attempts.has(key)){
          if(saved.draft)drafts.set(key,saved.draft);
          else drafts.delete(key);
        }
      }
      top.append(back(), button('refresh', dock ? '刷新' : '刷新群聊', () => { void open(room); }));
      if (dock) {
        body.dataset.conversation = '';
        const group = el('details', undefined, 'sac-bot-roster');
        group.append(el('summary', '群成员 · ' + detail.room.members.length), memberList(detail), identity(detail.room));
        body.append(group);
      } else body.append(identity(detail.room), memberList(detail));
      const editor = composer(room, detail), compose = editor.section;
      const target=start;start=undefined;
      body.append(history(detail,editor,target??saved?.turn,target!==undefined&&target!==saved?.turn?0:saved?.offset),compose);
      if(readError)compose.prepend(el('p','草稿无法恢复。'+readError,'sac-bot-hint'));
      const log = body.querySelector<HTMLElement>('.sac-bot-messages');
      if (log) log.scrollTop = reading ?? log.scrollHeight;
      notice(result);
      if(editor.field&&detail.activity&&(result?.follow||detail.activity.working))followReplies(room,detail,editor,ticket);
    } catch (error) {
      if (!check(ticket)) return;
      page(room.name,false,attempts.has(key)?'pending':undefined).append(back(), button('refresh', '重新读取群聊', () => { void open(room); }));
      notice({ text: [result?.text, messageOf(error)].filter(Boolean).join(' '), error: true });
      const attempt = attempts.get(key), text = attempt?.text ?? drafts.get(key);
      if (text) body.append(retainedText(attempt ? '上次发送结果待核对' : '未发送的草稿', text));
    }
  }
  // Follow only a live discussion for one minute. Unchanged polls read the
  // driver cursor, never the log. Leave the composer and reading view intact.
  function followReplies(room:BotRoomChoice,detail:BotRoomDetail,editor:ReturnType<typeof composer>,ticket:number){
    const field=editor.field!;
    const delays=[1500,3000,5500,10000,16000,24000];
    const visible=()=>live(ticket)&&field.isConnected&&!doc.hidden&&
      (field.getClientRects().length>0||editor.section.getClientRects().length>0);
    const follow=port.follow;
    if(!follow)return;
    async function poll(index:number){
      if(!visible()||!detail.activity||!follow){if(live(ticket))project?.();return;}
      try{
        const next=await follow(room,detail.activity.seq,visible);
        if(!visible()){if(live(ticket))project?.();return;}
        if('working' in next){
          detail.activity.working=next.working;
          if(next.working)detail.controls={...detail.controls,stop:true};
          else if(detail.controls)delete detail.controls.stop;
        }else{
          const previous=body.querySelector<HTMLElement>('[data-bot-room-history]');
          const log=previous?.querySelector<HTMLElement>('.sac-bot-messages');
          const sameRoom=JSON.stringify(next.room)===JSON.stringify(detail.room);
          if(!next.activity||!next.canSend||next.pending||!sameRoom){
            project?.(room.name,sameRoom&&next.pending?'pending':undefined);
            notice({text:'群聊状态有变化，请刷新后查看。'});return;
          }
          if(!previous||log?.hidden||previous.contains(doc.activeElement)||
             (log&&log.scrollHeight-log.scrollTop-log.clientHeight>4)){
            project?.(room.name,'refresh');
            notice({text:'有新消息，刷新可查看。'});return;
          }
          Object.assign(detail,{activity:next.activity,controls:next.controls,events:next.events,historyTruncated:next.historyTruncated});
          const fresh=history(detail,editor);
          previous.replaceWith(fresh);
          const messages=fresh.querySelector<HTMLElement>('.sac-bot-messages');
          if(messages)messages.scrollTop=messages.scrollHeight;
        }
        // When the existing follow window ends, avoid presenting an old
        // working flag as a live job. No additional driver reads are needed.
        project?.(room.name,detail.activity.working?(index+1<delays.length?'waiting':'refresh'):undefined);
        field.dispatchEvent(new doc.defaultView!.Event('room-status'));
        if((detail.activity.working||index===0)&&index+1<delays.length)
          followTimer=setTimeout(()=>void poll(index+1),delays[index+1]);
      }catch{if(live(ticket))project?.(room.name,'refresh');if(visible())notice({text:'未能更新回复，可稍后刷新群聊。'});}
    }
    followTimer=setTimeout(()=>void poll(0),delays[0]);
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
  function history(detail: BotRoomDetail, editor: ReturnType<typeof composer>, last?:string, offset=0) {
    const {field, relay}=editor;
    const journal=memory;
    const section = el('section', undefined, 'sac-bot-section'); section.dataset.botRoomHistory = '';
    section.append(el('h4', '消息记录'));
    if (detail.historyTruncated) section.append(el('p', '这里显示部分记录，可在 Hermes Desktop 查看完整群聊。', 'sac-bot-hint'));
    if (detail.events.length) {
      const list = el('ol', undefined, 'sac-bot-messages'); list.tabIndex = 0; list.setAttribute('aria-label', '群聊消息记录');
      // Delegate across all pages and turns. Keep transcripts out of DOM attributes.
      const quotes = new WeakMap<EventTarget,BotRoomEvent>();
      if (relay) {
        section.onmousedown = e => {
          if(e.button===0 && e.target && quotes.has(e.target) && !doc.getSelection()?.isCollapsed) e.preventDefault();
        };
        section.onclick = e => {
          const source = e.target && quotes.get(e.target);
          if (!source || !section.isConnected) return;
          const selection = doc.getSelection();
          const post = (e.target as HTMLElement).closest('li,article');
          // Only quote a selection verbatim inside this message. Never borrow
          // selected text from an adjacent document or another room.
          const excerpt = selection && !selection.isCollapsed && post?.contains(selection.anchorNode)
            && post.contains(selection.focusNode) ? selection.toString().trim() : '';
          relay(source,excerpt && source.text.includes(excerpt) ? excerpt : undefined);
        };
      }
      function offerReply(host:HTMLElement, event:BotRoomEvent) {
        if (!relay || !messageKinds.has(event.kind) || !event.text.trim()) return;
        const control = el('button','引用回复');
        control.type='button'; control.dataset.botRoomAction='quote';
        control.title='引用选段或整条消息，可选成员接力或使用技能';
        control.setAttribute('aria-label','引用回复'+(event.author ? ' · '+event.author : ''));
        quotes.set(control,event);
        host.append(control);
      }
      let first=detail.events.length;
      const earlier=button('earlier','更早消息',()=>appendBatch(60));
      const formatter=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'});
      function appendBatch(size:number){
        const before=list.scrollHeight,from=Math.max(0,first-size);
        const fragment=doc.createDocumentFragment();
        for(const event of detail.events.slice(from,first)){
          const item = el('li'), byline = el('div', undefined, 'sac-bot-byline');
          if (!messageKinds.has(event.kind)) byline.append(el('small', '群聊动态'));
          if (event.author) byline.append(el('strong', event.author));
          const when = new Date(event.createdAt);
          if (event.createdAt > 0 && Number.isFinite(when.getTime())) {
            const time = el('time', formatter.format(when)); time.dateTime = when.toISOString(); byline.append(time);
          }
          offerReply(byline,event);
          item.append(byline, el('p', event.text || '此记录没有可显示的文本。')); fragment.append(item);
        }
        list.prepend(fragment);first=from;earlier.hidden=!first;
        if(before)list.scrollTop+=list.scrollHeight-before;
      }
      appendBatch(36);
      const turns = readingTurns(detail.events);
      if (turns.length && detail.events.some(e => e.kind === 'message.member')) {
        const bar = el('div', undefined, 'sac-bot-turn-bar');
        const view = el('div', undefined, 'sac-bot-reading');
        view.tabIndex = 0; view.setAttribute('aria-label', '本轮讨论');
        const resume=last?turns.findIndex(t=>t[0].id===last):-1;
        let index = resume<0?turns.length-1:resume, scroll = 0;
        let savedOffset=resume<0?0:offset;
        function log() {
          if(!view.hidden)savedOffset=view.scrollTop;
          view.hidden = true; list.hidden = false; earlier.hidden=!first; view.replaceChildren();
          if(last||view.dataset.visited)journal?.edit({turn:'',offset:0});
          options.reading?.visit?.(detail.room,'');
          const read = button('read-turns', '接着读', () => {
            scroll = list.scrollTop; turn(savedOffset);
          });
          read.title = '按轮查看不同成员的回应，接续上次位置';
          bar.replaceChildren(el('small', '最近消息'), read);
          list.scrollTop = scroll;
        }
        function turn(y=0) {
          view.dataset.visited='true';
          list.hidden = earlier.hidden = true; view.hidden = false;
          const items = turns[index];
          const prev = button('previous-turn','上一轮',()=>{index--;turn();});
          const next = button('next-turn','下一轮',()=>{index++;turn();});
          prev.disabled = index === 0; next.disabled = index === turns.length - 1;
          const count = el('small', turns.length === 1 ? '最近一轮' : (index+1)+' / '+turns.length);
          bar.replaceChildren(...(turns.length === 1 ? [count] : [prev,count,next]),button('show-log','消息记录',log));
          const jump = renderReadingTurn(view,items,field ? question => {
            const quote = button('quote-question','引用问题到草稿',()=>{
              if(field.readOnly)return;
              const line = '「'+question+'」';
              if (!field.value.includes(line)) {
                const value = (field.value ? field.value+'\n\n' : '')+line+'\n';
                if (!validBotRoomText(value)) { notice({text:'草稿太长，请先缩短内容。',error:true}); return; }
                field.value = value; field.dispatchEvent(new doc.defaultView!.Event('input', {bubbles:true}));
              }
              field.style.height = Math.max(field.offsetHeight,field.scrollHeight+2)+'px';
              field.focus(); field.setSelectionRange(field.value.length,field.value.length);
            });
            quote.title = question;
            return quote;
          } : undefined);
          if (jump) bar.append(jump);
          if(relay||options.reading?.capture){
            const posts=view.querySelectorAll<HTMLElement>('article');
            items.forEach((event,i)=>{
              offerReply(posts[i],event);
              if(options.reading?.capture) posts[i]?.append(button('keep','记下这条',()=>options.reading?.capture?.(detail.room,event,items[0].id)));
            });
          }
          const id=items[0].id;
          view.onscroll=()=>{if(view.isConnected&&!view.hidden)journal?.edit({turn:id,offset:Math.max(0,view.scrollTop)});};
          journal?.edit({turn:id,offset:y});
          options.reading?.visit?.(detail.room,id);
          view.scrollTop=y;
          if(y)doc.defaultView?.requestAnimationFrame?.(()=>{if(view.isConnected&&turns[index]===items&&!view.hidden)view.scrollTop=y;});
          view.focus({preventScroll:true});
        }
        section.append(bar,view);
        if(resume>=0)turn(offset);else{
          log();
          if(last)section.append(el('small','原讨论不在近期消息中，已显示最近消息。'));
        }
      }else options.reading?.visit?.(detail.room,'');
      section.append(earlier,list);
    } else {
      options.reading?.visit?.(detail.room,'');
      section.append(el('p', detail.historyTruncated ? '本次读取范围内没有可显示的消息。' : '群聊暂无消息。'));
    }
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
      return {section};
    }
    if (sending.has(key)) { section.append(el('p', '正在等待原消息的发送结果。')); return {section}; }
    const label = el('label'), destination=el('span');
    const field = el('textarea'); field.dataset.botRoomDraft = ''; field.rows = 3; field.maxLength = 65536;
    field.value = draft ?? ''; label.append(destination,field);
    const submit = el('button', '发送消息');submit.type='button';submit.dataset.botRoomAction='send';
    const ticket = revision, hint = el('p', undefined, 'sac-bot-hint');
    field.oninput = () => {
      if (field.readOnly || !dialog.contains(field) || !check(ticket)) return;
      if (field.value) drafts.set(key, field.value); else drafts.delete(key);
      if(field.value.length<=65536)memory?.edit({draft:field.value});
    };
    section.append(label,hint);
    if(proposed&&dock?.initialRoom&&botRoomRefKey(dock.initialRoom.ref)===key){
      const clip=proposed;
      const insert=()=>{if(field.readOnly)return;field.value=[field.value,clip].filter(Boolean).join('\n\n');proposed=undefined;field.dispatchEvent(new doc.defaultView!.Event('input'));};
      if(!field.value){field.value=clip;proposed=undefined;drafts.set(key,clip);memory?.edit({draft:clip});}
      else if(!field.value.includes(clip)){
        const append=button('append','追加阅读选段',()=>{if(validBotRoomText(field.value+'\n\n'+clip)){insert();append.remove();}else hint.textContent='请先缩短草稿。';});
        section.prepend(append);
      }
    }
    const relay=mountRoomCommands({field,submit,hint,destination,port,room,detail,current:()=>check(ticket),
      post:(text,targets)=>void send(room,{messageId:crypto.randomUUID(),text,...(targets?{targets}:{})},false),
      reopen:text=>void open(room,text?{text,follow:true}:undefined)});
    return {section,field,relay};
  }
  async function send(room: BotRoomChoice, message: BotRoomMessage, retry: boolean) {
    const key = botRoomRefKey(room.ref);
    if (sending.has(key)) return;
    const store=memory;
    if(store&&!retry){
      const ticket=revision;
      const field=body.querySelector<HTMLTextAreaElement>('[data-bot-room-draft]');
      const composer=field?.closest('.sac-bot-compose');
      const checking=el('p','正在核对草稿…','sac-bot-compose');
      checking.setAttribute('role','status');
      sending.add(key);
      if(field)field.readOnly=true;
      composer?.replaceWith(checking);
      try{
        await store.beforeSend();
        if(!live(ticket)){store.edit({draft:message.text});await store.flush();return;}
      }catch(e){
        if(live(ticket)){
          if(composer)checking.replaceWith(composer);
          if(field){field.readOnly=false;field.focus({preventScroll:true});}
          notice({text:messageOf(e)+' 本次没有发送。',error:true});
        }
        return;
      }finally{sending.delete(key);}
    }
    const previous = attempts.get(key), own = !previous || sameMessage(previous, message);
    if (own) attempts.set(key, { ...message, fromDraft: previous?.fromDraft ?? !retry });
    sending.add(key);
    const ticket = ++revision; let result: Notice;
    page(room.name, true, 'sending').append(back()); notice({ text: '正在提交群消息…' });
    try {
      await port.send(room, { messageId: message.messageId, text: message.text, ...(message.targets?{targets:message.targets}:{}) }, () => live(ticket));
      if (own) retire(key, message);
      result = { text: 'Hermes 已接收这条消息。', follow:true };
    } catch (error) {
      const code = (error as {code?: string} | null)?.code ?? '';
      // A pre-dispatch error on a retry says nothing about an earlier ambiguous dispatch.
      if (!disposed && !expired && options.current() && own && sameMessage(attempts.get(key), message)
        && (code === 'hermes_bots_send_refused' || (!retry && preDispatchCodes.has(code)))) {
        attempts.delete(key);
        if (!drafts.has(key)) drafts.set(key, message.text);
        if(store&&!retry){store.edit({draft:message.text});await store.flush().catch(()=>{});}
      }
      result = { text: messageOf(error), error: true };
    } finally { sending.delete(key); }
    if (!check(ticket)) return;
    await open(room, result);
  }

  if (options.signal?.aborted) abort();
  else if (check(revision)) {
    close.focus({ preventScroll: true });
    if (dock?.initialRoom) void open(dock.initialRoom);
    else void directory(undefined, true);
  }
  return abort;
}

const PANEL_CSS = `
.sac-bot-rooms{position:fixed;inset:0;z-index:200;display:grid;place-items:center;padding:14px;background:var(--b3-mask-background,color-mix(in srgb,var(--b3-theme-on-background,CanvasText) 35%,transparent))}
.sac-bot-dialog{
  --room-paper:var(--b3-theme-background,Canvas);
  --room-ink:var(--b3-theme-on-background,CanvasText);
  --room-accent:var(--b3-theme-primary,Highlight);
  --room-error:var(--b3-theme-error,var(--b3-card-error-color,var(--room-ink)));
  --room-surface:var(--b3-theme-surface,color-mix(in srgb,var(--room-ink) 6%,var(--room-paper)));
  --room-label:var(--b3-theme-on-surface,color-mix(in srgb,var(--room-ink) 68%,var(--room-paper)));
  --room-line:var(--b3-border-color,color-mix(in srgb,var(--room-ink) 14%,transparent));
  --room-wash:var(--b3-theme-primary-lightest,color-mix(in srgb,var(--room-accent) 11%,var(--room-paper)));
  box-sizing:border-box;display:flex;flex-direction:column;width:min(680px,100%);max-height:min(88vh,800px);min-width:0;border:1px solid var(--room-line);border-radius:12px;background:var(--room-paper);color:var(--room-ink);box-shadow:var(--b3-dialog-shadow,0 12px 36px color-mix(in srgb,var(--room-ink) 18%,transparent));font-size:14px;line-height:1.55;overflow-wrap:anywhere}
.sac-bot-dialog>header,.sac-bot-page-heading,.sac-bot-actions,.sac-bot-byline{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.sac-bot-dialog>header{padding:14px 18px;border-bottom:1px solid var(--room-line)}
.sac-bot-dialog h2,.sac-bot-dialog h3,.sac-bot-dialog h4,.sac-bot-dialog p{margin:0}
.sac-bot-dialog>header>div{flex:1;min-width:0}.sac-bot-dialog h2{font-size:19px}.sac-bot-dialog h3{flex:1 1 190px;font-size:16px}.sac-bot-dialog h4{font-size:14px;margin-bottom:7px}
.sac-bot-dialog button,.sac-bot-dialog textarea{box-sizing:border-box;max-width:100%;font:inherit;color:inherit;border:1px solid var(--room-line);border-radius:6px;background:var(--room-surface);padding:5px 10px}
.sac-bot-dialog button,.sac-bot-dialog summary{cursor:pointer}.sac-bot-dialog button:disabled{opacity:.55;cursor:default}
.sac-bot-dialog button:focus-visible,.sac-bot-dialog summary:focus-visible,.sac-bot-dialog textarea:focus-visible{outline:2px solid var(--room-accent);outline-offset:2px}
.sac-bot-dialog button[data-bot-room-action=send],.sac-bot-dialog button[data-bot-room-action=link]{background:var(--room-accent);color:var(--b3-theme-on-primary,HighlightText)}
.sac-bot-body{padding:16px 18px;overflow:auto;overscroll-behavior:contain;min-height:0;min-width:0}
.sac-bot-page-heading{margin-bottom:12px}.sac-bot-body>p,.sac-bot-body>.sac-bot-actions{margin:10px 0}
.sac-bot-dialog .sac-bot-feedback{margin:10px 18px 0}.sac-bot-feedback:empty{display:none}.sac-bot-feedback[role=alert]{color:var(--room-error)}
.sac-bot-list,.sac-bot-members,.sac-bot-messages{list-style:none;margin:0;padding:0}
.sac-bot-body input[type=search]{box-sizing:border-box;display:block;width:100%;font:inherit;border:1px solid var(--room-line);border-radius:8px;padding:6px 9px;margin:6px 0 12px;background:var(--room-surface);color:inherit}
.sac-bot-body input[type=search]:focus{outline:2px solid var(--room-accent)}
.sac-bot-dialog :is(input,textarea)::placeholder{color:color-mix(in srgb,var(--room-ink) 62%,var(--room-paper));opacity:1}
.sac-bot-body>[hidden]{display:none!important}
.sac-bot-row{display:flex;gap:12px;flex-wrap:wrap;align-items:start;padding:11px 0;border-top:1px solid var(--room-line)}
.sac-bot-row>div:first-child{flex:1 1 165px;min-width:0}
.sac-bot-dialog small,.sac-bot-identity,.sac-bot-byline time,.sac-bot-hint{font-size:12px;color:var(--room-label)}
.sac-bot-dialog small{display:block}.sac-bot-identity{margin-top:4px}.sac-bot-identity summary{width:fit-content}
.sac-bot-section,.sac-bot-compose{border-top:1px solid var(--room-line);margin-top:14px;padding-top:12px}
.sac-bot-members{display:flex;flex-wrap:wrap;gap:6px}.sac-bot-members li{padding:4px 9px;border-radius:6px;background:var(--room-surface)}
.sac-bot-messages{max-height:min(36vh,320px);overflow:auto;overscroll-behavior:contain;padding-right:4px}
.sac-bot-messages li{padding:8px 0}.sac-bot-messages li+li{border-top:1px solid var(--room-line)}
.sac-bot-dialog button[data-bot-room-action=quote]{border:0;background:transparent;color:var(--room-accent);font-size:12px;line-height:1.5;padding:3px 6px}
.sac-bot-byline [data-bot-room-action=quote]{margin-left:auto}
.sac-bot-dialog button[data-bot-room-action=quote]:hover{background:var(--room-surface)}
.sac-bot-messages p,.sac-bot-retained blockquote{white-space:pre-wrap}
.sac-bot-compose label{display:block;font-weight:600}.sac-bot-compose textarea{display:block;width:100%;min-height:64px;resize:vertical;margin:6px 0;font-weight:400;background:var(--room-paper)}
.sac-bot-retained blockquote{margin:6px 0 9px;border-left:3px solid var(--room-line);padding-left:10px}
.sac-bot-turn-bar{display:flex;align-items:center;flex-wrap:wrap;gap:4px;margin-bottom:4px}
.sac-bot-turn-bar button{font-size:12px;padding:4px 6px;min-height:26px}
.sac-bot-turn-bar button:last-of-type{margin-left:auto;color:var(--room-accent);background:var(--room-wash)}
.sac-bot-turn-bar .sac-bot-jump{width:100%;min-width:0;box-sizing:border-box;font-size:12px;padding:4px 7px;border-radius:7px;color:inherit;background:var(--room-surface);border:0;cursor:pointer;text-overflow:ellipsis}
.sac-bot-reading{max-height:min(42vh,390px);overflow:auto;overscroll-behavior:contain;user-select:text;-webkit-user-select:text;line-height:1.7;font-size:14px}
.sac-bot-reading article{padding:10px 4px;white-space:pre-wrap}
.sac-bot-reading article+article{border-top:1px solid var(--room-line)}
.sac-bot-reading article>strong{color:var(--room-accent);font-size:12px}
.sac-bot-reading article[data-reader-post]{background:var(--room-surface);border-radius:9px;padding:9px 12px;margin-bottom:6px}
.sac-bot-reading article[data-reader-post]+article{border:0}
.sac-bot-reading h5{font-size:14px;line-height:1.6;margin:8px 0 4px}
.sac-bot-reading article p{margin:5px 0}
.sac-bot-reading :is(h5,strong):focus{outline:none;background:var(--room-wash)}
.sac-bot-comparison{overflow:auto;max-width:100%;margin:10px 0}
.sac-bot-comparison table{width:100%;border-spacing:0;font-size:13px;text-align:left;line-height:1.55}
.sac-bot-comparison :is(th,td){padding:6px;min-width:5em;white-space:normal;vertical-align:top;border-bottom:1px solid var(--room-line)}
.sac-bot-comparison th{background:var(--room-surface);font-weight:600}
.sac-bot-reading button{margin:3px 0;color:var(--room-accent)}
.sac-bot-dock .sac-bot-reading{max-height:none}
.sac-bot-dock .sac-bot-turn-bar{flex:none;flex-wrap:wrap}
.sac-bot-dock .sac-bot-turn-bar button{padding:3px 6px}
.hwb-chat:has(>.sac-bot-dock)>:not(.sac-bot-dock){display:none!important}
.sac-bot-dock{display:flex;flex:1 1 0;min-height:0}
.sac-bot-dock .sac-bot-dialog{width:100%;max-height:none;border:none;box-shadow:none;border-radius:0;font-size:13px}
.sac-bot-dock .sac-bot-dialog>header{padding:4px 3px 10px}
.sac-bot-dock header small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sac-bot-dock h2{font-size:16px;font-weight:650}
.sac-bot-dock .sac-bot-page-heading{gap:4px;margin-bottom:8px}
.sac-bot-dock h3{font-size:14px;flex-basis:104px}
.sac-bot-dock button{font-size:12px;font-weight:500;border:0;border-radius:7px;padding:5px 9px;min-height:28px}
.sac-bot-dock button:hover{filter:brightness(.95)}
.sac-bot-dock button:disabled{cursor:default}
.sac-bot-dock button:is([data-bot-room-action=open],[data-bot-room-action=discover]){color:var(--room-accent);background:var(--room-wash)}
.sac-bot-dock button:is([data-bot-room-action=unlink],[data-bot-room-action=back],[data-bot-room-action=settings]){color:var(--room-label);background:transparent}
.sac-bot-dock button[data-bot-room-action=confirm-unlink]{color:var(--room-error)}
.sac-bot-dock .sac-bot-body{padding:12px 3px 3px;flex:1 1 auto}
.sac-bot-dock .sac-bot-row{align-items:center;gap:6px;padding:12px 0}
.sac-bot-dock .sac-bot-row>div:first-child{flex-basis:118px}
.sac-bot-dock .sac-bot-identity summary{max-width:100%;text-overflow:ellipsis;overflow:hidden;white-space:nowrap}
.sac-bot-dock .sac-bot-actions{gap:2px}
.sac-bot-dock .sac-bot-feedback{margin:8px 3px 0;font-size:12px;max-height:24%;overflow:auto}
.sac-bot-dock [data-conversation]{display:flex;flex-direction:column}
.sac-bot-dock [data-conversation]>:not([data-bot-room-history]){flex:none}
.sac-bot-dock .sac-bot-roster{font-size:12px;color:var(--room-label);max-height:24cqh;overflow:auto}
.sac-bot-dock :is(.sac-bot-roster,[data-bot-room-history]) h4{display:none}
.sac-bot-dock .sac-bot-section{margin-top:7px;padding-top:7px}
.sac-bot-dock [data-bot-room-history]{display:flex;flex-direction:column;flex:1 1 0;min-height:134px}
.sac-bot-dock .sac-bot-messages{max-height:none;user-select:text;-webkit-user-select:text}
.sac-bot-dock .sac-bot-byline{color:var(--room-accent);font-size:12px}
.sac-bot-dock .sac-bot-messages p{font-size:14px;margin-top:5px;line-height:1.65}
.sac-bot-dock .sac-bot-compose{margin-top:8px;padding-top:8px}
.sac-bot-dock .sac-bot-compose label{font-size:12px;font-weight:500}
.sac-bot-dock .sac-bot-compose textarea{font-size:14px;line-height:1.5;min-height:48px;max-height:max(60px,22cqh);border-radius:9px}
.sac-bot-compose{position:relative}
.sac-room-relay{font-size:12px}
.sac-room-relay>div{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.sac-room-relay>div>strong{flex:1;min-width:0;text-overflow:ellipsis;white-space:nowrap;overflow:hidden}
.sac-room-relay select{min-width:120px;flex:1;max-width:100%;color:inherit;font:inherit;text-overflow:ellipsis;border-radius:6px;padding:5px;background:var(--room-surface);border:0}
.sac-room-relay [data-bot-room-action=insert-quote]{color:var(--room-accent);font-weight:600}
.sac-room-relay button[hidden],.sac-bot-compose :is(label,.sac-room-tools,.sac-room-menu,.sac-room-result)[hidden],.sac-bot-compose .sac-bot-hint:empty{display:none!important}
.sac-room-tools,.sac-room-result>div{display:flex;align-items:center;gap:5px}
.sac-bot-compose .sac-room-tools{margin-top:5px}
.sac-bot-compose .sac-room-tools button:not([data-bot-room-action]),.sac-bot-compose .sac-room-result button{font-weight:600;background:transparent;border:0;color:var(--room-accent);padding:4px 8px;min-width:28px;line-height:1.4}
.sac-bot-compose .sac-room-tools button:not([data-bot-room-action]){font-size:16px}
.sac-bot-compose .sac-room-tools button:not([data-bot-room-action]):hover,.sac-room-result button:hover{background:var(--room-surface)}
.sac-bot-compose .sac-room-tools [data-bot-room-action=send]{margin-left:auto;padding:5px 13px;border-radius:8px}
.sac-room-menu,.sac-room-result{box-sizing:border-box;overflow:auto;overscroll-behavior:contain;color:var(--room-ink);font-size:13px;line-height:1.5;border:1px solid var(--room-line);border-radius:12px;background:var(--room-paper);padding:5px}
.sac-room-menu{position:absolute;bottom:calc(100% - 2px);left:0;right:0;z-index:5;max-height:min(280px,35vh);box-shadow:var(--b3-dialog-shadow,0 4px 20px color-mix(in srgb,var(--room-ink) 13%,transparent))}
.sac-room-menu small{display:block;padding:5px 8px;font-size:11px}
.sac-room-menu [role=option]{display:flex;align-items:baseline;gap:8px;cursor:pointer;border-radius:7px;padding:7px 8px;min-width:0}
.sac-room-menu [role=option]:hover{background:var(--room-surface)}
.sac-room-menu [role=option][aria-selected=true]{color:var(--room-accent);background:color-mix(in srgb,var(--room-accent) 11%,transparent)}
.sac-room-menu [role=option]>*{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sac-room-menu strong{font-weight:600;max-width:62%;flex-shrink:0}
.sac-room-menu span{color:var(--room-label);font-size:12px}
.sac-room-menu .sac-room-shortcut{justify-content:space-between}
.sac-room-menu .sac-room-shortcut span{font-variant-numeric:tabular-nums}
.sac-room-menu .sac-room-skill{flex-direction:column;gap:1px}
.sac-room-menu .sac-room-skill>*{max-width:100%}
.sac-room-result{margin-bottom:8px;padding:8px 10px}
.sac-room-result strong{flex:1;min-width:0}
.sac-room-result>div{font-size:12px;margin-bottom:4px}
.sac-room-result p{white-space:pre-wrap;max-height:min(200px,22vh);overflow:auto;user-select:text;-webkit-user-select:text}
.sac-room-menu,.sac-room-result p{scrollbar-width:thin}
.sac-bot-dock .sac-room-menu{max-height:min(268px,35vh,42cqh)}
`;
