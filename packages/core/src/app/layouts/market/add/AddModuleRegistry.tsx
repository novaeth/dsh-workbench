import { createElement as h, useRef } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import styles from './AddModule.module.css';
import { IconChevronDownOutlineRegular, useDismissOnOutsidePointer } from '@deepseek-ai/dsh-client-ui-primitives';
import { registryName } from '../registry/registry-options';
import type { AddModuleState } from './use-add-module';
import { RegistryChoices } from '../registry/RegistryChoices';

const REGISTRY_ID = 'wb-add-module-registry';

export function AddModuleRegistry({ t, state }: { t: Translate; state: AddModuleState }) {
  const chosen = state.choices.find(
    (option) => option.choice.kind === state.choice.kind && option.choice.value === state.choice.value,
  );

  const registryRoot = useRef<HTMLDivElement | null>(null);
  useDismissOnOutsidePointer(registryRoot, state.registryOpen, (next) => {
    if (!next) state.closeRegistry();
  });

  return (
    <div
      className={styles.registryWrap}
      ref={registryRoot}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !state.registryOpen) return;
        event.stopPropagation();
        state.closeRegistry();
      }}
    >
      <button
        type="button"
        className={styles.registryToggle}
        aria-expanded={state.registryOpen}
        aria-haspopup="dialog"
        aria-controls={REGISTRY_ID}
        disabled={state.phase === 'inspecting'}
        onClick={state.toggleRegistry}
      >
        <span>{t('panels.market.add.registryToggle')}</span>{' '}
        <span className={styles.registryChosen}>
          {chosen === undefined ? t('panels.market.add.registryDefault') : registryName(chosen, t)}
        </span>
        <IconChevronDownOutlineRegular size={14} />
      </button>

      {state.registryOpen ? (
        <div
          id={REGISTRY_ID}
          className={styles.registry}
          role="dialog"
          aria-label={t('panels.market.add.registryLegend')}
        >
          <RegistryChoices
            t={t}
            name={REGISTRY_ID}
            legendKey="panels.market.add.registryLegend"
            options={state.choices}
            choice={state.choice}
            custom={state.custom}
            disabled={state.phase === 'inspecting'}
            onChoice={state.setChoice}
            onCustom={state.setCustom}
          />
        </div>
      ) : null}
    </div>
  );
}
