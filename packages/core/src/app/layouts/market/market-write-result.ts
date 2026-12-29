import {
  isEffectiveApplication,
  isFailedApplication,
  type BundleApplication,
  type BundleChangeStage,
  type BundleSupplyState,
} from '@dsh-workbench/shared';

export type MarketWriteKind =
  | 'effective'
  | 'partial'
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
  const partial =
    supplyState === 'failed' &&
    (change.application === 'applied' || change.application === 'restart-required');
  const kind: MarketWriteKind =
    change.application === 'failed'
      ? 'failed'
      : change.application === 'cancelled'
        ? 'cancelled'
        : change.application === 'restart-required'
          ? partial
            ? 'partial'
            : 'written'
          : supplyState === 'not-a-module'
            ? 'not-a-module'
            : change.application === 'overridden'
              ? 'overridden'
              : partial
                ? 'partial'
                : 'effective';
  return {
    kind,
    effective: isEffectiveApplication(change.application),
    failed: isFailedApplication(change.application),
  };
}
