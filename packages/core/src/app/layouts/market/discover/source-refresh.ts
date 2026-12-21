import type { WriteOutcome } from '@dsh-workbench/shared';
import { invalidateMarketSource, refreshMarketSource } from '../market/use-module-versions';

function selectedOf(outcome: WriteOutcome<unknown>): string | null | undefined {
  if (!outcome.ok) return undefined;
  const value = outcome.value;
  if (typeof value !== 'object' || value === null) return undefined;
  const selected = (value as Readonly<Record<string, unknown>>)['selected'];
  return typeof selected === 'string' || selected === null ? selected : undefined;
}

export async function afterMarketSourceWrite(
  before: string | null,
  outcome: WriteOutcome<unknown>,
  reload: (changed: boolean) => Promise<void>,
): Promise<boolean> {
  if (!outcome.ok) return false;
  const after = selectedOf(outcome);
  const changed = after !== undefined && after !== before;
  if (changed) invalidateMarketSource();
  try {
    await reload(changed);
  } finally {
    if (changed) await refreshMarketSource();
  }
  return changed;
}
