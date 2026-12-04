import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { focusDurations, focusWorksInProgress, projectFocus, WorkFocusTimer } from '../src/work/focus-timer.ts';
import type { StoragePort } from '../src/work/store.ts';

const A = '20261203000000-work001', B = '20261203000000-work002';
const KEY = 'work-focus-v1';

function fixture(t: TestContext) {
  let now = 1_000_000;
  const files = new Map<string, unknown>();
  const writes: string[] = [];
  const storage: StoragePort = {
    loadData: key => structuredClone(files.get(key)),
    saveData: (key, value) => {
      writes.push(key);
      files.set(key, structuredClone(value));
    },
  };
  const make = (overrides: Partial<ConstructorParameters<typeof WorkFocusTimer>[0]> = {}) => {
    const timer = new WorkFocusTimer({
      storage, now: () => now, pluginName: 'focus-test',
      hasWork: async id => id === A || id === B, ...overrides,
    });
    t.after(() => timer.dispose());
    return timer;
  };
  return {
    timer: make(), make, files, storage, writes,
    get now() { return now; },
    advance(ms: number) { now += ms; },
  };
}

test('an empty Work timer projects a full focus interval without creating a native file', async t => {
  const f = fixture(t);
  const snapshot = await f.timer.read();
  assert.equal(snapshot.revision, 0);
  assert.deepEqual(projectFocus(snapshot, f.now, A), {
    totalMs: 0, workMs: 0, remainingMs: 1_500_000, phase: 'idle', runningWorkId: null,
  });
  await f.timer.read();
  assert.deepEqual(f.writes, []);
});

test('reading or editing a local duration selection leaves the clock and other Works untouched', async t => {
  const f = fixture(t);
  let state = await f.timer.read();
  const draft = focusDurations(state, A);
  assert.deepEqual(draft, { focusMinutes: 25, restMinutes: 5 });
  draft.focusMinutes = 47;
  draft.restMinutes = 12;
  assert.deepEqual(focusDurations(state, A), { focusMinutes: 25, restMinutes: 5 });
  assert.deepEqual(focusDurations(state, B), { focusMinutes: 25, restMinutes: 5 });
  assert.equal(projectFocus(state, f.now, A).remainingMs, 1_500_000);
  assert.deepEqual(f.writes, []);

  state = await f.timer.act(A, 'start', state.revision, draft.focusMinutes);
  f.advance(2_820_000);
  state = await f.timer.act(A, 'rest', state.revision, draft.restMinutes);
  f.advance(73);
  await f.timer.act(B, 'start', state.revision);
  state = await f.make().read();
  assert.deepEqual(focusDurations(state, A), { focusMinutes: 47, restMinutes: 12 });
  assert.deepEqual(focusDurations(state, B), { focusMinutes: 25, restMinutes: 5 });
  focusDurations(state, A).restMinutes = 1;
  assert.equal(projectFocus(state, f.now, A).remainingMs, 719_927);
  assert.deepEqual(focusDurations(state, A), { focusMinutes: 47, restMinutes: 12 });
  assert.deepEqual(f.writes, [KEY, KEY, KEY]);
});

test('in-progress Work selection prioritizes the live timer and projects deadlines without writing', async t => {
  const f = fixture(t);
  let state = await f.timer.read();
  assert.deepEqual(focusWorksInProgress(state, f.now), []);
  state = await f.timer.act(A, 'start', state.revision, 1);
  state = await f.timer.act(B, 'start', state.revision, 15);
  assert.deepEqual(focusWorksInProgress(state, f.now), [B, A]);
  f.advance(900_000);
  assert.deepEqual(focusWorksInProgress(state, f.now), [A, B]);
  state = await f.timer.act(B, 'rest', state.revision, 1);
  f.advance(500);
  assert.deepEqual(focusWorksInProgress(state, f.now), [B, A]);
  state = await f.timer.act(A, 'resume', state.revision);
  assert.deepEqual(focusWorksInProgress(state, f.now), [A, B]);
  state = await f.timer.act(B, 'resume', state.revision);
  f.advance(59_500);
  assert.deepEqual(focusWorksInProgress(await f.make().read(), f.now), [A]);
  assert.deepEqual(f.writes, [KEY, KEY, KEY, KEY, KEY]);
});

