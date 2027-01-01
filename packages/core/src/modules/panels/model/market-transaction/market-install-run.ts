import { setTimeout as delay } from 'node:timers/promises';
import { messageOf } from '@dsh-workbench/shared/host-internal/base';
import { join, resolve } from 'node:path';
import { INSTALL_TIMEOUT_MS } from '@dsh-workbench/shared/host-internal/base';
import {
  PlanCancelledError,
  PlanStepError,
  hostCommandStep,
  runPlan,
} from '@dsh-workbench/shared/host-internal/data';
import { planStepText } from '@dsh-workbench/shared/host-internal/platform';
import { allowLocalSubdep, localSubdepIn, profilePnpmLineOf } from '@dsh-workbench/shared/host-internal/profile';
import { hostInside, removePath, sleep } from '@dsh-workbench/shared/host-internal/runtime';
import { productWrite } from '@dsh-workbench/shared/host-internal/seam';
import {
  diagnoseInstallFailure,
  installWriteProblem,
  storeMismatchIn,
} from '@dsh-workbench/shared/host-internal/supply';
import type { ModulePort } from '@dsh-workbench/shared/host-internal/adapters';
import type { PluginPlanStep } from '@dsh-workbench/shared/host-internal/base';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import { gitCredentialEnvOf } from '@dsh-workbench/shared/host-internal/platform';
import type { RunLogHandle, RunLogStore } from '@/shared/api/host/diag/run-log';
import { installError } from './market-install-error';
import { installAuthGap } from '@dsh-workbench/shared/host-internal/supply';
import type { ActionProgress, BundleInstallOptions, InstallRunOptions, InstallRunner } from './market-types';

export type { InstallRunOptions, InstallRunner } from './market-types';

export interface InstallRunDeps {
  readonly seam?: Seam | undefined;
  readonly supply: Pick<ModulePort, 'isolatedRoot'>;
  readonly runLog?: RunLogStore | undefined;
}

function failureOutputOf(error: unknown): string | undefined {
  if (error instanceof PlanStepError) return error.output;
  if (typeof error === 'object' && error !== null) {
    const detail = (error as { readonly detail?: unknown }).detail;
    if (typeof detail === 'string') return detail;
  }
  return undefined;
}

function dropTargetOf(line: string, root: string): string | undefined {
  const match = /--dir\s+'([^']+)'/.exec(line);
  if (match === null) return undefined;
  const dir = resolve(match[1] ?? '');
  if (!hostInside(root, dir)) return undefined;
  return join(dir, 'node_modules');
}

function installFailureOf(error: PlanStepError, root: string): Error {
  return installError(
    diagnoseInstallFailure({
      command: planStepText(error.step),
      exitCode: error.exitCode,
      output: error.output,
      fallback: root,
    }),
  );
}

const SLOW_COMMAND_ENV = 'DSH_WB_SLOW_COMMAND_MS';

