import {
  isMarketTargetId,
  sharedIdOfTarget,
  sharedTargetOfRow,
  specPackageOfTarget,
  targetBodyOfKind,
} from '@dsh-workbench/shared';
import type { ActivityEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketRow } from '../market-rows/market-row-types';

export type { MarketTargetKind } from '@dsh-workbench/shared';
export { targetBodyOf, targetKindOf } from '@dsh-workbench/shared';

export function targetIdOfId(id: string): string {
  const shared = sharedTargetOfRow(id);
  if (shared !== undefined) return shared;
  return isMarketTargetId(id) ? id : `unit:${id}`;
}

export function targetIdOfRow(row: MarketRow): string {
  return targetIdOfId(row.id);
}

export function rowIdOfTarget(target: string): string {
  const unit = targetBodyOfKind(target, 'unit');
  if (unit !== undefined) return unit;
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

export function specOfTarget(target: string): string | undefined {
  const body = targetBodyOfKind(target, 'spec');
  if (body === undefined) return undefined;
  const spec = body.trim();
  return spec === '' ? undefined : spec;
}

export function pluginPkgOfTarget(target: string): string | undefined {
  return targetBodyOfKind(target, 'plugin');
}

export function specTargetOwnedBy(target: string, pkg: string | undefined): boolean {
  return pkg !== undefined && pkg !== '' && specPackageOfTarget(target) === pkg;
}
