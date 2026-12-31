import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { basename } from 'node:path';
import { artifactDir } from '@dsh-workbench/shared/host-internal/data';

export function artifactsDirOf(root: string): string {
  const name = basename(root).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'workspace';
  const hash = createHash('sha1').update(root).digest('hex').slice(0, 8);
  return artifactDir(`${name}-${hash}`);
}

export function ensureDirOf(dir: string): void {
  mkdirSync(dir, { recursive: true });
}
