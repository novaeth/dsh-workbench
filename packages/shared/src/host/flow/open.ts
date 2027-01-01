import { createLifetime, onceOf } from '../../lib/lifetime.js';
import type { FlowOpenOptions, FlowResult, FlowSession, FlowStepEvent, FlowStepPosition } from './types.js';
import { flowStepDecisionOf, flowTargetOf } from './cursor.js';
import { schemaProblem } from './schema.js';

export function openFlow(options: FlowOpenOptions): FlowSession {
  const steps: Record<string, unknown> = {};
  let current: FlowStepPosition | null = null;
  let schemaOfCurrent: unknown;
  let pendingStepId: string | null = null;
  const lifetime = createLifetime();
  const finished = onceOf();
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
    finished.run(() => {
      settle({
        status: lifetime.disposed ? 'stopped' : 'ok',
        target: flowTargetOf(options.flow, { in: options.input, steps }),
        steps,
      });
    });
  };

  const advanceFrom = (start: number): void => {
    for (let index = start; index < options.flow.steps.length; index += 1) {
      if (lifetime.disposed) break;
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
      if (pendingStepId === null || pendingStepId !== stepId || lifetime.disposed) {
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
      if (lifetime.disposed || finished.done) return;
      lifetime.dispose();
      pendingStepId = null;
      finish();
    },
  };
}
