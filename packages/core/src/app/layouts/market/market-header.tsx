import { Fragment, createElement as h, useMemo } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Button, IconPlusOutlineRegular, SegmentedTabs } from '@deepseek-ai/dsh-client-ui-primitives';
import { MarketRefreshButton } from './market-check';
import styles from './MarketPage.module.css';

type SegmentedTabsProps<Value extends string> = Parameters<typeof SegmentedTabs<Value>>[0];

const SegmentedTabsSm = SegmentedTabs as unknown as <Value extends string>(
  props: SegmentedTabsProps<Value> & { readonly size?: 'sm' },
) => ReturnType<typeof SegmentedTabs>;

export type MarketTab = 'installed' | 'discover';

export interface MarketHeaderProps {
  readonly t: Translate;
  readonly idPrefix: string;
  readonly tab: MarketTab;
  readonly busy: boolean;
  readonly checking: boolean;
  readonly checkTimedOut: boolean;
  readonly checkProgress?: { readonly done: number; readonly total: number } | undefined;
  readonly onTab: (tab: MarketTab) => void;
  readonly onReload: () => void;
  readonly onAdd: () => void;
}

export function MarketHeader({
  t,
  idPrefix,
  tab,
  busy,
  checking,
  checkTimedOut,
  checkProgress,
  onTab,
  onReload,
  onAdd,
}: MarketHeaderProps) {
  const tabItems = useMemo(
    () =>
      [
        {
          value: 'installed' as const,
          label: t('panels.market.tabInstalled'),
          id: `${idPrefix}-tab-installed`,
          panelId: `${idPrefix}-panel-installed`,
        },
        {
          value: 'discover' as const,
          label: t('panels.tab.discover'),
          id: `${idPrefix}-tab-discover`,
          panelId: `${idPrefix}-panel-discover`,
        },
      ] as const,
    [idPrefix, t],
  );

  return (
    <>
      <header className={styles.marketPageHead}>
        <div>
          <h1 className={styles.marketPageTitle}>{t('panels.tab.market')}</h1>
          <p className={styles.marketPageIntro}>{t('panels.market.lead')}</p>
        </div>
        <div className={styles.marketPageTools}>
          {tab !== 'installed' ? null : (
            <Fragment>
              {checkTimedOut ? (
                <span className={styles.marketPageProgress} role="status">
                  {t('panels.market.checkFailed')}
                </span>
              ) : null}
              {checking && checkProgress !== undefined && checkProgress.total > 0 ? (
                <span className={styles.marketPageProgress} aria-live="polite">
                  {t('panels.market.checkingCount', {
                    done: String(Math.min(checkProgress.done, checkProgress.total)),
                    total: String(checkProgress.total),
                  })}
                </span>
              ) : null}
              <MarketRefreshButton
                label={t('panels.market.checkAll')}
                checking={checking}
                disabled={busy}
                onCheck={onReload}
              />
              <Button
                variant="primary"
                size="sm"
                className={styles.marketAddButton}
                icon={<IconPlusOutlineRegular size={13} />}
                disabled={busy}
                onClick={onAdd}
              >
                {t('panels.market.add.open')}
              </Button>
            </Fragment>
          )}
        </div>
      </header>
      <div className={styles.marketTabs}>
        <SegmentedTabsSm
          size="sm"
          className={styles.marketTabList}
          items={tabItems}
          value={tab}
          onChange={onTab}
          label={t('panels.market.tabs')}
        />
      </div>
    </>
  );
}
