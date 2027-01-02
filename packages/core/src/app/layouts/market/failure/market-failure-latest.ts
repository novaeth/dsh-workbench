import type { ActivityEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { sharedPartsOfTarget } from '@dsh-workbench/shared';
import type { CapabilityPayload } from '@dsh-workbench/shared/contract/workbench-contract';
import { newestActivityOf } from '../market-rows/market-latest-activity';

const DEP_KINDS: ReadonlySet<string> = new Set(['installing-deps', 'updating-deps']);

export function depSettledOf(
  capabilities: Readonly<Record<string, CapabilityPayload>> | null,
  target: string,
): boolean {
  const parts = sharedPartsOfTarget(target);
  if (parts === undefined) return false;
  let seen = false;
  for (const capability of Object.values(capabilities ?? {})) {
    for (const need of capability.needs) {
      if (need.kind !== parts.kind || need.name !== parts.name) continue;
      seen = true;
      if (need.status !== 'ok') return false;
    }
  }
  return seen;
}

export function failureEntriesOf(
  latest: ReadonlyMap<string, ActivityEntry>,
  rowIdOf: (entry: ActivityEntry) => string,
  capabilities: Readonly<Record<string, CapabilityPayload>> | null,
): ActivityEntry[] {
  const newest = newestActivityOf(latest.values(), rowIdOf);
  return [...newest.values()].filter((entry) => {
    if (entry.status !== 'failed' && entry.status !== 'overridden') return false;
    if (!DEP_KINDS.has(entry.kind)) return true;
    return !depSettledOf(capabilities, entry.target);
  });
}
