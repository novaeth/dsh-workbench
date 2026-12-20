import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  ensureDir,
  generationPointerPackagePath,
  generationPointerSpec,
  generationPointerTarget,
  isManagedLinkSpec,
  moveDir,
  relinkTo,
  removePath,
  replaceScopeRegistry,
  withReleaseAge,
  writeGenerationPointer,
  writeJsonFile,
  writeTextFile,
} from '@dsh-workbench/shared/host';
import { installWithRetry, type InstallAttempt, type InstallRetryResult } from '../../install/install-retry.js';
import { CORE_ARTIFACTS, SELF_UPDATE_PACKAGES } from '../self-update-plan.js';
import { isRealDir } from './version-migrate.js';

export { isManagedLinkSpec };

const DEFAULT_WORKSPACE = 'packages:\n  - .\n\nnodeLinker: hoisted\nautoInstallPeers: false\n';
const CORE = '@dsh-workbench/core';

export interface VersionProject {
  readonly dir: string;
  readonly manifest: string;
  readonly workspace: string;
  readonly npmrc?: string | undefined;
}

export interface VersionLink {
  readonly pkg: string;
  readonly target: string;
  readonly link: string;
  readonly spec: string;
  readonly profileDir: string;
  readonly versionDir: string;
}

export interface VersionInstallDeps {
  readonly run: (command: string) => Promise<InstallAttempt>;
  readonly log?: ((message: string) => void) | undefined;
}

export function versionDirOf(versionsDir: string, version: string): string {
  const wanted = version.trim();
  if (wanted === '') throw new Error('版本号为空，不能当成版本目录');
  return join(versionsDir, wanted);
}

export function versionProjectFiles(input: {
  readonly profileDir: string;
  readonly versionsDir: string;
  readonly version: string;
  readonly packages?: readonly string[] | undefined;
  readonly registry?: string | undefined;
}): VersionProject {
  const packages = input.packages ?? SELF_UPDATE_PACKAGES;
  const workspacePath = join(input.profileDir, 'pnpm-workspace.yaml');
  const npmrcPath = join(input.profileDir, '.npmrc');
  const workspace = existsSync(workspacePath) ? readFileSync(workspacePath, 'utf8') : DEFAULT_WORKSPACE;
  const npmrc = existsSync(npmrcPath) ? readFileSync(npmrcPath, 'utf8') : undefined;
  return {
    dir: versionDirOf(input.versionsDir, input.version),
    manifest: `${JSON.stringify(manifestOf(packages, input.version), null, 2)}\n`,
    workspace: withReleaseAge(input.version, packages, workspace),
    npmrc:
      input.registry === undefined
        ? npmrc
        : replaceScopeRegistry(npmrc ?? '', '@dsh-workbench', input.registry),
  };
}

export function writeVersionProject(project: VersionProject): void {
  ensureDir(project.dir);
  writeTextFile(join(project.dir, 'package.json'), project.manifest);
  writeTextFile(join(project.dir, 'pnpm-workspace.yaml'), project.workspace);
  if (project.npmrc !== undefined) writeTextFile(join(project.dir, '.npmrc'), project.npmrc);
}

export function versionMissingOf(input: {
  readonly versionDir: string;
  readonly version: string;
  readonly packages?: readonly string[] | undefined;
}): readonly string[] {
  const packages = input.packages ?? SELF_UPDATE_PACKAGES;
  const missing: string[] = [];
  for (const pkg of packages) {
    const manifest = join(input.versionDir, 'node_modules', pkg, 'package.json');
    if (!existsSync(manifest)) {
      missing.push(pkg);
      continue;
    }
    try {
      if ((JSON.parse(readFileSync(manifest, 'utf8')) as { version?: unknown }).version !== input.version) missing.push(pkg);
    } catch {
      missing.push(pkg);
    }
  }
  for (const artifact of CORE_ARTIFACTS) {
    if (!existsSync(join(input.versionDir, 'node_modules', CORE, artifact))) {
      missing.push(`core/${artifact}`);
      break;
    }
  }
  return missing;
}

export function versionSelfCheck(input: {
  readonly versionDir: string;
  readonly version: string;
  readonly packages?: readonly string[] | undefined;
}): boolean {
  return versionMissingOf(input).length === 0;
}

export function versionTreeNoteOf(input: {
  readonly versionDir: string;
  readonly packages?: readonly string[] | undefined;
}): string {
  const packages = input.packages ?? SELF_UPDATE_PACKAGES;
  const notes: string[] = [];
  for (const pkg of packages) {
    const dir = join(input.versionDir, 'node_modules', pkg);
    if (!existsSync(dir)) {
      notes.push(`${pkg} 没有目录`);
      continue;
    }
    if (readdirSync(dir).length === 0) notes.push(`${pkg} 是空目录`);
  }
  return notes.join('；');
}

export async function installVersionDir(input: {
  readonly project: VersionProject;
  readonly version: string;
  readonly command: string;
  readonly deps: VersionInstallDeps;
  readonly packages?: readonly string[] | undefined;
}): Promise<InstallRetryResult> {
  const packages = input.packages ?? SELF_UPDATE_PACKAGES;
  writeVersionProject(input.project);
  return installWithRetry(
    {
      run: input.deps.run,
      resolves: () => versionSelfCheck({ versionDir: input.project.dir, version: input.version, packages }),
      drop: () => removePath(join(input.project.dir, 'node_modules')),
      ...(input.deps.log === undefined ? {} : { log: input.deps.log }),
    },
    input.command,
    {
      what: '工作台包',
      dropLabel: 'node_modules',
      mismatch: '首次安装失败（下载缓存与现有 node_modules 不一致）',
      unresolved: '首次安装完成后仍无法读取',
      settled: '安装完成',
      unresolvedAgain: '仍无法读取',
      failedAgain: '重新安装仍然失败',
    },
  );
}

