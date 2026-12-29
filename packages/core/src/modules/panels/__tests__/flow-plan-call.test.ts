import { describe, expect, it } from 'vitest';
import { hasPlanContent, planArgsProblemOf, planCallOf } from '../model/flow/plan';
import type { Destination } from '../model/flow/plan';

const CARD = { caption: '库存卡片', ascii: '库存 8 件' };
const BOARD_PLAN = {
  see: ['库存低于阈值'],
  do: ['点卡片看明细'],
  agent: ['只读，不需要审批'],
  data: ['库存表'],
  shots: [CARD],
};
const HEADLESS_PLAN = {
  see: ['返回低库存清单'],
  do: ['定时触发'],
  agent: ['只读，不需要审批'],
  data: ['库存表'],
};
const TWEAK_PLAN = {
  see: ['修改：卡片分成三组'],
  do: ['没变'],
  agent: ['没变'],
  data: ['没变'],
  shots: [CARD],
};
const PLAN_OF: Record<Destination, Record<string, unknown>> = {
  board: BOARD_PLAN,
  headless: HEADLESS_PLAN,
  tweak: TWEAK_PLAN,
};
const SUMMARY = '盯库存低于 10 的';

function at(
  destination: Destination,
  record: Record<string, unknown>,
  options: {
    readonly step?: { readonly id: string; readonly title?: string } | null;
    readonly input?: Record<string, unknown> | null;
    readonly restart?: boolean;
  } = {},
) {
  return planCallOf({
    session: 's-1',
    record: {
      destination,
      summary: SUMMARY,
      ...(options.restart === true ? { restart: true } : {}),
      ...record,
    },
    flow: {
      stepOf: () => options.step ?? null,
      inputOf: () => options.input ?? null,
    },
  }).call;
}

describe('方案内容以字段已定义算在场', () => {
  it('★★ 六项内容字段任意出现即算方案内容，坏类型也算', () => {
    for (const key of ['shots', 'see', 'do', 'agent', 'data']) {
      expect(hasPlanContent({ [key]: 'x' }), key).toBe(true);
    }
    expect(hasPlanContent({ approval: 'x' })).toBe(true);
  });

  it('★ 只有去向 / 复述 / 开关 / 死字段不算方案内容', () => {
    expect(hasPlanContent({ destination: 'board', summary: 'x', restart: true })).toBe(false);
    expect(hasPlanContent({ cells: ['a'] })).toBe(false);
  });

  it('★★ 坏类型在参数面校验就拒，不再当成没有方案内容', () => {
    expect(planArgsProblemOf({ destination: 'board', summary: 'x', see: 'x' })).toContain('see');
    expect(planArgsProblemOf({ destination: 'board', summary: 'x', ...BOARD_PLAN, approval: 'x' })).toContain(
      '审批四格',
    );
  });

  it('★ 参数面校验沿用现有拒绝句', () => {
    expect(planArgsProblemOf({ destination: 'write-record', summary: 'x' })).toContain('去向只能是');
    expect(planArgsProblemOf({ destination: 'board', summary: '  ' })).toContain('summary 不能为空');
    expect(planArgsProblemOf({ destination: 'board', summary: 'x', cells: [] })).toContain('cells 没有消费者');
    expect(planArgsProblemOf({ destination: 'board', summary: 'x' })).toBeNull();
  });
});

describe('没开流程时的去向', () => {
  it('★★ 只定去向：三种去向都开流程', () => {
    for (const destination of ['board', 'headless', 'tweak'] as const) {
      expect(at(destination, {}), destination).toEqual({ kind: 'start' });
    }
  });

  it('★★ 看板与无看板提前带完整方案：拒在步骤不匹配', () => {
    for (const destination of ['board', 'headless'] as const) {
      const result = at(destination, PLAN_OF[destination]);
      expect(result, destination).toMatchObject({ kind: 'deny', reason: expect.stringContaining('现在还没到「确认方案」') });
    }
  });

  it('★★ 改模块第一次带完整方案：一步提交', () => {
    expect(at('tweak', TWEAK_PLAN)).toEqual({ kind: 'submit' });
  });

  it('★★ 字段问题先于步骤不匹配', () => {
    expect(at('board', { see: 'x' })).toMatchObject({ kind: 'deny', reason: expect.stringContaining('see') });
    expect(at('board', { ...BOARD_PLAN, shots: [] })).toMatchObject({
      kind: 'deny',
      reason: expect.stringContaining('给一张卡片图'),
    });
  });

  it('★ 改模块第一次带不合格方案：当场拒字段', () => {
    const result = at('tweak', { ...TWEAK_PLAN, see: ['卡片变成三组'] });
    expect(result).toMatchObject({ kind: 'deny', reason: expect.stringContaining('「新增：」') });
  });
});

