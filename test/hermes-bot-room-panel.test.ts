import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import type { BotRoomChoice, BotRoomDetail } from '../src/work/hermes-bot-rooms.ts';
import { mountHermesBotRooms, type HermesBotRoomPort } from '../src/work/hermes-bot-room-panel.ts';
const first: BotRoomChoice = {
  ref: { connectionId: 'gw-a', profile: 'default', installId: 'install-a', authorityGatewayId: 'gw-primary',
    authorityEpoch: 1, roomId: 'room-a', accessId: '1'.repeat(64) }, name: '校对小组',
};
const second: BotRoomChoice = { ref: { ...first.ref, roomId: 'room-b' }, name: '第二小组' };
const thread = (choice = first): BotRoomDetail => ({
  room: { ...choice, members: [
    { id: 'first-bot', profile: 'proof', handle: 'proof', name: '校对员' },
    { id: 'second-bot', profile: 'edit', handle: 'editor', name: '编辑员' },
  ] },
  events: [{ id: 'event-1', seq: 1, kind: 'message.member', author: '校对员', text: '第二行需要说明。', createdAt: 1796032800000 }],
  historyTruncated: false, canSend: true, pending: null,
});
function deferred<T>() {
  let resolve!: (result: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function fixture(t: TestContext, overrides: Partial<HermesBotRoomPort> = {}, initial = [first]) {
  const dom = new JSDOM('<body><button id="entry">打开群聊</button><main></main></body>', { pretendToBeVisual: true });
  const doc = dom.window.document, host = doc.querySelector('main')!, entry = doc.querySelector<HTMLButtonElement>('#entry')!;
  const controller = new dom.window.AbortController();
  let current = true, saved = initial.slice(), closed = 0;
  const calls: string[] = [];
  const port: HermesBotRoomPort = {
    listLinked: async () => { calls.push('list'); return structuredClone(saved); },
    discover: async () => { calls.push('discover'); return structuredClone([first, second]); },
    open: async choice => { calls.push('open'); return thread(choice); },
    link: async (choice, live) => { assert.ok(live()); calls.push('link'); saved = [...saved, structuredClone(choice)]; },
    unlink: async (choice, live) => { assert.ok(live()); calls.push('unlink'); saved = saved.filter(r => r.ref.roomId !== choice.ref.roomId); },
    send: async () => { calls.push('send'); },
    ...overrides,
  };
  entry.focus();
  const dispose = mountHermesBotRooms(host, {
    port, current: () => current, invoker: entry, signal: controller.signal, onClose: () => { closed++; },
  });
  const dialog = host.querySelector<HTMLElement>('[role=dialog]')!;
  assert.ok(dialog, 'the room directory is a keyboard-accessible dialog');
  const action = (name: string, within: ParentNode = dialog) => within.querySelector<HTMLButtonElement>('[data-bot-room-action="' + name + '"]');
  const click = (name: string, within: ParentNode = dialog) => {
    const control = action(name, within); assert.ok(control, 'missing ' + name + ' action'); control.click();
  };
  const row = (id: string) => {
    const item = [...dialog.querySelectorAll<HTMLElement>('[data-bot-room-id]')].find(value => value.dataset.botRoomId === id);
    assert.ok(item, 'missing room ' + id); return item;
  };
  const input = () => dialog.querySelector<HTMLTextAreaElement>('textarea[data-bot-room-draft]');
  const type = (value: string) => {
    const field = input(); assert.ok(field); field.value = value; field.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  };
  t.after(() => { dispose(); dom.window.close(); });
  return { dom, doc, host, entry, dialog, calls, port, action, click, row, type, input, controller, dispose, closed: () => closed,
    changeScope: () => { current = false; } };
}

test('opening the directory reads only this Work’s local links, then discovery and linking require separate actions', async t => {
  const local = deferred<BotRoomChoice[]>(), f = fixture(t, { listLinked: () => local.promise });
  assert.match(f.dialog.textContent!, /正在读取/);
  assert.equal(f.action('link'), null);
  local.resolve([first]); await setImmediate();
  assert.match(f.row('room-a').textContent!, /校对小组/);
  assert.doesNotMatch(f.dialog.textContent!, /第二小组/);
  assert.equal(f.input(), null); assert.deepEqual(f.calls, []);
  f.click('discover'); await setImmediate();
  assert.match(f.row('room-b').textContent!, /第二小组/);
  assert.deepEqual(f.calls, ['discover']);
  f.port.listLinked = async () => [first, second];
  f.click('link', f.row('room-b')); await setImmediate();
  assert.ok(f.action('open', f.row('room-b'))); assert.deepEqual(f.calls, ['discover', 'link']);
});

test('discovery distinguishes a new authority for the same room ID and never prints access identity', async t => {
  const moved = { name: '校对组（已迁移）', ref: { ...first.ref, authorityEpoch: 2, accessId: '2'.repeat(64) } };
  let chosen: BotRoomChoice | undefined;
  const f = fixture(t, { discover: async () => [first, moved], link: async room => { chosen = room; } });
  await setImmediate(); f.click('discover'); await setImmediate();
  assert.equal(f.dialog.querySelectorAll('[data-bot-room-action="link"]').length, 1);
  assert.doesNotMatch(f.dialog.textContent!, /1{64}|2{64}/);
  f.click('link'); await setImmediate(); assert.deepEqual(chosen, moved);
});

test('room refresh replaces the verified roster and history without rendering remote markup', async t => {
  const firstRead = thread(), nextRead = thread(), name = '<img src=x onerror="fail()">', text = '<svg onload="fail()">这是一条消息</svg>';
  nextRead.room = { ...nextRead.room, name, members: [{ id: 'later', profile: 'proof', handle: 'late', name: '新成员' }] };
  nextRead.events = [{ id: 'e2', seq: 2, kind: 'message.user', author: '参与者', text, createdAt: 1796032900000 }];
  nextRead.historyTruncated = true; const waiting = deferred<BotRoomDetail>();
  let reads = 0;
  const f = fixture(t, { open: async () => ++reads === 1 ? firstRead : waiting.promise });
  await setImmediate(); f.click('open'); await setImmediate();
  assert.match(f.dialog.textContent!, /群成员/); assert.match(f.dialog.textContent!, /校对员/);
  assert.match(f.dialog.textContent!, /消息记录/); assert.match(f.dialog.textContent!, /第二行需要说明/);
  f.type('当前群聊的未发草稿'); f.click('refresh');
  assert.doesNotMatch(f.dialog.textContent!, /第二行需要说明|编辑员/);
  waiting.resolve(nextRead); await setImmediate();
  assert.equal(f.input()?.value, '当前群聊的未发草稿');
  assert.ok(f.dialog.textContent?.includes(name)); assert.ok(f.dialog.textContent?.includes(text));
  assert.match(f.dialog.textContent!, /新成员/); assert.doesNotMatch(f.dialog.textContent!, /编辑员/);
  assert.match(f.dialog.textContent!, /部分|更多|最近/);
  assert.equal(f.dialog.querySelector('img,svg,script,[onload],[onerror]'), null);
});

test('a room read for a different access identity or authority never exposes its messages or composer', async t => {
  const wrong = thread(); wrong.room.ref = { ...first.ref, accessId: '9'.repeat(64) };
  const f = fixture(t, { open: async () => wrong });
  await setImmediate(); f.click('open'); await setImmediate();
  assert.match(f.dialog.querySelector('[role=alert]')?.textContent || '', /身份|群聊关联/);
  assert.doesNotMatch(f.dialog.textContent!, /第二行需要说明|编辑员/); assert.equal(f.input(), null);
});

test('unlinking asks for confirmation, permits cancellation, and removes only the local relation', async t => {
  const f = fixture(t); await setImmediate();
  f.click('unlink'); assert.match(f.dialog.textContent!, /校对小组/); assert.match(f.dialog.textContent!, /本工作区/);
  f.click('cancel-unlink'); await setImmediate(); assert.ok(f.action('open', f.row('room-a')));
  f.click('unlink'); const old = f.action('confirm-unlink')!; old.click(); old.click(); await setImmediate();
  assert.deepEqual(f.calls.filter(action => action === 'unlink'), ['unlink']);
  assert.match(f.dialog.textContent!, /尚未关联|还没有关联/);
  f.click('discover'); await setImmediate(); assert.ok(f.action('link', f.row('room-a')));
});

test('unavailable and unpaired directory reads have actionable errors, and verified empty results are distinct', async t => {
  let paired = false;
  const f = fixture(t, { discover: async () => { if (!paired) throw new Error('请先在设置中配对本地 Bridge'); return []; } }, []);
  await setImmediate(); assert.match(f.dialog.textContent!, /尚未关联|还没有关联/);
  f.click('discover'); await setImmediate();
  assert.match(f.dialog.querySelector('[role=alert]')?.textContent || '', /设置中配对本地 Bridge/);
  assert.equal(f.action('link'), null); assert.equal(f.action('send'), null);
  paired = true; f.click('refresh'); await setImmediate();
  assert.match(f.dialog.textContent!, /没有可关联|没有可访问/); assert.equal(f.dialog.querySelector('[role=alert]')?.textContent || '', '');
});

test('navigating back during a room read prevents a late reply from replacing the next room', async t => {
  const slow = deferred<BotRoomDetail>(), late = thread(), actual = thread(second);
  late.events[0].text = '属于第一群的旧记录'; actual.events[0].text = '属于第二群的当前记录';
  const f = fixture(t, { open: room => room.ref.roomId === first.ref.roomId ? slow.promise : Promise.resolve(actual) }, [first, second]);
  await setImmediate(); f.click('open', f.row('room-a')); f.click('back'); await setImmediate();
  f.click('open', f.row('room-b')); await setImmediate(); slow.resolve(late); await setImmediate();
  assert.match(f.dialog.textContent!, /属于第二群的当前记录/); assert.doesNotMatch(f.dialog.textContent!, /属于第一群的旧记录/);
});

test('changing the Work or Bridge invalidates asynchronous local writes and disables old controls', async t => {
  const wait = deferred<void>(); let writes = 0, invoked = 0;
  const f = fixture(t, { link: async (_room, current) => { invoked++; await wait.promise; if (current()) writes++; } }, []);
  await setImmediate(); f.click('discover'); await setImmediate();
  const old = f.action('link')!; old.click(); old.click(); f.changeScope(); wait.resolve(); await setImmediate(); old.click();
  assert.equal(invoked, 1); assert.equal(writes, 0); assert.equal(f.action('link'), null); assert.equal(f.action('send'), null);
  assert.match(f.dialog.textContent!, /已切换|已变化|重新打开/);
});

test('Escape cancels an outstanding load, traps Tab in the modal and returns focus to the entry', async t => {
  const late = deferred<BotRoomDetail>(), f = fixture(t, { open: () => late.promise });
  await setImmediate(); assert.ok(f.dialog.contains(f.doc.activeElement));
  const close = f.action('close')!; close.focus();
  const tab = new f.dom.window.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }); close.dispatchEvent(tab);
  assert.ok(tab.defaultPrevented); assert.notEqual(f.doc.activeElement, close); assert.ok(f.dialog.contains(f.doc.activeElement));
  f.click('open'); const escape = new f.dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  close.dispatchEvent(escape); assert.ok(escape.defaultPrevented); assert.equal(f.closed(), 1); assert.equal(f.doc.activeElement, f.entry);
  late.resolve(thread()); await setImmediate(); assert.equal(f.host.querySelector('[role=dialog]'), null);
  f.dispose(); assert.equal(f.closed(), 1);
});

