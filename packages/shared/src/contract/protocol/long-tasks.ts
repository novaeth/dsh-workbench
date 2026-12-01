import type {
  LongTaskArtifact,
  LongTaskIntervention,
  LongTaskLink,
  LongTaskPlanStep,
  LongTaskProgress,
  LongTaskStatus,
  LongTaskStepRow,
} from '../long-task.js';

export const LONG_TASKS_ROUTE = 'long-tasks';

interface ShellLongTaskSeenFields {
  readonly seen?: boolean | undefined;
  readonly progress?: LongTaskProgress | undefined;
  readonly plan?: readonly LongTaskPlanStep[] | undefined;
}

interface ShellLongTaskCapabilities {
  readonly resumable?: boolean | undefined;
  readonly answerable?: boolean | undefined;
  readonly stoppable?: true | undefined;
}

interface ShellLongTaskOrigin {
  readonly loginUrl?: string | undefined;
  readonly why?: string | undefined;
  readonly session?: string | undefined;
}

interface ShellLongTaskLegacy {
  readonly version?: string | undefined;
  readonly url?: string | undefined;
  readonly appUrl?: string | undefined;
  readonly sha?: string | undefined;
}

interface ShellLongTaskContent {
  readonly history?: readonly LongTaskStepRow[] | undefined;
  readonly steps?: readonly string[] | undefined;
}

interface ShellLongTaskOutputs {
  readonly artifacts?: readonly LongTaskArtifact[] | undefined;
  readonly links?: readonly LongTaskLink[] | undefined;
}

interface ShellLongTaskTimes {
  readonly startedAt?: string | undefined;
  readonly at?: string | undefined;
}

export interface ShellLongTaskRow
  extends ShellLongTaskSeenFields,
    ShellLongTaskCapabilities,
    ShellLongTaskOrigin,
    ShellLongTaskLegacy,
    ShellLongTaskContent,
    ShellLongTaskOutputs,
    ShellLongTaskTimes {
  readonly unit: string;
  readonly id: string;
  readonly workspace: string;
  readonly target: string;
  readonly headline?: string | undefined;
  readonly status: LongTaskStatus;
  readonly step?: string | undefined;
  readonly intervention?: LongTaskIntervention | undefined;
}

export interface ShellLongTasksPayload {
  readonly runs: readonly ShellLongTaskRow[];
}
