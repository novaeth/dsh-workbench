import { readdirSync, realpathSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

const BASE_SKIP_DIRS = ['node_modules', '.git'];

export interface WalkFilesOptions {
  readonly extensions?: readonly string[];
  readonly skipDirs?: readonly string[];
  readonly skipNames?: readonly string[];
  readonly skipHidden?: boolean;
  readonly followSymlinks?: boolean;
  readonly relativeTo?: string;
  readonly missingOk?: boolean;
}

function missingErrorOf(error: unknown): boolean {
  const code = (error as { readonly code?: unknown } | null)?.code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

export function walkFiles(root: string, options: WalkFilesOptions = {}): string[] {
  const base = resolve(root);
  const skipDirs = new Set([...BASE_SKIP_DIRS, ...(options.skipDirs ?? [])]);
  const skipNames = new Set(options.skipNames ?? []);
  const extensions = options.extensions;
  const relativeTo = options.relativeTo === undefined ? undefined : resolve(options.relativeTo);
  const follow = options.followSymlinks === true;
  const missingOk = options.missingOk !== false;
  const seen = new Set<string>();
  const out: string[] = [];

  const outputOf = (full: string): string =>
    relativeTo === undefined ? full : relative(relativeTo, full).split(sep).join('/');

  const pathOf = (full: string): string => outputOf(full);

  const visit = (dir: string): void => {
    if (follow) {
      let real: string;
      try {
        real = realpathSync(dir);
      } catch (error) {
        if (missingOk && missingErrorOf(error)) return;
        throw error;
      }
      if (seen.has(real)) return;
      seen.add(real);
    }
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      if (missingOk && missingErrorOf(error)) return;
      throw error;
    }
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      if (options.skipHidden === true && entry.name.startsWith('.')) continue;
      if (skipNames.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        if (!follow) continue;
        let target;
        try {
          target = statSync(full);
        } catch (error) {
          if (missingOk && missingErrorOf(error)) continue;
          throw error;
        }
        if (target.isDirectory()) {
          if (skipDirs.has(entry.name)) continue;
          visit(full);
          continue;
        }
        if (!target.isFile()) continue;
        if (extensions !== undefined && !extensions.some((extension) => entry.name.endsWith(extension))) continue;
        out.push(pathOf(full));
        continue;
      }
      if (entry.isDirectory()) {
        if (skipDirs.has(entry.name)) continue;
        visit(full);
        continue;
      }
      if (!entry.isFile()) continue;
      if (extensions !== undefined && !extensions.some((extension) => entry.name.endsWith(extension))) continue;
      out.push(pathOf(full));
    }
  };

  visit(base);
  return out;
}
