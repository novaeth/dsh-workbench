export interface TimerFns {
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  setInterval?(run: () => void, ms: number): unknown;
  clearInterval?(handle: unknown): void;
  unref?(handle: unknown): void;
  now?(): number;
}

export interface IntervalTimerFns extends TimerFns {
  setInterval(run: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface ClockTimerFns extends TimerFns {
  now(): number;
}

export const systemTimers: ClockTimerFns & IntervalTimerFns = {
  setTimeout: (run, ms) => globalThis.setTimeout(run, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
  setInterval: (run, ms) => globalThis.setInterval(run, ms),
  clearInterval: (handle) => globalThis.clearInterval(handle as ReturnType<typeof setInterval>),
  unref: (handle) => {
    (handle as { unref?: () => void }).unref?.();
  },
  now: () => Date.now(),
};

export interface TimerSlot {
  active: boolean;
  handle: unknown;
}

export function createTimerSlot(): TimerSlot {
  return { active: false, handle: undefined };
}

export function armTimer(
  slot: TimerSlot,
  schedule: (run: () => void, ms: number) => unknown,
  ms: number,
  run: () => void,
): void {
  slot.active = true;
  slot.handle = schedule(() => {
    slot.active = false;
    slot.handle = undefined;
    run();
  }, ms);
}

export function cancelTimer(slot: TimerSlot, clear: (handle: unknown) => void): void {
  if (!slot.active) return;
  slot.active = false;
  const handle = slot.handle;
  slot.handle = undefined;
  clear(handle);
}
