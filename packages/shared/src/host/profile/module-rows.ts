import { existsSync, readFileSync } from 'node:fs';
import { patchFilePathOf } from '../patch/patch.js';
import {
  MODULE_ROW_PREFIX,
  readPatchDocument,
  type ModuleRow,
} from '../patch/patch-document.js';

export type { ModuleRow } from '../patch/patch-document.js';

export interface ModuleRowSource {
  readonly unit: string;
  readonly pkg: string;
  readonly shipsBundle?: boolean | undefined;
}

export function moduleRowId(unit: string): string {
  return `${MODULE_ROW_PREFIX}${unit}`;
}

export function moduleRowsFrom(modules: readonly ModuleRowSource[]): readonly ModuleRow[] {
  return modules
    .filter((module) => module.shipsBundle !== true)
    .map((module) => ({ id: moduleRowId(module.unit), name: module.pkg }));
}

function parsedOrThrow(text: string) {
  const read = readPatchDocument(text);
  if (!read.ok) throw new Error(read.reason);
  return read.document;
}

export function moduleRowsIn(text: string): readonly ModuleRow[] {
  return parsedOrThrow(text).moduleRows();
}

export function withModuleRows(text: string, rows: readonly ModuleRow[]): string {
  return parsedOrThrow(text).withModuleRows(rows);
}

export function setModuleRowsDisabled(text: string, disabled: boolean): string {
  return parsedOrThrow(text).setModuleRowsDisabled(disabled);
}

export function hasModuleRow(profileDir: string, pkg: string): boolean {
  const file = patchFilePathOf(profileDir);
  if (!existsSync(file)) return false;
  try {
    return moduleRowsIn(readFileSync(file, 'utf8')).some((row) => row.name === pkg);
  } catch {
    return false;
  }
}
