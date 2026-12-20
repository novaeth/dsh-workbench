import { Fragment, createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { TextField } from '@dsh-workbench/shared';
import { customRegistryAllowed, optionLabel, type RegistryChoice, type RegistryOption } from '../add/add-module-text';
import styles from './RegistryChoices.module.css';

export interface RegistryChoicesProps {
  readonly t: Translate;
  readonly name: string;
  readonly legendKey: string;
  readonly options: readonly RegistryOption[];
  readonly choice: RegistryChoice;
  readonly custom: string;
  readonly disabled?: boolean | undefined;
  readonly followLabelKey?: string | undefined;
  readonly onChoice: (choice: RegistryChoice) => void;
  readonly onCustom: (value: string) => void;
}

export function RegistryChoices({
  t,
  name,
  legendKey,
  options,
  choice,
  custom,
  disabled = false,
  followLabelKey,
  onChoice,
  onCustom,
}: RegistryChoicesProps) {
  const customBad = choice.kind === 'custom' && custom.trim() !== '' && !customRegistryAllowed(custom);
  const mark = (option: RegistryOption, label: string) => (
    <Fragment>
      <input
        type="radio"
        name={name}
        checked={option.choice.kind === choice.kind && option.choice.value === choice.value}
        disabled={disabled}
        onChange={() => onChoice(option.choice)}
      />
      <span className={styles.registryTitle}>
        <span>{label}</span>
      </span>
    </Fragment>
  );

  return (
    <div className={styles.choices} role="radiogroup" aria-label={t(legendKey)}>
      {options.map((option) => {
        const active = option.choice.kind === choice.kind && option.choice.value === choice.value;
        const customOption = option.choice.kind === 'custom';
        if (!customOption) {
          return (
            <label
              key={`${option.choice.kind}|${option.choice.value}`}
              className={styles.registryOption}
              data-checked={active}
            >
              {mark(option, optionLabel(option, t, followLabelKey))}
            </label>
          );
        }
        return (
          <div
            key={`${option.choice.kind}|${option.choice.value}`}
            className={styles.registryOption}
            data-checked={active}
            onPointerDown={() => {
              if (!active) onChoice(option.choice);
            }}
            onFocusCapture={() => {
              if (!active) onChoice(option.choice);
            }}
          >
            <label className={styles.registryPick}>
              {mark(option, t('panels.market.add.registryCustom'))}
            </label>
            <TextField
              type="text"
              className={styles.registryField}
              disabled={disabled}
              aria-label={t('panels.market.add.registryCustom')}
              placeholder={t('panels.market.add.registryCustomPlaceholder')}
              value={custom}
              invalid={customBad}
              onChange={(event) => onCustom(event.target.value)}
            />
            {customBad ? (
              <span className={styles.inputError} role="alert">
                {t('panels.market.add.registryCustomInvalid')}
              </span>
            ) : null}
            <span className={styles.registryHint}>{t('panels.market.add.registryCustomHint')}</span>
          </div>
        );
      })}
    </div>
  );
}
