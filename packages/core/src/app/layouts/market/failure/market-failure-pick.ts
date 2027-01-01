import type { MarketDisplayState } from '../market-rows/market-display';
import type { MarketFailure } from '../market-rows/market-row-types';

export function localBuildApproval(failed: MarketFailure | null): MarketFailure | null {
  return failed !== null && (failed.pendingBuilds?.length ?? 0) > 0 ? failed : null;
}

export function failureForId(
  display: MarketDisplayState | undefined,
  failed: MarketFailure | null,
  id: string,
): MarketFailure | null {
  const kept = localBuildApproval(failed);
  if (kept !== null && kept.id === id) return kept;
  if (failed !== null && failed.id === id && failed.card !== undefined) return failed;
  const fromDisplay = display?.failures.find((failure) => failure.id === id);
  if (fromDisplay !== undefined) return fromDisplay;
  return failed?.id === id ? failed : null;
}
