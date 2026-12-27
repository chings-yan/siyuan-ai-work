import { HermesRoomTasks } from '../src/work/room-tasks.ts';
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

function fixture(t: TestContext, overrides: Partial<HermesBotRoomPort> = {}, initial = [first], surface: 'dialog' | 'dock' | 'reader' = 'dialog') {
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
  const dock = surface === 'dialog' ? undefined : {
    reader: surface === 'reader', document: surface === 'dock', title: '阅读记录', drafts: new Map<string,string>(), settings() {},
  };
  const dispose = mountHermesBotRooms(host, {
    dock,
    port, current: () => current, invoker: entry, signal: controller.signal, onClose: () => { closed++; },
  });
  const dialog = host.querySelector<HTMLElement>(dock ? '[role=region]' : '[role=dialog]')!;
  assert.ok(dialog, 'the room directory has the expected dialog or region role');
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

test('Hermes 群聊在工作区、侧栏和阅读页用同一套操作名称，只有阅读页会在关联后打开', async t => {
  for (const surface of ['dialog', 'dock', 'reader'] as const) {
    const f = fixture(t, {}, [first], surface);
    await setImmediate();
    assert.equal(f.dialog.getAttribute('aria-label'), 'Hermes 群聊');
    assert.equal(f.action('discover')?.textContent, '关联群聊');
    assert.equal(f.action('unlink')?.textContent, '解除关联');
    f.click('unlink');
    assert.equal(f.action('confirm-unlink')?.textContent, '确认解除关联');
    assert.match(f.dialog.textContent!, surface === 'dock' ? /本文档/ : /本工作区/);
    assert.match(f.dialog.textContent!, /本机群聊草稿和阅读位置/);
    assert.match(f.dialog.textContent!, /群聊和消息仍保存在 Hermes/);
    f.click('cancel-unlink'); await setImmediate();
    f.click('discover'); await setImmediate();
    assert.equal(f.action('link')?.textContent, surface === 'reader' ? '关联并打开' : '关联群聊');
    f.click('link'); await setImmediate();
    assert.equal(f.calls.includes('open'), surface === 'reader');
    assert.ok(f.calls.includes('link'));
    assert.ok(!f.calls.includes('unlink') && !f.calls.includes('send'));
  }
});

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

test('a large room directory searches locally and keeps the exact selected group even with duplicate titles',async t=>{
  const candidates=Array.from({length:35},(_,i)=>({name:i===33?'周末读书会':'项目组',ref:{...second.ref,roomId:'test-room-'+i}}));
  let picked:BotRoomChoice|undefined;
  const f=fixture(t,{discover:async()=>candidates,link:async choice=>{picked=choice;}});
  await setImmediate();f.click('discover');await setImmediate();
  const input=f.dialog.querySelector<HTMLInputElement>('input[type=search]');
  assert.ok(input);
  assert.equal(input.placeholder,'搜索群聊名称或 ID');
  assert.equal(input.getAttribute('aria-label'),input.placeholder);
  const search=(term:string)=>{input.value=term;input.dispatchEvent(new f.dom.window.Event('input'));};
  search('没有这个群');
  assert.equal(f.action('link'),null);
  search('读书');
  assert.equal(f.dialog.querySelectorAll('[data-bot-room-id]').length,1);
  assert.ok(f.row('test-room-33'));
  search('TEST-room-34');f.click('link');await setImmediate();
  assert.deepEqual(picked,candidates[34]);
  assert.equal(f.calls.includes('open'),false);
});

function discussion() {
  const record=thread();
  record.events=[
    ['message.user','读者','上一轮的问题？'],
    ['message.member','阅读教练','旧的问题？'],
    ['message.user','读者','延时开放带来了更多借阅。'],
    ['message.member','阅读教练','## 思路一\n先看总量，再看分布。'],
    ['room.activity','管理员','群聊动态？'],
    ['message.member','评审','**对照**\n周六可能少了十二册。\n\n**如果周总数不变，你会怎么判断？**'],
  ].map(([kind,author,text],i)=>({kind,author,text,id:'m'+i,seq:i+1,createdAt:0}));
  return record;
}
test('reading a recent exchange keeps speakers distinct, quotes the real question into a draft only and can return to the source',async t=>{
  const f=fixture(t,{open:async()=>discussion()});await setImmediate();f.click('open');await setImmediate();
  f.type('我还需要看周六的数据。');
  const calls=f.calls.slice();f.click('read-turns');
  const text=()=>f.dialog.querySelector('[data-reading-turn]')?.textContent??'';
  assert.match(text(),/读者.*延时开放.*阅读教练.*思路一.*评审.*如果周总数不变/s);
  assert.doesNotMatch(text(),/上一轮的问题|群聊动态|##|\*\*/);
  assert.equal(f.action('next-turn')!.disabled,true);
  f.click('previous-turn');assert.match(text(),/上一轮的问题/);
  assert.doesNotMatch(text(),/周总数/);f.click('next-turn');
  f.click('quote-question');
  assert.match(f.input()!.value,/我还需要看周六的数据。.*如果周总数不变，你会怎么判断？/s);
  assert.doesNotMatch(f.input()!.value,/旧的问题|群聊动态/);
  f.click('show-log');
  assert.match(f.dialog.querySelector('.sac-bot-messages')?.textContent||'',/\*\*对照\*\*/);
  assert.deepEqual(f.calls,calls);
});
test('reading view never invents a missing reader, carries a question forward or turns hidden markup into controls',async t=>{
  const r=discussion(); r.historyTruncated=true; r.canSend=false;
  r.events=[...r.events.slice(3),{id:'m9',seq:9,kind:'message.user',author:'读者',text:'<img src=x> 我仍需核实。',createdAt:0}];
  const f=fixture(t,{open:async()=>r});await setImmediate();f.click('open');await setImmediate();f.click('read-turns');
  const view=()=>f.dialog.querySelector('[data-reading-turn]')!;
  assert.match(view().textContent!,/<img src=x>/);
  assert.doesNotMatch(view().textContent!,/周总数/);assert.equal(view().querySelector('img'),null);
  assert.equal(f.action('quote-question'),null);
  f.click('previous-turn');assert.match(view().textContent!,/周总数/);
  assert.doesNotMatch(view().textContent!,/读者/);assert.equal(f.action('quote-question'),null);
});

test('a late member response follows the original question and an out-of-window reply stays separate',async t=>{
  const r=discussion();
  r.events.push({id:'late',seq:7,kind:'message.member',author:'另一位成员',text:'只回应第一轮。',discussionId:'m0',createdAt:0});
  r.events.push({id:'earlier',seq:8,kind:'message.member',author:'旁听者',text:'对应更早的发言。',discussionId:'outside',createdAt:0});
  const f=fixture(t,{open:async()=>r});await setImmediate();f.click('open');await setImmediate();f.click('read-turns');
  const current=()=>f.dialog.querySelector('[data-reading-turn]')!.textContent!;
  assert.match(current(),/更早的发言/);assert.doesNotMatch(current(),/延时开放/);
  f.click('previous-turn');assert.match(current(),/延时开放/);assert.doesNotMatch(current(),/只回应第一轮/);
  f.click('previous-turn');assert.match(current(),/上一轮的问题.*只回应第一轮/s);
});

test('long group posts offer section jumps and readable comparisons, and quote the selected question before a handoff',async t=>{
  const r=discussion();
  r.events[5].text=[
    '# 核对每周借阅','多看几个周末。'.repeat(120),
    '## 两种解释','| 解释 | 核对方法 |','| :--- | ---: |','| 错峰 | 看一周的总量 |','| 增长 | <img src=x> |',
    '**如果把周末也算上，会多借几本书？**','### 复查','**怎样排除假期的影响？**',
    '@统计员 **你能更新记录吗？**','附注：以归还日期为准。'
  ].join('\n');
  const f=fixture(t,{open:async()=>r});await setImmediate();f.click('open');await setImmediate();f.click('read-turns');
  const view=f.dialog.querySelector<HTMLElement>('.sac-bot-reading')!;
  const nav=f.dialog.querySelector<HTMLSelectElement>('[aria-label="跳到发言或小节"]')!;
  assert.ok(nav);assert.match(nav.textContent!,/评审.*两种解释.*复查/s);
  const idx=Array.from(nav.options).findIndex(x=>x.text.includes('两种解释'));
  assert.ok(idx>0);nav.selectedIndex=idx;nav.dispatchEvent(new f.dom.window.Event('change'));
  assert.equal(f.doc.activeElement?.textContent,'两种解释');
  assert.equal(view.querySelectorAll('table th').length,2);assert.equal(view.querySelectorAll('table td').length,4);
  assert.equal(view.querySelector('img'),null);
  const quotes=view.querySelectorAll<HTMLButtonElement>('[data-bot-room-action=quote-question]');
  assert.equal(quotes.length,2);
  quotes[1].click();quotes[1].click();assert.equal(f.input()?.value,'「怎样排除假期的影响？」\n');
  f.click('previous-turn');assert.equal(f.dialog.querySelector('[aria-label="跳到发言或小节"]'),null);
  assert.equal(f.calls.includes('send'),false);
});

test('instructions for other members, fenced examples and quoted text are not suggestions for the reader',async t=>{
  const r=thread();r.events[0].text=['~~~','**示例问题？**','~~~','> **原话？**','@伙伴，你接手吗？','**请下一位成员回答？**'].join('\n');
  const f=fixture(t,{open:async()=>r});await setImmediate();f.click('open');await setImmediate();f.click('read-turns');
  assert.equal(f.action('quote-question'),null);
});

test('mention picker searches a display name, edits only the caret token, and never treats IME or picker Enter as Send',async t=>{
  const sent:any[]=[];
  const f=fixture(t,{send:async(_room,message)=>{sent.push(message);}});
  await setImmediate();f.click('open');await setImmediate();
  const field=f.input()!;
  const press=(key:string,isComposing=false)=>f.input()!.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key,bubbles:true,isComposing,cancelable:true}));
  const options=()=>[...f.dialog.querySelectorAll('[role=option]')];
  f.type('请 @校 复核');field.setSelectionRange(4,4);field.click();
  assert.equal(options().length,1);
  press('Enter',true);assert.equal(field.value,'请 @校 复核');
  press('Enter');assert.equal(field.value,'请 @proof 复核');assert.equal(field.selectionStart,9);
  f.type('请 @proof 复核 @');press('ArrowDown');press('Tab');assert.equal(field.value,'请 @proof 复核 @editor ');
  assert.equal(sent.length,0);
  f.click('send');await setImmediate();
  assert.equal(sent.length,1);assert.deepEqual(sent[0].targets,[{id:'first-bot',profile:'proof',handle:'proof'},{id:'second-bot',profile:'edit',handle:'editor'}]);
  f.type('hello@example.org');assert.equal(options().length,0);assert.equal(f.action('send')?.disabled,false);
  f.type('@wrong hello');assert.equal(f.action('send')?.disabled,true);
  f.type('@all hello');assert.equal(f.action('send')?.disabled,false);
  f.type('@');press('Escape');assert.equal(f.closed(),0);assert.equal(options().length,0);
});

