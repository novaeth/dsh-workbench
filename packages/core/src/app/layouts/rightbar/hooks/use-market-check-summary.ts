import type { ModuleVersion } from '@/kernel/contract/bundle-install';
import type { InstalledPlugin } from '@/shared/api/installed-plugins';
import { checkProgressOf } from '../market-sections/market-check-progress';
import { useMarketJournal } from './use-market-snapshot';

export interface MarketCheckSummary {
  readonly done: number;
  readonly total: number;
}

export function useMarketCheckSummary(
  modules: readonly ModuleVersion[] | null | undefined,
  plugins: readonly InstalledPlugin[] | null | undefined,
): MarketCheckSummary | undefined {
  const journal = useMarketJournal(0);
  const progress = journal.value === undefined ? undefined : checkProgressOf(journal.value.reads, journal.value.serverNow);
  const total =
    (modules ?? []).filter((one) => one.local !== true).length +
    (plugins ?? []).filter((one) => one.local !== true).length;
  return progress?.all === undefined ? undefined : { done: progress.all.done, total };
}
