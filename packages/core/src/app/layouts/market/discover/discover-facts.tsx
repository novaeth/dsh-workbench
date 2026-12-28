import { Fragment, createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import type { SourceFactRow } from './discover-view';
import styles from './discover-facts.module.css';

export function DiscoverFacts({
  t,
  rows,
  author,
}: {
  readonly t: Translate;
  readonly rows: readonly SourceFactRow[];
  readonly author?: string | undefined;
}) {
  return (
    <Fragment>
      {author === undefined ? null : (
        <div className={styles.discoverFactRow}>
          <span className={styles.discoverFactKind}>{t('panels.discover.factAuthor')}</span>
          <span className={styles.discoverFactValue}>{author}</span>
        </div>
      )}
      {rows.map((row) => (
        <div key={`${row.kind}:${row.value}`} className={styles.discoverFactRow}>
          <span className={styles.discoverFactKind}>{t(row.labelKey)}</span>
          <span className={styles.discoverFactValue}>
            <code className={styles.discoverCode}>{row.value}</code>
          </span>
        </div>
      ))}
    </Fragment>
  );
}
