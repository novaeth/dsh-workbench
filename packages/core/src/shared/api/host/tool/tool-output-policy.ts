import type { DshContentBlock, DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import { text } from '@dsh-workbench/shared/host-internal/guards';
import { sessionIdOfAgent } from '@dsh-workbench/shared/host-internal/unit';
import {
  boundedPreview,
  exceedsBudget,
  textOfBlocks,
  type SpillRef,
} from '@/kernel/host/tool-output-budget';
import { hostLogOf } from '@dsh-workbench/shared/host-internal/text';

interface SpillStore {
  saveText(input: {
    owner: { sessionId: string };
    source: { kind: 'tool'; toolName: string; callId: string; label: string };
    suggestedName: string;
    content: string;
  }): Promise<SpillRef>;
}

interface ToolExecLike {
  readonly name?: unknown;
  readonly callId?: unknown;
  readonly agent?: unknown;
}

export async function boundToolOutput(
  ctx: DshHostContext,
  exec: ToolExecLike,
  content: readonly DshContentBlock[],
): Promise<DshContentBlock[] | undefined> {
  const output = textOfBlocks(content);
  if (output === undefined || !exceedsBudget(output)) return undefined;
  const name = text(exec.name);
  const store = ctx.get('spillStore') as SpillStore | undefined;
  const owner = sessionIdOfAgent(exec.agent) ?? '';
  if (store === undefined || owner === '') {
    hostLogOf(ctx).warn(`${name} 的输出超过预算但落不了盘，改成截断`);
    return boundedPreview(output, null);
  }
  try {
    const ref = await store.saveText({
      owner: { sessionId: owner },
      source: { kind: 'tool', toolName: name, callId: text(exec.callId), label: 'result' },
      suggestedName: `${name}.txt`,
      content: output,
    });
    return boundedPreview(output, ref);
  } catch (error) {
    hostLogOf(ctx).warn(`${name} 的输出落盘失败，改成截断：${String(error)}`);
    return boundedPreview(output, null);
  }
}
