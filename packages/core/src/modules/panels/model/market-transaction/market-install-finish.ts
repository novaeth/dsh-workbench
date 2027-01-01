import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { installableNeedsIn } from '@dsh-workbench/shared/host-internal/unit';
import type { Need } from '@dsh-workbench/shared';
import type { InstalledModule } from '@dsh-workbench/shared/host-internal/adapters';
import type { BundleChange } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { isEffectiveApplication } from '@dsh-workbench/shared/host-internal/profile';
import { hostSurface } from '@dsh-workbench/shared/host-internal/platform';
import { pendingBuildsOfError } from './market-pending-builds';
import { supplyFailureOf } from './market-install-error';
import type { BundleInstallOutcome, BundleSupply, MarketEntry, SupplyInstallOptions } from './market-types';
import { LOG_PREFIX } from '@dsh-workbench/shared/host-internal/text';

export function restartLogLine(change: BundleChange | null | undefined): string | undefined {
  if (change === null || change === undefined || change.application !== 'restart-required') {
    return undefined;
  }
  const why = change.restartReason ?? '未提供';
  return (
    `${LOG_PREFIX} ${change.target} 已安装，但要${hostSurface().restartHint} 才生效` +
    `（dsh 返回的理由：${why}）`
  );
}

export function noteInstalled(
  outcome: BundleInstallOutcome,
  deps: {
    readonly onInstalled?: ((unit: string) => void) | undefined;
    readonly logger?: { info?(message: string): void } | undefined;
  },
): void {
  const restart = restartLogLine(outcome.change);
  if (restart !== undefined) deps.logger?.info?.(restart);
  if (outcome.module.kind !== 'module') return;
  if (!isEffectiveApplication(outcome.change.application)) return;
  deps.onInstalled?.(outcome.module.unit);
}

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
    const needs = installableNeedsIn(declared).length;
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
