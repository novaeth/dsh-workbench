import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { ToolScopeContext } from '@dsh-workbench/shared/host-internal/unit';
import { DIY_PRESET_ID } from '@/shared/api/diy';
import { registerPromptText } from '@/shared/api/host/prompt/prompt-section';
import { flowPacksOf, stepGuidanceOf, type StepGuidance } from './step-guidance';

export const DIY_FLOW_SECTION = 'workbench:diy-flow';

function guidanceOf(step: string): StepGuidance {
  const guidance = stepGuidanceOf(step);
  if (guidance === undefined) throw new Error(`流程步骤没有指引：${step}`);
  return guidance;
}

function recordFollowUpTool(): string {
  const guidance = guidanceOf('record');
  if (guidance.action !== 'record-prepare') throw new Error('record 步骤不是录制准备');
  return guidance.followUpTool;
}

const PLAN_TOOL = guidanceOf('plan').tool;
const STEP_TOOL = guidanceOf('scan').tool;
const RECORD_PREPARE_TOOL = guidanceOf('record').tool;
const RECORD_READ_TOOL = recordFollowUpTool();
const RECORD_STOP_TOOL = guidanceOf('finish').tool;
const PROBE_PACK = flowPacksOf('probe').join('/');
const BUILD_PACK = flowPacksOf('build').join('/');
const PAGE_PACK = flowPacksOf('verify').join('/');

export const DIY_FLOW_TEXT =
  'Workbench DIY: write/edit only in build/ledger steps; probe is read-only. ' +
  `New/changed module: call ${PLAN_TOOL} first (destination=board/headless/tweak); ` +
  'create: destination+summary; tweak: changed paragraphs only. ' +
  `Plan step (「确认方案」/「补充方案」) uses ${PLAN_TOOL}; other steps use ${STEP_TOOL}; ` +
  `recording: ${RECORD_PREPARE_TOOL} starts, ${RECORD_READ_TOOL} advances record/supplement, ` +
  `${STEP_TOOL} submits scan, ${RECORD_STOP_TOOL} ends it; step returns done: true when complete. ` +
  `${PROBE_PACK}/${BUILD_PACK}/${PAGE_PACK} open by step; diy-debug/diy-record manually; ` +
  "if a tool is closed, follow the error's step. " +
  'Route one-off, unchanged modules, view-only, troubleshooting elsewhere.';

const DIY_FLOW_ORDER = 701;

const DIY_FLOW_VISIBLE = (scope: ToolScopeContext | null): boolean =>
  scope !== null && scope.preset === DIY_PRESET_ID;

export function registerDiyFlowPrompt(
  ctx: DshHostContext,
  isChild: (sessionId: string) => boolean,
): () => void {
  return registerPromptText(ctx, isChild, DIY_FLOW_SECTION, DIY_FLOW_ORDER, DIY_FLOW_TEXT, '这个 dsh 没有 systemPrompt 服务：DIY 流程入口不进系统提示词', '注册 DIY 流程提示词段失败', DIY_FLOW_VISIBLE);
}
