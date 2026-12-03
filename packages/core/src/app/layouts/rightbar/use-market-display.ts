import { useMemo } from 'react';
import type { MarketDisplayState } from './market-activity';
import { buildMarketDisplay, emptyMarketSnapshot } from './market-activity';
import type { MarketRow } from './market-row-types';
import type { SharedRow } from './market-shared-rows';
import { marketSessionStartedAt, useMarketSnapshot } from './use-market-snapshot';

export function useMarketDisplay(
  rows: readonly MarketRow[],
  shared: readonly SharedRow[],
): MarketDisplayState {
  const snapshotRead = useMarketSnapshot(0);
  return useMemo(() => {
    if (snapshotRead.value === undefined) {
      return buildMarketDisplay(
        emptyMarketSnapshot(),
        { clientSessionStartedAt: marketSessionStartedAt() },
        rows,
        shared,
      );
    }
    return buildMarketDisplay(
      snapshotRead.value,
      {
        clientSessionStartedAt: marketSessionStartedAt(),
        ...(snapshotRead.error === undefined ? {} : { snapshotError: snapshotRead.error.message }),
      },
      rows,
      shared,
    );
  }, [rows, shared, snapshotRead.value, snapshotRead.error]);
}
