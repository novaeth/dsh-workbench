import type { MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { createRuntimeSlot } from '@/kernel/client/runtime-slot';

export interface MarketSnapshotGuard {
  accept(snapshot: MarketSnapshot): { readonly accepted: boolean; readonly snapshot: MarketSnapshot };
  startedAt(now?: number): number;
}

export function createMarketSnapshotGuard(): MarketSnapshotGuard {
  let sessionStartedAt: number | null = null;
  let lastEpoch: string | null = null;
  let lastRevision = -1;
  let lastAccepted: MarketSnapshot | null = null;
  return {
    accept(value) {
      if (lastEpoch !== null && value.epoch === lastEpoch && value.revision < lastRevision) {
        return { accepted: false, snapshot: lastAccepted ?? value };
      }
      if (lastEpoch !== value.epoch) {
        lastEpoch = value.epoch;
        lastRevision = value.revision;
      } else {
        lastRevision = Math.max(lastRevision, value.revision);
      }
      lastAccepted = value;
      sessionStartedAt ??= value.serverNow;
      return { accepted: true, snapshot: value };
    },
    startedAt(now = Date.now()) {
      return sessionStartedAt ?? now;
    },
  };
}

export interface MarketSnapshotGuardRuntime {
  readonly guard: MarketSnapshotGuard;
  dispose(): void;
}

export function createMarketSnapshotGuardRuntime(): MarketSnapshotGuardRuntime {
  let guard = createMarketSnapshotGuard();
  return {
    get guard() {
      return guard;
    },
    dispose: () => {
      guard = createMarketSnapshotGuard();
    },
  };
}

const slot = createRuntimeSlot(createMarketSnapshotGuardRuntime());

export const installMarketSnapshotGuardRuntime = slot.install;
export const marketSnapshotGuardRuntime = slot.current;
