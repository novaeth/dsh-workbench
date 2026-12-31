import { createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import styles from '../MarketPage.module.css';
import { FactRows, type FactRowItem } from '../fact-rows';

export function detailFacts({
  t,
  facts,
}: {
  readonly t: Translate;
  readonly facts: readonly FactRowItem[];
}) {
  return (
    <div className={styles.discoverFacts}>
      <FactRows t={t} rows={facts} />
    </div>
  );
}
