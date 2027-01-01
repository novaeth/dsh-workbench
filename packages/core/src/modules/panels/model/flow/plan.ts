import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { text as asText } from '@dsh-workbench/shared/host-internal/guards';
import type { DshHostContext, DshToolRunContext } from '@dsh-workbench/shared/host-internal/dsh';
import type { ReadmeDraft, ReadmeShot } from '@dsh-workbench/shared/host-internal/plugin';
import type { FlowNodeStep } from '@dsh-workbench/shared/host-internal/flow';
import type { ApprovalCall, ApprovalVerdict, Parsed } from '@dsh-workbench/shared/host-internal/unit';
import { APPROVAL_HEADLINE_TITLE_LIMIT } from '@dsh-workbench/shared/contract/approval';
import { PLAN_APPROVAL_FIELDS, planApprovalMissingOf, planApprovalOf } from '@dsh-workbench/shared/host-internal/flow';
import { README_SECTION_KEYS, readmeShotKindProblem } from '@dsh-workbench/shared/host-internal/plugin';
import { ok, refuse, sessionIdOf } from '@dsh-workbench/shared/host-internal/unit';
import { DIY_PLAN_TOOL, DIY_STEP_TOOL } from '../../unit';
import { plainJson } from '../tools/tool-output';
import { recordOf } from '@dsh-workbench/shared/host-internal/guards';
import { argsOf, askOf, pair } from '../approval/approval';
import type { PanelsToolDescriptor, PlanFlowInputOf, PlanFlowStepOf } from '../tools/tool-descriptor';
import {
  nextStepTextOf,
  PLAN_DRAFT_PROPERTIES,
  planBaselineOf,
  positionOf,
  stepSpecOf,
  titleOf,
  type PlanApproval,
} from './definitions';
import { readmeLabelsOf, readmeSectionOf } from './readme-sections';
import { PROGRESS_OUTPUT, packNoteOf } from './step-tool';
import { stepGuidanceOf } from './step-guidance';
import type { DiyFlowRuns } from './runs';

export type { PlanApproval, PlanBaseline } from './definitions';
export type { PlanFlowInputOf, PlanFlowStep, PlanFlowStepOf } from '../tools/tool-descriptor';

export type Destination = 'board' | 'headless' | 'tweak';

export type PlanSections = Record<PlanSectionKey, string[]>;

export interface PlanDraft {
  readonly sections: PlanSections;
  readonly shots: readonly ReadmeShot[];
  readonly approval: PlanApproval | undefined;
}

export interface PlanStepRef {
  readonly id: string;
  readonly title?: string | undefined;
}

interface PlanCallContext {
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

export interface PlanCallFlow {
  readonly stepOf: PlanFlowStepOf;
  readonly inputOf: (session: string) => Readonly<Record<string, unknown>> | null;
}

export interface PlanCallRequest {
  readonly session: string;
  readonly record: Readonly<Record<string, unknown>>;
  readonly flow: PlanCallFlow;
}

export interface PlanCallOutcome {
  readonly call: PlanCall;
  readonly draft: PlanDraft | undefined;
  readonly apply: (runs: DiyFlowRuns) => Promise<PlanResult>;
}

export interface PlanInput extends ReadmeDraft {
  readonly destination: Destination;
  readonly restart?: boolean | undefined;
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

const CHANGE_TAGS = ['新增', '删除', '修改'] as const;
const UNCHANGED = '没变';

type PlanSectionKey = (typeof README_SECTION_KEYS)[number];

const PLAN_CONTENT_FIELDS = ['shots', 'see', 'do', 'agent', 'data', 'approval'] as const;
const PLAN_DEAD_FIELDS = ['cells', 'steps', 'minutes'] as const;
const DESTINATIONS: readonly Destination[] = ['board', 'headless', 'tweak'];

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
  const labels = readmeLabelsOf(destination);
  const out = {} as PlanSections;
  for (const key of README_SECTION_KEYS) {
    const label = labels[key];
    const parsed = readmeSectionOf(record[key]);
    if (!parsed.ok) {
      if (parsed.kind === 'missing') throw new Error(`invalid plan: 缺少 ${key}（${label}）`);
      if (parsed.kind === 'empty') throw new Error(`invalid plan: ${key} 至少要写一条（${label}）`);
      throw new Error(`invalid plan: ${key}[${parsed.at}] 是空字符串；删除该项或写入一句`);
    }
    out[key] = [...parsed.items];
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

const APPROVAL_FIELD_NAMES = PLAN_APPROVAL_FIELDS.map((field) => field.description.replace(/。$/u, '')).join('、');

function validatedApproval(value: unknown): PlanApproval | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`invalid plan: 写工具需要审批四格：${APPROVAL_FIELD_NAMES}`);
  }
  const approval = planApprovalOf(value);
  if (approval !== null) return approval;
  const missing = planApprovalMissingOf(value);
  throw new Error(`invalid plan: 审批四格缺少 ${missing.join(' / ')}；补齐${APPROVAL_FIELD_NAMES}`);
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
  return messageOf(error);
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
    const guidance = stepGuidanceOf(step.id);
    const how =
      guidance?.action === 'record-prepare'
        ? step.id === 'supplement'
          ? `这一步等上一段结束后调 ${guidance.tool} 开始下一段，用户操作后再调 ${guidance.followUpTool ?? ''}`
          : `这一步先调 ${guidance.tool} 开始录制，用户操作后再调 ${guidance.followUpTool ?? ''}`
        : guidance?.action === 'record-stop'
          ? `这一步用 ${guidance.tool} 结束整场`
          : (stepSpecOf(step.id)?.wrongToolHint ?? `这一步用 ${DIY_STEP_TOOL} 提交`);
    return `现在停在「${step.title ?? step.id}」；${how}。方案四段与界面预览只在方案那一步提交。`;
  }
  return undefined;
}

