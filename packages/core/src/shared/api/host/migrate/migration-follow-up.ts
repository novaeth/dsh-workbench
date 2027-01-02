import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { asRecord } from '@dsh-workbench/shared/host-internal/guards';
import { readJsonObject } from '@dsh-workbench/shared/host-internal/runtime';
import { isFollowUpDismissed } from './follow-up-dismiss.js';

export interface MigrationFollowUpInput {
  readonly home: string;
  readonly profile: string;
  readonly runtimeRoot?: string | undefined;
}

export const MIGRATION_FOLLOW_UP_ID = 'data-root-migration';

export interface WorkbenchMigrationFollowUp {
  readonly id: typeof MIGRATION_FOLLOW_UP_ID;
  readonly kind: 'data-migration';
  readonly hard: false;
}

function hasEntries(dir: string): boolean {
  try {
    return readdirSync(dir).some((name) => name !== '.DS_Store');
  } catch {
    return false;
  }
}

function legacyDataIn(root: string): boolean {
  return (
    existsSync(join(root, 'storages', 'workspace.json')) ||
    hasEntries(join(root, 'sessions')) ||
    hasEntries(join(root, 'attachments'))
  );
}

function pathsIn(file: string): ReadonlySet<string> {
  const value = readJsonObject(file);
  const tables = asRecord(value?.['tables']);
  const workspaces = asRecord(tables?.['workspaces']);
  if (workspaces === undefined) return new Set();
  const paths = new Set<string>();
  for (const entry of Object.values(workspaces)) {
    const path = asRecord(entry)?.['path'];
    if (typeof path === 'string') paths.add(path);
  }
  return paths;
}

function hasMissingPaths(sourceFile: string, targetFile: string): boolean {
  const source = pathsIn(sourceFile);
  if (source.size === 0) return false;
  const target = pathsIn(targetFile);
  for (const path of source) {
    if (!target.has(path)) return true;
  }
  return false;
}

export function migrationFollowUp(input: MigrationFollowUpInput): WorkbenchMigrationFollowUp | undefined {
  const runtimeRoot = input.runtimeRoot ?? join(input.home, input.profile);
  if (resolve(runtimeRoot) === resolve(input.home)) return undefined;
  if (isFollowUpDismissed(runtimeRoot, MIGRATION_FOLLOW_UP_ID)) return undefined;
  if (!legacyDataIn(runtimeRoot)) return undefined;
  const marker = join(runtimeRoot, '.data-root-shared');
  if (!existsSync(marker)) {
    return { id: MIGRATION_FOLLOW_UP_ID, kind: 'data-migration', hard: false };
  }
  const source = join(runtimeRoot, 'storages', 'workspace.json');
  const target = join(input.home, 'storages', 'workspace.json');
  if (!existsSync(source) || !existsSync(target)) return undefined;
  return hasMissingPaths(source, target)
    ? { id: MIGRATION_FOLLOW_UP_ID, kind: 'data-migration', hard: false }
    : undefined;
}
