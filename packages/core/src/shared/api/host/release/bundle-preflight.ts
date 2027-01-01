import type { BundleInspection, BundleRegistry } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { EnvSupplyPort, ModulePort } from '@dsh-workbench/shared/host-internal/adapters';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import { installSpecSourceOf } from '@dsh-workbench/shared/host-internal/supply';
import { readDeclaration } from '@dsh-workbench/shared/host-internal/unit';
import { builtinCommandsOf, builtinMissingOf } from '@dsh-workbench/shared/host-internal/supply';
import { effectiveRegistryOf } from '../market/effective-registry.js';

export interface BundlePreflightFacts {
  readonly spec: string;
  readonly asked?: BundleRegistry | undefined;
  readonly inspected: BundleInspection;
  readonly seam?: Seam | undefined;
  readonly profileDir?: string | null | undefined;
  readonly installedRegistry?: string | undefined;
  readonly managerDefault: () => Promise<string | undefined>;
  readonly splitNpmSpec: EnvSupplyPort['splitNpmSpec'];
  readonly routeOf: ModulePort['packageRouteOf'];
  readonly refusalReason: ModulePort['refusalReason'];
  readonly declarationRefusalOf: ModulePort['declarationRefusalOf'];
  readonly pathDeclarationOf: ModulePort['pathDeclarationOf'];
  readonly registryDeclarationOf: ModulePort['registryDeclarationOf'];
  readonly cliCatalogPath?: ModulePort['cliCatalogPath'];
}

function refusedInspection(problems: readonly string[]): BundleInspection | undefined {
  if (problems.length === 0) return undefined;
  return { status: 'refused', problem: 'not-a-workbench-module', reason: problems.join('；') };
}

async function rawDeclarationOf(
  facts: BundlePreflightFacts,
  inspection: BundleInspection,
  registry: string | undefined,
): Promise<{ readonly subject: string; readonly raw: unknown } | undefined> {
  if (inspection.status !== 'accepted' || inspection.name === undefined) return undefined;
  if (inspection.kind === 'path') {
    return { subject: inspection.name, raw: facts.pathDeclarationOf(facts.spec) };
  }
  if (inspection.kind !== 'registry') return undefined;
  const seam = facts.seam;
  if (seam === undefined || registry === undefined) return undefined;
  const pinned =
    typeof inspection.version === 'string' && inspection.version !== ''
      ? `${inspection.name}@${inspection.version}`
      : inspection.name;
  return {
    subject: inspection.name,
    raw: await facts.registryDeclarationOf({ seam, name: pinned, registry }),
  };
}

async function packageOverride(
  facts: BundlePreflightFacts,
  inspection: BundleInspection,
  registry: string | undefined,
): Promise<BundleInspection | undefined> {
  const seam = facts.seam;
  const route = await facts.routeOf({
    spec: facts.spec,
    ...(seam === undefined ? {} : { seam }),
    ...(registry === undefined ? {} : { registry }),
  });
  if (route !== undefined && route.kind === 'dsh-module') {
    if (inspection.status === 'accepted') return undefined;
    const ref = facts.splitNpmSpec(facts.spec);
    const pkg = route.pkg ?? ref?.name ?? facts.spec.trim();
    const local = installSpecSourceOf(facts.spec).kind === 'local';
    return {
      status: 'accepted',
      kind: local ? 'path' : 'registry',
      name: pkg,
      ...(ref?.version === undefined ? {} : { version: ref.version }),
      bundle: false,
      registry: registry ?? null,
    };
  }
  if (route !== undefined && route.kind === 'runtime-plugin') {
    if (inspection.status !== 'refused') return undefined;
    const ref = facts.splitNpmSpec(facts.spec);
    return {
      status: 'plugin',
      pkg: route.pkg ?? ref?.name ?? facts.spec.trim(),
      registry: registry ?? null,
      ...(route.pluginName === undefined ? {} : { pluginName: route.pluginName }),
      ...(ref?.version === undefined ? {} : { version: ref.version }),
    };
  }
  return route?.kind === 'neither' && inspection.status === 'accepted'
    ? { status: 'refused', problem: 'not-a-module-or-plugin', reason: facts.refusalReason() }
    : undefined;
}

export async function bundlePreflightOf(facts: BundlePreflightFacts): Promise<BundleInspection> {
  const inspected = facts.inspected;
  const fromInspection =
    inspected.status === 'accepted' && typeof inspected.registry === 'string' ? inspected.registry : undefined;
  const registry = await effectiveRegistryOf({
    explicit: typeof facts.asked === 'string' ? facts.asked : fromInspection,
    pkg: facts.splitNpmSpec(facts.spec)?.name,
    profileDir: facts.profileDir,
    installed: facts.installedRegistry === undefined ? undefined : { registry: facts.installedRegistry },
    managerDefault: facts.managerDefault,
  });
  const override = await packageOverride(facts, inspected, registry);
  const declared = override === undefined ? await rawDeclarationOf(facts, inspected, registry) : undefined;
  const refused =
    override ??
    (declared === undefined ? undefined : refusedInspection(facts.declarationRefusalOf(declared.subject, declared.raw)));
  let finalInspection = refused ?? inspected;
  if (finalInspection.status === 'accepted' && declared !== undefined) {
    const manifest = readDeclaration(declared.subject, declared.raw).manifest;
    const origins = manifest?.host.origins;
    if (origins !== undefined) finalInspection = { ...finalInspection, origins };
    const catalogPath = facts.cliCatalogPath?.();
    if (manifest !== undefined && catalogPath !== undefined) {
      const missing = builtinMissingOf(manifest.needs, builtinCommandsOf(catalogPath));
      if (missing.length > 0) {
        finalInspection = {
          status: 'refused',
          problem: 'module-builtin-missing',
          reason: `这个模块有一个依赖不可用：缺少 ${missing.join('、')}。需要模块作者修复，或等待模块更新。`,
        };
      }
    }
  }
  return finalInspection;
}
