import { basename, dirname } from 'node:path';
import type { DiagRecorder, DshHostContext } from '@dsh-workbench/shared/host';
import {
  adaptersOf,
  builtinCommandsOf,
  builtinMissingOf,
  corePeerBlockOf,
  corePeerOfManifest,
  corePeerVerdictOf,
  declarationProblemsOf,
  moduleCorePeerOf,
  probeRegistryPackage,
  moduleRuntimeIncompatibleOf,
  PLUGIN_ID,
  readDeclaration,
  dshInstallAnchorOf,
  dshVersionIn,
  isValidVersion,
  param,
  UNITS_SERVICE,
  type BundleManager,
  type ModulePort,
  type RouteHandler,
  type SupplyPort,
  type UnitTitle,
  seamOf,
  type Seam,
} from '@dsh-workbench/shared/host';
import type { UnitRefusal } from '@/kernel/host/unit-registry';
import {
  BUNDLE_REGISTRY_DEFAULT,
  type BundleInspectionPayload,
  type BundleRegistriesPayload,
  type BundleRegistry,
  type ModuleVersion,
  type ModuleVersionsPayload,
  type BundleInspection,
  type WorkbenchSelfUpdate,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { MarketJournal } from '../market/market-journal.js';
import { checkReadProgressOf, probeableModuleOf } from '../module/module-version-progress.js';
import { workbenchVersion } from './bundle-workbench-version.js';
import { migrationFollowUp } from '../migrate/migration-follow-up.js';
import { noteUnreadableModules } from '../module/module-unreadable-note.js';
import { dependencyReader } from '../workbench/profile-dependencies.js';
import { dshBlockOf, resetHoldLog, updateBlockOf, visibleVersions } from './bundle-version-blocks.js';

export { resetHoldLog };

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

const refusalLog = new Map<string, string>();

export function resetRefusalLog(): void {
  refusalLog.clear();
}

function titleOf(raw: unknown): UnitTitle | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const title = (raw as Readonly<Record<string, unknown>>).title;
  if (typeof title !== 'object' || title === null || Array.isArray(title)) return undefined;
  const record = title as Readonly<Record<string, unknown>>;
  const zh = typeof record.zh === 'string' ? record.zh.trim() : '';
  const en = typeof record.en === 'string' ? record.en.trim() : '';
  if (zh === '' || en === '') return undefined;
  return { zh, en };
}

