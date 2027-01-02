export const DATA_TIMEOUT_MIN_MS = 1_000;
export const DATA_TIMEOUT_MAX_MS = 120_000;
export const DATA_DEFAULT_TIMEOUT_MS = 25_000;
export const DATA_DEFAULT_MAX_BYTES = 2_000_000;
export const DATA_MAX_MAX_BYTES = 8_000_000;

export function timeoutProblemOf(value: unknown, suffix = ''): string | undefined {
  if (value === undefined) return undefined;
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < DATA_TIMEOUT_MIN_MS ||
    value > DATA_TIMEOUT_MAX_MS
  ) {
    const tail = suffix === '' ? '' : ` ${suffix}`;
    return `timeoutMs 要在 ${String(DATA_TIMEOUT_MIN_MS)}..${String(DATA_TIMEOUT_MAX_MS)}${tail}`;
  }
  return undefined;
}