test('a selected focus length sets its deadline and caps credit there after a restart', async t => {
  for (const [minutes, fullMs] of [[1, 60_000], [15, 900_000], [47, 2_820_000], [180, 10_800_000]]) {
    const f = fixture(t);
    const start = await f.timer.act(A, 'start', 0, minutes);
    assert.equal(projectFocus(start, f.now, A).remainingMs, fullMs);
    f.advance(fullMs - 1);
    assert.deepEqual(projectFocus(start, f.now, A), {
      totalMs: fullMs - 1, workMs: fullMs - 1, remainingMs: 1, phase: 'focus', runningWorkId: A,
    });
    f.timer.dispose();
    f.advance(86_400_000);
    const reopened = await f.make().read();
    assert.deepEqual(projectFocus(reopened, f.now, A), {
      totalMs: fullMs, workMs: fullMs, remainingMs: 300_000, phase: 'rest-ready', runningWorkId: null,
    });
    assert.deepEqual(f.writes, [KEY]);
  }
});

test('switching Works freezes their custom intervals and an early finish credits exact elapsed time', async t => {
  const f = fixture(t);
  let state = await f.timer.act(A, 'start', 0, 47);
  f.advance(12_345);
  state = await f.timer.act(B, 'start', state.revision, 15);
  f.advance(35_789);
  f.timer.dispose();
  const peer = f.make();
  assert.deepEqual(projectFocus(await peer.read(), f.now, A), {
    totalMs: 48_134, workMs: 12_345, remainingMs: 2_807_655, phase: 'focus-paused', runningWorkId: B,
  });
  state = await peer.act(A, 'resume', state.revision);
  f.advance(678);
  state = await peer.act(A, 'finish', state.revision);
  assert.deepEqual(projectFocus(state, f.now, A), {
    totalMs: 48_812, workMs: 13_023, remainingMs: 2_820_000, phase: 'idle', runningWorkId: null,
  });
  assert.deepEqual(projectFocus(state, f.now, B), {
    totalMs: 48_812, workMs: 35_789, remainingMs: 864_211, phase: 'focus-paused', runningWorkId: null,
  });
  state = await peer.act(A, 'start', state.revision);
  assert.equal(projectFocus(state, f.now, A).remainingMs, 2_820_000);
});

test('a custom break freezes across pause and restart, reuses its length, and earns no focus credit', async t => {
  const f = fixture(t);
  let state = await f.timer.act(A, 'start', 0, 1);
  f.advance(60_000);
  state = await f.timer.act(A, 'rest', state.revision, 7);
  f.advance(83_125);
  state = await f.timer.act(A, 'pause', state.revision);
  f.timer.dispose();
  f.advance(86_400_000);
  const peer = f.make();
  assert.deepEqual(projectFocus(await peer.read(), f.now, A), {
    totalMs: 60_000, workMs: 60_000, remainingMs: 336_875, phase: 'rest-paused', runningWorkId: null,
  });
  state = await peer.act(A, 'resume', state.revision);
  f.advance(336_875);
  assert.deepEqual(projectFocus(state, f.now, A), {
    totalMs: 60_000, workMs: 60_000, remainingMs: 60_000, phase: 'idle', runningWorkId: null,
  });
  state = await peer.act(A, 'start', state.revision);
  f.advance(60_000);
  assert.equal(projectFocus(state, f.now, A).remainingMs, 420_000);
  state = await peer.act(A, 'rest', state.revision);
  assert.equal(projectFocus(state, f.now, A).remainingMs, 420_000);
  f.advance(37_123);
  state = await peer.act(A, 'finish', state.revision);
  assert.equal(projectFocus(state, f.now).totalMs, 120_000);
});

test('default-only writes retain the exact legacy JSON shape even with explicit durations', async t => {
  const f = fixture(t);
  const start = await f.timer.act(A, 'start', 0, 25);
  assert.equal(JSON.stringify(f.files.get(KEY)), JSON.stringify({ schema: 1, revision: 1, works: [
    { workId: A, totalMs: 0, phase: 'focus', remainingMs: 1_500_000, startedAtMs: f.now },
  ] }));
  f.advance(1_500_000);
  await f.timer.act(A, 'rest', start.revision, 5);
  assert.equal(JSON.stringify(f.files.get(KEY)), JSON.stringify({ schema: 1, revision: 2, works: [
    { workId: A, totalMs: 1_500_000, phase: 'rest', remainingMs: 300_000, startedAtMs: f.now },
  ] }));
});

