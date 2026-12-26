import { join } from 'node:path';
import type { DshHostContext } from '@dsh-workbench/shared/host';
import { clampLines, clampTail } from '@/shared/api/host/diag/log-files';
import { diagHostOf } from '@/shared/api/host/diag/diag-routes';
import {
  LOG_SOURCES,
  logDirOf,
  logFilesOf,
  readLogOf,
} from '@/shared/api/host/diag/log-sources';
import type { LogFileInfo, LogSource } from '@/shared/api/host/diag/log-sources';
import { OUTPUT } from '../diy/diy-context';
import { panelsToolDefinitionOf, registerTools } from './tool-registry-guard';
import { boxOf, messageOf, numberOr, numberParamOf, textOf, textParamOf } from './tool-params';
import { LOGS_TOOL } from '../../unit';
import type { PanelsToolDescriptor } from './tool-descriptor';

const DESCRIPTION =
  '读取工作台的运行日志：安装 / 卸载命令输出、dsh 启动日志（只读）。安装失败或启动页停住时用；不带 source 先列出文件。';

const GREP_LIMIT = 120;

const LOG_PROPERTIES = {
  source: {
    type: 'string',
    enum: [...LOG_SOURCES],
    description: '不填 = 列全部来源。',
  },
  profile: textParamOf('不填 = 当前会话的工作台配置；* = 全部。'),
  file: textParamOf('上一步列出的文件名；不填 = 最新的一份。'),
  grep: textParamOf('只留包含这段文本的行，不区分大小写。'),
  lines: numberParamOf('最多返回行数；默认 80，上限 300。'),
  tailBytes: numberParamOf('从末尾读多少字节；默认 65536，上限 262144。'),
} as const;

interface Listing {
  readonly source: LogSource;
  readonly dir: string;
  readonly files: readonly LogFileInfo[];
}

function currentProfileOf(ctx: DshHostContext): string | undefined {
  const session = diagHostOf(ctx).profile;
  return session === 'unknown' ? undefined : session;
}

function matches(one: LogFileInfo, profile: string | undefined): boolean {
  return profile === undefined || one.profile === profile;
}

function listingOf(source: LogSource, input: readonly LogFileInfo[], profile: string | undefined): Listing {
  return { source, dir: logDirOf(source), files: input.filter((one) => matches(one, profile)) };
}

function othersOf(sources: readonly Listing[], shown: readonly Listing[]): readonly { profile: string; count: number }[] {
  const visible = new Set(shown.flatMap((one) => one.files.map((file) => `${one.source}:${file.name}`)));
  const by = new Map<string, number>();
  for (const source of sources) {
    for (const file of source.files) {
      if (visible.has(`${source.source}:${file.name}`)) continue;
      const key = file.profile ?? 'unknown';
      by.set(key, (by.get(key) ?? 0) + 1);
    }
  }
  return [...by.entries()]
    .map(([profile, count]) => ({ profile, count }))
    .sort((left, right) => right.count - left.count || left.profile.localeCompare(right.profile));
}

