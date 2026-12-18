import { useCallback, useState } from 'react';
import {
  answerRouteOf,
  longTaskStageById,
  recheckRouteOf,
  seenRouteOf,
  stopRouteOf,
  type LongTaskStage,
  type ShellLongTaskRow,
  type Translate,
} from '@dsh-workbench/shared';
import { postWrite } from '../runtime/use-host-write';
import { useExternalActions } from '../unit/use-external-actions';

type Kind = 'stop' | 'recheck' | 'answer';

interface Busy {
  readonly kind: Kind;
  readonly id: string;
}

interface Failed extends Busy {
  readonly text: string;
}

const NETWORK: Readonly<Record<Kind, string>> = {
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

export interface LongTaskActions {
  readonly stopping: string | null;
  readonly stopFailed: string | null;
  readonly rechecking: string | null;
  readonly recheckFailed: string | null;
  readonly answering: string | null;
  readonly answerFailed: string | null;
  readonly answeredAt: number;
  readonly copied: string | null;
  stop(row: ShellLongTaskRow): void;
  recheck(row: ShellLongTaskRow, stageId: string): void;
  answer(row: ShellLongTaskRow, stageId: string, values: Readonly<Record<string, string>>): void;
  seen(row: ShellLongTaskRow): void;
  open(url: string): void;
  copy(text: string): void;
}

function resourceOf(kind: Kind, unit: string): string {
  if (kind === 'stop') return stopRouteOf(unit);
  if (kind === 'recheck') return recheckRouteOf(unit);
  return answerRouteOf(unit);
}

export function useLongTaskActions(t: Translate): LongTaskActions {
  const external = useExternalActions(() => undefined);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [failed, setFailed] = useState<Failed | null>(null);
  const [answeredAt, setAnsweredAt] = useState(0);

  const run = useCallback(
    async (kind: Kind, row: ShellLongTaskRow, body: Record<string, unknown>): Promise<void> => {
      setBusy({ kind, id: row.id });
      setFailed(null);
      try {
        const outcome = await postWrite(
          'actions',
          resourceOf(kind, row.unit),
          body,
          t(NETWORK[kind]),
        );
        if (!outcome.ok) setFailed({ kind, id: row.id, text: outcome.message });
        if (outcome.ok && kind === 'answer') setAnsweredAt((count) => count + 1);
      } finally {
        setBusy((current) =>
          current?.kind === kind && current.id === row.id ? null : current,
        );
      }
    },
    [t],
  );

  const stop = useCallback(
    (row: ShellLongTaskRow): void => {
      void run('stop', row, { id: row.id });
    },
    [run],
  );
  const recheck = useCallback(
    (row: ShellLongTaskRow, stageId: string): void => {
      void run('recheck', row, {
        id: row.id,
        stageId,
        intent: longTaskRecheckIntentOf(row, stageId),
      });
    },
    [run],
  );
  const answer = useCallback(
    (row: ShellLongTaskRow, stageId: string, values: Readonly<Record<string, string>>): void => {
      void run('answer', row, { id: row.id, stageId, values });
    },
    [run],
  );
  const seen = useCallback((row: ShellLongTaskRow): void => {
    void postWrite(
      'actions',
      seenRouteOf(row.unit),
      { id: row.id },
      t('longTask.error.seenNetwork'),
    );
  }, [t]);

  const activeOf = (kind: 'stop' | 'recheck' | 'answer'): string | null =>
    busy?.kind === kind ? busy.id : null;
  const failureOf = (kind: 'stop' | 'recheck' | 'answer'): string | null =>
    failed?.kind === kind ? failed.text : null;

  return {
    stopping: activeOf('stop'),
    stopFailed: failureOf('stop'),
    rechecking: activeOf('recheck'),
    recheckFailed: failureOf('recheck'),
    answering: activeOf('answer'),
    answerFailed: failureOf('answer'),
    answeredAt,
    copied: external.copied,
    stop,
    recheck,
    answer,
    seen,
    open: external.open,
    copy: external.copy,
  };
}

export function longTaskActionProps(actions: LongTaskActions): {
  readonly stopping: string | null;
  readonly stopFailed: string | null;
  readonly rechecking: string | null;
  readonly recheckFailed: string | null;
  readonly answering: string | null;
  readonly answerFailed: string | null;
  readonly onStop: LongTaskActions['stop'];
  readonly onRecheck: LongTaskActions['recheck'];
  readonly onAnswer: LongTaskActions['answer'];
  readonly onOpenUrl: LongTaskActions['open'];
  readonly onCopy: LongTaskActions['copy'];
  readonly copied: string | null;
} {
  const state = {
    stopping: actions.stopping,
    stopFailed: actions.stopFailed,
    rechecking: actions.rechecking,
    recheckFailed: actions.recheckFailed,
    answering: actions.answering,
    answerFailed: actions.answerFailed,
  };

  return {
    ...state,
    onStop: actions.stop,
    onRecheck: actions.recheck,
    onAnswer: actions.answer,
    onOpenUrl: actions.open,
    onCopy: actions.copy,
    copied: actions.copied,
  };
}
