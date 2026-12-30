import { messageOf } from '@dsh-workbench/shared/host-internal/base';
import { text, texts } from '@dsh-workbench/shared/host-internal/base';
import { quoteShellArgFor } from '@dsh-workbench/shared/host-internal/platform';
import { productWrite, type Seam } from '@dsh-workbench/shared/host-internal/seam';
import { OPENCLI_TIMEOUT_MS } from '@dsh-workbench/adapter-runtime';
import type { HostOs } from '@dsh-workbench/shared/contract/protocol/platform';
import { opencliInstalledSitesOf, opencliResultOf } from '@dsh-workbench/adapter-runtime';
import { listInvocation } from './plugin-command.js';

export interface PluginCommandArg {
  readonly name: string;
  readonly type: string;
  readonly required: boolean;
  readonly positional: boolean;
  readonly valueRequired: boolean;
  readonly choices: readonly string[];
  readonly defaultValue?: unknown;
  readonly help: string;
}

export interface CommandFace {
  readonly name: string;
  readonly description: string;
  readonly access: string;
  readonly browser: boolean;
  readonly siteSession: string;
  readonly domain?: string;
  readonly args: readonly PluginCommandArg[];
}

export interface PluginCommand extends CommandFace {
  readonly plugin: string;
}

export interface PluginCommandSet {
  readonly plugin: string;
  readonly version: string;
  readonly commands: readonly PluginCommand[];
}

export interface PluginRow {
  readonly name: string;
  readonly version: string;
  readonly commands: readonly string[];
}

export interface CommandRow extends CommandFace {
  readonly site: string;
}

export interface PluginSiteListing {
  readonly name: string;
  readonly version: string;
  readonly declared: readonly string[];
  readonly commands: readonly string[];
}

export interface PluginSitesSnapshot {
  readonly ok: boolean;
  readonly sites: readonly PluginSiteListing[];
  readonly sets: readonly PluginCommandSet[];
  readonly problems: readonly string[];
  readonly failure: string;
}

export interface ReadPluginSitesOptions {
  readonly seam: Seam | undefined;
  readonly command: string;
  readonly platform: HostOs;
  readonly timeoutMs?: number | undefined;
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
}

function argsOf(raw: unknown, positionalAs?: boolean): PluginCommandArg[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const record = recordOf(item);
    if (record === undefined) return [];
    const name = text(record['name']).trim();
    if (name === '') return [];
    const fallback = record['default'];
    const positional = positionalAs ?? record['positional'] === true;
    return [
      {
        name,
        type: text(record['type']) || 'string',
        required: record['required'] === true,
        positional,
        valueRequired: positional || record['valueRequired'] === true,
        choices: texts(record['choices']),
        ...(fallback === undefined || fallback === null ? {} : { defaultValue: fallback }),
        help: text(record['help']),
      },
    ];
  });
}

function commandRowOf(record: Record<string, unknown>, site: string): CommandRow | undefined {
  const name = text(record['name']).trim();
  if (site === '' || name === '') return undefined;
  return {
    site,
    name,
    description: text(record['description']),
    access: text(record['access']),
    browser: record['browser'] === true,
    siteSession: text(record['siteSession']),
    ...(text(record['domain']) === '' ? {} : { domain: text(record['domain']) }),
    args: [
      ...argsOf(record['args']),
      ...argsOf(record['command_options']),
      ...argsOf(record['positionals'], true),
    ],
  };
}

function rowsOf(parsed: unknown): readonly unknown[] | undefined {
  if (Array.isArray(parsed)) return parsed;
  if (typeof parsed !== 'object' || parsed === null) return undefined;
  const commands = (parsed as Record<string, unknown>)['commands'];
  return Array.isArray(commands) ? commands : undefined;
}

function recordsOf(stdout: string): readonly Record<string, unknown>[] | undefined {
  const list = rowsOf(opencliResultOf(stdout));
  if (list === undefined) return undefined;
  const records: Record<string, unknown>[] = [];
  for (const item of list) {
    const record = recordOf(item);
    if (record === undefined) return undefined;
    records.push(record);
  }
  return records;
}

function pickRows<T>(stdout: string, pick: (record: Record<string, unknown>) => T | undefined): T[] | undefined {
  const records = recordsOf(stdout);
  if (records === undefined) return undefined;
  const rows: T[] = [];
  for (const record of records) {
    const row = pick(record);
    if (row === undefined) return undefined;
    rows.push(row);
  }
  return rows;
}

export function parseCommandRows(stdout: string): CommandRow[] | undefined {
  return pickRows(stdout, (record) => commandRowOf(record, text(record['site']).trim()));
}

