import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { workspaceDeclarationIn, workspaceDirsOf } from '../supply/install/pnpm-workspace.js';

export type PackageRosterLocate = 'cwd' | 'explicit';

export interface PackageRootOptions {
  readonly locate?: PackageRosterLocate | undefined;
  readonly envRoot?: string | undefined;
  readonly legacyFallback?: boolean | undefined;
}

export interface PackageRosterOptions extends PackageRootOptions {
  readonly start: string;
  readonly locate: PackageRosterLocate;
}

export interface RosterPackage {
  readonly dir: string;
  readonly manifest: Record<string, unknown>;
}

export interface PackageRoster {
  readonly packages: readonly RosterPackage[];
  modulePackages(options?: { readonly requireUnit?: boolean | undefined }): readonly RosterPackage[];
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
}

function workbenchOf(manifest: Record<string, unknown>): unknown {
  const dsh = manifest['dsh'];
  if (typeof dsh !== 'object' || dsh === null) return undefined;
  return (dsh as Record<string, unknown>)['workbench'];
}

function unitOf(manifest: Record<string, unknown>): string {
  const workbench = asRecord(workbenchOf(manifest));
  const unit = workbench?.['unit'];
  return typeof unit === 'string' ? unit.trim() : '';
}

export function manifestAt(dir: string): Record<string, unknown> | undefined {
  const file = join(dir, 'package.json');
  if (!existsSync(file)) return undefined;
  try {
    return asRecord(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    return undefined;
  }
}

export function packageWorkspaceRootOf(start: string, options: PackageRootOptions = {}): string {
  if (options.locate === 'explicit') return start;
  const env = options.envRoot === undefined ? process.env.DSH_WB_ROOT : options.envRoot;
  if (env) return env;
  const legacyFallback = options.legacyFallback ?? true;
  let dir = start;
  let legacy: string | undefined;
  for (;;) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir;
    const manifest = manifestAt(dir);
    if (manifest !== undefined) {
      const workspaces = manifest['workspaces'];
      if (Array.isArray(workspaces) || (workspaces !== null && typeof workspaces === 'object')) return dir;
    }
    if (legacyFallback && legacy === undefined && existsSync(join(dir, 'packages'))) legacy = dir;
    const parent = dirname(dir);
    if (parent === dir) return legacy ?? start;
    dir = parent;
  }
}

function isDirectory(dir: string): boolean {
  try {
    return statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function childDirs(dir: string): readonly string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.name !== 'node_modules' && !entry.name.startsWith('.'))
      .map((entry) => join(dir, entry.name))
      .filter((child) => isDirectory(child));
  } catch {
    return [];
  }
}

function checkDirs(workspace: string, start: string, envRoot: string | undefined): readonly string[] {
  const parsed = workspaceDeclarationIn(workspace);
  if (parsed.declared && parsed.patterns.length === 0 && parsed.empty !== true) {
    throw new Error(
      `pnpm-workspace.yaml 里有 packages 但没有解析出任何条目：${join(workspace, 'pnpm-workspace.yaml')} —— ` +
        '支持块列表、行内数组、花括号与 ! 排除；无法读取的写法会在这一步报出',
    );
  }
  const dirs: string[] = [];
  const push = (dir: string): void => {
    if (existsSync(dir)) dirs.push(dir);
  };
  if (!parsed.declared) {
    for (const dir of childDirs(join(workspace, 'packages'))) push(dir);
  } else {
    for (const dir of workspaceDirsOf(workspace, parsed.patterns)) push(dir);
  }
  const isolated = envRoot?.trim();
  const inside = isolated === undefined || isolated === '' || resolve(start).startsWith(resolve(workspace) + sep);
  if (inside) push(start);
  push(workspace);
  return dirs;
}

function explicitDirs(root: string): readonly string[] {
  const parsed = workspaceDeclarationIn(root);
  const dirs: string[] = [root];
  if (parsed.declared) dirs.push(...workspaceDirsOf(root, parsed.patterns));
  const seen = new Set<string>();
  return dirs.filter((dir) => {
    if (seen.has(dir)) return false;
    seen.add(dir);
    return true;
  });
}

function collect(dirs: readonly string[], realpathDedupe: boolean, explicit: boolean): RosterPackage[] {
  const seen = new Set<string>();
  const packages: RosterPackage[] = [];
  for (const dir of dirs) {
    if (explicit || existsSync(dir)) {
      if (realpathDedupe) {
        const resolved = existsSync(dir) ? realpathSync(dir) : dir;
        if (seen.has(resolved)) continue;
        seen.add(resolved);
      }
    }
    const manifest = manifestAt(dir);
    if (manifest === undefined) continue;
    if (!explicit && typeof manifest['name'] !== 'string') continue;
    packages.push({ dir, manifest });
  }
  return packages;
}

function rosterOfPackages(packages: readonly RosterPackage[]): PackageRoster {
  return {
    packages,
    modulePackages(options = {}) {
      const requireUnit = options.requireUnit === true;
      const matched = packages.filter((pkg) => {
        if (requireUnit) return unitOf(pkg.manifest) !== '';
        return workbenchOf(pkg.manifest) !== undefined;
      });
      if (!requireUnit) return matched;
      return [...matched].sort((left, right) => {
        const byUnit = unitOf(left.manifest).localeCompare(unitOf(right.manifest));
        if (byUnit !== 0) return byUnit;
        return String(left.manifest['name'] ?? left.dir).localeCompare(String(right.manifest['name'] ?? right.dir));
      });
    },
  };
}

export function packageRosterOf(options: PackageRosterOptions): PackageRoster {
  const { start, locate } = options;
  if (locate === 'explicit') {
    return rosterOfPackages(collect(explicitDirs(start), false, true));
  }
  const env = options.envRoot === undefined ? process.env.DSH_WB_ROOT : options.envRoot;
  const workspace = packageWorkspaceRootOf(start, options);
  const dirs = checkDirs(workspace, start, env);
  return rosterOfPackages(collect(dirs, true, false));
}

function scopedPackages(packages: readonly RosterPackage[], scope: ReadonlySet<string> | undefined): readonly RosterPackage[] {
  if (scope === undefined) return packages;
  return packages.filter((pkg) => {
    const name = pkg.manifest['name'];
    return typeof name === 'string' && scope.has(name);
  });
}

export function scopedPackagesOf(packages: readonly RosterPackage[], scope: ReadonlySet<string> | undefined): readonly RosterPackage[] {
  return scopedPackages(packages, scope);
}

export function scopedRosterOf(roster: PackageRoster, scope: ReadonlySet<string> | undefined): PackageRoster {
  if (scope === undefined) return roster;
  return rosterOfPackages(scopedPackages(roster.packages, scope));
}
