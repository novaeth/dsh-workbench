import type { Hold, HoldMiss, HoldMove } from './hold.js';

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
