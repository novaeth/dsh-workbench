import { createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import type { MarketDetailFact } from '../../rightbar/market-detail/market-detail-facts';
import styles from '../MarketPage.module.css';
import { FactRows } from '../fact-rows';

export function detailFacts({
  t,
  facts,
}: {
  readonly t: Translate;
  readonly facts: readonly MarketDetailFact[];
}) {
  return (
    <div className={styles.discoverFacts}>
      <FactRows t={t} rows={facts} />
    </div>
  );
}
