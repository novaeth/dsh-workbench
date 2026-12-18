import { lstatSync, readlinkSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { linkDir, removePath } from '../../runtime/fs/fs-write.js';

export const GENERATION_POINTER_DIR = '.dsh-workbench';
export const GENERATION_POINTER_NAME = 'current';
const POINTER_LINK_PREFIX = `link:${GENERATION_POINTER_DIR}/${GENERATION_POINTER_NAME}/`;
const POINTER_LINK_DOT_PREFIX = `link:./${GENERATION_POINTER_DIR}/${GENERATION_POINTER_NAME}/`;

/**
 * profile 里那个稳定指针的路径。
 * @param profileDir 工作台 profile 目录。
 * @returns `<profile>/.dsh-workbench/current`。
 */
export function generationPointerPath(profileDir: string): string {
  return join(profileDir, GENERATION_POINTER_DIR, GENERATION_POINTER_NAME);
}

/**
 * 指针形态的依赖 spec：不随版本变化。
 * @param pkg 受管包名。
 * @returns 指向当前指针的 `link:` spec。
 */
export function generationPointerSpec(pkg: string): string {
  return `${POINTER_LINK_PREFIX}node_modules/${pkg}`;
}

/**
 * 认不认得这是指针形态的 spec；不解析目标，悬空也算。
 * @param spec profile 的依赖 spec。
 * @returns 是指针形态为 `true`。
 */
export function isGenerationPointerSpec(spec: string): boolean {
  const normalized = spec.trim().replace(/\\/gu, '/');
  return normalized.startsWith(POINTER_LINK_PREFIX) || normalized.startsWith(POINTER_LINK_DOT_PREFIX);
}

/**
 * 一条链接该把目标写成什么：Windows 的 junction 要绝对目标，其余平台用相对目标。
 *
 * 相对目标是 ADR-0129 2.1 的要求：DSH_HOME 被移动或拷贝之后链接仍然成立。
 * @param path 链接自己落在哪。
 * @param target 被指向的目标（绝对路径）。
 * @returns 交给 `symlinkSync` 的目标字符串。
 */
export function generationLinkTarget(path: string, target: string): string {
  return process.platform === 'win32' ? target : relative(dirname(path), target);
}

/**
 * 把一条链接重新指到某个绝对目标（恢复、回滚、前滚共用这一处）；已经指对时一个字节都不动。
 * @param path 链接自己落在哪。
 * @param target 绝对目标。
 */
export function relinkTo(path: string, target: string): void {
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (info !== undefined && info.isSymbolicLink() && resolve(dirname(path), readlinkSync(path)) === resolve(target)) {
    return;
  }
  linkDir(generationLinkTarget(path, target), path);
}

/**
 * 读指针指向哪；指针不存在或不是链接时返回 `undefined`，目标不存在也照样返回路径。
 * @param profileDir 工作台 profile 目录。
 * @returns 解析后的绝对目标。
 */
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

/**
 * 把指针指到某一代；已经指对时一个字节都不动。
 *
 * 换指针是 remove + create：建失败时把旧目标接回去，避免留下一条悬空指针。
 * @param profileDir 工作台 profile 目录。
 * @param versionDir 要指过去的 `versions/<版本>` 目录。
 */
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

/**
 * 指针下面某个包的路径；profile 的 `node_modules` 链接指向它，换指针即时换版本。
 * @param profileDir 工作台 profile 目录。
 * @param pkg 受管包名。
 * @returns `<profile>/.dsh-workbench/current/node_modules/<pkg>`。
 */
export function generationPointerPackagePath(profileDir: string, pkg: string): string {
  return join(generationPointerPath(profileDir), 'node_modules', pkg);
}
