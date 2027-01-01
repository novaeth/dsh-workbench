export function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function texts(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export const rawText = (value: unknown): string => (typeof value === 'string' ? value : '');

export function textOrUndefined(value: unknown): string | undefined {
  const trimmed = text(value);
  return trimmed === '' ? undefined : trimmed;
}

export function looseRecordOf(value: unknown): Record<string, unknown> {
  return (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
}

export const stringsOf = texts;

export function nonEmptyStringsOf(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map((item) => text(item)).filter((item) => item !== '')
    : [];
}

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function asRecord(value: unknown): Readonly<Record<string, unknown>> | undefined {
  return isRecord(value) ? value : undefined;
}

export function looseRecordOrUndefined(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
}

export function recordOf(value: unknown): Record<string, unknown> {
  return (asRecord(value) ?? {}) as Record<string, unknown>;
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Error 取 `message`，字符串原样，其余走 `JSON.stringify`（失败回退 `String`）；`Error('')` 会回空串。
 * @param error - 抛出来的任意值。
 * @returns 一句原因文本。
 */
export function errorReasonOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === 'string' ? error : JSON.stringify(error) ?? String(error);
}

/**
 * 只取 `Error` 的 `message`；不是 `Error` 或 message 为空时回空串。
 * @param error - 抛出来的任意值。
 * @returns `Error.message` 或空串。
 */
export function errorMessageOf(error: unknown): string {
  return error instanceof Error ? error.message : '';
}

export function outsideKeys(value: Readonly<Record<string, unknown>>, allowed: readonly string[]): string[] {
  return Object.keys(value).filter((key) => !allowed.includes(key));
}

export function listOf(keys: readonly string[]): string {
  return keys.map((key) => JSON.stringify(key)).join(' / ');
}

export function pathSegmentsProblem(value: unknown, label: string): string | undefined {
  const raw = text(value);
  if (raw === '') return undefined;
  return raw.split('.').some((segment) => segment.trim() === '') ? `${label} 里不许有空段` : undefined;
}
