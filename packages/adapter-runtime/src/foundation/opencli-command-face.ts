import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { cmdNameOf } from '@dsh-workbench/shared/host-internal/platform';
import {
  readJsonObject,
  runtimeLayoutAtOf,
  runtimeLayoutOf,
  type RuntimeLayout,
} from '@dsh-workbench/shared/host-internal/runtime';
import { builtinCommandsOf } from '@dsh-workbench/shared/host-internal/supply';
import { OPENCLI_CATALOG_ENV, OPENCLI_NPM_PACKAGE } from './opencli-identity.js';

export const OPENCLI_MANIFEST_FILE = 'opencli-plugin.json';

export interface OpencliPathOptions {
  readonly root?: string | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
  readonly platform?: NodeJS.Platform | undefined;
}

export interface OpencliRuntimePaths extends RuntimeLayout {
  readonly root: string;
  readonly home: string;
  readonly pluginsDir: string;
  readonly libsPrefix: string;
  readonly libsBinDir: string;
  readonly binDir: string;
  readonly bin: string;
  readonly toolchainDir: string;
  readonly toolchainNodeModules: string;
  readonly toolchainPackageDir: string;
  readonly catalogPath: string;
  readonly sitesDir: string;
  readonly siteDirOf: (site: string) => string;
  readonly sessionStateDir: string;
  readonly gitPluginsDir: string;
  readonly gitPluginDirOf: (site: string) => string;
}

export interface OpencliCatalog {
  readonly commands: ReadonlyMap<string, readonly string[]>;
}

export interface OpencliUserSite {
  readonly name: string;
  readonly version: string;
  readonly dir: string;
  readonly commands: readonly string[];
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === '' ? undefined : trimmed;
}

function rootOf(given: string | undefined, fallback: string): string {
  return given === undefined || given.trim() === '' ? fallback : given;
}

function catalogPathOf(env: NodeJS.ProcessEnv, toolchainPackageDir: string): string {
  const override = nonEmpty(env[OPENCLI_CATALOG_ENV]);
  return override ?? join(toolchainPackageDir, 'cli-manifest.json');
}

export function opencliRuntimePathsOf(options: OpencliPathOptions = {}): OpencliRuntimePaths {
  const root = rootOf(options.root, runtimeLayoutOf('opencli').root);
  const layout = runtimeLayoutAtOf(root);
  const home = layout.home;
  const sitesDir = join(home, '.opencli', 'clis');
  const gitPluginsDir = join(root, 'plugins-git');
  const binDir = join(root, 'bin');
  const toolchainDir = join(root, 'toolchain');
  const toolchainNodeModules = join(toolchainDir, 'node_modules');
  const toolchainPackageDir = join(toolchainNodeModules, ...OPENCLI_NPM_PACKAGE.split('/'));
  return {
    ...layout,
    root,
    home,
    pluginsDir: layout.vendorPrefix,
    binDir,
    bin: join(binDir, cmdNameOf('opencli', options.platform)),
    toolchainDir,
    toolchainNodeModules,
    toolchainPackageDir,
    catalogPath: catalogPathOf(options.env ?? process.env, toolchainPackageDir),
    sitesDir,
    siteDirOf: (site) => join(sitesDir, site),
    sessionStateDir: join(root, 'state', 'sessions'),
    gitPluginsDir,
    gitPluginDirOf: (site) => join(gitPluginsDir, site),
  };
}

export function opencliCatalogPathOf(env: NodeJS.ProcessEnv = process.env): string {
  return opencliRuntimePathsOf({ env }).catalogPath;
}

export function opencliCatalogOf(file: string = opencliCatalogPathOf()): OpencliCatalog {
  return { commands: builtinCommandsOf(file) };
}

export function opencliSiteCommandsOf(dir: string): readonly string[] {
  if (!(statSync(dir, { throwIfNoEntry: false })?.isDirectory() ?? false)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith('.js') && !file.endsWith('.d.js') && !file.endsWith('.test.js'))
    .map((file) => file.slice(0, -3))
    .filter((name) => name !== 'index' && !name.startsWith('_'))
    .sort();
}

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

export function opencliInstalledSitesOf(options: OpencliPathOptions = {}): readonly OpencliUserSite[] {
  const paths = opencliRuntimePathsOf(options);
  const sitesDir = paths.sitesDir;
  if (!existsSync(sitesDir)) return [];
  const sites: OpencliUserSite[] = [];
  for (const entry of readdirSync(sitesDir)) {
    if (entry.startsWith('.')) continue;
    const dir = paths.siteDirOf(entry);
    if (!(statSync(dir, { throwIfNoEntry: false })?.isDirectory() ?? false)) continue;
    const manifest = readJsonObject(join(dir, OPENCLI_MANIFEST_FILE));
    const name = textOf(manifest?.['name']) ?? entry;
    const version =
      textOf(manifest?.['version']) ??
      textOf(readJsonObject(join(dir, 'package.json'))?.['version']) ??
      '';
    sites.push({ name, version, dir, commands: opencliSiteCommandsOf(dir) });
  }
  return sites.sort((left, right) => left.name.localeCompare(right.name));
}
