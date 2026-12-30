import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { DiagRecorder } from '@dsh-workbench/shared/host-internal/runtime';
import { adaptersOf, type SupplyPort } from '@dsh-workbench/shared/host-internal/adapters';
import { param, type RouteHandler } from '@dsh-workbench/shared/host-internal/runtime';
import { seamOf, type Seam } from '@dsh-workbench/shared/host-internal/seam';
import { probeRegistryPackage } from '@dsh-workbench/shared/host-internal/supply';
import type { PrereleaseChannelsOf } from '@/shared/api/host/workbench/prerelease-channels';
import {
  BUNDLE_REGISTRY_DEFAULT,
  type BundleInspectionPayload,
  type BundleRegistriesPayload,
  type BundleRegistry,
  type WorkbenchSelfUpdate,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { MarketReadsFace } from '../market/market-journal.js';
import { managerDefaultRegistryOf, managerRegistriesOf } from '../market/effective-registry.js';
import { bundlePreflightOf } from './bundle-preflight.js';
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
    const manager = adaptersOf(ctx).supply.modules.readBundleManager(ctx);
    const payload: BundleRegistriesPayload =
      manager === undefined
        ? { available: false, registries: null }
        : { available: true, registries: await managerRegistriesOf(manager) };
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
  journal?: MarketReadsFace | (() => MarketReadsFace | undefined) | undefined,
): RouteHandler {
  return async (search) => {
    const reads = typeof journal === 'function' ? journal() : journal;
    const facts = await moduleVersionFactsOf({
      ctx,
      seam,
      readPrereleaseChannels,
      running,
      selfUpdate,
      diag,
      journal: reads,
      options: {
        force: param(search, 'force') === '1',
        check: param(search, 'check') !== '0',
        scope: param(search, 'scope') === 'workbench' ? 'workbench' : 'all',
      },
    });
    return { ok: true, ...facts };
  };
}

export function bundleInspectHandler(ctx: DshHostContext): RouteHandler {
  return async (search) => {
    const spec = param(search, 'spec');
    if (spec === undefined) {
      return { ok: false, error: { code: 'workbench/no-spec', message: '要预检哪个包？缺 spec。' } };
    }
    const supply: SupplyPort = adaptersOf(ctx).supply;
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
    const pkg = supply.env.splitNpmSpec(spec)?.name ?? '';
    const profileDir = supply.modules.profileDirOf(ctx);
    const installedRegistry = (() => {
      if (pkg === '') return undefined;
      const module = supply.modules.installedRoster(profileDir).packageOf(pkg).module;
      return module.kind === 'module' ? module.registry : undefined;
    })();
    const seam = seamOf(ctx);
    const finalInspection = await bundlePreflightOf({
      spec,
      ...(asked === undefined ? {} : { asked }),
      inspected: inspection,
      ...(seam === undefined ? {} : { seam }),
      profileDir,
      ...(installedRegistry === undefined ? {} : { installedRegistry }),
      managerDefault: managerDefaultRegistryOf(manager),
      splitNpmSpec: supply.env.splitNpmSpec,
      routeOf: supply.modules.packageRouteOf,
      ...{
        refusalReason: supply.modules.refusalReason,
        declarationRefusalOf: supply.modules.declarationRefusalOf,
        pathDeclarationOf: supply.modules.pathDeclarationOf,
        registryDeclarationOf: supply.modules.registryDeclarationOf,
        ...(supply.modules.cliCatalogPath === undefined ? {} : { cliCatalogPath: supply.modules.cliCatalogPath }),
      },
    });
    const payload: BundleInspectionPayload = { inspection: finalInspection };
    return { ok: true, ...payload };
  };
}
