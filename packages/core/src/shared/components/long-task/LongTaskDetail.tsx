import { Fragment, createElement as h, useState } from 'react';
import dayjs from 'dayjs';
import type { ShellLongTaskRow, Translate } from '@dsh-workbench/shared';
import {
  longTaskIsLive,
  longTaskProgressPercent,
  longTaskStopPress,
  longTaskStopStage,
  longTaskTrailOf,
  useLongTaskStopArm,
} from '@dsh-workbench/shared';
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import type { LongTaskWiring } from '@/shared/hooks/use-long-task';
import { LongTaskDetailHead } from './LongTaskDetailHead';
import { LongTaskDetailSections, type LongTaskDetailSectionsProps } from './LongTaskDetailSections';
import { interventionOf } from './long-task-intervention';
import { longTaskUrlOf } from './long-task-links';
import { detailHeadlineOf, detailMetaOf, detailProgressOf, detailProgressToneOf } from './long-task-detail-model';
import styles from './LongTaskDetail.module.css';

export interface LongTaskDetailProps {
  readonly row: ShellLongTaskRow;
  readonly removed: boolean;
  readonly stale: boolean;
  readonly t: Translate;
  readonly wiring: LongTaskWiring;
  readonly onBack: () => void;
  readonly onRetry: () => void;
}

export function LongTaskDetail({ row, removed, stale, t, wiring, onBack, onRetry }: LongTaskDetailProps) {
  const { armed, arm, disarm } = useLongTaskStopArm();
  const [stopFired, setStopFired] = useState(false);
  const [draft, setDraft] = useState<Readonly<Record<string, string>>>({});
  const [confirmLeave, setConfirmLeave] = useState(false);
  const feed = wiring.feed;
  const live = longTaskIsLive(row.status);
  const trail = longTaskTrailOf(row, dayjs().valueOf());
  const progress = detailProgressOf(row);
  const percent = longTaskProgressPercent(progress);
  const intervention = interventionOf(row, t, {
    copied: wiring.copied,
    rechecking: feed.rechecking,
    recheckFailed: feed.recheckFailed,
    answering: feed.answering,
    answerFailed: feed.answerFailed,
    onOpenUrl: wiring.open,
    onCopy: wiring.copy,
    onRecheck: (id) => {
      void feed.recheck(id);
    },
    onAnswer: (id, values) => {
      void feed.answer(id, values);
    },
  });
  const fields = intervention?.fields ?? [];
  const dirty = fields.some((field) => (draft[field.key] ?? '').trim() !== '');
  const loginUrl =
    row.status === 'needs-login' && row.loginUrl !== undefined ? longTaskUrlOf(row.loginUrl) ?? undefined : undefined;
  const headline = detailHeadlineOf(row);
  const startedAt =
    row.startedAt === undefined ? '' : t('longTask.detail.since', { time: dayjs(row.startedAt).format('HH:mm') });
  const stopWhy = feed.stopFailed ?? '';
  const stopPending =
    stopFired && live && row.status !== 'stopping' && feed.stopping !== row.id && stopWhy === ''
      ? t('longTask.stopPending')
      : '';

  const requestClose = (): void => {
    if (dirty) {
      setConfirmLeave(true);
      return;
    }
    onBack();
  };

  const fireStop = (): void => {
    const press = longTaskStopPress(longTaskStopStage({ armed, busy: feed.stopping === row.id }));
    if (press === 'ignore') return;
    if (press === 'arm') {
      arm();
      return;
    }
    disarm();
    setStopFired(true);
    void feed.stop(row.id);
  };

  const changeDraft = (next: Readonly<Record<string, string>>): void => {
    setDraft(next);
    if (!Object.values(next).some((value) => value.trim() !== '')) setConfirmLeave(false);
  };

  const sectionsProps: LongTaskDetailSectionsProps = {
    row,
    t,
    intervention,
    loginUrl,
    progress,
    live,
    interactive: !removed,
    values: draft,
    onChange: changeDraft,
    onOpen: wiring.open,
    copied: wiring.copied,
    onCopy: wiring.copy,
  };

  return (
    <article className={styles.detail} aria-label={headline}>
      <LongTaskDetailHead
        row={row}
        t={t}
        headline={headline}
        meta={detailMetaOf(row, t, startedAt)}
        live={live}
        stoppable={row.stoppable === true}
        armed={armed}
        stopping={feed.stopping === row.id}
        readOnly={removed}
        onBack={requestClose}
        onStop={fireStop}
        onStopBlur={disarm}
        trail={trail}
        progress={progress}
        percentText={percent === null ? '' : `${String(Math.round(percent))}%`}
        progressTone={detailProgressToneOf(row.status)}
      />
      {removed ? <p className={styles.notice}>{t('longTask.detail.removed')}</p> : null}
      {stale ? (
        <div className={styles.stale} role="status">
          <span className={styles.staleText}>{t('longTask.detail.stale')}</span>
          <Button type="button" size="sm" variant="outline" onClick={onRetry}>
            {t('longTask.detail.retry')}
          </Button>
        </div>
      ) : null}
      {stopPending === '' ? null : <p className={styles.stopPending}>{stopPending}</p>}
      {stopWhy === '' ? null : <p className={styles.stopWhy}>{stopWhy}</p>}
      <LongTaskDetailSections {...sectionsProps} />
      {confirmLeave ? (
        <Modal
          open
          onClose={() => setConfirmLeave(false)}
          title={t('longTask.detail.leave')}
          closeLabel={t('longTask.detail.stay')}
          footer={
            <Fragment>
              <Button type="button" size="sm" variant="outline" onClick={() => setConfirmLeave(false)}>
                {t('longTask.detail.stay')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="primary"
                onClick={() => {
                  setConfirmLeave(false);
                  onBack();
                }}
              >
                {t('longTask.detail.discard')}
              </Button>
            </Fragment>
          }
        >
          <p className={styles.confirmText}>{t('longTask.detail.leaveHint')}</p>
        </Modal>
      ) : null}
    </article>
  );
}
