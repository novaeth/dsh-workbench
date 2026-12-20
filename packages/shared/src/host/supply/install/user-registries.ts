import path from 'node:path';
import { text } from '../../../contract/guards.js';
import { readPackageRecords, writePackageRecords } from './source-record.js';

const FILE_NAME = '.dsh-workbench-user-registries.json';
const FILE_VERSION = 1;

export function userRegistriesFile(profileDir: string): string {
  return path.join(profileDir, FILE_NAME);
}

export function readUserRegistries(profileDir: string | null): Readonly<Record<string, string>> {
  if (profileDir === null) return {};
  const packages = readPackageRecords(userRegistriesFile(profileDir));
  const found: Record<string, string> = {};
  for (const [pkg, record] of Object.entries(packages)) {
    const registry = text(record['registry']);
    if (pkg === '' || registry === '') continue;
    found[pkg] = registry;
  }
  return found;
}

export function userRegistryOf(profileDir: string | null, pkg: string): string | undefined {
  return readUserRegistries(profileDir)[pkg];
}

export function setUserRegistry(profileDir: string, pkg: string, registry: string | null): void {
  const trimmed = pkg.trim();
  if (trimmed === '') return;
  const all = { ...readUserRegistries(profileDir) };
  const value = registry === null ? '' : registry.trim();
  if (value === '') delete all[trimmed];
  else all[trimmed] = value;
  writePackageRecords(
    userRegistriesFile(profileDir),
    FILE_VERSION,
    Object.fromEntries(Object.entries(all).map(([pkg, registry]) => [pkg, { registry }])),
  );
}

export function forgetUserRegistry(profileDir: string, pkg: string): void {
  setUserRegistry(profileDir, pkg, null);
}
