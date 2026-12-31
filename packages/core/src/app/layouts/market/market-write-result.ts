import {
  installOutcomeOf,
  isEffectiveApplication,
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
  const outcome = installOutcomeOf(change);
  const partial =
    supplyState === 'failed' &&
    (outcome.verdict === 'applied' || outcome.verdict === 'restart-required');
  const kind: MarketWriteKind =
    outcome.verdict === 'failed'
      ? 'failed'
      : outcome.verdict === 'cancelled'
        ? 'cancelled'
        : outcome.verdict === 'restart-required'
          ? partial
            ? 'partial'
            : 'written'
          : supplyState === 'not-a-module'
            ? 'not-a-module'
            : outcome.verdict === 'overridden'
              ? 'overridden'
              : partial
                ? 'partial'
                : 'effective';
  return {
    kind,
    effective: isEffectiveApplication(outcome.verdict),
    failed: outcome.failed,
  };
}