test('slash is lazy, deduplicates a search, preserves literal paths and does not publish private results',async t=>{
  const catalog=deferred<{name:string;description:string}[]>(),runs:any[]=[];
  let count=0;
  const f=fixture(t,{skills:async()=>{count++;return catalog.promise;},skill:async(_room,cmd)=>{runs.push(cmd);return {kind:'private',text:'answer <img src="x">'};}});
  await setImmediate();f.click('open');await setImmediate();
  f.type('/tmp/notes.md');assert.equal(f.action('send')?.disabled,false);
  f.type('讲解 /stop 这个例子');assert.equal(count,0);
  f.type('/');f.type('/read');f.type('/reading');assert.equal(count,1);assert.equal(f.action('send')?.disabled,true);
  catalog.resolve([{name:'reading-check',description:'核对依据'}]);await setImmediate();
  f.dialog.querySelector<HTMLElement>('[data-token="/reading-check"]')!.click();
  assert.equal(f.input()?.value,'/reading-check ');
  f.type('/reading-check 第一章\n第二章');
  assert.equal(f.action('send')?.textContent,'运行技能');
  assert.equal(f.dialog.querySelector('.sac-bot-compose label span')?.textContent,'Hermes 新会话 · 不发到群里');
  f.click('send');f.click('send');await setImmediate();
  assert.deepEqual(runs,[{member:null,name:'reading-check',instruction:'第一章\n第二章'}]);
  assert.equal(f.input()?.value,'');assert.equal(f.dialog.querySelector('img'),null);
  f.dialog.querySelector<HTMLButtonElement>('[aria-label="放入群消息草稿，确认后再发送"]')!.click();
  assert.equal(f.input()?.value,'answer <img src="x">');
  f.type('/unknown');f.click('send');assert.ok(!f.calls.includes('send'));assert.equal(runs.length,1);
});

