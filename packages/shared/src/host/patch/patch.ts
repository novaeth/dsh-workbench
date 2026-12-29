import { writeTextFile } from '../runtime/fs/fs-write.js';
import { patchBlocks, type PatchBlock } from './patch-blocks.js';

export { patchBlocks, type PatchBlock };


export function writePatchFile(path: string, text: string): void {
  writeTextFile(path, text, { mode: 'keep' });
}
