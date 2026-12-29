import { holdAccessRefusalOf, holdBeginRefusalOf } from './hold-refusal.js';

export interface HoldSlot {
  readonly sessionId: string;
  readonly at: number;
}

export type HoldMiss = 'none' | 'not-owner';

export type HoldBusy = 'already-held' | 'held-by-other';

export type HoldCode = HoldMiss | HoldBusy;

export type HoldMove<T, R> =
  | { readonly ok: true; readonly state: T }
  | { readonly ok: false; readonly code: R };

export interface Hold<T> {
  live(now: number): T | null;
  begin(sessionId: string, now: number, state: (now: number) => T): HoldMove<T, HoldBusy>;
  move<R>(sessionId: string, now: number, next: (found: T) => HoldMove<T, R>): HoldMove<T, HoldCode | R>;
  release(sessionId: string, now: number): HoldMove<T, HoldMiss>;
}

export function createHold<T extends HoldSlot>(staleMs: number): Hold<T> {
  let held: T | null = null;

  const fresh = (now: number): T | null => (held === null || now - held.at > staleMs ? null : held);

  const accessibleOf = (sessionId: string, now: number): HoldMove<T, HoldMiss> => {
    const current = fresh(now);
    const miss = holdAccessRefusalOf(current, sessionId);
    if (miss !== null) return { ok: false, code: miss };
    if (current === null) return { ok: false, code: 'none' };
    return { ok: true, state: current };
  };

  return {
    live(now) {
      return fresh(now);
    },

    begin(sessionId, now, state) {
      const current = fresh(now);
      const busy = holdBeginRefusalOf(current, sessionId);
      if (busy !== null) return { ok: false, code: busy };
      const next = state(now);
      held = next;
      return { ok: true, state: next };
    },

    move(sessionId, now, next) {
      const accessed = accessibleOf(sessionId, now);
      if (!accessed.ok) return accessed;
      const moved = next(accessed.state);
      if (!moved.ok) return moved;
      held = moved.state;
      return moved;
    },

    release(sessionId, now) {
      const accessed = accessibleOf(sessionId, now);
      if (!accessed.ok) return accessed;
      held = null;
      return accessed;
    },
  };
}

export function beginMove<T, P extends { readonly sessionId: string; readonly now: number }>(
  hold: Hold<T>,
  pact: P,
  seed: (pact: P, now: number) => T,
): HoldMove<T, HoldBusy> {
  return hold.begin(pact.sessionId, pact.now, (now) => seed(pact, now));
}

export function releaseBy<T, R>(
  hold: Hold<T>,
  sessionId: string,
  now: number,
  refusalOf: (held: T | null) => R | null,
): HoldMove<T, HoldMiss | R> {
  const refused = refusalOf(hold.live(now));
  if (refused !== null) return { ok: false, code: refused };
  return hold.release(sessionId, now);
}