const PLAN_HEADLINE_PREFIX = '批准方案：';

function planAskVerdict(summary: string): ApprovalVerdict {
  const room = APPROVAL_HEADLINE_TITLE_LIMIT - [...PLAN_HEADLINE_PREFIX].length;
  const chars = [...summary];
  const short = chars.length > room ? `${chars.slice(0, room - 1).join('')}…` : summary;
  const title = pair(`${PLAN_HEADLINE_PREFIX}${short}`, `Approve plan: ${short}`);
  return askOf('diy plan: create or change a module once the user approves the plan', title, title);
}

export function confirmVerdictFor(
  call: ApprovalCall,
  flowStepOf?: PlanFlowStepOf,
  flowInputOf?: PlanFlowInputOf,
): ApprovalVerdict | undefined {
  if (call.name !== DIY_PLAN_TOOL) return undefined;
  const raw = argsOf(call);
  const decided = planCallOf({
    session: call.session ?? '',
    record: raw,
    flow: {
      stepOf: (session) => (call.session === undefined || flowStepOf === undefined ? null : flowStepOf(session)),
      inputOf: (session) =>
        call.session === undefined || flowInputOf === undefined ? null : flowInputOf(session),
    },
  });
  if (decided.call.kind === 'deny') return { kind: 'deny', reason: decided.call.reason };
  if (decided.call.kind === 'start') return { kind: 'allow' };
  return planAskVerdict(asText(raw['summary']));
}

export function planCallOf(request: PlanCallRequest): PlanCallOutcome {
  const { session, record, flow } = request;
  const flowStep = flow.stepOf(session);
  const flowInput = flowStep === null ? null : flow.inputOf(session);
  const raw = { ...record };
  const destination = asText(raw['destination']) as Destination;
  const summary = asText(raw['summary']);
  const restart = raw['restart'] === true;
  const call = decidePlanCall({ record: raw, flowStep, flowInput, restart, destination });
  const draft = call.kind === 'submit' ? planDraftOf(raw, destination) : undefined;
  return {
    call,
    draft,
    apply: (runs) =>
      applyPlanCall(runs, session, { call, draft, flowStep, restart, destination, summary }),
  };
}