export function moduleVersionsHandler(
  ctx: DshHostContext,
  seam: Seam | undefined,
  running?: string | undefined,
  selfUpdate?: (() => WorkbenchSelfUpdate | undefined) | undefined,
  prereleaseChannels?: (() => readonly string[]) | undefined,
  diag?: DiagRecorder | undefined,
  journal?: MarketJournal | undefined,
): RouteHandler {
  return async (search) => {
    const adapters = adaptersOf(ctx);
    const supply: SupplyPort = { env: adapters.supply, modules: adapters.modules };
    const channelsNow = prereleaseChannels?.() ?? [];
    const manager = supply.modules.readBundleManager(ctx);
    const dir = supply.modules.profileDirOf(ctx);
    const installAnchor = dshInstallAnchorOf(ctx);
    const dshVersion = dshVersionIn(installAnchor);
    const unreadable = supply.modules.unreadableModules?.(dir) ?? [];
    noteUnreadableModules(diag, unreadable);
    if (manager === undefined) {
      const payload: ModuleVersionsPayload = {
        modules: [],
        ...(unreadable.length === 0 ? {} : { unreadable }),
      };
      return { ok: true, ...payload };
    }
    const found = supply.modules.profileModules(dir);
    const refusals = new Map<string, readonly string[]>(
      ((ctx.get(UNITS_SERVICE) as { refusals(): readonly UnitRefusal[] } | undefined)?.refusals() ?? [])
        .filter((one) => one.unit !== '')
        .map((one) => [one.unit, one.reasons]),
    );
    const force = param(search, 'force') === '1';
    const check = param(search, 'check') !== '0';
    const workbenchOnly = param(search, 'scope') === 'workbench';
    const fallback = (await manager.registries())?.resolved ?? undefined;
    const dependencyOf = dependencyReader(dir);
    const tracked =
      check && !workbenchOnly && journal !== undefined
        ? checkReadProgressOf(
            journal,
            found.filter((module) => probeableModuleOf(module, seam, fallback)).length,
          )
        : undefined;
    try {
      const modules: ModuleVersion[] = workbenchOnly
        ? []
        : await Promise.all(
            found.map(async (module) => {
              const local = module.local === true;
              const fromRegistry = module.fromRegistry !== false;
              const registry = fromRegistry ? (module.registry ?? fallback) : undefined;
              const spec = dependencyOf(module.pkg);
              const probeable = check && probeableModuleOf(module, seam, fallback);
              const probed =
                !probeable || seam === undefined || registry === undefined
                  ? undefined
                  : await supply.env.latestVersion({
                      seam,
                      name: module.pkg,
                      registry,
                      force,
                      prereleaseChannels: channelsNow,
                    });
              if (probeable) tracked?.advance();
              const list =
                !local &&
                fromRegistry &&
                check &&
                seam !== undefined &&
                registry !== undefined &&
                probed !== undefined &&
                supply.modules.isNewerVersion(probed, module.version) &&
                manager.listVersions !== undefined
                  ? await manager.listVersions(module.pkg, registry).catch(() => null)
                  : null;
              const listed = list?.status === 'listed' ? list.versions : [];
              const visible = visibleVersions(listed, channelsNow);
              const newest = visible[0]?.version;
              const candidate =
                newest === undefined
                  ? probed
                  : probed === undefined || supply.modules.isNewerVersion(newest, probed)
                    ? newest
                    : probed;
              const latest =
                candidate !== undefined && !supply.modules.isNewerVersion(module.version, candidate) ? candidate : undefined;
              const raw = supply.modules.moduleDeclarationOf(dir, module.pkg);
              const declared = raw === undefined ? [] : declarationProblemsOf(module.pkg, raw);
              const title = titleOf(raw);
              const refused = refusals.get(module.unit) ?? (declared.length === 0 ? undefined : declared);
              const latestRaw =
                latest === undefined || latest === module.version || seam === undefined || registry === undefined
                  ? undefined
                  : await supply.modules.registryDeclarationOf({ seam, name: module.pkg, registry, force });
              const latestManifest =
                latest === undefined || latest === module.version || seam === undefined || registry === undefined
                  ? undefined
                  : await supply.env.versionManifestOf({ seam, name: module.pkg, version: latest, registry, force });
              const peerBlocked =
                latestRaw === undefined
                  ? undefined
                  : updateBlockOf(latestRaw, declarationProblemsOf(module.pkg, latestRaw));
              const coreBlocked = corePeerBlockOf(corePeerOfManifest(latestManifest), running);
              const incompatible = visible.find((entry) => entry.version === latest)?.incompatible;
              const installedIncompatible = moduleRuntimeIncompatibleOf({
                profileDir: dir,
                pkg: module.pkg,
                ...(dshVersion === undefined ? {} : { dshVersion }),
              });
              const latestBlocked = coreBlocked ?? peerBlocked ?? dshBlockOf(incompatible);
              const installedPeer = moduleCorePeerOf(dir, module.pkg);
              const installedBlocked =
                corePeerVerdictOf(installedPeer, running) === 'unsatisfied' &&
                installedPeer !== undefined &&
                running !== undefined
                  ? {
                      kind: 'needs-workbench' as const,
                      requirements: { [PLUGIN_ID]: installedPeer },
                      runtimeVersion: running,
                    }
                  : undefined;
              if (refused === undefined) {
                refusalLog.delete(module.pkg);
              } else {
                const line = refused.join('；');
                if (refusalLog.get(module.pkg) !== line) {
                  refusalLog.set(module.pkg, line);
                  ctx.logger?.warn?.(`[dsh-workbench] ${module.pkg} 已安装但不可用：${line}`);
                }
              }
              return {
                unit: module.unit,
                pkg: module.pkg,
                installed: module.version,
                registryManaged: fromRegistry && !local,
                ...(title === undefined ? {} : { title }),
                ...(latest === undefined ? {} : { latest }),
                ...(latestBlocked === undefined && installedBlocked === undefined
                  ? {}
                  : {
                      ...(latestBlocked === undefined ? {} : { latestBlocked }),
                      ...(installedBlocked === undefined ? {} : { installedBlocked }),
                    }),
                ...(local
                  ? { local: true, latestUnavailable: 'local' as const }
                  : latest !== undefined
                    ? {}
                    : !fromRegistry
                      ? { latestUnavailable: 'not-registry' as const }
                      : registry === undefined
                        ? { latestUnavailable: 'no-registry' as const }
                        : check
                          ? { latestUnavailable: 'probe-failed' as const }
                          : {}),
                ...(refused === undefined ? {} : { refused }),
                ...(installedIncompatible === undefined
                  ? {}
                  : { incompatible: { kind: 'incompatible' as const, ...installedIncompatible } }),
                ...(list === null ? {} : { versions: list }),
                ...(spec === undefined ? {} : { spec }),
                ...(spec !== undefined && isValidVersion(spec) ? { declared: spec.trim() } : {}),
                ...(registry === undefined ? {} : { registry }),
              };
            }),
          );
      const selfUpdateNow = selfUpdate?.();
      const profile = dir === null ? '' : basename(dir);
      const home = dir === null ? undefined : dirname(dirname(dir));
      const followUp =
        profile === '' || home === undefined
          ? undefined
          : migrationFollowUp({
              home,
              profile,
              ...(process.env.DSH_WORKBENCH_HOME === undefined || process.env.DSH_WORKBENCH_HOME === ''
                ? {}
                : { runtimeRoot: process.env.DSH_WORKBENCH_HOME }),
            });
      const workbench = await workbenchVersion(supply, {
        dir,
        ...(installAnchor === null ? {} : { installAnchor }),
        seam,
        fallback,
        force,
        check,
        prereleaseChannels: channelsNow,
        manager,
        ...(running === undefined ? {} : { running }),
        ...(followUp === undefined ? {} : { followUp }),
        logger: ctx.logger,
      });
      const payload: ModuleVersionsPayload = {
        modules,
        ...(unreadable.length === 0 ? {} : { unreadable }),
        ...(workbench === undefined ? {} : { workbench }),
        ...(selfUpdateNow === undefined ? {} : { selfUpdate: selfUpdateNow }),
      };
      tracked?.finish();
      return { ok: true, ...payload };
    } catch (error) {
      tracked?.fail();
      throw error;
    }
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