describe('停在确认方案时的提交资格', () => {
  const planStep = { id: 'plan', title: '确认方案' };

  it('★★ 三种去向的完整方案都提交', () => {
    for (const destination of ['board', 'headless', 'tweak'] as const) {
      const result = at(destination, PLAN_OF[destination], {
        step: planStep,
        input: { destination, summary: SUMMARY },
      });
      expect(result, destination).toEqual({ kind: 'submit' });
    }
  });

  it('★★ 方案四段缺失或坏类型都当场拒', () => {
    const missing = at('board', {}, { step: planStep, input: { destination: 'board', summary: SUMMARY } });
    expect(missing).toMatchObject({ kind: 'deny', reason: expect.stringContaining('缺少 see') });
    const bad = at('board', { see: 'x' }, { step: planStep, input: { destination: 'board', summary: SUMMARY } });
    expect(bad).toMatchObject({ kind: 'deny', reason: expect.stringContaining('see') });
  });

  it('★★ 去向锁先于字段问题', () => {
    const result = at('headless', { see: 'x' }, {
      step: planStep,
      input: { destination: 'board', summary: SUMMARY },
    });
    expect(result).toMatchObject({ kind: 'deny', reason: expect.stringContaining('去向已锁定') });
  });

  it('★★ 复述锁先于字段问题；restart 放行复述变化', () => {
    const locked = at('board', { see: 'x' }, {
      step: planStep,
      input: { destination: 'board', summary: '旧复述' },
    });
    expect(locked).toMatchObject({ kind: 'deny', reason: expect.stringContaining('restart: true') });
    const restarted = at('board', BOARD_PLAN, {
      step: planStep,
      input: { destination: 'board', summary: '旧复述' },
      restart: true,
    });
    expect(restarted).toEqual({ kind: 'submit' });
  });
});

describe('非确认方案步骤不能提交方案', () => {
  const STEPS = [
    ['probe', '查看数据来源'],
    ['build', '创建模块'],
    ['install', '添加模块到面板'],
    ['verify', '检查模块显示'],
    ['ledger', '保存这次的设计'],
    ['scan', '检查录制结果'],
    ['record', '录制'],
    ['supplement', '补录'],
    ['finish', '完成'],
  ] as const;

  it('★★ 任何非方案步骤带完整方案：拒在步骤不匹配', () => {
    for (const [id, title] of STEPS) {
      const result = at('board', BOARD_PLAN, { step: { id, title }, input: null });
      expect(result, id).toMatchObject({ kind: 'deny', reason: expect.stringContaining(`现在停在「${title}」`) });
    }
  });

  it('★★ 字段问题先于步骤不匹配', () => {
    for (const [id, title] of STEPS) {
      const result = at('board', { see: 'x' }, { step: { id, title }, input: null });
      expect(result, id).toMatchObject({ kind: 'deny', reason: expect.stringContaining('see') });
      expect(result.kind === 'deny' ? result.reason : '', id).not.toContain(title);
    }
  });

  it('★★ 错工具提示点名真正的工具', () => {
    const expected: Record<string, string> = {
      probe: 'workbench_diy_step',
      build: 'workbench_diy_step',
      install: 'workbench_diy_step',
      verify: 'workbench_diy_step',
      ledger: 'workbench_diy_step',
      scan: 'workbench_diy_step',
      record: 'workbench_diy_record_prepare',
      supplement: 'workbench_diy_record_prepare',
      finish: 'workbench_diy_record_stop',
    };
    for (const [id, title] of STEPS) {
      const result = at('board', BOARD_PLAN, { step: { id, title }, input: null });
      expect(result.kind === 'deny' ? result.reason : '', id).toContain(expected[id]);
    }
  });

  it('★★ 没有方案内容时停在非方案步骤：先拒步骤；restart 可以重开', () => {
    for (const [id, title] of STEPS) {
      const input = { destination: 'board', summary: SUMMARY };
      const result = at('board', {}, { step: { id, title }, input });
      expect(result, id).toMatchObject({ kind: 'deny', reason: expect.stringContaining(title) });
      const restarted = at('board', {}, { step: { id, title }, input, restart: true });
      expect(restarted, id).toEqual({ kind: 'start' });
    }
  });

  it('★ 非方案步骤带方案即使 restart 也不收：字段合格后仍报步骤不匹配', () => {
    const result = at('board', BOARD_PLAN, {
      step: { id: 'probe', title: '查看数据来源' },
      input: { destination: 'board', summary: '旧复述' },
      restart: true,
    });
    expect(result).toMatchObject({ kind: 'deny', reason: expect.stringContaining('查看数据来源') });
  });

  it('★ 去向锁与复述锁仍先于步骤', () => {
    const destinationLock = at('headless', HEADLESS_PLAN, {
      step: { id: 'probe', title: '查看数据来源' },
      input: { destination: 'board', summary: SUMMARY },
    });
    expect(destinationLock).toMatchObject({ kind: 'deny', reason: expect.stringContaining('去向已锁定') });
    const summaryLock = at('board', BOARD_PLAN, {
      step: { id: 'probe', title: '查看数据来源' },
      input: { destination: 'board', summary: '旧复述' },
    });
    expect(summaryLock).toMatchObject({ kind: 'deny', reason: expect.stringContaining('restart: true') });
  });
});
