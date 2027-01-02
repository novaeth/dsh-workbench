import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { logLineOf } from '../../../lib/log-line.js';
import { readJsonObject } from '../../runtime/fs/read-json.js';

export function isCommandFile(name: string): boolean {
  if (name.endsWith('.d.ts') || name.endsWith('.test.ts')) return false;
  if (name.endsWith('.d.js')) return false;
  return name.endsWith('.ts') || name.endsWith('.js');
}

export function pluginManifestOf(dir: string, manifestFile: string): Readonly<Record<string, unknown>> | undefined {
  const parsed = readJsonObject(join(dir, manifestFile));
  if (parsed === undefined || Array.isArray(parsed)) return undefined;
  return parsed;
}

export function commandNamesIn(dir: string, options: { readonly skipTestAndDeclaration?: boolean } = {}): readonly string[] {
  const files = readdirSync(dir).filter((name) =>
    name.endsWith('.js') && (!options.skipTestAndDeclaration || (!name.endsWith('.d.js') && !name.endsWith('.test.js'))),
  );
  return files
    .map((name) => name.slice(0, -3))
    .filter((name) => name !== 'index' && !name.startsWith('_'))
    .sort();
}

export function hasCommandFile(dir: string): boolean {
  if (statSync(dir, { throwIfNoEntry: false })?.isDirectory() !== true) return false;
  try {
    return readdirSync(dir).some(isCommandFile);
  } catch (error) {
    console.warn(logLineOf('无法读取插件目录'), dir, error);
    return false;
  }
}

export function pluginAt(dir: string, manifestFile: string): { readonly name?: string } | undefined {
  const manifest = pluginManifestOf(dir, manifestFile);
  if (manifest === undefined || !hasCommandFile(dir)) return undefined;
  const name = manifest.name;
  return typeof name === 'string' && name.trim() !== '' ? { name: name.trim() } : {};
}

export function pluginFieldAt(dir: string, manifestFile: string, field: string): string | undefined {
  const manifest = pluginManifestOf(dir, manifestFile);
  const value = manifest?.[field];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}
