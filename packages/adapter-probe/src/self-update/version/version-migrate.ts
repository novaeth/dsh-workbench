import { lstatSync } from 'node:fs';
import { join } from 'node:path';

export interface MigrationReport {
  readonly needed: boolean;
  readonly entries: readonly string[];
}

export function isRealDir(path: string): boolean {
  try {
    const info = lstatSync(path);
    return info.isSymbolicLink() ? false : info.isDirectory();
  } catch {
    return false;
  }
}

export function migrationReportOf(input: {
  readonly profileDir: string;
  readonly packages: readonly string[];
}): MigrationReport {
  const { packages } = input;
  const entries = packages.filter((pkg) => isRealDir(join(input.profileDir, 'node_modules', pkg)));
  return { needed: entries.length > 0, entries };
}
