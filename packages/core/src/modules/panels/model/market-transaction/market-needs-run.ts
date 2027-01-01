import type { Need } from '@dsh-workbench/shared';
import type {
  BinNeed,
  NeedState,
  PluginPlanStep,
  ResolvedPluginSource,
  UnitCapability,
  UnitManifest,
} from '@dsh-workbench/shared/host-internal/base';
import { mergeInstallCommands, type InstallRunOptions, type InstallRunner } from './market-install-run';
import { installableNeedsOf, probeBeforeInstall, type CapabilityProbe } from './market-entry';
import { runInstallStep, type BuildApproval } from './market-pending-builds';
import { supplyStepError } from './market-install-error';
import { sourceEnvOf, sourceProblemText } from './market-dependency';
import { supplyUpdateStillBehind } from './market-verify';
import type { ActionProgressReport, MarketAction, MarketEntry, SupplyInstallOptions } from './market-types';

function stepRunnerOf(
  deps: NeedsRunDeps,
  report: ActionProgressReport | undefined,
): { run(steps: readonly PluginPlanStep[]): Promise<void>; runLine(line: string): Promise<void> } {
  if (report === undefined) {
    return {
      run: (steps) => deps.runAll(steps),
      runLine: (line) => deps.run(line).then(() => undefined),
    };
  }
  const options: InstallRunOptions = { report };
  return {
    run: (steps) => deps.runAll(steps, options),
    runLine: (line) => deps.runAll([{ kind: 'run', line }], options).then(() => undefined),
  };
}

export function createNeedsRun(deps: NeedsRunDeps) {
  const { capabilityOf, looseEntry, logger } = deps;

  async function install(
    unit: string,
    declared: readonly Need[] | undefined,
    options?: SupplyInstallOptions,
  ): Promise<MarketEntry> {
    deps.requireKnown(unit);
    const before = await probeBeforeInstall(unit, declared, capabilityOf);
    logger?.info?.(
      `[dsh-workbench] 安装依赖：unit=${unit} 声明=${installableNeedsOf(declared).map((need) => `${need.kind}:${need.name}`).join(',') || '无'} 状态=${before.status} 缺=${before.needs.filter((state) => state.status === 'missing').map((state) => `${state.kind}:${state.name}`).join(',') || '无'}`,
    );
    const absent = before.needs.filter(
      (state) =>
        state.status === 'missing' &&
        (state.kind === 'extension' || state.kind === 'lib' || state.kind === 'bin'),
    );
    if (absent.length === 0) {
      deps.onInstalled?.(unit);
      return looseEntry(unit, undefined, declared);
    }
    const steps = stepRunnerOf(deps, options?.report);
    for (let index = 0; index < absent.length; index += 1) {
      const state = absent[index];
      if (state === undefined) continue;
      try {
        await installMissingNeed(state, {
          declared,
          installRelease: deps.installRelease,
          approvedBuilds: options?.approvedBuilds,
          buildApproval: deps.buildApproval,
          run: steps.runLine,
          runAll: steps.run,
          beforeLib: deps.beforeLib,
          afterLib: deps.afterLib,
          ...(logger === undefined ? {} : { logger }),
        });
      } catch (error) {
        if (state.required === false) {
          logger?.info?.(`[dsh-workbench] 可选依赖没装上：${state.kind}:${state.name}，继续装其余的`);
          continue;
        }
        throw supplyStepError(error, state, absent.slice(index + 1), declared, deps.installRelease !== undefined);
      }
    }
    await deps.probeSharing({ action: 'install', unit });
    const after = await capabilityOf(unit, true, declared);
    deps.onInstalled?.(unit);
    logger?.info?.(`[dsh-workbench] 依赖装完：unit=${unit} 结论=${after.status}`);
    return looseEntry(unit, after, declared);
  }

  async function update(
    unit: string,
    declared: readonly Need[] | undefined,
    options?: SupplyInstallOptions,
  ): Promise<MarketEntry> {
    deps.requireKnown(unit);
    const approved = options?.approvedBuilds;
    const buildApproval = deps.buildApproval;
    const steps = stepRunnerOf(deps, options?.report);
    const runLine = (line: string): Promise<void> =>
      runInstallStep({ command: line }, approved, buildApproval, { run: steps.runLine, runAll: steps.run });
    const before = await capabilityOf(unit, true, declared);
    const stale = before.needs.filter(
      (state) =>
        (state.kind === 'extension' || state.kind === 'lib') &&
        (state.status === 'outdated' || state.status === 'unsatisfied'),
    );
    const stepOf = (
      state: (typeof stale)[number],
    ): { readonly command: string; readonly steps?: readonly PluginPlanStep[] } => {
      if (state.command !== undefined) {
        return {
          command: state.command,
          ...(state.steps === undefined ? {} : { steps: state.steps }),
        };
      }
      const plan = deps.pluginUpdatePlan(state.name);
      if (!plan.ok) throw new Error('没有可执行的更新命令（这份更新没声明可用的方式）');
      return { command: plan.line, steps: plan.steps };
    };
    const runGroup = async (states: readonly (typeof stale)[number][], withLibs: boolean): Promise<void> => {
      if (states.length === 0) return;
      const plans = states.map((state) => stepOf(state));
      const singleRun = (plan: { readonly steps?: readonly PluginPlanStep[] }): boolean =>
        plan.steps === undefined ||
        (plan.steps.length === 1 && plan.steps[0]?.kind === 'run');
      const merged = plans.every(singleRun)
        ? mergeInstallCommands(plans.map((plan) => plan.command))
        : undefined;
      if (withLibs) deps.beforeLib();
      try {
        if (merged !== undefined) {
          await runLine(merged);
        } else {
          for (const plan of plans) {
            if (plan.steps === undefined || plan.steps.length === 0) {
              await runLine(plan.command);
            } else if (singleRun(plan)) {
              await runLine(plan.command);
            } else {
              await steps.run(plan.steps);
            }
          }
        }
      } finally {
        if (withLibs) deps.afterLib();
      }
      for (const state of states) logger?.info?.(`[dsh-workbench] 已更新 ${state.name}`);
    };
    await runGroup(
      stale.filter((state) => state.kind === 'lib'),
      true,
    );
    await runGroup(
      stale.filter((state) => state.kind === 'extension'),
      false,
    );
    if (stale.length === 0 && before.status === 'outdated') {
      throw new Error(`没有可执行的更新命令（这一格还是旧的样子：${before.detail ?? ''}）`);
    }
    await deps.probeSharing({ action: 'update', unit });
    const entry = await looseEntry(unit, undefined, declared);
    const behind = supplyUpdateStillBehind(entry.capability);
    if (behind !== undefined) throw new Error(behind);
    return entry;
  }

  return { install, update };
}

