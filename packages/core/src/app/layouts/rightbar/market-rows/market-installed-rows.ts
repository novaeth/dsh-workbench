import type { CapabilityMap } from '@/shared/hooks/runtime/use-capabilities';
import { marketBlockedOf, marketStatus } from '@dsh-workbench/shared';
import type { UnitManifest, UnitTitle } from '@dsh-workbench/shared';
import type { BundleVersionList, LatestUnavailable } from '@/kernel/contract/bundle-install';
import type { MarketInstalledModule } from '@/kernel/contract/market-index';
import type { ModuleUpdateBlock } from '@/kernel/contract/bundle-install';
import type { MarketNameMap } from './market-names';
import { hostLabel } from '../../host-requirement';
import { updateBlockHintOf } from './market-update-block';
import { noticeKeyOf } from './market-level';
import type { MarketHint, MarketNote, MarketRow } from './market-row-types';
import { moduleSourceFields } from './market-source-fields';

export interface InstalledWorkbenchModule {
  readonly unit: string;
  readonly pkg: string;
  readonly installed: string;
  readonly title?: UnitTitle | undefined;
  readonly latest?: string | undefined;
  readonly latestBlocked?: ModuleUpdateBlock | undefined;
  readonly installedBlocked?: ModuleUpdateBlock | undefined;
  readonly incompatible?: ModuleUpdateBlock | undefined;
  readonly latestUnavailable?: LatestUnavailable | undefined;
  readonly local?: boolean | undefined;
  readonly refused?: readonly string[] | undefined;
  readonly clientRefused?: readonly string[] | undefined;
  readonly market?: MarketInstalledModule | undefined;
  readonly versions?: BundleVersionList | undefined;
  readonly spec?: string | undefined;
  readonly declared?: string | undefined;
  readonly registry?: string | undefined;
  readonly registryManaged?: boolean | undefined;
}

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
    out.push({
      id: refusal.unit,
      titleKey: refusal.unit,
      state: 'unusable',
      stateKey: 'panels.market.notLoaded',

      canInstall: false,
      canUpdate: false,
      canUninstall: true,
      note: { key: 'panels.market.moduleRefused', params: {} },
      askAgent: true,
      ...(refusal.pkg === undefined ? {} : { pkg: refusal.pkg }),
    });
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

function requirementsText(requirements: Readonly<Record<string, string>> | undefined): string {
  return Object.entries(requirements ?? {})
    .map(([name, range]) => `${name} ${range}`)
    .join('；');
}

