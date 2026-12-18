import { restartLogLine } from '../market-update/market-restart';
import type { BundleInstallOutcome } from '../market-update/market-types';

const ADOPTED: ReadonlySet<string> = new Set(['applied', 'restart-required']);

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
  if (!ADOPTED.has(outcome.change.application)) return;
  deps.onInstalled?.(outcome.module.unit);
}
