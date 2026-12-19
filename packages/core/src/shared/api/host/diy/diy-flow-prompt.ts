import type { DshHostContext, ToolScopeContext } from '@dsh-workbench/shared/host';
import { DIY_PRESET_ID } from '@/shared/api/diy';
import { registerPromptText } from '../prompt/prompt-section';

export const DIY_FLOW_SECTION = 'workbench:diy-flow';

export const DIY_FLOW_TEXT =
  'Workbench DIY: write/edit only in build/ledger steps; probe is read-only. ' +
  'New/changed module: call workbench_diy_plan first (destination=board/headless/tweak); ' +
  'create: destination+summary; tweak: changed paragraphs only. ' +
  'Plan step (「确认方案」/「补充方案」) uses workbench_diy_plan; other steps use workbench_diy_step; ' +
  'recording: workbench_diy_record_prepare starts, workbench_diy_record_read advances record/supplement, ' +
  'workbench_diy_step submits scan, workbench_diy_record_stop ends it; step returns done: true when complete. ' +
  'diy-probe/diy-build/diy-page open by step; diy-debug/diy-record manually; ' +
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