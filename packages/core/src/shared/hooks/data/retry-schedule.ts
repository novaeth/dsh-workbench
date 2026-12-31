export interface RetrySchedule {
  schedule(): void;
  clear(): void;
  reset(): void;
}

export interface RetryScheduleOptions {
  readonly repeat?: boolean | undefined;
}

export function createRetrySchedule(
  delays: readonly number[],
  onRetry: () => void,
  options: RetryScheduleOptions = {},
): RetrySchedule {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;
  const clear = (): void => {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
  };
  return {
    schedule() {
      if (timer !== null) return;
      const delay = options.repeat ? delays[attempt % delays.length] : delays[attempt];
      if (delay === undefined) return;
      timer = setTimeout(() => {
        timer = null;
        attempt += 1;
        onRetry();
      }, delay);
    },
    clear,
    reset() {
      clear();
      attempt = 0;
    },
  };
}
