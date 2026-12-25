import type {
  BinNeed,
  EnvNeed,
  ExtensionNeed,
  Need,
  NeedState,
  PluginPlanStep,
  PluginRelease,
  SupplySource,
  UnitCapability,
} from '@dsh-workbench/shared/host';
import { binInstallCommand, currentInstallModel } from '@dsh-workbench/adapter-runtime';
import { binScopeOf, checkVersionRange, needIdOf } from '@dsh-workbench/shared/host';
import { resolvePluginSource } from '@dsh-workbench/adapter-supply';
import { isNewerVersion } from '@dsh-workbench/adapter-profile';
import { currentHostOs } from '../runtime/platform.js';

const RANK: Readonly<Record<NeedState['status'], number>> = {
  ok: 0,
  unchecked: 1,
  outdated: 2,
  unsatisfied: 3,
  missing: 4,
};

export function pluginUpdateCommand(plugin: string | undefined): string | undefined {
  if (plugin === undefined) return undefined;
  const plan = resolvePluginSource(undefined, {}, { command: 'opencli', plugin, mode: 'update' });
  return plan.ok ? plan.line : undefined;
}

interface UpdatePlan {
  readonly command: string;
  readonly steps: readonly PluginPlanStep[];
}

function sourceUpdatePlan(
  need: ExtensionNeed,
  command: string,
  latest: string | undefined,
  sources: readonly SupplySource[],
): UpdatePlan | undefined {
  for (const source of sources) {
    const resolved = resolvePluginSource(source, process.env, {
      command,
      plugin: need.name,
      ...(latest === undefined ? {} : { version: latest }),
      mode: 'update',
    });
    if (resolved.ok) return { command: resolved.line, steps: resolved.steps };
  }
  return undefined;
}

function fallbackUpdatePlan(need: ExtensionNeed, command: string): UpdatePlan | undefined {
  const plan = resolvePluginSource(undefined, {}, { command, plugin: need.name, mode: 'update' });
  return plan.ok ? { command: plan.line, steps: plan.steps } : undefined;
}

export function upgradeLine(
  need: ExtensionNeed,
  command: string,
  latest: string,
  sources: readonly SupplySource[],
): string | undefined {
  return sourceUpdatePlan(need, command, latest, sources)?.command;
}

function firstResolvable(
  need: ExtensionNeed,
  command: string,
  sources: readonly SupplySource[],
): {
  readonly provision: NeedState['provision'];
  readonly plan?: { readonly command: string; readonly steps: NeedState['steps'] };
} {
  let problem: NeedState['provision'] = 'not-declared';
  for (const source of sources) {
    const resolved = resolvePluginSource(source, process.env, { command, plugin: need.name });
    if (resolved.ok) {
      return { provision: 'ready', plan: { command: resolved.line, steps: resolved.steps } };
    }
    problem = resolved.problem;
  }
  return { provision: problem };
}

export function extensionStateOf(options: {
  readonly need: ExtensionNeed;
  readonly hit?: { readonly commands?: unknown } | undefined;
  readonly failure?: string | undefined;
  readonly builtin?: boolean | undefined;
  readonly command: string;
  readonly release?: PluginRelease | undefined;
  readonly sources: readonly SupplySource[];
}): NeedState {
  const base = { id: needIdOf(options.need), kind: 'extension' as const, name: options.need.name };
  if (options.failure !== undefined) {
    return { ...base, status: 'unchecked', detail: options.failure };
  }
  if (options.hit === undefined) {
    if (options.builtin === true) {
      return {
        ...base,
        status: 'missing',
        detail: `当前 ${options.command} 的清单里没有 ${options.need.name}：${options.command} 版本旧，或这个站点不存在`,
        provision: 'ready',
      };
    }
    const resolved = firstResolvable(options.need, options.command, options.sources);
    return {
      ...base,
      status: 'missing',
      detail: `已装插件里没有 ${options.need.name}`,
      provision: resolved.provision,
      ...(resolved.plan === undefined ? {} : resolved.plan),
    };
  }
  const available = new Set(
    (Array.isArray(options.hit.commands) ? options.hit.commands : []).map(String),
  );
  const missing = (options.need.commands ?? []).filter((name) => !available.has(name));
  const release = options.release;
  const behind =
    release?.latest !== undefined && isNewerVersion(release.latest, release.installed);
  const outdated = missing.length > 0 || behind;
  const declared = options.need.version;
  const installed = release?.installed;
  const unmet =
    !outdated &&
    declared !== undefined &&
    installed !== undefined &&
    checkVersionRange(declared, installed) === 'unsatisfied';
  const update =
    currentInstallModel() === 'adapter'
      ? sourceUpdatePlan(options.need, options.command, release?.latest, options.sources) ??
        fallbackUpdatePlan(options.need, options.command)
      : (behind && release?.latest !== undefined
          ? sourceUpdatePlan(options.need, options.command, release.latest, options.sources)
          : undefined) ?? fallbackUpdatePlan(options.need, options.command);
  return {
    ...base,
    status: outdated ? 'outdated' : unmet ? 'unsatisfied' : 'ok',
    detail: outdated
      ? missing.length > 0
        ? `${options.need.name} 缺 ${missing.length} 条命令：${missing.join('、')}`
        : `${options.need.name} 装的是 ${release?.installed ?? '未知'}，源上最新 ${release?.latest ?? '未知'}`
      : unmet
        ? `${options.need.name} 装的是 ${release?.installed ?? '未知'}，声明要 ${declared ?? ''}`
        : `${options.need.name} 的命令都在`,
    ...(missing.length === 0 ? {} : { missing }),
    ...(release?.installed === undefined ? {} : { installed: release.installed }),
    ...(release?.latest === undefined ? {} : { latest: release.latest }),
    ...(outdated || behind
      ? {
          ...(update === undefined ? {} : { command: update.command, steps: update.steps }),
        }
      : {}),
  };
}