export interface NeedsRunDeps {
  readonly requireKnown: (unit: string) => void;
  readonly capabilityOf: CapabilityProbe;
  readonly looseEntry: (
    unit: string,
    capability?: UnitCapability,
    declared?: readonly Need[] | undefined,
  ) => Promise<MarketEntry>;
  readonly probeSharing: (request: {
    readonly action: MarketAction;
    readonly unit?: string | undefined;
    readonly id?: string | undefined;
  }) => Promise<void>;
  readonly installRelease?: ((need: BinNeed) => Promise<string>) | undefined;
  readonly buildApproval: BuildApproval;
  readonly pluginUpdatePlan: (plugin: string) => ResolvedPluginSource;
  readonly run: (line: string, quiet?: boolean) => Promise<unknown>;
  readonly runAll: InstallRunner['runAll'];
  readonly beforeLib: () => void;
  readonly afterLib: () => void;
  readonly onInstalled?: ((unit: string) => void) | undefined;
  readonly logger?: { info?(message: string): void } | undefined;
}

export interface MissingNeedsDeps {
  readonly declared: readonly Need[] | undefined;
  readonly installRelease: ((need: BinNeed) => Promise<string>) | undefined;
  readonly approvedBuilds: readonly string[] | undefined;
  readonly buildApproval: BuildApproval;
  readonly run: (command: string, quiet?: boolean) => Promise<unknown>;
  readonly runAll: (steps: readonly PluginPlanStep[]) => Promise<void>;
  readonly beforeLib: () => void;
  readonly afterLib: () => void;
  readonly logger?: { info?(message: string): void } | undefined;
}

export function releaseBinOf(
  manifests: readonly UnitManifest[],
  id: string,
): { readonly unit: string; readonly need: BinNeed } | undefined {
  if (!id.startsWith('bin:')) return undefined;
  const name = id.slice('bin:'.length);
  for (const manifest of manifests) {
    const need = (manifest.needs ?? []).find(
      (item): item is BinNeed =>
        item.kind === 'bin' && item.name === name && item.install?.kind === 'release',
    );
    if (need !== undefined) return { unit: manifest.id, need };
  }
  return undefined;
}

function releaseNeedOf(declared: readonly Need[] | undefined, name: string): BinNeed | undefined {
  const need = (declared ?? []).find((item) => item.name === name);
  if (need === undefined || need.kind !== 'bin' || need.install?.kind !== 'release') return undefined;
  return need;
}

export async function installMissingNeed(state: NeedState, deps: MissingNeedsDeps): Promise<void> {
  const release = releaseNeedOf(deps.declared, state.name);
  if (release !== undefined) {
    if (deps.installRelease === undefined) {
      throw new Error('这份工作台没有接上二进制安装（install.kind: "release"）');
    }
    deps.logger?.info?.(`[dsh-workbench] 装发布产物：${release.name}`);
    await deps.installRelease(release);
    return;
  }
  const need = (deps.declared ?? []).find((item) => item.name === state.name);
  if (state.provision !== undefined && state.provision !== 'ready') {
    throw new Error(sourceProblemText(state.provision, sourceEnvOf(need)));
  }
  if (state.command === undefined) {
    throw new Error(`没有可执行的安装命令（${state.detail}）`);
  }
  deps.logger?.info?.(`[dsh-workbench] 跑安装命令：${state.kind}:${state.name} → ${state.command}`);
  const step = { command: state.command, ...(state.steps === undefined ? {} : { steps: state.steps }) };
  if (state.kind === 'lib') deps.beforeLib();
  try {
    await runInstallStep(step, deps.approvedBuilds, deps.buildApproval, {
      run: (line) => deps.run(line).then(() => undefined),
      runAll: deps.runAll,
    });
  } finally {
    if (state.kind === 'lib') deps.afterLib();
  }
}