test('returning every Work to default lengths restores legacy JSON with totals and paused sessions intact', async t => {
  const f = fixture(t);
  const paused = { workId: A, totalMs: 2_345, phase: 'focus', remainingMs: 1_497_655, startedAtMs: null };
  const idle = { workId: B, totalMs: 777, phase: 'idle', remainingMs: 1_500_000, startedAtMs: null };
  const legacy = { schema: 1, revision: 21, works: [paused, idle] };
  f.files.set(KEY, legacy);
  let state = await f.timer.read();
  assert.deepEqual(f.writes, []);
  state = await f.timer.act(B, 'start', state.revision, 42);
  assert.deepEqual(f.files.get(KEY), { schema: 2, revision: 22, works: [
    { ...paused, focusMinutes: 25, restMinutes: 5 },
    { ...idle, phase: 'focus', remainingMs: 2_520_000, startedAtMs: f.now, focusMinutes: 42, restMinutes: 5 },
  ] });
  f.advance(2_520_000);
  state = await f.timer.act(B, 'rest', state.revision, 60);
  assert.equal(projectFocus(state, f.now, B).remainingMs, 3_600_000);
  f.advance(373);
  state = await f.timer.act(B, 'finish', state.revision);
  state = await f.make().act(B, 'start', state.revision, 25);
  assert.equal((f.files.get(KEY) as { schema: number }).schema, 2);
  f.advance(1_500_000);
  state = await f.timer.act(B, 'rest', state.revision, 5);
  assert.equal(JSON.stringify(f.files.get(KEY)), JSON.stringify({ schema: 1, revision: 26, works: [
    paused, { workId: B, totalMs: 4_020_777, phase: 'rest', remainingMs: 300_000, startedAtMs: f.now },
  ] }));
  const reopened = await f.make().read();
  assert.equal(reopened.revision, state.revision);
  assert.deepEqual(projectFocus(reopened, f.now, A), {
    totalMs: 4_023_122, workMs: 2_345, remainingMs: 1_497_655, phase: 'focus-paused', runningWorkId: B,
  });
  assert.deepEqual(f.writes, [KEY, KEY, KEY, KEY, KEY]);
});

test('invalid durations, duration changes on other actions, stale revisions and foreign Works leave storage untouched', async t => {
  const f = fixture(t);
  const peer = f.make();
  const stale = await peer.read();
  for (const minutes of [-1, 0, 0.5, 181, NaN, Infinity, '15', null]) {
    await assert.rejects(f.timer.act(A, 'start', 0, minutes as number));
  }
  assert.deepEqual(f.writes, []);
  let state = await f.timer.act(A, 'start', 0, 1);
  await assert.rejects(peer.act(B, 'start', stale.revision, 45));
  await assert.rejects(peer.act('20261203000000-foreign', 'start', state.revision, 45));
  await assert.rejects(peer.act(A, 'pause', state.revision, 45));
  await assert.rejects(peer.act(A, 'finish', state.revision, 45));
  state = await f.timer.act(A, 'pause', state.revision);
  await assert.rejects(peer.act(A, 'resume', state.revision, 45));
  state = await f.timer.act(A, 'resume', state.revision);
  f.advance(60_000);
  for (const minutes of [0, 61, 1.5, '5', null]) {
    await assert.rejects(peer.act(A, 'rest', state.revision, minutes as number));
  }
  assert.deepEqual(projectFocus(await peer.read(), f.now, A), {
    totalMs: 60_000, workMs: 60_000, remainingMs: 300_000, phase: 'rest-ready', runningWorkId: null,
  });
  assert.deepEqual(f.writes, [KEY, KEY, KEY]);
});

