import { readPatchDocument, type PatchBlock, type SpannedBlock } from './patch-document.js';

export { nestedIdsOf, readPatchDocument, withBlockDisabled } from './patch-document.js';
export type {
  MergeResult,
  PatchBlock,
  PatchDocument,
  PatchDocumentRead,
  SpannedBlock,
} from './patch-document.js';

export function spannedBlocks(text: string): SpannedBlock[] {
  const read = readPatchDocument(text);
  if (!read.ok) throw new Error(read.reason);
  return [...read.document.blocks()];
}

export function patchBlocks(text: string): PatchBlock[] {
  return spannedBlocks(text).map(({ from: _from, to: _to, nestedIds: _nestedIds, ...block }) => block);
}
