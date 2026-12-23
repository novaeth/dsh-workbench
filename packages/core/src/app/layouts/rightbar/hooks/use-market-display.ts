import { useMemo } from 'react';
import type { MarketJournalSnapshot, MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { ResourceState } from '@/shared/hooks/data/use-api-resource';
import type { MarketDisplayState, MarketReadState } from '../market-rows/market-display';
import { buildMarketDisplay } from '../market-rows/market-display';
import { emptyMarketSnapshot } from '../market-rows/market-display';
import type { MarketRow } from '../market-rows/market-row-types';
import type { SharedRow } from '../market-detail/market-shared-rows';
import type { Pending } from '../market-rows/market-view-text';
import { marketSessionStartedAt, useMarketSnapshot } from './use-market-snapshot';
import { marketTargetsOf, useMarketConclusions } from './use-market-conclusions';
import { mergeMarketSnapshot } from '../market-state/market-snapshot-merge';

export interface MarketProjectionInput {
  readonly snapshotRead: ResourceState<MarketSnapshot>;
  readonly journalRead?: ResourceState<MarketJournalSnapshot> | undefined;
  readonly rows: readonly MarketRow[];
  readonly shared: readonly SharedRow[];
  readonly checking: boolean;
  readonly readState?: MarketReadState | undefined;
  readonly pending?: Pending | null | undefined;
}

export function useMarketProjection(input: MarketProjectionInput): MarketDisplayState {
  const { snapshotRead, journalRead, rows, shared, checking, readState, pending } = input;
  const targets = useMemo(() => marketTargetsOf(rows, shared), [rows, shared]);
  const conclusions = useMarketConclusions(snapshotRead.value, targets, marketSessionStartedAt());
  return useMemo(() => {
    const snapshot = mergeMarketSnapshot(snapshotRead.value ?? emptyMarketSnapshot(), journalRead?.value);
    return buildMarketDisplay(
      snapshot,
      {
        clientSessionStartedAt: marketSessionStartedAt(),
        pending,
        rowTargets: targets,
        lastConclusions: conclusions,
        ...(snapshotRead.error === undefined ? {} : { snapshotError: snapshotRead.error }),
        snapshotRetrying: snapshotRead.phase === 'loading' && snapshotRead.error !== undefined,
        snapshotLoading: snapshotRead.value === undefined && snapshotRead.phase === 'loading',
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
    journalRead?.value,
    targets,
    conclusions,
    checking,
    readState,
    pending,
  ]);
}

export function useMarketDisplay(
  rows: readonly MarketRow[],
  shared: readonly SharedRow[],
  checking = false,
  readState?: MarketReadState | undefined,
  journalRead?: ResourceState<MarketJournalSnapshot> | undefined,
  pending?: Pending | null | undefined,
): MarketDisplayState {
  const snapshotRead = useMarketSnapshot(0);
  return useMarketProjection({ snapshotRead, journalRead, rows, shared, checking, readState, pending });
}
