import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { parse } from 'yaml';
import { splitShellLine } from '../platform/ops/shell-text.js';
import { readJsonObject } from '../runtime/fs/read-json.js';
import { runtimeNodePath } from '../runtime/desktop-runtime.js';
import { majorOf } from '../runtime/version/version.js';
import { quoteShellArg } from '../platform/ops/shell-text.js';

export interface PnpmCommand {
  readonly command: string;
  readonly args: readonly string[];
  readonly storeDir?: string | undefined;
}

function modulesOf(profileDir: string): Readonly<Record<string, unknown>> {
  try {
    const raw = readFileSync(join(profileDir, 'node_modules', '.modules.yaml'), 'utf8');
    const modules = parse(raw) as unknown;
    return typeof modules === 'object' && modules !== null ? (modules as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function sameMajor(left: string, right: string): boolean {
  const a = majorOf(left);
  return a !== undefined && a === majorOf(right);
}

function storeRootOf(storeDir: string): string {
  return storeDir.replace(/\/v\d+$/u, '');
}

export function bundledPnpmOf(execPath: string, wanted: string): string | undefined {
  if (wanted === '') return undefined;
  const candidate = join(dirname(execPath), '..', '..', 'pnpm', 'bin', 'pnpm.cjs');
  if (!existsSync(candidate)) return undefined;
  const manifest = readJsonObject(join(dirname(candidate), '..', 'package.json'));
  const bundled = typeof manifest?.['version'] === 'string' ? manifest['version'] : '';
  return sameMajor(bundled, wanted) ? candidate : undefined;
}

function configuredCommand(env: NodeJS.ProcessEnv): PnpmCommand | undefined {
  const configured = env.DSH_WB_PNPM?.trim();
  if (configured === undefined || configured === '') return undefined;
  const [command, ...args] = splitShellLine(configured);
  return command === undefined ? undefined : { command, args };
}

export function profilePnpmCommand(profileDir: string, env: NodeJS.ProcessEnv = process.env): PnpmCommand {
  const modules = modulesOf(profileDir);
  const storeDir = typeof modules['storeDir'] === 'string' ? modules['storeDir'].trim() : '';
  const withStore = (command: PnpmCommand): PnpmCommand =>
    storeDir === '' ? command : { ...command, storeDir: storeRootOf(storeDir) };
  const manager = typeof modules['packageManager'] === 'string' ? modules['packageManager'].trim() : '';
  const configured = configuredCommand(env);
  if (configured !== undefined) return withStore(configured);
  const fallback = { command: 'pnpm', args: [] };
  if (manager === '') return withStore(fallback);
  const version = manager.startsWith('pnpm@') ? manager.slice('pnpm@'.length) : '';
  const corepackHome = env.COREPACK_HOME?.trim() || join(homedir(), '.cache', 'node', 'corepack');
  const cached = version === '' ? undefined : join(corepackHome, 'v1', 'pnpm', version, 'bin', 'pnpm.cjs');
  const node = runtimeNodePath();
  const pnpmCjs = (cached !== undefined && existsSync(cached) ? cached : undefined) ?? bundledPnpmOf(node, version);
  if (pnpmCjs !== undefined) return withStore({ command: node, args: [pnpmCjs] });
  if (configured !== undefined) return withStore(fallback);
  return withStore({ command: 'corepack', args: [manager] });
}

export interface ProfilePnpmLine {
  readonly verb: 'add' | 'install' | 'remove';
  readonly mode?: string | undefined;
  readonly packages?: readonly string[] | undefined;
  readonly saveExact?: boolean | undefined;
  readonly registry?: string | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
}

export function profilePnpmLineOf(profileDir: string, call: ProfilePnpmLine): string {
  const pnpm = profilePnpmCommand(profileDir, call.env);
  const prefix = [pnpm.command, ...pnpm.args].map(quoteShellArg).join(' ');
  const store = pnpm.storeDir === undefined ? '' : ` --store-dir ${quoteShellArg(pnpm.storeDir)}`;
  const dir = quoteShellArg(profileDir);
  const packages = (call.packages ?? []).map(quoteShellArg).join(' ');
  if (call.verb === 'install') {
    const mode = call.mode === undefined ? '' : ` ${call.mode}`;
    return `${prefix} install${mode} --dir ${dir}${store}`;
  }
  if (call.verb === 'add') {
    const saveExact = call.saveExact === true ? ' --save-exact' : '';
    const registry = call.registry === undefined ? '' : ` --registry ${quoteShellArg(call.registry)}`;
    return `${prefix} add --dir ${dir}${packages === '' ? '' : ` ${packages}`}${saveExact}${store}${registry}`;
  }
  return `${prefix} remove --dir ${dir}${store}${packages === '' ? '' : ` ${packages}`}`;
}
