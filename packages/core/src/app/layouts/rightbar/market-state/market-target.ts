import { sharedIdOfTarget } from '@dsh-workbench/shared';
import type { ActivityEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketRow } from '../market-rows/market-row-types';

export function targetIdOfId(id: string): string {
  if (hasTargetPrefix(id) && !id.startsWith('shared:')) return id;
  if (id.startsWith('extension:')) return `shared:${id}`;
  if (id.startsWith('lib:')) return `shared:${id}`;
  return `unit:${id}`;
}

export function targetIdOfRow(row: MarketRow): string {
  return targetIdOfId(row.id);
}

export function rowIdOfTarget(target: string): string {
  if (target.startsWith('unit:')) return targetBodyOf(target);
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

export type MarketTargetKind = 'unit' | 'plugin' | 'shared' | 'spec' | 'workbench';

const TARGET_PREFIXES: readonly { readonly kind: MarketTargetKind; readonly prefix: string }[] = [
  { kind: 'spec', prefix: 'spec:' },
  { kind: 'plugin', prefix: 'plugin:' },
  { kind: 'shared', prefix: 'shared:' },
  { kind: 'workbench', prefix: 'workbench:' },
  { kind: 'unit', prefix: 'unit:' },
];

function hasTargetPrefix(target: string): boolean {
  return TARGET_PREFIXES.some((one) => target.startsWith(one.prefix));
}

export function targetKindOf(target: string): MarketTargetKind {
  return TARGET_PREFIXES.find((one) => target.startsWith(one.prefix))?.kind ?? 'unit';
}

export function targetBodyOf(target: string): string {
  const found = TARGET_PREFIXES.find((one) => target.startsWith(one.prefix));
  return found === undefined ? target : target.slice(found.prefix.length);
}

export function specOfTarget(target: string): string | undefined {
  if (targetKindOf(target) !== 'spec') return undefined;
  const spec = targetBodyOf(target).trim();
  return spec === '' ? undefined : spec;
}

export function pluginPkgOfTarget(target: string): string | undefined {
  return targetKindOf(target) === 'plugin' ? targetBodyOf(target) : undefined;
}
