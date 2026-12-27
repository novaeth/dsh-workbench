import dayjs from 'dayjs';
import { readJsonObject } from '../../runtime/fs/read-json.js';
import { writeJsonFile } from '../../runtime/fs/fs-write.js';
import type { SelfUpdateRequest } from '../../adapters/adapter-types.js';
import {
  SELF_UPDATE_FAILURES,
  SELF_UPDATE_REASONS,
  SELF_UPDATE_RUNNING_TTL_MS,
  SELF_UPDATE_STATES,
  SELF_UPDATE_STEP_KINDS,
  type SelfUpdateFailure,
  type SelfUpdateProgress,
  type SelfUpdateReason,
  type SelfUpdateState,
} from '../../../contract/protocol/bundle-install.js';
import { UPDATE_JOURNAL_STATES, type UpdateJournalState } from './update-journal-types.js';

export interface SelfUpdateMarkerData {
  readonly dshHome?: string | undefined;
  readonly profile?: string | undefined;
  readonly pkg?: string | undefined;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  readonly running?: string | undefined;
  readonly dshVersion?: string | undefined;
  readonly pinned?: boolean | undefined;
  readonly registry?: string | undefined;
  readonly state?: SelfUpdateState | undefined;
  readonly version?: string | undefined;
  readonly at?: string | undefined;
  readonly pid?: number | undefined;
  readonly migration?: boolean | undefined;
  readonly reason?: SelfUpdateReason | undefined;
  readonly failure?: SelfUpdateFailure | undefined;
  readonly requirements?: Readonly<Record<string, string>> | undefined;
  readonly runtimeVersion?: string | undefined;
  readonly phase?: UpdateJournalState | undefined;
  readonly committed?: boolean | undefined;
  readonly progress?: SelfUpdateProgress | undefined;
  readonly packages?: readonly string[] | undefined;
}

export type SelfUpdateMarker = SelfUpdateRequest & SelfUpdateMarkerData & {
  readonly state: SelfUpdateState;
  readonly version: string;
  readonly at: string;
};

export type SelfUpdateMarkerPatch = Partial<SelfUpdateMarkerData>;

export interface SelfUpdateMarkerStart {
  readonly kind: 'start';
  readonly request: SelfUpdateRequest;
  readonly at: string;
  readonly migration?: boolean | undefined;
}

export interface SelfUpdateMarkerRunner {
  readonly kind: 'runner';
  readonly marker: SelfUpdateMarkerData;
  readonly pid: number;
}

export interface SelfUpdateMarkerProgress {
  readonly kind: 'progress';
  readonly marker: SelfUpdateMarkerData;
  readonly progress: SelfUpdateProgress;
  readonly at: string;
}

export interface SelfUpdateMarkerCommitted {
  readonly kind: 'committed';
  readonly marker: SelfUpdateMarkerData;
  readonly version: string;
  readonly at: string;
}

export interface SelfUpdateMarkerFailed {
  readonly kind: 'failed';
  readonly marker: SelfUpdateMarkerData;
  readonly version: string;
  readonly at: string;
  readonly failure?: SelfUpdateFailure | undefined;
  readonly requirements?: Readonly<Record<string, string>> | undefined;
  readonly runtimeVersion?: string | undefined;
}

