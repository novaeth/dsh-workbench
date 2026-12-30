import { messageOf } from '@dsh-workbench/shared/host-internal/base';
import type { Need } from '@dsh-workbench/shared';
import type { InstalledModule } from '@dsh-workbench/shared/host-internal/adapters';
import type { BundleChange } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { pendingBuildsOfError } from './market-pending-builds';
import { supplyFailureOf } from './market-supply-failure';
import type { BundleSupply, MarketEntry, SupplyInstallOptions } from './market-types';

export interface SupplyAfterDeps {
  readonly declaredNeeds: (unit: string) => readonly Need[] | undefined;
  readonly declaredOnDisk?: ((pkg: string) => readonly Need[] | undefined) | undefined;
  readonly install: (
    unit: string,
    options?: SupplyInstallOptions,
    declared?: readonly Need[] | undefined,
  ) => Promise<MarketEntry>;
}

export function createSupplyAfter(deps: SupplyAfterDeps) {
  return async (
    module: InstalledModule,
    change: BundleChange,
    options?: SupplyInstallOptions,
  ): Promise<BundleSupply> => {
    if (module.kind !== 'module') return { state: 'not-a-module' };
    const declared = deps.declaredOnDisk?.(module.pkg) ?? deps.declaredNeeds(module.unit);
    if (declared === undefined) {
      return change.application === 'restart-required' ? { state: 'pending-restart' } : { state: 'no-needs' };
    }
    const needs = declared.filter(
      (need) => need.kind === 'extension' || need.kind === 'lib' || need.kind === 'bin',
    ).length;
    if (needs === 0) return { state: 'no-needs' };
    try {
      return { state: 'installed', entry: await deps.install(module.unit, options, declared) };
    } catch (error) {
      const pending = pendingBuildsOfError(error);
      const failure = supplyFailureOf(error);
      return {
        state: 'failed',
        reason: messageOf(error),
        ...(pending === undefined ? {} : { pendingBuilds: pending }),
        ...(failure === undefined
          ? {}
          : { need: failure.need, remaining: failure.remaining, cause: failure.cause }),
      };
    }
  };
}
