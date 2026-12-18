import type { DshHostContext, DshToolDefinition, DshToolRunContext } from '@dsh-workbench/shared/host';
import { sessionIdOf } from '@dsh-workbench/shared/host';
import { DIY_PLAN_TOOL } from '../../unit';
import { plainJson } from '../diy/diy-context';
import { toolRegistryOf } from '../tools/tool-registry-guard';
import { PLAN_DRAFT_PROPERTIES } from './definitions';
import { hasPlanContent, planDraftOf } from './plan-draft';
import { planBaselineOf, planStep, type Destination } from './plan-step';
import { PROGRESS_OUTPUT } from './progress-output';
import { packNoteOf } from './pack-note';
import type { DiyFlowRuns } from './runs';

const DESTINATIONS: readonly Destination[] = ['board', 'headless', 'tweak'];

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function checkFlowInput(
  runs: DiyFlowRuns,
  session: string,
  destination: Destination,
  summary: string,
  restart: boolean,
): void {
  if (runs.stepOf(session) === null) return;
  const input = runs.inputOf(session);
  if (input['destination'] !== destination) {
    throw new Error('当前流程的去向已锁定；先调用 workbench_diy_step（cancel: true）终止当前流程，再用新去向重开。');
  }
  if (input['summary'] !== summary && !restart) {
    throw new Error('需求复述变了；确认这次会从头来后，带 restart: true 重新调用。当前进度保持不变。');
  }
}

export function registerDiyPlanTool(ctx: DshHostContext, runs: DiyFlowRuns): Array<() => void> {
  const tools = toolRegistryOf(ctx, '跳过 DIY 计划工具注册');
  if (tools === undefined) return [];
  return [tools.register(planToolOf(ctx, runs))];
}

function planToolOf(ctx: DshHostContext, runs: DiyFlowRuns): DshToolDefinition {
  return {
    name: DIY_PLAN_TOOL,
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
          description: '复述变化时重开；旧进度全部清除。',
        },
        ...PLAN_DRAFT_PROPERTIES,
      },
      required: ['destination', 'summary'],
      additionalProperties: false,
    },
    output: PROGRESS_OUTPUT,
    async execute(raw: unknown, exec: DshToolRunContext) {
      const session = sessionIdOf(exec);
      if (session === null) throw new Error('当前会话没有 id，无法推进流程');
      const record = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
      const destination = asText(record['destination']) as Destination;
      const summary = asText(record['summary']);
      const restart = record['restart'] === true;
      checkFlowInput(runs, session, destination, summary, restart);
      const current = runs.stepOf(session);
      const willStartAtPlan = current === null && destination === 'tweak';
      const hasContent = hasPlanContent(record);
      const submittingPlan = current?.id === 'plan' || (willStartAtPlan && hasContent);
      if (!submittingPlan && hasContent) {
        throw new Error(
          current === null
            ? '现在还没到「确认方案」：先只提交去向与一句话复述；查看数据来源提交完后，在「确认方案」那一步再提交四段与界面预览。'
            : `现在停在「${current.title ?? current.id}」；这一步用 workbench_diy_step 提交，方案四段与界面预览只在方案那一步提交。`,
        );
      }
      const draft = submittingPlan ? planDraftOf(record, destination) : undefined;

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
  };
}
