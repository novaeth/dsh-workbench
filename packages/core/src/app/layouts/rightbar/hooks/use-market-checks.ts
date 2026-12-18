import type { ReactNode } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { MIN_BUSY_MS } from '@dsh-workbench/shared';
import { useVisibleBusy } from '@/shared/hooks/data/use-visible-busy';

import type { VersionsCheck } from '../../market/market/use-module-versions';
import type { VersionsPart } from '../../market/market/use-module-versions';
import { sectionChecksOf } from '../market-sections/market-section-checks';
import type { InstalledPlugin } from '@/shared/api/installed-plugins';
import type { ModuleVersion } from '@/kernel/contract/bundle-install';
import { latestCheckSummary } from '../market-rows/market-rows';
import { useMarketJournal } from './use-market-snapshot';
import { checkProgressOf } from '../market-sections/market-check-progress';

export interface MarketChecksInput {
  readonly t: Translate;
  readonly installed: readonly ModuleVersion[] | null | undefined;
  readonly plugins: readonly InstalledPlugin[] | null | undefined;
  readonly modulesCheck: VersionsCheck | undefined;
  readonly pluginsCheck: VersionsCheck | undefined;
  readonly pending: unknown;
  readonly onCheck: ((part: VersionsPart) => void) | undefined;
  readonly onChanged: (options: { readonly force?: boolean }) => void;
  readonly setFailed: (next: null) => void;
  readonly checking: boolean;
  readonly marketProblem: boolean;
}

export interface MarketChecks {
  readonly checks: Readonly<Record<VersionsPart, ReactNode>>;
  readonly recheck: () => void;
  readonly rechecking: boolean;
}

const IDLE_CHECK: VersionsCheck = { checking: false, failed: false, checkedAt: null };

export function useMarketChecks(input: MarketChecksInput): MarketChecks {
  const { t } = input;
  const { busy: rechecking } = useVisibleBusy(input.checking, MIN_BUSY_MS);
  const journal = useMarketJournal(0);
  const progress = journal.value === undefined ? undefined : checkProgressOf(journal.value.reads, journal.value.serverNow);
  const recheck = (): void => {
    input.setFailed(null);
    input.onChanged({ force: true });
  };
  const checks = sectionChecksOf(
    t,
    { modules: input.modulesCheck ?? IDLE_CHECK, plugins: input.pluginsCheck ?? IDLE_CHECK },
    {
      latestModules: latestCheckSummary(input.installed ?? undefined),
      latestPlugins: { unknown: 0 },
      disabled: input.pending !== null,
      moduleSourceFailed: input.marketProblem,
      globalChecking: input.checking && input.pending === null,
      moduleTotal: (input.installed ?? []).filter((one) => one.local !== true).length,
      pluginTotal: (input.plugins ?? []).filter((one) => one.local !== true).length,
      ...(progress === undefined || input.pending !== null ? {} : { progress }),
      onCheck: input.onCheck,
    },
  );
  return { checks, recheck, rechecking };
}
