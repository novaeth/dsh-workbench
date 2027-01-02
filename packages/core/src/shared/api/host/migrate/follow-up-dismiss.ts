import { join } from 'node:path';
import { asRecord } from '@dsh-workbench/shared/host-internal/guards';
import { nowIso, readJsonObject, writeJsonFile } from '@dsh-workbench/shared/host-internal/runtime';


const DISMISS_FILE = 'follow-ups.json';

interface DismissedEntry {
  readonly at?: string;
}

function fileOf(runtimeRoot: string): string {
  return join(runtimeRoot, DISMISS_FILE);
}

function readDismissed(runtimeRoot: string): Readonly<Record<string, DismissedEntry>> {
  const value = readJsonObject(fileOf(runtimeRoot));
  if (value === undefined) return {};
  const dismissed = asRecord(value['dismissed']);
  if (dismissed === undefined) return {};
  return dismissed as Readonly<Record<string, DismissedEntry>>;
}

export function isFollowUpDismissed(runtimeRoot: string, id: string): boolean {
  return Object.prototype.hasOwnProperty.call(readDismissed(runtimeRoot), id);
}

export function dismissFollowUp(runtimeRoot: string, id: string): void {
  const dismissed = { ...readDismissed(runtimeRoot), [id]: { at: nowIso() } };
  writeJsonFile(fileOf(runtimeRoot), { dismissed });
}