test('host abort removes an idle verified room and prevents detached controls from sending', async t => {
  const f = fixture(t); await setImmediate(); f.click('open'); await setImmediate();
  f.type('原工作区草稿'); const send = f.action('send')!;
  f.controller.abort(); send.click(); await setImmediate();
  assert.equal(f.host.querySelector('[role=dialog]'), null); assert.equal(f.closed(), 1); assert.deepEqual(f.calls, ['list', 'open']);
});

test('sending requires verified write access and an explicit nonblank submission, then reads the server timeline', async t => {
  const sent: Array<{messageId: string; text: string}> = [], done = deferred<void>();
  const response = thread(); let reads = 0;
  const f = fixture(t, { open: async () => { reads++; return structuredClone(response); },
    send: async (room, message, current) => { assert.deepEqual(room.ref, first.ref); assert.ok(current()); sent.push({...message}); await done.promise; } });
  await setImmediate(); f.click('open'); await setImmediate();
  f.type('  \n'); assert.equal(f.action('send')?.disabled, true);
  f.type('帮我复核第二行'); f.input()!.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.equal(sent.length, 0); const button = f.action('send')!; button.click(); button.click();
  assert.equal(sent.length, 1); assert.equal(sent[0].text, '帮我复核第二行');
  assert.match(sent[0].messageId, /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i);
  assert.doesNotMatch(f.dialog.querySelector('[data-bot-room-history]')?.textContent || '', /帮我复核第二行/);
  response.events = [{ id: 'server-event', seq: 3, kind: 'message.member', author: '编辑员', text: '已核对行号', createdAt: 1796032920000 }];
  done.resolve(); await setImmediate();
  assert.equal(reads, 2); assert.match(f.dialog.querySelector('[data-bot-room-history]')?.textContent || '', /已核对行号/);
  assert.doesNotMatch(f.dialog.querySelector('[data-bot-room-history]')?.textContent || '', /帮我复核第二行/);
});

