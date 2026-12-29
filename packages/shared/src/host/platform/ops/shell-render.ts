import { existsSync } from 'node:fs';
import { join, win32 } from 'node:path';
import type { PluginPlanStep } from '../../../contract/plugin-source.js';
import type { ShellKind } from './shell-text.js';
import { quoteShellArgFor, shellKindOf } from './shell-text.js';

export interface ShellInvocation {
  readonly file: string;
  readonly args: readonly string[];
}

export interface PowershellFileOptions {
  readonly platform?: NodeJS.Platform;
  readonly pathValue?: string | undefined;
  readonly exists?: (file: string) => boolean;
}

const QUOTED_HEAD = /^\s*['"]/;

const PLAN_SEPARATOR: Record<ShellKind, string> = { posix: ' && ', pwsh: '; ' };

const POWERSHELL_CANDIDATES: ReadonlyArray<readonly [string, string]> = [
  ['pwsh.exe', 'pwsh'],
  ['powershell.exe', 'powershell.exe'],
];


export function powershellFileOf(options: PowershellFileOptions = {}): string {
  const platform = options.platform ?? process.platform;
  if (platform !== 'win32') return 'pwsh';
  const pathValue = options.pathValue ?? process.env['PATH'] ?? '';
  const exists = options.exists ?? existsSync;
  const dirs = pathValue
    .split(win32.delimiter)
    .map((dir) => dir.replace(/^"(.*)"$/u, '$1'))
    .filter((dir) => dir !== '');
  for (const [exe, file] of POWERSHELL_CANDIDATES) {
    if (dirs.some((dir) => exists(win32.join(dir, exe)))) return file;
  }
  return 'pwsh';
}

export function callOperatorOf(kind: ShellKind, script: string): string {
  if (kind !== 'pwsh' || !QUOTED_HEAD.test(script)) return script;
  return `& ${script}`;
}


export function invocationOf(kind: ShellKind, script: string, options: PowershellFileOptions = {}): ShellInvocation {
  return kind === 'pwsh'
    ? { file: powershellFileOf(options), args: ['-NoProfile', '-NonInteractive', '-Command', callOperatorOf('pwsh', script)] }
    : { file: 'bash', args: ['-c', script] };
}

export function quotedArgvLine(argv: readonly string[], platform: NodeJS.Platform = process.platform): string {
  return argv.map((one) => quoteShellArgFor(one, platform)).join(' ');
}


export function launcherPathOf(binDir: string, platform: NodeJS.Platform = process.platform): string {
  return join(binDir, platform === 'win32' ? 'dsh-workbench.cmd' : 'dsh-workbench');
}


export function launcherInvocationOf(
  binDir: string,
  args: readonly string[],
  platform: NodeJS.Platform = process.platform,
  comspec: string | undefined = process.env.ComSpec,
): ShellInvocation {
  const file = launcherPathOf(binDir, platform);
  if (platform !== 'win32') return { file, args: [...args] };
  return { file: comspec ?? 'cmd.exe', args: ['/d', '/c', file, ...args] };
}

export function quotedLineOf(invocation: ShellInvocation, platform: NodeJS.Platform = process.platform): string {
  return quotedArgvLine([invocation.file, ...invocation.args], platform);
}


export function dirLinkTypeOf(kind: ShellKind): 'junction' | 'dir' {
  return kind === 'pwsh' ? 'junction' : 'dir';
}

function displayEnvOf(
  env: Readonly<Record<string, string>> | undefined,
  platform: NodeJS.Platform,
): string {
  if (env === undefined) return '';
  const entries = Object.entries(env);
  if (entries.length === 0) return '';
  const quote = (value: string): string => quoteShellArgFor(value, platform);
  return shellKindOf(platform) === 'pwsh'
    ? entries.map(([name, value]) => `$env:${name}=${quote(value)}; `).join('')
    : entries.map(([name, value]) => `${name}=${quote(value)} `).join('');
}

function displayRunOf(
  step: Extract<PluginPlanStep, { readonly kind: 'run' }>,
  platform: NodeJS.Platform,
): string {
  return `${displayEnvOf(step.env, platform)}${callOperatorOf(shellKindOf(platform), step.line)}`;
}


export function planStepText(step: PluginPlanStep, platform: NodeJS.Platform = process.platform): string {
  const quote = (value: string): string => quoteShellArgFor(value, platform);
  if (step.kind === 'run') return displayRunOf(step, platform);
  if (step.kind === 'remove') {
    return platform === 'win32'
      ? `Remove-Item -Recurse -Force ${quote(step.path)}`
      : `rm -rf ${quote(step.path)}`;
  }
  if (step.kind === 'mkdir') {
    return platform === 'win32' ? `New-Item -ItemType Directory -Force ${quote(step.path)}` : `mkdir -p ${quote(step.path)}`;
  }
  if (step.kind === 'link') {
    return platform === 'win32'
      ? `Remove-Item -Recurse -Force ${quote(step.path)} -ErrorAction SilentlyContinue; New-Item -ItemType Junction -Path ${quote(step.path)} -Target ${quote(step.target)}`
      : `rm -rf ${quote(step.path)} && ln -s ${quote(step.target)} ${quote(step.path)}`;
  }
  return platform === 'win32'
    ? `Copy-Item -Recurse -Force ${quote(step.from)} ${quote(step.to)}`
    : `cp -R ${quote(step.from)}/. ${quote(step.to)}/`;
}


export function planLineOf(steps: readonly PluginPlanStep[], platform: NodeJS.Platform = process.platform): string {
  return steps
    .map((step) => planStepText(step, platform))
    .join(PLAN_SEPARATOR[shellKindOf(platform)]);
}
