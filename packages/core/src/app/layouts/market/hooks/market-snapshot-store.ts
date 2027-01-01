import type { ApiResponse } from '@dsh-workbench/shared';
import { MARKET_FACT } from '@dsh-workbench/shared/contract/facts';
import type { MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { fetchMarketSnapshot } from '@/shared/hooks/data/market-queries';
import { subscribeFactRevision } from '@/shared/hooks/data/use-facts';
import type { ResourceState } from '@/shared/hooks/data/use-api-resource';
import { createResourceStore } from '@/shared/hooks/data/resource-store';
import { marketSnapshotGuardRuntime, type MarketSnapshotGuard } from './market-snapshot-guard';

export function marketSessionStartedAt(guard: MarketSnapshotGuard = marketSnapshotGuardRuntime().guard): number {
  return guard.startedAt();
}

export const MARKET_READ_POLICY = {
  timeoutMs: 120_000,
  retry: { maxAttempts: 3, retryMs: 2_000 },
} as const;

export interface MarketSnapshotClientDeps {
  readonly read: (signal: AbortSignal) => Promise<ApiResponse<MarketSnapshot>>;
  readonly subscribeFact: (listener: () => void) => () => void;
  readonly guard?: MarketSnapshotGuard | undefined;
}

export interface MarketSnapshotClientStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): ResourceState<MarketSnapshot>;
  refresh(): Promise<void>;
}

export function createMarketSnapshotClientStore(deps: MarketSnapshotClientDeps): MarketSnapshotClientStore {
  const guard = deps.guard ?? marketSnapshotGuardRuntime().guard;
  return createResourceStore<MarketSnapshot>({
    read: deps.read,
    subscribeFact: deps.subscribeFact,
    accept: (value) => guard.accept(value).snapshot,
    ...MARKET_READ_POLICY,
  });
}

export function createMarketSnapshotStore(guard: MarketSnapshotGuard = marketSnapshotGuardRuntime().guard): MarketSnapshotClientStore {
  return createMarketSnapshotClientStore({
    read: fetchMarketSnapshot,
    subscribeFact: (listener) => subscribeFactRevision(MARKET_FACT, listener),
    guard,
  });
}
