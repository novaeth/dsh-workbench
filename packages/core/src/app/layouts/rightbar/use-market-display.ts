import { useMemo } from 'react';
import type { MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { ResourceState } from '@/shared/hooks/use-api-resource';
import type { MarketDisplayState, MarketReadState } from './market-display';
import { buildMarketDisplay } from './market-display';
import { emptyMarketSnapshot } from './market-display';
import type { MarketRow } from './market-row-types';
import type { SharedRow } from './market-shared-rows';
import { marketSessionStartedAt, useMarketSnapshot } from './use-market-snapshot';
import { marketTargetsOf, useMarketConclusions } from './use-market-conclusions';

export interface MarketProjectionInput {
  readonly snapshotRead: ResourceState<MarketSnapshot>;
  readonly rows: readonly MarketRow[];
  readonly shared: readonly SharedRow[];
  readonly checking: boolean;
  readonly readState?: MarketReadState | undefined;
}

export function useMarketProjection(input: MarketProjectionInput): MarketDisplayState {
  const { snapshotRead, rows, shared, checking, readState } = input;
  const targets = useMemo(() => marketTargetsOf(rows, shared), [rows, shared]);
  const conclusions = useMarketConclusions(snapshotRead.value, targets, marketSessionStartedAt());
  return useMemo(() => {
    const snapshot = snapshotRead.value ?? emptyMarketSnapshot();
    return buildMarketDisplay(
      snapshot,
      {
        clientSessionStartedAt: marketSessionStartedAt(),
        rowTargets: targets,
        lastConclusions: conclusions,
        ...(snapshotRead.error === undefined ? {} : { snapshotError: snapshotRead.error }),
        snapshotRetrying: snapshotRead.phase === 'loading' && snapshotRead.error !== undefined,
        checking,
      },
      rows,
      shared,
      readState,
    );
  }, [
    rows,
    shared,
    snapshotRead.value,
    snapshotRead.error,
    snapshotRead.phase,
    targets,
    conclusions,
    checking,
    readState,
  ]);
}

export function useMarketDisplay(
  rows: readonly MarketRow[],
  shared: readonly SharedRow[],
  checking = false,
  readState?: MarketReadState | undefined,
): MarketDisplayState {
  const snapshotRead = useMarketSnapshot(0);
  return useMarketProjection({ snapshotRead, rows, shared, checking, readState });
}
