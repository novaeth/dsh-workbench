import { join } from 'node:path';
import { optionalOf } from '@dsh-workbench/shared/host-internal/base';
import { dshHome, workbenchRoot } from '@dsh-workbench/shared/host-internal/data';
import {
  listLogFiles,
  readLogHead,
  readLogTail,
  type LogFileEntry,
  type LogRead,
  type LogReadOptions,
} from './log-files';
import { readRunLog, runLogFiles } from './run-log';

export const STARTUP_LOG_NAME = /^startup-[A-Za-z0-9._-]+\.log$/;
export const LOG_SOURCES = ['install', 'startup'] as const;
export const LOG_SOURCE_LIMIT = 20;

const HEAD_BYTES = 4096;

export type LogSource = (typeof LOG_SOURCES)[number];

export interface LogFileInfo extends LogFileEntry {
  readonly profile?: string | undefined;
  readonly version?: string | undefined;
  readonly atIso?: string | undefined;
}

export function installLogDir(): string {
  return join(workbenchRoot(), 'diagnostics', 'runs');
}

export function startupLogDir(): string {
  return join(dshHome(), 'logs');
}

export function logDirOf(source: LogSource): string {
  return source === 'install' ? installLogDir() : startupLogDir();
}

function fieldOf(text: string, pattern: RegExp): string | undefined {
  const value = pattern.exec(text)?.[1]?.trim();
  return value === undefined || value === '' ? undefined : value;
}

function infoOf(source: LogSource, entry: LogFileEntry): LogFileInfo {
  const head = readLogHead(logDirOf(source), entry.name, HEAD_BYTES);
  if (source === 'install') {
    const profile = fieldOf(head, /^# profile\s+(.+)$/mu);
    return { ...entry, ...optionalOf('profile', profile) };
  }
  const profile = fieldOf(head, /^\s*profile:\s*'([^']*)'/mu);
  const version = fieldOf(head, /^\s*dshVersion:\s*'([^']*)'/mu);
  const atIso = fieldOf(head, /^\s*timestamp:\s*'([^']*)'/mu);
  return {
    ...entry,
    ...optionalOf('profile', profile),
    ...optionalOf('version', version),
    ...optionalOf('atIso', atIso),
  };
}

export function logFilesOf(source: LogSource): readonly LogFileInfo[] {
  const raw = source === 'install'
    ? runLogFiles(installLogDir(), LOG_SOURCE_LIMIT)
    : listLogFiles(startupLogDir(), STARTUP_LOG_NAME, LOG_SOURCE_LIMIT);
  return raw.map((entry) => infoOf(source, entry));
}

export function readLogOf(source: LogSource, name: string, options: LogReadOptions = {}): LogRead {
  return source === 'install'
    ? readRunLog(installLogDir(), name, options)
    : readLogTail(startupLogDir(), name, options);
}
