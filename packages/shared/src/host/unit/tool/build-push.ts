import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { asRecord } from '../../../contract/guards.js';
import { workshopDir } from '../../data/data-root.js';
import { writeJsonFile } from '../../runtime/fs/fs-write.js';
import { nowIso } from '../../runtime/time.js';

export const BUILD_PUSH_DIR = 'outbox';

export const BUILD_ARTIFACTS: readonly string[] = ['dist/host.js', 'client.js'];

export interface BuildPushFile {
  readonly path: string;
  readonly mtimeMs: number;
}

export interface BuildPush {
  readonly unit: string;
  readonly dir?: string | undefined;
  readonly pkg?: string | undefined;
  readonly at?: string | undefined;
  readonly files?: readonly BuildPushFile[] | undefined;
  readonly pid?: number | undefined;
}

export interface BuildPushInput {
  readonly unit: string;
  readonly dir: string;
  readonly files: readonly BuildPushFile[];
  readonly at?: string | undefined;
  readonly pid?: number | undefined;
}

function filesOf(value: unknown): readonly BuildPushFile[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const rows = value.flatMap((one): BuildPushFile[] => {
    const record = asRecord(one);
    if (record === undefined) return [];
    const path = typeof record['path'] === 'string' ? record['path'].trim() : '';
    const mtimeMs = typeof record['mtimeMs'] === 'number' ? record['mtimeMs'] : Number.NaN;
    return path === '' || !Number.isFinite(mtimeMs) ? [] : [{ path, mtimeMs }];
  });
  return rows;
}


export function buildPushOf(value: unknown): BuildPush | undefined {
  const record = asRecord(value);
  if (record === undefined) return undefined;
  const unit = typeof record['unit'] === 'string' ? record['unit'].trim() : '';
  if (unit === '') return undefined;
  const files = filesOf(record['files']);
  return {
    unit,
    ...(typeof record['dir'] === 'string' ? { dir: record['dir'] } : {}),
    ...(typeof record['pkg'] === 'string' ? { pkg: record['pkg'] } : {}),
    ...(typeof record['at'] === 'string' ? { at: record['at'] } : {}),
    ...(files === undefined || files.length === 0 ? {} : { files }),
    ...(typeof record['pid'] === 'number' ? { pid: record['pid'] } : {}),
  };
}


export function buildPushRecordOf(input: BuildPushInput): BuildPush {
  return {
    unit: input.unit,
    dir: input.dir,
    at: input.at ?? nowIso(),
    files: input.files,
    ...(input.pid === undefined ? {} : { pid: input.pid }),
  };
}


export function buildPushFilesOf(
  dir: string,
  artifacts: readonly string[] = BUILD_ARTIFACTS,
): readonly BuildPushFile[] {
  return artifacts.flatMap((path): BuildPushFile[] => {
    const file = join(dir, path);
    return existsSync(file) ? [{ path, mtimeMs: statSync(file).mtimeMs }] : [];
  });
}


export function buildPushDirOf(workbench: string): string {
  return join(workshopDir(workbench), BUILD_PUSH_DIR);
}


export function buildPushPathOf(workbench: string, unit: string): string {
  return join(buildPushDirOf(workbench), `${unit.replace(/[^\w.-]/g, '_')}.json`);
}


export function writeBuildPush(workbench: string, push: BuildPush): string {
  const target = buildPushPathOf(workbench, push.unit);
  writeJsonFile(target, push);
  return target;
}
