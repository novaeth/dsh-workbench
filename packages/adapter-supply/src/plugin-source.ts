import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { SupplySource } from '@dsh-workbench/shared';
import type {
  PluginPlanStep,
  PluginSourceOptions,
  ResolvedPluginSource,
} from '@dsh-workbench/shared';
import { hostCommandStep, npmRegistryOf, planLineOf, pluginManifestOf, quoteShellArg } from '@dsh-workbench/shared/host';
import {
  OPENCLI_MANIFEST_FILE,
  currentInstallModel,
  gitPluginDir,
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
  options: PluginSourceOptions,
  source: SupplySource | undefined,
): ResolvedPluginSource {
  const site = plugin.trim();
  if (site === '') return { ok: false, problem: 'malformed' };
  const steps: PluginPlanStep[] = [{ kind: 'remove', path: userAdapterSiteDir(site), category: 'finish' }];
  if (source?.kind === 'npm') {
    const pkg = options.package?.trim() || pluginPackageOf(source, site);
    if (pkg !== '') {
      steps.push({ kind: 'remove', path: join(vendorPrefix(), 'node_modules', pkg), category: 'finish' });
    }
  } else if (source?.kind === 'git') {
    steps.push({ kind: 'remove', path: gitPluginDir(site), category: 'finish' });
  } else if (source?.kind !== 'local') {
    const pkg = options.package?.trim() ?? '';
    if (pkg !== '') {
      steps.push({ kind: 'remove', path: join(vendorPrefix(), 'node_modules', pkg), category: 'finish' });
    }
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
  return adapterRemovePlan(plugin, options, source);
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

function adapterSiteNameOf(plugin: string, packageName: string): string {
  const explicit = plugin.trim();
  if (explicit !== '') return explicit;
  const base = packageName.startsWith('@') ? packageName.slice(packageName.lastIndexOf('/') + 1) : packageName;
  return base.startsWith('opencli-plugin-') ? base.slice('opencli-plugin-'.length) : base;
}

function gitSiteNameOf(url: string, plugin: string): string {
  const explicit = plugin.trim();
  if (explicit !== '') return explicit;
  const clean = url.trim().replace(/\.git$/i, '');
  const last = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf(':'));
  return (last < 0 ? clean : clean.slice(last + 1)).trim();
}

function localSiteNameOf(localPath: string, plugin: string): string {
  const explicit = plugin.trim();
  if (explicit !== '') return explicit;
  const manifest = pluginManifestOf(localPath, OPENCLI_MANIFEST_FILE);
  const name = typeof manifest?.['name'] === 'string' ? manifest['name'].trim() : '';
  return name !== '' ? name : basename(localPath);
}

function localAdapterPlan(localPath: string, options: PluginSourceOptions): ResolvedPluginSource {
  const site = localSiteNameOf(localPath, options.plugin ?? '');
  if (site === '') return { ok: false, problem: 'malformed' };
  const steps: PluginPlanStep[] = [
    { kind: 'link', target: localPath, path: userAdapterSiteDir(site), category: 'finish' },
  ];
  return { ok: true, steps, line: planLineOf(steps) };
}

function gitAdapterPlan(
  url: string,
  ref: string | undefined,
  options: PluginSourceOptions,
): ResolvedPluginSource {
  const site = gitSiteNameOf(url, options.plugin ?? '');
  if (site === '') return { ok: false, problem: 'malformed' };
  const dir = gitPluginDir(site);
  const wanted = ref?.trim() ?? '';
  const steps: PluginPlanStep[] = [];
  if (options.mode === 'update' && existsSync(dir)) {
    if (wanted === '') {
      steps.push({ kind: 'run', line: `git -C ${quoteShellArg(dir)} pull --ff-only`, category: 'install' });
    } else {
      steps.push({
        kind: 'run',
        line: `git -C ${quoteShellArg(dir)} fetch origin ${quoteShellArg(wanted)}`,
        category: 'install',
      });
      steps.push({
        kind: 'run',
        line: `git -C ${quoteShellArg(dir)} checkout ${quoteShellArg(wanted)}`,
        category: 'wire',
      });
      steps.push({
        kind: 'run',
        line: `git -C ${quoteShellArg(dir)} reset --hard FETCH_HEAD`,
        category: 'wire',
      });
    }
  } else {
    steps.push({ kind: 'remove', path: dir, category: 'prepare' });
    steps.push({ kind: 'mkdir', path: dirname(dir), category: 'prepare' });
    steps.push({
      kind: 'run',
      line: `git clone ${quoteShellArg(url)} ${quoteShellArg(dir)}`,
      category: 'install',
    });
    if (wanted !== '') {
      steps.push({
        kind: 'run',
        line: `git -C ${quoteShellArg(dir)} checkout ${quoteShellArg(wanted)}`,
        category: 'wire',
      });
    }
  }
  steps.push({ kind: 'link', target: dir, path: userAdapterSiteDir(site), category: 'finish' });
  return { ok: true, steps, line: planLineOf(steps) };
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
    const site = adapterSiteNameOf(plugin, name);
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
    if (url === '') return { ok: false, problem: 'malformed' };
    return currentInstallModel() === 'adapter' ? gitAdapterPlan(url, source.ref, options) : installOne(command, url);
  }
  if (source.kind === 'npm') return npmSource(source, env, options);

  const value = source.env === undefined ? { ok: false as const } : envValue(env, source.env);
  const localPath = value.ok ? value.value : (source.path?.trim() ?? '');
  if (localPath !== '') {
    return currentInstallModel() === 'adapter' ? localAdapterPlan(localPath, options) : installOne(command, localPath);
  }
  return { ok: false, problem: 'env-missing', env: source.env ?? '' };
}
