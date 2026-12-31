import type { ExtensionNeed, LibNeed, SupplySource, UnitManifest } from '@dsh-workbench/shared';
import { dotOfShared, dotTable, type MarketDot } from '../market-rows/market-level';
import { needsOf, sharedNeedBucketsOf } from '@dsh-workbench/shared';
import type { CapabilityMap } from '@/shared/hooks/runtime/use-capabilities';
import type { MarketRowAction, SharedState } from '../market-rows/market-row-types';

export type { SharedState };


const SHARED_STATES: readonly SharedState[] = [
  'checking',
  'installed',
  'outdated',
  'unsatisfied',
  'missing',
  'unchecked',
];

export const SHARED_DOT: Readonly<Record<SharedState, MarketDot>> = dotTable(SHARED_STATES, dotOfShared);
export interface SharedSource {
  readonly kind: 'npm' | 'git' | 'local' | 'builtin';
  readonly text: string;
  readonly code: boolean;
  readonly registry?: string;
}

export interface SharedRow {
  readonly id: string;
  readonly kind: 'extension' | 'lib';
  readonly label: string;
  readonly usedByKeys: readonly string[];
  readonly state: SharedState;
  readonly canUpdate: boolean;
  readonly version?: { readonly installed?: string; readonly latest?: string };
  readonly source?: SharedSource;
}

function sharedSourceOf(need: ExtensionNeed | LibNeed): SharedSource | undefined {
  const source = need.sources?.[0];
  if (source === undefined) return undefined;
  if (source.kind === 'npm') {
    const text = source.package?.trim() || need.name;
    const registry = source.registryDefault?.trim() ?? '';
    return { kind: 'npm', text, code: true, ...(registry === '' ? {} : { registry }) };
  }
  if (source.kind === 'git') {
    const text = source.ref === undefined ? source.url : `${source.url}#${source.ref}`;
    return { kind: 'git', text, code: true };
  }
  if (source.kind === 'builtin') return { kind: 'builtin', text: '运行时自带', code: false };
  const text = source.path?.trim() ?? (source.env === undefined ? '' : `$${source.env}`);
  if (text === '') return undefined;
  return { kind: 'local', text, code: false };
}

export function sharedActions(row: SharedRow): MarketRowAction[] {
  return [...(row.canUpdate ? (['update-dependency'] as const) : [])];
}

export function sharedRows(
  manifests: readonly UnitManifest[],
  capabilities: CapabilityMap | null,
): SharedRow[] {
  const catalog = manifests.filter((manifest) => needsOf(manifest).length > 0);
  const byId = new Map(catalog.map((manifest) => [manifest.id, manifest] as const));
  const buckets = sharedNeedBucketsOf({
    manifests: catalog,
    capabilityOf: (id) => (capabilities === null ? undefined : capabilities[id]),
  });
  const rows: SharedRow[] = [];
  for (const bucket of buckets) {
    const firstNeed = bucket.needs[0];
    const npmSource: Extract<SupplySource, { kind: 'npm' }> | undefined =
      firstNeed?.kind === 'extension'
        ? firstNeed.sources?.find((one): one is Extract<SupplySource, { kind: 'npm' }> => one.kind === 'npm')
        : undefined;
    const label = npmSource?.package?.trim() || bucket.name;
    const sources = new Map<string, SharedSource>();
    for (const need of bucket.needs) {
      const sharedSource = sharedSourceOf(need);
      if (sharedSource !== undefined) {
        sources.set(`${sharedSource.kind}:${sharedSource.text}:${sharedSource.registry ?? ''}`, sharedSource);
      }
    }
    const state: SharedState =
      capabilities === null ? 'checking' : bucket.status === 'ok' ? 'installed' : bucket.status;
    const version =
      bucket.installed === undefined && bucket.latest === undefined
        ? undefined
        : { ...(bucket.installed === undefined ? {} : { installed: bucket.installed }), ...(bucket.latest === undefined ? {} : { latest: bucket.latest }) };
    const source = [...sources.values()][0];
    rows.push({
      id: bucket.id,
      kind: bucket.kind,
      label,
      usedByKeys: bucket.users.map((unit) => {
        const manifest = byId.get(unit);
        if (manifest === undefined) return unit;
        return manifest.titleKey;
      }),
      state,
      canUpdate: state === 'outdated' || state === 'unsatisfied',
      ...(version === undefined ? {} : { version }),
      ...(source === undefined ? {} : { source }),
    });
  }
  return rows;
}
