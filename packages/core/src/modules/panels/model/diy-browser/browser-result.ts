import { parseJsonLoose } from '@dsh-workbench/shared/host-internal/base';

export interface BrowserResultSource {
  readonly stdout: string;
  readonly value?: unknown;
}

export function jsonOf(raw: string): Record<string, unknown> | undefined {
  const parsed = parseJsonLoose(raw);
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : undefined;
}

function recordsOf(rows: readonly unknown[]): readonly Record<string, unknown>[] {
  return rows.filter((one): one is Record<string, unknown> => typeof one === 'object' && one !== null);
}

function rowsIn(value: unknown): readonly Record<string, unknown>[] | undefined {
  if (Array.isArray(value)) return recordsOf(value);
  if (typeof value === 'object' && value !== null) {
    const data = (value as Record<string, unknown>)['data'];
    if (Array.isArray(data)) return recordsOf(data);
  }
  return undefined;
}

export function tabsOf(step: BrowserResultSource): readonly Record<string, unknown>[] | undefined {
  const fromValue = rowsIn(step.value);
  if (fromValue !== undefined) return fromValue;
  return rowsIn(parseJsonLoose(step.stdout));
}

export function payloadOf(source: string | BrowserResultSource): Record<string, unknown> | undefined {
  if (typeof source === 'string') return jsonOf(source);
  const value = source.value;
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value === 'string') return jsonOf(value);
  return jsonOf(source.stdout);
}
