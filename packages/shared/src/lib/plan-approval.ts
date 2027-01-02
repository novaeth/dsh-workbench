import { asRecord, text } from '../contract/guards.js';

export const PLAN_APPROVAL_FIELDS = [
  { key: 'object', labelKey: 'approval.fact.object', description: '修改项。', required: true },
  { key: 'change', labelKey: 'approval.fact.change', description: '修改后。', required: true },
  { key: 'target', labelKey: 'approval.fact.target', description: '目标位置。', required: true },
  { key: 'impact', labelKey: 'approval.fact.impact', description: '影响范围。', required: true },
] as const;

export type PlanApprovalField = (typeof PLAN_APPROVAL_FIELDS)[number];

export type PlanApprovalKey = PlanApprovalField['key'];

export type PlanApproval = Readonly<Record<PlanApprovalKey, string>>;

export function planApprovalMissingOf(value: unknown): readonly PlanApprovalKey[] {
  const record = asRecord(value);
  if (record === undefined) return PLAN_APPROVAL_FIELDS.filter((field) => field.required).map((field) => field.key);
  return PLAN_APPROVAL_FIELDS.filter((field) => field.required && text(record[field.key]) === '').map(
    (field) => field.key,
  );
}

export function planApprovalOf(value: unknown): PlanApproval | null {
  const record = asRecord(value);
  if (record === undefined) return null;
  if (planApprovalMissingOf(record).length > 0) return null;
  const approval: Record<string, string> = {};
  for (const field of PLAN_APPROVAL_FIELDS) approval[field.key] = text(record[field.key]);
  return approval as PlanApproval;
}
