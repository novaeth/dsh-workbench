import {
  answerRouteOf,
  longTaskStageById,
  recheckRouteOf,
  seenRouteOf,
  stopRouteOf,
  type LongTaskStage,
  type ShellLongTaskRow,
  type Translate,
  type WriteOutcome,
} from '@dsh-workbench/shared';

type ActionKind = 'stop' | 'recheck' | 'answer';

export interface LongTaskBusy {
  readonly kind: ActionKind;
  readonly id: string;
}

export interface LongTaskFailed extends LongTaskBusy {
  readonly text: string;
}

export interface LongTaskActionState {
  readonly busy: LongTaskBusy | null;
  readonly failed: LongTaskFailed | null;
  readonly answeredAt: number;
}

export interface LongTaskActionStoreDeps {
  readonly translate: () => Translate;
  readonly write: (
    resource: string,
    body: Record<string, unknown>,
    networkText: string,
  ) => Promise<WriteOutcome<unknown>>;
}

export interface LongTaskActionStore {
  subscribe(listener: () => void): () => void;
  getState(): LongTaskActionState;
  setTranslate(translate: () => Translate): void;
  stop(row: ShellLongTaskRow): void;
  recheck(row: ShellLongTaskRow, stageId: string): void;
  answer(
    row: ShellLongTaskRow,
    stageId: string,
    values: Readonly<Record<string, string>>,
  ): void;
  seen(row: ShellLongTaskRow): void;
}

const NETWORK: Readonly<Record<ActionKind, string>> = {
  stop: 'longTask.error.stopNetwork',
  recheck: 'longTask.error.recheckNetwork',
  answer: 'longTask.error.answerNetwork',
};

export function longTaskHandledIntentOf(stage: LongTaskStage): 'check' | 'confirm' | null {
  if (stage.wait === undefined) return 'check';
  return (stage.intervention?.fields ?? []).length === 0 ? 'confirm' : null;
}

export function longTaskRecheckIntentOf(row: ShellLongTaskRow, stageId: string): 'check' | 'confirm' {
  const stage = longTaskStageById(row.snapshot.stages, stageId);
  return (stage === null ? null : longTaskHandledIntentOf(stage)) ?? 'check';
}

function resourceOf(kind: ActionKind, unit: string): string {
  if (kind === 'stop') return stopRouteOf(unit);
  if (kind === 'recheck') return recheckRouteOf(unit);
  return answerRouteOf(unit);
}

export function createLongTaskActionStore(deps: LongTaskActionStoreDeps): LongTaskActionStore {
  let state: LongTaskActionState = { busy: null, failed: null, answeredAt: 0 };
  let translate = deps.translate;
  const listeners = new Set<() => void>();
  const acked = new Set<string>();

  const publish = (next: LongTaskActionState): void => {
    state = next;
    for (const listener of [...listeners]) listener();
  };

  const clearBusy = (kind: ActionKind, id: string, current: LongTaskActionState): LongTaskActionState =>
    current.busy?.kind === kind && current.busy.id === id ? { ...current, busy: null } : current;

  const run = async (
    kind: ActionKind,
    row: ShellLongTaskRow,
    body: Record<string, unknown>,
  ): Promise<void> => {
    publish({ ...state, busy: { kind, id: row.id }, failed: null });
    const outcome = await deps.write(resourceOf(kind, row.unit), body, translate()(NETWORK[kind]));
    let next = state;
    if (!outcome.ok) next = { ...next, failed: { kind, id: row.id, text: outcome.message } };
    if (outcome.ok && kind === 'answer') next = { ...next, answeredAt: next.answeredAt + 1 };
    publish(clearBusy(kind, row.id, next));
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getState: () => state,
    setTranslate(next) {
      translate = next;
    },
    stop(row) {
      void run('stop', row, { id: row.id, workspace: row.workspace });
    },
    recheck(row, stageId) {
      void run('recheck', row, {
        id: row.id,
        stageId,
        intent: longTaskRecheckIntentOf(row, stageId),
      });
    },
    answer(row, stageId, values) {
      void run('answer', row, { id: row.id, stageId, values });
    },
    seen(row) {
      if (acked.has(row.id)) return;
      acked.add(row.id);
      void deps
        .write(seenRouteOf(row.unit), { id: row.id }, translate()('longTask.error.seenNetwork'))
        .then((outcome) => {
          if (!outcome.ok) acked.delete(row.id);
        });
    },
  };
}
