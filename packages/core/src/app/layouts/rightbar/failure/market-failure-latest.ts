import type { ActivityEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { CapabilityPayload } from '@dsh-workbench/shared/contract/workbench-contract';
import type { MarketRowAction } from '../market-rows/market-row-types';
import { targetKindOf } from '../market-state/market-target';

const DEP_KINDS: ReadonlySet<string> = new Set(['installing-deps', 'updating-deps']);

function targetPartsOf(target: string): { kind: string; name: string } | undefined {
  const parts = target.split(':');
  if (parts[0] !== 'shared' || parts.length !== 3) return undefined;
  const kind = parts[1] ?? '';
  const name = parts[2] ?? '';
  if (name === '') return undefined;
  return { kind, name };
}

export function depSettledOf(
  capabilities: Readonly<Record<string, CapabilityPayload>> | null,
  target: string,
): boolean {
  const parts = targetPartsOf(target);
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
  const newest = new Map<string, ActivityEntry>();
  for (const entry of latest.values()) {
    const id = rowIdOf(entry);
    const current = newest.get(id);
    if (
      current === undefined ||
      entry.startedAt > current.startedAt ||
      (entry.startedAt === current.startedAt && entry.requestId > current.requestId)
    ) {
      newest.set(id, entry);
    }
  }
  return [...newest.values()].filter((entry) => {
    if (entry.status !== 'failed' && entry.status !== 'overridden') return false;
    if (!DEP_KINDS.has(entry.kind)) return true;
    return !depSettledOf(capabilities, entry.target);
  });
}
export function retryOf(entry: ActivityEntry): MarketRowAction | undefined {
  if (entry.kind === 'installing' || entry.kind === 'installing-deps') return 'install';
  if (entry.target === 'workbench:self') return 'update-workbench';
  if (entry.kind === 'updating') return targetKindOf(entry.target) === 'plugin' ? 'update-plugin' : 'update';
  if (entry.kind === 'updating-deps') return 'update-dependency';
  if (entry.kind === 'removing') return targetKindOf(entry.target) === 'plugin' ? 'uninstall-plugin' : 'uninstall';
  if (entry.kind === 'migrating') return 'migrate-workbench';
  if (entry.kind === 'dismissing') return 'dismiss-followup';
  return undefined;
}
