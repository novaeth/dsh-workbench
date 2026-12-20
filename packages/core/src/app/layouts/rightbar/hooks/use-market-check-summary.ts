import type { ModuleVersion, WorkbenchVersion } from '@/kernel/contract/bundle-install';
import type { InstalledPlugin } from '@/shared/api/installed-plugins';
import { checkDoneOf, checkProgressOf, checkTotalOf } from '../market-sections/market-check-progress';
import { useMarketJournal } from './use-market-snapshot';

export interface MarketCheckSummary {
  readonly done: number;
  readonly total: number;
}

export function useMarketCheckSummary(
  modules: readonly ModuleVersion[] | null | undefined,
  plugins: readonly InstalledPlugin[] | null | undefined,
  workbench: WorkbenchVersion | null | undefined,
  modulesChecking: boolean,
): MarketCheckSummary | undefined {
  const journal = useMarketJournal(0);
  const progress = journal.value === undefined ? undefined : checkProgressOf(journal.value.reads, journal.value.serverNow);
  const total = checkTotalOf(modules, plugins, workbench);
  const done =
    progress?.all === undefined ? undefined : checkDoneOf(progress.all.done, workbench, modulesChecking);
  return done === undefined ? undefined : { done, total };
}
