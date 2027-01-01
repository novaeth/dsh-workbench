import { npmSourceOfInstall } from '../../../contract/needs.js';
import type { BinNeed, LibNeed, SupplySource } from '../../../contract/needs.js';
import type { HostOs } from '../../../contract/protocol/platform.js';
import { npmRegistryOf } from '../npm/npm-registry.js';
import { quoteShellArg } from '../../platform/ops/shell-text.js';
import { pnpmLinePrefixOf, pnpmOverrideOf } from '../../profile/pnpm-command.js';

export type NpmSource = Extract<SupplySource, { kind: 'npm' }>;

export function libInstallCommand(options: {
  readonly need: LibNeed;
  readonly source: NpmSource;
  readonly version?: string | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
  readonly prefix: string;
  readonly pnpm?: string | undefined;
}): string {
  const { need, source, version } = options;
  const pnpm = pnpmLinePrefixOf(options.pnpm ?? pnpmOverrideOf(options.env ?? process.env));
  const registry = npmRegistryOf(source, options.env ?? process.env);
  const spec = version ?? need.version ?? 'latest';
  const registryFlag = registry.ok ? ` --registry ${quoteShellArg(registry.value)}` : '';
  return `${pnpm} add --dir ${quoteShellArg(options.prefix)} ${quoteShellArg(`${need.name}@${spec}`)}${registryFlag} --allow-build=${quoteShellArg(need.name)}`;
}

export function binInstallCommand(
  need: BinNeed,
  os: HostOs,
  env: NodeJS.ProcessEnv,
  prefix: string,
): string | undefined {
  const install = need.install;
  if (install === undefined) return undefined;
  if (install.platforms !== undefined && !install.platforms.includes(os)) return undefined;
  if (install.kind === 'command') {
    const line = install.line.trim();
    return line === '' ? undefined : line;
  }
  if (install.kind === 'release') return undefined;
  const packageName = install.package.trim();
  if (packageName === '') return undefined;
  return libInstallCommand({
    prefix,
    need: { kind: 'lib', name: packageName, purpose: need.purpose },
    source: npmSourceOfInstall(install),
    env,
  });
}

export function libUninstallCommand(options: {
  readonly need: LibNeed;
  readonly prefix: string;
  readonly pnpm?: string | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
}): string {
  const pnpm = pnpmLinePrefixOf(options.pnpm ?? pnpmOverrideOf(options.env ?? process.env));
  return `${pnpm} remove --dir ${quoteShellArg(options.prefix)} ${quoteShellArg(options.need.name)}`;
}