test('uncertain sends offer only an explicit retry of the immutable pending ID and text', async t => {
  const sent: Array<{messageId: string; text: string}> = [], detail = thread();
  const f = fixture(t, { open: async () => structuredClone(detail), send: async (_room, message) => {
    sent.push({...message});
    if (sent.length === 1) { detail.pending = {...message}; throw new Error('发送结果待核对'); }
    detail.pending = null;
  } });
  await setImmediate(); f.click('open'); await setImmediate();
  f.type('核对样本'); f.click('send'); await setImmediate();
  assert.equal(sent.length, 1); assert.equal(f.input(), null); assert.equal(f.action('send'), null);
  assert.match(f.dialog.textContent!, /核对样本/);
  assert.doesNotMatch(f.dialog.querySelector('[data-bot-room-history]')?.textContent || '', /核对样本/);
  f.click('refresh'); await setImmediate(); assert.equal(sent.length, 1);
  f.click('retry-send'); await setImmediate(); assert.deepEqual(sent, [sent[0], sent[0]]); assert.ok(f.input());
});

test('a read-only verified room shows the actual sending prerequisite and disables pending replay', async t => {
  const readOnly = thread(); readOnly.canSend = false; readOnly.readOnlyReason = 'driver_unavailable';
  readOnly.pending = { messageId: 'f2222a81-3bae-46cb-992d-89bb5505835f', text: '仍待核对' };
  const f = fixture(t, { open: async () => readOnly }); await setImmediate(); f.click('open'); await setImmediate();
  assert.equal(f.input(), null); assert.equal(f.action('send'), null); assert.equal(f.action('retry-send'), null);
  assert.match(f.dialog.textContent!, /驱动|运行服务/); assert.match(f.dialog.textContent!, /仍待核对/);
});

