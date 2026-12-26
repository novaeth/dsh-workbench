import { planProblemOf } from './plan-draft';
import { stepSpecOf } from './step-spec';
import type { Destination } from './plan-types';

export type { Destination } from './plan-types';

export interface PlanStepRef {
  readonly id: string;
  readonly title?: string | undefined;
}

export interface PlanCallContext {
  readonly record: Readonly<Record<string, unknown>>;
  readonly flowStep: PlanStepRef | null;
  readonly flowInput: Readonly<Record<string, unknown>> | null;
  readonly restart: boolean;
  readonly destination: Destination;
}

export type PlanCall =
  | { readonly kind: 'start' }
  | { readonly kind: 'submit' }
  | { readonly kind: 'deny'; readonly reason: string };

const PLAN_CONTENT_FIELDS = ['shots', 'see', 'do', 'agent', 'data', 'approval'] as const;
const PLAN_DEAD_FIELDS = ['cells', 'steps', 'minutes'] as const;
const DESTINATIONS: readonly Destination[] = ['board', 'headless', 'tweak'];

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function hasPlanContent(record: Readonly<Record<string, unknown>>): boolean {
  return PLAN_CONTENT_FIELDS.some((key) => record[key] !== undefined);
}

export function planArgsProblemOf(record: Readonly<Record<string, unknown>>): string | null {
  for (const key of PLAN_DEAD_FIELDS) {
    if (record[key] !== undefined) {
      return `invalid plan: ${key} 没有消费者；删掉这个字段，需要表达时写进方案正文或图注`;
    }
  }
  const destination = asText(record['destination']) as Destination;
  if (!DESTINATIONS.includes(destination)) return `去向只能是：${DESTINATIONS.join(' / ')}`;
  if (asText(record['summary']) === '') return 'summary 不能为空：用用户的原话复述一遍';
  if (hasPlanContent(record)) return planProblemOf({ ...record }, destination);
  return null;
}

function planFlowProblemOf(
  input: Readonly<Record<string, unknown>> | null,
  destination: Destination,
  summary: string,
  restart: boolean,
): string | undefined {
  if (input === null) return undefined;
  if (input['destination'] !== destination) {
    return '当前流程的去向已锁定；先调用 workbench_diy_step（cancel: true）终止当前流程，再用新去向重开。';
  }
  if (input['summary'] !== summary && !restart) {
    return '需求复述变了；确认从头再来后带 restart: true 重调，届时当前进度会清除。';
  }
  return undefined;
}

function planStepMismatchText(step: PlanStepRef | null, destination: string): string | undefined {
  if (step === null) {
    return destination === 'tweak'
      ? undefined
      : '现在还没到「确认方案」：先只提交去向与一句话复述；数据来源探查（probe）提交完后，在「确认方案」那一步再提交四段与界面预览。';
  }
  if (step.id !== 'plan') {
    const how =
      step.id === 'record'
        ? '这一步先调 workbench_diy_record_prepare 开始录制，用户操作后再调 workbench_diy_record_read'
        : step.id === 'supplement'
          ? '这一步等上一段结束后调 workbench_diy_record_prepare 开始下一段，用户操作后再调 workbench_diy_record_read'
          : step.id === 'finish'
            ? '这一步用 workbench_diy_record_stop 结束整场'
            : stepSpecOf(step.id)?.wrongToolHint ?? '这一步用 workbench_diy_step 提交';
    return `现在停在「${step.title ?? step.id}」；${how}。方案四段与界面预览只在方案那一步提交。`;
  }
  return undefined;
}

export function planCallOf(context: PlanCallContext): PlanCall {
  const { record, flowStep, flowInput, restart, destination } = context;
  const raw = { ...record };
  const summary = asText(raw['summary']);
  const activeInput = flowStep === null ? null : flowInput;
  const locked = planFlowProblemOf(activeInput, destination, summary, restart);
  if (locked !== undefined) return { kind: 'deny', reason: locked };
  const argsProblem = planArgsProblemOf(raw);
  if (argsProblem !== null) return { kind: 'deny', reason: argsProblem };
  if (flowStep !== null && flowStep.id === 'plan') {
    const problem = planProblemOf(raw, destination);
    if (problem !== null) return { kind: 'deny', reason: problem };
    return { kind: 'submit' };
  }
  const hasContent = hasPlanContent(raw);
  if (flowStep === null) {
    if (!hasContent) return { kind: 'start' };
    const mismatch = planStepMismatchText(null, destination);
    return mismatch === undefined ? { kind: 'submit' } : { kind: 'deny', reason: mismatch };
  }
  if (!hasContent && restart) return { kind: 'start' };
  const mismatch = planStepMismatchText(flowStep, destination);
  if (mismatch !== undefined) return { kind: 'deny', reason: mismatch };
  return hasContent ? { kind: 'submit' } : { kind: 'start' };
}
