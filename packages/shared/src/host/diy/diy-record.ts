import { clockStampOf } from '../runtime/time.js';
import { recordRefusalOf } from './hold-refusal.js';
import { beginMove, createHold } from './hold.js';
import { releaseBy } from './hold-release.js';

export type RecordPhase = 'armed' | 'recording' | 'finished';


export const RECORD_STALE_MS = 15 * 60 * 1000;


export interface RecordExpect {
  readonly method: string;
  readonly urlContains: string;
}


export interface RecordState {
  readonly phase: RecordPhase;
  readonly sessionId: string;
  readonly workspace: string;
  readonly unit: string;
  readonly name: string;
  readonly url: string;
  readonly title: string;
  readonly action: string;
  readonly expect: RecordExpect | null;
  readonly captureFile: string;
  readonly startedAt: number;
  readonly t0: number | null;
  readonly t1: number | null;
  readonly shotsSeen: number;
  readonly at: number;
}


export interface RecordPact {
  readonly sessionId: string;
  readonly workspace: string;
  readonly unit: string;
  readonly name: string;
  readonly url: string;
  readonly title: string;
  readonly action: string;
  readonly expect: RecordExpect | null;
  readonly captureFile: string;
  readonly now: number;
}


export type RecordRefusal =
  | 'already-held'
  | 'held-by-other'
  | 'not-owner'
  | 'none'
  | 'already-recording'
  | 'not-armed'
  | 'not-recording'
  | 'not-finished';


export type RecordMove =
  | { readonly ok: true; readonly state: RecordState }
  | { readonly ok: false; readonly code: RecordRefusal };


export type RecordIntent = 'peek' | 'halt' | 'stop';


export function parseRecordIntent(raw: unknown): RecordIntent | null {
  return raw === 'peek' || raw === 'halt' || raw === 'stop' ? raw : null;
}


export interface RecordStore {
  readonly release?: ((state: RecordState) => Promise<{ readonly tab: boolean; readonly capture: boolean }>) | undefined;
  live(now: number): RecordState | null;
  begin(pact: RecordPact): RecordMove;
  started(sessionId: string, at: number, now: number): RecordMove;
  finished(sessionId: string, at: number, now: number): RecordMove;
  shotSeen(sessionId: string, n: number, now: number): RecordMove;
  stop(sessionId: string, now: number): RecordMove;
}

function recordSeedOf(pact: RecordPact, now: number): RecordState {
  const who = { sessionId: pact.sessionId, workspace: pact.workspace, unit: pact.unit, name: pact.name };
  const page = { url: pact.url, title: pact.title };
  return {
    phase: 'armed',
    ...who,
    ...page,
    action: pact.action,
    expect: pact.expect,
    captureFile: pact.captureFile,
    startedAt: now,
    t0: null,
    t1: null,
    shotsSeen: 0,
    at: now,
  };
}


export function createRecordStore(): RecordStore {
  const hold = createHold<RecordState>(RECORD_STALE_MS);
  const phaseMove = (
    action: 'started' | 'finished',
    sessionId: string,
    now: number,
    next: (found: RecordState) => RecordState,
  ): RecordMove => {
    const refusal = recordRefusalOf(hold.live(now), action, sessionId);
    if (refusal !== null) return { ok: false, code: refusal };
    return hold.move(sessionId, now, (found) => ({ ok: true, state: next(found) }));
  };
  const phaseOf = (
    found: RecordState,
    phase: 'recording' | 'finished',
    at: number,
    now: number,
  ): RecordState =>
    phase === 'recording'
      ? { ...found, phase, t0: at, at: now }
      : { ...found, phase, t1: at, at: now };

  return {
    live: (now) => hold.live(now),

    begin: (pact) => beginMove(hold, pact, recordSeedOf),

    started: (sessionId, at, now) =>
      phaseMove('started', sessionId, now, (found) => phaseOf(found, 'recording', at, now)),

    finished: (sessionId, at, now) =>
      phaseMove('finished', sessionId, now, (found) => phaseOf(found, 'finished', at, now)),

    shotSeen(sessionId, n, now) {
      return hold.move(sessionId, now, (found) => ({ ok: true, state: { ...found, shotsSeen: n, at: now } }));
    },

    stop(sessionId, now) {
      return releaseBy(hold, sessionId, now, (state) => recordRefusalOf(state, 'stop', sessionId));
    },
  };
}


export function recordOwnerText(state: RecordState): string {
  const at = clockStampOf(state.startedAt);
  return `会话 ${state.sessionId}（自 ${at} 起在录 ${state.unit} 的「${state.action}」）`;
}
