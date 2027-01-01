import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { basename, join } from 'node:path';
import { diagnosticsRuns } from '@dsh-workbench/shared/host-internal/data';
import { appendTextFile, now, removePath, writeTextFile } from '@dsh-workbench/shared/host-internal/runtime';
import { listLogFiles, readLogTail, type LogFileEntry, type LogRead, type LogReadOptions } from './log-files';
import { onceOf } from '@dsh-workbench/shared/host';
import { logLineOf } from '@dsh-workbench/shared/host-internal/text';

export const RUN_LOG_CAP_BYTES = 512 * 1024;
export const RUN_LOG_KEEP = 20;
export const RUN_LOG_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const RUN_LOG_NAME = /^run-\d{8}T\d{9}Z-\d+-\d+\.log$/;

const MODE = 0o644;

export interface RunLogStart {
  readonly title: string;
  readonly commands?: readonly string[] | undefined;
}

export interface RunLogFinish {
  readonly ok?: boolean | undefined;
  readonly exitCode?: number | null | undefined;
}

export interface RunLogHandle {
  readonly name: string;
  readonly path: string;
  append(chunk: string): void;
  finish(input?: RunLogFinish): void;
}

export interface RunLogStoreOptions {
  readonly dir: string;
  readonly profile?: string | undefined;
  readonly capBytes?: number | undefined;
  readonly keep?: number | undefined;
  readonly maxAgeMs?: number | undefined;
  readonly clock?: (() => number) | undefined;
  readonly pid?: number | undefined;
}

export interface RunLogStore {
  begin(input: RunLogStart): RunLogHandle;
  list(): readonly LogFileEntry[];
  read(name: string, options?: LogReadOptions): LogRead;
}

export function runLogFiles(dir: string, limit = RUN_LOG_KEEP): readonly LogFileEntry[] {
  return listLogFiles(dir, RUN_LOG_NAME, limit);
}

export function readRunLog(dir: string, name: string, options: LogReadOptions = {}): LogRead {
  return readLogTail(dir, name, options);
}

function stampOf(at: number): string {
  return new Date(at).toISOString().replace(/[-:.]/gu, '');
}

function headerOf(input: RunLogStart, at: number, profile: string | undefined): string {
  const lines = [`# ${input.title} ${new Date(at).toISOString()}`];
  if (profile !== undefined) lines.push(`# profile ${profile}`);
  for (const command of input.commands ?? []) lines.push(`# > ${command}`);
  return `${lines.join('\n')}\n`;
}

function noopHandle(): RunLogHandle {
  return { name: '', path: '', append: () => {}, finish: () => {} };
}

export function installRunLogStore(profileDir: string | null): RunLogStore {
  return createRunLogStore({
    dir: diagnosticsRuns(),
    ...(profileDir === null ? {} : { profile: basename(profileDir) }),
  });
}

export function createRunLogStore(options: RunLogStoreOptions): RunLogStore {
  const cap = options.capBytes ?? RUN_LOG_CAP_BYTES;
  const keep = options.keep ?? RUN_LOG_KEEP;
  const maxAge = options.maxAgeMs ?? RUN_LOG_MAX_AGE_MS;
  const clock = options.clock ?? now;
  const pid = options.pid ?? process.pid;
  let seq = 0;

  const prune = (): void => {
    const files = runLogFiles(options.dir, 1000);
    const cutoff = clock() - maxAge;
    const drop = new Set<string>();
    for (const [index, file] of files.entries()) {
      if (index >= keep || file.at < cutoff) drop.add(file.name);
    }
    for (const name of drop) removePath(join(options.dir, name));
  };

  const begin = (input: RunLogStart): RunLogHandle => {
    const at = clock();
    seq += 1;
    const name = `run-${stampOf(at)}-${String(pid)}-${String(seq)}.log`;
    const path = join(options.dir, name);
    try {
      const header = headerOf(input, at, options.profile);
      writeTextFile(path, header, { mode: MODE });
      prune();
      let bytes = Buffer.byteLength(header);
      const finished = onceOf();
      let capped = false;
      const append = (chunk: string): void => {
        if (finished.done || capped || chunk === '') return;
        const size = Buffer.byteLength(chunk);
        try {
          if (bytes + size > cap) {
            capped = true;
            appendTextFile(path, `\n# 输出超过 ${String(cap)} 字节，后续截断\n`);
            return;
          }
          appendTextFile(path, chunk);
          bytes += size;
        } catch (error) {
          finished.close();
          process.emitWarning(logLineOf(`运行日志写不进去，已停止写这一份：${messageOf(error)}`),
          );
        }
      };
      const finish = (result: RunLogFinish = {}): void => {
        finished.run(() => {
          const tail = result.exitCode === undefined || result.exitCode === null
            ? (result.ok === false ? '# 失败' : '# 完成')
            : `# 退出码 ${String(result.exitCode)}`;
          try {
            appendTextFile(path, `\n${tail}\n`);
          } catch (error) {
            process.emitWarning(logLineOf(`运行日志结束时写不进去：${messageOf(error)}`),
            );
          }
        });
      };
      return { name, path, append, finish };
    } catch (error) {
      process.emitWarning(logLineOf(`运行日志开不了，本次不记：${messageOf(error)}`),
      );
      return noopHandle();
    }
  };

  return {
    begin,
    list: () => runLogFiles(options.dir),
    read: (name, readOptions = {}) => readRunLog(options.dir, name, readOptions),
  };
}
