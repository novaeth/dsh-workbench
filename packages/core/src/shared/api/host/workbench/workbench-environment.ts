import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import { hostSurface } from '@dsh-workbench/shared/host-internal/platform';
import { registerPromptSection } from '../prompt/prompt-section';

export const ENVIRONMENT_SECTION = 'workbench:environment';

export const ENVIRONMENT_ORDER = 702;

const ENVIRONMENT_PROMPT_BASE = {
  name: ENVIRONMENT_SECTION,
  order: ENVIRONMENT_ORDER,
  absent: '这个 dsh 没有 systemPrompt 服务：工作台运行环境不进系统提示词',
  failed: '注册工作台运行环境提示词段失败',
};

const DESKTOP_TEXT =
  'This workbench runs in DeepSeek Harness Desktop. Page debugging and the console-log family do not exist here; ' +
  'page tools only run with read=<url>, a site address. Recording, panels, and status are unchanged.';

const WEB_TEXT =
  'This workbench runs under dsh web. Page debugging and the console-log family are available after ' +
  'workbench_diy_debug_start is approved once; page tools without read=<url> refuse until then.';

export function environmentTextOf(deployment: 'desktop' | 'web'): string {
  return deployment === 'desktop' ? DESKTOP_TEXT : WEB_TEXT;
}

export function workbenchFocusBackOf(deployment: 'desktop' | 'web'): boolean {
  return deployment === 'desktop';
}

export function registerWorkbenchEnvironment(
  ctx: DshHostContext,
  isChild: (sessionId: string) => boolean,
): () => void {
  return registerPromptSection(ctx, {
    ...ENVIRONMENT_PROMPT_BASE,
    text: environmentTextOf(hostSurface().deployment),
    isChild,
  });
}