function decidePlanCall(context: PlanCallContext): PlanCall {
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

export async function planStep(
  runs: DiyFlowRuns,
  session: string,
  input: PlanInput,
): Promise<PlanResult> {
  return planCallOf({ session, record: { ...input }, flow: runs }).apply(runs);
}

async function applyPlanCall(
  runs: DiyFlowRuns,
  session: string,
  context: {
    readonly call: PlanCall;
    readonly draft: PlanDraft | undefined;
    readonly flowStep: PlanStepRef | null;
    readonly restart: boolean;
    readonly destination: Destination;
    readonly summary: string;
  },
): Promise<PlanResult> {
  if (context.call.kind === 'deny') return refusedOf(context.destination, context.call.reason);
  let restarted = false;
  if (context.flowStep !== null) {
    if (context.restart) {
      runs.stop(session);
      restarted = true;
    } else if (context.flowStep.id === 'plan') {
      return advancePlan(runs, session, context.draft, context.destination);
    }
  }
  runs.start(session, { destination: context.destination, summary: context.summary });
  const first = runs.stepOf(session);
  const result =
    first?.id === 'plan' && context.call.kind === 'submit'
      ? await advancePlan(runs, session, context.draft, context.destination)
      : advanced(first, context.destination);
  if (!result.ok) runs.stop(session);
  return restarted
    ? { ...result, restarted: true, text: `这次会从头来，进度已重置。${result.text}` }
    : result;
}

async function advancePlan(
  runs: DiyFlowRuns,
  session: string,
  draft: PlanDraft | undefined,
  destination: Destination,
): Promise<PlanResult> {
  if (draft === undefined) return refusedOf(destination, '方案未提交');
  const planned = await runs.advance(session, planValueOf(draft));
  if (!planned.ok) return refusedOf(destination, planned.problem ?? '方案未提交');
  return advanced(planned.step, destination);
}

function planValueOf(draft: PlanDraft): Record<string, unknown> {
  const value: Record<string, unknown> = { baseline: true };
  if (draft.shots.length > 0) value['shots'] = draft.shots;
  value['see'] = draft.sections.see;
  value['do'] = draft.sections.do;
  value['agent'] = draft.sections.agent;
  value['data'] = draft.sections.data;
  if (draft.approval !== undefined) value['approval'] = draft.approval;
  return value;
}

function refusedOf(destination: Destination, problem: string): PlanResult {
  const { total } = positionOf(null, destination);
  return { ok: false, step: null, index: 0, total, remaining: 0, done: false, text: problem };
}

function advanced(step: FlowNodeStep | null, destination: Destination): PlanResult {
  const position = positionOf(step?.id ?? null, destination);
  if (step === null) {
    return { ok: true, step: null, index: 0, total: position.total, remaining: 0, done: true, text: '流程已完成。' };
  }
  const next = nextStepTextOf(step.id, destination);
  return {
    ok: true,
    step: step.id,
    index: position.index,
    total: position.total,
    remaining: position.remaining,
    done: false,
    text: `停在第 ${position.index}/${position.total} 步（${titleOf(step.id, destination)}）。下一步：${next}。`,
  };
}

function planParse(raw: unknown): Parsed<unknown> {
  const problem = planArgsProblemOf(recordOf(raw));
  return problem === null ? ok(raw) : refuse(problem);
}

export interface PlanToolRuntime {
  readonly ctx: DshHostContext;
  readonly runs: DiyFlowRuns;
}

export const planToolDescriptors: readonly PanelsToolDescriptor<PlanToolRuntime>[] = [
  {
    name: DIY_PLAN_TOOL,
    writes: true,
    description:
      '创建或修改模块：先交去向与复述，方案步再交四段与界面预览；之后每步用 workbench_diy_step。' +
      '看板与改模块至少一张非审批图；有写工具时补 approval 四格与 kind: "approval" 审批图。' +
      '无看板四段写输出 / 触发 / 批准 / 数据。改模块只写变化：每条以「新增：」「删除：」「修改：」开头；同一段没变的部分不写，整段没变就写「没变」。' +
      '去向不可改；summary 变化先拒绝，确认从头开始后用 restart: true 重开。',
    parameters: {
      type: 'object',
      properties: {
        destination: {
          type: 'string',
          enum: [...DESTINATIONS],
          description: 'board = 建看板模块；headless = 无看板模块；tweak = 改已有模块。',
        },
        summary: {
          type: 'string',
          description: '一句话复述用户要什么，尽量用原话；改模块写这次改了什么。',
        },
        restart: {
          type: 'boolean',
          description: '确认从头再来后重调，进度会清除。',
        },
        ...PLAN_DRAFT_PROPERTIES,
      },
      required: ['destination', 'summary'],
      additionalProperties: false,
    },
    output: PROGRESS_OUTPUT,
    parse: planParse,
    approval(call, deps) {
      return confirmVerdictFor(call, deps.planStepOf, deps.planInputOf);
    },
    async execute(raw: unknown, exec: DshToolRunContext, runtime: PlanToolRuntime) {
      const { ctx, runs } = runtime;
      const session = sessionIdOf(exec);
      if (session === null) throw new Error('当前会话没有 id，无法推进流程');
      const record = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
      const outcome = planCallOf({ session, record, flow: runs });
      if (outcome.call.kind === 'deny') throw new Error(outcome.call.reason);
      const result = await outcome.apply(runs);
      if (!result.ok) throw new Error(result.text);
      const packNote = packNoteOf(ctx, exec, result.step);
      const currentSummary = asText(runs.inputOf(session)['summary']);
      const baseline = planBaselineOf(runs.valuesOf(session), currentSummary);
      return plainJson({
        ...result,
        baseline: baseline ?? { available: false },
        text: `${result.text}${packNote === '' ? '' : ` ${packNote}`}`,
        step: result.step ?? '',
      });
    },
  },
];
