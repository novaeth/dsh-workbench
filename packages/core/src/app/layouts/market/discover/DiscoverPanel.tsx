import { Fragment, createElement as h, useLayoutEffect } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Button, IconWarningOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import type { DiscoverPayload } from '@dsh-workbench/shared/contract/protocol/market-index';
import { DiscoverDetail } from './discover-detail';
import { DiscoverDialogs } from './discover-dialogs';
import { DiscoverRows } from './discover-rows';
import { DiscoverToolbar } from './discover-toolbar';
import {
  DiscoverEmptyText,
  DiscoverFailure,
  DiscoverReadFailure,
  DiscoverLoading,
  DiscoverNoSource,
  DiscoverSkeleton,
  DiscoverUninitialized,
} from './discover-states';
import { useDiscover } from './use-discover';
import type { DiscoverQueryFace } from '../discover-faces';
import type { AddModulePreset } from '../add/use-add-module';
import { sourceLabelsOf, unfiltered } from './discover-view';
import styles from '../market-shared.module.css';

type ReadFailureInput = Pick<DiscoverQueryFace, 'loading' | 'problem' | 'payload'>;

function readFailureOf(d: ReadFailureInput, t: Translate, failed: boolean): string | null {
  if (d.loading || !failed) return null;
  if (d.problem?.kind === 'sandbox') return d.problem.detail.trim() === '' ? t('panels.discover.sandbox') : d.problem.detail;
  return d.payload?.state === 'invalid' ? t('panels.discover.invalid') : t('panels.discover.unreadable');
}

export function staleHintOf(input: {
  readonly payload: DiscoverPayload | null;
  readonly loading: boolean;
  readonly failure: string | null;
  readonly readFailed: string | null;
}): boolean {
  if (input.payload === null || input.loading) return false;
  if (input.payload.stale === true) return true;
  return input.failure !== null && input.readFailed === null;
}

export interface DiscoverPanelProps {
  readonly t: Translate;
  readonly active: boolean;
  readonly onShowInstalled: (name: string) => void;
  readonly onAddModule: (preset: AddModulePreset) => void;
  readonly onDetailChange?: ((open: boolean) => void) | undefined;
}

export function DiscoverPanel({ t, active, onShowInstalled, onAddModule, onDetailChange }: DiscoverPanelProps) {
  const { query: q, sources: s, detail: det } = useDiscover(t, active, onAddModule);
  const detailOpen = det.detailEntry !== null;
  useLayoutEffect(() => {
    onDetailChange?.(detailOpen);
  }, [detailOpen, onDetailChange]);
  const marketLabel =
    s.selected === null ? '' : (sourceLabelsOf(s.sources).get(s.selected) ?? '');

  const payloadFailed = q.payload !== null && (q.payload.state === 'invalid' || q.payload.state === 'unreadable');
  const readFailedNow = q.payload === null ? null : readFailureOf(q, t, payloadFailed);
  const staleNow =
    q.payload === null
      ? false
      : staleHintOf({ payload: q.payload, loading: q.loading, failure: q.failure, readFailed: readFailedNow });

  const toolbar = (
    <DiscoverToolbar key={s.selected ?? 'none'} t={t} readStale={staleNow} query={q} sources={s} />
  );

  const dialogs = <DiscoverDialogs t={t} sources={s} detail={det} />;
  const slowHint =
    !s.manageOpen && q.loading && q.slow ? (
      <p className={styles.discoverNotice} role="note">
        <IconWarningOutlineRegular size={14} aria-hidden="true" />
        <span>{t('panels.discover.slowHint')}</span>
      </p>
    ) : null;

  let body: JSX.Element;
  if (q.payload === null) {
    body = (
      <Fragment>
        {s.sources.length === 0 ? null : toolbar}
        {q.loading ? (
          <DiscoverSkeleton label={t('panels.discover.loading')} />
        ) : (
          <DiscoverFailure t={t} text={t('panels.discover.sourcesFailed')} onRetry={q.reload} />
        )}
        {slowHint}
        {s.writeFailed === null ? null : <p className={styles.discoverError}>{s.writeFailed}</p>}
      </Fragment>
    );
  } else if (q.payload.state === 'no-source') {
    body = <DiscoverNoSource t={t} onAdd={() => s.setManageOpen(true)} />;
  } else {
    const failed = payloadFailed;
    const readFailed = readFailedNow;
    const uninitialized = q.loading ? null : q.uninitialized;
    const retrying = q.loading && failed;
    const emptyText = unfiltered({ query: q.query, category: q.category, labels: q.selectedLabels })
      ? t('panels.discover.empty')
      : t('panels.discover.noMatch');
    body = (
      <Fragment>
        {det.detailEntry === null ? toolbar : null}
        {q.loading && !s.manageOpen ? <DiscoverLoading label={t('panels.discover.loading')} /> : null}
        {slowHint}
        {uninitialized === null ? (
          readFailed === null ? null : (
            <DiscoverReadFailure
              t={t}
              text={readFailed}
              auth={q.problem?.kind === 'git-auth'}
              onRetry={q.reload}
            />
          )
        ) : (
          <DiscoverUninitialized
            t={t}
            path={uninitialized.path}
            empty={uninitialized.empty}
            onInit={() => s.setInitOpen(true)}
          />
        )}
        {s.notice === null ? null : (
          <p className={styles.discoverNotice} role="note">
            <IconWarningOutlineRegular size={14} aria-hidden="true" />
            <span>{s.notice}</span>
          </p>
        )}
        {s.writeFailed === null ? null : <p className={styles.discoverError}>{s.writeFailed}</p>}
        {det.detailEntry !== null ? (
          <DiscoverDetail
            t={t}
            locale={det.locale}
            entry={det.detailEntry}
            market={marketLabel}
            onBack={det.closeDetail}
            onInstall={(entry, version) => det.setChoice({ entry, version })}
            onShowInstalled={onShowInstalled}
          />
        ) : readFailed !== null || uninitialized !== null || retrying ? null : q.shown.length === 0 ? (
          <DiscoverEmptyText text={emptyText} />
        ) : (
          <DiscoverRows
            t={t}
            locale={q.locale}
            entries={q.shown}
            onOpen={det.openDetail}
            onInstall={(entry, version) => det.setChoice({ entry, version })}
            onShowInstalled={onShowInstalled}
          />
        )}
        {det.detailEntry !== null || q.total <= q.shown.length ? null : (
          <Button type="button" variant="outline" size="sm" className={styles.discoverMore} onClick={q.showMore}>
            {t('panels.discover.showMore')}
          </Button>
        )}
      </Fragment>
    );
  }

  return (
    <div className={styles.discoverPage}>
      {body}
      {dialogs}
    </div>
  );
}