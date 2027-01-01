import { useMemo } from 'react';
import type { MarketJournalSnapshot, MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { ResourceState } from '@/shared/hooks/data/use-api-resource';
import type { MarketDisplayState, MarketReadState } from '../market-rows/market-display';
import { deriveMarketDisplay } from '../market-rows/market-display';
import { emptyMarketSnapshot } from '../market-rows/market-display';
import type { MarketRow } from '../market-rows/market-row-types';
import type { SharedRow } from '../market-detail/market-shared-rows';
import type { Pending } from '../market-rows/market-pending-rows';
import type { MarketNameMap } from '../market-rows/market-names';
import { marketSessionStartedAt, useMarketSnapshot } from './use-market-snapshot';
import { marketTargetsOf, useMarketConclusions } from './use-market-conclusions';
import { mergeMarketSnapshot } from '../market-state/market-snapshot-merge';

export interface MarketDisplayOptions {
  readonly rows: readonly MarketRow[];
  readonly shared: readonly SharedRow[];
  readonly self?: MarketRow | undefined;
  readonly installedList?: readonly MarketRow[];
  readonly pluginList?: readonly MarketRow[];
  readonly checking?: boolean | undefined;
  readonly readState?: MarketReadState | undefined;
  readonly journalRead?: ResourceState<MarketJournalSnapshot> | undefined;
  readonly pending?: Pending | null | undefined;
  readonly pinned?: MarketRow | undefined;
  readonly removing?: string | null | undefined;
  readonly names?: MarketNameMap | undefined;
}

export interface MarketProjectionInput extends MarketDisplayOptions {
  readonly snapshotRead: ResourceState<MarketSnapshot>;
  readonly checking: boolean;
}

export function useMarketProjection(input: MarketProjectionInput): MarketDisplayState {
  const {
    snapshotRead,
    journalRead,
    rows,
    shared,
    self,
    installedList,
    pluginList,
    checking,
    readState,
    pending,
    pinned,
    removing,
    names,
  } = input;
  const targets = useMemo(() => marketTargetsOf(rows, shared), [rows, shared]);
  const conclusions = useMarketConclusions(snapshotRead.value, targets, marketSessionStartedAt());
  return useMemo(() => {
    const snapshot = mergeMarketSnapshot(snapshotRead.value ?? emptyMarketSnapshot(), journalRead?.value);
    return deriveMarketDisplay({
      snapshot,
      facts: {
        clientSessionStartedAt: marketSessionStartedAt(),
        ...(pending === undefined ? {} : { pending }),
        rowTargets: targets,
        lastConclusions: conclusions,
        ...(snapshotRead.error === undefined ? {} : { snapshotError: snapshotRead.error }),
        snapshotRetrying: snapshotRead.phase === 'loading' && snapshotRead.error !== undefined,
        snapshotLoading: snapshotRead.value === undefined && snapshotRead.phase === 'loading',
        checking,
      },
      rows,
      self,
      installedList,
      pluginList,
      readState,
      pinned,
      removing,
      names,
    });
  }, [
    rows,
    self,
    installedList,
    pluginList,
    snapshotRead.value,
    snapshotRead.error,
    snapshotRead.phase,
    journalRead?.value,
    targets,
    conclusions,
    checking,
    readState,
    pending,
    pinned,
    removing,
    names,
  ]);
}

export function useMarketDisplay(input: MarketDisplayOptions): MarketDisplayState {
  const snapshotRead = useMarketSnapshot(0);
  return useMarketProjection({ ...input, snapshotRead, checking: input.checking === true });
}
