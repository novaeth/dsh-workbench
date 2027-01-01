import type { ProgressReport, ReadEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { ModuleVersion, WorkbenchVersion } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { InstalledPlugin } from '@/shared/api/installed-plugins';

export interface CheckProgress {
  readonly modules?: ProgressReport;
  readonly plugins?: ProgressReport;
  readonly all?: ProgressReport;
}

export function workbenchCountedOf(workbench: WorkbenchVersion | null | undefined): boolean {
  return (
    workbench !== null &&
    workbench !== undefined &&
    workbench.installed !== '' &&
    workbench.local !== true &&
    workbench.broken !== true
  );
}

export function checkTotalOf(
  modules: readonly ModuleVersion[] | null | undefined,
  plugins: readonly InstalledPlugin[] | null | undefined,
  workbench: WorkbenchVersion | null | undefined,
): number {
  return checkProgressOf({ modules, plugins, workbench }).total;
}

export function checkDoneOf(
  done: number,
  workbench: WorkbenchVersion | null | undefined,
  modulesChecking: boolean,
): number {
  return (
    done +
    (workbenchCountedOf(workbench) && !modulesChecking ? 1 : 0)
  );
}

export interface CheckCountsInput {
  readonly modules: readonly ModuleVersion[] | null | undefined;
  readonly plugins: readonly InstalledPlugin[] | null | undefined;
  readonly workbench: WorkbenchVersion | null | undefined;
  readonly parts?: CheckProgress | undefined;
  readonly modulesChecking?: boolean | undefined;
}

export interface CheckCounts {
  readonly done: number;
  readonly total: number;
  readonly workbenchCounted: boolean;
  readonly parts: CheckProgress;
}

export function checkProgressOf(input: CheckCountsInput): CheckCounts {
  const workbenchCounted = workbenchCountedOf(input.workbench);
  const parts = input.parts ?? {};
  const total =
    (input.modules ?? []).filter((one) => one.local !== true).length +
    (input.plugins ?? []).filter((one) => one.local !== true).length +
    (workbenchCounted ? 1 : 0);
  const done =
    (parts.all?.done ?? 0) + (workbenchCounted && input.modulesChecking !== true ? 1 : 0);
  return { done, total, workbenchCounted, parts };
}

export function checkPartsOf(reads: readonly ReadEntry[], serverNow: number): CheckProgress {
  const parts = new Map<'modules' | 'plugins', { report: ProgressReport; startedAt: number }>();
  for (const read of reads) {
    if (read.purpose !== 'check' || read.progress === undefined) continue;
    const part = read.progress.part;
    if (part === undefined) continue;
    const current = parts.get(part);
    if (current === undefined || read.startedAt > current.startedAt) {
      parts.set(part, { report: read.progress, startedAt: read.startedAt });
    }
  }
  const modules = parts.get('modules')?.report;
  const plugins = parts.get('plugins')?.report;
  const partsOf = [modules, plugins].filter((one): one is ProgressReport => one !== undefined);
  const all =
    partsOf.length === 0
      ? undefined
      : {
          kind: 'targets' as const,
          done: partsOf.reduce((sum, one) => sum + one.done, 0),
          total: partsOf.reduce((sum, one) => sum + one.total, 0),
          stage: 'check' as const,
          at: serverNow,
        };
  return {
    ...(modules === undefined ? {} : { modules }),
    ...(plugins === undefined ? {} : { plugins }),
    ...(all === undefined ? {} : { all }),
  };
}
