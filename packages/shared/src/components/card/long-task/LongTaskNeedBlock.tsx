import type { ChangeEvent, FormEvent } from 'react';
import {
  answerValuesOf,
  interventionHasBody,
  missingRequiredFieldsOf,
} from '../../../contract/long-task/presentation.js';
import { h, useState } from '../../../lib/react.js';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import { LongTaskInterventionActions } from './LongTaskInterventionActions.js';
import type { LongTaskRowIntervention } from './LongTaskInterventionActions.js';
import styles from './LongTaskNeedBlock.module.css';

/**
 * 人工干预块：标题、提示或无内容兜底、一排动作、结构化回执表单与失败那一行。
 * 行与阶段详情共用这一个实现，`variant` 只选密度（`row` 紧凑行内 / `card` 详情卡片）。
 */
export interface LongTaskNeedBlockProps {
  readonly intervention: LongTaskRowIntervention;
  readonly emptyHint?: string | undefined;
  readonly variant?: 'row' | 'card' | undefined;
  readonly slotId?: string | undefined;
}

/**
 * 画一张「要人处理」卡：动作走共享动作排，回执表单统一按完整字段集提交。
 * @returns 干预块；动作、表单、失败行缺什么都不画。
 */
export function LongTaskNeedBlock({
  intervention,
  emptyHint,
  variant = 'row',
  slotId,
}: LongTaskNeedBlockProps) {
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const fields = intervention.fields ?? [];
  const submit = intervention.submit;
  const showForm = fields.length > 0 && submit !== undefined;
  const busy = submit?.busy === true;
  const requiredMissing = showForm && missingRequiredFieldsOf(fields, values).length > 0;
  const onSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (submit === undefined || busy || requiredMissing) return;
    submit.onSubmit(answerValuesOf(fields, values, 'complete'));
  };
  const card = variant === 'card';
  const hint = intervention.hint ?? '';
  const bare = !interventionHasBody(intervention) && emptyHint !== undefined && emptyHint !== '';
  const slot = slotId === undefined ? {} : { 'data-need-slot': slotId };

  return h(
    'section',
    {
      className: `${styles.block} ${card ? styles.card : styles.row}`,
      'aria-label': intervention.title,
      ...slot,
    },
    h(
      'p',
      { className: styles.head },
      h('span', { className: styles.title }, intervention.title),
      bare
        ? h('span', { className: styles.hint, 'data-need-bare': '' }, emptyHint)
        : hint === ''
          ? null
          : h('span', { className: styles.hint }, hint),
    ),
    h(LongTaskInterventionActions, {
      actions: intervention.actions ?? [],
      label: intervention.title,
      className: styles.actions,
      emphasize: !card,
    }),
    showForm
      ? h(
          'form',
          { className: styles.form, onSubmit },
          h(
            'div',
            { className: styles.fields },
            fields.map((field) =>
              h(
                'label',
                { className: styles.field, key: field.key },
                h(
                  'span',
                  { className: styles.fieldLabel },
                  field.label,
                  field.required === true
                    ? h('span', { className: styles.required, 'aria-hidden': 'true' }, '*')
                    : null,
                ),
                h('input', {
                  className: styles.input,
                  type: field.kind === 'secret' ? 'password' : 'text',
                  autoComplete: field.kind === 'secret' ? 'new-password' : 'off',
                  spellCheck: false,
                  placeholder: field.placeholder,
                  'aria-required': field.required === true,
                  value: values[field.key] ?? '',
                  onChange: (event: ChangeEvent<HTMLInputElement>) => {
                    setValues({ ...values, [field.key]: event.currentTarget.value });
                  },
                }),
              ),
            ),
          ),
          h(
            'div',
            {
              className: styles.formFoot,
              ...(slotId === undefined ? {} : { 'data-need-submit': slotId }),
            },
            h(
              Button,
              {
                type: 'submit',
                size: 'sm',
                variant: 'primary',
                disabled: busy || requiredMissing,
              },
              submit.label,
            ),
          ),
        )
      : null,
    intervention.failed === undefined ||
      intervention.failed === null ||
      intervention.failed === ''
      ? null
      : h('p', { className: styles.why }, intervention.failed),
  );
}