test('member skill picks only the current roster profile, ignores late results and leaves an editable request',async t=>{
  const first=deferred<{name:string;description:string}[]>(),members:string[]=[];
  const f=fixture(t,{skills:async(_room,m)=>{if(!m)return first.promise;members.push(m.handle);return [{name:'proof-check',description:'检查'}];},
    skill:async(_room,cmd)=>{assert.deepEqual(cmd.member,{id:'first-bot',profile:'proof',handle:'proof'});return {kind:'member',name:'Proof Check'};}});
  await setImmediate();f.click('open');await setImmediate();
  f.type('/');f.type('@proof /');await setImmediate();
  first.resolve([{name:'old',description:'old'}]);await setImmediate();
  assert.equal(f.dialog.querySelector('[data-token="/old"]'),null);
  assert.ok(f.dialog.querySelector('[data-token="/proof-check"]'));
  f.type('@proof /proof-check 校对');assert.deepEqual(members,['proof']);
  f.click('send');await setImmediate();
  assert.match(f.input()!.value,/^@proof .*Proof Check.*skill_view.*\n校对$/);
  assert.equal(f.calls.includes('send'),false);
  f.click('send');await setImmediate();assert.equal(f.calls.filter(c=>c==='send').length,1);
});

test('stop and continue use the room operation after a deliberate click, unsupported commands are never sent',async t=>{
  const actions:unknown[]=[];
  const resume={discussionId:'user:1',pauseId:'pause:5'};
  const f=fixture(t,{open:async()=>({...thread(),controls:{resume,stop:true}}),
    control:async(_room,input)=>{actions.push(input);return 'done';}});
  await setImmediate();f.click('open');await setImmediate();
  f.type('/');f.dialog.querySelector<HTMLElement>('[data-token="/stop"]')!.click();
  assert.deepEqual(actions,[]);assert.equal(f.action('send')?.textContent,'停止讨论');
  f.click('send');await setImmediate();
  f.type('/continue');f.click('send');await setImmediate();
  assert.deepEqual(actions,[{action:'stop'},{action:'continue',...resume}]);
  f.type('/disband');f.click('send');assert.equal(f.calls.includes('send'),false);
  f.type('/refresh');f.click('send');await setImmediate();
  assert.equal(f.input()?.value,'');
});

