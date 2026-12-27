import fs from 'node:fs';
import path from 'node:path';
import type { DshHostContext } from '../../../api/dsh.js';
import { asRecord } from '../../../contract/guards.js';
import { declarationProblemsOf, readDeclaration } from '../../../contract/unit/unit-declaration.js';
import { corePeerOfManifest } from '../../runtime/version/core-peer.js';
import { dshRequirementsOf, dshUnsatisfiedOf } from '../../runtime/version/dsh-compat.js';
import { readJsonObject } from '../../runtime/fs/read-json.js';
import { isGenerationPointerSpec } from '../release/generation-pointer.js';
import { packageSourceOf } from './installed-sources.js';
import { userRegistryOf } from './user-registries.js';
import { lockEntryMapOf, type LockEntry } from './pnpm-lock.js';
import { npmrcEntries } from '../npm/npmrc.js';
import { scopeOf } from '../../adapters/adapter-types.js';
import { workbenchRoot } from '../../data/data-root.js';
import { isPackageName } from '../../data/spec.js';
import type { InstalledModule, ProfileModule, ProfilePackage } from '../../adapters/adapter-types.js';
function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export interface UnitDeclarationSource {
  readonly pkg: string;
  readonly declaration: unknown;
  readonly description?: string;
  readonly corePeer?: string;
}

export function profileDirOf(ctx: DshHostContext): string | null {
  const profile = ctx.get('profileContext');
  const dir = typeof profile?.dir === 'string' ? profile.dir.trim() : '';
  return dir === '' ? null : dir;
}

