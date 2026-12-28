import { readFileSync } from 'node:fs';

export type ValueOutcome<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: string };

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function outcomeOf<T>(work: () => T): ValueOutcome<T> {
  try {
    return { ok: true, value: work() };
  } catch (error) {
    return { ok: false, reason: messageOf(error) };
  }
}

function readJsonOutcomeOf(file: string): ValueOutcome<unknown> {
  const read = outcomeOf(() => readFileSync(file, 'utf8'));
  if (!read.ok) return read;
  return outcomeOf(() => JSON.parse(read.value) as unknown);
}

export function readJson(file: string): unknown {
  const outcome = readJsonOutcomeOf(file);
  return outcome.ok ? outcome.value : undefined;
}

export function recordOf(value: unknown): Record<string, unknown> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}