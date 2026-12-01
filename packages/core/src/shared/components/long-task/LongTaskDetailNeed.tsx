import { createElement as h } from 'react';
import type { LongTaskRowIntervention, Translate } from '@dsh-workbench/shared';
import { LongTaskInterventionActions } from '@dsh-workbench/shared';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import { LongTaskDetailForm } from './LongTaskDetailForm';
import styles from './LongTaskDetail.module.css';

export interface LongTaskDetailNeedBase {
  readonly t: Translate;
  readonly interactive: boolean;
  readonly values: Readonly<Record<string, string>>;
  readonly onChange: (values: Readonly<Record<string, string>>) => void;
  readonly onOpen: (url: string) => void;
}

export interface LongTaskDetailNeedProps extends LongTaskDetailNeedBase {
  readonly intervention: LongTaskRowIntervention;
  readonly loginUrl: string | undefined;
}

export function LongTaskDetailNeed({
  intervention,
  loginUrl,
  t,
  interactive,
  values,
  onChange,
  onOpen,
}: LongTaskDetailNeedProps) {
  const fields = intervention.fields ?? [];
  const submit = intervention.submit;
  const actions = intervention.actions ?? [];
  return (
    <section className={styles.needCard} aria-label={t('longTask.detail.intervention')}>
      <p className={styles.needTitle}>{intervention.title}</p>
      {intervention.hint === undefined ? null : <p className={styles.needHint}>{intervention.hint}</p>}
      <LongTaskInterventionActions
        actions={actions}
        label={intervention.title}
        className={styles.actions}
        disabled={!interactive}
        emphasize={submit === undefined}
      />
      {fields.length === 0 || submit === undefined ? null : (
        <LongTaskDetailForm
          fields={fields}
          submit={submit}
          values={values}
          disabled={!interactive}
          onChange={onChange}
        />
      )}
      {intervention.failed === undefined || intervention.failed === null || intervention.failed === '' ? null : (
        <p className={styles.failed}>{intervention.failed}</p>
      )}
      {loginUrl === undefined ? null : (
        <div className={styles.actions}>
          <Button
            type="button"
            size="sm"
            variant="primary"
            disabled={!interactive}
            onClick={() => onOpen(loginUrl)}
          >
            {t('longTask.login')}
          </Button>
        </div>
      )}
    </section>
  );
}
