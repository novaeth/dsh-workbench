import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { pathInside } from '../../../lib/path/inside.js';

export type HostInsideReal = 'never' | 'leaf' | 'walk' | 'require';

export interface HostInsideOptions {
  readonly real?: HostInsideReal | undefined;
  readonly equal?: boolean | undefined;
}

function realLeaf(raw: string): string {
  const resolved = resolve(raw);
  return existsSync(resolved) ? realpathSync(resolved) : resolved;
}

function realWalk(raw: string): string {
  const resolved = resolve(raw);
  if (existsSync(resolved)) return realpathSync.native(resolved);
  const parent = dirname(resolved);
  if (parent === resolved) return resolved;
  const realParent = realWalk(parent);
  return realParent === parent ? resolved : join(realParent, basename(resolved));
}

export function hostInside(root: string, target: string, options: HostInsideOptions = {}): boolean {
  const equal = options.equal !== false;
  const real = options.real ?? 'never';
  if (real === 'walk') return pathInside(realWalk(root), realWalk(target), { equal });
  if (real === 'leaf') return pathInside(realLeaf(root), realLeaf(target), { equal });
  if (real === 'require') return pathInside(realpathSync(root), realpathSync(target), { equal });
  return pathInside(resolve(root), resolve(target), { equal });
}