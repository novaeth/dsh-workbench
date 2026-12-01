import type { PresentationIntervention as LongTaskIntervention } from '../long-task/presentation.js';
import type { LongTaskProgress } from '../long-task/tree.js';
import type { LongTaskSnapshot, LongTaskTreeStatus } from '../long-task/tree.js';

export const LONG_TASKS_ROUTE = 'long-tasks';

export interface ShellLongTaskRow {
  readonly unit: string;
  readonly id: string;
  readonly workspace: string;
  readonly target: string;
  readonly headline?: string | undefined;
  readonly status: LongTaskTreeStatus;
  readonly progress: LongTaskProgress;
  readonly startedAt: string;
  readonly at: string;
  readonly session?: string | undefined;
  readonly current?: string | undefined;
  readonly intervention?: LongTaskIntervention | undefined;
  readonly stageId?: string | undefined;
  readonly resumable?: boolean | undefined;
  readonly answerable?: boolean | undefined;
  readonly why?: string | undefined;
  readonly seen: boolean;
  readonly stoppable: boolean;
  readonly snapshot: LongTaskSnapshot;
}

export interface ShellLongTasksPayload {
  readonly runs: readonly ShellLongTaskRow[];
}