test('a dismissed or closed room never reopens a delayed menu or publishes a late skill answer',async t=>{
  const wait=deferred<{kind:'private';text:string}>();
  const f=fixture(t,{skills:async()=>[{name:'check',description:'检查'}],skill:()=>wait.promise});
  await setImmediate();f.click('open');await setImmediate();f.type('/check question');await setImmediate();
  f.click('send');f.click('back');await setImmediate();wait.resolve({kind:'private',text:'secret-result'});await setImmediate();
  assert.doesNotMatch(f.dialog.textContent||'',/secret-result/);assert.equal(f.calls.includes('send'),false);
});

test('toolbar slash preserves the text on cancel and reuses it when a skill is chosen',async t=>{
  const f=fixture(t,{skills:async()=>[{name:'read',description:'分析材料'}],skill:async()=>({kind:'private',text:'answer'})});
  await setImmediate();f.click('open');await setImmediate();
  const field=f.input()!,slash=f.dialog.querySelector<HTMLButtonElement>('[aria-label="群聊操作和 Hermes 技能"]')!;
  const draft='请对比两种解释\n保留这段材料。';
  f.type(draft);field.setSelectionRange(3,3);
  slash.click();await setImmediate();
  assert.ok(f.dialog.querySelector('[data-token="/read"]'));
  assert.equal(f.dialog.querySelector('[data-token="/refresh"]'),null);
  field.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  assert.equal(field.value,draft);assert.equal(field.selectionStart,3);
  slash.click();await setImmediate();
  f.dialog.querySelector<HTMLElement>('[data-token="/read"]')!.click();
  assert.equal(field.value,'/read '+draft);
  assert.equal(f.calls.includes('send'),false);
});

