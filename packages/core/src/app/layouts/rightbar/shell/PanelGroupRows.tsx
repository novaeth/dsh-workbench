import { createElement as h } from 'react';
import type { PanelWriteBody } from './panel-write-body';
import type { Translate } from '@dsh-workbench/shared';

import type { PanelRow } from '../board/board-selection';
import { PanelRowControls, type PanelRowKind } from './PanelRowControls';
import { UnusableMark } from './UnusableMark';
import styles from './ModulesPage.module.css';

export interface PanelGroupRowsProps {
  readonly t: Translate;
  readonly rows: readonly PanelRow[];
  readonly titleKey: string;
  readonly busy: boolean;
  readonly kind: PanelRowKind;
  readonly onWrite: (body: PanelWriteBody) => void;
  readonly onOpenMarket: () => void;
}

export function PanelGroupRows({
  t,
  rows,
  titleKey,
  busy,
  kind,
  onWrite,
  onOpenMarket,
}: PanelGroupRowsProps) {
  if (rows.length === 0) return null;

  return (
    <div className={styles.group}>
      <h3 className={styles.groupTitle}>{t(titleKey)}</h3>
      <ul className={styles.list}>
        {rows.map((row) => {
          const title = row.title ?? t(row.titleKey ?? row.id);
          return (
            <li key={row.id} className={`${styles.row} ${row.shown ? '' : styles.rowOff}`}>
              <span aria-hidden="true" />
              <span className={styles.label}>
                <span className={styles.name}>{title}</span>
                {row.usable === false ? <UnusableMark t={t} onOpenMarket={onOpenMarket} /> : null}
              </span>
              <PanelRowControls t={t} unit={row} label={title} kind={kind} busy={busy} onWrite={onWrite} />
            </li>
          );
        })}
      </ul>
    </div>
  );
}
