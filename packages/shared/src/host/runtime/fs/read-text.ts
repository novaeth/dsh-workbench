import { readFileSync } from 'node:fs';

export type TextRead = { readonly ok: true; readonly value: string } | { readonly ok: false; readonly error: unknown };

export function readTextAttempt(file: string): TextRead {
  try {
    return { ok: true, value: readFileSync(file, 'utf8') };
  } catch (error) {
    return { ok: false, error };
  }
}

export function readTextOrNull(file: string): string | null {
  const read = readTextAttempt(file);
  return read.ok ? read.value : null;
}

export function readTextOrEmpty(file: string): string {
  return readTextOrNull(file) ?? '';
}
