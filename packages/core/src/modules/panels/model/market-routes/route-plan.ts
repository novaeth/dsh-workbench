import type { ModulePort } from '@dsh-workbench/shared/host-internal/adapters';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import type { PackageRoute } from '@dsh-workbench/shared/host-internal/supply';
import { splitNpmSpec } from '@dsh-workbench/shared/host-internal/data';
import { marketSpecPackage } from '@dsh-workbench/shared/host-internal/supply';
import type { BundleInstallOptions } from '../market-transaction/market-types';

export type RoutePlanMode = 'install' | 'replace';

export interface ModuleRoutePlan {
  readonly kind: 'module';
  readonly pkg: string;
  readonly via: 'explicit' | 'probe';
}

export interface BundleRoutePlan {
  readonly kind: 'bundle';
  readonly pkgHint: string | undefined;
  readonly via: 'explicit' | 'probe';
}

export interface PluginRoutePlan {
  readonly kind: 'plugin';
  readonly pkg: string;
  readonly pluginName: string | undefined;
}

export interface RefuseRoutePlan {
  readonly kind: 'refuse';
  readonly pkg: string;
}

export type RoutePlan = ModuleRoutePlan | BundleRoutePlan | PluginRoutePlan | RefuseRoutePlan;

export interface RoutePlanSource {
  readonly modules: Pick<ModulePort, 'packageRouteOf'>;
  readonly seam: Seam | undefined;
  readonly registry: string | undefined;
}

export function pkgNameOf(spec: string): string {
  return marketSpecPackage(spec) ?? splitNpmSpec(spec)?.name ?? spec.trim();
}

function probeOf(
  supply: Pick<ModulePort, 'packageRouteOf'>,
  spec: string,
  seam: Seam | undefined,
  registry: string | undefined,
) {
  return supply.packageRouteOf({
    spec,
    ...(seam === undefined ? {} : { seam }),
    ...(registry === undefined ? {} : { registry }),
  });
}

export function routePlanOf(
  mode: RoutePlanMode,
  probe: PackageRoute | undefined,
  spec: string,
  options: BundleInstallOptions | undefined,
): RoutePlan {
  if (options?.route === 'module') {
    return { kind: 'module', via: 'explicit', pkg: options.pkg ?? pkgNameOf(spec) };
  }
  if (options?.route === 'bundle') {
    return { kind: 'bundle', via: 'explicit', pkgHint: undefined };
  }
  const hint = probe?.pkg ?? options?.pkg;
  if (probe === undefined || probe.kind === 'dsh-bundle') {
    return { kind: 'bundle', via: 'probe', pkgHint: hint };
  }
  if (probe.kind === 'dsh-module') {
    return { kind: 'module', via: 'probe', pkg: probe.pkg ?? options?.pkg ?? pkgNameOf(spec) };
  }
  if (mode === 'replace') return { kind: 'bundle', via: 'probe', pkgHint: hint };
  if (probe.kind === 'neither') return { kind: 'refuse', pkg: probe.pkg ?? pkgNameOf(spec) };
  return { kind: 'plugin', pkg: probe.pkg ?? pkgNameOf(spec), pluginName: probe.pluginName };
}

export async function planRouteOf(
  mode: RoutePlanMode,
  source: RoutePlanSource,
  spec: string,
  options: BundleInstallOptions | undefined,
): Promise<RoutePlan> {
  if (options?.route === 'module' || options?.route === 'bundle') {
    return routePlanOf(mode, undefined, spec, options);
  }
  return routePlanOf(mode, await probeOf(source.modules, spec, source.seam, source.registry), spec, options);
}
