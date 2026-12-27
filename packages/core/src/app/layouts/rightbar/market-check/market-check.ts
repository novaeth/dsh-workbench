import type { ModuleVersion, WorkbenchVersion } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { InstalledPlugin } from '@/shared/api/installed-plugins';
import type { VersionsCheck } from '../../market/market/use-module-versions';
import { useMarketJournal } from '../hooks/use-market-snapshot';
import type { CheckProgress } from '../market-sections/market-check-progress';
import { checkDoneOf, checkProgressOf, checkTotalOf } from '../market-sections/market-check-progress';

export interface MarketFreshness {
  readonly loaded: boolean;
  readonly checking: boolean;
  readonly checkedAt: number | null;
}

export interface MarketCheckCapabilities {
  readonly loaded: boolean;
  readonly checking: boolean;
  readonly failed: boolean;
  readonly checkedAt: number | null;
}

export interface MarketCheckVersions {
  readonly checking: boolean;
  readonly allChecking: boolean;
  readonly modulesCheck: VersionsCheck;
  readonly installedRead: boolean | undefined;
}

export interface MarketCheckProgress {
  readonly done: number;
  readonly total: number;
}

export interface MarketCheckInput {
  readonly capabilities: MarketCheckCapabilities;
  readonly versions: MarketCheckVersions;
  readonly acting: boolean;
  readonly progress?: MarketCheckProgress | undefined;
  readonly sectionProgress?: CheckProgress | undefined;
}

export interface MarketCheckState {
  readonly freshness: MarketFreshness;
  readonly capabilityReady: boolean;
  readonly checking: boolean;
  readonly settled: boolean;
  readonly busy: boolean;
  readonly headerBusy: boolean;
  readonly rowChecking: boolean;
  readonly progress?: MarketCheckProgress | undefined;
  readonly sectionProgress?: CheckProgress | undefined;
}

export function marketCheckOf(input: MarketCheckInput): MarketCheckState {
  const { capabilities, versions } = input;
  const freshness: MarketFreshness = {
    loaded: capabilities.loaded,
    checking: capabilities.checking || versions.checking,
    checkedAt: capabilities.checkedAt,
  };
  const capabilityReady = capabilities.checkedAt !== null;
  const settled = freshness.loaded && versions.installedRead !== false;
  const busy = !settled || input.acting;
  return {
    freshness,
    capabilityReady,
    checking: capabilities.checking || versions.allChecking,
    settled,
    busy,
    headerBusy: busy && !capabilities.failed,
    rowChecking: freshness.checking || !capabilityReady,
    ...(input.progress === undefined ? {} : { progress: input.progress }),
    ...(input.sectionProgress === undefined ? {} : { sectionProgress: input.sectionProgress }),
  };
}

export interface MarketCheckHookInput {
  readonly capabilities: MarketCheckCapabilities;
  readonly versions: MarketCheckVersions;
  readonly modules: readonly ModuleVersion[] | null | undefined;
  readonly plugins: readonly InstalledPlugin[] | null | undefined;
  readonly workbench: WorkbenchVersion | null | undefined;
  readonly acting: boolean;
}

export function useMarketCheckState(input: MarketCheckHookInput): MarketCheckState {
  const journal = useMarketJournal(0);
  const sectionProgress =
    journal.value === undefined ? undefined : checkProgressOf(journal.value.reads, journal.value.serverNow);
  const progress =
    sectionProgress?.all === undefined
      ? undefined
      : {
          done: checkDoneOf(sectionProgress.all.done, input.workbench, input.versions.modulesCheck.checking),
          total: checkTotalOf(input.modules, input.plugins, input.workbench),
        };
  return marketCheckOf({
    capabilities: input.capabilities,
    versions: input.versions,
    acting: input.acting,
    ...(progress === undefined ? {} : { progress }),
    ...(sectionProgress === undefined ? {} : { sectionProgress }),
  });
}
