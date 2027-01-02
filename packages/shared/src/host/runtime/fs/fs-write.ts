import { appendFileSync, chmodSync, cpSync, lstatSync, mkdirSync, readdirSync, renameSync, rmdirSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import writeFileAtomic from 'write-file-atomic';
import type { ShellKind } from '../../platform/ops/shell-text.js';
import { shellKindOf } from '../../platform/ops/shell-text.js';
import { dirLinkTypeOf } from '../../platform/ops/shell-render.js';

export type WriteMode = number | 'keep';

export interface WriteFileOptions {
  readonly atomic?: boolean | undefined;
  readonly mkdir?: boolean | undefined;
  readonly fsync?: boolean | undefined;
  readonly mode?: WriteMode | undefined;
}

function modeOf(path: string, mode: WriteMode | undefined): number {
  if (typeof mode === 'number') return mode;
  try {
    return statSync(path).mode & 0o777;
  } catch {
    return 0o644;
  }
}

function prepareOf(path: string, options: WriteFileOptions): number {
  if (options.mkdir !== false) mkdirSync(dirname(path), { recursive: true });
  return modeOf(path, options.mode);
}

function atomicOptionsOf(mode: number, options: WriteFileOptions): { mode: number; fsync?: boolean } {
  return options.fsync === true ? { mode, fsync: true } : { mode };
}


export function writeTextFile(path: string, text: string, options: WriteFileOptions = {}): void {
  const mode = prepareOf(path, options);
  if (options.atomic === false) {
    writeFileSync(path, text, { mode });
    return;
  }
  writeFileAtomic.sync(path, text, atomicOptionsOf(mode, options));
}


export function writeTextFileExclusive(path: string, text: string, options: WriteFileOptions = {}): boolean {
  const mode = prepareOf(path, options);
  try {
    writeFileSync(path, text, { flag: 'wx', mode });
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw error;
  }
}


export function appendTextFile(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, text, { mode: modeOf(path, 'keep') });
}


export async function writeTextFileAsync(path: string, text: string, options: WriteFileOptions = {}): Promise<void> {
  const mode = prepareOf(path, options);
  if (options.atomic === false) {
    writeFileSync(path, text, { mode });
    return;
  }
  await writeFileAtomic(path, text, atomicOptionsOf(mode, options));
}


export function writeBytesFile(path: string, bytes: Uint8Array, options: WriteFileOptions = {}): void {
  const mode = prepareOf(path, options);
  if (options.atomic === false) {
    writeFileSync(path, bytes, { mode });
    return;
  }
  writeFileAtomic.sync(path, Buffer.from(bytes), atomicOptionsOf(mode, options));
}


export async function writeBytesFileAsync(
  path: string,
  bytes: Uint8Array,
  options: WriteFileOptions = {},
): Promise<void> {
  const mode = prepareOf(path, options);
  if (options.atomic === false) {
    writeFileSync(path, bytes, { mode });
    return;
  }
  await writeFileAtomic(path, Buffer.from(bytes), atomicOptionsOf(mode, options));
}


export function writeJsonFile(path: string, value: unknown, options: WriteFileOptions = {}): void {
  writeTextFile(path, `${JSON.stringify(value, null, 2)}\n`, options);
}


export async function writeJsonFileAsync(
  path: string,
  value: unknown,
  options: WriteFileOptions = {},
): Promise<void> {
  await writeTextFileAsync(path, `${JSON.stringify(value, null, 2)}\n`, options);
}


export function ensureDir(dir: string): void {
  mkdirSync(dir, { recursive: true });
}


export function makeExecutable(path: string): void {
  chmodSync(path, 0o755);
}


export function removePath(path: string): void {
  let stats: ReturnType<typeof lstatSync>;
  try {
    stats = lstatSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  if (!stats.isSymbolicLink()) {
    rmSync(path, { recursive: true, force: true });
    return;
  }
  try {
    unlinkSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    rmdirSync(path);
  }
}


export function removeFileIfExists(path: string): boolean {
  try {
    unlinkSync(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

export function copyDirInto(from: string, to: string): void {
  removePath(to);
  ensureDir(to);
  for (const entry of readdirSync(from)) {
    cpSync(join(from, entry), join(to, basename(entry)), { recursive: true });
  }
}

export function moveDir(source: string, target: string): void {
  try {
    renameSync(source, target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
    cpSync(source, target, { recursive: true });
    removePath(source);
  }
}

function removeLink(path: string): void {
  try {
    if (!lstatSync(path).isSymbolicLink()) return;
  } catch {
    return;
  }
  unlinkSync(path);
}


export function linkDir(target: string, path: string, kind: ShellKind = shellKindOf()): void {
  removeLink(path);
  removePath(path);
  ensureDir(dirname(path));
  symlinkSync(target, path, dirLinkTypeOf(kind));
}
