import { text } from '../../../contract/guards.js';
import { unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { writeJsonFile } from '../../runtime/fs/fs-write.js';
import { readJsonObject } from '../../runtime/fs/read-json.js';
import type { SelfUpdateReinstallState } from '../../../contract/protocol/bundle-install.js';

export type ReinstallState = SelfUpdateReinstallState;

export interface ReinstallRecord {
  readonly schema: 1;
  readonly state: ReinstallState;
  readonly profile: string;
  readonly profileDir: string;
  readonly version: string;
  readonly from?: string | undefined;
  readonly reason?: string | undefined;
  readonly attempts?: number | undefined;
  readonly at: string;
}

export function reinstallRecordFile(root: string): string {
  return join(root, 'self-update-reinstall.json');
}

export function writeReinstallRecord(file: string, record: ReinstallRecord): void {
  writeJsonFile(file, record);
}

export function clearReinstallRecord(file: string): void {
  try {
    unlinkSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

export function readReinstallRecord(file: string): ReinstallRecord | undefined {
  const record = readJsonObject(file);
  if (record === undefined) return undefined;
  if (record['schema'] !== 1) return undefined;
  const state = record['state'];
  const profile = (text(record['profile']) || undefined);
  const profileDir = (text(record['profileDir']) || undefined);
  const version = (text(record['version']) || undefined);
  const at = (text(record['at']) || undefined);
  if (state !== 'pending' && state !== 'failed') return undefined;
  if (profile === undefined || profileDir === undefined || version === undefined || at === undefined) return undefined;
  const from = (text(record['from']) || undefined);
  const reason = (text(record['reason']) || undefined);
  const attempts = typeof record['attempts'] === 'number' && Number.isInteger(record['attempts']) && record['attempts'] >= 0
    ? record['attempts']
    : undefined;
  return {
    schema: 1,
    state,
    profile,
    profileDir,
    version,
    at,
    ...(from === undefined ? {} : { from }),
    ...(reason === undefined ? {} : { reason }),
    ...(attempts === undefined ? {} : { attempts }),
  };
}

