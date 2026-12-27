import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { linkDir, removePath, writeJsonFile, writeTextFile } from '../../runtime/fs/fs-write.js';
import {
  generationLinkTarget,
  generationPointerPackagePath,
  relinkTo,
  generationPointerPath,
  generationPointerSpec,
  generationPointerTarget,
  writeGenerationPointer,
} from '../release/generation-pointer.js';
import { isManagedLinkSpec } from './installed-module.js';

const SCOPE = '@dsh-workbench';
const LOCK_FILES = ['pnpm-lock.yaml', join('node_modules', '.pnpm', 'lock.yaml')];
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

interface ReconcileSnapshot {
  readonly manifestPath: string;
  readonly manifestText: string | undefined;
  readonly locks: readonly { readonly file: string; readonly text: string }[];
  readonly pointer: string | undefined;
  readonly links: readonly { readonly path: string; readonly target: string | undefined }[];
}

/**
 * 把 profile 里的工作台那一族链接对齐到某一代版本：清单、pnpm 锁、node_modules 三处一起改。
 *
 * 只接管托管形态的条目（指针 spec，或指向 `versions/` 的 per-version 链接）：仓库 link、`file:`、
 * git、tarball 与 registry 都是别人的写法，ADR-0129 2.2/2.3 要求不自动改。写完回读四处，任何一处
 * 没对上就按快照退回并把错抛出去 —— 不留「清单已换、锁还没换」的半迁移现场。
 * @param input `profileDir` 是工作台配置目录，`versionDir` 是要对齐到的 `versions/<版本>` 目录。
 * @returns 被改动的包名，以及 node_modules 里改不动的包名。
 */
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
  if (unsupported.length > 0) return { changed: [], unsupported: unsupported.sort() };
  if (managed.length === 0 && obsolete.length === 0) return { changed: [], unsupported: [] };
  const specs = new Map(managed.map((pkg) => [pkg, generationPointerSpec(pkg)] as const));
  const snapshot = snapshotOf(input.profileDir, [...managed, ...obsolete]);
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

/**
 * 回读「指针、清单、锁、node_modules 链接」四处，返回还不同代的地方。
 * @param input `packages` 不传时按「版本目录里有的、清单里也声明的」算。
 * @returns 问题清单；空数组表示四处同代。
 */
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
      const entry = importerEntriesOf(text, [pkg]).get(pkg);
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

function snapshotOf(profileDir: string, packages: readonly string[]): ReconcileSnapshot {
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
      return { path, target: resolveLinkTarget(path) };
    }),
  };
}

