import { createElement as h } from 'react';
import type { ReactNode, Translate } from '@dsh-workbench/shared';
import { IconChevronDownOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import styles from '../../market/market-shared.module.css';
import rightStyles from '../market-rightbar.module.css';

export interface MarketDetailTopProps {
  readonly t: Translate;
  readonly onBack: () => void;
  readonly icon: ReactNode;
  readonly children: ReactNode;
  readonly end?: ReactNode;
  readonly backLabelKey?: string | undefined;
  readonly tabs?: ReactNode;
  readonly wrap?: boolean | undefined;
}

export function MarketDetailTop({
  t,
  onBack,
  icon,
  children,
  end,
  backLabelKey = 'panels.market.detailBack',
  tabs,
  wrap = true,
}: MarketDetailTopProps) {
  return (
    <div className={rightStyles.discoverDetailTop}>
      <button type="button" className={rightStyles.discoverCrumb} onClick={onBack}>
        <IconChevronDownOutlineRegular className={rightStyles.discoverCrumbIcon} aria-hidden="true" />
        <span>{t(backLabelKey)}</span>
      </button>
      <div className={`${rightStyles.discoverDetailHead} ${wrap ? rightStyles.marketDetailHead : ''}`.trim()}>
        <span className={styles.discoverArtwork} aria-hidden="true">
          {icon}
        </span>
        {children}
        {end}
      </div>
      {tabs}
    </div>
  );
}