export interface SelfUpdateMarkerOk {
  readonly kind: 'ok';
  readonly marker: SelfUpdateMarkerData;
  readonly version: string;
  readonly at: string;
  readonly phase?: UpdateJournalState | undefined;
  readonly committed?: boolean | undefined;
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

export type SelfUpdateMarkerWrite =
  | SelfUpdateMarkerStart
  | DistributiveOmit<Exclude<SelfUpdateMarkerEvent, SelfUpdateMarkerStart>, 'marker'>;

export type SelfUpdateMarkerEvent =
  | SelfUpdateMarkerStart
  | SelfUpdateMarkerRunner
  | SelfUpdateMarkerProgress
  | SelfUpdateMarkerCommitted
  | SelfUpdateMarkerFailed
  | SelfUpdateMarkerOk;

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function stateOf(value: unknown): SelfUpdateState | undefined {
  return typeof value === 'string' && (SELF_UPDATE_STATES as readonly string[]).includes(value)
    ? (value as SelfUpdateState)
    : undefined;
}

function reasonOf(value: unknown): SelfUpdateReason | undefined {
  return typeof value === 'string' && (SELF_UPDATE_REASONS as readonly string[]).includes(value)
    ? (value as SelfUpdateReason)
    : undefined;
}

function failureOf(value: unknown): SelfUpdateFailure | undefined {
  return typeof value === 'string' && (SELF_UPDATE_FAILURES as readonly string[]).includes(value)
    ? (value as SelfUpdateFailure)
    : undefined;
}

function phaseOf(value: unknown): UpdateJournalState | undefined {
  return typeof value === 'string' && (UPDATE_JOURNAL_STATES as readonly string[]).includes(value)
    ? (value as UpdateJournalState)
    : undefined;
}

function progressOf(value: unknown): SelfUpdateProgress | undefined {
  if (Array.isArray(value) || typeof value !== 'object' || value === null) return undefined;
  const record = value as Readonly<Record<string, unknown>>;
  const done = typeof record['done'] === 'number' ? record['done'] : Number.NaN;
  const total = typeof record['total'] === 'number' ? record['total'] : Number.NaN;
  const step = record['step'];
  if (!Number.isInteger(done) || !Number.isInteger(total) || done < 0 || total <= 0 || done > total) return undefined;
  if (typeof step !== 'string' || !(SELF_UPDATE_STEP_KINDS as readonly string[]).includes(step)) return undefined;
  return { done, total, step: step as SelfUpdateProgress['step'] };
}

function requirementsOf(value: unknown): Readonly<Record<string, string>> | undefined {
  if (Array.isArray(value) || typeof value !== 'object' || value === null) return undefined;
  const found = Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string');
  return found.length === 0 ? undefined : Object.fromEntries(found);
}

function packagesOf(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const names = [
    ...new Set(
      value
        .filter((one): one is string => typeof one === 'string' && one.trim() !== '')
        .map((one) => one.trim()),
    ),
  ];
  return names.length === 0 ? undefined : names;
}

type MarkerDraft = { -readonly [K in keyof SelfUpdateMarkerData]: SelfUpdateMarkerData[K] };

function putValue<K extends keyof SelfUpdateMarkerData>(
  draft: MarkerDraft,
  key: K,
  value: SelfUpdateMarkerData[K],
): void {
  if (value !== undefined) draft[key] = value;
}

function markerDataOf(raw: Readonly<Record<string, unknown>>): SelfUpdateMarkerData {
  const result: MarkerDraft = {};
  const texts = [
    'dshHome',
    'profile',
    'pkg',
    'from',
    'to',
    'running',
    'dshVersion',
    'registry',
    'version',
    'at',
    'runtimeVersion',
  ] as const;
  for (const key of texts) {
    const value = textOf(raw[key]);
    if (value !== undefined) result[key] = value;
  }
  if (typeof raw['pinned'] === 'boolean') result.pinned = raw['pinned'];
  putValue(result, 'state', stateOf(raw['state']));
  putValue(result, 'reason', reasonOf(raw['reason']));
  putValue(result, 'failure', failureOf(raw['failure']));
  putValue(result, 'phase', phaseOf(raw['phase']));
  if (raw['migration'] === true) result.migration = true;
  if (typeof raw['committed'] === 'boolean') result.committed = raw['committed'];
  if (typeof raw['pid'] === 'number') result.pid = raw['pid'];
  putValue(result, 'requirements', requirementsOf(raw['requirements']));
  putValue(result, 'progress', progressOf(raw['progress']));
  putValue(result, 'packages', packagesOf(raw['packages']));
  return result;
}

export function readSelfUpdateMarkerFile(file: string): SelfUpdateMarkerData | undefined {
  const raw = readJsonObject(file);
  if (raw === undefined || Array.isArray(raw)) return undefined;
  return markerDataOf(raw);
}

export function markerWith<T extends SelfUpdateMarkerData>(base: T, patch: SelfUpdateMarkerPatch): T {
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(base)) {
    if (value !== undefined) next[key] = value;
  }
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) next[key] = value;
  }
  return next as T;
}

