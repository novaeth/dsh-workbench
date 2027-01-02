import { mkdirSync } from 'node:fs';
import { artifactDir } from '@dsh-workbench/shared/host-internal/data';
import { workspaceKey } from '@dsh-workbench/shared/host-internal/runtime';

export function artifactsDirOf(root: string): string {
  return artifactDir(workspaceKey(root));
}

export function ensureDirOf(dir: string): void {
  mkdirSync(dir, { recursive: true });
}
