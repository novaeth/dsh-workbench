import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { SupplySource } from '@dsh-workbench/shared';
import type {
  PluginPlanStep,
  PluginSourceOptions,
  ResolvedPluginSource,
} from '@dsh-workbench/shared';
import { gitAddressOf } from '@dsh-workbench/shared/host-internal/supply';
import { planLineOf, quoteShellArg } from '@dsh-workbench/shared/host-internal/platform';
import { pnpmLinePrefixOf, pnpmOverrideOf } from '@dsh-workbench/shared/host-internal/profile';
import { npmRegistryOf, pluginManifestOf } from '@dsh-workbench/shared/host-internal/supply';
import {
  OPENCLI_MANIFEST_FILE,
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

export interface PluginSourceResolveOptions extends PluginSourceOptions {
  readonly platform?: NodeJS.Platform | undefined;
}
function envValue(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
): { readonly ok: true; readonly value: string } | { readonly ok: false } {
  const value = env[name]?.trim();
  return value === undefined || value === '' ? { ok: false } : { ok: true, value };
}

function adapterRemovePlan(
  plugin: string,
  options: PluginSourceOptions,
  source: SupplySource | undefined,
  platform: NodeJS.Platform,
): ResolvedPluginSource {
  const site = plugin.trim();
  if (site === '') return { ok: false, problem: 'malformed' };
  const steps: PluginPlanStep[] = [];
  const seen = new Set<string>();
  const removeAt = (path: string): void => {
    if (seen.has(path)) return;
    seen.add(path);
    steps.push({ kind: 'remove', path, category: 'finish' });
  };
  removeAt(userAdapterSiteDir(site));
  const declared = options.sources ?? (source === undefined ? [] : [source]);
  if (declared.length === 0) {
    const pkg = options.package?.trim() ?? '';
    if (pkg !== '') removeAt(join(vendorPrefix(), 'node_modules', pkg));
  }
  for (const one of declared) {
    if (one.kind === 'npm') {
      const pkg = pluginPackageOf(one, site);
      if (pkg !== '') removeAt(join(vendorPrefix(), 'node_modules', pkg));
    } else if (one.kind === 'git') {
      removeAt(gitPluginDir(site));
    }
  }
  return { ok: true, steps, line: planLineOf(steps, platform) };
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
  const address = gitAddressOf(url);
  if (address === undefined) return '';
  const segments = address.path.split('/').filter((one) => one !== '');
  return (segments[segments.length - 1] ?? '').replace(/\.git$/i, '').trim();
}

function localSiteNameOf(localPath: string, plugin: string): string {
  const explicit = plugin.trim();
  if (explicit !== '') return explicit;
  const manifest = pluginManifestOf(localPath, OPENCLI_MANIFEST_FILE);
  const name = typeof manifest?.['name'] === 'string' ? manifest['name'].trim() : '';
  return name !== '' ? name : basename(localPath);
}

function localAdapterPlan(
  localPath: string,
  options: PluginSourceOptions,
  platform: NodeJS.Platform,
): ResolvedPluginSource {
  const site = localSiteNameOf(localPath, options.plugin ?? '');
  if (site === '') return { ok: false, problem: 'malformed' };
  const steps: PluginPlanStep[] = [
    { kind: 'link', target: localPath, path: userAdapterSiteDir(site), category: 'finish' },
  ];
  return { ok: true, steps, line: planLineOf(steps, platform) };
}

function gitAdapterPlan(
  url: string,
  ref: string | undefined,
  options: PluginSourceOptions,
  platform: NodeJS.Platform,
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
  return { ok: true, steps, line: planLineOf(steps, platform) };
}

function npmSource(
  source: SupplySource & { kind: 'npm' },
  env: Readonly<Record<string, string | undefined>>,
  options: PluginSourceOptions,
  platform: NodeJS.Platform,
): ResolvedPluginSource {
  const registry = npmRegistryOf(source, env);
  if (!registry.ok) return { ok: false, problem: 'env-missing', env: registry.env };

  const { plugin = '', version = 'latest' } = options;
  const name = pluginPackageOf(source, plugin);
  if (name === '') return { ok: false, problem: 'malformed' };

  const prefix = vendorPrefix();
  const pnpm = pnpmLinePrefixOf(pnpmOverrideOf(env));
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

  const site = adapterSiteNameOf(plugin, name);
  if (site === '') return { ok: false, problem: 'malformed' };
  steps.push({ kind: 'link', target: dirInPrefix, path: userAdapterSiteDir(site), category: 'finish' });

  return { ok: true, steps, line: planLineOf(steps, platform) };
}

export function resolvePluginSource(
  source: SupplySource | undefined,
  env: Readonly<Record<string, string | undefined>>,
  options: PluginSourceResolveOptions = {},
): ResolvedPluginSource {
  const platform = options.platform ?? process.platform;
  if (options.mode === 'remove') return adapterRemovePlan(options.plugin ?? '', options, source, platform);
  if (source === undefined) {
    return { ok: false, problem: 'not-declared' };
  }
  if (source.kind === 'builtin') return { ok: false, problem: 'not-declared' };
  if (source.kind === 'git') {
    const url = source.url.trim();
    if (url === '') return { ok: false, problem: 'malformed' };
    return gitAdapterPlan(url, source.ref, options, platform);
  }
  if (source.kind === 'npm') return npmSource(source, env, options, platform);

  const value = source.env === undefined ? { ok: false as const } : envValue(env, source.env);
  const localPath = value.ok ? value.value : (source.path?.trim() ?? '');
  if (localPath !== '') {
    return localAdapterPlan(localPath, options, platform);
  }
  return { ok: false, problem: 'env-missing', env: source.env ?? '' };
}
