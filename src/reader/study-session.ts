import {isValidDocumentRootId} from '../core.ts';
import type {StoragePort} from '../work/store.ts';
import {readerNoteId, type ReaderWorkspace} from './contracts.ts';
import {isRating, type ReviewRating, type ReviewRun} from './review-types.ts';
import {operation, record} from './work-map-types.ts';

export const studyAnswerLimit = 4000;
const roundSize = 3;
type Mode = 'new' | 'again' | 'all';
export interface StudySession {
  mode: Mode;
  indices: number[];
  start: number;
  position: number;
  draft: string;
  choice: number | null;
  revealed: boolean;
  grading: {before: ReviewRating | null; rating: ReviewRating} | null;
  noted: number[];
}
const emptyAnswer = {draft: '', choice: null, revealed: false, grading: null};
export const roundEnd = (session: StudySession) => Math.min(session.start + roundSize, session.indices.length);
export const currentCard = (session: StudySession) =>
  session.position < roundEnd(session) ? session.indices[session.position] : undefined;

export function startStudy(run: ReviewRun, mode: Mode, noted: number[] = []): StudySession {
  const indices = run.ratings.flatMap((rating, index) =>
    mode === 'all' || (mode === 'new' ? rating === null : rating === 'again') ? [index] : []);
  return {mode, indices, start: 0, position: 0, ...emptyAnswer, noted};
}
export function continueStudy(session: StudySession): StudySession {
  return {...session, start: roundEnd(session), position: roundEnd(session), ...emptyAnswer};
}
export const advanceStudy = (session: StudySession): StudySession =>
  ({...session, position: session.position + 1, ...emptyAnswer});

/** The grade and the private cursor are separate local writes. A matching saved intent
 * completes a lost acknowledgement, including an unchanged grade during a repeat. */
export function reconcileStudy(session: StudySession, run: ReviewRun): StudySession {
  let next = session;
  for (let index = currentCard(next); index !== undefined; index = currentCard(next)) {
    if (!(next.grading && run.ratings[index] === next.grading.rating) &&
        !(next.mode === 'new' && run.ratings[index] !== null)) break;
    next = advanceStudy(next);
  }
  return next;
}

const invalid = () => Error('本轮复习草稿与当前题卡不符，原记录已保留。');
/** An article-only deck shares grades across notebooks, but each notebook has
 * a private cursor. Another notebook may have finished several rounds. */
export function resumeStudy(session: StudySession, run: ReviewRun): StudySession {
  const next = reconcileStudy(session,run);
  if (next.mode === 'new') {
    if (!run.ratings.includes(null)) return startStudy(run,'new',next.noted);
    const remaining = next.indices.slice(next.position);
    if (run.ratings.some((rating,i) => rating === null && !remaining.includes(i))) throw invalid();
  } else if (run.ratings.includes(null) || !next.indices.length ||
      next.mode === 'all' && next.indices.length !== run.cards.length) throw invalid();
  return next;
}

const changed = () => Error('本轮复习草稿已在其他窗口变化，请重新读取进度。');
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const exact = (value: Record<string, unknown>, keys: string[]) =>
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const indexList = (value: unknown, count: number): value is number[] => Array.isArray(value) &&
  value.length <= count && Array.from(value).every(i => Number.isInteger(i) && i >= 0 && i < count) &&
  new Set(value).size === value.length;

function readSession(value: unknown, run: ReviewRun): StudySession {
  if (!record(value) || !exact(value,['mode','indices','start','position','draft','choice','revealed','grading','noted']) ||
      (value.mode !== 'new' && value.mode !== 'again' && value.mode !== 'all') ||
      !indexList(value.indices, run.cards.length) || !indexList(value.noted, run.cards.length) ||
      typeof value.start !== 'number' || !Number.isInteger(value.start) || value.start < 0 ||
      value.start % roundSize !== 0 || value.start > value.indices.length ||
      typeof value.position !== 'number' || !Number.isInteger(value.position) || value.position < value.start ||
      value.position > Math.min(value.indices.length, value.start + roundSize) ||
      typeof value.draft !== 'string' || value.draft.length > studyAnswerLimit || typeof value.revealed !== 'boolean' ||
      !(value.choice === null || value.choice === 0 || value.choice === 1 || value.choice === 2) ||
      !(value.grading === null || record(value.grading) && exact(value.grading,['before','rating']) &&
        (value.grading.before === null || isRating(value.grading.before)) && isRating(value.grading.rating))) throw invalid();
  const session = value as unknown as StudySession;
  const index = currentCard(session);
  if (index === undefined) {
    if (session.draft || session.revealed || session.choice !== null || session.grading) throw invalid();
  } else {
    const card = run.cards[index];
    if ((session.choice !== null) !== (card.format === 'choice' && session.revealed) ||
        session.grading && (!session.revealed || card.format === 'choice' &&
          session.grading.rating !== (session.choice === card.correctIndex ? 'known' : 'again'))) throw invalid();
  }
  return {mode:session.mode, indices:[...session.indices], start:session.start, position:session.position,
    draft:session.draft, choice:session.choice, revealed:session.revealed,
    grading:session.grading ? {before:session.grading.before,rating:session.grading.rating} : null, noted:[...session.noted]};
}

