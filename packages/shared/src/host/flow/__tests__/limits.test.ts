import { describe, expect, it } from 'vitest';
import { checkFlow } from '../check.js';
import {
  FLOW_LIMITS,
  flowForEachMaxOf,
  flowPollEveryMsOf,
  flowPollMaxMsOf,
  flowRangeProblemOf,
  flowRetryAttemptsOf,
  flowRetryDelayOf,
  flowStepIdProblem,
} from '../limits.js';
import type { FlowStep } from '../types.js';

const actions = { has: (name: string) => name === 'read' };

describe('流程边界', () => {
  it('拒绝与运行时截断用同一组边界', () => {
    expect(FLOW_LIMITS).toEqual({
      retryAttempts: { min: 0, max: 5 },
      retryDelayMs: { min: 0, max: 60_000 },
      forEachMax: { min: 1, max: 50 },
      pollEveryMs: { min: 100, max: 60_000 },
      pollMaxMs: { min: 0, max: 1_800_000 },
      aiTemperature: { min: 0, max: 2 },
      aiTimeoutMs: { min: 0, max: 600_000 },
    });
    expect(flowRetryAttemptsOf({ attempts: 9 })).toBe(5);
    expect(flowRetryAttemptsOf({ attempts: -2 })).toBe(0);
    expect(flowRetryDelayOf({ delayMs: 999_999 })).toBe(60_000);
    expect(flowForEachMaxOf(100)).toBe(50);
    expect(flowPollEveryMsOf(9_999_999)).toBe(60_000);
    expect(flowPollMaxMsOf(500, 99_999_999)).toBe(1_800_000);
    expect(flowPollMaxMsOf(500, 0)).toBe(0);
  });

  it('数值边界一处判：check 报错与 run 截断同源', () => {
    expect(flowRangeProblemOf('retry.attempts', 6, FLOW_LIMITS.retryAttempts)).toBe(
      'retry.attempts 要在 0..5',
    );
    expect(flowRangeProblemOf('retry.attempts', 5, FLOW_LIMITS.retryAttempts)).toBeUndefined();

    const poll = (everyMs: number, maxMs: number): FlowStep => ({
      id: 'poll',
      action: 'read',
      poll: { everyMs, maxMs, until: { $exists: { $lit: true } } },
    });
    const cases: readonly {
      readonly path: string;
      readonly message: string;
      readonly valid: readonly number[];
      readonly invalid: readonly number[];
      readonly step: (value: number) => FlowStep;
    }[] = [
      {
        path: 'retry.attempts',
        message: 'retry.attempts 要在 0..5',
        valid: [0, 5],
        invalid: [-1, 6, 1.5],
        step: (value) => ({ id: 'a', action: 'read', retry: { attempts: value } }),
      },
      {
        path: 'retry.delayMs',
        message: 'retry.delayMs 要在 0..60000',
        valid: [0, 60_000],
        invalid: [-1, 60_001, 1.5],
        step: (value) => ({ id: 'a', action: 'read', retry: { attempts: 0, delayMs: value } }),
      },
      {
        path: 'forEach.max',
        message: 'forEach.max 要在 1..50',
        valid: [1, 50],
        invalid: [0, 51, 1.5],
        step: (value) => ({ id: 'a', action: 'read', forEach: { over: { $lit: [] }, as: 'item', max: value } }),
      },
      {
        path: 'poll.everyMs',
        message: 'poll.everyMs 要在 100..60000',
        valid: [100, 60_000],
        invalid: [99, 60_001, 100.5],
        step: (value) => poll(value, 0),
      },
      {
        path: 'poll.maxMs',
        message: 'poll.maxMs 要在 0..1800000',
        valid: [0, 1_800_000],
        invalid: [-1, 1_800_001, 1.5],
        step: (value) => poll(100, value),
      },
      {
        path: 'ai.temperature',
        message: 'temperature 要在 0..2',
        valid: [0, 2, 1.5],
        invalid: [-0.1, 2.1],
        step: (value) => ({ id: 'a', ai: { prompt: { $lit: 'x' }, temperature: value } }),
      },
      {
        path: 'ai.timeoutMs',
        message: 'timeoutMs 要在 0..600000',
        valid: [0, 600_000],
        invalid: [-1, 600_001, 1.5],
        step: (value) => ({ id: 'a', ai: { prompt: { $lit: 'x' }, timeoutMs: value } }),
      },
    ];
    for (const one of cases) {
      for (const value of one.valid) {
        const result = checkFlow({ id: 'f', title: 't', steps: [one.step(value)] }, actions);
        expect(result.problems, `${one.path}=${String(value)}`).toEqual([]);
      }
      for (const value of one.invalid) {
        const result = checkFlow({ id: 'f', title: 't', steps: [one.step(value)] }, actions);
        expect(result.problems, `${one.path}=${String(value)}`).toEqual([
          { path: `steps[0].${one.path}`, problem: one.message },
        ]);
      }
    }
  });

  it('步骤 id 的语法一处判：空与含 . 都报同一句', () => {
    expect(flowStepIdProblem('')).toBe('步骤 id 不能为空');
    expect(flowStepIdProblem('a.b')).toBe('流程步骤 id 不能含 .：a.b');
    expect(flowStepIdProblem('a-b')).toBeUndefined();
  });

  it('checkFlow 当下就拒含 . 的步骤 id', () => {
    const result = checkFlow(
      { id: 'f', title: 't', steps: [{ id: 'a.b', action: 'read' }] },
      actions,
    );
    expect(result.ok).toBe(false);
    expect(result.problems.map((one) => one.problem).join(' | ')).toContain('流程步骤 id 不能含 .：a.b');
  });
});
