import type {
  DshHostContext,
  DshToolRunContext,
  RouteTable,
} from '@dsh-workbench/shared/host';
import {
  README_SECTION_KEYS,
  README_SOURCE_FILE,
  readJsonObject,
  sessionIdOf,
  TOOLBOX_SERVICE,
} from '@dsh-workbench/shared/host';
import { join } from 'node:path';
import { DIY_FLOW_ROUTE } from '@dsh-workbench/shared/contract/protocol/panels';
import { presetOfSession } from '@/shared/api/host/prompt/preset-scope';
import { toolScopeContextOf } from '@/shared/api/host/tool/tool-scope';
import { panelsToolDefinitionOf, registerTools } from '../tools/tool-registry-guard';
import { flowPacksOf, stepGuidanceOf } from './step-guidance';
import { DIY_STEP_TOOL } from '../../unit';
import { modulesOf, plainJson, workspaceOf } from '../diy/diy-context';
import {
  flowFor,
  HEADLESS_LABELS,
  nextStepTextOf,
  planBaselineOf,
  positionOf,
  SECTION_LABELS,
  STEP_SPECS,
  stepSpecOf,
  titleOf,
  visibleStepsOf,
} from './definitions';
import type { PlanBaseline } from './definitions';
import type { DiyFlowRuns } from './runs';
import { textOutput } from '../tools/tool-output';
import type { PanelsToolDescriptor } from '../tools/tool-descriptor';

interface PackPort {
  packsOf(session: string | null, preset: string | null): ReadonlySet<string>;
}

export const PROGRESS_OUTPUT = textOutput({
  step: { type: 'string' },
  index: { type: 'number' },
  total: { type: 'number' },
  remaining: { type: 'number' },
  done: { type: 'boolean' },
  restarted: { type: 'boolean' },
  baseline: { type: 'object', additionalProperties: true },
});

export function packNoteOf(ctx: DshHostContext, exec: DshToolRunContext, step: string | null): string {
  if (step === null) return '';
  const session = sessionIdOf(exec);
  if (session === null) return '';
  const context = toolScopeContextOf(exec.agent, (handle) => presetOfSession(ctx, handle));
  if (context === null) return '';
  const port = ctx.get(TOOLBOX_SERVICE) as PackPort | undefined;
  if (port === undefined) return '';
  const open = port.packsOf(session, context.preset);
  const missing = flowPacksOf(step).filter((pack) => !open.has(pack));
  if (missing.length === 0) return '';
  return `这一步需要工具包 ${missing.join(' / ')}，当前未开启。先调用 workbench_toolbox_open（targets: ${JSON.stringify(missing)}），再继续。`;
}

export interface FlowStepView {
  readonly id: string;
  readonly title: string;
}

export function flowSteps(
  input: Readonly<Record<string, unknown>> = {},
  values: Readonly<Record<string, unknown>> = {},
): readonly FlowStepView[] {
  const destination = typeof input['destination'] === 'string' ? input['destination'] : null;
  return visibleStepsOf(flowFor(destination), destination, values);
}

