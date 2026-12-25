import { join } from 'node:path';
import type { SupplySource } from '@dsh-workbench/shared';
import type {
  PluginPlanStep,
  PluginSourceOptions,
  ResolvedPluginSource,
} from '@dsh-workbench/shared';
import { hostCommandStep, npmRegistryOf, planLineOf, quoteShellArg } from '@dsh-workbench/shared/host';
import {
  currentInstallModel,
  pnpmIsolationFlags,
  toolchainOpencliDir,
  userAdapterSiteDir,
  vendorPeerLink,
  vendorPrefix,
} from '@dsh-workbench/adapter-runtime';

export type {
  PluginSourceOptions,
  ResolvedPluginSource,
} from '@dsh-workbench/shared';
export { npmRegistryOf } from '@dsh-workbench/shared/host';

function envValue(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
): { readonly ok: true; readonly value: string } | { readonly ok: false } {
  const value = env[name]?.trim();
  return value === undefined || value === '' ? { ok: false } : { ok: true, value };
}

function installOne(command: string, spec: string): ResolvedPluginSource {
  const line = `${quoteShellArg(command)} plugin install ${quoteShellArg(spec)}`;
  return { ok: true, steps: [hostCommandStep({ kind: 'run', line, category: 'finish' })], line };
}

function pluginCommandPlan(command: string, verb: string, plugin: string): ResolvedPluginSource {
  const name = plugin.trim();
  if (name === '') return { ok: false, problem: 'malformed' };
  const line = `${quoteShellArg(command)} plugin ${verb} ${quoteShellArg(name)}`;
  return { ok: true, steps: [{ kind: 'run', line }], line };
}

function adapterRemovePlan(
  plugin: string,
  packageName: string | undefined,
): ResolvedPluginSource {
  const site = plugin.trim();
  if (site === '') return { ok: false, problem: 'malformed' };
  const steps: PluginPlanStep[] = [{ kind: 'remove', path: userAdapterSiteDir(site), category: 'finish' }];
  const pkg = packageName?.trim() ?? '';
  if (pkg !== '') {
    steps.push({ kind: 'remove', path: join(vendorPrefix(), 'node_modules', pkg), category: 'finish' });
  }
  return { ok: true, steps, line: planLineOf(steps) };
}

function pluginRemovePlan(
  command: string,
  plugin: string,
  options: PluginSourceOptions,
  source: SupplySource | undefined,
): ResolvedPluginSource {
  if (currentInstallModel() !== 'adapter') return pluginCommandPlan(command, 'uninstall', plugin);
  const packageName =
    options.package?.trim() ||
    (source?.kind === 'npm' ? pluginPackageOf(source, plugin) : '');
  return adapterRemovePlan(plugin, packageName);
}

function pluginUpdateFallbackPlan(command: string, plugin: string): ResolvedPluginSource {
  return pluginCommandPlan(command, 'update', plugin);
}

function pluginPackageOf(source: SupplySource, plugin: string): string {
  if (source.kind === 'npm') {
    const pkg = source.package?.trim() ?? '';
    if (pkg !== '') return pkg;
    return plugin.trim() === '' ? '' : `opencli-plugin-${plugin.trim()}`;
  }
  if (source.kind === 'git') return source.url.trim();
  return '';
}

function npmSource(
  source: SupplySource & { kind: 'npm' },
  env: Readonly<Record<string, string | undefined>>,
  options: PluginSourceOptions,
): ResolvedPluginSource {
  const registry = npmRegistryOf(source, env);
  if (!registry.ok) return { ok: false, problem: 'env-missing', env: registry.env };

  const { command = 'opencli', plugin = '', version = 'latest', mode = 'install' } = options;
  const name = pluginPackageOf(source, plugin);
  if (name === '') return { ok: false, problem: 'malformed' };

  const prefix = vendorPrefix();
  const pnpm = process.env.DSH_WB_PNPM?.trim() || 'pnpm';
  const dirInPrefix = join(prefix, 'node_modules', name);
  const peer = vendorPeerLink();

  const steps: PluginPlanStep[] = [
    { kind: 'mkdir', path: prefix, category: 'prepare' },
    { kind: 'remove', path: peer.dir, category: 'prepare' },
    {
      kind: 'run',
      line: [
        `${pnpm} add`,
        `--dir ${quoteShellArg(prefix)}`,
        quoteShellArg(`${name}@${version}`),
        `--registry ${quoteShellArg(registry.value)}`,
        pnpmIsolationFlags(),
        `--allow-build=${quoteShellArg(name)}`,
      ].join(' '),
      category: 'install',
    },
    { kind: 'mkdir', path: peer.parent, category: 'wire' },
    { kind: 'link', target: toolchainOpencliDir(), path: peer.dir, category: 'wire' },
  ];

  if (currentInstallModel() === 'adapter') {
    const explicit = plugin.trim();
    const base = name.startsWith('@') ? name.slice(name.lastIndexOf('/') + 1) : name;
    const site = explicit !== '' ? explicit : base.startsWith('opencli-plugin-') ? base.slice('opencli-plugin-'.length) : base;
    if (site === '') return { ok: false, problem: 'malformed' };
    steps.push({ kind: 'link', target: dirInPrefix, path: userAdapterSiteDir(site), category: 'finish' });
  } else if (mode === 'install') {
    if (plugin !== '') {
      steps.push(
        hostCommandStep({
          kind: 'run',
          line: `${quoteShellArg(command)} plugin uninstall ${quoteShellArg(plugin)}`,
          optional: true,
          category: 'finish',
        }),
      );
    }
    steps.push(
      hostCommandStep({
        kind: 'run',
        line: `${quoteShellArg(command)} plugin install ${quoteShellArg(dirInPrefix)}`,
        env: { NPM_CONFIG_REGISTRY: registry.value },
        category: 'finish',
      }),
    );
  }

  return { ok: true, steps, line: planLineOf(steps) };
}

export function resolvePluginSource(
  source: SupplySource | undefined,
  env: Readonly<Record<string, string | undefined>>,
  options: PluginSourceOptions = {},
): ResolvedPluginSource {
  const command = options.command ?? 'opencli';
  if (options.mode === 'remove') return pluginRemovePlan(command, options.plugin ?? '', options, source);
  if (source === undefined) {
    if (options.mode === 'update') {
      if (currentInstallModel() === 'adapter') return { ok: false, problem: 'not-declared' };
      return pluginUpdateFallbackPlan(command, options.plugin ?? '');
    }
    return { ok: false, problem: 'not-declared' };
  }
  if (source.kind === 'builtin') return { ok: false, problem: 'not-declared' };
  if (source.kind === 'git') {
    const url = source.url.trim();
    return url === '' ? { ok: false, problem: 'malformed' } : installOne(command, url);
  }
  if (source.kind === 'npm') return npmSource(source, env, options);

  const value = source.env === undefined ? { ok: false as const } : envValue(env, source.env);
  if (value.ok) return installOne(command, value.value);
  if (source.path !== undefined && source.path.trim() !== '') return installOne(command, source.path.trim());
  return { ok: false, problem: 'env-missing', env: source.env ?? '' };
}
