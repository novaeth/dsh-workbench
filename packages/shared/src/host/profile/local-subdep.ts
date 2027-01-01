import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseDocument } from 'yaml';
import { writeTextFileAsync } from '../runtime/fs/fs-write.js';

export interface LocalSubdep {
  readonly parent: string;
  readonly child: string;
  readonly target: string;
}

export function localSubdepIn(output: string): LocalSubdep | undefined {
  const found = /Local dependency "([^"]+)" \((?:link:|file:)([^)]+)\) is not allowed in non-local package "([^"]+)"/u.exec(output);
  if (found === null) return undefined;
  return { child: found[1] ?? '', target: found[2] ?? '', parent: found[3] ?? '' };
}

export async function allowLocalSubdep(profileDir: string, dep: LocalSubdep): Promise<void> {
  const file = join(profileDir, 'pnpm-workspace.yaml');
  let text = 'packages:\n  - .\n';
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const doc = parseDocument(text);
  const target = dep.target.startsWith('/') ? dep.target : resolve(profileDir, dep.target);
  doc.setIn(['overrides', `${dep.parent}>${dep.child}`], `link:${target}`);
  await writeTextFileAsync(file, doc.toString());
}
