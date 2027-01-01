import { clockStampOf } from '../runtime/time.js';
import { debugRefusalOf } from './hold-refusal.js';
import { beginMove, createHold } from './hold.js';
import { releaseBy } from './hold-release.js';

export type DebugPhase = 'debugging' | 'paused';


export type DebugIntent = 'pause' | 'resume' | 'stop';


export function parseDebugIntent(value: unknown): DebugIntent | null {
  return value === 'pause' || value === 'resume' || value === 'stop' ? value : null;
}


export const DEBUG_STALE_MS = 4 * 60 * 60 * 1000;


export interface DebugState {
  readonly phase: DebugPhase;
  readonly sessionId: string;
  readonly workspacePath: string;
  readonly title: string;
  readonly board: string;
  readonly unit: string;
  readonly name: string;
  readonly startedAt: number;
  readonly at: number;
}


export interface DebugPact {
  readonly sessionId: string;
  readonly workspacePath: string;
  readonly title: string;
  readonly board: string;
  readonly unit: string;
  readonly name: string;
  readonly now: number;
}


export type DebugRefusal =
  | 'already-held'
  | 'held-by-other'
  | 'not-owner'
  | 'none'
  | 'already-paused'
  | 'already-debugging';


export type DebugMove =
  | { readonly ok: true; readonly state: DebugState }
  | { readonly ok: false; readonly code: DebugRefusal };


export interface DebugStore {
  live(now: number): DebugState | null;
  begin(pact: DebugPact): DebugMove;
  pause(sessionId: string, now: number): DebugMove;
  resume(sessionId: string, now: number): DebugMove;
  stop(sessionId: string, now: number): DebugMove;
  settle?(): Promise<void>;
}

function debugSeedOf(pact: DebugPact, now: number): DebugState {
  const who = { sessionId: pact.sessionId, workspacePath: pact.workspacePath, title: pact.title };
  const where = { board: pact.board, unit: pact.unit, name: pact.name };
  return { phase: 'debugging', ...who, ...where, startedAt: now, at: now };
}


export function createDebugStore(): DebugStore {
  const hold = createHold<DebugState>(DEBUG_STALE_MS);

  const turn = (phase: DebugPhase) => (sessionId: string, now: number): DebugMove => {
    const held = hold.live(now);
    const refusal = debugRefusalOf(held, phase === 'paused' ? 'pause' : 'resume', sessionId);
    if (refusal !== null) return { ok: false, code: refusal };
    return hold.move(sessionId, now, (found) => ({ ok: true, state: { ...found, phase, at: now } }));
  };

  return {
    live: (now) => hold.live(now),

    begin(pact) {
      const refusal = debugRefusalOf(hold.live(pact.now), 'start', pact.sessionId);
      if (refusal !== null) return { ok: false, code: refusal };
      return beginMove(hold, pact, debugSeedOf);
    },

    pause: turn('paused'),

    resume: turn('debugging'),

    stop(sessionId, now) {
      return releaseBy(hold, sessionId, now, (state) => debugRefusalOf(state, 'stop', sessionId));
    },
  };
}


export function debugOwnerText(state: DebugState): string {
  return `会话 ${state.sessionId}（自 ${clockStampOf(state.startedAt)} 起在调试 ${state.unit}）`;
}
