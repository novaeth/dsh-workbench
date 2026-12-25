import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { jsonAt, textOf } from '../cli/json-file.js';
import { OPENCLI_MANIFEST_FILE, userAdapterSitesDir } from '../foundation/paths.js';

export interface UserAdapterSite {
  readonly name: string;
  readonly version: string;
  readonly dir: string;
  readonly commands: readonly string[];
}

function isSiteDir(dir: string): boolean {
  try {
    return statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function commandsOf(dir: string): readonly string[] {
  try {
    return readdirSync(dir)
      .filter((file) => file.endsWith('.js') && !file.endsWith('.d.js') && !file.endsWith('.test.js'))
      .map((file) => file.slice(0, -3))
      .filter((name) => name !== 'index' && !name.startsWith('_'))
      .sort();
  } catch {
    return [];
  }
}

export function installedUserAdapterSites(): readonly UserAdapterSite[] {
  let entries: readonly string[];
  try {
    entries = readdirSync(userAdapterSitesDir());
  } catch {
    return [];
  }
  const sites: UserAdapterSite[] = [];
  for (const entry of entries) {
    if (entry.startsWith('.')) continue;
    const dir = join(userAdapterSitesDir(), entry);
    if (!isSiteDir(dir)) continue;
    const manifest = jsonAt(join(dir, OPENCLI_MANIFEST_FILE));
    const name = textOf(manifest?.['name']) ?? entry;
    const version = textOf(manifest?.['version']) ?? textOf(jsonAt(join(dir, 'package.json'))?.['version']) ?? '';
    sites.push({ name, version, dir, commands: commandsOf(dir) });
  }
  return sites.sort((left, right) => left.name.localeCompare(right.name));
}
