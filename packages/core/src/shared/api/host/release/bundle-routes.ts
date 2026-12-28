import type { DiagRecorder, DshHostContext } from '@dsh-workbench/shared/host';
import {
  adaptersOf,
  builtinCommandsOf,
  builtinMissingOf,
  probeRegistryPackage,
  readDeclaration,
  param,
  type BundleManager,
  type ModulePort,
  type RouteHandler,
  type SupplyPort,
  seamOf,
  type Seam,
} from '@dsh-workbench/shared/host';
import type { PrereleaseChannelsOf } from '@/shared/api/host/workbench/prerelease-channels';
import {
  BUNDLE_REGISTRY_DEFAULT,
  type BundleInspectionPayload,
  type BundleRegistriesPayload,
  type BundleRegistry,
  type BundleInspection,
  type WorkbenchSelfUpdate,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { MarketJournal } from '../market/market-journal.js';
import { moduleVersionFactsOf } from './module-version-facts.js';

export { resetHoldLog } from './bundle-version-blocks.js';
export { resetRefusalLog } from './module-version-facts.js';

function registryOf(search: URLSearchParams): BundleRegistry | undefined {
  const raw = param(search, 'registry');
  if (raw === undefined) return undefined;
  return raw === BUNDLE_REGISTRY_DEFAULT ? null : raw;
}

export function bundleRegistriesHandler(ctx: DshHostContext): RouteHandler {
  return async () => {
    const manager = adaptersOf(ctx).modules.readBundleManager(ctx);
    const payload: BundleRegistriesPayload =
      manager === undefined
        ? { available: false, registries: null }
        : { available: true, registries: await manager.registries() };
    return { ok: true, ...payload };
  };
}

export function packageRegistryProbeHandler(seam: Seam | undefined): RouteHandler {
  return async (search) => {
    const pkg = (param(search, 'pkg') ?? '').trim();
    const registry = (param(search, 'registry') ?? '').trim();
    if (pkg === '' || registry === '' || seam === undefined) return { ok: true, status: 'unavailable' as const };
    const probe = await probeRegistryPackage({ seam, name: pkg, registry });
    return { ok: true, ...probe };
  };
}

export function moduleVersionsHandler(
  ctx: DshHostContext,
  seam: Seam | undefined,
  readPrereleaseChannels: PrereleaseChannelsOf,
  running?: string | undefined,
  selfUpdate?: (() => WorkbenchSelfUpdate | undefined) | undefined,
  diag?: DiagRecorder | undefined,
  journal?: MarketJournal | undefined,
): RouteHandler {
  return async (search) => {
    const facts = await moduleVersionFactsOf({
      ctx,
      seam,
      readPrereleaseChannels,
      running,
      selfUpdate,
      diag,
      journal,
      options: {
        force: param(search, 'force') === '1',
        check: param(search, 'check') !== '0',
        scope: param(search, 'scope') === 'workbench' ? 'workbench' : 'all',
      },
    });
    return { ok: true, ...facts };
  };
}

function refusedInspection(problems: readonly string[]): BundleInspection | undefined {
  if (problems.length === 0) return undefined;
  return { status: 'refused', problem: 'not-a-workbench-module', reason: problems.join('；') };
}

async function rawDeclarationOf(
  supply: Pick<ModulePort, 'pathDeclarationOf' | 'registryDeclarationOf'>,
  spec: string,
  inspection: BundleInspection,
  ctx: DshHostContext,
  manager: BundleManager,
): Promise<{ readonly subject: string; readonly raw: unknown } | undefined> {
  if (inspection.status !== 'accepted' || inspection.name === undefined) return undefined;
  if (inspection.kind === 'path') {
    return { subject: inspection.name, raw: supply.pathDeclarationOf(spec) };
  }
  if (inspection.kind !== 'registry') return undefined;
  const seam = seamOf(ctx);
  if (seam === undefined) return undefined;
  const registry =
    typeof inspection.registry === 'string'
      ? inspection.registry
      : ((await manager.registries())?.resolved ?? undefined);
  if (registry === undefined) return undefined;
  const pinned =
    typeof inspection.version === 'string' && inspection.version !== ''
      ? `${inspection.name}@${inspection.version}`
      : inspection.name;
  return {
    subject: inspection.name,
    raw: await supply.registryDeclarationOf({ seam, name: pinned, registry }),
  };
}

async function packageOverride(
  supply: SupplyPort,
  spec: string,
  inspection: BundleInspection,
  ctx: DshHostContext,
  manager: BundleManager,
  asked: BundleRegistry | undefined,
): Promise<BundleInspection | undefined> {
  const seam = seamOf(ctx);
  const fromInspection =
    inspection.status === 'accepted' && typeof inspection.registry === 'string' ? inspection.registry : undefined;
  const registry =
    fromInspection ??
    (typeof asked === 'string' ? asked : ((await manager.registries())?.resolved ?? undefined));
  const route = await supply.modules.packageRouteOf({
    spec,
    ...(seam === undefined ? {} : { seam }),
    ...(registry === undefined ? {} : { registry }),
  });
  if (route !== undefined && route.kind === 'dsh-module') {
    if (inspection.status === 'accepted') return undefined;
    const ref = supply.env.splitNpmSpec(spec);
    const pkg = route.pkg ?? ref?.name ?? spec.trim();
    const local = spec.startsWith('/') || /^[A-Za-z]:[\\/]/.test(spec);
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
    const ref = supply.env.splitNpmSpec(spec);
    return {
      status: 'plugin',
      pkg: route.pkg ?? ref?.name ?? spec.trim(),
      registry: registry ?? null,
      ...(route.pluginName === undefined ? {} : { pluginName: route.pluginName }),
      ...(ref?.version === undefined ? {} : { version: ref.version }),
    };
  }
  return route?.kind === 'neither' && inspection.status === 'accepted'
    ? { status: 'refused', problem: 'not-a-module-or-plugin', reason: supply.modules.refusalReason() }
    : undefined;
}

export function bundleInspectHandler(ctx: DshHostContext): RouteHandler {
  return async (search) => {
    const spec = param(search, 'spec');
    if (spec === undefined) {
      return { ok: false, error: { code: 'workbench/no-spec', message: '要预检哪个包？缺 spec。' } };
    }
    const adapters = adaptersOf(ctx);
    const supply: SupplyPort = { env: adapters.supply, modules: adapters.modules };
    const manager = supply.modules.readBundleManager(ctx);
    if (manager === undefined) {
      return {
        ok: false,
        error: { code: 'workbench/no-bundle-manager', message: '这个 profile 里没有插件管理器，装不了模块。' },
      };
    }
    const asked = registryOf(search);
    const inspection = await manager.inspect(spec, asked);
    if (inspection === null) {
      return {
        ok: false,
        error: { code: 'workbench/bad-inspection', message: '插件管理器回的预检结果看不懂。' },
      };
    }
    const override = await packageOverride(supply, spec, inspection, ctx, manager, asked);
    const declared = override === undefined ? await rawDeclarationOf(supply.modules, spec, inspection, ctx, manager) : undefined;
    const refused =
      override ??
      (declared === undefined
        ? undefined
        : refusedInspection(supply.modules.declarationRefusalOf(declared.subject, declared.raw)));
    let finalInspection = refused ?? inspection;
    if (finalInspection.status === 'accepted' && declared !== undefined) {
      const manifest = readDeclaration(declared.subject, declared.raw).manifest;
      const origins = manifest?.host.origins;
      if (origins !== undefined) finalInspection = { ...finalInspection, origins };
      const catalogPath = supply.modules.cliCatalogPath?.();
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
    const payload: BundleInspectionPayload = { inspection: finalInspection };
    return { ok: true, ...payload };
  };
}
