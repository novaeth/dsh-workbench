import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import { TOOLBOX_LIST_TOOL } from '@dsh-workbench/shared/host-internal/plugin';
import { registerPromptText } from '../prompt/prompt-section';

export const PRIORITY_SECTION = 'workbench:tool-priority';

export const PRIORITY_TEXT =
  'Prefer workbench tools for anything the workbench can do; only use other tools when no workbench tool fits. ' +
  `When unsure which tool pack to open, call ${TOOLBOX_LIST_TOOL}.`;

const PRIORITY_ORDER = 700;

export function registerWorkbenchPriority(
  ctx: DshHostContext,
  isChild: (sessionId: string) => boolean,
): () => void {
  return registerPromptText(ctx, isChild, PRIORITY_SECTION, PRIORITY_ORDER, PRIORITY_TEXT, '这个 dsh 没有 systemPrompt 服务：工作台工具优先级不进系统提示词', '注册工作台优先级提示词段失败');
}