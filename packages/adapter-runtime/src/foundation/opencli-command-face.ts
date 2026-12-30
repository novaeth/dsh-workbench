import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readJsonObject, runtimeLayoutOf } from '@dsh-workbench/shared/host-internal/runtime';
import { builtinCommandsOf } from '@dsh-workbench/shared/host-internal/supply';
import { OPENCLI_CATALOG_ENV, OPENCLI_NPM_PACKAGE } from './opencli-identity.js';

export const OPENCLI_MANIFEST_FILE = 'opencli-plugin.json';

export interface OpencliPathOptions {
  readonly root?: string | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
}

export interface OpencliRuntimePaths {
  readonly root: string;
  readonly home: string;
  readonly toolchainDir: string;
  readonly catalogPath: string;
  readonly sitesDir: string;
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

function toolchainDirOf(root: string): string {
  return join(root, 'toolchain', 'node_modules', ...OPENCLI_NPM_PACKAGE.split('/'));
}

function catalogPathOf(env: NodeJS.ProcessEnv, toolchainDir: string): string {
  const override = nonEmpty(env[OPENCLI_CATALOG_ENV]);
  return override ?? join(toolchainDir, 'cli-manifest.json');
}

export function opencliRuntimePathsOf(options: OpencliPathOptions = {}): OpencliRuntimePaths {
  const layout = runtimeLayoutOf('opencli');
  const root = rootOf(options.root, layout.root);
  const home = join(root, 'home');
  const toolchainDir = toolchainDirOf(root);
  const env = options.env ?? process.env;
  return {
    root,
    home,
    toolchainDir,
    catalogPath: catalogPathOf(env, toolchainDir),
    sitesDir: join(home, '.opencli', 'clis'),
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
  const sitesDir = opencliRuntimePathsOf(options).sitesDir;
  if (!existsSync(sitesDir)) return [];
  const sites: OpencliUserSite[] = [];
  for (const entry of readdirSync(sitesDir)) {
    if (entry.startsWith('.')) continue;
    const dir = join(sitesDir, entry);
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