function stringsOf(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function profileManifestOf(profileDir: string | null): Readonly<Record<string, unknown>> | undefined {
  if (profileDir === null) return undefined;
  try {
    return asRecord(JSON.parse(fs.readFileSync(path.join(profileDir, 'package.json'), 'utf8')));
  } catch {
    return undefined;
  }
}

export function declaresPackage(profileDir: string | null, pkg: string): boolean {
  const manifest = profileManifestOf(profileDir);
  if (manifest === undefined) return false;
  if (typeof asRecord(manifest.dependencies)?.[pkg] === 'string') return true;
  const bundles = asRecord(asRecord(manifest.dsh)?.profile)?.bundles;
  return Array.isArray(bundles) && bundles.includes(pkg);
}

/**
 * 装在 profile 里的这一版是否自带 `dsh.bundle`。
 * @param profileDir profile 根目录。
 * @param pkg 包名。
 * @returns 清单里有 `dsh.bundle` 时为 true；读不到这个包时为 false。
 */
export function declaresDshBundle(profileDir: string, pkg: string): boolean {
  try {
    const record = asRecord(JSON.parse(fs.readFileSync(path.join(profileDir, 'node_modules', pkg, 'package.json'), 'utf8')));
    const dsh = asRecord(record?.['dsh']);
    return dsh !== undefined && 'bundle' in dsh;
  } catch {
    return false;
  }
}

/**
 * 读这份 profile 的精确版本豁免（`compatibility.json`）：键是 `包名@版本`，值是允许的 dsh 版本。
 * @param profileDir profile 根目录。
 * @returns 能读出来的豁免；文件缺失或读坏时为空。
 */
export function profileCompatibilityOf(
  profileDir: string | null,
): Readonly<Record<string, readonly string[]>> {
  const record = profileDir === null ? undefined : readJsonObject(path.join(profileDir, 'compatibility.json'));
  if (record === undefined) return {};
  const out: Record<string, readonly string[]> = {};
  for (const [key, value] of Object.entries(record)) {
    if (!Array.isArray(value)) continue;
    const versions = value.filter((item): item is string => typeof item === 'string');
    if (versions.length > 0) out[key] = versions;
  }
  return out;
}

export function modulePackageJsonOf(
  profileDir: string | null,
  pkg: string,
): Readonly<Record<string, unknown>> | undefined {
  if (profileDir === null) return undefined;
  return readJsonObject(path.join(profileDir, 'node_modules', pkg, 'package.json'));
}

/**
 * 判一个已装模块在运行中的 dsh 上会不会被加载：按 dsh 的判据（`engines.dsh` 优先，否则每个 dsh peer），
 * 精确版本豁免（`compatibility.json`）算通过。
 * @param input profile 根目录、包名与运行中 dsh 的版本。
 * @returns 不兼容时给出没满足的要求与 dsh 版本；兼容、判不了或已被豁免时为 undefined。
 */
export function moduleRuntimeIncompatibleOf(input: {
  readonly profileDir: string | null;
  readonly pkg: string;
  readonly dshVersion?: string | undefined;
}): { readonly requirements: Readonly<Record<string, string>>; readonly runtimeVersion: string } | undefined {
  const manifest = modulePackageJsonOf(input.profileDir, input.pkg);
  if (manifest === undefined) return undefined;
  const requirements = dshRequirementsOf({
    name: typeof manifest.name === 'string' ? manifest.name : input.pkg,
    engines: asRecord(manifest.engines),
    peerDependencies: asRecord(manifest.peerDependencies),
  });
  const unmet = dshUnsatisfiedOf({ requirements, dshVersion: input.dshVersion });
  if (unmet === undefined || unmet.length === 0) return undefined;
  const version = typeof manifest.version === 'string' ? manifest.version : '';
  const exempt =
    version === '' ? undefined : profileCompatibilityOf(input.profileDir)[`${input.pkg}@${version}`];
  if (exempt !== undefined && input.dshVersion !== undefined && exempt.includes(input.dshVersion)) {
    return undefined;
  }
  const byName: Record<string, string> = {};
  for (const item of unmet) byName[item.source === 'engines' ? 'engines.dsh' : (item.peer ?? item.pkg)] = item.range;
  return { requirements: byName, runtimeVersion: input.dshVersion ?? '' };
}

function declaredNamesOf(record: Readonly<Record<string, unknown>>): string[] {
  const bundles = stringsOf(asRecord(asRecord(record.dsh)?.profile)?.bundles);
  const dependencies = asRecord(record.dependencies) ?? {};
  return [...new Set([...bundles, ...Object.keys(dependencies)])];
}

export function profileModules(profileDir: string | null): readonly ProfileModule[] {
  const record = profileManifestOf(profileDir);
  if (record === undefined || profileDir === null) return [];
  const dependencies = asRecord(record.dependencies) ?? {};
  const names = declaredNamesOf(record);
  const found: ProfileModule[] = [];
  const lock = lockLookupOf(profileDir);
  for (const pkg of names) {
    const read = readInstalledModule(profileDir, pkg, lock);
    if (read.kind === 'module') {
      const spec = asText(dependencies[read.pkg]);
      found.push({
        pkg: read.pkg,
        unit: read.unit,
        version: read.version,
        ...(read.registry === undefined ? {} : { registry: read.registry }),
        local: isLocalCopySpec(profileDir, spec),
        fromRegistry: isRegistryDependencySpec(spec),
        ...(declaresDshBundle(profileDir, read.pkg) ? { shipsBundle: true } : {}),
      });
    }
  }
  return found;
}

export function createDeclarationLookup(
  profileDir: string | null,
): (unit: string) => UnitDeclarationSource | undefined {
  let roster: Map<string, string> | undefined;
  const scan = (): Map<string, string> =>
    new Map(profileModules(profileDir).map((row) => [row.unit, row.pkg]));
  return (unit) => {
    roster ??= scan();
    let pkg = roster.get(unit);
    if (pkg === undefined) {
      roster = scan();
      pkg = roster.get(unit);
    }
    if (pkg === undefined) return undefined;
    const description = moduleDescriptionOf(profileDir, pkg);
    const corePeer = moduleCorePeerOf(profileDir, pkg);
    return {
      pkg,
      declaration: moduleDeclarationOf(profileDir, pkg),
      ...(description === undefined ? {} : { description }),
      ...(corePeer === undefined ? {} : { corePeer }),
    };
  };
}

function lockLookupOf(profileDir: string | null): ReadonlyMap<string, LockEntry> | undefined {
  if (profileDir === null) return undefined;
  try {
    return lockEntryMapOf(fs.readFileSync(path.join(profileDir, 'pnpm-lock.yaml'), 'utf8'));
  } catch {
    return undefined;
  }
}

function unquoted(value: string): string {
  const quote = value.charAt(0);
  if (value.length >= 2 && (quote === '"' || quote === "'") && value.endsWith(quote)) {
    return value.slice(1, -1).trim();
  }
  return value;
}

function registryFromNpmrc(profileDir: string, pkg: string): string | undefined {
  let text: string;
  try {
    text = fs.readFileSync(path.join(profileDir, '.npmrc'), 'utf8');
  } catch {
    return undefined;
  }
  const scope = scopeOf(pkg);
  let fallback: string | undefined;
  for (const entry of npmrcEntries(text)) {
    if (scope !== null && entry.key === `${scope}:registry`) return unquoted(entry.value);
    if (entry.key === 'registry') fallback = unquoted(entry.value);
  }
  return fallback;
}

function registryOf(
  profileDir: string,
  pkg: string,
  manifest: Readonly<Record<string, unknown>>,
  lock?: ReadonlyMap<string, LockEntry> | undefined,
): string | undefined {
  const user = userRegistryOf(profileDir, pkg);
  if (user !== undefined) return user;
  const declared = asText(asRecord(manifest.publishConfig)?.registry);
  if (declared !== '') return declared;
  const recorded = packageSourceOf(profileDir, pkg);
  if (recorded !== undefined) return recorded.registry;
  const locked = (lock ?? lockLookupOf(profileDir))?.get(pkg)?.registry;
  return locked === undefined ? registryFromNpmrc(profileDir, pkg) : locked;
}

function installedManifestOf(
  profileDir: string | null,
  pkg: string,
): Readonly<Record<string, unknown>> | undefined {
  if (profileDir === null || !isPackageName(pkg)) return undefined;
  try {
    return asRecord(JSON.parse(fs.readFileSync(path.join(profileDir, 'node_modules', pkg, 'package.json'), 'utf8')));
  } catch {
    return undefined;
  }
}

export function moduleDeclarationOf(profileDir: string | null, pkg: string): unknown {
  return asRecord(asRecord(installedManifestOf(profileDir, pkg)?.['dsh'])?.['workbench']);
}

export function moduleCorePeerOf(profileDir: string | null, pkg: string): string | undefined {
  return corePeerOfManifest(installedManifestOf(profileDir, pkg));
}

export function moduleDescriptionOf(profileDir: string | null, pkg: string): string | undefined {
  const description = asText(installedManifestOf(profileDir, pkg)?.['description']).trim();
  return description === '' ? undefined : description;
}

export interface DeclarationGap {
  readonly pkg: string;
  readonly problems: readonly string[];
}

export function declarationGaps(profileDir: string | null): readonly DeclarationGap[] | undefined {
  if (profileManifestOf(profileDir) === undefined) return undefined;
  const gaps: DeclarationGap[] = [];
  for (const module of profileModules(profileDir)) {
    const problems = declarationProblemsOf(module.pkg, moduleDeclarationOf(profileDir, module.pkg));
    if (problems.length > 0) gaps.push({ pkg: module.pkg, problems });
  }
  return gaps;
}

export function declaredPluginCommands(profileDir: string | null): ReadonlyMap<string, ReadonlySet<string>> {
  const declared = new Map<string, Set<string>>();
  for (const module of profileModules(profileDir)) {
    const read = readDeclaration(module.pkg, moduleDeclarationOf(profileDir, module.pkg));
    for (const need of read.manifest?.needs ?? []) {
      if (need.kind !== 'extension') continue;
      const name = need.name.trim();
      if (name === '') continue;
      const commands = declared.get(name) ?? new Set<string>();
      for (const command of need.commands ?? []) commands.add(command);
      declared.set(name, commands);
    }
  }
  return declared;
}

export function readInstalledModule(
  profileDir: string | null,
  pkg: string,
  lock?: ReadonlyMap<string, LockEntry> | undefined,
): InstalledModule {
  if (profileDir === null || !isPackageName(pkg)) return { kind: 'unknown', pkg };
  let manifest: unknown;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(profileDir, 'node_modules', pkg, 'package.json'), 'utf8'));
  } catch (error) {
    return { kind: 'unknown', pkg, reason: readFailureOf(error) };
  }
  const record = asRecord(manifest);
  if (record === undefined) return { kind: 'unknown', pkg, reason: 'package.json 不是一份对象' };
  const declared = asRecord(asRecord(record.dsh)?.workbench);
  const unit = declared === undefined ? '' : asText(declared.unit);
  if (unit === '') return { kind: 'not-module', pkg };
  const registry = registryOf(profileDir, pkg, record, lock);
  return {
    kind: 'module',
    pkg,
    unit,
    version: asText(record.version),
    ...(registry === undefined ? {} : { registry }),
  };
}

