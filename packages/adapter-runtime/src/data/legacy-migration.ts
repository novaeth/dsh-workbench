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
  return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
}

function isDirectoryAt(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;
}

export function migrateLegacyOpencliPlugins(): LegacyMigrationResult {
  if (currentInstallModel() !== 'adapter') return { linked: [], skipped: [] };
  const oldSitesDir = join(isolatedHome(), '.opencli', 'plugins');
  if (!existsSync(oldSitesDir)) return { linked: [], skipped: [] };
  const entries = readdirSync(oldSitesDir);
  const linked: string[] = [];
  const skippedProblems: string[] = [];
  for (const entry of entries) {
    if (entry.startsWith('.')) continue;
    const source = join(oldSitesDir, entry);
    const dest = userAdapterSiteDir(entry);
    try {
      if (existsAt(dest) || !existsSync(source) || !isDirectoryAt(source)) {
        skippedProblems.push(entry);
        continue;
      }
      linkDir(realpathSync(source), dest);
      linked.push(entry);
    } catch {
      skippedProblems.push(entry);
    }
  }
  return { linked, skipped: skippedProblems };
}
