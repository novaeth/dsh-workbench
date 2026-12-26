import type { RequestPlan } from '../../contract/readers/data.js';
import { authLossProblemsOf } from '../git/auth-loss.js';
import {
  DEFAULT_LOOP,
  DEFAULT_MAX_BYTES,
  DEFAULT_TIMEOUT_MS,
  MAX_STEPS,
  MAX_TIMEOUT_MS,
  MIN_TIMEOUT_MS,
  requestProblemsOf,
  type PageProblem,
} from './page-probe-runtime.js';

export const PLAN_MAX_STEPS = MAX_STEPS;
export const PLAN_DEFAULT_TIMEOUT_MS = DEFAULT_TIMEOUT_MS;
export const PLAN_DEFAULT_LOOP = DEFAULT_LOOP;
export const PLAN_DEFAULT_MAX_BYTES = DEFAULT_MAX_BYTES;

export interface PlanProblem {
  readonly path: string;
  readonly problem: string;
}

function timeoutProblemOf(value: number | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || value < MIN_TIMEOUT_MS || value > MAX_TIMEOUT_MS) {
    return `timeoutMs 要在 ${String(MIN_TIMEOUT_MS)}..${String(MAX_TIMEOUT_MS)}`;
  }
  return undefined;
}

export function planProblemOf(plan: RequestPlan): readonly PlanProblem[] {
  if (typeof plan !== 'object' || plan === null) {
    return [{ path: 'plan', problem: '计划要是一个对象' }];
  }
  const box = plan as unknown as Record<string, unknown>;
  if (!Array.isArray(box['steps'])) {
    return [{ path: 'steps', problem: 'steps 要是数组' }];
  }
  const problems: PageProblem[] = [];
  problems.push(...requestProblemsOf(box, { mode: 'plan' }));
  const timeoutProblem = timeoutProblemOf(plan.timeoutMs);
  if (timeoutProblem !== undefined) problems.push({ path: 'timeoutMs', problem: timeoutProblem });
  const rawSteps = box['steps'] as readonly unknown[];
  if (rawSteps.length === 0) problems.push({ path: 'steps', problem: '至少要有一步' });
  if (rawSteps.length > MAX_STEPS) {
    problems.push({ path: 'steps', problem: `一次最多 ${String(MAX_STEPS)} 步` });
  }
  const authLoss = plan.authLoss ?? undefined;
  if (authLoss !== undefined) {
    for (const one of authLossProblemsOf('authLoss', authLoss)) {
      problems.push({
        path: one.path,
        problem: one.problem.startsWith(one.path)
          ? one.problem.slice(one.path.length).replace(/^[:：]\s*/, '')
          : one.problem,
      });
    }
  }
  const names = new Set<string>();
  const originText = typeof plan.origin === 'string' ? plan.origin.trim() : '';
  const origin = originText === '' ? undefined : originText;
  rawSteps.forEach((raw, index) => {
    const at = `steps[${String(index)}]`;
    if (typeof raw !== 'object' || raw === null) {
      problems.push({ path: at, problem: '每一步要是一个对象' });
      return;
    }
    const rawBox = raw as Record<string, unknown>;
    const step: Record<string, unknown> = {
      ...rawBox,
      ...(rawBox['response'] === null ? { response: undefined } : {}),
      ...(rawBox['repeat'] === null ? { repeat: undefined } : {}),
      ...(rawBox['while'] === null ? { while: undefined } : {}),
    };
    const stepProblems = requestProblemsOf(step, { mode: 'plan-step', origin, names });
    for (const one of stepProblems) {
      problems.push({ path: one.path === '' ? at : `${at}.${one.path}`, problem: one.problem });
    }
    if (typeof step['name'] === 'string') names.add(step['name']);
  });
  return problems;
}
