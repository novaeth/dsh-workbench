import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join, win32 } from 'node:path';
import { dshHome } from '../../data/data-root.js';
import type { ShellKind } from '../ops/shell-text.js';

export type EnvLayer = Readonly<Record<string, string | undefined>>;


export function inheritedEnvOf(parent: NodeJS.ProcessEnv | EnvLayer): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(parent)) {
    if (typeof value === 'string') out[key] = value;
  }
  return out;
}


export function gitCredentialEnvOf(
  parent: NodeJS.ProcessEnv | EnvLayer = process.env,
  home: string = homedir(),
): Record<string, string> {
  const env = inheritedEnvOf(parent);
  env.HOME = home;
  env.USERPROFILE = home;
  env.GIT_TERMINAL_PROMPT = '0';
  const config = join(home, '.gitconfig');
  if (existsSync(config)) env.GIT_CONFIG_GLOBAL = config;
  else delete env.GIT_CONFIG_GLOBAL;
  return env;
}


export function overlayEnvOf(
  base: EnvLayer,
  layer: EnvLayer | undefined,
): Record<string, string | undefined> {
  const merged: Record<string, string | undefined> = { ...base };
  for (const [key, value] of Object.entries(layer ?? {})) {
    if (value === undefined) delete merged[key];
    else merged[key] = value;
  }
  return merged;
}


export function envTextOf(layer: EnvLayer): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(layer)) {
    if (value !== undefined) out[key] = value;
  }
  return out;
}


export function pathWithBinsOf(
  parentPath: string | undefined,
  bins: readonly string[],
  separator: string = delimiter,
): string {
  const parts = (parentPath ?? '').split(separator).filter((part) => part !== '' && !bins.includes(part));
  return [...bins, ...parts].join(separator);
}


export function pathKeyOf(env: Readonly<Record<string, string | undefined>>): string {
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === 'path') return key;
  }
  return 'PATH';
}

function existingPointer(realHome: string, name: string): string | undefined {
  const file = join(realHome, name);
  return existsSync(file) ? file : undefined;
}

function homeEnvOf(home: string): Record<string, string> {
  if (!/^[A-Za-z]:[\\/]/.test(home)) return { USERPROFILE: home };
  const root = win32.parse(home).root;
  return {
    USERPROFILE: home,
    HOMEDRIVE: root.replace(/[\\/]+$/, ''),
    HOMEPATH: `\\${home.slice(root.length)}`,
  };
}


export function productHomeEnv(home: string): Record<string, string> {
  return { ...homeEnvOf(home), HOME: home };
}

export interface ProductEnvInput {
  readonly runtimeRoot: string;
  readonly home?: string | undefined;
  readonly realHome?: string | undefined;
}

function pnpmDirsOf(root: string): Record<string, string> {
  const dirs: Record<string, string> = {
    store_dir: join(root, 'pnpm-store'),
    cache_dir: join(root, 'pnpm-cache'),
    state_dir: join(root, 'pnpm-state'),
  };
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(dirs)) {
    env[`npm_config_${key}`] = value;
    env[`pnpm_config_${key}`] = value;
  }
  return env;
}


export function productEnvOf(input: ProductEnvInput): Record<string, string> {
  const runtimeRoot = input.runtimeRoot;
  const realHome = input.realHome ?? homedir();
  const home = input.home ?? join(runtimeRoot, 'home');
  const env: Record<string, string> = {
    ...productHomeEnv(home),
    DSH_HOME: dshHome(),
    DSH_WORKBENCH_HOME: runtimeRoot,
    npm_config_cache: join(runtimeRoot, 'npm-cache'),
    NPM_CONFIG_CACHE: join(runtimeRoot, 'npm-cache'),
    npm_config_logs_dir: join(runtimeRoot, 'npm-logs'),
    ...pnpmDirsOf(runtimeRoot),
    npm_config_update_notifier: 'false',
    npm_config_fund: 'false',
    NO_UPDATE_NOTIFIER: '1',
  };
  const npmrc = existingPointer(realHome, '.npmrc');
  if (npmrc !== undefined) env['NPM_CONFIG_USERCONFIG'] = npmrc;
  const gitconfig = existingPointer(realHome, '.gitconfig');
  if (gitconfig !== undefined) env['GIT_CONFIG_GLOBAL'] = gitconfig;
  return env;
}

export interface UnitEnvInput extends ProductEnvInput {
  readonly unitRoot: string;
}


export function unitEnvOf(input: UnitEnvInput): Record<string, string> {
  const unitRoot = input.unitRoot;
  return {
    ...productEnvOf({ ...input, home: join(unitRoot, 'home') }),
    npm_config_cache: join(unitRoot, 'npm-cache'),
    NPM_CONFIG_CACHE: join(unitRoot, 'npm-cache'),
    npm_config_logs_dir: join(unitRoot, 'npm-logs'),
    ...pnpmDirsOf(unitRoot),
  };
}

export interface BootstrapEnvInput {
  readonly root: string;
  readonly realHome: string;
  readonly shellKind: ShellKind;
  readonly parent?: NodeJS.ProcessEnv | EnvLayer | undefined;
  readonly path?: string | undefined;
}


export function bootstrapEnvOf(input: BootstrapEnvInput): Record<string, string> {
  const env = inheritedEnvOf(input.parent ?? process.env);
  if (input.path !== undefined) env[pathKeyOf(env)] = input.path;
  const home = join(input.root, 'home');
  env['HOME'] = home;
  if (input.shellKind === 'pwsh') Object.assign(env, homeEnvOf(home));
  const userConfig = existingPointer(input.realHome, '.npmrc');
  if (userConfig !== undefined) env['NPM_CONFIG_USERCONFIG'] = userConfig;
  const cache = join(input.root, 'npm-cache');
  env['npm_config_cache'] = cache;
  env['NPM_CONFIG_CACHE'] = cache;
  Object.assign(env, pnpmDirsOf(input.root));
  env['NO_COLOR'] = '1';
  env['TERM'] = 'dumb';
  return env;
}


export function promptlessGitEnvOf(platform: NodeJS.Platform = process.platform): Record<string, string> {
  const shared = {
    GIT_TERMINAL_PROMPT: '0',
    SSH_ASKPASS_REQUIRE: 'never',
    GCM_INTERACTIVE: 'never',
    GIT_SSH_COMMAND: 'ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new',
  };
  if (platform === 'win32') return shared;
  return { ...shared, GIT_ASKPASS: '/usr/bin/false', SSH_ASKPASS: '/usr/bin/false' };
}


export function promptlessProcessEnvOf(
  parent: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
): Record<string, string> {
  const env = { ...inheritedEnvOf(parent), ...promptlessGitEnvOf(platform) };
  if (platform === 'win32') {
    delete env['GIT_ASKPASS'];
    delete env['SSH_ASKPASS'];
  }
  return env;
}