export function versionLinksOf(input: {
  readonly profileDir: string;
  readonly versionDir: string;
  readonly packages?: readonly string[] | undefined;
}): readonly VersionLink[] {
  const packages = input.packages ?? SELF_UPDATE_PACKAGES;
  return packages.map((pkg) => profileLinkOf(input.profileDir, pkg, input.versionDir));
}

export function profileLinkOf(profileDir: string, pkg: string, versionDir: string): VersionLink {
  return {
    pkg,
    target: join(versionDir, 'node_modules', pkg),
    link: join(profileDir, 'node_modules', pkg),
    spec: generationPointerSpec(pkg),
    profileDir,
    versionDir,
  };
}

export function previousVersionLinksOf(input: {
  readonly profileDir: string;
  readonly versionsDir: string;
  readonly version: string;
  readonly packages?: readonly string[] | undefined;
}): readonly VersionLink[] {
  const packages = input.packages ?? SELF_UPDATE_PACKAGES;
  const kept = versionDirOf(input.versionsDir, input.version);
  const versionDir = generationPointerTarget(input.profileDir) ?? kept;
  return packages.map((pkg) => profileLinkOf(input.profileDir, pkg, versionDir));
}

export function carryPreviousVersion(input: {
  readonly profileDir: string;
  readonly versionsDir: string;
  readonly version: string;
  readonly packages?: readonly string[] | undefined;
}): readonly string[] {
  const packages = input.packages ?? SELF_UPDATE_PACKAGES;
  const kept = versionDirOf(input.versionsDir, input.version);
  const moved: string[] = [];
  for (const pkg of packages) {
    const source = join(input.profileDir, 'node_modules', pkg);
    if (!isRealDir(source)) continue;
    const target = join(kept, 'node_modules', pkg);
    if (existsSync(target)) continue;
    ensureDir(dirname(target));
    moveDir(source, target);
    moved.push(pkg);
  }
  if (moved.length > 0) {
    writeVersionProject(
      versionProjectFiles({ profileDir: input.profileDir, versionsDir: input.versionsDir, version: input.version, packages }),
    );
  }
  return moved;
}

export function flipProfileLinks(links: readonly VersionLink[]): void {
  const first = links[0];
  if (first === undefined) return;
  writeGenerationPointer(first.profileDir, first.versionDir);
  for (const link of links) relinkTo(link.link, generationPointerPackagePath(link.profileDir, link.pkg));
}

function isUpdatableRegistrySpec(spec: string): boolean {
  const trimmed = spec.trim();
  if (trimmed === '') return true;
  if (trimmed.startsWith('npm:')) {
    const rest = trimmed.slice('npm:'.length);
    if (/^[a-z][a-z0-9+.-]*:/i.test(rest)) return false;
    const match = /^(?:@[^/@]+\/)?[^@/]+(?:@(.+))?$/.exec(rest);
    if (match === null) return false;
    const target = match[1];
    if (target === undefined) return true;
    return !/[\\/]/.test(target) && !/^[a-z][a-z0-9+.-]*:/i.test(target);
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return false;
  if (/^[^@/\s]+@[^:/\s]+:/.test(trimmed)) return false;
  if (/[\\/]/.test(trimmed)) return false;
  if (trimmed === '.' || trimmed === '..') return false;
  if (/\.(?:tgz|tar\.gz|tar)$/i.test(trimmed)) return false;
  return !/\s/.test(trimmed) || /^v?[<>=^~*\d]/.test(trimmed);
}

export function unmanagedUpdateLinks(input: {
  readonly profileDir: string;
  readonly versionsDir: string;
  readonly links: readonly VersionLink[];
}): readonly string[] {
  const manifest = JSON.parse(readFileSync(join(input.profileDir, 'package.json'), 'utf8')) as {
    readonly dependencies?: Readonly<Record<string, string>> | undefined;
  };
  const dependencies = manifest.dependencies ?? {};
  return input.links
    .map((link) => link.pkg)
    .filter((pkg) => {
      const spec = dependencies[pkg];
      if (spec === undefined) return false;
      return !isUpdatableRegistrySpec(spec) && !isManagedLinkSpec(spec, input.versionsDir, input.profileDir);
    });
}

export function writeProfileLinks(input: {
  readonly profileDir: string;
  readonly links: readonly VersionLink[];
}): void {
  const manifestPath = join(input.profileDir, 'package.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown> & {
    dependencies?: Record<string, string> | undefined;
  };
  const dependencies = { ...(manifest.dependencies ?? {}) };
  let changed = false;
  for (const link of input.links) {
    if (dependencies[link.pkg] === link.spec) continue;
    dependencies[link.pkg] = link.spec;
    changed = true;
  }
  if (!changed) return;
  writeJsonFile(manifestPath, { ...manifest, dependencies });
}

function manifestOf(packages: readonly string[], version: string): Record<string, unknown> {
  const dependencies: Record<string, string> = {};
  for (const name of packages) dependencies[name] = version;
  return { name: `dsh-workbench-versions-${version}`, private: true, dependencies };
}
