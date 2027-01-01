import { closeSync, openSync, readSync, statSync } from 'node:fs';
import { outputTailOf } from '@dsh-workbench/shared/host-internal/platform';
import { now, runningVersionOf } from '@dsh-workbench/shared/host-internal/runtime';
import {
  markerBusyOf,
  markerRunnerGoneOf,
  markerViewStateOf,
  readReinstallRecord,
  readSelfUpdateMarkerFile,
  reinstallRecordFile,
} from '@dsh-workbench/shared/host-internal/supply';
import type {
  SelfUpdateReinstall,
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
    const tail = outputTailOf(buffer.toString('utf8'), {
      lines: 4,
      joiner: ' / ',
      trim: 'lines',
      dropEmpty: true,
    });
    if (tail === '') return undefined;
    return tail.slice(0, 800);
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
  const at = now();
  const state = markerViewStateOf(marker, { at, pidAlive, runningVersion });
  if (marker === undefined || state === undefined) return undefined;
  const owner = marker.profile;
  const busy = markerBusyOf(marker, { at, pidAlive });
  if (profile !== undefined && owner !== undefined && owner !== profile) {
    const reinstall = reinstallOf(paths.dir, profile);
    return reinstall === undefined ? undefined : { state: 'ok', busy, profile, reinstall };
  }
  const reinstall = reinstallOf(paths.dir, profile ?? owner);
  const runnerGone = markerRunnerGoneOf(marker, { at, pidAlive });
  const result: { -readonly [K in keyof WorkbenchSelfUpdate]: WorkbenchSelfUpdate[K] } = {
    state,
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