test('v2 rejects mixed or unknown fields, invalid lengths, duplicate clocks, and unsafe cumulative totals without writing', async t => {
  const f = fixture(t);
  const common = { workId: A, totalMs: 0, phase: 'focus', remainingMs: 2_820_000, startedAtMs: f.now };
  const clock = { ...common, focusMinutes: 47, restMinutes: 7 };
  const valid = { schema: 2, revision: 4, works: [clock] };
  f.files.set(KEY, valid);
  assert.equal(projectFocus(await f.timer.read(), f.now, A).remainingMs, 2_820_000);
  for (const damaged of [
    { ...valid, unexpected: true },
    { ...valid, schema: 1 },
    { ...valid, works: [common] },
    { ...valid, works: [clock, { ...common, workId: B, startedAtMs: null, remainingMs: 15 }] },
    { ...valid, works: [{ ...clock, extra: true }] },
    { ...valid, works: [{ ...common, focusMinutes: 47 }] },
    { ...valid, works: [{ ...clock, focusMinutes: '47' }] },
    { ...valid, works: [{ ...clock, focusMinutes: 181 }] },
    { ...valid, works: [{ ...clock, restMinutes: 0 }] },
    { ...valid, works: [{ ...clock, restMinutes: 61 }] },
    { ...valid, works: [{ ...clock, restMinutes: 2.5 }] },
    { ...valid, works: [{ ...clock, remainingMs: 2_820_001 }] },
    { ...valid, works: [{ ...clock, phase: 'rest', remainingMs: 420_001 }] },
    { ...valid, works: [{ ...clock, phase: 'rest-ready', remainingMs: 1, startedAtMs: null }] },
    { ...valid, works: [{ ...clock, phase: 'idle', remainingMs: 1, startedAtMs: null }] },
    { ...valid, works: [clock, { ...clock, startedAtMs: null }] },
    { ...valid, works: [clock, { ...clock, workId: B }] },
    { ...valid, works: [{ ...clock, totalMs: Number.MAX_SAFE_INTEGER }] },
    { ...valid, works: [{ ...clock, startedAtMs: null, totalMs: Number.MAX_SAFE_INTEGER },
      { ...clock, workId: B, startedAtMs: null, totalMs: 1 }] },
  ]) {
    f.files.set(KEY, damaged);
    await assert.rejects(f.timer.read());
    await assert.rejects(f.timer.act(B, 'start', 4, 15));
    assert.deepEqual(f.files.get(KEY), damaged);
  }
  assert.deepEqual(f.writes, []);
});

test('focus advances from the saved clock and caps at its deadline across a restart', async t => {
  const f = fixture(t);
  const started = await f.timer.act(A, 'start', 0);
  assert.equal(started.revision, 1);
  f.advance(12_345);
  assert.deepEqual(projectFocus(started, f.now, A), {
    totalMs: 12_345, workMs: 12_345, remainingMs: 1_487_655, phase: 'focus', runningWorkId: A,
  });
  assert.deepEqual(projectFocus(started, f.now, B), {
    totalMs: 12_345, workMs: 0, remainingMs: 1_500_000, phase: 'idle', runningWorkId: A,
  });
  f.timer.dispose();
  f.advance(86_400_000);
  const reopened = f.make();
  const expired = await reopened.read();
  assert.deepEqual(projectFocus(expired, f.now, A), {
    totalMs: 1_500_000, workMs: 1_500_000, remainingMs: 300_000, phase: 'rest-ready', runningWorkId: null,
  });
  assert.equal(projectFocus(expired, f.now).totalMs, 1_500_000);
  await assert.rejects(reopened.act(A, 'pause', expired.revision));
  assert.deepEqual(f.writes, [KEY]);
  const nextFocus = await reopened.act(A, 'start', expired.revision);
  assert.deepEqual(projectFocus(nextFocus, f.now, A), {
    totalMs: 1_500_000, workMs: 1_500_000, remainingMs: 1_500_000, phase: 'focus', runningWorkId: A,
  });
});

