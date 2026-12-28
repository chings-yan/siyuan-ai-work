import { isValidDocumentRootId } from '../core.ts';
import type { StoragePort } from './store.ts';

// A separate bucket for inbox tasks never creates or impersonates a Work.
export const UNASSIGNED_CLOCK = '@unassigned';
const validScope = (id: unknown): id is string => id === UNASSIGNED_CLOCK || isValidDocumentRootId(id);
interface TaskRef { id: string; title: string }
type TaskTotals = Record<string, number>;
export type FocusAction = 'start' | 'pause' | 'resume' | 'finish' | 'rest';
type StoredPhase = 'idle' | 'focus' | 'rest-ready' | 'rest';
type FocusPhase = StoredPhase | 'focus-paused' | 'rest-paused';
interface FocusDurations {
  focusMinutes: number;
  restMinutes: number;
}
interface WorkClock extends FocusDurations {
  task?: TaskRef;
  workId: string;
  totalMs: number;
  phase: StoredPhase;
  remainingMs: number;
  startedAtMs: number | null;
}
interface ClockState {
  taskTotals: TaskTotals;
  works: Map<string, WorkClock>;
  totalMs: number;
  running: WorkClock | null;
}
const stateKey = Symbol('work focus snapshot');
export interface FocusSnapshot {
  readonly revision: number;
  readonly [stateKey]: ClockState;
}
export interface FocusPort {
  read(): Promise<FocusSnapshot>;
  act(workId: string, action: FocusAction, expectedRevision: number, minutes?: number): Promise<FocusSnapshot>;
  subscribe(listener: () => void): () => void;
}
interface Options {
  storage: StoragePort;
  pluginName: string;
  hasWork: (id: string) => Promise<boolean>;
  now?: () => number;
  withWriter?: <T>(name: string, run: () => Promise<T>) => Promise<T>;
  onPeriodEnded?: (period: 'focus' | 'rest') => void;
}

const KEY = 'work-focus-v1';
const MINUTE_MS = 60_000;
export const FOCUS_MINUTES = Object.freeze({ default: 25, max: 180 });
export const REST_MINUTES = Object.freeze({ default: 5, max: 60 });
const defaultDurations = { focusMinutes: FOCUS_MINUTES.default, restMinutes: REST_MINUTES.default };
const legacyFields = ['workId', 'totalMs', 'phase', 'remainingMs', 'startedAtMs'];
const variableFields = [...legacyFields, 'focusMinutes', 'restMinutes'];
const allowed: Record<FocusAction, readonly FocusPhase[]> = {
  start: ['idle', 'rest-ready'],
  pause: ['focus', 'rest'],
  resume: ['focus-paused', 'rest-paused'],
  finish: ['focus', 'focus-paused', 'rest', 'rest-paused'],
  rest: ['rest-ready'],
};
const invalid = () => new Error('专注计时记录损坏或版本不兼容，请核对原记录');
const changed = () => new Error('专注计时状态已变化，请刷新后再操作');

