const parsed = Number(process.env.WB_FIXTURE_TIME_SCALE);

export const FIXTURE_TIME_SCALE = Number.isFinite(parsed) && parsed > 0 ? parsed : 1;

export function scaledMs(ms: number): number {
  return Math.max(0, Math.round(ms * FIXTURE_TIME_SCALE));
}
