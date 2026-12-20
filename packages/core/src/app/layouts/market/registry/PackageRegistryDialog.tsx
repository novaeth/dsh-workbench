import { Fragment, createElement as h, useEffect, useState } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Note } from '@dsh-workbench/shared';
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import type { PackageRegistryPayload } from '@/kernel/contract/bundle-install';
import { PACKAGE_REGISTRY_RESOURCE } from '@/kernel/contract/bundle-install';
import { readBundleRegistries } from '@/shared/hooks/data/bundle-queries';
import { useHostWrite } from '@/shared/hooks/runtime/use-host-write';
import {
  customRegistryAllowed,
  hostOf,
  registryOf,
  registryOptions,
  type RegistryChoice,
  type RegistryOption,
} from '../add/add-module-text';
import { RegistryChoices } from './RegistryChoices';
import styles from './PackageRegistryDialog.module.css';

const MODAL_NAME = 'wb-package-registry';

function normalized(value: string): string {
  const trimmed = value.trim();
  if (!URL.canParse(trimmed)) return trimmed;
  const url = new URL(trimmed);
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url.href;
}

function sameRegistry(left: string, right: string): boolean {
  return normalized(left) === normalized(right);
}

function initialChoiceOf(
  current: string | undefined,
  options: readonly RegistryOption[],
  resolved: string | null,
): { readonly choice: RegistryChoice; readonly custom: string } {
  const value = current?.trim() ?? '';
  if (value === '') return { choice: { kind: 'default', value: '' }, custom: '' };
  const matched = options.find(
    (option) => option.choice.kind === 'url' && sameRegistry(option.choice.value, value),
  );
  if (matched !== undefined) return { choice: matched.choice, custom: '' };
  if (resolved !== null && sameRegistry(resolved, value)) {
    const fallback = options.find((option) => option.choice.kind === 'default');
    if (fallback !== undefined) return { choice: fallback.choice, custom: '' };
  }
  return { choice: { kind: 'custom', value: '' }, custom: value };
}

function currentOption(
  options: readonly RegistryOption[],
  current: string | undefined,
  resolved: string | null,
): readonly RegistryOption[] {
  const value = current?.trim() ?? '';
  if (value === '') return options;
  if (resolved !== null && sameRegistry(resolved, value)) return options;
  if (options.some((option) => option.choice.kind !== 'custom' && sameRegistry(option.choice.value || '', value))) {
    return options;
  }
  return [{ choice: { kind: 'url', value }, host: hostOf(value) }, ...options];
}

export interface PackageRegistryDialogProps {
  readonly t: Translate;
  readonly pkg: string;
  readonly current: string | undefined;
  readonly onClose: () => void;
  readonly onSaved: (registry: string | null) => void;
}

export function PackageRegistryDialog({ t, pkg, current, onClose, onSaved }: PackageRegistryDialogProps) {
  const [options, setOptions] = useState<readonly RegistryOption[]>([]);
  const [choice, setChoice] = useState<RegistryChoice>({ kind: 'default', value: '' });
  const [custom, setCustom] = useState('');
  const [loaded, setLoaded] = useState(false);
  const write = useHostWrite<PackageRegistryPayload>({
    channel: 'actions',
    resource: PACKAGE_REGISTRY_RESOURCE,
    networkText: t('panels.failed'),
  });

  useEffect(() => {
    let alive = true;
    void readBundleRegistries().then((response) => {
      if (!alive) return;
      const found = response.ok ? response.registries : null;
      const resolved = found?.resolved ?? null;
      const next = currentOption(registryOptions(found), current, resolved);
      const initial = initialChoiceOf(current, next, resolved);
      setOptions(next);
      setChoice(initial.choice);
      setCustom(initial.custom);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [current]);

  const wanted = choice.kind === 'default' ? null : registryOf(choice, custom) ?? null;
  const valid = choice.kind !== 'custom' || customRegistryAllowed(custom);
  const unchanged =
    wanted === null
      ? current === undefined || current.trim() === ''
      : current !== undefined && sameRegistry(current, wanted);
  const canSave = loaded && valid && !unchanged && !write.busy;

  const save = (): void => {
    if (!canSave) return;
    void write.send({ pkg, registry: wanted }).then((outcome) => {
      if (outcome.ok) onSaved(outcome.value.registry);
    });
  };

  return (
    <Modal
      open
      onClose={() => {
        if (!write.busy) onClose();
      }}
      title={t('panels.market.registryTitle')}
      description={t('panels.market.registryDescription')}
      closeLabel={t('panels.market.confirmNo')}
      className={styles.dialog}
      footer={
        <Fragment>
          <Button type="button" variant="outline" size="md" disabled={write.busy} onClick={onClose}>
            {t('panels.market.confirmNo')}
          </Button>
          <Button
            type="button"
            variant="primary"
            size="md"
            disabled={!canSave}
            aria-busy={write.busy}
            onClick={save}
          >
            {t(write.busy ? 'panels.market.registrySaving' : 'panels.market.registrySave')}
          </Button>
        </Fragment>
      }
    >
      <div className={styles.body}>
        {loaded ? (
          <RegistryChoices
            t={t}
            name={MODAL_NAME}
            legendKey="panels.market.registryLegend"
            options={options}
            choice={choice}
            custom={custom}
            disabled={write.busy}
            followLabelKey="panels.market.registryFollow"
            onChoice={setChoice}
            onCustom={setCustom}
          />
        ) : (
          <p className={styles.status}>{t('panels.market.registryDescription')}</p>
        )}
        {write.failed === null ? null : <Note tone="problem">{write.failed}</Note>}
      </div>
    </Modal>
  );
}