function slowCommandMs(): number {
  const value = Number(process.env[SLOW_COMMAND_ENV] ?? '');
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function createInstallRunner(deps: InstallRunDeps): InstallRunner {
  function commandStep(line: string, optional: boolean): PluginPlanStep {
    return optional ? { kind: 'run', line, optional: true } : { kind: 'run', line };
  }

  let lastOutput = '';

  async function execute(
    steps: readonly PluginPlanStep[],
    options: InstallRunOptions | undefined,
    log: RunLogHandle | undefined,
  ): Promise<void> {
    const { seam, supply } = deps;
    if (seam === undefined) {
      throw new Error('本机没有 shell 服务，无法安装或卸载。');
    }
    const root = supply.isolatedRoot();
    const slow = slowCommandMs();
    let last: ActionProgress | undefined;
    const onStep =
      options?.report === undefined
        ? undefined
        : (progress: ActionProgress): void => {
            last = progress;
            options.report?.(progress);
          };
    const attempt = async (list: readonly PluginPlanStep[] = steps): Promise<string> => {
      if (slow > 0) await delay(slow);
      return runPlan(list, {
        seam,
        intent: productWrite(),
        env: gitCredentialEnvOf(),
        timeoutMs: INSTALL_TIMEOUT_MS,
        collect: (output) => {
          lastOutput = `${lastOutput}${output}`;
          log?.append(output);
        },
        ...(options?.signal === undefined ? {} : { signal: options.signal }),
        ...(onStep === undefined ? {} : { onStep }),
        ...(options?.source === undefined ? {} : { source: options.source }),
        check: (step) => {
          if (step.kind !== 'run') return;
          const blocked = installWriteProblem({ command: step.line, fallback: root });
          if (blocked !== undefined) throw installError(blocked);
          const gap = installAuthGap(step.line);
          if (gap !== undefined) lastOutput += `这台机器还没有登录 ${gap}，源要求登录时这一步会失败。\n`;
        },
      });
    };
    try {
      await attempt();
      return;
    } catch (error) {
      if (error instanceof PlanCancelledError) throw error;
      if (!(error instanceof PlanStepError)) throw error;
      if (!storeMismatchIn(error.output)) throw installFailureOf(error, root);
      options?.report?.({
        ...(last ?? { done: 0, total: steps.length, stage: 'prepare' as const }),
        retryReason: 'store-mismatch',
        retryDetail: error.output,
        retryCommand: planStepText(error.step),
        ...(options?.source === undefined ? {} : { source: options.source }),
      });
      const drop = dropTargetOf(planStepText(error.step), root);
      if (drop === undefined) throw installFailureOf(error, root);
      try {
        removePath(drop);
      } catch {
        throw installFailureOf(error, root);
      }
      const failedAt = steps.indexOf(error.step);
      if (failedAt < 0) throw installFailureOf(error, root);
      try {
        await attempt(steps.slice(failedAt));
        return;
      } catch (retry) {
        if (!(retry instanceof PlanStepError)) throw retry;
        throw installFailureOf(retry, root);
      }
    }
  }

  async function runAll(steps: readonly PluginPlanStep[], options?: InstallRunOptions): Promise<void> {
    lastOutput = '';
    const log = deps.runLog?.begin({
      title: (options?.source ?? 'install').split('\n')[0] ?? 'install',
      commands: steps.map((step) => planStepText(step)),
    });
    try {
      await execute(steps, options, log);
    } catch (error) {
      const output = failureOutputOf(error) ?? (messageOf(error));
      if (output !== '') log?.append(`\n${output}\n`);
      log?.finish({ ok: false });
      throw error;
    }
    log?.finish({ ok: true });
  }

  async function run(line: string, optional = false): Promise<void> {
    await runAll([commandStep(line, optional)]);
  }

  return { run, runAll, outputOf: () => lastOutput };
}

export interface InstallControl {
  attach(
    requestId: string | undefined,
    options: BundleInstallOptions | undefined,
  ): BundleInstallOptions | undefined;
  cancel(requestId: string): 'cancelled' | undefined;
  release(requestId: string | undefined): void;
}

export function createInstallControl(): InstallControl {
  const running = new Map<string, AbortController>();
  return {
    attach(requestId, options) {
      if (requestId === undefined) return options;
      const control = new AbortController();
      running.set(requestId, control);
      return options === undefined ? { signal: control.signal } : { ...options, signal: control.signal };
    },
    cancel(requestId) {
      const control = running.get(requestId);
      if (control === undefined) return undefined;
      control.abort();
      running.delete(requestId);
      return 'cancelled';
    },
    release(requestId) {
      if (requestId !== undefined) running.delete(requestId);
    },
  };
}

export function moduleInstallLine(options: {
  readonly spec: string;
  readonly profileDir: string;
  readonly registry?: string | undefined;
}): string {
  return profilePnpmLineOf(options.profileDir, {
    verb: 'add',
    packages: [options.spec],
    saveExact: true,
    ...(options.registry === undefined ? {} : { registry: options.registry }),
  });
}

interface RealignDeps {
  readonly profileDir?: string | null | undefined;
  readonly runAll: (steps: readonly PluginPlanStep[]) => Promise<void>;
  readonly logger?: { readonly warn?: ((message: string) => void) | undefined } | undefined;
}

export async function realignProfile(deps: RealignDeps, pkg: string): Promise<void> {
  const dir = deps.profileDir;
  if (dir === undefined || dir === null) return;
  try {
    await deps.runAll([hostCommandStep({ kind: 'run', line: profileInstallLine(dir) })]);
    deps.logger?.warn?.(`[dsh-workbench] ${pkg} 安装失败，已按 lockfile 重装工作台配置`);
  } catch (error) {
    const detail = messageOf(error);
    deps.logger?.warn?.(`[dsh-workbench] ${pkg} 安装失败，按 lockfile 重装工作台配置也失败：${detail}`);
  }
}

export async function retryLocalSubdep(input: {
  readonly profileDir: string;
  readonly output: string;
  readonly run: () => Promise<void>;
  readonly logger?: { readonly warn?: ((message: string) => void) | undefined } | undefined;
}): Promise<{ readonly handled: boolean; readonly error?: unknown }> {
  const dep = localSubdepIn(input.output);
  if (dep === undefined) return { handled: false };
  try {
    await allowLocalSubdep(input.profileDir, dep);
    input.logger?.warn?.(`[dsh-workbench] 配置里有本地依赖被 pnpm 拒绝（${dep.parent} -> ${dep.child}），已授权后重试`);
    await input.run();
    return { handled: true };
  } catch (error) {
    input.logger?.warn?.(`[dsh-workbench] 授权本地依赖后仍然失败：${messageOf(error)}`);
    return { handled: true, error };
  }
}

function profileInstallCommand(profileDir: string, mode: string): string {
  return profilePnpmLineOf(profileDir, { verb: 'install', mode });
}

export function profileInstallLine(profileDir: string): string {
  return profileInstallCommand(profileDir, '--frozen-lockfile');
}

export function profileRepairLine(profileDir: string): string {
  return profileInstallCommand(profileDir, '--force');
}

interface InstallCommand {
  readonly before: string;
  readonly spec: string;
  readonly preAllow: string;
  readonly allow: string;
  readonly postAllow: string;
}

const DIR = /^(.*?--dir\s+'[^']*'\s+)('[^']*')(.*)$/u;

const ALLOW = /(^|\s)(--allow-build=(?:'[^']*'|\S+))([\s\S]*)$/u;

function parseInstallCommand(line: string): InstallCommand | undefined {
  const dir = DIR.exec(line);
  if (dir === null) return undefined;
  const before = dir[1] ?? '';
  const spec = dir[2] ?? '';
  const after = dir[3] ?? '';
  const allow = ALLOW.exec(after);
  if (allow === null) return undefined;
  const preAllow = after.slice(0, allow.index + (allow[1] ?? '').length);
  const postAllow = allow[3] ?? '';
  if (postAllow.includes('--allow-build=')) return undefined;
  return { before, spec, preAllow, allow: allow[2] ?? '', postAllow };
}

export function mergeInstallCommands(lines: readonly string[]): string | undefined {
  if (lines.length < 2) return undefined;
  const parsed: InstallCommand[] = [];
  for (const line of lines) {
    const entry = parseInstallCommand(line);
    if (entry === undefined) return undefined;
    parsed.push(entry);
  }
  const first = parsed[0];
  if (first === undefined) return undefined;
  if (
    !parsed.every(
      (entry) =>
        entry.before === first.before &&
        entry.preAllow === first.preAllow &&
        entry.postAllow === first.postAllow,
    )
  ) {
    return undefined;
  }
  const specs = parsed.map((entry) => entry.spec).join(' ');
  const allows = parsed.map((entry) => entry.allow).join(' ');
  return `${first.before}${specs}${first.preAllow}${allows}${first.postAllow}`;
}
