import type {
  LongTaskRowIntervention,
  LongTaskRowInterventionAction,
  LongTaskStage,
  PresentationInterventionAction,
  ShellLongTaskRow,
  Translate,
} from '@dsh-workbench/shared';
import { longTaskHandledIntentOf } from '@/shared/hooks/data/use-long-task-actions';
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

export interface LongTaskStageNeedHandlers {
  readonly copied: string | null;
  readonly rechecking: string | boolean | undefined;
  readonly answering: string | boolean | undefined;
  readonly onOpenUrl: ((url: string) => void) | undefined;
  readonly onCopy: ((key: string, text: string) => void) | undefined;
  readonly onRecheck: ((stageId: string) => void) | undefined;
  readonly onAnswer:
    | ((stageId: string, values: Readonly<Record<string, string>>) => void)
    | undefined;
}

interface LongTaskActionHandlers {
  readonly copied: (key: string, text: string) => boolean;
  readonly onOpenUrl: ((url: string) => void) | undefined;
  readonly onCopy: ((key: string, text: string) => void) | undefined;
}

function baseOf(
  intervention: NonNullable<LongTaskStage['intervention']>,
  actions: readonly LongTaskRowInterventionAction[],
): Pick<LongTaskRowIntervention, 'title' | 'hint' | 'actions'> {
  return {
    title: intervention.title,
    ...(intervention.hint === undefined ? {} : { hint: intervention.hint }),
    ...(actions.length === 0 ? {} : { actions }),
  };
}

function actionsOf(
  baseKey: string,
  actions: readonly PresentationInterventionAction[] | undefined,
  t: Translate,
  handlers: LongTaskActionHandlers,
  emphasizeFirst: boolean,
): LongTaskRowInterventionAction[] {
  const out: LongTaskRowInterventionAction[] = [];
  let primary = emphasizeFirst;
  (actions ?? []).forEach((action, index) => {
    if (action.kind === 'open-url') {
      const url = longTaskUrlOf(action.url);
      if (url === null) return;
      out.push({
        key: baseKey + ':' + String(index) + ':open-url',
        label: action.label ?? t('longTask.act.open'),
        kind: 'open-url',
        title: t('longTask.act.openHost', { host: longTaskHostOf(action.url) }),
        ...(primary ? { primary: true } : {}),
        onPress: () => handlers.onOpenUrl?.(url),
      });
      primary = false;
      return;
    }
    const key = baseKey + ':' + String(index) + ':copy';
    out.push({
      key,
      label:
        handlers.copied(key, action.text) ? t('env.copied') : action.label ?? t('longTask.act.copy'),
      kind: 'copy',
      onPress: () => handlers.onCopy?.(key, action.text),
    });
  });
  return out;
}

export function interventionOf(
  row: ShellLongTaskRow,
  t: Translate,
  handlers: LongTaskInterventionHandlers,
): LongTaskRowIntervention | undefined {
  const intervention = row.intervention;
  const stageId = row.stageId;
  if (row.status !== 'needs-human' || intervention === undefined) return undefined;
  const actions = actionsOf(
    row.id,
    intervention.actions,
    t,
    {
      copied: (_key, text) => handlers.copied === text,
      onOpenUrl: (url) => handlers.onOpenUrl(url),
      onCopy: (_key, text) => handlers.onCopy(text),
    },
    true,
  );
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
    ...baseOf(intervention, actions),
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

export function stageInterventionOf(
  stage: LongTaskStage,
  t: Translate,
  handlers: LongTaskStageNeedHandlers,
): LongTaskRowIntervention | undefined {
  const intervention = stage.intervention;
  if (stage.state !== 'waiting' || intervention === undefined) return undefined;
  const actions = actionsOf(
    stage.id,
    intervention.actions,
    t,
    {
      copied: (key) => handlers.copied === key,
      onOpenUrl: handlers.onOpenUrl,
      onCopy: handlers.onCopy,
    },
    false,
  );
  if (stage.resumable === true && longTaskHandledIntentOf(stage) !== null) {
    actions.push({
      key: stage.id + ':handled',
      label: t('longTask.handled'),
      busy: handlers.rechecking === true,
      onPress: () => handlers.onRecheck?.(stage.id),
    });
  }
  const fields = intervention.fields ?? [];
  const withForm = stage.answerable === true && fields.length > 0;
  return {
    ...baseOf(intervention, actions),
    ...(fields.length === 0 ? {} : { fields }),
    ...(withForm
      ? {
          submit: {
            label: intervention.submitLabel ?? t('longTask.submit'),
            busy: handlers.answering === true,
            onSubmit: (values: Readonly<Record<string, string>>) =>
              handlers.onAnswer?.(stage.id, values),
          },
        }
      : {}),
  };
}
