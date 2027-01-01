import { messageOf } from '../../../contract/guards.js';
import { existsSync, lstatSync, readdirSync, readlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { linkDir, removePath, writeTextFile } from '../../runtime/fs/fs-write.js';
import {
  generationPointerPackagePath,
  generationPointerSpec,
  generationPointerTarget,
  writeGenerationPointer,
} from '../release/generation-pointer.js';
import { generationLinkTarget } from '../release/snapshot-restore.js';
import { isManagedLinkSpec, isUpdatableRegistrySpec } from './installed-module.js';
import { lockImporterEntriesOf, rewriteLegacyLockSpecs, rewriteLockImporters } from './pnpm-lock.js';
import {
  LOCK_FILES,
  manifestDependencies,
  readLockText,
  readText,
  restoreSnapshot,
  rewriteManifest,
  snapshotOf,
} from './workbench-manifest.js';

const SCOPE = '@dsh-workbench';
const SUPPORTED_LOCK_MAJOR = 9;

export interface WorkbenchLinkReconcileInput {
  readonly profileDir: string;
  readonly versionDir: string;
  readonly packages?: readonly string[] | undefined;
  readonly write?: ((file: string, text: string) => void) | undefined;
}

export interface WorkbenchLinkReconcileResult {
  readonly changed: readonly string[];
  readonly unsupported: readonly string[];
}


export function reconcileWorkbenchLinks(input: WorkbenchLinkReconcileInput): WorkbenchLinkReconcileResult {
  const versionPackages = managedPackagesOf(input.versionDir);
  const authoritative = input.packages !== undefined;
  const targetPackages = authoritative ? [...input.packages] : versionPackages;
  if (versionPackages.length === 0 && targetPackages.length === 0) return { changed: [], unsupported: [] };
  const versionsDir = dirname(input.versionDir);
  const dependencies = manifestDependencies(input.profileDir);
  if (dependencies === undefined) throw new Error('profile 的 package.json 读不出来，这一代不动');
  const family = new Set(versionPackages);
  if (authoritative) for (const entry of readdirSync(versionsDir, { withFileTypes: true })) {
    if (entry.isDirectory()) for (const pkg of managedPackagesOf(join(versionsDir, entry.name))) family.add(pkg);
  }
  const unsupported: string[] = [];
  const managed: string[] = [];
  const obsolete: string[] = [];
  for (const [pkg, spec] of Object.entries(dependencies)) {
    const present = versionPackages.includes(pkg);
    const wanted = targetPackages.includes(pkg);
    const linkPath = join(input.profileDir, 'node_modules', pkg);
    if (!isManagedLinkSpec(spec, versionsDir, input.profileDir)) {
      if (authoritative && present && wanted && isUpdatableRegistrySpec(spec) && isUsableLink(linkPath)) {
        managed.push(pkg);
        continue;
      }
      if (present || wanted || (authoritative && family.has(pkg))) unsupported.push(pkg);
      continue;
    }
    if (!wanted) {
      if (
        authoritative &&
        pkg.startsWith(`${SCOPE}/`) &&
        isUsableLink(linkPath)
      ) {
        obsolete.push(pkg);
        continue;
      }
      unsupported.push(pkg);
      continue;
    }
    if (!present || !isUsableLink(linkPath)) {
      unsupported.push(pkg);
      continue;
    }
    managed.push(pkg);
  }
  for (const pkg of targetPackages) {
    if (!authoritative || Object.hasOwn(dependencies, pkg)) continue;
    if (!versionPackages.includes(pkg) || !isUsableLink(join(input.profileDir, 'node_modules', pkg))) {
      unsupported.push(pkg);
      continue;
    }
    managed.push(pkg);
  }
  if (unsupported.length > 0) return { changed: [], unsupported: unsupported.sort() };
  if (managed.length === 0 && obsolete.length === 0) return { changed: [], unsupported: [] };
  const specs = new Map(managed.map((pkg) => [pkg, generationPointerSpec(pkg)] as const));
  const snapshot = snapshotOf(input.profileDir, [...managed, ...obsolete], resolveLinkTarget);
  const changed = new Set<string>();
  try {
    writeGenerationPointer(input.profileDir, input.versionDir);
    for (const pkg of rewriteManifest(input.profileDir, specs, obsolete)) changed.add(pkg);
    for (const file of LOCK_FILES) {
      for (const pkg of rewriteLock(join(input.profileDir, file), specs, obsolete, input.write).changed) {
        changed.add(pkg);
      }
    }
    for (const pkg of relinkPackages(input.profileDir, managed)) changed.add(pkg);
    for (const pkg of obsolete) {
      removePath(join(input.profileDir, 'node_modules', pkg));
      changed.add(pkg);
    }
    const problems = generationAlignedProblems({
      profileDir: input.profileDir,
      versionDir: input.versionDir,
      packages: managed,
    });
    if (problems.length > 0) throw new Error(`对齐没完成：${problems.join('；')}`);
  } catch (error) {
    const problems = restoreSnapshot(snapshot, input.profileDir);
    throw new Error(
      problems.length === 0 ? messageOf(error) : `${messageOf(error)}；回滚也没做完：${problems.join('；')}`,
      { cause: error },
    );
  }
  return { changed: [...changed].sort(), unsupported: [] };
}


export function generationAlignedProblems(input: {
  readonly profileDir: string;
  readonly versionDir: string;
  readonly packages?: readonly string[] | undefined;
}): readonly string[] {
  const problems: string[] = [];
  const target = generationPointerTarget(input.profileDir);
  if (target === undefined) problems.push('指针不存在');
  else if (resolve(target) !== resolve(input.versionDir)) problems.push(`指针指向 ${target}`);
  const dependencies = manifestDependencies(input.profileDir) ?? {};
  const packages =
    input.packages ?? managedPackagesOf(input.versionDir).filter((pkg) => Object.hasOwn(dependencies, pkg));
  for (const pkg of packages) {
    const spec = generationPointerSpec(pkg);
    if (dependencies[pkg] !== spec) problems.push(`${pkg} 的清单还是 ${dependencies[pkg] ?? '空'}`);
    const linkTarget = resolveLinkTarget(join(input.profileDir, 'node_modules', pkg));
    if (linkTarget === undefined || resolve(linkTarget) !== resolve(generationPointerPackagePath(input.profileDir, pkg))) {
      problems.push(`${pkg} 的 node_modules 链接不对`);
    }
    for (const file of LOCK_FILES) {
      const text = readLockText(join(input.profileDir, file));
      if (text === undefined || !text.includes('importers:')) continue;
      const entry = lockImporterEntriesOf(text, [pkg]).get(pkg);
      if (entry === undefined) problems.push(`${file} 里没有 ${pkg}`);
      else if (entry.specifier !== spec || entry.version !== spec) problems.push(`${file} 里的 ${pkg} 还是旧 spec`);
    }
  }
  return problems;
}

function isUsableLink(path: string): boolean {
  const info = lstatSync(path, { throwIfNoEntry: false });
  return info === undefined || info.isSymbolicLink() || !info.isDirectory();
}

function managedPackagesOf(versionDir: string): readonly string[] {
  const root = join(versionDir, 'node_modules', SCOPE);
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
      .filter((entry) => existsSync(join(root, entry.name, 'package.json')))
      .map((entry) => `${SCOPE}/${entry.name}`)
      .sort();
  } catch {
    return [];
  }
}