for (const code of ['work_bot_not_dispatched', 'hermes_bots_auth', 'hermes_bots_send_refused']) {
  test('a definitive first-call rejection (' + code + ') retains the submitted text for editing and a new explicit send', async t => {
    const sent: Array<{messageId: string; text: string}> = [];
    const f = fixture(t, { send: async (_room, message) => {
      sent.push({...message});
      if (sent.length === 1) throw Object.assign(new Error('群聊发送被拒绝'), {code});
    } });
    await setImmediate(); f.click('open'); await setImmediate(); f.type('  尚未发出的草稿  '); f.click('send'); await setImmediate();
    assert.equal(f.input()?.value, '  尚未发出的草稿  '); assert.equal(f.action('retry-send'), null);
    f.type('改好再发'); f.click('send'); await setImmediate(); assert.equal(sent[1].text, '改好再发');
    assert.notEqual(sent[1].messageId, sent[0].messageId); assert.equal(f.input()?.value, '');
  });
}

test('a browser network failure retains an immutable local intent in its room even when the Bridge has no pending entry', async t => {
  const sent: Array<{messageId: string; text: string}> = [];
  const f = fixture(t, { send: async (_room, message) => {
    sent.push({...message});
    if (sent.length === 1) throw new TypeError('Failed to fetch');
    if (sent.length === 2) throw Object.assign(new Error('此连接权限不足'), {code:'hermes_bots_auth'});
  } }, [first, second]);
  await setImmediate(); f.click('open', f.row('room-a')); await setImmediate();
  f.type('  只发送这份原文  '); f.click('send'); await setImmediate(); assert.equal(f.input(), null);
  assert.equal(f.dialog.querySelector('blockquote')?.textContent, '  只发送这份原文  ');
  f.click('back'); await setImmediate(); f.click('open', f.row('room-b')); await setImmediate();
  assert.equal(f.input()?.value, ''); assert.doesNotMatch(f.dialog.textContent!, /只发送这份/);
  f.click('back'); await setImmediate(); f.click('open', f.row('room-a')); await setImmediate();
  f.click('retry-send'); await setImmediate(); assert.equal(f.input(), null, 'a later pre-dispatch error cannot disprove the first send');
  f.click('retry-send'); await setImmediate(); assert.deepEqual(sent, [sent[0], sent[0], sent[0]]); assert.equal(f.input()?.value, '');
});

