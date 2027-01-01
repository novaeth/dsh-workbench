import type { IntervalTimerFns } from '../lib/timers.js';

interface Task {
  at: number;
  seq: number;
  every: number | undefined;
  run: () => void;
}

export interface ManualTimers extends IntervalTimerFns {
  now(): number;
  advance(ms: number): void;
  pending(): number;
}

export function createManualTimers(start = 0): ManualTimers {
  let now = start;
  let seq = 0;
  const tasks = new Map<number, Task>();
  const schedule = (run: () => void, ms: number, every: number | undefined): unknown => {
    seq += 1;
    tasks.set(seq, { at: now + Math.max(0, ms), seq, every, run });
    return seq;
  };
  const cancel = (handle: unknown): void => {
    tasks.delete(handle as number);
  };
  return {
    now: () => now,
    setTimeout: (run, ms) => schedule(run, ms, undefined),
    clearTimeout: cancel,
    setInterval: (run, ms) => schedule(run, ms, Math.max(1, ms)),
    clearInterval: cancel,
    advance(ms) {
      const target = now + Math.max(0, ms);
      for (;;) {
        let next: Task | undefined;
        for (const task of tasks.values()) {
          if (task.at > target) continue;
          if (next === undefined || task.at < next.at || (task.at === next.at && task.seq < next.seq)) next = task;
        }
        if (next === undefined) break;
        now = next.at;
        if (next.every === undefined) tasks.delete(next.seq);
        else {
          next.at += next.every;
          next.seq = ++seq;
          tasks.delete(next.seq - 1);
          tasks.set(next.seq, next);
        }
        next.run();
      }
      now = target;
    },
    pending: () => tasks.size,
  };
}
