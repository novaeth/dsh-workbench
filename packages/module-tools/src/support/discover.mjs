import { workspaceDeclarationIn } from '@dsh-workbench/shared/host-internal/supply';
import {
  manifestAt,
  packageRosterOf,
  packageWorkspaceRootOf,
} from '@dsh-workbench/shared/host-internal/workspace';

export function manifestOf(dir) {
  return manifestAt(dir);
}

export function workspaceRootOf(start, options) {
  return packageWorkspaceRootOf(start, options);
}

const cache = new Map();

export function discoverPackageRoster({ root = process.cwd() } = {}) {
  const workspace = workspaceRootOf(root);
  const parsed = workspaceDeclarationIn(workspace);
  const key = [workspace, root, parsed.patterns.join('|')].join('\0');
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const roster = packageRosterOf({ start: root, locate: 'cwd' });
  cache.set(key, roster);
  return roster;
}

export function discoverPackages({ root = process.cwd() } = {}) {
  return discoverPackageRoster({ root }).packages.map((pkg) => ({ ...pkg }));
}

export function discoverModulePackages(options = {}) {
  return discoverPackageRoster({ root: options.root ?? process.cwd() })
    .modulePackages()
    .map((pkg) => ({ ...pkg }));
}
