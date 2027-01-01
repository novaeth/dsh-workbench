import { join } from 'node:path';
import { writeTextFile } from '../runtime/fs/fs-write.js';
import { patchBlocks, type PatchBlock } from './patch-blocks.js';

export { patchBlocks, type PatchBlock };


export function patchFilePathOf(profileDir: string): string {
  return join(profileDir, 'cordis.patch.yml');
}

export function writePatchFile(path: string, text: string): void {
  writeTextFile(path, text, { mode: 'keep' });
}
