import type { ReadmeShot } from '@dsh-workbench/shared/host';
import { README_SECTION_KEYS, readmeShotKindProblem } from '@dsh-workbench/shared/host';
import { HEADLESS_LABELS, SECTION_LABELS } from './definitions';
import type { Destination, PlanApproval } from './plan-step';

const CHANGE_TAGS = ['新增', '删除', '修改'] as const;
const UNCHANGED = '没变';

type PlanSectionKey = (typeof README_SECTION_KEYS)[number];

export type PlanSections = Record<PlanSectionKey, string[]>;

export interface PlanDraft {
  readonly sections: PlanSections;
  readonly shots: readonly ReadmeShot[];
  readonly approval: PlanApproval | undefined;
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asShots(value: unknown): ReadmeShot[] {
  if (!Array.isArray(value)) return [];
  return value.map((one, at) => {
    const shot =
      typeof one === 'object' && one !== null
        ? (one as { kind?: unknown; caption?: unknown; ascii?: unknown })
        : {};
    const kind = shot.kind === undefined || shot.kind === '' ? undefined : shot.kind;
    const kindProblem = readmeShotKindProblem(kind);
    if (kindProblem !== undefined) throw new Error(`invalid plan: shots[${at}].${kindProblem}`);
    const caption = asText(shot.caption);
    const ascii = typeof shot.ascii === 'string' ? shot.ascii : '';
    if (caption === '') throw new Error(`invalid plan: shots[${at}].caption 不能为空（卡片 / 设置面 / 审批）`);
    if (ascii.trim() === '') throw new Error(`invalid plan: shots[${at}].ascii 不能为空，空图在审批卡片上不可见`);
    return {
      ...(kind === undefined ? {} : { kind: kind as ReadmeShot['kind'] }),
      caption,
      ascii,
    };
  });
}

function validatedSections(
  record: Record<string, unknown>,
  destination: Destination,
): PlanSections {
  const labels = destination === 'headless' ? HEADLESS_LABELS : SECTION_LABELS;
  const out = {} as PlanSections;
  for (const key of README_SECTION_KEYS) {
    const raw = record[key];
    const label = labels[key];
    if (!Array.isArray(raw)) throw new Error(`invalid plan: 缺少 ${key}（${label}）`);
    const items = raw.map((one, at) => {
      if (typeof one !== 'string' || one.trim() === '') {
        throw new Error(`invalid plan: ${key}[${at}] 是空字符串；删除该项或写入一句`);
      }
      return one.trim();
    });
    if (items.length === 0) throw new Error(`invalid plan: ${key} 至少要写一条（${label}）`);
    out[key] = items;
  }
  return out;
}

function validatedChanges(sections: PlanSections): void {
  let changed = 0;
  for (const key of README_SECTION_KEYS) {
    const items = sections[key];
    if (items.length === 1 && items[0] === UNCHANGED) continue;
    if (items.includes(UNCHANGED)) {
      throw new Error(`invalid plan: ${key} 这一段没变就只写「${UNCHANGED}」一条，不要和其它条目混在一起`);
    }
    for (const item of items) {
      const tag = CHANGE_TAGS.find((one) => item.startsWith(`${one}：`));
      if (tag === undefined) {
        throw new Error(
          `invalid plan: ${key} 的「${item}」要以「新增：」「删除：」「修改：」开头；同一段没变的部分不写，整段没变就只写「${UNCHANGED}」`,
        );
      }
      if (item.slice(tag.length + 1).trim() === '') {
        throw new Error(`invalid plan: ${key} 的「${tag}：」后面没写改了什么`);
      }
      changed += 1;
    }
  }
  if (changed === 0) throw new Error(`invalid plan: 四段全是「${UNCHANGED}」，这次没有任何改动`);
}

function validatedApproval(value: unknown): PlanApproval | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('invalid plan: 写工具需要审批四格：修改项、修改后、目标位置、影响范围');
  }
  const record = value as Record<string, unknown>;
  const fields = ['object', 'change', 'target', 'impact'] as const;
  const missing = fields.filter((key) => asText(record[key]) === '');
  if (missing.length > 0) {
    throw new Error(`invalid plan: 审批四格缺少 ${missing.join(' / ')}；补齐修改项、修改后、目标位置、影响范围`);
  }
  return {
    object: asText(record['object']),
    change: asText(record['change']),
    target: asText(record['target']),
    impact: asText(record['impact']),
  };
}

