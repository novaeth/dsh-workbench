import type { DshHostContext, ToolScopeContext } from '@dsh-workbench/shared/host';
import { DIY_PRESET_ID } from '@/shared/api/diy';
import { registerPromptText } from '../prompt/prompt-section';

export const DIY_FLOW_SECTION = 'workbench:diy-flow';

export const DIY_FLOW_TEXT =
  'Workbench DIY session. Write/edit only in build and ledger steps; probe is read-only, never bypass with bash. ' +
  'To create or change a module, first call workbench_diy_plan (destination=board / headless / tweak; summary restates the request); ' +
  'create sends only destination + summary; tweak starts at plan with the full plan. ' +
  'The plan step (「确认方案」 / 「补充方案」) uses workbench_diy_plan; other steps use workbench_diy_step; done: true is the only completion signal. ' +
  'Packs diy-probe / diy-build / diy-page open by step, diy-debug / diy-record manually; ' +
  'if a tool is closed, follow the error\'s step; do not switch tools to retry. ' +
  'Skip for one-off tasks, unchanged existing modules, view-only requests, and troubleshooting.';

const DIY_FLOW_ORDER = 701;

const DIY_FLOW_VISIBLE = (scope: ToolScopeContext | null): boolean =>
  scope !== null && scope.preset === DIY_PRESET_ID;

export function registerDiyFlowPrompt(
  ctx: DshHostContext,
  isChild: (sessionId: string) => boolean,
): () => void {
  return registerPromptText(ctx, isChild, DIY_FLOW_SECTION, DIY_FLOW_ORDER, DIY_FLOW_TEXT, '这个 dsh 没有 systemPrompt 服务：DIY 流程入口不进系统提示词', '注册 DIY 流程提示词段失败', DIY_FLOW_VISIBLE);
}