import { messageOf } from '@dsh-workbench/shared/host-internal/base';
import type { BundleSupplyFailureCause, BundleSupplyNeed } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { Need, NeedState } from '@dsh-workbench/shared/host-internal/base';
import { WorkbenchDataError } from '@dsh-workbench/shared/host-internal/data';
import { pendingBuildsOfError } from './market-pending-builds';

export interface SupplyFailureDetail {
  readonly need: BundleSupplyNeed;
  readonly remaining: readonly BundleSupplyNeed[];
  readonly cause: BundleSupplyFailureCause;
}

export class SupplyStepError extends WorkbenchDataError {
  readonly supply: SupplyFailureDetail;

  constructor(cause: unknown, supply: SupplyFailureDetail) {
    const data = cause instanceof WorkbenchDataError ? cause : undefined;
    const message = messageOf(cause);
    super(data?.code ?? 'supply-failed', message, {
      ...(data?.detail === undefined ? {} : { detail: data.detail }),
      ...(data?.failure === undefined ? {} : { failure: data.failure }),
      ...(data?.pendingBuilds === undefined ? {} : { pendingBuilds: data.pendingBuilds }),
    });
    this.name = 'SupplyStepError';
    this.supply = supply;
  }
}

function refOf(need: Pick<NeedState, 'kind' | 'name'>): BundleSupplyNeed {
  return { kind: need.kind, name: need.name };
}

function releaseNeedOf(declared: readonly Need[] | undefined, name: string): Need | undefined {
  return (declared ?? []).find(
    (item) => item.kind === 'bin' && item.name === name && item.install?.kind === 'release',
  );
}

function causeOf(
  cause: unknown,
  state: NeedState,
  declared: readonly Need[] | undefined,
  releaseInstall: boolean,
): BundleSupplyFailureCause {
  if (pendingBuildsOfError(cause) !== undefined) return 'build-blocked';
  if (cause instanceof WorkbenchDataError && cause.code === 'build-blocked') return 'build-blocked';
  if (state.provision !== undefined && state.provision !== 'ready') {
    return state.provision === 'env-missing' ? 'env-missing' : 'no-install-method';
  }
  if (state.kind === 'bin' && releaseNeedOf(declared, state.name) !== undefined) {
    return releaseInstall ? 'command-failed' : 'no-install-method';
  }
  if (state.command === undefined) return 'no-install-method';
  return 'command-failed';
}

export function supplyStepError(
  cause: unknown,
  state: NeedState,
  remaining: readonly NeedState[],
  declared: readonly Need[] | undefined,
  releaseInstall: boolean,
): SupplyStepError {
  return new SupplyStepError(cause, {
    need: refOf(state),
    remaining: remaining.filter((one) => one.required !== false).map(refOf),
    cause: causeOf(cause, state, declared, releaseInstall),
  });
}

export function supplyFailureOf(error: unknown): SupplyFailureDetail | undefined {
  return error instanceof SupplyStepError ? error.supply : undefined;
}