test('pausing and finishing credit only exact active milliseconds including an early finish', async t => {
  const f = fixture(t);
  let state = await f.timer.act(A, 'start', 0);
  f.advance(1_237);
  state = await f.timer.act(A, 'pause', state.revision);
  f.advance(56_789);
  assert.deepEqual(projectFocus(state, f.now, A), {
    totalMs: 1_237, workMs: 1_237, remainingMs: 1_498_763, phase: 'focus-paused', runningWorkId: null,
  });
  state = await f.make().act(A, 'resume', state.revision);
  f.advance(381);
  state = await f.timer.act(A, 'finish', state.revision);
  assert.deepEqual(projectFocus(state, f.now, A), {
    totalMs: 1_618, workMs: 1_618, remainingMs: 1_500_000, phase: 'idle', runningWorkId: null,
  });
  state = await f.timer.act(A, 'start', state.revision);
  f.advance(10);
  state = await f.timer.act(A, 'pause', state.revision);
  f.advance(60_000);
  state = await f.timer.act(A, 'finish', state.revision);
  assert.equal(projectFocus(state, f.now, A).workMs, 1_628);
  assert.equal(projectFocus(state, f.now, A).phase, 'idle');
});

test('starting or resuming a different Work preserves each paused session and its own total', async t => {
  const f = fixture(t);
  let state = await f.timer.act(A, 'start', 0);
  f.advance(3_406);
  state = await f.timer.act(B, 'start', state.revision);
  f.advance(7_089);
  assert.deepEqual(projectFocus(state, f.now, A), {
    totalMs: 10_495, workMs: 3_406, remainingMs: 1_496_594, phase: 'focus-paused', runningWorkId: B,
  });
  state = await f.make().act(A, 'resume', state.revision);
  f.advance(64);
  assert.deepEqual(projectFocus(state, f.now, B), {
    totalMs: 10_559, workMs: 7_089, remainingMs: 1_492_911, phase: 'focus-paused', runningWorkId: A,
  });
  state = await f.timer.act(B, 'finish', state.revision);
  f.advance(91);
  assert.deepEqual(projectFocus(state, f.now, A), {
    totalMs: 10_650, workMs: 3_561, remainingMs: 1_496_439, phase: 'focus', runningWorkId: A,
  });
});

test('a break starts explicitly, pauses on takeover, and returns to idle at its own deadline', async t => {
  const f = fixture(t);
  let state = await f.timer.act(A, 'start', 0);
  f.advance(1_500_000);
  state = await f.timer.act(A, 'rest', state.revision);
  f.advance(98_765);
  assert.deepEqual(projectFocus(state, f.now, A), {
    totalMs: 1_500_000, workMs: 1_500_000, remainingMs: 201_235, phase: 'rest', runningWorkId: A,
  });
  state = await f.timer.act(B, 'start', state.revision);
  f.advance(37);
  assert.deepEqual(projectFocus(state, f.now, A), {
    totalMs: 1_500_037, workMs: 1_500_000, remainingMs: 201_235, phase: 'rest-paused', runningWorkId: B,
  });
  state = await f.timer.act(A, 'resume', state.revision);
  f.advance(201_234);
  assert.equal(projectFocus(state, f.now, A).remainingMs, 1);
  f.advance(1);
  assert.deepEqual(projectFocus(state, f.now, A), {
    totalMs: 1_500_037, workMs: 1_500_000, remainingMs: 1_500_000, phase: 'idle', runningWorkId: null,
  });
  assert.equal((await f.make().read()).revision, state.revision);
  assert.equal(f.writes.length, 4);
});

test('finishing an active or paused break leaves the focus total untouched', async t => {
  const f = fixture(t);
  let revision = 0;
  for (const paused of [false, true]) {
    const start = await f.timer.act(A, 'start', revision);
    f.advance(1_500_000);
    let rest = await f.timer.act(A, 'rest', start.revision);
    f.advance(2_500);
    if (paused) rest = await f.timer.act(A, 'pause', rest.revision);
    const finished = await f.timer.act(A, 'finish', rest.revision);
    revision = finished.revision;
    assert.equal(projectFocus(finished, f.now, A).phase, 'idle');
    assert.equal(projectFocus(finished, f.now).totalMs, paused ? 3_000_000 : 1_500_000);
  }
});

