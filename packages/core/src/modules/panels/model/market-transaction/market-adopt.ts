import { restartLogLine } from './market-restart';
import type { BundleInstallOutcome } from './market-types';
import { isEffectiveApplication } from '@dsh-workbench/shared/host-internal/profile';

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
