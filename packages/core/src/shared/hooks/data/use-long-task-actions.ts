import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ShellLongTaskRow, Translate } from '@dsh-workbench/shared';
import { postWrite } from '../runtime/use-host-write';
import { useExternalActions } from '../unit/use-external-actions';
import { createLongTaskActionStore } from './long-task-action-store';

export {
  longTaskHandledIntentOf,
  longTaskRecheckIntentOf,
} from './long-task-action-store';

export interface LongTaskActions {
  readonly stopping: string | null;
  readonly stopFailed: string | null;
  readonly rechecking: string | null;
  readonly recheckFailed: string | null;
  readonly answering: string | null;
  readonly answerFailed: string | null;
  readonly answeredAt: number;
  readonly copied: string | null;
  failedTextOf(rowId: string, kind: 'stop' | 'recheck' | 'answer'): string | null;
  stop(row: ShellLongTaskRow): void;
  recheck(row: ShellLongTaskRow, stageId: string): void;
  answer(row: ShellLongTaskRow, stageId: string, values: Readonly<Record<string, string>>): void;
  seen(row: ShellLongTaskRow): void;
  open(url: string): void;
  copy(text: string): void;
}

export function useLongTaskActions(t: Translate): LongTaskActions {
  const [store] = useState(() =>
    createLongTaskActionStore({
      translate: () => t,
      write: (resource, body, networkText) => postWrite('actions', resource, body, networkText),
    }),
  );
  useEffect(() => {
    store.setTranslate(() => t);
  }, [store, t]);
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const external = useExternalActions(() => undefined);
  const activeOf = (kind: 'stop' | 'recheck' | 'answer'): string | null =>
    state.busy?.kind === kind ? state.busy.id : null;
  const failureOf = (kind: 'stop' | 'recheck' | 'answer'): string | null =>
    state.failed?.kind === kind ? state.failed.text : null;
  return {
    stopping: activeOf('stop'),
    stopFailed: failureOf('stop'),
    rechecking: activeOf('recheck'),
    recheckFailed: failureOf('recheck'),
    answering: activeOf('answer'),
    answerFailed: failureOf('answer'),
    answeredAt: state.answeredAt,
    copied: external.copied,
    failedTextOf: (rowId, kind) =>
      state.failed?.id === rowId && state.failed.kind === kind ? state.failed.text : null,
    stop: store.stop,
    recheck: store.recheck,
    answer: store.answer,
    seen: store.seen,
    open: external.open,
    copy: external.copy,
  };
}

export function longTaskRowPropsOf(
  actions: LongTaskActions,
  rowId: string,
): {
  readonly stopping: string | null;
  readonly stopFailed: string | null;
  readonly rechecking: string | null;
  readonly recheckFailed: string | null;
  readonly answering: string | null;
  readonly answerFailed: string | null;
} {
  const active = (current: string | null): string | null => (current === rowId ? rowId : null);
  return {
    stopping: active(actions.stopping),
    stopFailed: actions.failedTextOf(rowId, 'stop'),
    rechecking: active(actions.rechecking),
    recheckFailed: actions.failedTextOf(rowId, 'recheck'),
    answering: active(actions.answering),
    answerFailed: actions.failedTextOf(rowId, 'answer'),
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