test('room reply check keeps the exact composer and stops on navigation',async t=>{
  const tasks=new HermesRoomTasks();
  const original=thread(),message={...original.events[0],seq:2,id:'event-2',text:'后续回复'};
  const visible={...original,activity:{seq:1,working:true}};
  let checks=0;
  const f=fixture(t,{roomTasks:tasks,open:async()=>structuredClone(visible),
    follow:async(_room,afterSeq,live)=>{
      assert.ok(live());assert.equal(afterSeq,1);checks++;
      return {...visible,events:[...original.events,message],activity:{seq:2,working:true}};
    }});
  await setImmediate();f.click('open');await setImmediate();
  const field=f.input()!;
  Object.defineProperty(f.doc,'hidden',{value:false});
  Object.defineProperty(field,'getClientRects',{value:()=>[{}]});
  assert.equal(tasks.list()[0]?.detail,'等待群成员回复');
  f.type('正在写下一条');
  await new Promise(resolve=>setTimeout(resolve,1700));
  assert.equal(tasks.list()[0]?.detail,'等待群成员回复');
  assert.equal(checks,1);assert.equal(field,f.input());assert.equal(field.value,'正在写下一条');
  assert.match(f.dialog.querySelector('[data-bot-room-history]')!.textContent!,/后续回复/);
  f.click('back');await setImmediate();assert.equal(f.input(),null);
  assert.deepEqual(tasks.list(),[]);
});

test('quoting a message keeps the original draft, escapes quoted @mentions and never executes its commands',async t=>{
  const detail=discussion(),sent:any[]=[];
  detail.events[3].author='@everyone <img>';
  detail.events[3].text='/stop\n@proof @all，请继续。';
  const f=fixture(t,{open:async()=>detail,send:async(_room,message)=>{sent.push(message);}});
  await setImmediate();f.click('open');await setImmediate();
  const rows=f.dialog.querySelectorAll('.sac-bot-messages li');
  assert.equal(f.action('quote',rows[4]),null,'not a message');
  f.type('保留我原来的问题。');
  f.click('quote',rows[3]);
  const excerpt=f.dialog.querySelector<HTMLTextAreaElement>('.sac-room-relay textarea')!;
  assert.equal(excerpt.value,detail.events[3].text);
  assert.equal(f.dialog.querySelector('img'),null);
  assert.equal(f.action('send')!.disabled,true);
  excerpt.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  assert.equal(f.closed(),0);assert.equal(f.input()?.value,'保留我原来的问题。');
  assert.equal(f.action('send')!.disabled,false);
  f.click('quote',rows[3]);f.click('insert-quote');
  const expected='保留我原来的问题。\n\n引用 ＠everyone <img>：\n> /stop\n> ＠proof ＠all，请继续。\n\n';
  assert.equal(f.input()?.value,expected);assert.equal(sent.length,0);
  f.click('send');await setImmediate();
  assert.equal(sent.length,1);assert.equal(sent[0].text,expected);
  assert.equal(sent[0].targets,undefined);
});

