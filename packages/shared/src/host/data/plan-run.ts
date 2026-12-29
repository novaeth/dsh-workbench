import { randomUUID } from 'node:crypto';
import type { PluginPlanStep } from '../../contract/plugin-source.js';
import type { ProgressAction, ProgressCategory, ProgressStage } from '../../contract/protocol/market-activity.js';
import { copyDirInto, ensureDir, linkDir, removePath } from '../runtime/fs/fs-write.js';
import { workbenchRoot } from './data-root.js';
import { seamProductEnv } from '../seam/env.js';
import type { ExecIntent } from '../seam/exec.js';
import type { Seam } from '../seam/run.js';
import { planStepText } from '../shell/shell-render.js';

export interface PlanStepProgress {
  readonly planId: string;
  readonly done: number;
  readonly total: number;
  readonly stage: ProgressStage;
  readonly category?: ProgressCategory;
  readonly action?: ProgressAction;
  readonly source?: string;
}

export interface PlanRunDeps {
  readonly seam: Seam;
  readonly intent: ExecIntent;
  readonly env?: Readonly<Record<string, string>> | undefined;
  readonly timeoutMs?: number | undefined;
  readonly check?: ((step: PluginPlanStep) => void) | undefined;
  readonly collect?: ((output: string) => void) | undefined;
  readonly onStep?: ((progress: PlanStepProgress) => void) | undefined;
  readonly source?: string | undefined;
  readonly signal?: AbortSignal | undefined;
}

export type HostRunStep = Extract<PluginPlanStep, { readonly kind: 'run' }> & { readonly host: true };


export function hostCommandStep(step: Extract<PluginPlanStep, { readonly kind: 'run' }>): HostRunStep {
  return { ...step, host: true };
}

function isHostStep(step: PluginPlanStep): step is HostRunStep {
  return 'host' in step && step.host === true;
}

function envOf(step: Extract<PluginPlanStep, { readonly kind: 'run' }>, seam: Seam): Readonly<Record<string, string>> | undefined {
  if (!isHostStep(step)) return step.env;
  return { ...seamProductEnv({ runtimeRoot: seam.runtimeRoot ?? workbenchRoot() }), ...(step.env ?? {}) };
}


export class PlanStepError extends Error {
  readonly step: PluginPlanStep;
  readonly exitCode: number | null;
  readonly output: string;

  constructor(step: PluginPlanStep, exitCode: number | null, output: string) {
    super(`计划中的这一步未成功（退出码 ${exitCode === null ? '拿不到' : String(exitCode)}）：${planStepText(step)}`);
    this.name = 'PlanStepError';
    this.step = step;
    this.exitCode = exitCode;
    this.output = output;
  }
}


export class PlanCancelledError extends Error {
  readonly step: PluginPlanStep;

  constructor(step: PluginPlanStep) {
    super(`安装计划已取消，停在：${planStepText(step)}`);
    this.name = 'PlanCancelledError';
    this.step = step;
  }
}

function applyFileStep(step: Exclude<PluginPlanStep, { readonly kind: 'run' }>): void {
  if (step.kind === 'remove') {
    removePath(step.path);
    return;
  }
  if (step.kind === 'mkdir') {
    ensureDir(step.path);
    return;
  }
  if (step.kind === 'link') {
    linkDir(step.target, step.path);
    return;
  }
  copyDirInto(step.from, step.to);
}

const CREDENTIAL_ENV_KEYS = [
  'HOME',
  'USERPROFILE',
  'PATH',
  'GIT_CONFIG_GLOBAL',
  'GIT_TERMINAL_PROMPT',
  'GIT_ASKPASS',
  'GIT_SSH_COMMAND',
  'SSH_AUTH_SOCK',
  'SSH_ASKPASS',
] as const;

function credentialEnvOf(env: Readonly<Record<string, string>> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of CREDENTIAL_ENV_KEYS) {
    const value = env?.[key];
    if (value !== undefined) out[key] = value;
  }
  return out;
}

