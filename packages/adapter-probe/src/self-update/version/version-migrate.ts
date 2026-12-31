import { join } from 'node:path';
import { realDirAt } from '@dsh-workbench/shared/host-internal/supply';

export interface MigrationReport {
  readonly needed: boolean;
  readonly entries: readonly string[];
}

export function migrationReportOf(input: {
  readonly profileDir: string;
  readonly packages: readonly string[];
}): MigrationReport {
  const { packages } = input;
  const entries = packages.filter((pkg) => realDirAt(join(input.profileDir, 'node_modules', pkg)));
  return { needed: entries.length > 0, entries };
}
