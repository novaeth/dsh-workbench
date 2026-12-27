import { useCallback, useEffect, useRef } from 'react';
import { factOfRoute } from '@dsh-workbench/shared';
import { UNIT_MANIFESTS_ROUTE } from '@dsh-workbench/shared/contract/protocol/unit-manifests';
import {
  invalidateCapabilities,
  markNextProbeSilent,
  scheduleCapabilityReprobe,
} from '@/shared/hooks/runtime/capability-store';
import { factChannel } from '@/shared/hooks/data/fact-transport';
import { MARKET_STALE_MS, shouldProbeOnEnter } from '../../rightbar/market-rows/market-freshness';
import {
  bumpModuleVersionsEpoch,
  type ModuleVersionsView,
  type VersionsPart,
  type VersionsScope,
} from './use-module-versions';

export interface MarketReloadOptions {
  readonly force?: boolean;
}

export interface MarketCheckOptions {
  readonly force?: boolean;
  readonly scope?: VersionsScope;
}

export interface MarketReload {
  readonly reload: (options?: MarketReloadOptions) => void;
  readonly recheck: () => void;
  readonly checkPart: (part: VersionsPart) => void;
}

export interface MarketReloadInput {
  readonly checkedAt: number | null;
  readonly forceProbe: () => void;
  readonly reloadCapability: () => void;
  readonly reloadVersions: ModuleVersionsView['reload'];
  readonly reloadSnapshot: () => void;
}

export function reloadUnitManifests(): void {
  factChannel.refresh(factOfRoute(UNIT_MANIFESTS_ROUTE));
}

export function useMarketReload(input: MarketReloadInput): MarketReload {
  const { checkedAt, forceProbe, reloadCapability, reloadVersions, reloadSnapshot } = input;
  const reload = useCallback(
    (options?: MarketReloadOptions): void => {
      reloadSnapshot();
      if (options?.force === true) {
        bumpModuleVersionsEpoch();
        invalidateCapabilities();
        forceProbe();
        scheduleCapabilityReprobe();
        reloadUnitManifests();
      } else {
        reloadCapability();
      }
      reloadVersions();
    },
    [reloadCapability, reloadVersions, forceProbe, reloadSnapshot],
  );

  const check = useCallback(
    (options?: MarketCheckOptions): void => {
      reloadVersions({
        check: true,
        force: options?.force === true,
        fresh: true,
        ...(options?.scope === undefined ? {} : { scope: options.scope }),
      });
    },
    [reloadVersions],
  );

  const recheck = useCallback((): void => {
    reloadUnitManifests();
    invalidateCapabilities();
    forceProbe();
    check({ force: true });
  }, [check, forceProbe]);

  const checkPart = useCallback(
    (part: VersionsPart): void => {
      check({ force: true, scope: part });
    },
    [check],
  );

  const enteredRef = useRef(false);

  useEffect(() => {
    if (enteredRef.current) return;
    enteredRef.current = true;
    if (!shouldProbeOnEnter({ checkedAt, now: Date.now(), staleMs: MARKET_STALE_MS })) return;
    markNextProbeSilent();
    forceProbe();
    check();
  }, [checkedAt, forceProbe, check]);

  return { reload, recheck, checkPart };
}