export function markerTransitionOf(event: SelfUpdateMarkerStart): SelfUpdateMarker;
export function markerTransitionOf(event: SelfUpdateMarkerEvent): SelfUpdateMarkerData;
export function markerTransitionOf(event: SelfUpdateMarkerEvent): SelfUpdateMarkerData {
  if (event.kind === 'start') {
    return {
      ...event.request,
      state: 'running',
      version: event.request.from,
      at: event.at,
      ...(event.migration === true ? { migration: true } : {}),
    };
  }
  if (event.kind === 'runner') return markerWith(event.marker, { pid: event.pid });
  if (event.kind === 'progress') return markerWith(event.marker, { progress: event.progress, at: event.at });
  if (event.kind === 'committed') {
    return markerWith(event.marker, {
      state: 'pending-restart',
      version: event.version,
      at: event.at,
      phase: 'committed',
      committed: true,
    });
  }
  if (event.kind === 'failed') {
    return markerWith(event.marker, {
      state: 'failed',
      version: event.version,
      reason: 'incomplete',
      at: event.at,
      failure: event.failure,
      requirements: event.requirements,
      runtimeVersion: event.runtimeVersion,
    });
  }
  return markerWith(event.marker, {
    state: 'ok',
    version: event.version,
    at: event.at,
    phase: event.phase,
    committed: event.committed,
  });
}

export function writeSelfUpdateMarker(
  file: string,
  event: SelfUpdateMarkerWrite,
  fallback: SelfUpdateMarkerData = {},
): SelfUpdateMarkerData {
  const next =
    event.kind === 'start'
      ? markerTransitionOf(event)
      : markerTransitionOf({ ...event, marker: readSelfUpdateMarkerFile(file) ?? fallback });
  writeJsonFile(file, next);
  return next;
}

export function markerBusyOf(
  marker: SelfUpdateMarkerData | undefined,
  input: { readonly at: number | Date; readonly pidAlive: (pid: number) => boolean },
): boolean {
  if (marker === undefined) return false;
  if (marker.state === 'queued') return marker.pid !== undefined && input.pidAlive(marker.pid);
  if (marker.state !== 'running') return false;
  if (marker.pid !== undefined) return input.pidAlive(marker.pid);
  const started = marker.at === undefined ? Number.NaN : dayjs(marker.at).valueOf();
  if (!Number.isFinite(started)) return true;
  const at = dayjs(input.at).valueOf();
  return at - started < SELF_UPDATE_RUNNING_TTL_MS;
}

export function markerRunnerGoneOf(
  marker: SelfUpdateMarkerData | undefined,
  input: { readonly at: number | Date; readonly pidAlive: (pid: number) => boolean },
): boolean {
  if (marker === undefined || marker.state !== 'running') return false;
  if (marker.pid !== undefined) return !input.pidAlive(marker.pid);
  const started = marker.at === undefined ? Number.NaN : dayjs(marker.at).valueOf();
  const at = dayjs(input.at).valueOf();
  return Number.isFinite(started) && at - started >= SELF_UPDATE_RUNNING_TTL_MS;
}

export function markerConfirmedOf(
  marker: SelfUpdateMarkerData | undefined,
  runningVersion: string | undefined,
): boolean {
  if (marker === undefined || marker.state !== 'pending-restart') return false;
  if (marker.version === undefined || runningVersion === undefined || runningVersion === '') return false;
  return marker.version === runningVersion;
}

export function markerViewStateOf(
  marker: SelfUpdateMarkerData | undefined,
  input: {
    readonly at: number | Date;
    readonly pidAlive: (pid: number) => boolean;
    readonly runningVersion?: string | undefined;
  },
): SelfUpdateState | undefined {
  if (marker === undefined || marker.state === undefined) return undefined;
  if (markerRunnerGoneOf(marker, input)) return 'failed';
  if (markerConfirmedOf(marker, input.runningVersion)) return 'ok';
  return marker.state;
}
