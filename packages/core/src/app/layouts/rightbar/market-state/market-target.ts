import { sharedIdOfTarget } from '@dsh-workbench/shared';
import type { ActivityEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketRow } from '../market-rows/market-row-types';

export function targetIdOfId(id: string): string {
  if (id.startsWith('unit:') || id.startsWith('plugin:') || id.startsWith('workbench:') || id.startsWith('spec:')) return id;
  if (id.startsWith('extension:')) return `shared:${id}`;
  if (id.startsWith('lib:')) return `shared:${id}`;
  return `unit:${id}`;
}

export function targetIdOfRow(row: MarketRow): string {
  return targetIdOfId(row.id);
}

export function rowIdOfTarget(target: string): string {
  if (target.startsWith('unit:')) return target.slice('unit:'.length);
  const shared = sharedIdOfTarget(target);
  if (shared !== undefined) return shared;
  return target;
}

export function originTargetOf(entry: Pick<ActivityEntry, 'origin'>): string | undefined {
  return entry.origin === undefined ? undefined : targetIdOfId(entry.origin);
}

export function rowIdOfEntry(entry: Pick<ActivityEntry, 'origin' | 'target'>): string {
  return rowIdOfTarget(originTargetOf(entry) ?? entry.target);
}