function readFailureOf(error: unknown): string {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  if (code === 'ENOENT') return '找不到这个模块的文件';
  if (code === 'EACCES' || code === 'EPERM') return '没有权限读这个模块';
  return '这个模块的配置文件读不出来';
}

export interface UnreadableModule {
  readonly pkg: string;
  readonly reason: string;
}

export function unreadableModules(profileDir: string | null): readonly UnreadableModule[] {
  const record = profileManifestOf(profileDir);
  if (record === undefined || profileDir === null) return [];
  const declared = new Set(Object.keys(asRecord(record.dependencies) ?? {}));
  const found: UnreadableModule[] = [];
  for (const pkg of declaredNamesOf(record)) {
    if (!isPackageName(pkg) || !declared.has(pkg)) continue;
    const read = readInstalledModule(profileDir, pkg);
    if (read.kind === 'unknown') found.push({ pkg, reason: read.reason ?? '读不出来' });
  }
  return found;
}

const PACKED_ARTIFACT = /\.(?:tgz|tar\.gz|tar)$/i;

export function isPackedArtifactSpec(spec: string): boolean {
  const trimmed = spec.trim();
  const pkgPath = trimmed.startsWith('file:') ? trimmed.slice('file:'.length) : trimmed;
  return PACKED_ARTIFACT.test(pkgPath);
}

