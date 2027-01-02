import { looseJsonOf } from '@dsh-workbench/shared/host-internal/guards';
import { isRecord, looseRecordOrUndefined } from '@dsh-workbench/shared/host-internal/guards';

export interface BrowserResultSource {
  readonly stdout: string;
  readonly value?: unknown;
}

export function jsonOf(raw: string): Record<string, unknown> | undefined {
  return looseJsonOf(raw, { shape: 'object' }) as Record<string, unknown> | undefined;
}

function recordsOf(rows: readonly unknown[]): readonly Record<string, unknown>[] {
  return rows.filter((one): one is Record<string, unknown> => isRecord(one));
}

function rowsIn(value: unknown): readonly Record<string, unknown>[] | undefined {
  if (Array.isArray(value)) return recordsOf(value);
  const box = looseRecordOrUndefined(value);
  if (box !== undefined) {
    const data = box['data'];
    if (Array.isArray(data)) return recordsOf(data);
  }
  return undefined;
}

export function tabsOf(step: BrowserResultSource): readonly Record<string, unknown>[] | undefined {
  const fromValue = rowsIn(step.value);
  if (fromValue !== undefined) return fromValue;
  return rowsIn(looseJsonOf(step.stdout));
}

export function payloadOf(source: string | BrowserResultSource): Record<string, unknown> | undefined {
  if (typeof source === 'string') return jsonOf(source);
  const value = source.value;
  if (isRecord(value)) return value as Record<string, unknown>;
  if (typeof value === 'string') return jsonOf(value);
  return jsonOf(source.stdout);
}
