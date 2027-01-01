import { existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, renameSync, rmdirSync, statSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { hostInside, linkDir } from '@dsh-workbench/shared/host-internal/runtime';
import { isolatedHome, userAdapterSiteDir, userAdapterSitesDir } from '../foundation/paths.js';

export interface LegacyMigrationResult {
  readonly linked: readonly string[];
  readonly skipped: readonly string[];
}

function statAt(path: string) {
  return lstatSync(path, { throwIfNoEntry: false });
}

function isUsableDir(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;
}

function linkTargetOf(path: string): string | undefined {
  const stat = statAt(path);
  if (stat === undefined) return undefined;
  if (stat.isSymbolicLink() && !existsSync(path)) return undefined;
  return realpathSync(path);
}

function newSitesPointingInto(root: string): boolean {
  const sitesDir = userAdapterSitesDir();
  if (!existsSync(sitesDir)) return false;
  for (const entry of readdirSync(sitesDir)) {
    const site = join(sitesDir, entry);
    const stat = statAt(site);
    if (stat?.isSymbolicLink() !== true) continue;
    const target = linkTargetOf(site);
    if (target === undefined) continue;
    if (hostInside(root, target, { equal: false })) return true;
  }
  return false;
}

function adoptLink(source: string, dest: string): boolean {
  const target = linkTargetOf(source);
  if (target === undefined || !isUsableDir(target)) return false;
  const destStat = statAt(dest);
  if (destStat !== undefined) {
    if (destStat.isDirectory()) return false;
    if (destStat.isSymbolicLink() && isUsableDir(dest)) {
      unlinkSync(source);
      return true;
    }
    unlinkSync(dest);
  }
  linkDir(target, dest);
  unlinkSync(source);
  return true;
}

function adoptDirectory(source: string, dest: string): boolean {
  const destStat = statAt(dest);
  if (destStat === undefined) {
    mkdirSync(dirname(dest), { recursive: true });
    renameSync(source, dest);
    return true;
  }
  if (!destStat.isSymbolicLink()) return false;
  const destTarget = linkTargetOf(dest);
  const sourceTarget = linkTargetOf(source);
  if (sourceTarget === undefined) return false;
  if (destTarget !== undefined && destTarget !== sourceTarget) return false;
  unlinkSync(dest);
  mkdirSync(dirname(dest), { recursive: true });
  renameSync(source, dest);
  return true;
}

export function upgradeLegacyOpencliPlugins(log?: (message: string) => void): LegacyMigrationResult {
  try {
    const oldSitesDir = join(isolatedHome(), '.opencli', 'plugins');
    if (!existsSync(oldSitesDir)) return { linked: [], skipped: [] };
    const oldRoot = linkTargetOf(oldSitesDir);
    if (oldRoot === undefined) return { linked: [], skipped: [] };
    const linked: string[] = [];
    const skippedProblems: string[] = [];
    for (const entry of readdirSync(oldSitesDir)) {
      if (entry.startsWith('.')) continue;
      const source = join(oldSitesDir, entry);
      const dest = userAdapterSiteDir(entry);
      try {
        const stat = statAt(source);
        if (stat === undefined) continue;
        const adopted = stat.isSymbolicLink()
          ? adoptLink(source, dest)
          : stat.isDirectory()
            ? adoptDirectory(source, dest)
            : false;
        if (adopted) linked.push(entry);
        else skippedProblems.push(entry);
      } catch {
        skippedProblems.push(entry);
      }
    }
    if (!newSitesPointingInto(oldRoot)) {
      try {
        rmdirSync(oldSitesDir);
      } catch {
        skippedProblems.push('.opencli/plugins');
      }
    }
    return { linked, skipped: skippedProblems };
  } catch (error) {
    log?.(`旧插件升级没做成：${String(error)}`);
    return { linked: [], skipped: [] };
  }
}