const APPROVAL_WORD = /审批|批准/gu;
const NEGATION_BEFORE = /(?:不需要|不需|无需|不用|不必|免于|免除|不要|跳过|免|不|没|无)(?:用户|再次|二次|人工|额外|单独|再)?$/u;
const PRECONDITION_AFTER = /^(?:就|则|时|前|后|不得|不许|不能|不可)/u;

function approvalMentioned(item: string): boolean {
  for (const match of item.matchAll(APPROVAL_WORD)) {
    const at = match.index ?? 0;
    const before = item.slice(Math.max(0, at - 8), at);
    const after = item.slice(at + match[0].length, at + match[0].length + 2);
    if (NEGATION_BEFORE.test(before) && !PRECONDITION_AFTER.test(after)) continue;
    return true;
  }
  return false;
}

function mentionsApprovalOf(sections: PlanSections): boolean {
  return Object.values(sections).some((items) => items.some(approvalMentioned));
}

function validatedPresentation(
  destination: Destination,
  sections: PlanSections,
  shots: readonly ReadmeShot[],
  approval: PlanApproval | undefined,
): void {
  const hasVisual = shots.some((shot) => shot.kind !== 'approval');
  if (!hasVisual && destination === 'board') throw new Error('invalid plan: 给一张卡片图，图里用真实文案');
  if (!hasVisual && destination === 'tweak') throw new Error('invalid plan: 给一张改之后的图，图里用真实文案');
  const approvalShots = shots.filter((shot) => shot.kind === 'approval');
  const mentionsApproval = mentionsApprovalOf(sections);
  if (!mentionsApproval && (approval !== undefined || approvalShots.length > 0)) {
    throw new Error('invalid plan: 四段没写需要审批的写工具；删掉审批图与审批四格，或在 agent 段写清写操作');
  }
  if (!mentionsApproval) return;
  if (approval === undefined) {
    throw new Error('invalid plan: 有写工具时要补齐审批四格：修改项、修改后、目标位置、影响范围');
  }
  if (approvalShots.length === 0) {
    throw new Error('invalid plan: 有写工具时要给一张 kind: "approval" 的审批屏');
  }
  if (approvalShots.some((shot) => !/审批|approval/iu.test(shot.caption))) {
    throw new Error('invalid plan: 审批图的图注要写清「审批屏」，不要与卡片图混用');
  }
}

export function hasPlanContent(record: Readonly<Record<string, unknown>>): boolean {
  return ['shots', 'see', 'do', 'agent', 'data'].some((key) => Array.isArray(record[key])) || record['approval'] !== undefined;
}

export const PLAN_DEAD_FIELDS = ['cells', 'steps', 'minutes'] as const;

const DESTINATIONS: readonly Destination[] = ['board', 'headless', 'tweak'];

export function planArgsProblemOf(record: Record<string, unknown>): string | null {
  for (const key of PLAN_DEAD_FIELDS) {
    if (record[key] !== undefined) {
      return `invalid plan: ${key} 没有消费者；删掉这个字段，需要表达时写进方案正文或图注`;
    }
  }
  const destination = asText(record['destination']) as Destination;
  if (!DESTINATIONS.includes(destination)) return `去向只能是：${DESTINATIONS.join(' / ')}`;
  if (asText(record['summary']) === '') return 'summary 不能为空：用用户的原话复述一遍';
  if (hasPlanContent(record)) return planProblemOf(record, destination);
  return null;
}

export function planDraftOf(record: Record<string, unknown>, destination: Destination): PlanDraft {
  const sections = validatedSections(record, destination);
  const shots = asShots(record['shots']);
  const approval = validatedApproval(record['approval']);
  if (destination === 'tweak') validatedChanges(sections);
  validatedPresentation(destination, sections, shots, approval);
  return { sections, shots, approval };
}

export function planProblemOf(record: Record<string, unknown>, destination: Destination): string | null {
  try {
    planDraftOf(record, destination);
    return null;
  } catch (error) {
    return problemOf(error);
  }
}

function problemOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
