import { existsSync, readdirSync, statSync } from 'node:fs';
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
  return statSync(dir, { throwIfNoEntry: false })?.isDirectory() ?? false;
}

function commandsOf(dir: string): readonly string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith('.js') && !file.endsWith('.d.js') && !file.endsWith('.test.js'))
    .map((file) => file.slice(0, -3))
    .filter((name) => name !== 'index' && !name.startsWith('_'))
    .sort();
}

export function installedUserAdapterSites(): readonly UserAdapterSite[] {
  const sitesDir = userAdapterSitesDir();
  if (!existsSync(sitesDir)) return [];
  const entries = readdirSync(sitesDir);
  const sites: UserAdapterSite[] = [];
  for (const entry of entries) {
    if (entry.startsWith('.')) continue;
    const dir = join(sitesDir, entry);
    if (!isSiteDir(dir)) continue;
    const manifest = jsonAt(join(dir, OPENCLI_MANIFEST_FILE));
    const name = textOf(manifest?.['name']) ?? entry;
    const version = textOf(manifest?.['version']) ?? textOf(jsonAt(join(dir, 'package.json'))?.['version']) ?? '';
    sites.push({ name, version, dir, commands: commandsOf(dir) });
  }
  return sites.sort((left, right) => left.name.localeCompare(right.name));
}
