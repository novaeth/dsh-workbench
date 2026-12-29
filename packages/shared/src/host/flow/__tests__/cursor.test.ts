import { describe, expect, it } from 'vitest';
import { flowShapeOf, flowStepDecisionOf, flowTargetOf } from '../cursor.js';
import type { FlowDefinition, FlowPredicate, FlowStep } from '../types.js';

const flow: FlowDefinition = {
  id: 'demo',
  title: '演示',
  steps: [],
};

const steps: Readonly<Record<string, FlowStep>> = {
  action: { id: 'action', action: 'read' },
  flow: { id: 'flow', flow: flow },
  agent: { id: 'agent', agent: { prompt: { $lit: 'hi' } } },
  ai: { id: 'ai', ai: { prompt: { $lit: 'hi' } } },
  data: { id: 'data', data: { steps: [] } },
  none: { id: 'none' },
};

function actionStep(when: FlowPredicate): FlowStep {
  return { id: 'action', action: 'read', when };
}

describe('flow cursor：形状', () => {
  it('★ 六种步骤形状各归一类', () => {
    for (const [kind, step] of Object.entries(steps)) {
      expect(flowShapeOf(step).kind).toBe(kind);
    }
  });
});

describe('flow cursor：目标', () => {
  it('★ 未给、空白或非字符串回落流程 id；字符串 trim 后使用', () => {
    expect(flowTargetOf(flow, { in: {}, steps: {} })).toBe('demo');
    expect(flowTargetOf({ ...flow, target: { $lit: '  目标  ' } }, { in: {}, steps: {} })).toBe('目标');
    expect(flowTargetOf({ ...flow, target: { $lit: '   ' } }, { in: {}, steps: {} })).toBe('demo');
    expect(flowTargetOf({ ...flow, target: { $lit: 42 } }, { in: {}, steps: {} })).toBe('demo');
  });

  it('★ target 从现场取值', () => {
    expect(
      flowTargetOf({ ...flow, target: { $ref: 'in.name' } }, { in: { name: ' 现场 ' }, steps: {} }),
    ).toBe('现场');
  });
});

describe('flow cursor：推进条件', () => {
  it('★ 先判 stopWhen 再判 when：stopWhen 为真时不会跳过或执行', () => {
    const stopped: FlowDefinition = { ...flow, stopWhen: { $exists: { $lit: true } } };
    const step = actionStep({ $eq: [{ $lit: true }, { $lit: false }] });

    expect(flowStepDecisionOf(stopped, step, { in: {}, steps: {} })).toBe('stop');
    expect(flowStepDecisionOf(stopped, undefined, { in: {}, steps: {} })).toBe('stop');
  });

  it('★ 开头没有 stopWhen 时只判能否开始', () => {
    expect(flowStepDecisionOf(flow, undefined, { in: {}, steps: {} })).toBe('run');
  });

  it('★ stopWhen 为假时 when 为假跳过，为真执行', () => {
    expect(
      flowStepDecisionOf(flow, actionStep({ $eq: [{ $lit: true }, { $lit: false }] }), { in: {}, steps: {} }),
    ).toBe('skip');
    expect(flowStepDecisionOf(flow, actionStep({ $exists: { $lit: true } }), { in: {}, steps: {} })).toBe('run');
  });

  it('★ stopWhen 会读已完成的步骤', () => {
    const dynamic: FlowDefinition = {
      ...flow,
      stopWhen: { $exists: { $ref: 'steps.a' } },
    };
    expect(flowStepDecisionOf(dynamic, steps.action, { in: {}, steps: {} })).toBe('run');
    expect(flowStepDecisionOf(dynamic, steps.action, { in: {}, steps: { a: 1 } })).toBe('stop');
  });
});
