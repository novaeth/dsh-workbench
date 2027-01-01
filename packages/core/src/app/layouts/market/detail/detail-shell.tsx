import { createElement as h, useState } from 'react';
import type { ReactNode, Translate } from '@dsh-workbench/shared';
import { MarketDetailTop } from '../../rightbar/market-detail/market-detail-top';
import { DiscoverDocPanel } from '../discover/discover-doc';
import { DetailTabs, detailTabItems, type DetailTab } from './detail-tabs';
import styles from '../market-shared.module.css';

export type DetailShellVariant = 'installed' | 'shared' | 'discover';

interface DetailTabLabelKeys {
  readonly label: string;
  readonly overview: string;
  readonly readme: string;
  readonly changelog: string;
}

const PREFIX_OF: Record<DetailShellVariant, string> = {
  installed: 'installed-detail',
  shared: 'shared-detail',
  discover: 'market-detail',
};

const TAB_KEYS: Record<DetailShellVariant, DetailTabLabelKeys> = {
  installed: {
    label: 'panels.market.detailTabs',
    overview: 'panels.market.detailTabOverview',
    readme: 'panels.market.detailTabReadme',
    changelog: 'panels.market.detailTabChangelog',
  },
  shared: {
    label: 'panels.market.detailSharedTabs',
    overview: 'panels.market.detailTabOverview',
    readme: 'panels.market.detailTabReadme',
    changelog: 'panels.market.detailTabChangelog',
  },
  discover: {
    label: 'panels.discover.detailTabs',
    overview: 'panels.discover.tabOverview',
    readme: 'panels.discover.tabReadme',
    changelog: 'panels.discover.tabChangelog',
  },
};

export interface DetailShellProps {
  readonly rowId: string;
  readonly t: Translate;
  readonly onBack: () => void;
  readonly backLabelKey?: string | undefined;
  readonly icon: ReactNode;
  readonly end?: ReactNode;
  readonly tab?: DetailTab | undefined;
  readonly onTab?: ((tab: DetailTab) => void) | undefined;
  readonly variant: DetailShellVariant;
  readonly title: ReactNode;
  readonly name?: string | undefined;
  readonly pkg: string | undefined;
  readonly version: string | undefined;
  readonly overview: ReactNode;
}

export function detailIdPrefixOf(prefix: string, id: string): string {
  return `${prefix}-${id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}

export function useDetailTab(): readonly [DetailTab, (tab: DetailTab) => void] {
  const [tab, setTab] = useState<DetailTab>('overview');
  return [tab, setTab];
}

export function DetailShell({
  rowId,
  t,
  onBack,
  backLabelKey,
  icon,
  end,
  tab,
  onTab,
  variant,
  title,
  name,
  pkg,
  version,
  overview,
}: DetailShellProps): JSX.Element {
  const activeTab = tab ?? 'overview';
  const idPrefix = detailIdPrefixOf(PREFIX_OF[variant], rowId);
  const tabKeys = TAB_KEYS[variant];
  const items = detailTabItems(idPrefix, {
    overview: t(tabKeys.overview),
    readme: t(tabKeys.readme),
    changelog: t(tabKeys.changelog),
  });
  return (
    <div className={styles.discoverDetail} data-market-detail={rowId}>
      <MarketDetailTop
        t={t}
        onBack={onBack}
        {...(backLabelKey === undefined ? {} : { backLabelKey })}
        icon={icon}
        {...(end === undefined ? {} : { end: <div className={styles.marketDetailEnd}>{end}</div> })}
        tabs={
          <DetailTabs
            items={items}
            value={activeTab}
            onChange={(next) => onTab?.(next)}
            label={t(tabKeys.label)}
          />
        }
      >
        <div className={styles.discoverMain}>
          {title}
          {name === undefined ? null : (
            <p className={styles.marketDetailName}>
              <code>{name}</code>
            </p>
          )}
        </div>
      </MarketDetailTop>
      {activeTab === 'overview' ? (
        <div
          className={styles.discoverDetailPanel}
          id={`${idPrefix}-panel-overview`}
          role="tabpanel"
          aria-labelledby={`${idPrefix}-tab-overview`}
        >
          {overview}
        </div>
      ) : (
        <div
          className={styles.discoverDetailPanel}
          id={`${idPrefix}-panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`${idPrefix}-tab-${activeTab}`}
        >
          {pkg === undefined || version === undefined ? (
            <p className={styles.discoverDocNotice}>
              {t('panels.discover.docMissing', {
                kind: t(activeTab === 'readme' ? 'panels.discover.docReadme' : 'panels.discover.docChangelog'),
              })}
            </p>
          ) : (
            <DiscoverDocPanel key={`${pkg}:${version}:${activeTab}`} t={t} name={pkg} version={version} kind={activeTab} />
          )}
        </div>
      )}
    </div>
  );
}