test('reading turn relay uses the chosen current member skill only after selection, preview then explicit send',async t=>{
  const reads:any[]=[],runs:any[]=[],sent:any[]=[];
  const f=fixture(t,{open:async()=>discussion(),
    skills:async(_room,member)=>{reads.push(member);return [{name:'verify',description:'检验'}];},
    skill:async(_room,cmd)=>{runs.push(cmd);return {kind:'member',name:'Verify'};},
    send:async(_room,message)=>{sent.push(message);}});
  await setImmediate();f.click('open');await setImmediate();
  f.type('从反面检验。');f.click('read-turns');
  const article=f.dialog.querySelectorAll('[data-reading-turn] article')[2];
  f.click('quote',article);
  const who=f.dialog.querySelector<HTMLSelectElement>('.sac-room-relay select')!;
  assert.equal(f.action('quote-skill')!.hidden,true);
  who.selectedIndex=2;who.dispatchEvent(new f.dom.window.Event('change'));
  assert.equal(f.action('quote-skill')!.hidden,false);
  const excerpt=f.dialog.querySelector<HTMLTextAreaElement>('.sac-room-relay textarea')!;
  assert.match(excerpt.value,/周六可能少了十二册/);
  excerpt.value='周六可能少了十二册。';
  assert.equal(reads.length,0);
  f.click('quote-skill');await setImmediate();
  const recipient={id:'second-bot',profile:'edit',handle:'editor'};
  assert.deepEqual(reads,[recipient]);assert.equal(runs.length,0);
  const choice=f.dialog.querySelector<HTMLElement>('[data-token="/verify"]')!;
  assert.ok(choice);choice.click();assert.equal(runs.length,0);
  f.click('send');await setImmediate();
  assert.deepEqual(runs,[{member:recipient,name:'verify',instruction:'从反面检验。\n\n引用 评审：\n> 周六可能少了十二册。\n\n'}]);
  assert.match(f.input()!.value,/^@editor .*Verify.*从反面检验.*引用 评审/s);
  assert.equal(sent.length,0);
  f.click('send');await setImmediate();
  assert.equal(sent.length,1);assert.deepEqual(sent[0].targets,[recipient]);
});

test('a quoted handoff respects remote member limits, retained drafts and work or room changes',async t=>{
  const sent:any[]=[];
  const f=fixture(t,{open:async room=>{
    const detail=thread(room);
    detail.room.members[0].target={kind:'peer',profile:'proof'};
    return detail;
  },skills:async()=>[],skill:async()=>({kind:'private',text:'unexpected'}),send:async(_room,message)=>{sent.push(message);}},[first,second]);
  await setImmediate();f.click('open',f.row('room-a'));await setImmediate();
  f.type('请补充例子。');f.click('quote');
  const who=f.dialog.querySelector<HTMLSelectElement>('.sac-room-relay select')!;
  who.selectedIndex=1;who.dispatchEvent(new f.dom.window.Event('change'));
  assert.equal(f.action('quote-skill')!.hidden,true);
  f.click('insert-quote');
  assert.equal(f.input()!.value,'@proof 请补充例子。\n\n引用 校对员：\n> 第二行需要说明。\n\n');
  f.click('quote');
  const stale=f.action('insert-quote')!;
  f.click('back');await setImmediate();f.click('open',f.row('room-b'));await setImmediate();
  stale.click();assert.equal(f.input()!.value,'');
  f.click('quote');f.changeScope();f.click('insert-quote');
  assert.equal(f.input(),null);assert.equal(sent.length,0);
});

test('a quote cannot silently repurpose a slash command, overflow UTF-8 size, or change a pending room',async t=>{
  const f=fixture(t);await setImmediate();f.click('open');await setImmediate();
  f.type('/stop');f.click('quote');assert.equal(f.action('insert-quote'),null);
  assert.equal(f.input()!.value,'/stop');
  f.type('只保留这句');f.click('quote');
  f.dialog.querySelector<HTMLTextAreaElement>('.sac-room-relay textarea')!.value='原文'.repeat(12000);
  f.click('insert-quote');assert.match(f.dialog.textContent!,/64 KiB/);
  f.click('cancel-quote');assert.equal(f.input()!.value,'只保留这句');
  const pending=fixture(t,{open:async()=>({...thread(),pending:{messageId:'abc',text:'pending'}})});
  await setImmediate();pending.click('open');await setImmediate();assert.equal(pending.action('quote'),null);
  const readOnly=fixture(t,{open:async()=>({...thread(),canSend:false})});
  await setImmediate();readOnly.click('open');await setImmediate();assert.equal(readOnly.action('quote'),null);
});

