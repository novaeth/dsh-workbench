import { describe, expect, it } from 'vitest';
import { checkFlow } from '../check.js';
import { FLOW_SHAPE_FIELDS, flowShapeSupports } from '../cursor.js';
import type { FlowDefinition, FlowStep } from '../types.js';

const lit = (value: unknown) => ({ $lit: value });
const actions = { has: (name: string) => name === 'read' };

const flowOf = (steps: readonly FlowStep[]): FlowDefinition => ({
  id: 'shape',
  title: '形状',
  steps,
});

describe('FLOW_SHAPE_FIELDS', () => {
  it('每种形状允许的字段只在这一张表', () => {
    expect(FLOW_SHAPE_FIELDS).toEqual({
      none: { when: true, with: false, retry: true, poll: true, forEach: true, schema: true, tools: true },
      flow: { when: true, with: true, retry: false, poll: false, forEach: false, schema: false, tools: false },
      data: { when: true, with: false, retry: true, poll: false, forEach: false, schema: false, tools: false },
      agent: { when: true, with: false, retry: true, poll: false, forEach: true, schema: false, tools: false },
      ai: { when: true, with: false, retry: true, poll: false, forEach: true, schema: false, tools: false },
      action: { when: true, with: true, retry: true, poll: true, forEach: true, schema: false, tools: false },
    });
    expect(flowShapeSupports('action', 'poll')).toBe(true);
    expect(flowShapeSupports('agent', 'poll')).toBe(false);
    expect(flowShapeSupports('data', 'forEach')).toBe(false);
  });

  it('没有执行体步骤的 poll 与 action 同一条判据', () => {
    const checked = checkFlow(
      flowOf([
        {
          id: 'wait',
          poll: { everyMs: 1, maxMs: 0, onTimeout: 'later', until: { $exists: lit(true) } },
        } as unknown as FlowStep,
      ]),
      actions,
      { external: true },
    );
    const paths = checked.problems.map((one) => one.path);
    expect(paths).toContain('steps[0].poll.everyMs');
    expect(paths).toContain('steps[0].poll.onTimeout');
  });

  it('表外的字段按形状点名不支持', () => {
    const checked = checkFlow(
      flowOf([
        { id: 'd', data: { calls: [] }, poll: { everyMs: 100, maxMs: 0, until: { $exists: lit(true) } }, forEach: { over: lit([1]), as: 'item', max: 1 } } as unknown as FlowStep,
        { id: 'a', agent: { prompt: lit('看') }, poll: { everyMs: 100, maxMs: 0, until: { $exists: lit(true) } } } as unknown as FlowStep,
        { id: 'f', flow: flowOf([{ id: 'in', action: 'read' }]), retry: { attempts: 1 } } as unknown as FlowStep,
      ]),
      actions,
      { external: true },
    );
    const problems = checked.problems.map((one) => `${one.path}:${one.problem}`);
    expect(problems).toContain('steps[0].poll:data 步骤不支持 poll');
    expect(problems).toContain('steps[0].forEach:data 步骤不支持 forEach');
    expect(problems).toContain('steps[1].poll:agent 步骤不支持 poll');
    expect(problems).toContain('steps[2].retry:flow 步骤不支持 retry');
  });
});
