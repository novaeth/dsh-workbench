import type { BinNeed, UnitCapability, UnitManifest } from '@dsh-workbench/shared/host-internal/unit';
import {
  dependencyCommandPlan,
  type DependencyTarget,
  type SharedDependency,
} from './market-dependency';
import { dependencyStillBehind } from './market-verify';
import { runInstallStep } from './market-pending-builds';
import type { MarketWriteRuntime } from './market-runtime';
import type { InstallRunOptions } from './market-install-run';
import type { ActionProgressReport, SupplyInstallOptions } from './market-types';
import { releaseBinOf } from './market-needs-run';
import { hostLogOf } from '@dsh-workbench/shared/host-internal/text';

export interface DependencyRowInput {
  readonly capabilityOf: (unit: string, force?: boolean) => Promise<UnitCapability>;
  readonly snapshot: () => Promise<readonly SharedDependency[]>;
  readonly report?: ActionProgressReport | undefined;
  readonly approvedBuilds?: readonly string[] | undefined;
  readonly release?: BinNeed | undefined;
  readonly targetVersion?: string | undefined;
  readonly reprobe?: (() => Promise<void>) | undefined;
}

type DependencyRuntime = Pick<MarketWriteRuntime, 'installPorts' | 'approvalBuild' | 'logging'>;

async function updateReleaseBin(
  need: BinNeed,
  runtime: DependencyRuntime,
  input: DependencyRowInput,
): Promise<readonly SharedDependency[]> {
  const { installRelease } = runtime.installPorts;
  if (installRelease === undefined) {
    throw new Error('这份工作台没有接上二进制安装（install.kind: "release"）');
  }
  hostLogOf(runtime.logging).info(`重装发布产物：${need.name}`);
  await installRelease(need, input.targetVersion);
  await input.reprobe?.();
  return input.snapshot();
}

export async function updateDependencyRow(
  target: DependencyTarget | undefined,
  runtime: DependencyRuntime,
  input: DependencyRowInput,
): Promise<readonly SharedDependency[]> {
  if (input.release !== undefined) return updateReleaseBin(input.release, runtime, input);
  if (target === undefined) throw new Error('市场里没有这份依赖');
  if (target.conflict !== undefined) {
    throw new Error(`这一行有两份来源，先统一声明再更新：${target.conflict}`);
  }
  const { runAll } = runtime.installPorts;
  const { buildApproval } = runtime.approvalBuild;
  const { logger } = runtime.logging;
  const seen = new Map<string, UnitCapability>();
  for (const [index, manifest] of target.declarers.entries())
    seen.set(manifest.id, await input.capabilityOf(manifest.id, index === 0));
  const primary = target.declarers[0];
  const before = primary === undefined ? undefined : seen.get(primary.id);
  const commands = dependencyCommandPlan({ target, capability: before, capabilities: seen });
  if (commands === undefined) {
    const behind = dependencyStillBehind(target, seen);
    if (behind !== undefined) throw new Error(`这一行没有可执行的更新命令：${behind}`);
    return input.snapshot();
  }
  const head = commands[0];
  const line = head === undefined || head.kind !== 'run' ? '' : head.line;
  const runOptions: InstallRunOptions | undefined =
    input.report === undefined ? undefined : { report: input.report, source: 'dependency-update' };
  await runInstallStep(
    { command: line, steps: commands },
    input.approvedBuilds,
    buildApproval,
    {
      run: (one) => runAll([{ kind: 'run', line: one }], runOptions),
      runAll: (steps) => runAll(steps, runOptions),
    },
  );
  const after = new Map<string, UnitCapability>();
  for (const manifest of target.declarers) {
    after.set(manifest.id, await input.capabilityOf(manifest.id, true));
  }
  const behind = dependencyStillBehind(target, after);
  if (behind !== undefined) throw new Error(`更新命令已完成，但还差一步：${behind}`);
  hostLogOf(logger).info(`已更新依赖 ${target.id}`);
  return input.snapshot();
}

export interface DependencyUpdateInput {
  readonly id: string;
  readonly options: SupplyInstallOptions | undefined;
  readonly catalog: () => readonly UnitManifest[];
  readonly requireDependency: (id: string) => DependencyTarget;
  readonly capabilityOf: DependencyRowInput['capabilityOf'];
  readonly snapshot: DependencyRowInput['snapshot'];
  readonly reprobe: () => Promise<void>;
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
  runtime: DependencyRuntime,
): Promise<readonly SharedDependency[]> {
  const release = releaseBinOf(input.catalog(), input.id);
  const approvedBuilds = input.options?.approvedBuilds;
  const target = release === undefined ? undefined : await wantedVersionOf(input, release.unit, release.need.name);
  return updateDependencyRow(
    release === undefined ? input.requireDependency(input.id) : undefined,
    runtime,
    {
      capabilityOf: input.capabilityOf,
      snapshot: input.snapshot,
      ...(input.options?.report === undefined ? {} : { report: input.options.report }),
      ...(release === undefined ? {} : { release: release.need }),
      ...(target === undefined ? {} : { targetVersion: target }),
      reprobe: input.reprobe,
      ...(approvedBuilds === undefined ? {} : { approvedBuilds }),
    },
  );
}