test('an excerpt is taken only from the selected post and a handoff cannot silently change an existing recipient',async t=>{
  const detail=discussion();
  detail.room.members.push({...detail.room.members[0],id:'clone',handle:'PROOF'});
  const f=fixture(t,{open:async()=>detail});await setImmediate();f.click('open');await setImmediate();
  const rows=f.dialog.querySelectorAll('.sac-bot-messages li');
  const text=rows[3].querySelector('p')!.firstChild!;
  const start=text.textContent!.indexOf('先看总量');
  const range=f.doc.createRange();range.setStart(text,start);range.setEnd(text,start+4);
  f.doc.getSelection()!.removeAllRanges();f.doc.getSelection()!.addRange(range);
  const excerpt=()=>f.dialog.querySelector<HTMLTextAreaElement>('.sac-room-relay textarea')!;
  const roster=()=>f.dialog.querySelector<HTMLSelectElement>('.sac-room-relay select')!;
  f.click('quote',rows[3]);
  assert.equal(excerpt().value,'先看总量');
  assert.equal(roster().options.length,2,'a duplicate handle cannot select two members');
  assert.match(roster().options[1].text,/@editor/);
  f.click('quote',rows[1]);assert.equal(excerpt().value,'旧的问题？');
  f.click('cancel-quote');f.type('@editor 保留点名');f.click('quote',rows[1]);
  assert.equal(roster().disabled,true);f.click('insert-quote');
  assert.equal(f.input()!.value,'@editor 保留点名\n\n引用 阅读教练：\n> 旧的问题？\n\n');
});

test('task projection tracks send, pending verification, retry and navigation without copying message bodies', async t=>{
  const tasks=new HermesRoomTasks(),send=deferred<void>(),changes:string[]=[];
  const stop=tasks.observe(()=>changes.push(JSON.stringify(tasks.list())));
  let count=0;
  const f=fixture(t,{roomTasks:tasks,send:async()=>{
    if(++count===1){await send.promise;throw TypeError('network');}
  }});
  await setImmediate();f.click('open');await setImmediate();
  assert.deepEqual(tasks.list(),[]);
  f.type('私密消息体');f.click('send');
  assert.equal(tasks.list()[0].state,'running');assert.match(tasks.list()[0].detail,/发送/);
  send.resolve();await setImmediate();
  assert.equal(tasks.list()[0].state,'pending');assert.equal(tasks.list()[0].title,first.name);
  assert.doesNotMatch(changes.join(''),/私密消息体|第二行需要说明|room-a|111111/);
  f.click('retry-send');await setImmediate();assert.deepEqual(tasks.list(),[]);
  assert.ok(changes.some(s=>s.includes('等待群成员回复')));
  stop();
  const prior=changes.length;
  f.type('新消息');f.click('send');f.click('back');await setImmediate();
  assert.deepEqual(tasks.list(),[]);assert.equal(changes.length,prior);
});

test('task projection stays within the owning plugin, connection and open panel and releases all observers on disposal',async t=>{
  const tasks=new HermesRoomTasks(),other=new HermesRoomTasks();
  let bridge=true,updates=0;
  const open=async()=>({...thread(),pending:{messageId:'m',text:'server draft'}});
  tasks.observe(()=>updates++);
  const a=fixture(t,{roomTasks:tasks,roomCurrent:()=>bridge,open});
  const b=fixture(t,{roomTasks:other,open});
  await setImmediate();a.click('open');b.click('open');await setImmediate();
  assert.equal(tasks.list().length,1);assert.equal(other.list().length,1);
  assert.equal(updates,1);
  bridge=false;assert.deepEqual(tasks.list(),[]);
  bridge=true;assert.deepEqual(tasks.list(),[]);
  b.controller.abort();assert.deepEqual(other.list(),[]);
  a.click('refresh');await setImmediate();assert.equal(tasks.list().length,1);
  a.click('back');await setImmediate();assert.deepEqual(tasks.list(),[]);
  a.click('open');await setImmediate();assert.equal(tasks.list().length,1);
  const before=updates;
  tasks.dispose();a.dispose();assert.equal(updates,before);assert.deepEqual(tasks.list(),[]);
});