test('two timer instances serialize competing starts and reject the stale revision without another write', async t => {
  const f = fixture(t);
  const peer = f.make();
  const results = await Promise.allSettled([f.timer.act(A, 'start', 0), peer.act(B, 'start', 0)]);
  assert.equal(results.filter(value => value.status === 'fulfilled').length, 1);
  assert.equal(results.filter(value => value.status === 'rejected').length, 1);
  const state = await peer.read();
  f.advance(713);
  const live = projectFocus(state, f.now);
  assert.equal(live.totalMs, 713);
  assert.ok(live.runningWorkId === A || live.runningWorkId === B);
  assert.equal(state.revision, 1);
  assert.deepEqual(f.writes, [KEY]);
});

test('Work membership is checked under the exclusive native lock for the current plugin identity', async t => {
  const heldNames = [];
  for (const pluginName of ['workbench-one', 'workbench-two']) {
    const f = fixture(t);
    let heldName: string | undefined;
    const timer = f.make({ pluginName, hasWork: async () => {
      const { held } = await navigator.locks.query();
      const owned = held?.find(lock => lock.name?.includes(pluginName));
      assert.equal(owned?.mode, 'exclusive');
      heldName = owned.name;
      return true;
    } });
    await timer.act(A, 'start', 0);
    heldNames.push(heldName);
  }
  assert.notEqual(heldNames[0], heldNames[1]);
});

test('inapplicable actions and unregistered Work cannot disturb a running session', async t => {
  const f = fixture(t);
  let state = await f.timer.act(A, 'start', 0);
  for (const action of ['start', 'resume', 'rest'] as const) {
    await assert.rejects(f.timer.act(A, action, state.revision));
  }
  for (const action of ['pause', 'resume', 'rest', 'finish'] as const) {
    await assert.rejects(f.timer.act(B, action, state.revision));
  }
  await assert.rejects(f.timer.act('missing', 'start', state.revision));
  await assert.rejects(f.timer.act(B, 'start', 0));
  state = await f.timer.read();
  assert.equal(projectFocus(state, f.now).runningWorkId, A);
  assert.deepEqual(f.writes, [KEY]);
});

test('the action uses the clock after asynchronous Work validation', async t => {
  const f = fixture(t);
  const started = await f.timer.act(A, 'start', 0);
  f.advance(1_499_999);
  const peer = f.make({ hasWork: async () => { f.advance(1); return true; } });
  await assert.rejects(peer.act(A, 'pause', started.revision));
  assert.equal(projectFocus(await f.timer.read(), f.now, A).phase, 'rest-ready');
  assert.deepEqual(f.writes, [KEY]);
});

test('invalid existing contents and unknown schema are preserved on reads and actions', async t => {
  const f = fixture(t);
  const active = { workId: A, totalMs: 0, phase: 'focus', remainingMs: 1_500_000, startedAtMs: f.now };
  for (const damaged of [
    null, '', [], 0, { schema: 2, revision: 0, works: [] }, { schema: 3, revision: 0, works: [] },
    { schema: 1, revision: -1, works: [] },
    { schema: 1, revision: 0, works: [], futureSetting: true },
    { schema: 1, revision: 1, works: [active, { ...active, workId: B }] },
    { schema: 1, revision: 1, works: [active, { ...active, startedAtMs: null }] },
    { schema: 1, revision: 1, works: [{ ...active, phase: 'idle' }] },
    { schema: 1, revision: 1, works: [{ ...active, remainingMs: -1 }] },
    { schema: 1, revision: 1, works: [{ ...active, totalMs: 123.5 }] },
    { schema: 1, revision: 1, works: [{ ...active, workId: 'broken-id' }] },
  ]) {
    f.files.set(KEY, damaged);
    await assert.rejects(f.timer.read());
    await assert.rejects(f.timer.act(B, 'start', 1));
    assert.deepEqual(f.files.get(KEY), damaged);
  }
  assert.deepEqual(f.writes, []);
});

test('only a native Work document root can start a timer even if the Work list is damaged', async t => {
  const f = fixture(t);
  const laxCatalog = f.make({ hasWork: async () => true });
  await assert.rejects(laxCatalog.act('broken-id', 'start', 0));
  assert.deepEqual(f.writes, []);
});

