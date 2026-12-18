import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { asRecord } from '../../../contract/guards.js';
import { writeJsonFile } from '../../runtime/fs/fs-write.js';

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

/**
 * 解析一条构建推送记录；没有 unit 就不是推送，返回 `undefined`。
 * @param value 投放目录里读到的 JSON。
 * @returns 记录；形状不对或没有 unit 时为 `undefined`。
 */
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

/**
 * 组一条推送记录：unit 与源目录必填，时间与进程号缺省按当下拿。
 * @param input 这次构建的标识、源目录与产物时间。
 * @returns 可以直接落盘的记录。
 */
export function buildPushRecordOf(input: BuildPushInput): BuildPush {
  return {
    unit: input.unit,
    dir: input.dir,
    at: input.at ?? new Date().toISOString(),
    files: input.files,
    ...(input.pid === undefined ? {} : { pid: input.pid }),
  };
}

/**
 * 量一遍模块目录里的产物时间戳：不存在的直接不列。
 * @param dir 模块目录（产物相对它）。
 * @param artifacts 产物相对路径；缺省是构建产物的两个入口。
 * @returns 每个存在的产物的相对路径与 mtime。
 */
export function buildPushFilesOf(
  dir: string,
  artifacts: readonly string[] = BUILD_ARTIFACTS,
): readonly BuildPushFile[] {
  return artifacts.flatMap((path): BuildPushFile[] => {
    const file = join(dir, path);
    return existsSync(file) ? [{ path, mtimeMs: statSync(file).mtimeMs }] : [];
  });
}

/**
 * 投放目录：产品域下 `diy/outbox`，工作台监听它做热换。
 * @param workbench 产品域根（运行时根）。
 * @returns 投放目录的绝对路径。
 */
export function buildPushDirOf(workbench: string): string {
  return join(workbench, 'diy', BUILD_PUSH_DIR);
}

/**
 * 某个 unit 的推送记录路径；unit 里的怪字符在文件名里换成下划线。
 * @param workbench 产品域根（运行时根）。
 * @param unit 模块标识。
 * @returns 记录文件的绝对路径。
 */
export function buildPushPathOf(workbench: string, unit: string): string {
  return join(buildPushDirOf(workbench), `${unit.replace(/[^\w.-]/g, '_')}.json`);
}

/**
 * 把一条推送写进投放目录；由宿主侧调用，模块不必自己写产品域。
 * @param workbench 产品域根（运行时根）。
 * @param push 要投放的记录。
 * @returns 写好的记录文件路径。
 */
export function writeBuildPush(workbench: string, push: BuildPush): string {
  const target = buildPushPathOf(workbench, push.unit);
  writeJsonFile(target, push);
  return target;
}