export function isLocalDependencySpec(spec: string): boolean {
  const trimmed = spec.trim();
  if (isPackedArtifactSpec(trimmed)) return false;
  return (
    trimmed.startsWith('link:') ||
    trimmed.startsWith('file:') ||
    trimmed.startsWith('./') ||
    trimmed.startsWith('../') ||
    trimmed.startsWith('/')
  );
}

const LINK_SPEC_PREFIX = 'link:';

export function isManagedLinkSpec(spec: string, versionsDir: string, baseDir: string): boolean {
  const trimmed = spec.trim();
  if (!trimmed.startsWith(LINK_SPEC_PREFIX)) return false;
  if (isGenerationPointerSpec(trimmed)) return true;
  const target = path.resolve(baseDir, trimmed.slice(LINK_SPEC_PREFIX.length));
  const root = path.resolve(versionsDir);
  if (isUnder(root, target)) return true;
  try {
    return isUnder(fs.realpathSync(root), fs.realpathSync(target));
  } catch {
    return false;
  }
}

export function isUpdatableRegistrySpec(spec: string): boolean {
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

function isUnder(root: string, target: string): boolean {
  return target === root || target.startsWith(`${root}${path.sep}`);
}

function isLocalCopySpec(profileDir: string | null, spec: string): boolean {
  const local = isLocalDependencySpec(spec);
  if (!local || profileDir === null) return local;
  return !isManagedLinkSpec(spec, path.join(workbenchRoot(), 'versions'), profileDir);
}

const NON_REGISTRY_SPEC = /^(?:git\+|git:|github:|gitlab:|bitbucket:|https?:|ssh:|workspace:)/i;

export function isRegistryDependencySpec(spec: string): boolean {
  const trimmed = spec.trim();
  if (trimmed === '') return true;
  if (isLocalDependencySpec(trimmed) || isPackedArtifactSpec(trimmed)) return false;
  return !NON_REGISTRY_SPEC.test(trimmed);
}

export function readProfilePackage(profileDir: string | null, pkg: string): ProfilePackage | undefined {
  if (profileDir === null || !isPackageName(pkg)) return undefined;
  let manifest: unknown;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(profileDir, 'node_modules', pkg, 'package.json'), 'utf8'));
  } catch {
    return undefined;
  }
  const record = asRecord(manifest);
  if (record === undefined) return undefined;
  const version = asText(record.version);
  if (version === '') return undefined;
  const registry = registryOf(profileDir, pkg, record);
  const dependencies = asRecord(profileManifestOf(profileDir)?.dependencies) ?? {};
  const local = isLocalCopySpec(profileDir, asText(dependencies[pkg]));
  return {
    pkg,
    version,
    ...(registry === undefined ? {} : { registry }),
    ...(local ? { local: true } : {}),
  };
}

export function generationMatchesInstalled(profileDir: string | null, versionDir: string): boolean {
  const version = readProfilePackage(profileDir, '@dsh-workbench/core')?.version;
  return version !== undefined && version === path.basename(versionDir);
}

export function packageVersionAt(packageRoot: string): string | undefined {
  let manifest: unknown;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
  } catch {
    return undefined;
  }
  const version = asText(asRecord(manifest)?.version);
  return version === '' ? undefined : version;
}