test('a checked save failure propagates without changing what other pages see', async t => {
  const f = fixture(t);
  const failing = f.make({ storage: {
    loadData: f.storage.loadData,
    saveData: async () => { throw new Error('native write failed'); },
  } });
  let notifications = 0;
  failing.subscribe(() => { notifications++; });
  await assert.rejects(failing.act(A, 'start', 0), /native write failed/);
  assert.equal(notifications, 0);
  assert.equal((await f.timer.read()).revision, 0);
});

test('local and peer subscribers receive verified changes only for their plugin installation', { timeout: 4_000 }, async t => {
  const f = fixture(t);
  const peer = f.make(), otherPlugin = f.make({ pluginName: 'other-focus-test' });
  let localCalls = 0, peerCalls = 0, otherCalls = 0;
  const stopLocal = f.timer.subscribe(() => { localCalls++; });
  let remoteNotified!: () => void;
  const invalidate = new Promise<void>(resolve => { remoteNotified = resolve; });
  const stopPeer = peer.subscribe(() => { peerCalls++; remoteNotified(); });
  otherPlugin.subscribe(() => { otherCalls++; });
  const state = await f.timer.act(A, 'start', 0);
  await invalidate;
  assert.equal((await peer.read()).revision, state.revision);
  assert.deepEqual([localCalls, peerCalls, otherCalls], [1, 1, 0]);
  stopLocal(); stopPeer();
  const disposed = f.make();
  disposed.subscribe(() => { peerCalls++; });
  disposed.dispose();
  await f.timer.act(A, 'pause', state.revision);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([localCalls, peerCalls, otherCalls], [1, 1, 0]);
});

test('a host which denies BroadcastChannel still opens Work and delivers local changes', async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'BroadcastChannel')!;
  Object.defineProperty(globalThis, 'BroadcastChannel', { configurable: true, value: class {
    constructor() { throw new DOMException('Channel denied', 'SecurityError'); }
  } });
  t.after(() => Object.defineProperty(globalThis, 'BroadcastChannel', original));
  const f = fixture(t);
  let calls = 0;
  f.timer.subscribe(() => { calls++; });
  await f.timer.act(A, 'start', 0);
  assert.equal(calls, 1);
});

test('closing a writer during a native save still invalidates peer views after verification', { timeout: 2_000 }, async t => {
  const f = fixture(t);
  let writing!: () => void, finishWrite!: () => void, observed!: () => void;
  const started = new Promise<void>(resolve => { writing = resolve; });
  const saved = new Promise<void>(resolve => { finishWrite = resolve; });
  const invalidated = new Promise<void>(resolve => { observed = resolve; });
  f.timer.subscribe(observed);
  const writer = f.make({ storage: { ...f.storage, saveData: async (key, value) => {
    writing();
    await saved;
    await f.storage.saveData(key, value);
  } } });
  const pending = writer.act(A, 'start', 0);
  await started;
  writer.dispose();
  finishWrite();
  await pending;
  await invalidated;
  assert.equal((await f.timer.read()).revision, 1);
});

const uncheckedTestLock = <T>(_name: string, run: () => Promise<T>) => run();
const eventTurn = () => new Promise<void>(resolve => setImmediate(resolve));

test('custom focus and break notices fire at the selected deadlines without writing the ledger', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(t), notices: string[] = [];
  const timer = f.make({ withWriter: uncheckedTestLock, onPeriodEnded: period => { notices.push(period); } });
  const advance = async (ms: number) => { f.advance(ms); t.mock.timers.tick(ms); await eventTurn(); };
  const focus = await timer.act(A, 'start', 0, 1);
  await advance(59_999);
  assert.deepEqual(notices, []);
  await advance(1);
  assert.deepEqual(notices, ['focus']);
  await timer.act(A, 'rest', focus.revision, 7);
  await advance(419_999);
  assert.deepEqual(notices, ['focus']);
  await advance(1);
  await advance(86_400_000);
  assert.deepEqual(notices, ['focus', 'rest']);
  assert.deepEqual(f.writes, [KEY, KEY]);
});

