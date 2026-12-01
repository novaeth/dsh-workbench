import { Fragment, createElement as h, type FormEvent } from 'react';
import type { LongTaskInterventionField, LongTaskInterventionSubmit } from '@dsh-workbench/shared';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import styles from './LongTaskDetail.module.css';

export interface LongTaskDetailFormProps {
  readonly fields: readonly LongTaskInterventionField[];
  readonly submit: LongTaskInterventionSubmit;
  readonly values: Readonly<Record<string, string>>;
  readonly disabled: boolean;
  readonly onChange: (values: Readonly<Record<string, string>>) => void;
}

export function LongTaskDetailForm({ fields, submit, values, disabled, onChange }: LongTaskDetailFormProps) {
  const busy = submit.busy === true;
  const missing = fields.some((field) => field.required === true && (values[field.key] ?? '').trim() === '');
  const onSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (busy || disabled || missing) return;
    submit.onSubmit({ ...values });
    onChange({});
  };
  return (
    <Fragment>
      <form className={styles.form} onSubmit={onSubmit}>
        <div className={styles.fields}>
          {fields.map((field) => (
            <label className={styles.field} key={field.key}>
              <span className={styles.fieldLabel}>
                {field.label}
                {field.required === true ? (
                  <span className={styles.required} aria-hidden="true">
                    *
                  </span>
                ) : null}
              </span>
              <input
                className={styles.input}
                type={field.kind === 'secret' ? 'password' : 'text'}
                autoComplete={field.kind === 'secret' ? 'new-password' : 'off'}
                spellCheck={false}
                placeholder={field.placeholder}
                aria-required={field.required === true}
                disabled={disabled}
                value={values[field.key] ?? ''}
                onChange={(event) => onChange({ ...values, [field.key]: event.currentTarget.value })}
              />
            </label>
          ))}
        </div>
        <div className={styles.formFoot}>
          <Button type="submit" size="sm" variant="primary" disabled={busy || disabled || missing}>
            {submit.label}
          </Button>
        </div>
      </form>
      {submit.failed === undefined || submit.failed === null || submit.failed === '' ? null : (
        <p className={styles.failed}>{submit.failed}</p>
      )}
    </Fragment>
  );
}
