import { useMemo } from 'react';
import type { MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketRow } from '../market-rows/market-row-types';
import type { SharedRow } from '../market-detail/market-shared-rows';
import { targetIdOfId } from '../market-state/market-target';

export function marketTargetsOf(
  rows: readonly MarketRow[],
  shared: readonly SharedRow[],
): ReadonlySet<string> {
  return new Set([...rows.map((row) => targetIdOfId(row.id)), ...shared.map((row) => targetIdOfId(row.id))]);
}

export function marketConclusionsOf(
  snapshot: MarketSnapshot | undefined,
  targets: ReadonlySet<string>,
  since = 0,
): ReadonlySet<string> {
  if (snapshot === undefined) return new Set();
  const kept = new Set<string>();
  for (const read of snapshot.reads) {
    if (read.purpose !== 'global' || read.status !== 'completed' || read.outcome !== 'concluded') continue;
    if (read.concludedAt !== undefined && read.concludedAt < since) continue;
    if (read.scope.mode === 'targets') for (const target of read.scope.targets) kept.add(target);
    else for (const target of targets) kept.add(target);
  }
  return kept;
}

export function useMarketConclusions(
  snapshot: MarketSnapshot | undefined,
  targets: ReadonlySet<string>,
  since = 0,
): ReadonlySet<string> {
  return useMemo(() => marketConclusionsOf(snapshot, targets, since), [snapshot, targets, since]);
}
