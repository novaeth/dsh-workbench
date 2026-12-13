import { closeSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import {
  now,
  readBootRecord,
  readReinstallRecord,
  reinstallRecordFile,
  updateLeaseActive,
} from '@dsh-workbench/shared/host';
import { selfUpdatePaths, selfUpdateUpFile } from './self-update-plan.js';
import { pidAlive } from './self-update-alive.js';
import {
  SELF_UPDATE_FAILURES,
  SELF_UPDATE_REASONS,
  SELF_UPDATE_RUNNING_TTL_MS,
  SELF_UPDATE_STATES,
  SELF_UPDATE_STEP_KINDS,
  type SelfUpdateFailure,
  type SelfUpdateProgress,
  type SelfUpdateReason,
  type SelfUpdateReinstall,
  type SelfUpdateState,
  type WorkbenchSelfUpdate,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';

function asText(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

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

export function readSelfUpdateView(profile?: string): WorkbenchSelfUpdate | undefined {
  const paths = selfUpdatePaths();
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(paths.marker, 'utf8'));
  } catch {
    return undefined;
  }
  if (typeof raw !== 'object' || raw === null) return undefined;
  const record = raw as Readonly<Record<string, unknown>>;
  const state = asText(record.state);
  if (state === undefined || !(SELF_UPDATE_STATES as readonly string[]).includes(state)) return undefined;
  const owner = asText(record.profile);
  const committed = state === 'pending-restart' && record.committed === true;
  const busy = updateLeaseActive(paths.dir) && !committed;
  if (profile !== undefined && owner !== undefined && owner !== profile) {
    const reinstall = reinstallOf(paths.dir, profile);
    return reinstall === undefined ? undefined : { state: 'ok', busy, profile, reinstall };
  }
  const from = asText(record.from);
  const to = asText(record.to);
  const version = asText(record.version);
  const at = asText(record.at);
  const reason = asText(record.reason);
  const failure = asText(record.failure);
  const requirements = requirementsOf(record.requirements);
  const runtimeVersion = asText(record.runtimeVersion);
  const tail = readTail(paths.log);
  const progress = progressOf(record.progress);
  const confirmed =
    state === 'pending-restart' &&
    version !== undefined &&
    readBootRecord(selfUpdateUpFile())?.version === version;
  const pid = typeof record.pid === 'number' ? record.pid : undefined;
  const startedAt = typeof record.at === 'string' ? Date.parse(record.at) : Number.NaN;
  const runnerGone =
    state === 'running' &&
    (pid !== undefined ? !pidAlive(pid) : Number.isFinite(startedAt) && now() - startedAt >= SELF_UPDATE_RUNNING_TTL_MS);
  const reinstall = reinstallOf(paths.dir, profile ?? owner);
  const result: { -readonly [K in keyof WorkbenchSelfUpdate]: WorkbenchSelfUpdate[K] } = {
    state: (runnerGone ? 'failed' : confirmed ? 'ok' : state) as SelfUpdateState,
    busy,
  };
  if (record.migration === true) result.migration = true;
  if (owner !== undefined) result.profile = owner;
  if (from !== undefined) result.from = from;
  if (to !== undefined) result.to = to;
  if (version !== undefined) result.version = version;
  if (at !== undefined) result.at = at;
  if (reinstall !== undefined) result.reinstall = reinstall;
  if (runnerGone) result.reason = 'incomplete';
  else if (reason !== undefined && (SELF_UPDATE_REASONS as readonly string[]).includes(reason)) {
    result.reason = reason as SelfUpdateReason;
  }
  if (failure !== undefined && (SELF_UPDATE_FAILURES as readonly string[]).includes(failure)) {
    result.failure = failure as SelfUpdateFailure;
  }
  if (requirements !== undefined) result.requirements = requirements;
  if (runtimeVersion !== undefined) result.runtimeVersion = runtimeVersion;
  if (tail !== undefined) result.tail = tail;
  if (progress !== undefined) result.progress = progress;
  return result;
}

function progressOf(raw: unknown): SelfUpdateProgress | undefined {
  const record = recordOf(raw);
  if (record === undefined) return undefined;
  const done = typeof record.done === 'number' ? record.done : Number.NaN;
  const total = typeof record.total === 'number' ? record.total : Number.NaN;
  const step = asText(record.step);
  if (!Number.isInteger(done) || !Number.isInteger(total) || done < 0 || total <= 0 || done > total) return undefined;
  if (step === undefined || !(SELF_UPDATE_STEP_KINDS as readonly string[]).includes(step)) return undefined;
  return { done, total, step: step as SelfUpdateProgress['step'] };
}

function recordOf(raw: unknown): Readonly<Record<string, unknown>> | undefined {
  if (Array.isArray(raw) || typeof raw !== 'object') return undefined;
  return raw === null ? undefined : (raw as Readonly<Record<string, unknown>>);
}

function requirementsOf(raw: unknown): Readonly<Record<string, string>> | undefined {
  const record = recordOf(raw);
  if (record === undefined) return undefined;
  const found = Object.entries(record).filter((entry): entry is [string, string] => typeof entry[1] === 'string');
  return found.length === 0 ? undefined : Object.fromEntries(found);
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
