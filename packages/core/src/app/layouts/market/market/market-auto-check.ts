import { createLifetime, systemTimers, type ClockTimerFns, logLineOf } from '@dsh-workbench/shared';
import { subscribe, visible } from '@/kernel/client/visibility';
import {
  moduleVersionsCheckedAt,
  moduleVersionsChecking,
  moduleVersionsValue,
  runModuleVersionsRead,
} from './use-module-versions';

export const AUTO_CHECK_BOOT_DELAY_MS = 60_000;
export const AUTO_CHECK_INTERVAL_MS = 60 * 60 * 1000;
export const AUTO_CHECK_VISIBLE_GAP_MS = 10 * 60 * 1000;

export interface MarketAutoCheckDeps {
  readonly now: () => number;
  readonly after: (ms: number, run: () => void) => unknown;
  readonly cancel: (id: unknown) => void;
  readonly run: () => Promise<void>;
  readonly visible: () => boolean;
  readonly lastCheckedAt: () => number | null;
}

export interface MarketAutoCheck {
  start(): void;
  stop(): void;
  noteVisible(): void;
}

interface Armed {
  readonly id: unknown;
}

export function createMarketAutoCheck(deps: MarketAutoCheckDeps): MarketAutoCheck {
  let lastAt: number | null = null;
  let armed: Armed | null = null;
  let lifetime = createLifetime();

  function disarm(): void {
    if (armed === null) return;
    deps.cancel(armed.id);
    armed = null;
  }

  function bindLifetime(): void {
    lifetime.onDispose(disarm);
  }
  bindLifetime();

  function schedule(ms: number): void {
    disarm();
    armed = { id: deps.after(ms, fire) };
  }

  function check(): void {
    lastAt = deps.now();
    void deps.run().catch((error: unknown) => {
      console.warn(logLineOf('后台检查更新失败'), error);
    });
    schedule(AUTO_CHECK_INTERVAL_MS);
  }

  function fire(): void {
    armed = null;
    if (!deps.visible()) return;
    check();
  }

  function lastCheckAt(): number | null {
    const recorded = deps.lastCheckedAt();
    if (recorded === null) return lastAt;
    return lastAt === null ? recorded : Math.max(recorded, lastAt);
  }

  function noteVisible(): void {
    if (!lifetime.started || !deps.visible()) return;
    const last = lastCheckAt();
    if (last === null) {
      check();
      return;
    }
    const elapsed = deps.now() - last;
    if (elapsed >= AUTO_CHECK_VISIBLE_GAP_MS) {
      check();
      return;
    }
    if (armed === null) schedule(AUTO_CHECK_INTERVAL_MS - elapsed);
  }

  return {
    start() {
      lifetime.startOnce(() => {
        schedule(AUTO_CHECK_BOOT_DELAY_MS);
      });
    },
    stop() {
      lifetime.dispose();
      lifetime = createLifetime();
      bindLifetime();
    },
    noteVisible,
  };
}

function autoCheckRun(): Promise<void> {
  if (moduleVersionsChecking(moduleVersionsValue())) return Promise.resolve();
  return runModuleVersionsRead(false);
}

export function startMarketAutoCheck(clock: ClockTimerFns = systemTimers): () => void {
  const auto = createMarketAutoCheck({
    now: () => clock.now(),
    after: (ms, run) => clock.setTimeout(run, ms),
    cancel: (id) => clock.clearTimeout(id),
    run: autoCheckRun,
    visible,
    lastCheckedAt: () => moduleVersionsCheckedAt(moduleVersionsValue()),
  });
  auto.start();
  if (typeof window === 'undefined') return () => auto.stop();
  const wake = (): void => auto.noteVisible();
  const offVisibility = subscribe(wake);
  window.addEventListener('focus', wake);
  window.addEventListener('pageshow', wake);
  return () => {
    offVisibility();
    window.removeEventListener('focus', wake);
    window.removeEventListener('pageshow', wake);
    auto.stop();
  };
}
