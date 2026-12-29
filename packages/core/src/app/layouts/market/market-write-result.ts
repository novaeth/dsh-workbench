import {
  isEffectiveApplication,
  isFailedApplication,
  type BundleApplication,
  type BundleChangeStage,
  type BundleSupplyState,
} from '@dsh-workbench/shared';

export type MarketWriteKind =
  | 'effective'
  | 'written'
  | 'overridden'
  | 'failed'
  | 'cancelled'
  | 'not-a-module';

export interface MarketWriteResult {
  readonly kind: MarketWriteKind;
  readonly effective: boolean;
  readonly failed: boolean;
}

export function marketWriteResultOf(
  change: { readonly application: BundleApplication; readonly stage?: BundleChangeStage | undefined },
  supplyState?: BundleSupplyState | undefined,
): MarketWriteResult {
  const kind: MarketWriteKind =
    change.application === 'failed'
      ? 'failed'
      : change.application === 'cancelled'
        ? 'cancelled'
        : change.application === 'restart-required'
          ? 'written'
          : supplyState === 'not-a-module'
            ? 'not-a-module'
            : change.application === 'overridden'
              ? 'overridden'
              : 'effective';
  return {
    kind,
    effective: isEffectiveApplication(change.application),
    failed: isFailedApplication(change.application),
  };
}
