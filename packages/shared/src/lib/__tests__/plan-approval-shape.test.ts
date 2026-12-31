import { describe, expect, it } from 'vitest';
import {
  APPROVAL_PLAN_FIELD_SHAPES,
  APPROVAL_PLAN_LINES_MAX,
  APPROVAL_PLAN_PLACEHOLDERS,
  isApprovalPlanPlaceholder,
} from '../plan-approval-shape.js';

describe('APPROVAL_PLAN_FIELD_SHAPES：模块审批面四行事实一张表', () => {
  it('★ 键、中文标签、标签键与是否可多行按审批屏顺序钉住', () => {
    expect(APPROVAL_PLAN_LINES_MAX).toBe(6);
    expect(APPROVAL_PLAN_FIELD_SHAPES).toEqual([
      { key: 'object', label: '修改项', labelKey: 'approval.fact.object', many: false },
      { key: 'change', label: '修改后', labelKey: 'approval.fact.change', many: true },
      { key: 'target', label: '目标位置', labelKey: 'approval.fact.target', many: false },
      { key: 'impact', label: '影响范围', labelKey: 'approval.fact.impact', many: true },
    ]);
  });

  it('★ 占位词表：待填 / TODO / TBD（不分大小写）与调试值都算占位', () => {
    expect(APPROVAL_PLAN_PLACEHOLDERS).toEqual(['待填', 'TODO', 'TBD']);
    for (const line of ['待填', 'todo', 'Tbd', 'undefined', '[object Object]', 'NaN']) {
      expect(isApprovalPlanPlaceholder(line)).toBe(true);
    }
    expect(isApprovalPlanPlaceholder('修改库存阈值')).toBe(false);
  });
});