function rewriteLock(
  file: string,
  specs: ReadonlyMap<string, string>,
  remove: readonly string[],
  write: ((file: string, text: string) => void) | undefined,
): { readonly changed: readonly string[] } {
  let text: string | undefined;
  try {
    text = readText(file);
  } catch (error) {
    throw new Error(`${file} 读不出来（${messageOf(error)}），这一代不动`, { cause: error });
  }
  if (text === undefined) return { changed: [] };
  const major = lockfileMajorOf(text);
  if (major === undefined) return { changed: [] };
  if (major !== SUPPORTED_LOCK_MAJOR) {
    throw new Error(`${file} 是 lockfileVersion ${String(major)}，先运行一次 pnpm install 生成 v${String(SUPPORTED_LOCK_MAJOR)} 锁再迁移`);
  }
  const next = text.includes('importers:')
    ? rewriteLockImporters(text, specs, remove)
    : rewriteLegacyLockSpecs(text, specs);
  if (next.changed.length === 0) return { changed: [] };
  (write ?? writeTextFile)(file, next.text);
  return { changed: next.changed };
}

function lockfileMajorOf(text: string): number | undefined {
  const match = /^lockfileVersion: ['"]?(\d+)/mu.exec(text);
  return match === null ? undefined : Number(match[1]);
}



export function resolveLinkTarget(link: string): string | undefined {
  try {
    if (!lstatSync(link).isSymbolicLink()) return undefined;
    return resolve(dirname(link), readlinkSync(link));
  } catch {
    return undefined;
  }
}

function relinkPackages(profileDir: string, packages: readonly string[]): readonly string[] {
  const changed: string[] = [];
  for (const pkg of packages) {
    const link = join(profileDir, 'node_modules', pkg);
    const target = generationPointerPackagePath(profileDir, pkg);
    if (resolveLinkTarget(link) === resolve(target)) continue;
    linkDir(generationLinkTarget(link, target), link);
    changed.push(pkg);
  }
  return changed;
}
