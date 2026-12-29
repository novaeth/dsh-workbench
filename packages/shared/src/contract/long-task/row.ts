import type { LongTaskSnapshot, LongTaskStage, LongTaskTreeStatus } from './tree.js';
import { longTaskDeepestStage } from './tree.js';
import type { PresentationIntervention } from './presentation.js';
import type { ShellLongTaskRow } from '../protocol/long-tasks.js';

export function longTaskCurrentStage(snapshot: LongTaskSnapshot): LongTaskStage | null {
  return (
    longTaskDeepestStage(snapshot.stages, (stage) => stage.state === 'running') ??
    longTaskDeepestStage(snapshot.stages, (stage) => stage.state === 'waiting') ??
    longTaskDeepestStage(snapshot.stages, (stage) => stage.state === 'stopped') ??
    longTaskDeepestStage(snapshot.stages, (stage) => stage.state === 'failed')
  );
}

export function longTaskProgressToneOf(
  status: LongTaskTreeStatus,
): 'neutral' | 'ok' | 'warn' | 'bad' | 'busy' {
  if (status === 'failed') return 'bad';
  if (status === 'needs-human') return 'warn';
  if (status === 'ok') return 'ok';
  if (status === 'stopped') return 'neutral';
  return 'busy';
}

export function longTaskStateKeyOf(status: LongTaskTreeStatus): string {
  if (status === 'running') return 'longTask.state.running';
  if (status === 'stopping') return 'longTask.state.stopping';
  if (status === 'needs-human') return 'longTask.state.needsHuman';
  if (status === 'stopped') return 'longTask.state.stopped';
  if (status === 'ok') return 'longTask.state.ok';
  return 'longTask.state.failed';
}

export function longTaskRowOf(
  unit: string,
  snapshot: LongTaskSnapshot,
  stoppable: boolean,
): ShellLongTaskRow {
  const waiting = longTaskDeepestStage(snapshot.stages, (stage) => stage.state === 'waiting');
  const failed = longTaskDeepestStage(snapshot.stages, (stage) => stage.state === 'failed');
  const current = longTaskCurrentStage(snapshot);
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