export function diyFlowRoutes(runs: DiyFlowRuns): RouteTable {
  return {
    [DIY_FLOW_ROUTE]: (params) => {
      const session = params.get('session');
      const step = session === null ? null : runs.stepOf(session);
      const steps = flowSteps(session === null ? {} : runs.inputOf(session), session === null ? {} : runs.valuesOf(session));
      const current = step === null ? null : (steps.find((one) => one.id === step.id) ?? null);
      const destination = session === null ? null : runs.inputOf(session)['destination'];
      const kind = destination === 'write-record' ? 'record' : 'flow';
      return { ok: true, kind, steps, current };
    },
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function stepToolProperties(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const spec of Object.values(STEP_SPECS)) {
    for (const field of spec.fields) {
      const property = spec.properties[field];
      if (property !== undefined && out[field] === undefined) out[field] = property;
    }
  }
  return out;
}

function destinationOf(input: Readonly<Record<string, unknown>>): string | null {
  const destination = input['destination'];
  return typeof destination === 'string' ? destination : null;
}

export type DiyModuleDirectoryOf = (unit: string, exec: DshToolRunContext) => Promise<string | null>;

function normalizedText(value: unknown): string | null {
  if (typeof value === 'string') return value.replace(/\s+/gu, ' ').trim();
  if (typeof value !== 'object' || value === null) return null;
  const text = (value as { text?: unknown }).text;
  return typeof text === 'string' ? text.replace(/\s+/gu, ' ').trim() : null;
}

function readmeItems(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const items = value.map(normalizedText);
  if (items.some((one) => one === null || one === '')) return null;
  return (items as string[]).sort();
}

function firstDifference(expected: readonly string[], actual: readonly string[]): string | null {
  const remaining = [...actual];
  for (const item of expected) {
    const at = remaining.indexOf(item);
    if (at === -1) return `缺少「${item}」`;
    remaining.splice(at, 1);
  }
  return remaining.length === 0 ? null : `多出「${remaining[0] ?? ''}」`;
}

function unitOf(values: Readonly<Record<string, unknown>>): string {
  for (const step of ['build', 'install']) {
    const value = values[step];
    if (typeof value !== 'object' || value === null) continue;
    const unit = (value as { unit?: unknown }).unit;
    if (typeof unit === 'string' && unit.trim() !== '') return unit.trim();
  }
  return '';
}

function readReadme(dir: string): Readonly<Record<string, unknown>> | null {
  return readJsonObject(join(dir, README_SOURCE_FILE)) ?? null;
}

async function checkLedgerBaseline(
  ctx: DshHostContext,
  runs: DiyFlowRuns,
  session: string,
  exec: DshToolRunContext,
  baseline: PlanBaseline | undefined,
  moduleDirectoryOf: DiyModuleDirectoryOf | undefined,
): Promise<string> {
  if (baseline === undefined) return '本次没有方案基线可比对。';
  const unit = unitOf(runs.valuesOf(session));
  if (unit === '') throw new Error('找不到本次的模块标识，无法比对已批准的方案；先补齐创建步骤的模块标识。');
  const dir =
    moduleDirectoryOf !== undefined
      ? await moduleDirectoryOf(unit, exec)
      : await (async () => {
          const { root } = await workspaceOf(ctx, exec);
          return modulesOf(ctx, root).modules.find((one) => one.unit === unit)?.dir ?? null;
        })();
  if (dir === null) {
    throw new Error(`当前工作区没有模块「${unit}」，无法比对已批准的方案；先确认模块标识，再提交设计记录。`);
  }
  const readme = readReadme(dir);
  if (readme === null) {
    throw new Error(`读不到模块「${unit}」的 ${README_SOURCE_FILE}；先补齐模块说明，再提交设计记录。`);
  }
  const destination = destinationOf(runs.inputOf(session));
  const labels = destination === 'headless' ? HEADLESS_LABELS : SECTION_LABELS;
  if (destination === 'tweak') {
    for (const key of README_SECTION_KEYS) {
      const actual = readmeItems(readme[key]);
      if (actual === null || actual.length === 0) {
        throw new Error(`模块说明的「${labels[key]}」读不到或为空；先补齐这一段，再提交设计记录。`);
      }
    }
    return '改模块按变化验收：方案是变更条目，模块说明不要求逐字一致。';
  }
  for (const key of README_SECTION_KEYS) {
    const actual = readmeItems(readme[key]);
    if (actual === null) throw new Error(`模块说明的「${labels[key]}」读不到；先补齐这一段，再提交设计记录。`);
    const expected = baseline[key].map(normalizedText);
    if (expected.some((one) => one === null)) return '本次没有方案基线可比对。';
    const difference = firstDifference((expected as string[]).sort(), actual);
    if (difference !== null) {
      throw new Error(
        `方案与模块说明不一致：「${labels[key]}」${difference}。` +
          '把模块说明改成与已批准的方案一致；或先终止流程，带新的 summary 重新走方案审批。',
      );
    }
  }
  return '';
}

export interface StepToolRuntime {
  readonly ctx: DshHostContext;
  readonly runs: DiyFlowRuns;
  readonly moduleDirectoryOf?: DiyModuleDirectoryOf | undefined;
}

export const stepToolDescriptors: readonly PanelsToolDescriptor<StepToolRuntime>[] = [
  {
    name: DIY_STEP_TOOL,
    writes: false,
    description:
      'DIY 流程前进一步：提交本步后流程才继续。' +
      '要交哪些字段见当前步骤返回；不在流程中时不要调用。',
    parameters: {
      type: 'object',
      properties: {
        ...stepToolProperties(),
        cancel: {
          type: 'boolean',
          description: '终止流程时给 true（用户改变主意、无法完成或本不该做成模块）。',
        },
        reason: { type: 'string', description: '终止原因，一句话，给用户看。' },
      },
      additionalProperties: false,
    },
    output: PROGRESS_OUTPUT,
    approval() {
      return { kind: 'allow' };
    },
    async execute(raw: unknown, exec: DshToolRunContext, runtime: StepToolRuntime) {
      const { ctx, runs, moduleDirectoryOf } = runtime;
      const session = sessionIdOf(exec);
      if (session === null) throw new Error('当前会话没有 id，无法提交到流程');
      const running = runs.stepOf(session);
      if (running === null) throw new Error('当前会话没有运行中的流程；先用 workbench_diy_plan 创建');
      const record = asRecord(raw);
      if (record['cancel'] === true) {
        const reason = typeof record['reason'] === 'string' ? record['reason'].trim() : '';
        if (reason === '') throw new Error('终止流程必须给原因：用户会在卡片上看到这句话');
        runs.stop(session);
        return plainJson({ ok: true, step: '', index: 0, total: 0, remaining: 0, done: true, text: `已终止：${reason}` });
      }
      const spec = stepSpecOf(running.id);
      if (spec === undefined) {
        const title = titleOf(running.id, destinationOf(runs.inputOf(session)), runs.valuesOf(session));
        const guidance = stepGuidanceOf(running.id);
        const hint =
          guidance?.action === 'record-prepare'
            ? running.id === 'supplement'
              ? `上一段结束后再次调用 ${guidance.tool} 开始下一段（上一段仍在录制会被拒），用户操作后调用 ${guidance.followUpTool ?? ''} 读回新增行并推进。`
              : `让用户操作后调用 ${guidance.followUpTool ?? ''} 读取清单并推进；这一步不用 ${DIY_STEP_TOOL}，也不用 workbench_diy_plan。`
            : guidance?.action === 'record-stop'
              ? `读完详情后调用 ${guidance.tool} 结束录制，它会一并完成流程；这一步不用 ${DIY_STEP_TOOL}。`
              : guidance?.action === 'plan'
                ? `方案步用 ${guidance.tool} 提交四段与界面预览；这一步不用 ${DIY_STEP_TOOL}。`
                : `这一步不能用 ${DIY_STEP_TOOL} 提交。`;
        throw new Error(`当前停在「${title}」；${hint}`);
      }
      const fields = spec.fields;
      const missing = fields.filter((field) => record[field] === undefined);
      if (missing.length > 0) {
        throw new Error(
          `当前停在「${titleOf(running.id, destinationOf(runs.inputOf(session)), runs.valuesOf(session))}」，需要提交 ${fields.join(' / ')}；缺少 ${missing.join(' / ')}`,
        );
      }
      const value: Record<string, unknown> = {};
      for (const field of fields) value[field] = record[field];
      const input = runs.inputOf(session);
      const destination = destinationOf(input);
      const summary = typeof input['summary'] === 'string' ? input['summary'] : '';
      const baseline = planBaselineOf(runs.valuesOf(session), summary);
      const baselineNote =
        running.id === 'ledger'
          ? await checkLedgerBaseline(ctx, runs, session, exec, baseline, moduleDirectoryOf)
          : '';
      const advanced = await runs.advance(session, value);
      if (!advanced.ok) throw new Error(advanced.problem ?? '这一步未提交成功');
      const step = advanced.step;
      const packNote = packNoteOf(ctx, exec, step?.id ?? null);
      const values = runs.valuesOf(session);
      const at = positionOf(step?.id ?? null, destination, values);
      const text =
        step === null
          ? `流程已完成：共 ${at.total} 步，全部提交。`
          : `停在第 ${at.index}/${at.total} 步（${titleOf(step.id, destination, values)}）。下一步：${
              nextStepTextOf(step.id, destination)
            }。${packNote === '' ? '' : ` ${packNote}`}`;
      return plainJson({
        ok: true,
        step: step?.id ?? '',
        index: at.index,
        total: at.total,
        remaining: at.remaining,
        done: step === null,
        baseline: baseline ?? { available: false },
        text: `${text}${baselineNote === '' ? '' : baselineNote}`,
      });
    },
  },
];

export function registerDiyStepTool(
  ctx: DshHostContext,
  runs: DiyFlowRuns,
  moduleDirectoryOf?: DiyModuleDirectoryOf,
): Array<() => void> {
  return registerTools(ctx, '跳过 DIY 步骤工具注册', [
    panelsToolDefinitionOf(stepToolDescriptors[0] as PanelsToolDescriptor<StepToolRuntime>, {
      ctx,
      runs,
      ...(moduleDirectoryOf === undefined ? {} : { moduleDirectoryOf }),
    }),
  ]);
}
