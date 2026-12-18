import { createElement as h, type ReactNode } from 'react';
import { Tag } from '@deepseek-ai/dsh-client-ui-primitives';
import type { Translate } from '@dsh-workbench/shared';
import type { TerminalState } from '../market-rows/market-display';
import { TERMINAL_KEY } from '../market-sections/market-line-status';
import styles from '../../market/MarketPage.module.css';

export function marketDetailTitle({
  t,
  title,
  version,
  state,
  terminal,
  mark,
}: {
  readonly t: Translate;
  readonly title: string;
  readonly version?: string | undefined;
  readonly state?: ReactNode;
  readonly terminal?: TerminalState | undefined;
  readonly mark?: boolean | undefined;
}) {
  return (
    <div className={styles.discoverTitleRow}>
      <h3 className={styles.discoverDetailTitle}>{title}</h3>
      {version === undefined ? null : <Tag tone="neutral">{version}</Tag>}
      {state}
      {terminal === undefined || TERMINAL_KEY[terminal] === undefined ? null : (
        <Tag tone={terminal === 'restart-required' ? 'warning' : 'danger'}>
          {t(TERMINAL_KEY[terminal] ?? '')}
        </Tag>
      )}
      {mark === true ? <Tag tone="neutral">{t('panels.market.localMark')}</Tag> : null}
    </div>
  );
}
