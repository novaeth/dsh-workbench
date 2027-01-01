import { armTimer, cancelTimer, createTimerSlot, systemTimers, type TimerFns } from '@dsh-workbench/shared';

export interface RetrySchedule {
  schedule(): void;
  clear(): void;
  reset(): void;
}

export interface RetryScheduleOptions {
  readonly repeat?: boolean | undefined;
  readonly timers?: TimerFns | undefined;
}

export function createRetrySchedule(
  delays: readonly number[],
  onRetry: () => void,
  options: RetryScheduleOptions = {},
): RetrySchedule {
  const timers = options.timers ?? systemTimers;
  const slot = createTimerSlot();
  let attempt = 0;
  const clear = (): void => {
    cancelTimer(slot, (handle) => timers.clearTimeout(handle));
  };
  return {
    schedule() {
      if (slot.active) return;
      const delay = options.repeat ? delays[attempt % delays.length] : delays[attempt];
      if (delay === undefined) return;
      armTimer(slot, (run, wait) => timers.setTimeout(run, wait), delay, () => {
        attempt += 1;
        onRetry();
      });
    },
    clear,
    reset() {
      clear();
      attempt = 0;
    },
  };
}
