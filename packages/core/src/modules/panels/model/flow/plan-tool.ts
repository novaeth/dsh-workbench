import type { DshHostContext, DshToolRunContext, Parsed } from '@dsh-workbench/shared/host';
import { ok, refuse } from '@dsh-workbench/shared/host';
import { sessionIdOf } from '@dsh-workbench/shared/host';
import { DIY_PLAN_TOOL } from '../../unit';
import { plainJson } from '../diy/diy-context';
import { panelsToolDefinitionOf, toolRegistryOf } from '../tools/tool-registry-guard';
import { PLAN_DRAFT_PROPERTIES } from './definitions';
import { planArgsProblemOf, planCallOf, type Destination } from './plan-call';
import { planDraftOf } from './plan-draft';
import { planBaselineOf, planStep } from './plan-step';
import { PROGRESS_OUTPUT } from './progress-output';
import { packNoteOf } from './pack-note';
import type { DiyFlowRuns } from './runs';
import { recordOf } from '../tools/tool-params';
import { confirmVerdictFor } from '../approval/approval-plan';
import type { PanelsToolDescriptor } from '../tools/tool-descriptor';

const DESTINATIONS: readonly Destination[] = ['board', 'headless', 'tweak'];

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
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
      const destination = asText(record['destination']) as Destination;
      const summary = asText(record['summary']);
      const restart = record['restart'] === true;
      const current = runs.stepOf(session);
      const call = planCallOf({
        record,
        flowStep: current,
        flowInput: current === null ? null : runs.inputOf(session),
        restart,
        destination,
      });
      if (call.kind === 'deny') throw new Error(call.reason);
      const draft = call.kind === 'submit' ? planDraftOf(record, destination) : undefined;

      const result = await planStep(runs, session, {
        destination,
        summary,
        restart,
        ...(draft === undefined || draft.shots.length === 0 ? {} : { shots: draft.shots }),
        ...(draft?.approval === undefined ? {} : { approval: draft.approval }),
        ...(draft === undefined
          ? {}
          : { see: draft.sections.see, do: draft.sections.do, agent: draft.sections.agent, data: draft.sections.data }),
      });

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

export function registerDiyPlanTool(ctx: DshHostContext, runs: DiyFlowRuns): Array<() => void> {
  const tools = toolRegistryOf(ctx, '跳过 DIY 计划工具注册');
  if (tools === undefined) return [];
  return [tools.register(panelsToolDefinitionOf(planToolDescriptors[0] as PanelsToolDescriptor<PlanToolRuntime>, { ctx, runs }))];
}
