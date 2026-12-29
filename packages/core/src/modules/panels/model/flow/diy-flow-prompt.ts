import type { DshHostContext, ToolScopeContext } from '@dsh-workbench/shared/host';
import { DIY_PRESET_ID } from '@/shared/api/diy';
import { registerPromptText } from '@/shared/api/host/prompt/prompt-section';
import { flowPacksOf, stepGuidanceOf } from './step-guidance';

export const DIY_FLOW_SECTION = 'workbench:diy-flow';

function toolOf(step: string): string {
  return stepGuidanceOf(step)?.tool ?? '';
}

function followUpOf(step: string): string {
  return stepGuidanceOf(step)?.followUpTool ?? '';
}

function packOf(step: string): string {
  return flowPacksOf(step).join('/');
}

const PLAN_TOOL = toolOf('plan');
const STEP_TOOL = toolOf('scan');
const RECORD_PREPARE_TOOL = toolOf('record');
const RECORD_READ_TOOL = followUpOf('record');
const RECORD_STOP_TOOL = toolOf('finish');
const PROBE_PACK = packOf('probe');
const BUILD_PACK = packOf('build');
const PAGE_PACK = packOf('verify');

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

