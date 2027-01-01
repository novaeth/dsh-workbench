import type { BinNeed, PluginPlanStep, UnitCapability, UnitManifest } from '@dsh-workbench/shared/host-internal/base';
import {
  dependencyCommandPlan,
  type DependencyTarget,
  type SharedDependency,
} from './market-dependency';
import { dependencyStillBehind } from './market-verify';
import { approvalDirsOf, runInstallStep, type BuildApproval } from './market-pending-builds';
import type { InstallRunOptions } from './market-install-run';
import type { ActionProgressReport, SupplyInstallOptions } from './market-types';
import { releaseBinOf } from './market-needs-run';

export interface DependencyUpdateDeps {
  readonly capabilityOf: (unit: string, force?: boolean) => Promise<UnitCapability>;
  readonly runAll: (steps: readonly PluginPlanStep[], options?: InstallRunOptions) => Promise<void>;
  readonly report?: ActionProgressReport | undefined;
  readonly approvedBuilds?: readonly string[] | undefined;
  readonly buildApproval?: BuildApproval | undefined;
  readonly snapshot: () => Promise<readonly SharedDependency[]>;
  readonly logger?: { info?(message: string): void; warn?(message: string): void } | undefined;
  readonly release?: BinNeed | undefined;
  readonly installRelease?: ((need: BinNeed, version?: string) => Promise<string>) | undefined;
  readonly targetVersion?: string | undefined;
  readonly reprobe?: (() => Promise<void>) | undefined;
}

async function updateReleaseBin(
  need: BinNeed,
  deps: DependencyUpdateDeps,
): Promise<readonly SharedDependency[]> {
  if (deps.installRelease === undefined) {
    throw new Error('这份工作台没有接上二进制安装（install.kind: "release"）');
  }
  deps.logger?.info?.(`[dsh-workbench] 重装发布产物：${need.name}`);
  await deps.installRelease(need, deps.targetVersion);
  await deps.reprobe?.();
  return deps.snapshot();
}

export async function updateDependencyRow(
  target: DependencyTarget | undefined,
  deps: DependencyUpdateDeps,
): Promise<readonly SharedDependency[]> {
  if (deps.release !== undefined) return updateReleaseBin(deps.release, deps);
  if (target === undefined) throw new Error('市场里没有这份依赖');
  if (target.conflict !== undefined) {
    throw new Error(`这一行有两份来源，先统一声明再更新：${target.conflict}`);
  }
  const seen = new Map<string, UnitCapability>();
  for (const [index, manifest] of target.declarers.entries())
    seen.set(manifest.id, await deps.capabilityOf(manifest.id, index === 0));
  const primary = target.declarers[0];
  const before = primary === undefined ? undefined : seen.get(primary.id);
  const commands = dependencyCommandPlan({ target, capability: before, capabilities: seen });
  if (commands === undefined) {
    const behind = dependencyStillBehind(target, seen);
    if (behind !== undefined) throw new Error(`这一行没有可执行的更新命令：${behind}`);
    return deps.snapshot();
  }
  const head = commands[0];
  const line = head === undefined || head.kind !== 'run' ? '' : head.line;
  const runOptions: InstallRunOptions | undefined =
    deps.report === undefined ? undefined : { report: deps.report, source: 'dependency-update' };
  await runInstallStep(
    { command: line, steps: commands },
    deps.approvedBuilds,
    deps.buildApproval ?? approvalDirsOf(undefined, []),
    {
      run: (one) => deps.runAll([{ kind: 'run', line: one }], runOptions),
      runAll: (steps) => deps.runAll(steps, runOptions),
    },
  );
  const after = new Map<string, UnitCapability>();
  for (const manifest of target.declarers) {
    after.set(manifest.id, await deps.capabilityOf(manifest.id, true));
  }
  const behind = dependencyStillBehind(target, after);
  if (behind !== undefined) throw new Error(`更新命令已完成，但还差一步：${behind}`);
  deps.logger?.info?.(`[dsh-workbench] 已更新依赖 ${target.id}`);
  return deps.snapshot();
}

export interface DependencyUpdateInput {
  readonly id: string;
  readonly options: SupplyInstallOptions | undefined;
  readonly catalog: () => readonly UnitManifest[];
  readonly requireDependency: (id: string) => DependencyTarget;
  readonly capabilityOf: DependencyUpdateDeps['capabilityOf'];
  readonly runAll: DependencyUpdateDeps['runAll'];
  readonly snapshot: DependencyUpdateDeps['snapshot'];
  readonly buildApproval: BuildApproval;
  readonly installRelease: ((need: BinNeed, version?: string) => Promise<string>) | undefined;
  readonly reprobe: () => Promise<void>;
  readonly logger?: DependencyUpdateDeps['logger'];
}

async function wantedVersionOf(
  input: DependencyUpdateInput,
  unit: string,
  name: string,
): Promise<string | undefined> {
  const capability = await input.capabilityOf(unit, true);
  const state = capability.needs.find((need) => need.kind === 'bin' && need.name === name);
  return state?.installed === undefined ? undefined : state.latest;
}

export async function updateDependency(
  input: DependencyUpdateInput,
): Promise<readonly SharedDependency[]> {
  const release = releaseBinOf(input.catalog(), input.id);
  const approvedBuilds = input.options?.approvedBuilds;
  const target = release === undefined ? undefined : await wantedVersionOf(input, release.unit, release.need.name);
  return updateDependencyRow(release === undefined ? input.requireDependency(input.id) : undefined, {
    capabilityOf: input.capabilityOf,
    runAll: input.runAll,
    ...(input.options?.report === undefined ? {} : { report: input.options.report }),
    snapshot: input.snapshot,
    buildApproval: input.buildApproval,
    ...(release === undefined ? {} : { release: release.need }),
    ...(input.installRelease === undefined ? {} : { installRelease: input.installRelease }),
    ...(target === undefined ? {} : { targetVersion: target }),
    reprobe: input.reprobe,
    ...(approvedBuilds === undefined ? {} : { approvedBuilds }),
    ...(input.logger === undefined ? {} : { logger: input.logger }),
  });
}
