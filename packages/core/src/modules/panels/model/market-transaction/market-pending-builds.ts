import type { InstallFailure } from '@dsh-workbench/shared';
import type { PluginPlanStep } from '@dsh-workbench/shared/host-internal/plugin';
import { installCommandOf } from '@dsh-workbench/shared/host-internal/supply';
import { WorkbenchDataError } from '@dsh-workbench/shared/host-internal/data';
import {
  approveBuilds,
  blockedBuildNames,
  pendingBuildsOf,
  pendingBuildsProblem,
  recordPendingBuilds,
} from '@dsh-workbench/shared/host-internal/profile';

export interface BuildApproval {
  readonly dirs: readonly string[];
}

export function approvalDirsOf(
  profileDir: string | null | undefined,
  buildPolicyDirs: readonly string[],
): BuildApproval {
  const dirs: string[] = [];
  for (const dir of [profileDir, ...buildPolicyDirs]) {
    if (typeof dir !== 'string' || dir === '' || dirs.includes(dir)) continue;
    dirs.push(dir);
  }
  return { dirs };
}

export function policyDirOf(command: string | undefined): string | undefined {
  if (command === undefined) return undefined;
  const dir = installCommandOf(command)?.dir;
  return dir === undefined || dir.trim() === '' ? undefined : dir.trim();
}

export function pendingBuildsOfError(error: unknown): readonly string[] | undefined {
  if (!(error instanceof WorkbenchDataError)) return undefined;
  const names = error.pendingBuilds;
  return names === undefined || names.length === 0 ? undefined : names;
}

export function approveBuildsIn(
  names: readonly string[] | undefined,
  dirs: readonly (string | null | undefined)[],
): readonly string[] {
  const left = new Set(names ?? []);
  for (const dir of dirs) {
    if (dir === undefined || dir === null) continue;
    const pending = pendingBuildsOf(dir);
    const mine = [...left].filter((name) => pending.includes(name));
    if (mine.length === 0) continue;
    approveBuilds(dir, mine);
    for (const name of mine) left.delete(name);
  }
  return [...left];
}

export function approveBuildsOrProblem(
  names: readonly string[] | undefined,
  approval: BuildApproval,
): string | undefined {
  if (names === undefined || names.length === 0) return undefined;
  const unmatched = approveBuildsIn(names, approval.dirs);
  return unmatched.length === 0 ? undefined : pendingBuildsProblem(unmatched);
}

export interface InstallStep {
  readonly command: string;
  readonly steps?: readonly PluginPlanStep[] | undefined;
}

export interface InstallStepRunner {
  readonly run: (line: string) => Promise<void>;
  readonly runAll: (steps: readonly PluginPlanStep[]) => Promise<void>;
}

export function blockedBuildsError(error: unknown, pending: readonly string[]): WorkbenchDataError {
  const data = error instanceof WorkbenchDataError ? error : undefined;
  return new WorkbenchDataError(
    'build-blocked',
    `安装脚本等待批准：${pending.join('、')}。用户批准后重试。`,
    {
      ...(data?.detail === undefined ? {} : { detail: data.detail }),
      ...(data?.failure === undefined ? {} : { failure: data.failure }),
      pendingBuilds: pending,
    },
  );
}

export function recordBlockedBuilds(error: unknown): readonly string[] {
  const failure = error instanceof WorkbenchDataError ? (error.failure as InstallFailure | undefined) : undefined;
  if (failure === undefined) return [];
  if (blockedBuildNames(failure.output).length === 0) return [];
  const dir = policyDirOf(failure.command);
  return dir === undefined ? [] : recordPendingBuilds(dir, failure.output);
}

export async function runInstallStep(
  step: InstallStep,
  approved: readonly string[] | undefined,
  approval: BuildApproval,
  runner: InstallStepRunner,
): Promise<void> {
  approveBuildsIn(approved, [...approval.dirs, policyDirOf(step.command)]);
  try {
    if (step.steps === undefined || step.steps.length === 0) await runner.run(step.command);
    else await runner.runAll(step.steps);
  } catch (error) {
    const pending = recordBlockedBuilds(error);
    if (pending.length === 0) throw error;
    throw blockedBuildsError(error, pending);
  }
}
