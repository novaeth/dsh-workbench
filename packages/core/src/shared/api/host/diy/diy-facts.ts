import { statSync } from 'node:fs';
import { join } from 'node:path';
import { exportPathsOf } from '@dsh-workbench/shared/host-internal/supply';
import { readJsonValue, walkFiles } from '@dsh-workbench/shared/host-internal/runtime';

export interface ModuleBuildFacts {
  readonly artifacts: readonly { readonly path: string; readonly at: string | null }[];
  readonly builtAll: boolean;
  readonly stale: boolean;
  readonly outside: boolean;
}

function asExported(dir: string): readonly string[] {
  return exportPathsOf(readJsonValue(join(dir, 'package.json')));
}

function mtimeOf(file: string): number | undefined {
  try {
    return statSync(file).mtimeMs;
  } catch {
    return undefined;
  }
}

function newestMtime(dir: string): number | undefined {
  let newest: number | undefined;
  for (const file of walkFiles(dir)) {
    const stamp = mtimeOf(file);
    if (stamp !== undefined && (newest === undefined || stamp > newest)) newest = stamp;
  }
  return newest;
}

export function moduleBuildFacts(dir: string): ModuleBuildFacts {
  if (dir === '') return { artifacts: [], builtAll: false, stale: false, outside: true };
  const declared = asExported(dir);
  const artifacts = declared.map((rel) => ({ path: rel, mtime: mtimeOf(join(dir, rel)) }));
  const present = artifacts.filter((one) => one.mtime !== undefined);
  const oldestBuilt = present.reduce<number | undefined>(
    (min, one) => (min === undefined || (one.mtime as number) < min ? (one.mtime as number) : min),
    undefined,
  );
  const newestSource = newestMtime(join(dir, 'src'));
  return {
    artifacts: artifacts.map((one) => ({
      path: one.path,
      at: one.mtime === undefined ? null : new Date(one.mtime).toISOString(),
    })),
    builtAll: present.length === artifacts.length && artifacts.length > 0,
    stale: newestSource !== undefined && oldestBuilt !== undefined && newestSource > oldestBuilt,
    outside: false,
  };
}
