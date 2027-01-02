import { readFileSync } from 'node:fs';
import { looseRecordOrUndefined } from '../../../contract/guards.js';

export type JsonRead = { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly error: unknown };

export function readJsonAttempt(file: string | URL): JsonRead {
  try {
    return { ok: true, value: JSON.parse(readFileSync(file, 'utf8')) as unknown };
  } catch (error) {
    return { ok: false, error };
  }
}

export function readJsonValue(file: string | URL): unknown {
  const attempt = readJsonAttempt(file);
  return attempt.ok ? attempt.value : undefined;
}

export function readJsonObject(file: string | URL): Readonly<Record<string, unknown>> | undefined {
  const raw = readJsonValue(file);
  return looseRecordOrUndefined(raw);
}
