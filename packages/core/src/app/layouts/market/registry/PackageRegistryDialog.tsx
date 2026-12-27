import { Fragment, createElement as h, useEffect, useState } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Note } from '@dsh-workbench/shared';
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import type { BundleRegistries, PackageRegistryPayload } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { PACKAGE_REGISTRY_RESOURCE } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { readBundleRegistries, readPackageRegistryProbe } from '@/shared/hooks/data/bundle-queries';
import { useHostWrite } from '@/shared/hooks/runtime/use-host-write';
import {
  customRegistryAllowed,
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

function initialRegistryState(current: string | undefined, found: BundleRegistries | null) {
  const resolved = found?.resolved ?? null;
  const options = registryOptions(found);
  const initial = initialChoiceOf(current, options, resolved);
  return { options, choice: initial.choice, custom: initial.custom, resolvedRegistry: resolved };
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
  const [resolvedRegistry, setResolvedRegistry] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const write = useHostWrite<PackageRegistryPayload>({
    channel: 'actions',
    resource: PACKAGE_REGISTRY_RESOURCE,
    networkText: t('panels.failed'),
  });

  useEffect(() => {
    let alive = true;
    const apply = (found: BundleRegistries | null, failed: boolean): void => {
      if (!alive) return;
      const next = initialRegistryState(current, found);
      setOptions(next.options);
      setChoice(next.choice);
      setCustom(next.custom);
      setResolvedRegistry(next.resolvedRegistry);
      setLoadFailed(failed);
      setLoaded(true);
    };
    void readBundleRegistries().then(
      (response) => apply(response.ok ? response.registries : null, false),
      () => apply(null, true),
    );
    return () => {
      alive = false;
    };
  }, [current]);

  const wanted = choice.kind === 'default' ? resolvedRegistry : registryOf(choice, custom) ?? null;
  const valid = choice.kind !== 'custom' || customRegistryAllowed(custom);
  const unchanged =
    choice.kind === 'default'
      ? current === undefined ||
        current.trim() === '' ||
        (resolvedRegistry !== null && sameRegistry(current, resolvedRegistry))
      : current !== undefined && sameRegistry(current, wanted ?? '');
  const canSave = loaded && valid && !unchanged && !write.busy && !checking;

  const save = (): void => {
    if (!canSave) return;
    const probeTarget = wanted ?? resolvedRegistry;
    if (probeTarget === null) {
      setProbeError(t('panels.market.registryCheckUnavailable'));
      return;
    }
    setProbeError(null);
    setChecking(true);
    void readPackageRegistryProbe(pkg, normalized(probeTarget)).then(
      (result) => {
        if (!result.ok || result.status !== 'found') {
          setChecking(false);
          setProbeError(t(
            result.ok && result.status === 'not-found'
              ? 'panels.market.registryCheckNotFound'
              : result.ok && result.status === 'unreachable'
                ? 'panels.market.registryCheckUnreachable'
                : 'panels.market.registryCheckUnavailable',
          ));
          return;
        }
        void write.send({ pkg, registry: wanted }).then((outcome) => {
          setChecking(false);
          if (outcome.ok) onSaved(outcome.value.registry);
        });
      },
      () => {
        setChecking(false);
        setProbeError(t('panels.market.registryCheckUnreachable'));
      },
    );
  };

  return (
    <Modal
      open
      onClose={() => {
        if (!write.busy && !checking) onClose();
      }}
      title={t('panels.market.registryTitle')}
      description={t('panels.market.registryDescription')}
      closeLabel={t('panels.market.confirmNo')}
      className={styles.dialog}
      footer={
        <Fragment>
          <Button type="button" variant="outline" size="md" disabled={write.busy || checking} onClick={onClose}>
            {t('panels.market.confirmNo')}
          </Button>
          <Button
            type="button"
            variant="primary"
            size="md"
            disabled={!canSave}
            aria-busy={write.busy || checking}
            onClick={save}
          >
            {t(
              checking
                ? 'panels.market.registryChecking'
                : write.busy
                  ? 'panels.market.registrySaving'
                  : 'panels.market.registrySave',
            )}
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
            disabled={write.busy || checking}
            onChoice={(next) => {
              setProbeError(null);
              setChoice(next);
            }}
            onCustom={(value) => {
              setProbeError(null);
              setCustom(value);
            }}
          />
        ) : (
          <p className={styles.status}>{t('panels.market.registryLoading')}</p>
        )}
        {loadFailed ? <Note tone="problem">{t('panels.market.registryLoadFailed')}</Note> : null}
        {write.failed === null ? null : <Note tone="problem">{write.failed}</Note>}
        {probeError === null ? null : <Note tone="problem">{probeError}</Note>}
      </div>
    </Modal>
  );
}
