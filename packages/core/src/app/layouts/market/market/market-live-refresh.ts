import { armTimer, cancelTimer, createLifetime, createTimerSlot, type TimerSlot, type TimerFns } from '@/kernel/client/store-kit';

export const MARKET_LIVE_POLL_MS = 1500;

export interface MarketLiveRefreshDeps {
  readonly poll: () => void;
  readonly timers: TimerFns;
  readonly visible: () => boolean;
  readonly onVisibilityChange: (listener: () => void) => () => void;
}

export interface MarketLiveRefreshSession {
  setActive(active: boolean): void;
  dispose(): void;
}

export function createMarketLiveRefresh(deps: MarketLiveRefreshDeps): MarketLiveRefreshSession {
  let active = false;
  const lifetime = createLifetime();
  const timer: TimerSlot = createTimerSlot();
  const disarm = (): void => {
    cancelTimer(timer, (handle) => deps.timers.clearTimeout(handle));
  };
  const arm = (): void => {
    if (lifetime.disposed || !active || !deps.visible() || timer.active) return;
    armTimer(timer, (run, ms) => deps.timers.setTimeout(run, ms), MARKET_LIVE_POLL_MS, () => {
      if (lifetime.disposed || !active || !deps.visible()) return;
      deps.poll();
      arm();
    });
  };
  const sync = (): void => {
    if (lifetime.disposed || !active || !deps.visible()) {
      disarm();
      return;
    }
    arm();
  };
  const stopVisibility = deps.onVisibilityChange(sync);
  lifetime.onDispose(() => {
    active = false;
    disarm();
    stopVisibility();
  });
  return {
    setActive(next) {
      if (lifetime.disposed || active === next) return;
      active = next;
      sync();
    },
    dispose() {
      lifetime.dispose();
    },
  };
}
