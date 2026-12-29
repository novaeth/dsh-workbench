import { Fragment, createElement as h, useMemo, useState } from 'react';
import type {
  ConfigSyncApplied,
  ConfigSyncProfile,
  ConfigSyncRow,
  ConfigSyncSnapshot,
} from '@dsh-workbench/shared/contract/protocol/config-sync';
import { Spinner } from '@dsh-workbench/shared';
import type { ModuleBlocker, Translate } from '@dsh-workbench/shared';
import { MIN_BUSY_MS, Note, SkeletonRows, blockerOfError } from '@dsh-workbench/shared';
import { runtimeProfileValue } from '@/shared/hooks/runtime/use-runtime-capabilities';
import { runtimeText } from '@/shared/hooks/runtime/locale-text';
import { Button, IconRefreshOutlineRegular, StateDot } from '@deepseek-ai/dsh-client-ui-primitives';
import { useVisibleBusy } from '@/shared/hooks/data/use-visible-busy';
import { SettingsDisclosure } from '../rows/SettingsDisclosure';
import { SourceRows } from './ConfigSyncRows';
import { useConfigSync } from './use-config-sync';
import styles from './ConfigSyncItem.module.css';

export interface ConfigSyncItemProps {
  readonly t: Translate;
}

interface SectionText {
  readonly t: Translate;
}

function SourcePicker({
  t,
  profiles,
  source,
  onPick,
}: SectionText & {
  readonly profiles: readonly ConfigSyncProfile[];
  readonly source: string;
  readonly onPick: (name: string) => void;
}): JSX.Element | null {
  if (profiles.length === 0) return null;
  return (
    <div className={styles.sources} role="group" aria-label={t('configSync.source')}>
      <span className={styles.sourcesLabel}>{t('configSync.source')}</span>
      {profiles.map((profile) => (
        <Button
          key={profile.name}
          variant={profile.name === source ? 'outline' : 'ghost'}
          size="sm"
          className={profile.name === source ? styles.sourceOn : undefined}
          aria-pressed={profile.name === source}
          title={profile.readable ? t('configSync.sourceRows') : t('configSync.sourceBroken')}
          onClick={() => onPick(profile.name)}
        >
          {profile.name}
          <span className={styles.sourceCount}>
            {profile.readable ? profile.candidates : t('configSync.sourceDead')}
          </span>
        </Button>
      ))}
    </div>
  );
}

function AppliedRows({ t, applied }: SectionText & { readonly applied: ConfigSyncApplied }): JSX.Element {
  return (
    <Note>
      {applied.verified ? t('configSync.applied') : t('configSync.appliedUnverified')}
      {applied.written.length === 0
        ? ''
        : ` · ${t('configSync.appliedIds', { ids: applied.written.join('、') })}`}
      {applied.skipped.length === 0
        ? ''
        : ` · ${t('configSync.skippedIds', { ids: applied.skipped.join('、') })}`}
    </Note>
  );
}

function ReadingRow({ t }: SectionText): JSX.Element {
  return (
    <div className={styles.reading}>
      <p className={styles.status} role="status">
        <Spinner />
        {t('configSync.loading')}
      </p>
      <SkeletonRows rows={2} />
    </div>
  );
}

function FailureRow({
  t,
  blocker,
  onRetry,
}: SectionText & { readonly blocker: ModuleBlocker; readonly onRetry: () => void }): JSX.Element {
  return (
    <div className={styles.failure} role="alert" data-config-sync-failure="">
      <span className={styles.failureTitle}>
        <StateDot state="error" />
        {blocker.title}
      </span>
      {blocker.hint === undefined ? null : <span className={styles.failureHint}>{blocker.hint}</span>}
      <Button size="sm" variant="ghost" className={styles.failureAction} onClick={onRetry}>
        {t('blocker.retry')}
      </Button>
    </div>
  );
}

function StatusNotes({
  t,
  value,
  writeFailed,
  applied,
  broken,
  rows,
}: SectionText & {
  readonly value: ConfigSyncSnapshot;
  readonly writeFailed: string | null;
  readonly applied: ConfigSyncApplied | null;
  readonly broken: { readonly path: string; readonly reason: string } | null;
  readonly rows: readonly ConfigSyncRow[];
}): JSX.Element {
  return (
    <>
      {writeFailed === null ? null : (
        <Note tone="problem" role="alert">
          {writeFailed}
        </Note>
      )}
      {applied === null ? null : <AppliedRows t={t} applied={applied} />}
      {value.profiles.length === 0 ? <Note>{t('configSync.noSource')}</Note> : null}
      {broken === null ? null : (
        <Note tone="problem">
          {t('configSync.unreadable', { path: broken.path, reason: broken.reason })}
        </Note>
      )}
      {value.emptyProviders ? <Note>{t('configSync.emptyProviders')}</Note> : null}
      {rows.length === 0 ? <Note>{t('configSync.nothing')}</Note> : null}
    </>
  );
}

