import type { RequestPlan } from '../../contract/readers/data.js';
import { planProblemOf, type PlanProblem } from './data-plan-check.js';
import { planPageScriptOf } from './page-probe-runtime.js';
import { planResultsOf } from './plan-results.js';

export { planProblemOf, planResultsOf };
export type { PlanProblem };

/**
 * 把一份读取计划编译成页面里跑的脚本：一次 eval、多次 fetch，循环与字段提取都在页面内完成。
 * @param plan 已声明的读取计划。
 * @param prior 已经跑过的步骤结果（写计划分步执行时用）：给了就不重跑，直接进 `done` 供后面引用。
 * @returns 可直接交给 `browser eval` 的脚本文本。
 */
export function scriptOfPlan(
  plan: RequestPlan,
  prior: Readonly<Record<string, { readonly value: unknown }>> = {},
): string {
  const problem = planProblemOf(plan)[0];
  if (problem !== undefined) throw new Error(`${problem.path}: ${problem.problem}`);
  const originText = typeof plan.origin === 'string' ? plan.origin.trim() : '';
  if (originText === '') {
    throw new Error('这份计划还没解析站点：缺少 origin（只写 site 的计划要先经宿主解析）');
  }
  return planPageScriptOf(plan, prior);
}

export { allSame } from './plan-results.js';
