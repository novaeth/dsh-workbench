import type { CapabilityMap } from '@/shared/hooks/runtime/use-capabilities';
import type { UnitManifest } from '@dsh-workbench/shared';
import type { MarketNameMap } from './market-names';
import { finalizeRow } from './market-row-finalize';
import { projectMarketRow } from './market-row-projection';
import type { InstalledWorkbenchModule, MarketRow } from './market-row-types';

export type { InstalledWorkbenchModule } from './market-row-types';

export function withClientRefusals(
  modules: readonly InstalledWorkbenchModule[],
  refusals: readonly {
    readonly unit: string;
    readonly kind?: string | undefined;
    readonly reasons: readonly string[];
  }[],
): readonly InstalledWorkbenchModule[] {
  const refused = refusals.filter((one) => one.kind !== 'no-manifest');
  if (refused.length === 0) return modules;
  const byUnit = new Map(refused.map((one) => [one.unit, one.reasons] as const));
  return modules.map((module) => {
    const reasons = byUnit.get(module.unit);
    return reasons === undefined ? module : { ...module, clientRefused: reasons };
  });
}

export function refusalRows(
  refusals: readonly {
    readonly unit: string;
    readonly pkg?: string | undefined;
    readonly kind?: string | undefined;
    readonly reasons: readonly string[];
  }[],
  known: ReadonlySet<string>,
): MarketRow[] {
  const out: MarketRow[] = [];
  const seen = new Set<string>();
  for (const refusal of refusals) {
    if (refusal.kind === 'no-manifest') continue;
    if (refusal.unit === '' || known.has(refusal.unit) || seen.has(refusal.unit)) continue;
    seen.add(refusal.unit);
    out.push(
      finalizeRow({
        id: refusal.unit,
        kind: 'module',
        titleKey: refusal.unit,
        state: 'unusable',
        stateKey: 'panels.market.notLoaded',
        note: { key: 'panels.market.moduleRefused', params: {} },
        ...(refusal.pkg === undefined ? {} : { pkg: refusal.pkg }),
        canInstall: false,
        canUpdate: false,
        canUninstall: true,
        updateFix: false,
        updateDependency: false,
        askAgent: true,
        installDeps: false,
        removeViaBundle: false,
        broken: false,
      }),
    );
  }
  return out;
}

export function refusalReasons(
  host: readonly string[] | undefined,
  client: readonly string[] | undefined,
): readonly string[] {
  const reported = host ?? [];
  if (reported.length > 0) return reported;
  return [...new Set(client ?? [])];
}

export function installedIdSet(
  installed: readonly InstalledWorkbenchModule[] | undefined,
): ReadonlySet<string> | null {
  if (installed === undefined) return null;
  return new Set(installed.map((item) => item.unit));
}

export interface LatestCheckSummary {
  readonly unknown: number;
}

export function latestCheckSummary(
  modules: readonly InstalledWorkbenchModule[] | undefined,
): LatestCheckSummary {
  let unknown = 0;
  for (const module of modules ?? []) {
    if (module.latest !== undefined) continue;
    if (module.latestUnavailable === 'no-registry' || module.latestUnavailable === 'probe-failed') {
      unknown += 1;
    }
  }
  return { unknown };
}

export function installedRows(
  modules: readonly InstalledWorkbenchModule[],
  manifests: readonly UnitManifest[],
  listed: ReadonlySet<string>,
  names?: MarketNameMap | undefined,
  defaults: ReadonlySet<string> = new Set(),
  changed: Readonly<Record<string, number>> = {},
  capabilities: CapabilityMap | null = {},
): MarketRow[] {
  const byId = new Map(manifests.map((manifest) => [manifest.id, manifest] as const));
  const rows: MarketRow[] = [];
  for (const module of modules) {
    if (listed.has(module.unit)) continue;
    const capability = capabilities?.[module.unit];
    const manifest = byId.get(module.unit);
    const row = projectMarketRow({
      source: 'installed',
      module,
      manifest,
      capability,
      refused: refusalReasons(module.refused, module.clientRefused),
      fallbackLabel: names?.get(module.unit),
      defaults,
      changed,
    });
    if (row !== undefined) rows.push(row);
  }
  return rows;
}
