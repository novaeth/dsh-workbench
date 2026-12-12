import type { ProgressReport, ReadEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';

export interface CheckProgress {
  readonly modules?: ProgressReport;
  readonly plugins?: ProgressReport;
  readonly all?: ProgressReport;
}

export function checkProgressOf(reads: readonly ReadEntry[], serverNow: number): CheckProgress {
  const parts = new Map<'modules' | 'plugins', { report: ProgressReport; startedAt: number }>();
  for (const read of reads) {
    if (read.purpose !== 'check' || read.status !== 'running' || read.progress === undefined) continue;
    const part = read.progress.part;
    if (part === undefined) continue;
    const current = parts.get(part);
    if (current === undefined || read.startedAt > current.startedAt) {
      parts.set(part, { report: read.progress, startedAt: read.startedAt });
    }
  }
  const modules = parts.get('modules')?.report;
  const plugins = parts.get('plugins')?.report;
  const all =
    modules === undefined && plugins === undefined
      ? undefined
      : {
          kind: 'targets' as const,
          done: (modules?.done ?? 0) + (plugins?.done ?? 0),
          total: (modules?.total ?? 0) + (plugins?.total ?? 0),
          stage: 'check' as const,
          at: serverNow,
        };
  return {
    ...(modules === undefined ? {} : { modules }),
    ...(plugins === undefined ? {} : { plugins }),
    ...(all === undefined ? {} : { all }),
  };
}