async function executeLogs(ctx: DshHostContext, raw: unknown): Promise<Record<string, unknown>> {
  const box = boxOf(raw);
  const asked = textOf(box['source']);
  const askedProfile = textOf(box['profile']);
  const file = textOf(box['file']);
  const grep = textOf(box['grep']);
  const numeric = { lines: numberOr(box['lines']), tailBytes: numberOr(box['tailBytes']) };
  const source = asked === 'install' || asked === 'startup' ? asked : undefined;
  const current = currentProfileOf(ctx);
  const filter = askedProfile === '*' ? undefined : (askedProfile ?? current);
  const label = askedProfile === '*' ? '*' : (askedProfile ?? current);
  try {
    if (source === undefined) {
      const all = LOG_SOURCES.map((one) => listingOf(one, logFilesOf(one), undefined));
      const shown = all.map((one) => listingOf(one.source, one.files, filter));
      const others = othersOf(all, shown);
      const empty = shown.every((one) => one.files.length === 0);
      return {
        mode: 'list',
        ...(label === undefined ? {} : { profile: label }),
        sources: shown,
        ...(others.length === 0 ? {} : { others }),
        ...(asked === undefined ? {} : { problem: 'source 只能是 install / startup。' }),
        ...(current === undefined && askedProfile === undefined
          ? { note: '读不到当前会话的工作台配置，先列全部。' }
          : empty && others.length === 0
            ? { note: '两个来源都还没有日志：安装一次模块，或先启动 dsh 生成启动日志。' }
            : {}),
      };
    }
    const all = logFilesOf(source);
    const files = all.filter((one) => matches(one, filter));
    const picked = file ?? files[0]?.name;
    const dir = logDirOf(source);
    if (picked === undefined) {
      const hidden = all.length - files.length;
      const problem =
        filter === undefined
          ? '这个来源还没有日志文件。'
          : hidden > 0
            ? `这份工作台配置（${filter}）还没有日志文件；其他配置有 ${String(hidden)} 份，传 profile: "*" 看全部。`
            : `这份工作台配置（${filter}）还没有日志文件。`;
      return {
        mode: 'read',
        source,
        dir,
        ...(label === undefined ? {} : { profile: label }),
        files,
        problem,
      };
    }
    const pickedInfo = files.find((one) => one.name === picked);
    if (pickedInfo === undefined) {
      const elsewhere = all.find((one) => one.name === picked);
      const problem = elsewhere === undefined
        ? '这个文件不在列表里：可能被轮转或清理了。'
        : `这份日志属于 ${elsewhere.profile ?? '未知工作台配置'}；要读它传 profile: "${elsewhere.profile ?? '*'}"。`;
      return {
        mode: 'read',
        source,
        dir,
        ...(label === undefined ? {} : { profile: label }),
        files,
        file: picked,
        problem,
      };
    }
    const read = readLogOf(source, picked, {
      ...(numeric.tailBytes === undefined ? {} : { tailBytes: clampTail(numeric.tailBytes) }),
      ...(grep === undefined ? {} : { grep: grep.slice(0, GREP_LIMIT) }),
      ...(numeric.lines === undefined ? {} : { lines: clampLines(numeric.lines) }),
    });
    if (!read.ok) {
      return {
        mode: 'read',
        source,
        dir,
        ...(label === undefined ? {} : { profile: label }),
        files,
        file: picked,
        problem: read.problem,
      };
    }
    const notes: string[] = [];
    if (read.truncatedBytes) notes.push(`只读了末尾 ${String(read.read)} 字节（文件共 ${String(read.bytes)} 字节）`);
    if (read.truncatedLines) notes.push(`匹配 ${String(read.matched)} 行，只返回最近 ${String(read.returned)} 行`);
    if (grep !== undefined && read.matched === 0) notes.push('没有包含这段文本的行');
    return {
      mode: 'read',
      source,
      dir,
      file: picked,
      path: join(dir, picked),
      ...(pickedInfo.profile === undefined ? {} : { profile: pickedInfo.profile }),
      bytes: read.bytes,
      read: read.read,
      matched: read.matched,
      returned: read.returned,
      lines: read.lines,
      truncated: { bytes: read.truncatedBytes, lines: read.truncatedLines },
      ...(notes.length === 0 ? {} : { note: notes.join('；') }),
    };
  } catch (error) {
    const problem = messageOf(error);
    ctx.logger?.warn?.(`[dsh-workbench] 读日志失败：${problem}`);
    return { mode: 'list', problem, sources: [] };
  }
}

export interface DiagnoseLogToolRuntime {
  readonly ctx: DshHostContext;
}

export const logToolDescriptors: readonly PanelsToolDescriptor<DiagnoseLogToolRuntime>[] = [
  {
    name: LOGS_TOOL,
    writes: false,
    description: DESCRIPTION,
    parameters: { type: 'object', properties: LOG_PROPERTIES, additionalProperties: false },
    output: OUTPUT,
    execute(raw: unknown, _exec: unknown, runtime: DiagnoseLogToolRuntime) {
      return executeLogs(runtime.ctx, raw);
    },
  },
];

export function registerLogTools(ctx: DshHostContext): Array<() => void> {
  return registerTools(
    ctx,
    '跳过日志工具注册',
    logToolDescriptors.map((descriptor) => panelsToolDefinitionOf(descriptor, { ctx })),
  );
}
