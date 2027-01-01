import { aiError, type AiPart } from '@dsh-workbench/shared/host-internal/ai';
import type { DshAttachmentStore, DshContentBlock } from '@dsh-workbench/shared/host-internal/base';

export async function contentBlocksOf(
  parts: readonly AiPart[],
  store: DshAttachmentStore | undefined,
  missingStoreText: string,
): Promise<DshContentBlock[]> {
  const blocks: DshContentBlock[] = [];
  for (const part of parts) {
    if (part.kind === 'text') {
      blocks.push({ type: 'text', text: part.text });
      continue;
    }
    if (store === undefined) throw aiError('unsupported-input', missingStoreText);
    const ref = await store.saveImage({
      data: part.data,
      mediaType: part.mediaType,
      ...(part.name === undefined ? {} : { name: part.name }),
    });
    blocks.push({ type: 'image', attachment: ref } as DshContentBlock);
  }
  return blocks;
}
