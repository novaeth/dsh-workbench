import { readFileSync } from 'node:fs';

export function readJsonValue(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as unknown;
  } catch {
    return undefined;
  }
}

export function readJsonObject(file: string): Readonly<Record<string, unknown>> | undefined {
  const raw = readJsonValue(file);
  return typeof raw === 'object' && raw !== null ? (raw as Readonly<Record<string, unknown>>) : undefined;
}
