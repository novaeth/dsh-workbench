import type {
  LongTaskRowIntervention,
  LongTaskRowInterventionAction,
  ShellLongTaskRow,
  Translate,
} from '@dsh-workbench/shared';
import { longTaskHostOf, longTaskUrlOf } from './long-task-links';

export interface LongTaskInterventionHandlers {
  readonly copied: string | null;
  readonly rechecking: string | null;
  readonly recheckFailed: string | null;
  readonly answering: string | null;
  readonly answerFailed: string | null;
  readonly onOpenUrl: (url: string) => void;
  readonly onCopy: (text: string) => void;
  readonly onRecheck: (row: ShellLongTaskRow, stageId: string) => void;
  readonly onAnswer: (
    row: ShellLongTaskRow,
    stageId: string,
    values: Readonly<Record<string, string>>,
  ) => void;
}

export function interventionOf(
  row: ShellLongTaskRow,
  t: Translate,
  handlers: LongTaskInterventionHandlers,
): LongTaskRowIntervention | undefined {
  const intervention = row.intervention;
  const stageId = row.stageId;
  if (row.status !== 'needs-human' || intervention === undefined) return undefined;
  const actions: LongTaskRowInterventionAction[] = [];
  let primary = true;
  (intervention.actions ?? []).forEach((action, index) => {
    if (action.kind === 'open-url') {
      const url = longTaskUrlOf(action.url);
      if (url === null) return;
      actions.push({
        key: row.id + ':' + String(index) + ':open-url',
        label: action.label ?? t('longTask.act.open'),
        kind: 'open-url',
        title: t('longTask.act.openHost', { host: longTaskHostOf(action.url) }),
        ...(primary ? { primary: true } : {}),
        onPress: () => handlers.onOpenUrl(url),
      });
      primary = false;
      return;
    }
    actions.push({
      key: row.id + ':' + String(index) + ':copy',
      label: handlers.copied === action.text ? t('env.copied') : action.label ?? t('longTask.act.copy'),
      kind: 'copy',
      onPress: () => handlers.onCopy(action.text),
    });
  });
  if (row.resumable === true && stageId !== undefined) {
    actions.push({
      key: row.id + ':handled',
      label: t('longTask.handled'),
      busy: handlers.rechecking === row.id,
      onPress: () => handlers.onRecheck(row, stageId),
    });
  }
  const fields = intervention.fields ?? [];
  const withForm = row.answerable === true && stageId !== undefined && fields.length > 0;
  return {
    title: intervention.title,
    ...(intervention.hint === undefined ? {} : { hint: intervention.hint }),
    ...(actions.length === 0 ? {} : { actions }),
    ...(withForm
      ? {
          fields,
          submit: {
            label: intervention.submitLabel ?? t('longTask.submit'),
            busy: handlers.answering === row.id,
            failed: handlers.answerFailed,
            onSubmit: (values: Readonly<Record<string, string>>) => handlers.onAnswer(row, stageId, values),
          },
        }
      : {}),
    ...(handlers.recheckFailed === null ? {} : { failed: handlers.recheckFailed }),
  };
}
