import path from 'node:path';
import { text } from '../../../contract/guards.js';
import { readPackageRecords, writePackageRecords } from './source-record.js';

export interface InstalledSource {
  readonly version: string;
  readonly registry: string;
}

export type InstalledSourceMap = Readonly<Record<string, InstalledSource>>;

const FILE_NAME = '.dsh-workbench-sources.json';
const FILE_VERSION = 1;

export function installedSourcesFile(profileDir: string): string {
  return path.join(profileDir, FILE_NAME);
}

export function readInstalledSources(profileDir: string | null): InstalledSourceMap {
  if (profileDir === null) return {};
  const packages = readPackageRecords(installedSourcesFile(profileDir));
  const found: Record<string, InstalledSource> = {};
  for (const [pkg, record] of Object.entries(packages)) {
    const version = text(record['version']);
    const registry = text(record['registry']);
    if (pkg === '' || version === '' || registry === '') continue;
    found[pkg] = { version, registry };
  }
  return found;
}

export function packageSourceOf(profileDir: string | null, pkg: string): InstalledSource | undefined {
  return readInstalledSources(profileDir)[pkg];
}

function writeInstalledSources(profileDir: string, sources: InstalledSourceMap): void {
  writePackageRecords(installedSourcesFile(profileDir), FILE_VERSION, sources);
}

export function rememberPackageSource(profileDir: string, pkg: string, source: InstalledSource): void {
  const trimmed = pkg.trim();
  if (trimmed === '' || source.version.trim() === '' || source.registry.trim() === '') return;
  const all = { ...readInstalledSources(profileDir) };
  all[trimmed] = { version: source.version.trim(), registry: source.registry.trim() };
  writeInstalledSources(profileDir, all);
}

export function forgetPackageSource(profileDir: string, pkg: string): void {
  const all = { ...readInstalledSources(profileDir) };
  if (all[pkg] === undefined) return;
  delete all[pkg];
  writeInstalledSources(profileDir, all);
}
