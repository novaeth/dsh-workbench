import fs from 'node:fs';
import path from 'node:path';
import type { DshHostContext } from '../../../api/dsh.js';
import { optionalOf } from '../../../lib/optional.js';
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

function stringsOf(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export interface UnitDeclarationSource {
  readonly pkg: string;
  readonly declaration: unknown;
  readonly description?: string;
  readonly corePeer?: string;
}

/**
 * 这份 profile 的宿主上下文里那一份目录；没配 profile 时为 null。
 * @param ctx 宿主上下文。
 * @returns profile 根目录，或 null。
 */
export function profileDirOf(ctx: DshHostContext): string | null {
  const profile = ctx.get('profileContext');
  const dir = typeof profile?.dir === 'string' ? profile.dir.trim() : '';
  return dir === '' ? null : dir;
}

function manifestPathOf(profileDir: string, pkg: string): string {
  return path.join(profileDir, 'node_modules', pkg, 'package.json');
}

function readFailureOf(error: unknown): string {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  if (code === 'ENOENT') return '找不到这个模块的文件';
  if (code === 'EACCES' || code === 'EPERM') return '没有权限读这个模块';
  return '这个模块的配置文件读不出来';
}

interface ManifestRead {
  readonly manifest: Readonly<Record<string, unknown>> | undefined;
  readonly reason: string | undefined;
}

function readManifestAt(file: string): ManifestRead {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    return { manifest: undefined, reason: readFailureOf(error) };
  }
  const manifest = asRecord(raw);
  return manifest === undefined
    ? { manifest: undefined, reason: 'package.json 不是一份对象' }
    : { manifest, reason: undefined };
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

function compatibilityAt(file: string): Readonly<Record<string, readonly string[]>> {
  const record = readJsonObject(file);
  if (record === undefined) return {};
  const out: Record<string, readonly string[]> = {};
  for (const [key, value] of Object.entries(record)) {
    if (!Array.isArray(value)) continue;
    const versions = value.filter((item): item is string => typeof item === 'string');
    if (versions.length > 0) out[key] = versions;
  }
  return out;
}

function declaredNamesOf(record: Readonly<Record<string, unknown>>): string[] {
  const bundles = stringsOf(asRecord(asRecord(record.dsh)?.profile)?.bundles);
  const dependencies = asRecord(record.dependencies) ?? {};
  return [...new Set([...bundles, ...Object.keys(dependencies)])];
}

export interface UnreadableModule {
  readonly pkg: string;
  readonly reason: string;
}

export interface DeclarationGap {
  readonly pkg: string;
  readonly problems: readonly string[];
}

export interface RuntimeIncompatibility {
  readonly requirements: Readonly<Record<string, string>>;
  readonly runtimeVersion: string;
}

/**
 * profile 里某一个包在这次扫描里的全部结论：清单原文、模块身份、来源与声明。
 * 同一份 `package.json` 一次扫描只读一次，派生值都从这里取。
 */
export interface InstalledPackage {
  readonly pkg: string;
  readonly manifest: Readonly<Record<string, unknown>> | undefined;
  readonly unit: string;
  readonly version: string;
  readonly registry: string | undefined;
  readonly declaration: unknown;
  readonly description: string | undefined;
  readonly corePeer: string | undefined;
  readonly shipsBundle: boolean;
  readonly spec: string;
  readonly local: boolean;
  readonly fromRegistry: boolean;
  readonly module: InstalledModule;
  readonly profilePackage: ProfilePackage | undefined;
  readonly problems: readonly string[];
}

/**
 * 「这份 profile 里装了哪些工作台模块」这一个概念的入口：一次扫描给出清单、读不出来的、
 * 声明有缺的、声明过的插件命令，以及按包名的所有派生值。
 */
export interface InstalledRoster {
  readonly profileDir: string | null;
  readonly manifest: Readonly<Record<string, unknown>> | undefined;
  readonly compatibility: Readonly<Record<string, readonly string[]>>;
  readonly declaresPackage: (pkg: string) => boolean;
  readonly modules: () => readonly ProfileModule[];
  readonly unreadable: () => readonly UnreadableModule[];
  readonly gaps: () => readonly DeclarationGap[] | undefined;
  readonly pluginCommands: () => ReadonlyMap<string, ReadonlySet<string>>;
  readonly packageOf: (pkg: string) => InstalledPackage;
  readonly incompatibleOf: (pkg: string, dshVersion?: string | undefined) => RuntimeIncompatibility | undefined;
}

function readPackage(
  profileDir: string | null,
  pkg: string,
  dependencies: Readonly<Record<string, unknown>>,
  lock: ReadonlyMap<string, LockEntry> | undefined,
): InstalledPackage {
  const spec = asText(dependencies[pkg]);
  const fromRegistry = isRegistryDependencySpec(spec);
  if (profileDir === null || !isPackageName(pkg)) {
    return {
      pkg,
      manifest: undefined,
      unit: '',
      version: '',
      registry: undefined,
      declaration: undefined,
      description: undefined,
      corePeer: undefined,
      shipsBundle: false,
      spec,
      local: false,
      fromRegistry,
      module: { kind: 'unknown', pkg },
      profilePackage: undefined,
      problems: [],
    };
  }
  const read = readManifestAt(manifestPathOf(profileDir, pkg));
  const manifest = read.manifest;
  const dsh = asRecord(manifest?.dsh);
  const declaration = asRecord(dsh?.workbench);
  const unit = declaration === undefined ? '' : asText(declaration.unit);
  const version = asText(manifest?.version);
  const registry = manifest === undefined ? undefined : registryOf(profileDir, pkg, manifest, lock);
  const local = isLocalCopySpec(profileDir, spec);
  const description = asText(manifest?.['description']).trim();
  const module: InstalledModule =
    read.reason !== undefined
      ? { kind: 'unknown', pkg, reason: read.reason }
      : unit === ''
        ? { kind: 'not-module', pkg }
        : {
            kind: 'module',
            pkg,
            unit,
            version,
            ...(registry === undefined ? {} : { registry }),
          };
  return {
    pkg,
    manifest,
    unit,
    version,
    registry,
    declaration,
    description: description === '' ? undefined : description,
    corePeer: corePeerOfManifest(manifest),
    shipsBundle: dsh !== undefined && 'bundle' in dsh,
    spec,
    local,
    fromRegistry,
    module,
    profilePackage:
      manifest === undefined || version === ''
        ? undefined
        : {
            pkg,
            version,
            ...(registry === undefined ? {} : { registry }),
            ...(local ? { local: true } : {}),
          },
    problems: declaration === undefined ? [] : declarationProblemsOf(pkg, declaration),
  };
}

/**
 * 扫一份 profile 的已装清单。
 * @param profileDir profile 根目录；null 表示没有 profile。
 * @returns 一次扫描的清单入口：派生值只读一次文件，同一次扫描内复用。
 */
export function rosterOf(profileDir: string | null): InstalledRoster {
  let lock: ReadonlyMap<string, LockEntry> | undefined;
  const lockNow = (): ReadonlyMap<string, LockEntry> | undefined => {
    lock ??= profileDir === null ? undefined : lockLookupOf(profileDir);
    return lock;
  };
  let manifest: Readonly<Record<string, unknown>> | undefined;
  let manifestRead = false;
  const manifestNow = (): Readonly<Record<string, unknown>> | undefined => {
    if (!manifestRead) {
      manifestRead = true;
      manifest = profileDir === null ? undefined : readManifestAt(path.join(profileDir, 'package.json')).manifest;
    }
    return manifest;
  };
  const dependenciesNow = (): Readonly<Record<string, unknown>> => asRecord(manifestNow()?.dependencies) ?? {};
  let compatibility: Readonly<Record<string, readonly string[]>> | undefined;
  const compatibilityNow = (): Readonly<Record<string, readonly string[]>> => {
    compatibility ??=
      profileDir === null ? {} : compatibilityAt(path.join(profileDir, 'compatibility.json'));
    return compatibility;
  };
  const cache = new Map<string, InstalledPackage>();
  const packageOf = (pkg: string): InstalledPackage => {
    const hit = cache.get(pkg);
    if (hit !== undefined) return hit;
    const one = readPackage(profileDir, pkg, dependenciesNow(), lockNow());
    cache.set(pkg, one);
    return one;
  };
  let rows: readonly ProfileModule[] | undefined;
  const modules = (): readonly ProfileModule[] => {
    if (rows !== undefined) return rows;
    const found: ProfileModule[] = [];
    const declared = manifestNow();
    if (declared !== undefined) {
      for (const pkg of declaredNamesOf(declared)) {
        const one = packageOf(pkg);
        if (one.module.kind !== 'module') continue;
        found.push({
          pkg: one.pkg,
          unit: one.module.unit,
          version: one.module.version,
          ...(one.registry === undefined ? {} : { registry: one.registry }),
          local: one.local,
          fromRegistry: one.fromRegistry,
          ...(one.shipsBundle ? { shipsBundle: true } : {}),
        });
      }
    }
    rows = found;
    return rows;
  };
  const declaresPackage = (pkg: string): boolean => {
    const declared = manifestNow();
    if (declared === undefined) return false;
    if (typeof asRecord(declared.dependencies)?.[pkg] === 'string') return true;
    const bundles = asRecord(asRecord(declared.dsh)?.profile)?.bundles;
    return Array.isArray(bundles) && bundles.includes(pkg);
  };
  return {
    profileDir,
    get manifest() {
      return manifestNow();
    },
    get compatibility() {
      return compatibilityNow();
    },
    declaresPackage,
    modules,
    unreadable(): readonly UnreadableModule[] {
      const declaredManifest = manifestNow();
      if (declaredManifest === undefined) return [];
      const dependencies = new Set(Object.keys(asRecord(declaredManifest.dependencies) ?? {}));
      const found: UnreadableModule[] = [];
      for (const pkg of declaredNamesOf(declaredManifest)) {
        if (!isPackageName(pkg) || !dependencies.has(pkg)) continue;
        const one = packageOf(pkg);
        if (one.module.kind === 'unknown') found.push({ pkg, reason: one.module.reason ?? '读不出来' });
      }
      return found;
    },
    gaps(): readonly DeclarationGap[] | undefined {
      if (manifestNow() === undefined) return undefined;
      const gaps: DeclarationGap[] = [];
      for (const row of modules()) {
        const problems = packageOf(row.pkg).problems;
        if (problems.length > 0) gaps.push({ pkg: row.pkg, problems });
      }
      return gaps;
    },
    pluginCommands(): ReadonlyMap<string, ReadonlySet<string>> {
      const declared = new Map<string, Set<string>>();
      for (const row of modules()) {
        const read = readDeclaration(row.pkg, packageOf(row.pkg).declaration);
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
    },
    packageOf,
    incompatibleOf(pkg: string, dshVersion?: string | undefined): RuntimeIncompatibility | undefined {
      const one = packageOf(pkg);
      if (one.manifest === undefined) return undefined;
      const requirements = dshRequirementsOf({
        name: typeof one.manifest.name === 'string' ? one.manifest.name : pkg,
        engines: asRecord(one.manifest.engines),
        peerDependencies: asRecord(one.manifest.peerDependencies),
      });
      const unmet = dshUnsatisfiedOf({ requirements, dshVersion });
      if (unmet === undefined || unmet.length === 0) return undefined;
      const exempt = one.version === '' ? undefined : compatibilityNow()[`${pkg}@${one.version}`];
      if (exempt !== undefined && dshVersion !== undefined && exempt.includes(dshVersion)) return undefined;
      const byName: Record<string, string> = {};
      for (const item of unmet) byName[item.source === 'engines' ? 'engines.dsh' : (item.peer ?? item.pkg)] = item.range;
      return { requirements: byName, runtimeVersion: dshVersion ?? '' };
    },
  };
}

/**
 * 按 unit 找已装模块的声明来源；名单每次现扫，热装不用等重启。
 * @param profileDir profile 根目录。
 * @returns unit → 声明来源的查表；查不到时为 undefined。
 */
export function createDeclarationLookup(
  profileDir: string | null,
): (unit: string) => UnitDeclarationSource | undefined {
  let roster = rosterOf(profileDir);
  const hit = (one: InstalledRoster, unit: string): InstalledPackage | undefined => {
    const row = one.modules().find((item) => item.unit === unit);
    return row === undefined ? undefined : one.packageOf(row.pkg);
  };
  return (unit) => {
    let found = hit(roster, unit);
    if (found === undefined) {
      roster = rosterOf(profileDir);
      found = hit(roster, unit);
    }
    if (found === undefined) return undefined;
    return {
      pkg: found.pkg,
      declaration: found.declaration,
      ...optionalOf('description', found.description),
      ...optionalOf('corePeer', found.corePeer),
    };
  };
}

/**
 * 已装模块一共声明了哪些插件命令（合成插件工具时按它去重）。
 * @param profileDir profile 根目录。
 * @returns 插件名 → 命令集合；读不到清单时为空表。
 */
export function declaredPluginCommands(profileDir: string | null): ReadonlyMap<string, ReadonlySet<string>> {
  return rosterOf(profileDir).pluginCommands();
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

/**
 * 正在跑的这一代是否就是 profile 里已装的那版工作台。
 * @param profileDir profile 根目录。
 * @param versionDir 正在跑的那一代目录（末段是版本号）。
 * @returns 已装版本与目录末段一致时为 true。
 */
export function generationMatchesInstalled(profileDir: string | null, versionDir: string): boolean {
  const version = rosterOf(profileDir).packageOf('@dsh-workbench/core').profilePackage?.version;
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
