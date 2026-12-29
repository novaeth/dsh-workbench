import { randomUUID } from 'node:crypto';
import { now } from '@dsh-workbench/shared/host-internal';
import type { Seam } from '@dsh-workbench/shared/host-internal';
import type { MarketReadsFace } from '../market/market-journal';

export interface CheckReadProgress {
  advance(): void;
  finish(): void;
  fail(): void;
}

export function probeableModuleOf(
  module: {
    readonly local?: boolean | undefined;
    readonly fromRegistry?: boolean | undefined;
    readonly registry?: string | undefined;
  },
  seam: Seam | undefined,
  fallback: string | undefined,
): boolean {
  if (module.local === true || module.fromRegistry === false || seam === undefined) return false;
  return (module.registry ?? fallback) !== undefined;
}

export function checkReadProgressOf(journal: MarketReadsFace, total: number): CheckReadProgress {
  const readId = randomUUID();
  let done = 0;
  const report = (): void => {
    journal.readProgress(readId, {
      kind: 'targets',
      done,
      total,
      stage: 'check',
      part: 'modules',
      at: now(),
    });
  };
  journal.readStart({
    readId,
    purpose: 'check',
    scope: { mode: 'all' },
    progress: { kind: 'targets', done, total, stage: 'check', part: 'modules', at: now() },
  });
  return {
    advance: () => {
      done += 1;
      report();
    },
    finish: () => journal.readComplete(readId, 'unchecked'),
    fail: () => journal.readFailed(readId, 'probe-error'),
  };
}