export function binStateOf(
  need: BinNeed,
  present: boolean,
  installedVersion?: string,
  sourceLatest?: string,
  probeFailure?: string,
): NeedState {
  const scope = binScopeOf(need);
  const declared = need.install?.kind === 'release' ? need.install.version.trim() : '';
  const wanted =
    installedVersion === undefined || sourceLatest === undefined || !isNewerVersion(sourceLatest, installedVersion)
      ? declared
      : sourceLatest;
  const behind = installedVersion !== undefined && wanted !== '' && wanted !== installedVersion;
  const missing =
    scope === 'machine'
      ? `这台机器上找不到 ${need.name} 命令（PATH 里没有）`
      : installedVersion === undefined
        ? `运行时里没有 ${need.name} 命令（不是工作台安装的）`
        : `记录里装过 ${need.name} ${installedVersion}，但文件不在了`;
  const base: NeedState = {
    id: needIdOf(need),
    kind: 'bin',
    name: need.name,
    status: !present ? (probeFailure === undefined ? 'missing' : 'unchecked') : behind ? 'outdated' : 'ok',
    detail: !present
      ? probeFailure === undefined
        ? missing
        : `这次没探到 ${need.name} 命令；${probeFailure}，稍后重试。`
      : installedVersion === undefined
        ? `${need.name} 命令在`
        : behind
          ? sourceLatest !== undefined && wanted === sourceLatest
            ? `装的 ${installedVersion}，源上最新 ${sourceLatest}`
            : `装的 ${installedVersion}，模块要 ${declared}`
          : `装的 ${installedVersion}，跟模块要的一致`,
    ...(need.install?.kind === 'release' ? { release: true as const } : {}),
    ...(present && installedVersion !== undefined ? { installed: installedVersion } : {}),
    ...(present && behind ? { latest: wanted } : {}),
  };
  if (present || probeFailure !== undefined) return base;
  const command = binInstallCommand(need, currentHostOs());
  if (command === undefined) return base;
  return { ...base, command, provision: 'ready' };
}

export function envStateOf(need: EnvNeed, value: string | undefined): NeedState {
  const present = value !== undefined && value.trim() !== '';
  return {
    id: needIdOf(need),
    kind: 'env',
    name: need.name,
    status: present ? 'ok' : 'missing',
    detail: present
      ? `${need.name} 已设置`
      : `环境变量 ${need.name} 没设${need.secret === true ? '（值不会被任何界面回显）' : ''}`,
    ...(need.secret === true ? { secret: true } : {}),
  };
}

export function aggregate(
  unit: string,
  needs: readonly Need[],
  states: readonly NeedState[],
  runtimeProblem?: string | undefined,
): UnitCapability {
  const optional = new Set(
    needs.filter((need) => need.required === false).map((need) => needIdOf(need)),
  );
  const marked = states.map((state) =>
    optional.has(state.id) ? { ...state, required: false } : state,
  );
  if (runtimeProblem !== undefined) {
    return { unit, status: 'unsupported', needs: marked, detail: runtimeProblem };
  }
  const required = new Set(
    needs.filter((need) => need.required !== false).map((need) => needIdOf(need)),
  );
  let worst: NeedState['status'] = 'ok';
  for (const state of states) {
    if (!required.has(state.id)) continue;
    if (RANK[state.status] > RANK[worst]) worst = state.status;
  }
  const status: UnitCapability['status'] =
    worst === 'ok'
      ? 'ok'
      : worst === 'missing' || worst === 'unsatisfied'
        ? 'missing'
        : worst;
  const first = marked.find((state) => state.status !== 'ok');
  return {
    unit,
    status,
    needs: marked,
    detail: first === undefined ? '依赖都齐了' : first.detail,
  };
}
