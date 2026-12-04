import { lstatSync, readlinkSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { linkDir, removePath } from '../runtime/fs-write.js';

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
 * @param profileDir 工作台 profile 目录。
 * @param versionDir 要指过去的 `versions/<版本>` 目录。
 */
export function writeGenerationPointer(profileDir: string, versionDir: string): void {
  const current = generationPointerTarget(profileDir);
  if (current !== undefined && resolve(current) === resolve(versionDir)) return;
  const pointer = generationPointerPath(profileDir);
  const target = process.platform === 'win32' ? versionDir : relative(dirname(pointer), versionDir);
  linkDir(target, pointer);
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

/**
 * 删掉指针；目标不存在也当成功。
 * @param profileDir 工作台 profile 目录。
 */
export function clearGenerationPointer(profileDir: string): void {
  removePath(generationPointerPath(profileDir));
}
