import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { E2ERuntime, SceneInfo } from './types.js';

export const ROOT = path.resolve(fileURLToPath(new URL('../../..', import.meta.url)));
export const E2E_DIR = path.join(ROOT, 'tests', 'e2e');

function dirOf(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? path.join(E2E_DIR, fallback) : path.resolve(ROOT, trimmed);
}

export const RUNTIME_DIR = dirOf(process.env.WB_E2E_RUNTIME_DIR, '.runtime');
export const REPORTS_DIR = dirOf(process.env.WB_E2E_REPORTS_DIR, 'reports');
export const runtimeFile = path.join(RUNTIME_DIR, 'runtime.json');
export const scenesFile = path.join(RUNTIME_DIR, 'scenes.json');
export const storageFile = path.join(RUNTIME_DIR, 'storage.json');
export const chromeFile = path.join(RUNTIME_DIR, 'chrome.json');
export const workbenchLog = path.join(REPORTS_DIR, 'workbench.log');
export const dshHome = path.join(RUNTIME_DIR, 'dsh-home');
export const profileName = 'dev-scenes';
export const profileDir = path.join(dshHome, 'profiles', profileName);
export const coreRoot = path.join(ROOT, 'packages', 'core');
export const devPluginRoot = path.join(ROOT, 'packages', 'dev-plugin');

export function ensureRuntimeDir(): void {
  mkdirSync(RUNTIME_DIR, { recursive: true });
  mkdirSync(REPORTS_DIR, { recursive: true });
}

export function writeJson(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

export function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, 'utf8')) as T;
}

export function readRuntime(): E2ERuntime {
  return readJson<E2ERuntime>(runtimeFile);
}

export function writeRuntime(runtime: E2ERuntime): void {
  writeJson(runtimeFile, runtime);
}

export function readScenes(): SceneInfo[] {
  return readJson<SceneInfo[]>(scenesFile);
}

export function writeScenes(scenes: readonly SceneInfo[]): void {
  writeJson(scenesFile, scenes);
}

export function exists(file: string): boolean {
  return existsSync(file);
}
