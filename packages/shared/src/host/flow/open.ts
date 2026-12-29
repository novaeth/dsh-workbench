import type { FlowOpenOptions, FlowResult, FlowSession, FlowStepEvent, FlowStepPosition } from './types.js';
import { flowStepDecisionOf, flowTargetOf } from './cursor.js';
import { schemaProblem } from './schema.js';

export function openFlow(options: FlowOpenOptions): FlowSession {
  const steps: Record<string, unknown> = {};
  let current: FlowStepPosition | null = null;
  let schemaOfCurrent: unknown;
  let pendingStepId: string | null = null;
  let stopped = false;
  let finished = false;
  let settle: (result: FlowResult) => void = () => {};

  const emit = (event: FlowStepEvent): void => {
    try {
      options.onStep(event);
    } catch {
    }
  };

  const result = new Promise<FlowResult>((resolve) => {
    settle = resolve;
  });

  const finish = (): void => {
    if (finished) return;
    finished = true;
    settle({
      status: stopped ? 'stopped' : 'ok',
      target: flowTargetOf(options.flow, { in: options.input, steps }),
      steps,
    });
  };

  const advanceFrom = (start: number): void => {
    for (let index = start; index < options.flow.steps.length; index += 1) {
      if (stopped) break;
      const step = options.flow.steps[index];
      if (step === undefined) continue;
      const title = step.title ?? step.id;
      const decision = flowStepDecisionOf(options.flow, step, { in: options.input, steps });
      if (decision === 'stop') break;
      if (decision === 'skip') {
        emit({ stepId: step.id, title, status: 'skipped' });
        continue;
      }
      current = { index, stepId: step.id, title };
      schemaOfCurrent = 'schema' in step ? step.schema : undefined;
      pendingStepId = step.id;
      emit({ stepId: step.id, title, status: 'running' });
      return;
    }
    current = null;
    pendingStepId = null;
    finish();
  };

  advanceFrom(0);

  return {
    result,
    current: () => current,
    provide(stepId, value) {
      if (pendingStepId === null || pendingStepId !== stepId || stopped) {
        return { ok: false, problem: `现在不是在等 ${stepId} 的结果` };
      }
      const problem = schemaProblem(value, schemaOfCurrent, '结果');
      if (problem !== null) return { ok: false, problem };
      steps[stepId] = value;
      pendingStepId = null;
      const index = current?.index ?? -1;
      advanceFrom(index + 1);
      return { ok: true, next: current };
    },
    abort() {
      if (stopped || finished) return;
      stopped = true;
      pendingStepId = null;
      finish();
    },
  };
}
