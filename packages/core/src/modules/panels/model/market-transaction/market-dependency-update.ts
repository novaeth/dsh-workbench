import type { BinNeed, PluginPlanStep, UnitCapability } from '@dsh-workbench/shared/host-internal/base';
import {
  dependencyCommandPlan,
  type DependencyTarget,
  type SharedDependency,
} from './market-dependency';
import { dependencyStillBehind } from './market-verify';
import { approvalDirsOf, runInstallStep, type BuildApproval } from './market-pending-builds';
import type { InstallRunOptions } from './market-install-run';
import type { ActionProgressReport } from './market-types';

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
