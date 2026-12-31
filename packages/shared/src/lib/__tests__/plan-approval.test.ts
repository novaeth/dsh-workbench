import { describe, expect, it } from 'vitest';
import { PLAN_APPROVAL_FIELDS, planApprovalMissingOf, planApprovalOf } from '../plan-approval';

const APPROVAL = {
  object: '库存阈值',
  change: '从 10 改成 20',
  target: '库存模块设置',
  impact: '只影响当前项目',
} as const;

describe('PLAN_APPROVAL_FIELDS', () => {
  it('字段表按审批屏顺序钉住：键、标签键、description 与必填', () => {
    expect(PLAN_APPROVAL_FIELDS).toEqual([
      { key: 'object', labelKey: 'approval.fact.object', description: '修改项。', required: true },
      { key: 'change', labelKey: 'approval.fact.change', description: '修改后。', required: true },
      { key: 'target', labelKey: 'approval.fact.target', description: '目标位置。', required: true },
      { key: 'impact', labelKey: 'approval.fact.impact', description: '影响范围。', required: true },
    ]);
  });
});

describe('planApprovalOf', () => {
  it('四格齐全时返回去首尾空白的四格，丢掉额外键', () => {
    expect(planApprovalOf(APPROVAL)).toEqual(APPROVAL);
    expect(
      planApprovalOf({
        object: ' 库存阈值 ',
        change: ' 从 10 改成 20 ',
        target: '库存模块设置 ',
        impact: '只影响当前项目',
        extra: '忽略',
      }),
    ).toEqual(APPROVAL);
  });

  it('非对象、数组、缺字段、空串或纯空白都返回 null', () => {
    expect(planApprovalOf(undefined)).toBeNull();
    expect(planApprovalOf(null)).toBeNull();
    expect(planApprovalOf('approval')).toBeNull();
    expect(planApprovalOf([])).toBeNull();
    expect(planApprovalOf({ ...APPROVAL, target: '   ' })).toBeNull();
    expect(planApprovalOf({ object: '库存阈值', change: '从 10 改成 20', target: '库存模块设置' })).toBeNull();
  });
});

describe('planApprovalMissingOf', () => {
  it('按字段表顺序列出缺的键', () => {
    expect(planApprovalMissingOf({ object: '库存阈值', target: '   ', impact: '' })).toEqual(['change', 'target', 'impact']);
    expect(planApprovalMissingOf(undefined)).toEqual(['object', 'change', 'target', 'impact']);
    expect(planApprovalMissingOf(APPROVAL)).toEqual([]);
  });
});
