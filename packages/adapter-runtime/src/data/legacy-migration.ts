import { existsSync, lstatSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { linkDir } from '@dsh-workbench/shared/host';
import { currentInstallModel } from '../cli/opencli-runtime.js';
import { isolatedHome, userAdapterSiteDir } from '../foundation/paths.js';

export interface LegacyMigrationResult {
  readonly linked: readonly string[];
  readonly skipped: readonly string[];
}

function existsAt(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

function isDirectoryAt(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

export function migrateLegacyOpencliPlugins(): LegacyMigrationResult {
  if (currentInstallModel() !== 'adapter') return { linked: [], skipped: [] };
  const oldSitesDir = join(isolatedHome(), '.opencli', 'plugins');
  let entries: readonly string[];
  try {
    entries = readdirSync(oldSitesDir);
  } catch {
    return { linked: [], skipped: [] };
  }
  const linked: string[] = [];
  const skipped: string[] = [];
  for (const entry of entries) {
    if (entry.startsWith('.')) continue;
    const source = join(oldSitesDir, entry);
    const dest = userAdapterSiteDir(entry);
    try {
      if (existsAt(dest) || !existsSync(source) || !isDirectoryAt(source)) {
        skipped.push(entry);
        continue;
      }
      linkDir(realpathSync(source), dest);
      linked.push(entry);
    } catch {
      skipped.push(entry);
    }
  }
  return { linked, skipped };
}