test('an unavailable read after a send failure leaves the exact draft visible without allowing another send', async t => {
  let offline = false;
  const f = fixture(t, { open: async () => { if (offline) throw new Error('连接暂时离线'); return thread(); },
    send: async () => { offline = true; throw new TypeError('Failed to fetch'); } });
  await setImmediate(); f.click('open'); await setImmediate(); f.type('  要保留的两行\n第二行  '); f.click('send'); await setImmediate();
  assert.match(f.dialog.textContent!, /连接暂时离线/);
  assert.equal(f.dialog.querySelector('blockquote')?.textContent, '  要保留的两行\n第二行  ');
  assert.equal(f.input(), null); assert.equal(f.action('retry-send'), null);
  offline = false; f.click('refresh'); await setImmediate(); assert.ok(f.action('retry-send'));
});

test('only a Bridge-certified user event for the exact immutable message and normalized text releases an uncertain draft', async t => {
  const record = thread(); let id = '';
  const f = fixture(t, { open: async () => structuredClone(record),
    send: async (_room, msg) => { id = msg.messageId; throw new TypeError('Failed to fetch'); } });
  await setImmediate(); f.click('open'); await setImmediate(); f.type('\u0085原文\u001c'); f.click('send'); await setImmediate();
  const found = { ...record.events[0], kind: 'message.user', text: '原文' };
  for (const event of [found, {...found, clientMessageId:id, kind:'message.member'}, {...found, clientMessageId:id, text:'另一条原文'}]) {
    record.events = [event]; f.click('refresh'); await setImmediate(); assert.equal(f.input(), null); assert.ok(f.action('retry-send'));
  }
  record.events = [{...found, clientMessageId:id}]; f.click('refresh'); await setImmediate();
  assert.equal(f.input()?.value, ''); assert.equal(f.action('retry-send'), null); assert.match(f.dialog.textContent!, /原文/);
});

test('a late accepted response retires only the old room draft when the user has navigated to a second room', async t => {
  const gate = deferred<void>();
  const f = fixture(t, {send: () => gate.promise}, [first, second]);
  await setImmediate(); f.click('open', f.row('room-a')); await setImmediate();
  f.type('第一群已同意提交'); const oldField = f.input()!; f.click('send'); f.click('back'); await setImmediate();
  f.click('open', f.row('room-b')); await setImmediate(); f.type('第二群保留的草稿'); gate.resolve(); await setImmediate();
  assert.equal(f.input()?.value, '第二群保留的草稿');
  oldField.value = '脱离页面的旧字段'; oldField.dispatchEvent(new f.dom.window.Event('input', {bubbles:true}));
  f.click('back'); await setImmediate(); f.click('open', f.row('room-a')); await setImmediate();
  assert.equal(f.input()?.value, ''); assert.equal(f.action('retry-send'), null);
});

test('a verified history remains readable when the Bridge cannot inspect its pending journal', async t => {
  const detail = thread(); detail.canSend = false; detail.readOnlyReason = 'pending_unavailable';
  const f = fixture(t, { open: async () => detail }); await setImmediate(); f.click('open'); await setImmediate();
  assert.match(f.dialog.textContent!, /发送记录/); assert.match(f.dialog.textContent!, /第二行需要说明/);
  assert.equal(f.input(), null); assert.equal(f.action('retry-send'), null);
});

test('a failed member turn is labeled as a room notice, while genuine user and member posts keep their authors', async t => {
  const detail = thread();
  detail.events.push({ id: 'failed', seq: 2, kind: 'turn.failed', author: '校对员', text: '成员回合失败', createdAt: 1796032900000 });
  const f = fixture(t, { open: async () => detail }); await setImmediate(); f.click('open'); await setImmediate();
  const rows = f.dialog.querySelectorAll('[data-bot-room-history] li');
  assert.equal(rows.length, 2); assert.doesNotMatch(rows[0].textContent!, /群聊动态/);
  assert.match(rows[1].textContent!, /群聊动态/); assert.match(rows[1].textContent!, /成员回合失败/);
});

test('replaying a remote pending event never consumes an independently edited local draft with identical text', async t => {
  const detail = thread();
  const f = fixture(t, { open: async () => structuredClone(detail), send: async () => { detail.pending = null; } });
  await setImmediate(); f.click('open'); await setImmediate(); f.type('保留我未提交的草稿');
  detail.pending = { messageId: 'f2222a81-3bae-46cb-992d-89bb5505835f', text: '保留我未提交的草稿' };
  f.click('refresh'); await setImmediate(); f.click('retry-send'); await setImmediate();
  assert.equal(f.input()?.value, '保留我未提交的草稿');
});