function commandOf(plugin: string, row: CommandRow): PluginCommand {
  return {
    plugin,
    name: row.name,
    description: row.description,
    access: row.access,
    browser: row.browser,
    siteSession: row.siteSession,
    ...(row.domain === undefined ? {} : { domain: row.domain }),
    args: row.args,
  };
}

export function attributeCommands(
  plugins: readonly PluginRow[],
  rows: readonly CommandRow[],
): { readonly sets: PluginCommandSet[]; readonly problems: string[] } {
  const bySite = new Map<string, Map<string, CommandRow>>();
  for (const row of rows) {
    const site = bySite.get(row.site) ?? new Map<string, CommandRow>();
    site.set(row.name, row);
    bySite.set(row.site, site);
  }

  const sets: PluginCommandSet[] = [];
  const problems: string[] = [];
  if (plugins.length > 0 && rows.length === 0) {
    problems.push(
      `opencli 报了 ${String(plugins.length)} 个插件，但命令面里一条命令都没有 —— 两份清单对不上`,
    );
  }

  for (const plugin of plugins) {
    const found = bySite.get(plugin.name) ?? new Map<string, CommandRow>();
    if (found.size === 0) {
      problems.push(
        `「${plugin.name}」在 opencli 插件清单里，但命令面里没有一条 site=${plugin.name} 的命令 —— 归属不了，它这次不合成工具`,
      );
      continue;
    }
    const declared = plugin.commands.length > 0 ? plugin.commands : [...found.keys()];
    const missing = declared.filter((name) => !found.has(name));
    if (missing.length > 0) {
      problems.push(
        `「${plugin.name}」自己的清单里有 ${String(missing.length)} 条命令在命令面里找不到：${missing.join('、')}（插件版本旧或命令面没更新）`,
      );
    }
    const commands = declared.flatMap((name) => {
      const row = found.get(name);
      return row === undefined ? [] : [commandOf(plugin.name, row)];
    });
    if (commands.length === 0) {
      problems.push(`「${plugin.name}」没有任何一条能归属的命令 —— 它这次不合成工具`);
      continue;
    }
    sets.push({ plugin: plugin.name, version: plugin.version, commands });
  }

  return { sets, problems };
}

async function runList(
  seam: Seam,
  line: string,
  timeoutMs: number,
): Promise<{ readonly stdout: string } | { readonly failure: string }> {
  const outcome = await seam
    .run({ command: line, intent: productWrite(), retry: 'safe', timeoutMs })
    .then(
      (result) => ({ ok: true as const, result }),
      (error: unknown) => ({ ok: false as const, error }),
    );
  if (!outcome.ok) {
    const message = messageOf(outcome.error);
    return { failure: `${line} 没有启动：${message}` };
  }
  const { result } = outcome;
  if (result.timedOut) {
    return { failure: `${line} 超过 ${String(Math.round(timeoutMs / 1000))} 秒没返回` };
  }
  if (result.exitCode !== 0) {
    const tail = `${result.stderr}\n${result.stdout}`.trim().split('\n').slice(-3).join(' | ');
    return {
      failure: `${line} 退出码 ${String(result.exitCode)}${tail === '' ? '' : `：${tail}`}`,
    };
  }
  return { stdout: result.stdout };
}

function siteFilesOf(): PluginSiteListing[] {
  return opencliInstalledSitesOf().map((site) => ({
    name: site.name,
    version: site.version,
    declared: site.commands,
    commands: [],
  }));
}

function failedSites(failure: string, sites: readonly PluginSiteListing[]): PluginSitesSnapshot {
  return { ok: false, failure, sites, sets: [], problems: [] };
}

export async function readPluginSites(options: ReadPluginSitesOptions): Promise<PluginSitesSnapshot> {
  const files = siteFilesOf();
  if (files.length === 0) return { ok: true, sites: [], sets: [], problems: [], failure: '' };
  if (options.seam === undefined) return failedSites('没有执行缝，探不了这个命令面', files);
  const timeoutMs = options.timeoutMs ?? OPENCLI_TIMEOUT_MS;
  const line = listInvocation(options.command, {
    catalog: true,
    quote: (value) => quoteShellArgFor(value, options.platform),
  });
  const result = await runList(options.seam, line, timeoutMs);
  if ('failure' in result) return failedSites(result.failure, files);
  const rows = parseCommandRows(result.stdout);
  if (rows === undefined) {
    return failedSites(`${line} 的输出读不懂（不是带 site / name 的命令）`, files);
  }
  const attributed = attributeCommands(
    files.map((site) => ({ name: site.name, version: site.version, commands: site.declared })),
    rows,
  );
  const sites = files.map((site) => ({
    ...site,
    commands: rows.filter((row) => row.site === site.name).map((row) => row.name),
  }));
  return { ok: true, sites, sets: attributed.sets, problems: attributed.problems, failure: '' };
}
