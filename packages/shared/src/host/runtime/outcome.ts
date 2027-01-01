import { messageOf } from '../../contract/guards.js';

export type ValueOutcome<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: string };

export function outcomeOf<T>(work: () => T): ValueOutcome<T> {
  try {
    return { ok: true, value: work() };
  } catch (error) {
    return { ok: false, reason: messageOf(error) };
  }
}
