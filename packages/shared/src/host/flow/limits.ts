export const FLOW_LIMITS = {
  retryAttempts: { min: 0, max: 5 },
  retryDelayMs: { min: 0, max: 60_000 },
  forEachMax: { min: 1, max: 50 },
  pollEveryMs: { min: 100, max: 60_000 },
  pollMaxMs: { min: 0, max: 1_800_000 },
  aiTemperature: { min: 0, max: 2 },
  aiTimeoutMs: { min: 0, max: 600_000 },
} as const;

export function flowStepIdProblem(id: string): string | undefined {
  if (id.trim() === '') return '步骤 id 不能为空';
  if (id.includes('.')) return `流程步骤 id 不能含 .：${id}`;
  return undefined;
}

export function flowRangeProblemOf(
  label: string,
  value: unknown,
  range: { readonly min: number; readonly max: number },
  integer = true,
): string | undefined {
  const valid = integer ? Number.isInteger(value) : typeof value === 'number';
  const number = typeof value === 'number' ? value : Number.NaN;
  if (!valid || number < range.min || number > range.max) {
    return `${label} 要在 ${range.min}..${range.max}`;
  }
  return undefined;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.trunc(value)));
}

export function flowRetryAttemptsOf(retry: { readonly attempts: number } | undefined): number {
  return clampInt(retry?.attempts ?? 0, FLOW_LIMITS.retryAttempts.min, FLOW_LIMITS.retryAttempts.max);
}

export function flowRetryDelayOf(retry: { readonly delayMs?: number | undefined } | undefined): number {
  return clampInt(retry?.delayMs ?? 0, FLOW_LIMITS.retryDelayMs.min, FLOW_LIMITS.retryDelayMs.max);
}

export function flowForEachMaxOf(max: number): number {
  return clampInt(max, FLOW_LIMITS.forEachMax.min, FLOW_LIMITS.forEachMax.max);
}

export function flowPollEveryMsOf(everyMs: number): number {
  return clampInt(everyMs, FLOW_LIMITS.pollEveryMs.min, FLOW_LIMITS.pollEveryMs.max);
}

export function flowPollMaxMsOf(everyMs: number, maxMs: number): number {
  const raw = Math.trunc(maxMs);
  if (raw === 0) return 0;
  return Math.max(everyMs, Math.min(FLOW_LIMITS.pollMaxMs.max, raw));
}
