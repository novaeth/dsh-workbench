import { Fragment, createElement as h, type ReactNode } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Button, Tag } from '@deepseek-ai/dsh-client-ui-primitives';
import styles from './fact-rows.module.css';

export interface FactRowItem {
  readonly labelKey: string;
  readonly value: string;
  readonly code?: boolean;
  readonly link?: boolean;
  readonly tags?: readonly string[];
  readonly action?: {
    readonly labelKey: string;
    readonly onClick: () => void;
  };
}

function valueOf(row: FactRowItem): ReactNode {
  if (row.tags !== undefined) {
    return (
      <span className={styles.discoverTags}>
        {row.tags.map((tag) => (
          <Tag key={tag}>{tag}</Tag>
        ))}
      </span>
    );
  }
  if (row.link === true) {
    return (
      <a className={styles.discoverLink} href={row.value} target="_blank" rel="noopener noreferrer">
        {row.value}
      </a>
    );
  }
  if (row.code === true) return <code className={styles.discoverCode}>{row.value}</code>;
  return row.value;
}

export function FactRow({
  label,
  children = null,
  action,
}: {
  readonly label: string;
  readonly children?: ReactNode;
  readonly action?: ReactNode;
}) {
  return (
    <div className={styles.discoverFactRow}>
      <span className={styles.discoverFactKind}>{label}</span>
      {action === undefined ? (
        <span className={styles.discoverFactValue}>{children}</span>
      ) : (
        <span className={styles.discoverFactEnd}>
          <span className={styles.discoverFactValue}>{children}</span>
          {action}
        </span>
      )}
    </div>
  );
}

export function FactRows({
  t,
  rows,
  author,
}: {
  readonly t: Translate;
  readonly rows: readonly FactRowItem[];
  readonly author?: string | undefined;
}) {
  return (
    <Fragment>
      {author === undefined ? null : <FactRow label={t('panels.discover.factAuthor')}>{author}</FactRow>}
      {rows.map((row) => (
        <FactRow
          key={`${row.labelKey}:${row.value}`}
          label={t(row.labelKey)}
          action={
            row.action === undefined ? undefined : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className={styles.discoverFactAction}
                onClick={row.action.onClick}
              >
                {t(row.action.labelKey)}
              </Button>
            )
          }
        >
          {valueOf(row)}
        </FactRow>
      ))}
    </Fragment>
  );
}