function restoreSnapshot(snapshot: ReconcileSnapshot, profileDir: string): string[] {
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

function readText(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

function readLockText(file: string): string | undefined {
  return readText(file);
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

function manifestDependencies(profileDir: string): Record<string, string> | undefined {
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

function rewriteManifest(
  profileDir: string,
  specs: ReadonlyMap<string, string>,
  remove: readonly string[],
): readonly string[] {
  const dependencies = manifestDependencies(profileDir);
  if (dependencies === undefined) throw new Error('profile 的 package.json 读不出来');
  const changed: string[] = [];
  for (const [pkg, spec] of specs) {
    if (!Object.hasOwn(dependencies, pkg)) continue;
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

function packageOfEntry(name: string): string {
  return name.startsWith(`${SCOPE}/`) ? name : `${SCOPE}/${name}`;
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
    ? rewriteImporters(text, specs, remove)
    : rewriteLinkLines(text, specs);
  if (next.changed.length === 0) return { changed: [] };
  (write ?? writeTextFile)(file, next.text);
  return { changed: next.changed };
}

function lockfileMajorOf(text: string): number | undefined {
  const match = /^lockfileVersion: ['"]?(\d+)/mu.exec(text);
  return match === null ? undefined : Number(match[1]);
}

function rewriteLinkLines(
  text: string,
  specs: ReadonlyMap<string, string>,
): { readonly text: string; readonly changed: readonly string[] } {
  const changed = new Set<string>();
  const lines = text.split('\n').map((line) => {
    const match = /^(\s+)(specifier|version): (link:\S+)$/u.exec(line);
    if (match === null) return line;
    const [, indent, key, spec] = match;
    const pkg = packageOfSpec(spec);
    if (pkg === undefined) return line;
    const desired = specs.get(pkg);
    if (desired === undefined || desired === spec) return line;
    changed.add(pkg);
    return `${indent}${key}: ${desired}`;
  });
  return { text: lines.join('\n'), changed: [...changed].sort() };
}

function packageOfSpec(spec: string): string | undefined {
  const match = /\/@dsh-workbench\/([^/\s]+)\/?$/u.exec(spec.trim());
  return match === null ? undefined : packageOfEntry(match[1] as string);
}

interface ImportersBlock {
  readonly rootAt: number;
  readonly rootIndent: number;
  readonly blockEnd: number;
}

function importersBlockOf(lines: readonly string[]): ImportersBlock | undefined {
  const importersAt = lines.findIndex((line) => line.trimEnd() === 'importers:');
  if (importersAt === -1) return undefined;
  const rootAt = lines.findIndex((line, index) => index > importersAt && /^ {2}'?\.'?:\s*$/u.test(line));
  if (rootAt === -1) return undefined;
  const rootIndent = indentOf(lines[rootAt] as string);
  let blockEnd = lines.length;
  for (let index = rootAt + 1; index < lines.length; index += 1) {
    const line = lines[index] as string;
    if (line.trim() === '') continue;
    if (indentOf(line) <= rootIndent && !line.trimStart().startsWith('#')) {
      blockEnd = index;
      break;
    }
  }
  return { rootAt, rootIndent, blockEnd };
}

function rewriteImporters(
  text: string,
  specs: ReadonlyMap<string, string>,
  remove: readonly string[],
): { readonly text: string; readonly changed: readonly string[] } {
  const lines = text.split('\n');
  let block = importersBlockOf(lines);
  if (block === undefined) return { text, changed: [] };
  const changed = new Set<string>();
  for (const pkg of remove) {
    const entryAt = findEntryLine(lines, block.rootAt, block.blockEnd, pkg);
    if (entryAt === -1) continue;
    const entryIndent = indentOf(lines[entryAt] as string);
    let end = entryAt + 1;
    while (end < block.blockEnd) {
      const line = lines[end] as string;
      if (line.trim() === '') {
        end += 1;
        continue;
      }
      if (indentOf(line) <= entryIndent) break;
      end += 1;
    }
    lines.splice(entryAt, end - entryAt);
    changed.add(pkg);
  }
  block = importersBlockOf(lines);
  if (block === undefined) return { text: lines.join('\n'), changed: [...changed].sort() };
  const missing: [string, string][] = [];
  for (const [pkg, spec] of specs) {
    const entryAt = findEntryLine(lines, block.rootAt, block.blockEnd, pkg);
    if (entryAt === -1) {
      missing.push([pkg, spec]);
      continue;
    }
    if (applyEntrySpec(lines, entryAt, block.blockEnd, spec)) changed.add(pkg);
  }
  if (missing.length > 0) {
    insertEntries(lines, block, missing);
    for (const [pkg] of missing) changed.add(pkg);
  }
  if (changed.size === 0) return { text, changed: [] };
  return { text: lines.join('\n'), changed: [...changed].sort() };
}

function insertEntries(lines: string[], block: ImportersBlock, entries: readonly [string, string][]): void {
  const inserts = entries.map(([pkg, spec]) => entryLinesOf(pkg, spec, block.rootIndent));
  const groupAt = findGroupLine(lines, block.rootAt, block.blockEnd, 'dependencies');
  if (groupAt === -1) {
    lines.splice(block.rootAt + 1, 0, `${' '.repeat(block.rootIndent + 2)}dependencies:`, ...inserts.flat());
    return;
  }
  lines.splice(groupEndOf(lines, groupAt, block.blockEnd), 0, ...inserts.flat());
}

function eachChildLine(
  lines: readonly string[],
  from: number,
  to: number,
  baseIndent: number,
  visit: (index: number, line: string) => void,
): void {
  for (let index = from + 1; index < to; index += 1) {
    const line = lines[index] as string;
    if (line.trim() === '') continue;
    if (indentOf(line) <= baseIndent) return;
    visit(index, line);
  }
}

function groupEndOf(lines: readonly string[], groupAt: number, blockEnd: number): number {
  let end = groupAt + 1;
  eachChildLine(lines, groupAt, blockEnd, indentOf(lines[groupAt] as string), (index) => {
    end = index + 1;
  });
  return end;
}

function entryLinesOf(pkg: string, spec: string, rootIndent: number): string[] {
  const entryIndent = ' '.repeat(rootIndent + 4);
  const keyIndent = ' '.repeat(rootIndent + 6);
  return [`${entryIndent}'${pkg}':`, `${keyIndent}specifier: ${spec}`, `${keyIndent}version: ${spec}`];
}

function findLine(lines: readonly string[], from: number, to: number, match: (line: string) => boolean): number {
  for (let index = from + 1; index < to; index += 1) {
    if (match(lines[index] as string)) return index;
  }
  return -1;
}

function findGroupLine(lines: readonly string[], from: number, to: number, group: string): number {
  const pattern = new RegExp(`^\\s+${group}:\\s*$`, 'u');
  return findLine(lines, from, to, (line) => pattern.test(line));
}

function findEntryLine(lines: readonly string[], from: number, to: number, pkg: string): number {
  return findLine(lines, from, to, (line) => entryNameOf(line) === pkg);
}

function entryNameOf(line: string): string | undefined {
  const match = /^(\s+)('([^']+)'|"([^"]+)"|([^:\s]+)):\s*$/u.exec(line);
  if (match === null) return undefined;
  return (match[3] ?? match[4] ?? match[5]) as string;
}

interface EntrySpecLine {
  readonly index: number;
  readonly indent: string;
  readonly key: string;
  readonly value: string;
}

function entrySpecLinesOf(lines: readonly string[], entryAt: number, blockEnd: number): EntrySpecLine[] {
  const found: EntrySpecLine[] = [];
  eachChildLine(lines, entryAt, blockEnd, indentOf(lines[entryAt] as string), (index, line) => {
    const match = /^(\s+)(specifier|version):\s*(\S+)\s*$/u.exec(line);
    if (match === null) return;
    found.push({ index, indent: match[1] as string, key: match[2] as string, value: match[3] as string });
  });
  return found;
}

function applyEntrySpec(lines: string[], entryAt: number, blockEnd: number, spec: string): boolean {
  let changed = false;
  for (const line of entrySpecLinesOf(lines, entryAt, blockEnd)) {
    if (line.value === spec) continue;
    lines[line.index] = `${line.indent}${line.key}: ${spec}`;
    changed = true;
  }
  return changed;
}

function importerEntriesOf(
  text: string,
  packages: readonly string[],
): ReadonlyMap<string, { readonly specifier?: string; readonly version?: string }> {
  const entries = new Map<string, { specifier?: string; version?: string }>();
  const lines = text.split('\n');
  const block = importersBlockOf(lines);
  if (block === undefined) return entries;
  for (const pkg of packages) {
    const entryAt = findEntryLine(lines, block.rootAt, block.blockEnd, pkg);
    if (entryAt === -1) continue;
    const found: { specifier?: string; version?: string } = {};
    for (const line of entrySpecLinesOf(lines, entryAt, block.blockEnd)) {
      if (line.key === 'specifier') found.specifier = line.value;
      else found.version = line.value;
    }
    entries.set(pkg, found);
  }
  return entries;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function indentOf(line: string): number {
  return /^\s*/u.exec(line)?.[0].length ?? 0;
}

/**
 * 读一个软链指向哪：不是软链、或读不了时返回 `undefined`。
 * @param link 软链自己的路径。
 * @returns 解析后的绝对目标。
 */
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
