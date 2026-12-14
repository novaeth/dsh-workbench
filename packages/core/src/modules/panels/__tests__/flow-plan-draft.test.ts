import { describe, expect, it } from 'vitest';
import { planDraftOf, planProblemOf } from '../model/flow/plan-draft';

const CARD = { caption: '库存卡片', ascii: '库存 8 件' };
const APPROVAL_SHOT = { kind: 'approval', caption: '审批屏 · 修改阈值', ascii: '库存阈值 10 → 20' };

const BOARD_PLAN = {
  see: ['库存低于阈值'],
  do: ['点卡片看明细'],
  agent: ['审批后修改阈值'],
  data: ['库存表'],
  shots: [CARD, APPROVAL_SHOT],
  approval: { object: '库存阈值', change: '从 10 改成 20', target: '模块设置', impact: '当前项目' },
};

const TWEAK_PLAN = {
  see: ['修改：卡片分成三组'],
  do: ['没变'],
  agent: ['没变'],
  data: ['没变'],
  shots: [CARD],
};

describe('方案草稿：工具与审批共用一次校验', () => {
  it('★★ 看板方案收成四段、图与审批四格', () => {
    const draft = planDraftOf(BOARD_PLAN, 'board');

    expect(draft.sections.see).toEqual(['库存低于阈值']);
    expect(draft.shots).toHaveLength(2);
    expect(draft.approval?.object).toBe('库存阈值');
  });

  it('★ 「没变：…」不是标签：说清整段只写「没变」', () => {
    expect(planProblemOf({ ...TWEAK_PLAN, see: ['没变：卡片布局'] }, 'tweak')).toContain('整段没变就只写「没变」');
  });

  it('★ 改模块整段没变只能写一条', () => {
    expect(planProblemOf({ ...TWEAK_PLAN, do: ['没变', '没变'] }, 'tweak')).toContain('只写「没变」一条');
  });

  it('★ 合格方案没有问题字符串', () => {
    expect(planProblemOf(TWEAK_PLAN, 'tweak')).toBeNull();
  });

  it('★ 问题以字符串回来，不抛给审批策略', () => {
    expect(planProblemOf({ ...BOARD_PLAN, shots: [APPROVAL_SHOT] }, 'board')).toContain('给一张卡片图');
  });
});