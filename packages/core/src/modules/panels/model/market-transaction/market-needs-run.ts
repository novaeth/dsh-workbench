import type { Need } from '@dsh-workbench/shared';
import { type PluginPlanStep, type ResolvedPluginSource } from '@dsh-workbench/shared/host-internal/plugin';
import { isInstallableKind, isSupplyKind, type BinNeed, type NeedState, type UnitCapability, type UnitManifest } from '@dsh-workbench/shared/host-internal/unit';
import { mergeInstallCommands, type InstallRunOptions } from './market-install-run';
import { installableNeedsOf, probeBeforeInstall, type CapabilityProbe } from './market-entry';
import { runInstallStep } from './market-pending-builds';
import type { MarketInstallPorts, MarketWriteRuntime } from './market-runtime';
import { supplyStepError } from './market-install-error';
import { sourceEnvOf, sourceProblemText } from './market-dependency';
import { supplyUpdateStillBehind } from './market-verify';
import type { ActionProgressReport, MarketAction, MarketEntry, SupplyInstallOptions } from './market-types';
import { hostLogOf } from '@dsh-workbench/shared/host-internal/text';

function stepRunnerOf(
  ports: Pick<MarketInstallPorts, 'runAll' | 'run'>,
  report: ActionProgressReport | undefined,
): { run(steps: readonly PluginPlanStep[]): Promise<void>; runLine(line: string): Promise<void> } {
  if (report === undefined) {
    return {
      run: (steps) => ports.runAll(steps),
      runLine: (line) => ports.run(line).then(() => undefined),
    };
  }
  const options: InstallRunOptions = { report };
  return {
    run: (steps) => ports.runAll(steps, options),
    runLine: (line) => ports.runAll([{ kind: 'run', line }], options).then(() => undefined),
  };
}

interface NeedsRunCore {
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
  readonly pluginUpdatePlan: (plugin: string) => ResolvedPluginSource;
}

export function createNeedsRun(core: NeedsRunCore, runtime: MarketWriteRuntime) {
  const { capabilityOf, looseEntry, pluginUpdatePlan, probeSharing, requireKnown } = core;
  const { installPorts, approvalBuild, logging } = runtime;
  const { installRelease } = installPorts;
  const { buildApproval, beforeLib, afterLib } = approvalBuild;
  const { logger, onInstalled } = logging;

  async function install(
    unit: string,
    declared: readonly Need[] | undefined,
    options?: SupplyInstallOptions,
  ): Promise<MarketEntry> {
    requireKnown(unit);
    const before = await probeBeforeInstall(unit, declared, capabilityOf);
    hostLogOf(logger).info(`安装依赖：unit=${unit} 声明=${installableNeedsOf(declared).map((need) => `${need.kind}:${need.name}`).join(',') || '无'} 状态=${before.status} 缺=${before.needs.filter((state) => state.status === 'missing').map((state) => `${state.kind}:${state.name}`).join(',') || '无'}`,
    );
    const absent = before.needs.filter(
      (state) => state.status === 'missing' && isInstallableKind(state.kind),
    );
    if (absent.length === 0) {
      onInstalled?.(unit);
      return looseEntry(unit, undefined, declared);
    }
    const steps = stepRunnerOf(installPorts, options?.report);
    for (let index = 0; index < absent.length; index += 1) {
      const state = absent[index];
      if (state === undefined) continue;
      try {
        await installMissingNeed(
          state,
          {
            declared,
            approvedBuilds: options?.approvedBuilds,
            run: steps.runLine,
            runAll: steps.run,
          },
          runtime,
        );
      } catch (error) {
        if (state.required === false) {
          hostLogOf(logger).info(`可选依赖没装上：${state.kind}:${state.name}，继续装其余的`);
          continue;
        }
        throw supplyStepError(error, state, absent.slice(index + 1), declared, installRelease !== undefined);
      }
    }
    await probeSharing({ action: 'install', unit });
    const after = await capabilityOf(unit, true, declared);
    onInstalled?.(unit);
    hostLogOf(logger).info(`依赖装完：unit=${unit} 结论=${after.status}`);
    return looseEntry(unit, after, declared);
  }

  async function update(
    unit: string,
    declared: readonly Need[] | undefined,
    options?: SupplyInstallOptions,
  ): Promise<MarketEntry> {
    requireKnown(unit);
    const approved = options?.approvedBuilds;
    
    const steps = stepRunnerOf(installPorts, options?.report);
    const runLine = (line: string): Promise<void> =>
      runInstallStep({ command: line }, approved, buildApproval, { run: steps.runLine, runAll: steps.run });
    const before = await capabilityOf(unit, true, declared);
    const stale = before.needs.filter(
      (state) =>
        isSupplyKind(state.kind) && (state.status === 'outdated' || state.status === 'unsatisfied'),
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
      const plan = pluginUpdatePlan(state.name);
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
      if (withLibs) beforeLib();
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
        if (withLibs) afterLib();
      }
      for (const state of states) hostLogOf(logger).info(`已更新 ${state.name}`);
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
    await probeSharing({ action: 'update', unit });
    const entry = await looseEntry(unit, undefined, declared);
    const behind = supplyUpdateStillBehind(entry.capability);
    if (behind !== undefined) throw new Error(behind);
    return entry;
  }

  return { install, update };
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

export async function installMissingNeed(
  state: NeedState,
  input: {
    readonly declared: readonly Need[] | undefined;
    readonly approvedBuilds: readonly string[] | undefined;
    readonly run: (command: string, quiet?: boolean) => Promise<unknown>;
    readonly runAll: (steps: readonly PluginPlanStep[]) => Promise<void>;
  },
  runtime: Pick<MarketWriteRuntime, 'installPorts' | 'approvalBuild' | 'logging'>,
): Promise<void> {
  const { installPorts, approvalBuild, logging } = runtime;
  const { logger } = logging;
  const release = releaseNeedOf(input.declared, state.name);
  if (release !== undefined) {
    if (installPorts.installRelease === undefined) {
      throw new Error('这份工作台没有接上二进制安装（install.kind: "release"）');
    }
    hostLogOf(logger).info(`装发布产物：${release.name}`);
    await installPorts.installRelease(release);
    return;
  }
  const need = (input.declared ?? []).find((item) => item.name === state.name);
  if (state.provision !== undefined && state.provision !== 'ready') {
    throw new Error(sourceProblemText(state.provision, sourceEnvOf(need)));
  }
  if (state.command === undefined) {
    throw new Error(`没有可执行的安装命令（${state.detail}）`);
  }
  hostLogOf(logger).info(`跑安装命令：${state.kind}:${state.name} → ${state.command}`);
  const step = { command: state.command, ...(state.steps === undefined ? {} : { steps: state.steps }) };
  if (state.kind === 'lib') approvalBuild.beforeLib();
  try {
    await runInstallStep(step, input.approvedBuilds, approvalBuild.buildApproval, {
      run: (line) => input.run(line).then(() => undefined),
      runAll: input.runAll,
    });
  } finally {
    if (state.kind === 'lib') approvalBuild.afterLib();
  }
}
