import { createElement as h, type ReactNode } from 'react';
import type {
  LongTaskProgress,
  LongTaskRowIntervention,
  ShellLongTaskRow,
} from '@dsh-workbench/shared';
import { Link } from '@dsh-workbench/shared';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import { longTaskOutputsOf } from './long-task-artifacts';
import { LongTaskDetailNeed, type LongTaskDetailNeedBase } from './LongTaskDetailNeed';
import { LongTaskDetailSteps } from './LongTaskDetailSteps';
import styles from './LongTaskDetail.module.css';

export interface LongTaskDetailSectionsProps extends LongTaskDetailNeedBase {
  readonly row: ShellLongTaskRow;
  readonly intervention: LongTaskRowIntervention | undefined;
  readonly loginUrl: string | undefined;
  readonly progress: LongTaskProgress | undefined;
  readonly live: boolean;
  readonly copied: string | null;
  readonly onCopy: (text: string) => void;
}

function DetailSection({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <section className={styles.section} aria-label={label}>
      <h2 className={styles.heading}>{label}</h2>
      {children}
    </section>
  );
}

export function LongTaskDetailSections({
  row,
  t,
  intervention,
  loginUrl,
  progress,
  live,
  interactive,
  values,
  onChange,
  onOpen,
  copied,
  onCopy,
}: LongTaskDetailSectionsProps) {
  const { artifacts, links } = longTaskOutputsOf(row);
  const need = intervention === undefined && loginUrl === undefined ? null : (
    <LongTaskDetailNeed
      intervention={intervention ?? { title: t('longTask.state.needsLogin') }}
      loginUrl={loginUrl}
      t={t}
      interactive={interactive}
      values={values}
      onChange={onChange}
      onOpen={onOpen}
    />
  );
  return (
    <div>
      {need}
      {row.status !== 'failed' || row.why === undefined || row.why.trim() === '' ? null : (
        <DetailSection label={t('longTask.detail.problem')}>
          <p className={styles.problem}>{row.why}</p>
        </DetailSection>
      )}
      {artifacts.length === 0 ? null : (
        <DetailSection label={t('longTask.detail.artifacts')}>
          <ul className={styles.artifacts}>
            {artifacts.map((artifact) => (
              <li className={styles.artifact} key={artifact.key}>
                <span className={styles.artifactBody}>
                  <span className={styles.artifactText}>{artifact.text}</span>
                  {artifact.meta === undefined ? null : (
                    <span className={styles.artifactMeta}>{artifact.meta}</span>
                  )}
                  {artifact.sha === undefined ? null : (
                    <span className={styles.artifactSha}>{artifact.sha}</span>
                  )}
                </span>
                <span className={styles.artifactActions}>
                  {artifact.href === undefined ? null : (
                    <Link className={styles.artifactLink} href={artifact.href}>
                      {t('longTask.artifact.open')}
                    </Link>
                  )}
                  {artifact.sha === undefined ? null : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onCopy(artifact.sha ?? '')}
                    >
                      {copied === artifact.sha ? t('env.copied') : t('longTask.act.copy')}
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </DetailSection>
      )}
      {links === undefined || links.length === 0 ? null : (
        <DetailSection label={t('longTask.detail.links')}>
          <div className={styles.links}>
            {links.map((link) => (
              <span className={styles.linkChip} key={`${link.text}@${link.href}`}>
                <Link href={link.href}>
                  <span className={styles.linkText}>{link.text}</span>
                </Link>
              </span>
            ))}
          </div>
        </DetailSection>
      )}
      <LongTaskDetailSteps row={row} t={t} progress={progress} live={live} />
    </div>
  );
}