test('the initiating plugin emits one verified deadline notice after its Work view closes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(t), notices: string[] = [], peerNotices: string[] = [];
  let reads = 0;
  const owner = f.make({
    withWriter: uncheckedTestLock, onPeriodEnded: period => { notices.push(period); },
    storage: { ...f.storage, loadData: key => { reads++; return f.storage.loadData(key); } },
  });
  const observer = f.make({ onPeriodEnded: period => { peerNotices.push(period); } });
  const leaveWork = owner.subscribe(() => {});
  const start = await owner.act(A, 'start', 0);
  leaveWork();
  await observer.read();
  f.advance(1_499_999); t.mock.timers.tick(1_499_999); await eventTurn();
  assert.equal(reads, 1);
  assert.deepEqual(notices, []);
  f.advance(1); t.mock.timers.tick(1); await eventTurn();
  assert.deepEqual(notices, ['focus']);
  assert.equal(reads, 2);
  assert.deepEqual(f.writes, [KEY]);
  await owner.act(A, 'rest', start.revision);
  f.advance(300_000); t.mock.timers.tick(300_000); await eventTurn();
  f.advance(86_400_000); t.mock.timers.tick(86_400_000); await eventTurn();
  assert.deepEqual(notices, ['focus', 'rest']);
  assert.deepEqual(peerNotices, []);
  assert.deepEqual(f.writes, [KEY, KEY]);
});

test('a same-millisecond peer pause and resume transfers the completion notice to its new owner', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(t), notices: string[] = [];
  const first = f.make({ withWriter: uncheckedTestLock, onPeriodEnded: p => { notices.push('first ' + p); } });
  const second = f.make({ withWriter: uncheckedTestLock, onPeriodEnded: p => { notices.push('second ' + p); } });
  const start = await first.act(A, 'start', 0);
  const paused = await second.act(A, 'pause', start.revision);
  await second.act(A, 'resume', paused.revision);
  f.advance(1_500_000); t.mock.timers.tick(1_500_000); await eventTurn();
  assert.deepEqual(notices, ['second focus']);
  assert.deepEqual(f.writes, [KEY, KEY, KEY]);
});

test('a peer can finish its paused Work without losing the running Work’s deadline notice', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(t), notices: string[] = [];
  const owner = f.make({ withWriter: uncheckedTestLock, onPeriodEnded: p => { notices.push(p); } });
  const other = await f.timer.act(B, 'start', 0);
  const focused = await owner.act(A, 'start', other.revision);
  let changed!: () => void;
  const update = new Promise<void>(resolve => { changed = resolve; });
  const off = owner.subscribe(changed);
  await f.timer.act(B, 'finish', focused.revision);
  await update;
  await eventTurn();
  off();
  f.advance(1_500_000); t.mock.timers.tick(1_500_000); await eventTurn();
  assert.deepEqual(notices, ['focus']);
  assert.equal(f.writes.length, 3);
});

test('a deadline requires a matching native reread and a wall clock that reached the deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(t), notices: string[] = [];
  let readable = true, reads = 0;
  const timer = f.make({ withWriter: uncheckedTestLock, onPeriodEnded: p => { notices.push(p); }, storage: {
    ...f.storage, loadData: key => { reads++; if (!readable) throw Error('offline'); return f.storage.loadData(key); },
  } });
  let state = await timer.act(A, 'start', 0);
  f.advance(1_499_999); t.mock.timers.tick(1_500_000); await eventTurn();
  assert.deepEqual(notices, []);
  state = await timer.act(A, 'pause', state.revision);
  await timer.act(A, 'resume', state.revision);
  readable = false;
  const before = reads;
  f.advance(1); t.mock.timers.tick(1); await eventTurn();
  assert.equal(reads, before + 1);
  assert.deepEqual(notices, []);
  assert.deepEqual(f.writes, [KEY, KEY, KEY]);
});

test('closing a plugin before the deadline cancels its pending native reread and notice', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(t), notices: string[] = [];
  let reads = 0;
  const timer = f.make({ withWriter: uncheckedTestLock, onPeriodEnded: p => { notices.push(p); }, storage: {
    ...f.storage, loadData: key => { reads++; return f.storage.loadData(key); },
  } });
  await timer.act(A, 'start', 0);
  timer.dispose();
  f.advance(1_500_000); t.mock.timers.tick(1_500_000); await eventTurn();
  assert.equal(reads, 1);
  assert.deepEqual(notices, []);
});
