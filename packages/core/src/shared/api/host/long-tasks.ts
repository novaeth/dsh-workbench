import { longTaskDeepestStage, longTaskRowsCollapsed } from '@dsh-workbench/shared/host';
import type {
  LongTaskSnapshot,
  PresentationIntervention,
  LongTaskStage,
  LongTaskTreeRuns,
} from '@dsh-workbench/shared/host';
import type { ShellLongTaskRow } from '@/kernel/contract/long-tasks';

function currentOf(snapshot: LongTaskSnapshot): LongTaskStage | null {
  return (
    longTaskDeepestStage(snapshot.stages, (stage) => stage.state === 'running') ??
    longTaskDeepestStage(snapshot.stages, (stage) => stage.state === 'waiting') ??
    longTaskDeepestStage(snapshot.stages, (stage) => stage.state === 'stopped') ??
    longTaskDeepestStage(snapshot.stages, (stage) => stage.state === 'failed')
  );
}

function rowOf(
  unit: string,
  snapshot: LongTaskSnapshot,
  stoppable: boolean,
): ShellLongTaskRow {
  const waiting = longTaskDeepestStage(snapshot.stages, (stage) => stage.state === 'waiting');
  const failed = longTaskDeepestStage(snapshot.stages, (stage) => stage.state === 'failed');
  const current = currentOf(snapshot);
  const intervention: PresentationIntervention | undefined = waiting?.intervention;
  return {
    unit,
    id: snapshot.id,
    workspace: snapshot.workspace,
    target: snapshot.target,
    ...(snapshot.headline === undefined ? {} : { headline: snapshot.headline }),
    status: snapshot.status,
    progress: snapshot.progress,
    startedAt: snapshot.startedAt,
    at: snapshot.at,
    ...(snapshot.session === undefined ? {} : { session: snapshot.session }),
    ...(current === null ? {} : { current: current.title }),
    ...(intervention === undefined || waiting === null
      ? {}
      : {
          intervention,
          stageId: waiting.id,
          ...(waiting.resumable === true ? { resumable: true } : {}),
          ...(waiting.answerable === true ? { answerable: true } : {}),
        }),
    ...(failed?.why === undefined ? {} : { why: failed.why }),
    seen: snapshot.seen,
    stoppable,
    snapshot,
  };
}

export function shellLongTaskRows(
  runs: ReadonlyMap<string, LongTaskTreeRuns>,
): ShellLongTaskRow[] {
  const rows: ShellLongTaskRow[] = [];
  for (const [unit, facade] of runs) {
    for (const snapshot of facade.recent()) {
      rows.push(rowOf(unit, snapshot, facade.stoppableOf(snapshot.id)));
    }
  }
  return longTaskRowsCollapsed(rows);
}
