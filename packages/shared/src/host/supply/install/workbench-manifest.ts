import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { removePath, writeJsonFile, writeTextFile } from '../../runtime/fs/fs-write.js';
import {
  generationPointerPath,
  generationPointerTarget,
  relinkTo,
  writeGenerationPointer,
} from '../release/generation-pointer.js';

export const LOCK_FILES = ['pnpm-lock.yaml', join('node_modules', '.pnpm', 'lock.yaml')];

export interface ReconcileSnapshot {
  readonly manifestPath: string;
  readonly manifestText: string | undefined;
  readonly locks: readonly { readonly file: string; readonly text: string }[];
  readonly pointer: string | undefined;
  readonly links: readonly { readonly path: string; readonly target: string | undefined }[];
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function readText(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

export function readLockText(file: string): string | undefined {
  return readText(file);
}

export function manifestDependencies(profileDir: string): Record<string, string> | undefined {
  const text = readText(join(profileDir, 'package.json'));
  if (text === undefined) return undefined;
  try {
    const parsed = JSON.parse(text) as { readonly dependencies?: unknown };
    const table = parsed.dependencies;
    if (typeof table !== 'object' || table === null || Array.isArray(table)) return undefined;
    const dependencies: Record<string, string> = {};
    for (const [pkg, spec] of Object.entries(table as Record<string, unknown>)) {
      if (typeof spec === 'string') dependencies[pkg] = spec;
    }
    return dependencies;
  } catch {
    return undefined;
  }
}

export function rewriteManifest(
  profileDir: string,
  specs: ReadonlyMap<string, string>,
  remove: readonly string[],
): readonly string[] {
  const dependencies = manifestDependencies(profileDir);
  if (dependencies === undefined) throw new Error('profile 的 package.json 读不出来');
  const changed: string[] = [];
  for (const [pkg, spec] of specs) {
    if (dependencies[pkg] === spec) continue;
    dependencies[pkg] = spec;
    changed.push(pkg);
  }
  for (const pkg of remove) {
    if (!Object.hasOwn(dependencies, pkg)) continue;
    delete dependencies[pkg];
    changed.push(pkg);
  }
  if (changed.length === 0) return [];
  const text = readText(join(profileDir, 'package.json'));
  if (text === undefined) throw new Error('profile 的 package.json 读不出来');
  const parsed = JSON.parse(text) as Record<string, unknown>;
  writeJsonFile(join(profileDir, 'package.json'), { ...parsed, dependencies });
  return changed;
}

export function snapshotOf(
  profileDir: string,
  packages: readonly string[],
  linkTargetOf: (link: string) => string | undefined,
): ReconcileSnapshot {
  const manifestPath = join(profileDir, 'package.json');
  const locks: { file: string; text: string }[] = [];
  for (const name of LOCK_FILES) {
    const file = join(profileDir, name);
    const text = readLockText(file);
    if (text !== undefined) locks.push({ file, text });
  }
  const pointer = generationPointerTarget(profileDir);
  return {
    manifestPath,
    manifestText: readText(manifestPath),
    locks,
    pointer: pointer === undefined ? undefined : resolve(pointer),
    links: packages.map((pkg) => {
      const path = join(profileDir, 'node_modules', pkg);
      return { path, target: linkTargetOf(path) };
    }),
  };
}

export function restoreSnapshot(snapshot: ReconcileSnapshot, profileDir: string): string[] {
  const problems: string[] = [];
  if (snapshot.manifestText !== undefined) {
    try {
      writeTextFile(snapshot.manifestPath, snapshot.manifestText);
    } catch (error) {
      problems.push(`清单没退回去（${messageOf(error)}）`);
    }
  }
  for (const lock of snapshot.locks) {
    try {
      writeTextFile(lock.file, lock.text);
    } catch (error) {
      problems.push(`锁没退回去（${messageOf(error)}）`);
    }
  }
  for (const link of snapshot.links) {
    try {
      if (link.target === undefined) removePath(link.path);
      else relinkTo(link.path, link.target);
    } catch (error) {
      problems.push(`${link.path} 没退回去（${messageOf(error)}）`);
    }
  }
  try {
    if (snapshot.pointer === undefined) removePath(generationPointerPath(profileDir));
    else writeGenerationPointer(profileDir, snapshot.pointer);
  } catch (error) {
    problems.push(`指针没退回去（${messageOf(error)}）`);
  }
  return problems;
}
