import { Fragment, createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Button, Tag } from '@deepseek-ai/dsh-client-ui-primitives';
import type { MarketDetailFact } from '../../rightbar/market-detail/market-detail-facts';
import styles from '../MarketPage.module.css';
import factStyles from '../discover/discover-facts.module.css';

export function detailFacts({
  t,
  facts,
}: {
  readonly t: Translate;
  readonly facts: readonly MarketDetailFact[];
}) {
  const valueOf = (fact: MarketDetailFact) => (
    <Fragment>
      {fact.tags === undefined ? null : (
        <span className={styles.discoverTags}>
          {fact.tags.map((tag) => (
            <Tag key={tag}>{tag}</Tag>
          ))}
        </span>
      )}
      {fact.tags !== undefined ? null : fact.link === true ? (
        <a
          className={styles.discoverLink}
          href={fact.value}
          target="_blank"
          rel="noopener noreferrer"
        >
          {fact.value}
        </a>
      ) : fact.code === true ? (
        <code className={factStyles.discoverCode}>{fact.value}</code>
      ) : (
        fact.value
      )}
    </Fragment>
  );
  return (
    <div className={styles.discoverFacts}>
      {facts.map((fact) => (
        <div key={`${fact.labelKey}:${fact.value}`} className={factStyles.discoverFactRow}>
          <span className={factStyles.discoverFactKind}>{t(fact.labelKey)}</span>
          {fact.action === undefined ? (
            <span className={factStyles.discoverFactValue}>{valueOf(fact)}</span>
          ) : (
            <span className={styles.discoverFactEnd}>
              <span className={factStyles.discoverFactValue}>{valueOf(fact)}</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className={styles.discoverFactAction}
                onClick={fact.action.onClick}
              >
                {t(fact.action.labelKey)}
              </Button>
            </span>
          )}
        </div>
      ))}
    </div>
  );
}
