import { currentInstallModel, installedUserAdapterSites, opencliResultOf } from '@dsh-workbench/adapter-runtime';
import { listInvocation, parseCommandRows, pluginListInvocation } from '@dsh-workbench/adapter-supply';
import type { HostOs } from '@dsh-workbench/shared/contract/protocol/platform';
import { OPENCLI_TIMEOUT_MS, productWrite, quoteShellArgFor } from '@dsh-workbench/shared/host';
import type { InstalledPluginSite, Seam } from '@dsh-workbench/shared/host';

export function parsePluginList(stdout: string): unknown[] | undefined {
  const parsed = opencliResultOf(stdout);
  if (Array.isArray(parsed)) return parsed;
  if (typeof parsed === 'object' && parsed !== null && 'error' in parsed) return [];
  return /no plugins? installed/i.test(stdout) ? [] : undefined;
}

export interface RuntimeProbe {
  readonly list?: readonly unknown[] | undefined;
  readonly failure?: string | undefined;
}

async function runRuntimeList(
  seam: Seam,
  line: string,
  label: string,
): Promise<{ readonly stdout: string } | { readonly failure: string }> {
  const result = await seam
    .run({
      command: line,
      intent: productWrite(),
      retry: 'safe',
      timeoutMs: OPENCLI_TIMEOUT_MS,
    })
    .then(
      (value) => ({
        ok: true as const,
        exitCode: value.exitCode,
        timedOut: value.timedOut,
        stdout: value.stdout,
        stderr: value.stderr,
      }),
      (error: unknown) => ({ ok: false as const, problem: String(error) }),
    );
  if (!result.ok) return { failure: `${label} 没有启动：${result.problem}` };
  if (result.timedOut) {
    return { failure: `${label} 超过 ${String(Math.round(OPENCLI_TIMEOUT_MS / 1000))} 秒没返回` };
  }
  if (result.exitCode !== 0) {
    const tail = `${result.stderr}\n${result.stdout}`.trim().split('\n').slice(-3).join(' | ');
    return {
      failure: `${label} 退出码 ${String(result.exitCode)}${tail === '' ? '' : `：${tail}`}`,
    };
  }
  return { stdout: result.stdout };
}

export async function runtimeList(options: {
  seam: Seam;
  command: string;
  needsPlugins: boolean;
  platform: HostOs;
}): Promise<RuntimeProbe> {
  if (!options.needsPlugins) return {};
  if (currentInstallModel() === 'adapter') return adapterRuntimeList(options);
  const result = await runRuntimeList(
    options.seam,
    pluginListInvocation(options.command, (value) => quoteShellArgFor(value, options.platform)),
    'plugin list',
  );
  if ('failure' in result) return result;
  const list = parsePluginList(result.stdout);
  return list === undefined ? { failure: 'plugin list 的输出读不懂（不是 JSON 数组）' } : { list };
}

export type AdapterPluginSitesResult =
  | { readonly ok: true; readonly sites: readonly InstalledPluginSite[] }
  | { readonly ok: false; readonly failure: string };

export async function adapterPluginSitesOf(options: {
  seam: Seam;
  command: string;
  platform: HostOs;
}): Promise<AdapterPluginSitesResult> {
  const sites = installedUserAdapterSites();
  if (sites.length === 0) return { ok: true, sites: [] };
  const result = await runRuntimeList(
    options.seam,
    listInvocation(options.command, {
      catalog: true,
      quote: (value) => quoteShellArgFor(value, options.platform),
    }),
    'opencli list',
  );
  if ('failure' in result) return { ok: false, failure: result.failure };
  const rows = parseCommandRows(result.stdout);
  if (rows === undefined) {
    return {
      ok: false,
      failure: 'opencli list --catalog -f json 的输出读不懂（不是带 site / name 的命令）',
    };
  }
  return {
    ok: true,
    sites: sites.map((site) => ({
      name: site.name,
      version: site.version,
      commands: rows.filter((row) => row.site === site.name).map((row) => row.name),
    })),
  };
}

async function adapterRuntimeList(options: {
  seam: Seam;
  command: string;
  platform: HostOs;
}): Promise<RuntimeProbe> {
  const result = await adapterPluginSitesOf(options);
  return result.ok ? { list: result.sites } : { failure: result.failure };
}