function latestUnavailableNote(
  unavailable: InstalledWorkbenchModule['latestUnavailable'],
): MarketNote | undefined {
  if (unavailable === 'no-registry') return { key: 'panels.market.latestNoRegistry', params: {} };
  if (unavailable === 'probe-failed') return { key: 'panels.market.latestProbeFailed', params: {} };
  return undefined;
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
  const titles = new Map(
    manifests.map((manifest) => [manifest.id, manifest.titleKey] as const),
  );
  const backgroundUnits = new Set(
    manifests.filter((manifest) => manifest.card === null).map((manifest) => manifest.id),
  );
  const rows: MarketRow[] = [];
  for (const module of modules) {
    if (listed.has(module.unit)) continue;
    const latest = module.local === true ? undefined : module.latest;
    const outdated = latest !== undefined && latest !== module.installed;
    const blocked = outdated ? module.latestBlocked : undefined;
    const declared = module.local === true ? undefined : module.declared;
    const drifted = !outdated && declared !== undefined && declared !== module.installed;
    const loaded = titles.has(module.unit);
    const refused = refusalReasons(module.refused, module.clientRefused);
    const missingRoster = !loaded && refused.length === 0;
    const capability = capabilities?.[module.unit];
    if (capability?.released === true) continue;
    const unresolved = capability === undefined ? missingRoster : capability.status === 'unchecked';
    const titleKey = titles.get(module.unit);
    const remembered = titleKey === undefined ? names?.get(module.unit) : undefined;
    const incompatible = module.incompatible;
    const blockedUpdateText = blocked === undefined ? '' : requirementsText(blocked.requirements);
    const incompatibleHint: MarketHint | undefined =
      incompatible === undefined || !outdated
        ? undefined
        : blocked !== undefined && blocked.kind === 'incompatible' && blockedUpdateText !== ''
          ? {
              key: 'panels.market.dshUpdateAlsoIncompatible',
              params: {
                latest: latest ?? '',
                host: hostLabel(),
                runtime: incompatible.runtimeVersion ?? '',
                requirements: blockedUpdateText,
              },
            }
          : blocked !== undefined
            ? updateBlockHintOf(blocked)
            : { key: 'panels.market.dshIncompatibleHint', params: { host: hostLabel() } };
    const note =
      incompatible !== undefined
        ? ({
            key: 'panels.market.dshIncompatibleNote',
            params: {
              pkg: module.pkg,
              host: hostLabel(),
              runtime: incompatible.runtimeVersion ?? '',
              requirements: requirementsText(incompatible.requirements),
            },
            tone: 'alert',
            detailOnly: true,
          } as const)
        : refused.length > 0
        ? ({ key: 'panels.market.moduleRefused', params: {} } as const)
        : drifted && declared !== undefined
          ? ({
              key: 'panels.market.configDriftedNote',
              params: { declared, installed: module.installed },
              tone: 'alert',
            } as const)
          : latestUnavailableNote(module.latestUnavailable);
    const decision =
      missingRoster && !outdated && refused.length === 0
        ? undefined
        : marketStatus({
            unit: module.unit,
            ...(module.installed === undefined ? {} : { installed: module.installed }),
            ...(latest === undefined ? {} : { latest }),
            ...(marketBlockedOf(blocked) === undefined ? {} : { blocked: marketBlockedOf(blocked) }),
            ...(module.installedBlocked === undefined
              ? {}
              : { installedBlocked: marketBlockedOf(module.installedBlocked) }),
            ...(refused.length === 0 ? {} : { refused: true }),
            ...(capabilities?.[module.unit] === undefined ? {} : { capability: capabilities[module.unit] }),
            ...(module.spec === undefined ? {} : { spec: module.spec }),
            pkg: module.pkg,
          });
    const noticeKey = decision === undefined ? undefined : noticeKeyOf(decision);
    const displayKey =
      decision?.status === 'update-available'
        ? 'panels.market.moduleOutdated'
        : decision?.status === 'deps-newer'
          ? 'panels.market.depsHaveUpdate'
          : undefined;
    const updateFix =
      incompatible === undefined
        ? decision !== undefined &&
          (decision.fix.action === 'update' || decision.fix.action === 'update-dep')
        : outdated && blocked === undefined;
    const noticeParams =
      decision?.noticeParams === undefined
        ? undefined
        : decision.notices[0] === 'version-needs-host'
          ? { ...decision.noticeParams, host: hostLabel() }
          : decision.noticeParams;
    rows.push({
      id: module.unit,
      titleKey: titleKey ?? module.unit,
      ...(remembered === undefined ? {} : { label: remembered }),
      state:
        incompatible !== undefined
          ? 'blocked'
          : refused.length > 0
            ? 'unusable'
            : outdated
              ? 'installed'
              : unresolved
                ? 'unknown'
                : 'installed',
      ...(refused.length > 0 ? { stateKey: 'panels.market.notLoaded' } : {}),
      ...(displayKey === undefined || incompatible !== undefined ? {} : { stateKey: displayKey }),
      ...(incompatible !== undefined
        ? {
            rowHint: {
              key: 'panels.market.dshIncompatibleHost' as const,
              params: { host: hostLabel() },
            },
          }
        : {}),
      ...(incompatible !== undefined
        ? { level: 'unusable' as const }
        : decision === undefined
          ? {}
          : { level: decision.level }),
      ...(noticeParams === undefined ? {} : { noticeParams }),
      ...(updateFix ? { updateFix } : {}),
      ...(decision?.fix.action === 'update-dep' ? { updateDependency: true } : {}),
      ...(decision?.fix.action === 'update-dep'
        ? {
            dependencyIds: (capabilities?.[module.unit]?.needs ?? [])
              .filter(
                (need) =>
                  (need.status === 'outdated' || need.status === 'unsatisfied') &&
                  need.command !== undefined,
              )
              .map((need) => need.id),
          }
        : {}),
      ...(decision?.fix.action === 'install-dep' ? { installDeps: true } : {}),
      ...(decision?.fix.action === 'ask-agent' && decision.status !== 'mount-failed' ? { askAgent: true } : {}),
      ...(noticeKey === undefined ? {} : { noticeKey }),
      ...(incompatible !== undefined
        ? {
            hint: {
              ...(incompatibleHint ?? {
                key: 'panels.market.dshIncompatibleWaiting' as const,
                params: { host: hostLabel() },
              }),
              detailOnly: true,
            },
          }
        : unresolved && !outdated
          ? {
              hint: {
                key:
                  capability === undefined
                    ? ('panels.market.notMountedHint' as const)
                    : ('panels.market.uncheckedHint' as const),
              },
            }
          : blocked !== undefined
            ? { hint: updateBlockHintOf(blocked) }
            : {}),
      ...(note === undefined ? {} : { note }),
      ...(module.local === true ? { local: true } : {}),
      ...(drifted && declared !== undefined
        ? {
            stateKey: 'panels.market.pluginVersionMismatch',
            level: 'attention' as const,
          }
        : {}),
      pkg: module.pkg,
      ...moduleSourceFields(module),
      removeViaBundle: true,
      canInstall: decision?.fix.action === 'install',
      canUpdate: (outdated || drifted) && (blocked === undefined || blocked.kind === 'unverified'),
      canUninstall: true,
      version: { installed: module.installed, ...(latest === undefined ? {} : { latest }) },
      ...(drifted && declared !== undefined ? { reinstall: `${module.pkg}@${declared}` } : {}),
      ...(outdated
        ? {
            moduleUpdate: {
              installed: module.installed,
              latest,
              ...(blocked === undefined ? {} : { blocked }),
              ...(module.market === undefined ? {} : { market: module.market }),
              ...(module.versions === undefined ? {} : { versions: module.versions }),
              pkg: module.pkg,
              ...(module.spec === undefined ? {} : { spec: module.spec }),
              ...(module.registry === undefined ? {} : { registry: module.registry }),
            },
          }
        : {}),
      ...(module.market === undefined ? {} : { market: module.market }),
      defaultShown: defaults.has(module.unit),
      defaultKind: backgroundUnits.has(module.unit) ? 'background' : 'panel',
      defaultChanged: changed[module.unit] ?? 0,
    });
  }
  return rows;
}
