import type { PluginPlanStep, ProvisionProblem } from '@dsh-workbench/shared/host-internal/plugin';
import type { Need, NeedState, SupplySource, UnitCapability, UnitManifest } from '@dsh-workbench/shared/host-internal/unit';
import { isSupplyKind, needsOf, sharedNeedBucketsOf } from '@dsh-workbench/shared/host-internal/unit';
import { buildSupplyIndex } from '@dsh-workbench/shared/host-internal/supply';

export const DEPENDENCY_KINDS = ['extension', 'lib'] as const;

export type DependencyKind = (typeof DEPENDENCY_KINDS)[number];

export interface SharedDependency {
  readonly id: string;
  readonly kind: DependencyKind;
  readonly name: string;
  readonly status: NeedState['status'];
  readonly installed?: string;
  readonly latest?: string;
  readonly purpose?: string;
  readonly usedBy: readonly string[];
}

export interface DependencyTarget {
  readonly id: string;
  readonly kind: DependencyKind;
  readonly name: string;
  readonly declarers: readonly UnitManifest[];
  readonly users: readonly UnitManifest[];
  readonly sources?: readonly SupplySource[];
  readonly conflict?: string;
}

export function dependencyId(kind: DependencyKind, name: string): string {
  return `${kind}:${name}`;
}

export function parseDependencyId(
  id: string,
): { readonly kind: DependencyKind; readonly name: string } | undefined {
  const at = id.indexOf(':');
  if (at <= 0) return undefined;
  const kind = id.slice(0, at);
  const name = id.slice(at + 1).trim();
  if (!(DEPENDENCY_KINDS as readonly string[]).includes(kind) || name === '') return undefined;
  return { kind: kind as DependencyKind, name };
}

function needsFor(manifest: UnitManifest, kind: DependencyKind, name: string): readonly Need[] {
  return needsOf(manifest).filter((need) => need.kind === kind && need.name === name);
}

export function sourceEnvOf(need: Need | undefined): string | undefined {
  if (need === undefined) return undefined;
  const sources = 'sources' in need ? need.sources : undefined;
  for (const source of sources ?? []) {
    if (source.kind === 'local') return source.env;
    if (source.kind === 'npm') return source.registryEnv;
  }
  return undefined;
}

export function findDependency(
  manifests: readonly UnitManifest[],
  id: string,
  isReleased?: ((unit: string) => boolean) | undefined,
  packagePrefix?: string | undefined,
): DependencyTarget | undefined {
  const parsed = parseDependencyId(id);
  if (parsed === undefined) return undefined;
  const declarers = manifests.filter((manifest) => needsFor(manifest, parsed.kind, parsed.name).length > 0);
  if (declarers.length === 0) return undefined;
  const index = buildSupplyIndex(
    manifests.map((manifest) => ({ id: manifest.id, needs: needsOf(manifest) })),
    { env: process.env, ...(packagePrefix === undefined ? {} : { packagePrefix }) },
  );
  const entry = isSupplyKind(parsed.kind) ? index.entryOf(parsed.kind, parsed.name) : undefined;
  const conflict =
    entry?.conflicted === true
      ? index.conflicts.find((item) => item.names.includes(parsed.name))?.detail
      : undefined;
  return {
    id: dependencyId(parsed.kind, parsed.name),
    kind: parsed.kind,
    name: parsed.name,
    declarers,
    users: declarers.filter((manifest) => !(isReleased?.(manifest.id) ?? false)),
    ...(entry === undefined ? {} : { sources: entry.conflicted ? [] : entry.sources }),
    ...(conflict === undefined ? {} : { conflict }),
  };
}

export function sharedDependencies(options: {
  readonly manifests: readonly UnitManifest[];
  readonly capabilities: ReadonlyMap<string, UnitCapability>;
  readonly isReleased?: ((unit: string) => boolean) | undefined;
}): SharedDependency[] {
  const { manifests, capabilities, isReleased } = options;
  return sharedNeedBucketsOf({
    manifests,
    capabilityOf: (id) => capabilities.get(id),
    ...(isReleased === undefined ? {} : { isReleased }),
  }).map((bucket) => {
    const extra = { ...(bucket.installed === undefined ? {} : { installed: bucket.installed }), ...(bucket.latest === undefined ? {} : { latest: bucket.latest }), ...(bucket.purpose === undefined ? {} : { purpose: bucket.purpose }) };
    return {
      id: dependencyId(bucket.kind, bucket.name),
      kind: bucket.kind,
      name: bucket.name,
      status: bucket.status,
      ...extra,
      usedBy: [...bucket.users],
    };
  });
}

export type DependencyPlan = readonly PluginPlanStep[] | undefined;

export function dependencyCommandPlan(options: {
  readonly target: DependencyTarget;
  readonly capability: UnitCapability | undefined;
  readonly capabilities?: ReadonlyMap<string, UnitCapability> | undefined;
}): DependencyPlan {
  const { target, capability, capabilities } = options;
  if (target.conflict !== undefined) return undefined;
  for (const manifest of target.declarers) {
    const seen = capabilities?.get(manifest.id) ?? capability;
    const state = seen?.needs.find((item) => item.kind === target.kind && item.name === target.name);
    if (state === undefined || state.command === undefined) continue;
    if (state.status === 'missing' || state.status === 'ok') continue;
    return [{ kind: 'run', line: state.command }];
  }
  return undefined;
}

export function sourceProblemText(problem: ProvisionProblem, env: string | undefined): string {
  if (problem === 'env-missing') {
    const where = env === undefined || env === '' ? '一个环境变量' : `环境变量 ${env}`;
    const value = env === undefined || env === '' ? '<那个值（本机路径或 npm 源地址）>' : `${env}=<那个值（本机路径或 npm 源地址）>`;
    return (
      `这份安装的来源写在${where === '一个环境变量' ? where : ` ${where}`} 里，而它没设。` +
      `在启动工作台的终端里 export ${value}，重开一次工作台即可。`
    );
  }
  if (problem === 'malformed') {
    return '这份安装的方式写得不完整（等于没声明）—— 只能手动处理。';
  }
  return '这份安装没声明安装方式 —— 没声明就不猜地址，只能手动处理。';
}