function exactFields(value: unknown, fields: string[]): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === fields.length && fields.every(key => Object.hasOwn(value, key));
}
function milliseconds(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
function validMinutes(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max;
}
function duration(phase: StoredPhase, lengths: FocusDurations): number {
  const minutes = phase === 'rest' || phase === 'rest-ready' ? lengths.restMinutes : lengths.focusMinutes;
  return minutes * MINUTE_MS;
}
function afterExpiry(phase: StoredPhase) {
  return phase === 'focus' ? 'rest-ready' : 'idle';
}
function parseClock(value: unknown, schema: 1 | 2 | 3): WorkClock {
  let task: TaskRef | undefined;
  if (schema === 3 && exactFields(value, [...variableFields, 'task'])) {
    const ref = value.task;
    if (value.phase !== 'focus' || !exactFields(ref, ['id', 'title']) || !isValidDocumentRootId(ref.id)
      || typeof ref.title !== 'string' || !ref.title.trim() || ref.title.length > 128) throw invalid();
    task = {id: ref.id, title: ref.title};
  } else if (!exactFields(value, schema === 1 ? legacyFields : variableFields)) throw invalid();
  const { workId, phase, totalMs, remainingMs, startedAtMs } = value;
  const { focusMinutes, restMinutes } = schema === 1 ? defaultDurations : value;
  if (!validScope(workId) || (schema !== 3 && workId === UNASSIGNED_CLOCK)
    || (workId === UNASSIGNED_CLOCK && phase === 'focus' && !task) || !milliseconds(totalMs) || !milliseconds(remainingMs)
    || !validMinutes(focusMinutes, FOCUS_MINUTES.max) || !validMinutes(restMinutes, REST_MINUTES.max)
    || !(startedAtMs === null || milliseconds(startedAtMs))
    || !(phase === 'idle' || phase === 'focus' || phase === 'rest-ready' || phase === 'rest')) throw invalid();
  const fullMs = duration(phase, { focusMinutes, restMinutes });
  if (remainingMs === 0 || remainingMs > fullMs) throw invalid();
  if ((phase === 'idle' || phase === 'rest-ready') && (startedAtMs !== null || remainingMs !== fullMs)) throw invalid();
  return { workId, totalMs, phase, remainingMs, startedAtMs, focusMinutes, restMinutes, ...task && {task} };
}
function usesCustomDurations(works: Iterable<WorkClock>): boolean {
  for (const clock of works) {
    if (clock.focusMinutes !== FOCUS_MINUTES.default || clock.restMinutes !== REST_MINUTES.default) return true;
  }
  return false;
}
function checkTotal(state: ClockState): void {
  const possibleGain = state.running?.phase === 'focus' ? state.running.remainingMs : 0;
  if (!milliseconds((state.running?.workId === UNASSIGNED_CLOCK ? state.running.totalMs : state.totalMs) + possibleGain)) throw invalid();
  const active = state.running?.task;
  if (active && !milliseconds((state.taskTotals[active.id] ?? 0) + possibleGain)) throw invalid();
}
// One compact aggregate per task. Snapshots held by pages keep only live or
// paused counters. Only the exclusive writer needs the complete record.
function compact(snapshot: FocusSnapshot): FocusSnapshot {
  const state = snapshot[stateKey], totals = state.taskTotals;
  const keep: TaskTotals = {};
  for (const {task} of state.works.values()) {
    if (task && totals[task.id]) keep[task.id] = totals[task.id];
  }
  state.taskTotals = keep;
  return snapshot;
}
function decode(value: unknown): FocusSnapshot {
  const state: ClockState = { taskTotals: {}, works: new Map(), totalMs: 0, running: null };
  if (value === undefined) return { revision: 0, [stateKey]: state };
  if (exactFields(value, ['schema', 'revision', 'works', 'taskTotals'])) {
    const totals = value.taskTotals;
    if (value.schema !== 3 || !totals || typeof totals !== 'object' || Array.isArray(totals)) throw invalid();
    for (const id in totals) {
      if (!isValidDocumentRootId(id) || !milliseconds((totals as TaskTotals)[id])) throw invalid();
    }
    state.taskTotals = totals as TaskTotals;
  } else if (!exactFields(value, ['schema', 'revision', 'works']) || (value.schema !== 1 && value.schema !== 2)) throw invalid();
  if (!milliseconds(value.revision) || !Array.isArray(value.works)) throw invalid();
  const seenTasks = new Set<string>();
  for (const item of value.works) {
    const clock = parseClock(item, value.schema);
    if (state.works.has(clock.workId)) throw invalid();
    if (clock.task) {
      if (seenTasks.has(clock.task.id)) throw invalid();
      seenTasks.add(clock.task.id);
    }
    if (clock.startedAtMs !== null) {
      if (state.running) throw invalid();
      state.running = clock;
    }
    state.works.set(clock.workId, clock);
    if (clock.workId !== UNASSIGNED_CLOCK) state.totalMs += clock.totalMs;
  }
  if (value.schema === 2 && !usesCustomDurations(state.works.values())) throw invalid();
  checkTotal(state);
  return { revision: value.revision, [stateKey]: state };
}

/** The legacy reader can represent all pending phases and totals once every Work uses 25/5 again. */
function encode(snapshot: FocusSnapshot) {
  const works = Array.from(snapshot[stateKey].works.values());
  const taskTotals = snapshot[stateKey].taskTotals;
  if (works.some(w => w.task || w.workId === UNASSIGNED_CLOCK) || Object.keys(taskTotals).length) {
    return { schema: 3, revision: snapshot.revision, works, taskTotals };
  }
  if (usesCustomDurations(works)) return { schema: 2, revision: snapshot.revision, works };
  const legacyWorks = works.map(({ workId, totalMs, phase, remainingMs, startedAtMs }) =>
    ({ workId, totalMs, phase, remainingMs, startedAtMs }));
  return { schema: 1, revision: snapshot.revision, works: legacyWorks };
}

function elapsed(clock: WorkClock | null, nowMs: number): number {
  if (!clock || clock.startedAtMs === null) return 0;
  return Math.min(clock.remainingMs, Math.max(0, nowMs - clock.startedAtMs));
}

export function focusDurations(snapshot: FocusSnapshot, workId: string): FocusDurations {
  const { focusMinutes, restMinutes } = snapshot[stateKey].works.get(workId) ?? defaultDurations;
  return { focusMinutes, restMinutes };
}

export function projectFocus(snapshot: FocusSnapshot, nowMs: number, workId?: string): {
  totalMs: number; workMs: number; remainingMs: number; phase: FocusPhase; runningWorkId: string | null;
  task?: TaskRef & {totalMs: number};
} {
  if (!milliseconds(nowMs)) throw new Error('专注计时时间无效');
  const state = snapshot[stateKey], running = state.running;
  const clock = workId === undefined ? undefined : state.works.get(workId);
  const elapsedMs = elapsed(running, nowMs);
  const credit = running?.phase === 'focus' ? elapsedMs : 0;
  let phase: FocusPhase = clock?.phase ?? 'idle';
  let remainingMs = clock?.remainingMs ?? FOCUS_MINUTES.default * MINUTE_MS;
  if (running && clock === running) {
    remainingMs -= elapsedMs;
    if (remainingMs === 0) {
      phase = afterExpiry(running.phase);
      remainingMs = duration(phase, running);
    }
  } else if (phase === 'focus') phase = 'focus-paused';
  else if (phase === 'rest') phase = 'rest-paused';
  return {
    phase, remainingMs, totalMs: state.totalMs + (running?.workId === UNASSIGNED_CLOCK ? 0 : credit),
    ...clock?.task && {task: {...clock.task, totalMs: (state.taskTotals[clock.task.id] ?? 0) + (clock === running ? credit : 0)}},
    workMs: (clock?.totalMs ?? 0) + (clock === running ? credit : 0),
    runningWorkId: running && elapsedMs < running.remainingMs ? running.workId : null,
  };
}

/** Active Work first, then paused intervals and Works awaiting a break in their stored order. */
export function focusWorksInProgress(snapshot: FocusSnapshot, nowMs: number): string[] {
  const state = snapshot[stateKey];
  const view = projectFocus(snapshot, nowMs, state.running?.workId);
  const ids = view.runningWorkId ? [view.runningWorkId] : [];
  for (const clock of state.works.values()) {
    const phase = clock === state.running ? view.phase : clock.phase;
    if (clock.workId !== view.runningWorkId && phase !== 'idle') ids.push(clock.workId);
  }
  return ids;
}

function beginPhase(clock: WorkClock, phase: StoredPhase, startedAtMs: number | null): void {
  delete clock.task;
  clock.phase = phase;
  clock.remainingMs = duration(phase, clock);
  clock.startedAtMs = startedAtMs;
}
/** Commit one elapsed segment when handling a user action. Reaching a deadline never starts the next interval. */
function settle(state: ClockState, clock: WorkClock, nowMs: number): void {
  const elapsedMs = elapsed(clock, nowMs);
  if (clock.phase === 'focus') {
    clock.totalMs += elapsedMs;
    if (clock.workId !== UNASSIGNED_CLOCK) state.totalMs += elapsedMs;
    if (clock.task && elapsedMs) {
      const id = clock.task.id;
      state.taskTotals = {...state.taskTotals, [id]: (state.taskTotals[id] ?? 0) + elapsedMs};
    }
  }
  clock.remainingMs -= elapsedMs;
  clock.startedAtMs = null;
  state.running = null;
  if (clock.remainingMs === 0) beginPhase(clock, afterExpiry(clock.phase), null);
}
function startsClock(action: FocusAction): boolean {
  return action === 'start' || action === 'rest' || action === 'resume';
}
function transition(snapshot: FocusSnapshot, workId: string, action: FocusAction, nowMs: number, minutes?: number, task?: TaskRef): FocusSnapshot {
  const view = projectFocus(snapshot, nowMs, workId);
  if (!Object.hasOwn(allowed, action) || !allowed[action].includes(view.phase)) throw changed();
  if (minutes !== undefined) {
    if (action !== 'start' && action !== 'rest') throw new Error('只能在开始专注或休息时设置时长');
    const max = action === 'start' ? FOCUS_MINUTES.max : REST_MINUTES.max;
    if (!validMinutes(minutes, max)) throw new Error(`时长必须是 1 至 ${max} 之间的整数分钟`);
  }
  const state = snapshot[stateKey];
  const takesClock = startsClock(action);
  if (state.running && (takesClock || state.running.workId === workId || view.runningWorkId === null)) {
    settle(state, state.running, nowMs);
  }
  let clock = state.works.get(workId);
  if (!clock) {
    clock = {
      workId, totalMs: 0, phase: 'idle', remainingMs: FOCUS_MINUTES.default * MINUTE_MS,
      startedAtMs: null, ...defaultDurations,
    };
    state.works.set(workId, clock);
  }
  switch (action) {
    case 'start':
      clock.focusMinutes = minutes ?? clock.focusMinutes;
      beginPhase(clock, 'focus', nowMs);
      if (task) clock.task = task;
      break;
    case 'rest':
      clock.restMinutes = minutes ?? clock.restMinutes;
      beginPhase(clock, 'rest', nowMs);
      break;
    case 'resume': clock.startedAtMs = nowMs; break;
    case 'finish': beginPhase(clock, 'idle', null); break;
  }
  if (takesClock) state.running = clock;
  checkTotal(state);
  if (!milliseconds(snapshot.revision + 1)) throw invalid();
  return { revision: snapshot.revision + 1, [stateKey]: state };
}

async function nativeWriter<T>(name: string, run: () => Promise<T>): Promise<T> {
  if (!globalThis.navigator?.locks) throw new Error('当前环境缺少跨窗口专注计时锁');
  return navigator.locks.request(name, { mode: 'exclusive' }, run);
}

interface Change { workId: string; revision: number; started: boolean }
interface Notice {
  workId: string;
  revision: number;
  period: 'focus' | 'rest';
  startedAtMs: number;
  remainingMs: number;
  timer: ReturnType<typeof setTimeout>;
}
function openChannel(scope: string, receive: (change: Change) => void): BroadcastChannel | null {
  try {
    const channel = new BroadcastChannel(scope);
    channel.onmessage = ({ data }) => {
      if (exactFields(data, ['workId', 'revision', 'started']) && validScope(data.workId)
        && milliseconds(data.revision) && typeof data.started === 'boolean') {
        receive({ workId: data.workId, revision: data.revision, started: data.started });
      }
    };
    (channel as BroadcastChannel & { unref?: () => void }).unref?.();
    return channel;
  } catch {
    // Some hosts disable messaging. Local views still receive writes and reread on visibility.
    return null;
  }
}

export class WorkFocusTimer implements FocusPort {
  private readonly scope: string;
  private readonly channel: BroadcastChannel | null;
  private readonly listeners = new Set<() => void>();
  private disposed = false;
  private saving = false;
  private reading?: Promise<FocusSnapshot>;
  private notice: Notice | null = null;

  constructor(private readonly options: Options) {
    this.scope = encodeURIComponent(options.pluginName) + ':' + KEY;
    this.channel = openChannel(this.scope, change => {
      this.updateNotice(change);
      this.notify();
    });
  }

  read(): Promise<FocusSnapshot> {
    // The toolbar, Reader and Work page refresh together. Share the fetch
    // while pending, never a stale value after a save or a peer notification.
    if (this.reading) return this.reading;
    const reading = Promise.resolve().then(() => this.options.storage.loadData(KEY))
      .then(raw => compact(decode(raw))).finally(() => {
        if (this.reading === reading) this.reading = undefined;
      });
    return this.reading = reading;
  }
  // Discard the page snapshot after projecting just the attached task IDs.
  // There is at most one running interval, even across multiple Work views.
  taskSessions(snapshot: FocusSnapshot) {
    const now = (this.options.now ?? Date.now)();
    const items = new Map<string, {workId: string; state: 'running' | 'paused'}>();
    let remainingMs = 0;
    for (const {workId, task} of snapshot[stateKey].works.values()) {
      if (!task) continue;
      const view = projectFocus(snapshot, now, workId);
      if (view.phase === 'focus') {
        remainingMs = view.remainingMs;
        items.set(task.id, {workId, state: 'running'});
      } else if (view.phase === 'focus-paused') items.set(task.id, {workId, state: 'paused'});
    }
    return {items, remainingMs, revision: snapshot.revision};
  }
  async taskFocusMs(id: string): Promise<number> {
    if (!isValidDocumentRootId(id)) throw invalid();
    const state = decode(await this.options.storage.loadData(KEY))[stateKey];
    const credit = state.running?.task?.id === id ? elapsed(state.running, (this.options.now ?? Date.now)()) : 0;
    return (state.taskTotals[id] ?? 0) + credit;
  }
  async act(workId: string, action: FocusAction, expectedRevision: number, minutes?: number): Promise<FocusSnapshot> {
    if (workId === UNASSIGNED_CLOCK && action === 'start') throw changed();
    return this.writeClock(workId, action, expectedRevision, minutes);
  }
  async startTask(workId: string, verify: () => Promise<TaskRef>, expectedRevision?: number): Promise<string> {
    const snapshot = await this.writeClock(workId, 'start', expectedRevision, undefined, {verify});
    return snapshot.message!;
  }
  async stopTask(workId: string, id: string, action: 'pause' | 'finish', expectedRevision: number): Promise<void> {
    await this.writeClock(workId, action, expectedRevision, undefined, {id});
  }
  private async writeClock(workId: string, action: FocusAction, expectedRevision?: number, minutes?: number,
    control?: {verify: () => Promise<TaskRef>} | {id: string}): Promise<FocusSnapshot & {message?: string}> {
    const write = this.options.withWriter ?? nativeWriter;
    return write(this.scope, async () => {
      const current = decode(await this.options.storage.loadData(KEY));
      const verify = control && 'verify' in control ? control.verify : undefined;
      if (this.disposed || ((!verify || expectedRevision !== undefined) && current.revision !== expectedRevision)) throw changed();
      if (control && 'id' in control && current[stateKey].works.get(workId)?.task?.id !== control.id) throw changed();
      if (workId !== UNASSIGNED_CLOCK && (!isValidDocumentRootId(workId) || !await this.options.hasWork(workId))) throw new Error('此工作区已不存在');
      const task = await verify?.();
      if (this.disposed) throw changed();
      const now = (this.options.now ?? Date.now)();
      let message: string | undefined;
      if (task) {
        if (!isValidDocumentRootId(task.id) || !task.title.trim() || task.title.length > 128) throw invalid();
        const view = projectFocus(current, now, workId);
        // Never silently replace an unfinished interval or transfer previous
        // time when a task changes Work during a session.
        for (const clock of current[stateKey].works.values()) {
          if (clock.workId !== workId && clock.task?.id === task.id && projectFocus(current, now, clock.workId).phase !== 'rest-ready')
            throw Error('任务归属已变化，请先在番茄钟结束原来的专注。');
        }
        if (view.phase === 'focus' && view.task?.id === task.id)
          return {...compact(current), message: '本任务专注中，可在顶部番茄钟查看。'};
        if (view.phase === 'focus-paused' && view.task?.id === task.id) action = 'resume';
        else if (view.phase !== 'idle' && view.phase !== 'rest-ready')
          throw Error('已有计时，请先在顶部番茄钟结束本轮。');
        const prior = view.runningWorkId && view.runningWorkId !== workId ? '已暂停上一轮计时，' : '';
        message = prior + (action === 'resume' ? '已继续专注' : '已开始专注') + '，可在顶部番茄钟查看。';
      }
      const next = transition(current, workId, action, now, minutes, task);
      const record = encode(next);
      this.saving = true;
      try {
        await this.options.storage.saveData(KEY, record);
        const change = { workId, revision: next.revision, started: startsClock(action) };
        try { this.channel?.postMessage(change); } catch { /* Readers also refresh on visibility. */ }
        if (!this.disposed) {
          this.updateNotice(change);
          if (change.started) this.armNotice(next);
          this.notify();
        }
        return {...compact(next), ...message && {message}};
      } finally {
        this.saving = false;
        if (this.disposed) this.channel?.close();
      }
    });
  }
  private updateNotice(change: Change): void {
    const notice = this.notice;
    if (!notice || change.revision <= notice.revision) return;
    // Finishing a different paused Work leaves this segment intact. A missing revision is ambiguous.
    if (change.revision === notice.revision + 1 && !change.started && change.workId !== notice.workId) {
      notice.revision = change.revision;
    } else this.cancelNotice();
  }
  private armNotice(snapshot: FocusSnapshot): void {
    const clock = snapshot[stateKey].running;
    if (!this.options.onPeriodEnded || !clock || clock.startedAtMs === null
      || (clock.phase !== 'focus' && clock.phase !== 'rest')) return;
    const now = (this.options.now ?? Date.now)();
    const delay = Math.max(0, clock.remainingMs - (now - clock.startedAtMs));
    const notice: Notice = {
      workId: clock.workId, period: clock.phase, revision: snapshot.revision,
      startedAtMs: clock.startedAtMs, remainingMs: clock.remainingMs,
      timer: setTimeout(() => { void this.checkNotice(notice); }, delay),
    };
    notice.timer.unref?.();
    this.notice = notice;
  }
  private async checkNotice(notice: Notice): Promise<void> {
    try {
      await (this.options.withWriter ?? nativeWriter)(this.scope, async () => {
        if (this.notice !== notice) return;
        const current = decode(await this.options.storage.loadData(KEY)), clock = current[stateKey].running;
        if (!clock || current.revision !== notice.revision || clock.workId !== notice.workId
          || clock.phase !== notice.period || clock.startedAtMs !== notice.startedAtMs
          || clock.remainingMs !== notice.remainingMs || (notice.workId !== UNASSIGNED_CLOCK && !await this.options.hasWork(notice.workId))) return;
        if (this.notice === notice && elapsed(clock, (this.options.now ?? Date.now)()) === notice.remainingMs) {
          this.options.onPeriodEnded?.(notice.period);
        }
      });
    } catch { /* An unverified deadline cannot produce a completion notice. */ }
    finally { if (this.notice === notice) this.cancelNotice(); }
  }
  private cancelNotice(): void {
    if (this.notice) clearTimeout(this.notice.timer);
    this.notice = null;
  }
  private notify(): void {
    this.reading = undefined;
    for (const listener of this.listeners) {
      try { listener(); } catch (error) { console.error('专注计时视图更新失败', error); }
    }
  }
  subscribe(listener: () => void): () => void {
    if (!this.disposed) this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
  dispose(): void {
    this.disposed = true;
    this.reading = undefined;
    this.cancelNotice();
    this.listeners.clear();
    if (!this.saving) this.channel?.close();
  }
}
