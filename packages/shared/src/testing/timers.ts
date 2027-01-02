import type { IntervalTimerFns } from '../lib/timers.js';

interface Task {
  id: number;
  at: number;
  rank: number;
  every: number | undefined;
  run: () => void;
}

interface TimerCore {
  now(): number;
  schedule(run: () => void, ms: number): unknown;
  unschedule(handle: unknown): void;
  scheduleEvery(run: () => void, ms: number): unknown;
  unscheduleEvery(handle: unknown): void;
  takeDue(target: number): (() => void) | undefined;
  setNow(value: number): void;
  pending(): number;
}

function timerCoreOf(start: number): TimerCore {
  let now = start;
  let id = 0;
  let rank = 0;
  const tasks = new Map<number, Task>();
  const schedule = (run: () => void, ms: number, every: number | undefined): unknown => {
    id += 1;
    rank += 1;
    tasks.set(id, { id, at: now + Math.max(0, ms), rank, every, run });
    return id;
  };
  return {
    now: () => now,
    schedule: (run, ms) => schedule(run, ms, undefined),
    unschedule: (handle) => {
      tasks.delete(handle as number);
    },
    scheduleEvery: (run, ms) => schedule(run, ms, Math.max(1, ms)),
    unscheduleEvery: (handle) => {
      tasks.delete(handle as number);
    },
    takeDue(target) {
      let next: Task | undefined;
      for (const task of tasks.values()) {
        if (task.at > target) continue;
        if (next === undefined || task.at < next.at || (task.at === next.at && task.rank < next.rank)) next = task;
      }
      if (next === undefined) return undefined;
      now = next.at;
      if (next.every === undefined) tasks.delete(next.id);
      else {
        next.at += next.every;
        rank += 1;
        next.rank = rank;
      }
      return next.run;
    },
    setNow: (value) => {
      now = value;
    },
    pending: () => tasks.size,
  };
}

function advanceCore(core: TimerCore, target: number): void {
  for (;;) {
    const run = core.takeDue(target);
    if (run === undefined) break;
    run();
  }
  core.setNow(target);
}

export interface ManualTimers extends IntervalTimerFns {
  now(): number;
  advance(ms: number): void;
  pending(): number;
}

export function createManualTimers(start = 0): ManualTimers {
  const core = timerCoreOf(start);
  return {
    now: core.now,
    setTimeout: core.schedule,
    clearTimeout: core.unschedule,
    setInterval: core.scheduleEvery,
    clearInterval: core.unscheduleEvery,
    advance(ms) {
      advanceCore(core, core.now() + Math.max(0, ms));
    },
    pending: core.pending,
  };
}

export interface AwaitableManualTimers extends ManualTimers {
  delays(): readonly number[];
  advanceAsync(ms: number, turns?: number): Promise<void>;
}

export function createAwaitableManualTimers(start = 0): AwaitableManualTimers {
  const core = timerCoreOf(start);
  const seen: number[] = [];
  const setTimeout = (run: () => void, ms: number): unknown => {
    seen.push(ms);
    return core.schedule(run, ms);
  };
  const setInterval = (run: () => void, ms: number): unknown => {
    seen.push(ms);
    return core.scheduleEvery(run, ms);
  };
  const flush = async (turns: number): Promise<void> => {
    for (let turn = 0; turn < turns; turn += 1) await Promise.resolve();
  };
  return {
    now: core.now,
    setTimeout,
    clearTimeout: core.unschedule,
    setInterval,
    clearInterval: core.unscheduleEvery,
    delays: () => seen,
    async advanceAsync(ms, turns = 20) {
      const target = core.now() + Math.max(0, ms);
      for (;;) {
        const run = core.takeDue(target);
        if (run === undefined) break;
        run();
        await flush(turns);
      }
      core.setNow(target);
      await flush(turns);
    },
    advance(ms) {
      advanceCore(core, core.now() + Math.max(0, ms));
    },
    pending: core.pending,
  };
}