async function runCommandStep(step: Extract<PluginPlanStep, { readonly kind: 'run' }>, deps: PlanRunDeps): Promise<string> {
  const stepEnv = envOf(step, deps.seam);
  const env = isHostStep(step)
    ? { ...(stepEnv ?? {}), ...credentialEnvOf(deps.env) }
    : { ...(deps.env ?? {}), ...(stepEnv ?? {}) };
  const outcome = await deps.seam.run({
    command: step.line,
    intent: isHostStep(step) ? { kind: 'host' } : deps.intent,
    ...(deps.timeoutMs === undefined ? {} : { timeoutMs: deps.timeoutMs }),
    ...(Object.keys(env).length === 0 ? {} : { env }),
    ...(deps.signal === undefined ? {} : { signal: deps.signal }),
  });
  if (outcome.aborted) throw new PlanCancelledError(step);
  const output = `${outcome.stdout}${outcome.stderr}`;
  if (step.optional === true) return output;
  if (outcome.exitCode !== 0) throw new PlanStepError(step, outcome.exitCode, outcome.stderr || outcome.stdout);
  return output;
}

function actionOf(step: PluginPlanStep): ProgressAction | undefined {
  if (step.kind === 'mkdir') return 'prepare-dir';
  if (step.kind === 'link') return 'link';
  if (step.kind === 'copy') return 'copy';
  if (step.kind === 'remove') return 'remove-file';
  const line = step.line;
  if (/\bplugin\b[^\n]*\b(?:remove|uninstall)\b/iu.test(line)) return 'remove-plugin';
  if (/\bplugin\b[^\n]*\b(?:install|add)\b/iu.test(line)) return 'install-plugin';
  if (/\b(?:pnpm|npm|yarn|bun)\b[^\n]*\b(?:remove|uninstall|rm)\b/iu.test(line)) return 'remove-deps';
  if (/\b(?:pnpm|npm|yarn|bun)\b[^\n]*\b(?:add|i)\b/iu.test(line)) return 'install-deps';
  if (/\b(?:pnpm|npm|yarn|bun)\b[^\n]*\binstall\b/iu.test(line)) return 'sync-deps';
  return undefined;
}

function categoryOf(step: PluginPlanStep, stage: ProgressStage, action: ProgressAction | undefined): ProgressCategory {
  if (step.category !== undefined) return step.category;
  if (action === 'install-deps' || action === 'sync-deps') return 'install';
  if (action === 'install-plugin' || action === 'remove-plugin') return 'finish';
  if (stage === 'link' || action === 'link' || action === 'copy') return 'wire';
  if (stage === 'landing' || stage === 'settle' || stage === 'remove') return 'finish';
  return 'prepare';
}

function stageOf(step: PluginPlanStep): ProgressStage {
  switch (step.kind) {
    case 'run':
      return 'execute';
    case 'remove':
      return 'remove';
    case 'mkdir':
      return 'prepare';
    case 'link':
      return 'link';
    default:
      return 'execute';
  }
}


export async function runPlan(steps: readonly PluginPlanStep[], deps: PlanRunDeps): Promise<string> {
  const parts: string[] = [];
  const total = steps.length;
  const planId = randomUUID();
  const reportStep = (done: number, stage: ProgressStage, action: ProgressAction | undefined, category: ProgressCategory): void => {
    deps.onStep?.({
      planId,
      done,
      total,
      stage,
      category,
      ...(action === undefined ? {} : { action }),
      ...(deps.source === undefined ? {} : { source: deps.source }),
    });
  };
  for (const [index, step] of steps.entries()) {
    if (deps.signal?.aborted === true) throw new PlanCancelledError(step);
    const stage = stageOf(step);
    const action = actionOf(step);
    const category = categoryOf(step, stage, action);
    reportStep(index, stage, action, category);
    deps.check?.(step);
    if (step.kind === 'run') {
      const output = await runCommandStep(step, deps);
      deps.collect?.(output);
      parts.push(output);
      reportStep(index + 1, stage, action, category);
      continue;
    }
    try {
      applyFileStep(step);
    } catch (error) {
      throw new PlanStepError(step, null, error instanceof Error ? error.message : String(error));
    }
    reportStep(index + 1, stage, action, category);
  }
  return parts.join('\n');
}
