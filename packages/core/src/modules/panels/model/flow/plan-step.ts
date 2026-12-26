import type { FlowNodeStep, ReadmeDraft, ReadmeShot } from '@dsh-workbench/shared/host';
import { README_SECTION_KEYS } from '@dsh-workbench/shared/host';
import { nextStepTextOf } from './next-step';
import { positionOf, titleOf } from './position';
import { hasPlanContent, planCallOf } from './plan-call';
import type { Destination, PlanApproval } from './plan-types';
import type { DiyFlowRuns } from './runs';

export type { Destination, PlanApproval } from './plan-types';

export interface PlanInput extends ReadmeDraft {
  readonly destination: Destination;
  readonly restart?: boolean | undefined;
  readonly approval?: PlanApproval | undefined;
}

export interface PlanBaseline {
  readonly available: true;
  readonly summary: string;
  readonly shots: readonly ReadmeShot[];
  readonly see: readonly string[];
  readonly do: readonly string[];
  readonly agent: readonly string[];
  readonly data: readonly string[];
  readonly approval?: PlanApproval | undefined;
}

export interface PlanResult {
  readonly ok: boolean;
  readonly step: string | null;
  readonly index: number;
  readonly total: number;
  readonly remaining: number;
  readonly done: boolean;
  readonly restarted?: boolean | undefined;
  readonly text: string;
}

export async function planStep(
  runs: DiyFlowRuns,
  session: string,
  input: PlanInput,
): Promise<PlanResult> {
  const running = runs.stepOf(session);
  const at = running?.id ?? null;
  const restart = input.restart === true;
  const call = planCallOf({
    record: { ...input },
    flowStep: running,
    flowInput: running === null ? null : runs.inputOf(session),
    restart,
    destination: input.destination,
  });
  if (call.kind === 'deny') return refused(input, call.reason);
  let restarted = false;

  if (running !== null) {
    if (restart) {
      runs.stop(session);
      restarted = true;
    } else if (at === 'plan') {
      const planned = await runs.advance(session, planValue(input));
      if (!planned.ok) return refused(input, planned.problem ?? '方案未提交');
      return advanced(planned.step, input.destination);
    }
  }

  runs.start(session, { destination: input.destination, summary: input.summary });
  const first = runs.stepOf(session);
  const result =
    first?.id === 'plan' && hasPlanContent({ ...input })
      ? await submitNewPlan(runs, session, input)
      : advanced(first, input.destination);
  if (!result.ok) runs.stop(session);
  return restarted ? { ...result, restarted: true, text: `这次会从头来，进度已重置。${result.text}` } : result;
}

async function submitNewPlan(runs: DiyFlowRuns, session: string, input: PlanInput): Promise<PlanResult> {
  const planned = await runs.advance(session, planValue(input));
  if (!planned.ok) return refused(input, planned.problem ?? '方案未提交');
  return advanced(planned.step, input.destination);
}

function planValue(input: PlanInput): Record<string, unknown> {
  const value: Record<string, unknown> = { baseline: true };
  if (input.shots !== undefined) value['shots'] = input.shots;
  if (input.see !== undefined) value['see'] = input.see;
  if (input.do !== undefined) value['do'] = input.do;
  if (input.agent !== undefined) value['agent'] = input.agent;
  if (input.data !== undefined) value['data'] = input.data;
  if (input.approval !== undefined) value['approval'] = input.approval;
  return value;
}

function baselineItems(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  if (value.some((one) => typeof one !== 'string' || one.trim() === '')) return null;
  return value.map((one) => one.trim());
}

function baselineShots(value: unknown): ReadmeShot[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  if (
    value.some(
      (one) =>
        typeof one !== 'object' ||
        one === null ||
        typeof (one as { caption?: unknown }).caption !== 'string' ||
        typeof (one as { ascii?: unknown }).ascii !== 'string',
    )
  ) {
    return null;
  }
  return value as ReadmeShot[];
}

function baselineApproval(value: unknown): PlanApproval | null | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  if (['object', 'change', 'target', 'impact'].some((key) => typeof record[key] !== 'string' || record[key] === '')) {
    return null;
  }
  return value as PlanApproval;
}

export function planBaselineOf(
  values: Readonly<Record<string, unknown>>,
  summary: string,
): PlanBaseline | undefined {
  const plan = values['plan'];
  if (typeof plan !== 'object' || plan === null || (plan as Record<string, unknown>)['baseline'] !== true) {
    return undefined;
  }
  const record = plan as Record<string, unknown>;
  const sections: Record<string, string[]> = {};
  for (const key of README_SECTION_KEYS) {
    const items = baselineItems(record[key]);
    if (items === null) return undefined;
    sections[key] = items;
  }
  const shots = baselineShots(record['shots']);
  const approval = baselineApproval(record['approval']);
  if (shots === null || approval === null) return undefined;
  return {
    available: true,
    summary,
    shots,
    see: sections['see'] ?? [],
    do: sections['do'] ?? [],
    agent: sections['agent'] ?? [],
    data: sections['data'] ?? [],
    ...(approval === undefined ? {} : { approval }),
  };
}

function refused(input: PlanInput, problem: string): PlanResult {
  const position = positionOf(null, input.destination);
  return {
    ok: false,
    step: null,
    index: 0,
    total: position.total,
    remaining: 0,
    done: false,
    text: problem,
  };
}

function advanced(step: FlowNodeStep | null, destination: Destination): PlanResult {
  if (step === null) {
    const position = positionOf(null, destination);
    return {
      ok: true,
      step: null,
      index: 0,
      total: position.total,
      remaining: 0,
      done: true,
      text: '流程已完成。',
    };
  }
  const position = positionOf(step.id, destination);
  return {
    ok: true,
    step: step.id,
    index: position.index,
    total: position.total,
    remaining: position.remaining,
    done: false,
    text: `停在第 ${position.index}/${position.total} 步（${titleOf(step.id, destination)}）。下一步：${nextStepTextOf(
      step.id,
      destination,
    )}。`,
  };
}
