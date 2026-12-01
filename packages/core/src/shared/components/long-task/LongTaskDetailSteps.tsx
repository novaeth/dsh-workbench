import { createElement as h } from 'react';
import dayjs from 'dayjs';
import type { LongTaskProgress, ShellLongTaskRow, Translate } from '@dsh-workbench/shared';
import { LONG_TASK_LINK_MAX, Link } from '@dsh-workbench/shared';
import { StateDot, TextShimmer } from '@deepseek-ai/dsh-client-ui-primitives';
import { detailPendingOf, detailStepDotOf } from './long-task-detail-model';
import { longTaskUrlOf } from './long-task-links';
import styles from './LongTaskDetail.module.css';

export interface LongTaskDetailStepsProps {
  readonly row: ShellLongTaskRow;
  readonly t: Translate;
  readonly progress: LongTaskProgress | undefined;
  readonly live: boolean;
}

export function LongTaskDetailSteps({ row, t, progress, live }: LongTaskDetailStepsProps) {
  const history = row.history ?? [];
  const steps = row.steps ?? [];
  const pending = detailPendingOf(row);
  const pendingRows = pending.map((title, index) => (
    <li className={styles.stepRow} data-kind="pending" key={`pending:${String(index)}:${title}`}>
      <span className={styles.stepDot}>
        <StateDot state="idle" size={8} />
      </span>
      <span className={styles.stepText}>{title}</span>
    </li>
  ));
  if (history.length === 0 && steps.length === 0 && pending.length === 0) return null;
  const count = progress === undefined ? '' : t('longTask.progress.text', { done: progress.done, total: progress.total });
  return (
    <section className={styles.section} aria-label={t('longTask.steps')}>
      <h2 className={styles.heading}>
        {t('longTask.steps')}
        {count === '' ? '' : ` · ${count}`}
      </h2>
      {history.length === 0 ? (
        <ul className={styles.steps}>
          {steps.map((text, index) => (
            <li className={styles.stepRow} key={`${String(index)}:${text}`}>
              <span className={styles.stepText}>{text}</span>
            </li>
          ))}
          {pendingRows}
        </ul>
      ) : (
        <ul className={styles.steps}>
          {history.map((step, index) => {
            const last = index === history.length - 1;
            const ongoing = live && last && step.kind === 'start';
            return (
            <li className={styles.stepRow} data-kind={step.kind} data-ongoing={ongoing ? '' : undefined} key={`${String(index)}:${step.text}`}>
              <span className={styles.stepDot}>
                <StateDot state={detailStepDotOf(step, live, last)} size={8} />
              </span>
              <span className={styles.stepText}>
                {ongoing ? <TextShimmer active>{step.text}</TextShimmer> : step.text}
              </span>
              {(step.links ?? [])
                .filter((link) => longTaskUrlOf(link.href) !== null)
                .slice(0, LONG_TASK_LINK_MAX)
                .map((link) => (
                  <Link className={styles.stepLink} href={link.href} key={`${link.href}@${link.text}`}>
                    {link.text}
                  </Link>
                ))}
              {step.attempt === undefined || step.attempt <= 1 ? null : (
                <span className={styles.stepAttempt}>{t('longTask.attempt', { attempt: step.attempt })}</span>
              )}
              {step.at === undefined ? null : (
                <time className={styles.stepAt} dateTime={step.at}>
                  {dayjs(step.at).format('HH:mm')}
                </time>
              )}
            </li>
            );
          })}
          {pendingRows}
        </ul>
      )}

    </section>
  );
}
