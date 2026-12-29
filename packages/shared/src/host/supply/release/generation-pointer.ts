import { lstatSync, readlinkSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { linkDir, removePath } from '../../runtime/fs/fs-write.js';

export const GENERATION_POINTER_DIR = '.dsh-workbench';
export const GENERATION_POINTER_NAME = 'current';
const POINTER_LINK_PREFIX = `link:${GENERATION_POINTER_DIR}/${GENERATION_POINTER_NAME}/`;
const POINTER_LINK_DOT_PREFIX = `link:./${GENERATION_POINTER_DIR}/${GENERATION_POINTER_NAME}/`;


export function generationPointerPath(profileDir: string): string {
  return join(profileDir, GENERATION_POINTER_DIR, GENERATION_POINTER_NAME);
}


export function generationPointerSpec(pkg: string): string {
  return `${POINTER_LINK_PREFIX}node_modules/${pkg}`;
}


export function isGenerationPointerSpec(spec: string): boolean {
  const normalized = spec.trim().replace(/\\/gu, '/');
  return normalized.startsWith(POINTER_LINK_PREFIX) || normalized.startsWith(POINTER_LINK_DOT_PREFIX);
}


export function generationLinkTarget(path: string, target: string): string {
  return process.platform === 'win32' ? target : relative(dirname(path), target);
}


export function relinkTo(path: string, target: string): void {
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (info !== undefined && info.isSymbolicLink() && resolve(dirname(path), readlinkSync(path)) === resolve(target)) {
    return;
  }
  linkDir(generationLinkTarget(path, target), path);
}


export function generationPointerTarget(profileDir: string): string | undefined {
  try {
    const link = generationPointerPath(profileDir);
    if (!lstatSync(link).isSymbolicLink()) return undefined;
    const raw = readlinkSync(link);
    return isAbsolute(raw) ? raw : resolve(dirname(link), raw);
  } catch {
    return undefined;
  }
}


export function writeGenerationPointer(profileDir: string, versionDir: string): void {
  const current = generationPointerTarget(profileDir);
  if (current !== undefined && resolve(current) === resolve(versionDir)) return;
  const pointer = generationPointerPath(profileDir);
  try {
    relinkTo(pointer, versionDir);
  } catch (error) {
    try {
      restorePointer(pointer, current);
    } catch (healError) {
      throw new Error(`旧指针也没接回去：${messageOf(healError)}；换指针失败：${messageOf(error)}`, {
        cause: healError,
      });
    }
    throw error;
  }
}

function restorePointer(pointer: string, target: string | undefined): void {
  if (target === undefined) {
    removePath(pointer);
    return;
  }
  relinkTo(pointer, target);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}


export function generationPointerPackagePath(profileDir: string, pkg: string): string {
  return join(generationPointerPath(profileDir), 'node_modules', pkg);
}