function SourceList({
  t,
  rows,
  picked,
  profile,
  canApply,
  busy,
  chosenCount,
  onToggle,
  onApply,
}: SectionText & {
  readonly rows: readonly ConfigSyncRow[];
  readonly picked: readonly string[];
  readonly profile: string;
  readonly canApply: boolean;
  readonly busy: boolean;
  readonly chosenCount: number;
  readonly onToggle: (key: string, next: boolean) => void;
  readonly onApply: () => void;
}): JSX.Element | null {
  if (rows.length === 0) return null;
  return (
    <>
      <SourceRows t={t} rows={rows} picked={picked} profile={profile} onToggle={onToggle} />
      {canApply ? (
        <div className={styles.foot}>
          <Button variant="primary" size="md" disabled={busy} onClick={onApply}>
            {busy ? t('configSync.applying') : t('configSync.apply', { count: chosenCount })}
          </Button>
        </div>
      ) : (
        <Note>{t('configSync.pickHint')}</Note>
      )}
    </>
  );
}

function RefreshButton({
  t,
  disabled,
  onClick,
}: SectionText & { readonly disabled: boolean; readonly onClick: () => void }): JSX.Element {
  return (
    <Button
      variant="ghost"
      size="sm"
      icon={<IconRefreshOutlineRegular size={16} aria-hidden="true" />}
      aria-label={t('configSync.refresh')}
      title={t('configSync.refresh')}
      onClick={onClick}
      disabled={disabled}
    />
  );
}

export function ConfigSyncItem({ t }: ConfigSyncItemProps) {
  const [open, setOpen] = useState(false);
  const view = useConfigSync(t, open);
  const value = view.value;
  const failure = useMemo(() => {
    if (view.phase !== 'error' || view.error === null) return null;
    const diagnose = runtimeProfileValue()?.diagnose;
    const resolved =
      diagnose === undefined
        ? undefined
        : {
            exec: diagnose.exec === undefined ? undefined : runtimeText(diagnose.exec),
            login: diagnose.login === undefined ? undefined : runtimeText(diagnose.login),
            bridge: diagnose.bridge === undefined ? undefined : runtimeText(diagnose.bridge),
          };
    const blocker = blockerOfError(view.error, t, {
      diagnose: resolved,
      ask: { screen: t('askAgent.screen.settings') },
    });
    return blocker.hint === undefined ? { ...blocker, hint: t('configSync.readHint') } : blocker;
  }, [view.phase, view.error, t]);
  const busy = useVisibleBusy(view.writing, MIN_BUSY_MS);
  const reading = useVisibleBusy(view.phase === 'loading', MIN_BUSY_MS);
  const rows = value?.rows ?? [];
  const summary = reading.busy
    ? t('configSync.summary.loading')
    : failure !== null
      ? t('configSync.summary.error')
      : value === undefined
        ? undefined
        : rows.length === 0
          ? t('configSync.summary.none')
          : t('configSync.summary.ready', { count: rows.length });

  return (
    <SettingsDisclosure
      title={t('configSync.nav')}
      description={t('configSync.lead')}
      meta={summary}
      open={open}
      onToggle={() => setOpen((current) => !current)}
    >
      <div className={styles.body}>
        {value === undefined ? null : (
          <div className={styles.toolbar}>
            {value.profiles.length > 1 ? (
              <SourcePicker t={t} profiles={value.profiles} source={value.source} onPick={view.selectSource} />
            ) : (
              <span className={styles.grow} />
            )}
            <RefreshButton t={t} disabled={reading.busy} onClick={view.retry} />
          </div>
        )}
        {reading.busy ? <ReadingRow t={t} /> : null}
        {failure !== null && !reading.busy ? (
          <FailureRow t={t} blocker={failure} onRetry={view.retry} />
        ) : null}
        {value !== undefined && !reading.busy ? (
          <>
            <StatusNotes
              t={t}
              value={value}
              writeFailed={view.writeFailed}
              applied={view.applied}
              broken={view.broken}
              rows={rows}
            />
            <SourceList
              t={t}
              rows={rows}
              picked={view.picked}
              profile={value.self}
              canApply={view.canApply}
              busy={busy.busy}
              chosenCount={view.chosen.length}
              onToggle={view.toggle}
              onApply={view.apply}
            />
          </>
        ) : null}
      </div>
    </SettingsDisclosure>
  );
}
