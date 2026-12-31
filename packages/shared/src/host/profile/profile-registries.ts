import type { RegistryEntry, RegistryNotebook } from '../adapters/adapter-types.js';
import { scopeOf } from '../adapters/adapter-types.js';
import {
  normalizeRegistry,
  registryAddressOf,
  sameRegistryAddress,
} from '../../lib/registry-address.js';
import fs from 'node:fs';
import path from 'node:path';
import { writeTextFile } from '../runtime/fs/fs-write.js';
import { lockEntriesOf } from '../supply/install/pnpm-lock.js';
import {
  npmrcRegistryLineOf,
  removeRegistry,
  setRegistry,
} from '../supply/npm/npmrc.js';
export const REGISTRY_MARKER =
  '# dsh-workbench 写的：这一行的包只在这个源上（dsh 卸载没有源参数，pnpm 得问得到）';

export function sourcesFromLockfile(text: string): readonly RegistryEntry[] {
  const found = new Map<string, string | null>();
  for (const entry of lockEntriesOf(text)) {
    if (entry.registry === undefined) continue;
    const scope = scopeOf(entry.name);
    if (scope === null) continue;
    const parsed = registryAddressOf(entry.registry);
    if (!parsed.ok) continue;
    const root = parsed.address;
    const seen = found.get(scope);
    if (seen === undefined) found.set(scope, root);
    else if (!sameRegistryAddress(seen, root)) found.set(scope, null);
  }
  return [...found.entries()]
    .filter((entry): entry is [string, string] => entry[1] !== null)
    .map(([scope, registry]) => ({ scope, registry }));
}

export interface RegistryConfigMerge {
  readonly text: string;
  readonly added: readonly string[];
}

export function mergeRegistryConfig(text: string, entries: readonly RegistryEntry[]): RegistryConfigMerge {
  const appended: string[] = [];
  const added: string[] = [];
  for (const entry of entries) {
    const key = `${entry.scope}:registry`;
    if (entry.registry.trim() === '' || npmrcRegistryLineOf(text, entry.scope) !== undefined) continue;
    const line = `${key}=${normalizeRegistry(entry.registry)}`;
    appended.push(line);
    added.push(key);
  }
  if (appended.length === 0) return { text, added: [] };
  const base = text === '' ? '' : text.endsWith('\n') ? text : `${text}\n`;
  const marker = base.includes(REGISTRY_MARKER) ? '' : `${REGISTRY_MARKER}\n`;
  return { text: `${base}${marker}${appended.join('\n')}\n`, added };
}

export function replaceScopeRegistry(text: string, scope: string, registry: string): string {
  return setRegistry(text, scope, registry);
}

function readNpmrc(file: string): string {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

function writeNpmrc(file: string, text: string): void {
  writeTextFile(file, text, { mode: 0o600 });
}

export function createRegistryNotebook(dir: string | null): RegistryNotebook {
  return {
    sources() {
      if (dir === null) return [];
      try {
        return sourcesFromLockfile(fs.readFileSync(path.join(dir, 'pnpm-lock.yaml'), 'utf8'));
      } catch {
        return [];
      }
    },
    remember(entries) {
      if (dir === null || entries.length === 0) return [];
      const file = path.join(dir, '.npmrc');
      const merged = mergeRegistryConfig(readNpmrc(file), entries);
      if (merged.added.length === 0) return [];
      writeNpmrc(file, merged.text);
      return merged.added;
    },
    swapScope(scope, registry) {
      if (dir === null || scope.trim() === '' || registry.trim() === '') return () => {};
      const file = path.join(dir, '.npmrc');
      const name = scope.trim();
      const key = `${name}:registry`;
      const value = normalizeRegistry(registry);
      const before = readNpmrc(file);
      const previous = npmrcRegistryLineOf(before, name);
      const after = replaceScopeRegistry(before, name, registry);
      if (after === before) return () => {};
      writeNpmrc(file, after);
      return () => {
        const now = readNpmrc(file);
        if (now === after) {
          if (before === '') fs.rmSync(file, { force: true });
          else writeNpmrc(file, before);
          return;
        }
        if (npmrcRegistryLineOf(now, name) !== `${key}=${value}`) return;
        writeNpmrc(file, previous === undefined ? removeRegistry(now, name) : now.replace(`${key}=${value}`, previous));
      };
    },
  };
}
