import { useMemo } from 'react';
import type { MarketDisplayState } from './market-display';
import { buildMarketDisplay } from './market-display';
import { emptyMarketSnapshot } from './market-display';
import type { MarketRow } from './market-row-types';
import type { SharedRow } from './market-shared-rows';
import { marketSessionStartedAt, useMarketSnapshot } from './use-market-snapshot';
import { marketTargetsOf, useMarketConclusions } from './use-market-conclusions';

export function useMarketDisplay(
  rows: readonly MarketRow[],
  shared: readonly SharedRow[],
  checking = false,
): MarketDisplayState {
  const snapshotRead = useMarketSnapshot(0);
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
    );
  }, [rows, shared, snapshotRead.value, snapshotRead.error, snapshotRead.phase, targets, conclusions, checking]);
}
