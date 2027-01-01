import type { DshHostContext, DshSystemPrompt } from '@dsh-workbench/shared/host-internal/dsh';
import type { ToolScopeContext } from '@dsh-workbench/shared/host-internal/unit';
import { toolScopeContextOf } from '../tool/tool-scope';
import { hostLogOf } from '@dsh-workbench/shared/host-internal/text';

export interface PromptSectionOptions {
  readonly name: string;
  readonly order: number;
  readonly text: string;
  readonly isChild: (sessionId: string) => boolean;
  readonly visible?: ((scope: ToolScopeContext | null) => boolean) | undefined;
  readonly absent: string;
  readonly failed: string;
}

export function registerPromptText(
  ctx: DshHostContext,
  isChild: (sessionId: string) => boolean,
  name: string,
  order: number,
  text: string,
  absent: string,
  failed: string,
  visible?: ((scope: ToolScopeContext | null) => boolean) | undefined,
): () => void {
  return registerPromptSection(ctx, { name, order, text, isChild, visible, absent, failed });
}

export function registerPromptSection(ctx: DshHostContext, options: PromptSectionOptions): () => void {
  const systemPrompt = ctx.get('systemPrompt') as DshSystemPrompt | undefined;
  if (systemPrompt?.section === undefined) {
    hostLogOf(ctx).info(`${options.absent}`);
    return () => {};
  }
  const visible = options.visible ?? (() => true);
  try {
    return systemPrompt.section({
      name: options.name,
      order: options.order,
      text: (context) => {
        const scope = toolScopeContextOf((context as { readonly agent?: unknown }).agent);
        if (!visible(scope)) return '';
        const session = scope?.session ?? null;
        return session !== null && options.isChild(session) ? '' : options.text;
      },
    });
  } catch (error) {
    hostLogOf(ctx).warn(`${options.failed}：${String(error)}`);
    return () => {};
  }
}