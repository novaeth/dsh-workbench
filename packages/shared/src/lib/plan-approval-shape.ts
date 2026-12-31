export const APPROVAL_PLAN_LINES_MAX = 6;

export const APPROVAL_PLAN_FIELD_SHAPES = [
  { key: 'object', label: '修改项', labelKey: 'approval.fact.object', many: false },
  { key: 'change', label: '修改后', labelKey: 'approval.fact.change', many: true },
  { key: 'target', label: '目标位置', labelKey: 'approval.fact.target', many: false },
  { key: 'impact', label: '影响范围', labelKey: 'approval.fact.impact', many: true },
] as const;

export type ApprovalPlanFieldShape = (typeof APPROVAL_PLAN_FIELD_SHAPES)[number];

export type ApprovalPlanFieldKey = ApprovalPlanFieldShape['key'];

export type ApprovalPlanLines = string | readonly string[];

export type ApprovalPlanFacts = {
  readonly [S in ApprovalPlanFieldShape as S['key']]: S['many'] extends true ? ApprovalPlanLines : string;
};

export const APPROVAL_PLAN_PLACEHOLDERS = ['待填', 'TODO', 'TBD'] as const;

const APPROVAL_PLAN_BAD = /undefined|NaN|\[object Object\]/;

export function isApprovalPlanPlaceholder(line: string): boolean {
  if (APPROVAL_PLAN_BAD.test(line)) return true;
  return APPROVAL_PLAN_PLACEHOLDERS.some((word) => word.toLowerCase() === line.toLowerCase());
}