const queues = new Map<string, Promise<void>>();
const writes = new WeakMap<StoragePort, Set<Promise<void>>>();

/** Panel disposal enqueues its last draft synchronously before the plugin starts draining. */
export async function flushStudyWrites(storage: StoragePort): Promise<void> {
  const outstanding = writes.get(storage);
  let failure: PromiseRejectedResult | undefined;
  while (outstanding?.size) {
    const finished = await Promise.allSettled([...outstanding]);
    failure ??= finished.find(item => item.status === 'rejected');
  }
  if (failure) throw failure.reason;
}

function inOrder<T>(key: string, locks: LockManager | undefined, work: () => Promise<T>): Promise<T> {
  const previous = queues.get(key) ?? Promise.resolve();
  const next = previous.then(async () => {
    if (locks) return await locks.request('hermes-' + key, work);
    return work();
  });
  const tail = next.then(() => {}, () => {});
  queues.set(key, tail);
  void tail.then(() => { if (queues.get(key) === tail) queues.delete(key); });
  return next;
}

interface StudyEntry {schemaVersion: 1; scope: string[]; revision: number; session: StudySession}

/** Scope the scratchpad even for article-only decks shared by two Reader workspaces.
 * Records contain the reader's own text and choice index; evidence stays in the original deck. */
export class StudyJournal {
  private readonly key: string;
  private readonly scope: string[];
  private expected: StudyEntry | null = null;
  private unverified?: StudyEntry;
  constructor(private readonly storage: StoragePort, workId: string, workspace: ReaderWorkspace,
              private readonly run: ReviewRun, private readonly locks?: LockManager) {
    const ids = [workId, workspace.workspaceId, workspace.sourceDocumentId, readerNoteId(workspace)];
    if (!ids.every(isValidDocumentRootId) || !operation(run.operationId)) throw invalid();
    this.key = 'reader-study-v1-' + [...ids, run.operationId].join('-');
    this.scope = [...ids, run.operationId, String(run.reviewVersion ?? 1), run.workspaceId, run.sourceDigest, run.notesDigest ?? ''];
  }
  private async read(): Promise<StudyEntry | null> {
    const saved = await this.storage.loadData(this.key);
    if (saved === undefined || saved === '') return null;
    if (!record(saved) || !exact(saved,['schemaVersion','scope','revision','session']) ||
        saved.schemaVersion !== 1 || !equal(saved.scope,this.scope) || typeof saved.revision !== 'number' ||
        !Number.isSafeInteger(saved.revision) || saved.revision < 1) throw invalid();
    return {schemaVersion:1,scope:this.scope,revision:saved.revision,session:readSession(saved.session,this.run)};
  }
  load(): Promise<StudySession | null> {
    return inOrder(this.key, this.locks, async () => {
      this.expected = await this.read();
      return this.expected?.session ?? null;
    });
  }
  private async latest(): Promise<StudyEntry | null> {
    const actual = await this.read();
    if (this.unverified && equal(actual,this.unverified)) {
      this.expected = this.unverified;
      this.unverified = undefined;
    }
    if (!equal(actual,this.expected)) throw changed();
    return actual;
  }
  guard<T>(effect: () => Promise<T>): Promise<T> {
    return inOrder(this.key, this.locks, async () => {
      await this.latest();
      return effect();
    });
  }
  save(session: StudySession): Promise<void> {
    const pending = inOrder(this.key, this.locks, async () => {
      const before = await this.latest();
      if (before && equal(before.session, session)) return;
      const next: StudyEntry = {schemaVersion:1, scope:this.scope, revision:(before?.revision ?? 0) + 1,
        session:readSession(session, this.run)};
      this.unverified = next;
      let failure: {error: unknown} | undefined;
      try { await this.storage.saveData(this.key, next); }
      catch (error) { failure = {error}; }
      // A lost receipt can follow a successful write. Accept only this exact revision.
      if (!equal(await this.read(), next)) {
        if (failure) throw failure.error;
        throw Error('本轮复习草稿写后核验失败，请重新读取进度。');
      }
      this.expected = next;
      this.unverified = undefined;
    });
    const outstanding = writes.get(this.storage) ?? new Set<Promise<void>>();
    writes.set(this.storage,outstanding);
    outstanding.add(pending);
    const done = () => { outstanding.delete(pending); };
    void pending.then(done,done);
    return pending;
  }
}
