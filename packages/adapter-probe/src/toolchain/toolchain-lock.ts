import { isLockContention, withDirLock } from '@dsh-workbench/shared/host-internal/runtime';

export { isLockContention };

export interface ToolchainLockOptions {
  readonly waitMs?: number | undefined;
  readonly staleMs?: number | undefined;
  readonly pollMs?: number | undefined;
  readonly absentGraceMs?: number | undefined;
}

const DEFAULT_WAIT_MS = 90_000;
const DEFAULT_POLL_MS = 500;
const DEFAULT_ABSENT_GRACE_MS = 2_000;
const DEFAULT_STALE_MS = 120_000;

export async function holdToolchainLock<T>(
  dir: string,
  run: () => Promise<T>,
  options: ToolchainLockOptions = {},
): Promise<T> {
  const staleMs = options.staleMs ?? DEFAULT_STALE_MS;
  return withDirLock(dir, run, {
    staleMs,
    waitMs: options.waitMs ?? DEFAULT_WAIT_MS,
    pollMs: options.pollMs ?? DEFAULT_POLL_MS,
    absentGraceMs: options.absentGraceMs ?? DEFAULT_ABSENT_GRACE_MS,
    updateMs: Math.max(1_000, Math.floor(staleMs / 4)),
    realpath: false,
  });
}
