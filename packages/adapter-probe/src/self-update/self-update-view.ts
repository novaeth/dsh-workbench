import { closeSync, openSync, readSync, statSync } from 'node:fs';
import {
  markerBusyOf,
  markerConfirmedOf,
  markerRunnerGoneOf,
  now,
  readReinstallRecord,
  readSelfUpdateMarkerFile,
  reinstallRecordFile,
  runningVersionOf,
} from '@dsh-workbench/shared/host';
import type {
  SelfUpdateReinstall,
  SelfUpdateState,
  WorkbenchSelfUpdate,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { selfUpdatePaths } from './self-update-plan.js';
import { pidAlive } from './self-update-alive.js';

function readTail(file: string): string | undefined {
  try {
    const info = statSync(file);
    if (!info.isFile() || info.size === 0) return undefined;
    const start = Math.max(0, info.size - 4096);
    const length = info.size - start;
    const buffer = Buffer.alloc(length);
    const fd = openSync(file, 'r');
    try {
      readSync(fd, buffer, 0, length, start);
    } finally {
      closeSync(fd);
    }
    const lines = buffer
      .toString('utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '');
    if (lines.length === 0) return undefined;
    return lines.slice(-4).join(' / ').slice(0, 800);
  } catch {
    return undefined;
  }
}

export function readSelfUpdateView(
  profile?: string,
  runningVersion: string | undefined = runningVersionOf(import.meta.url),
): WorkbenchSelfUpdate | undefined {
  const paths = selfUpdatePaths();
  const marker = readSelfUpdateMarkerFile(paths.marker);
  if (marker === undefined || marker.state === undefined) return undefined;
  const state = marker.state;
  const owner = marker.profile;
  const at = now();
  const busy = markerBusyOf(marker, { at, pidAlive });
  if (profile !== undefined && owner !== undefined && owner !== profile) {
    const reinstall = reinstallOf(paths.dir, profile);
    return reinstall === undefined ? undefined : { state: 'ok', busy, profile, reinstall };
  }
  const reinstall = reinstallOf(paths.dir, profile ?? owner);
  const runnerGone = markerRunnerGoneOf(marker, { at, pidAlive });
  const confirmed = markerConfirmedOf(marker, runningVersion);
  const result: { -readonly [K in keyof WorkbenchSelfUpdate]: WorkbenchSelfUpdate[K] } = {
    state: (runnerGone ? 'failed' : confirmed ? 'ok' : state) as SelfUpdateState,
    busy,
  };
  if (marker.migration === true) result.migration = true;
  if (owner !== undefined) result.profile = owner;
  if (marker.from !== undefined) result.from = marker.from;
  if (marker.to !== undefined) result.to = marker.to;
  if (marker.version !== undefined) result.version = marker.version;
  if (marker.at !== undefined) result.at = marker.at;
  if (reinstall !== undefined) result.reinstall = reinstall;
  if (runnerGone) result.reason = 'incomplete';
  else if (marker.reason !== undefined) result.reason = marker.reason;
  if (marker.failure !== undefined) result.failure = marker.failure;
  if (marker.requirements !== undefined) result.requirements = marker.requirements;
  if (marker.runtimeVersion !== undefined) result.runtimeVersion = marker.runtimeVersion;
  const tail = readTail(paths.log);
  if (tail !== undefined) result.tail = tail;
  if (marker.progress !== undefined) result.progress = marker.progress;
  return result;
}

function reinstallOf(root: string, owner: string | undefined): SelfUpdateReinstall | undefined {
  const record = readReinstallRecord(reinstallRecordFile(root));
  if (record === undefined) return undefined;
  if (owner !== undefined && record.profile !== owner) return undefined;
  return {
    state: record.state,
    ...(record.reason === undefined ? {} : { reason: record.reason }),
    ...(record.attempts === undefined ? {} : { attempts: record.attempts }),
    ...(record.at === undefined ? {} : { at: record.at }),
  };
}
