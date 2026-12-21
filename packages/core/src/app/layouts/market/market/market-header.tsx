import { Fragment, createElement as h, useMemo } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { StaleMark } from '@/shared/components/StaleMark';
import {
  Button,
  IconPlusOutlineRegular,
  SegmentedTabs,
} from '@deepseek-ai/dsh-client-ui-primitives';
import { MarketRefreshButton } from './market-check';
import { MarketTaskPill } from './market-task-pill';
import type { AddTaskStatus } from '../add/use-add-task';
import styles from '../MarketPage.module.css';

type SegmentedTabsProps<Value extends string> = Parameters<typeof SegmentedTabs<Value>>[0];

const SegmentedTabsSm = SegmentedTabs as unknown as <Value extends string>(
  props: SegmentedTabsProps<Value> & { readonly size?: 'sm' },
) => ReturnType<typeof SegmentedTabs>;

export type MarketTab = 'installed' | 'discover';

const ADD_STATUS_KEYS = {
  installing: 'panels.market.add.taskInstalling',
  settled: 'panels.market.add.taskSettled',
  failed: 'panels.market.add.taskFailed',
  cancelled: 'panels.market.add.taskCancelled',
} as const;

export interface MarketHeaderProps {
  readonly t: Translate;
  readonly idPrefix: string;
  readonly tab: MarketTab;
  readonly busy: boolean;
  readonly checking: boolean;
  readonly checkTimedOut: boolean;
  readonly readStale?: boolean | undefined;
  readonly checkProgress?: { readonly done: number; readonly total: number } | undefined;
  readonly onTab: (tab: MarketTab) => void;
  readonly onReload: () => void;
  readonly onAdd: () => void;
  readonly addLabel: string;
  readonly addStatus?: AddTaskStatus | undefined;
  readonly addDisabled: boolean;
}

export function MarketHeader({
  t,
  idPrefix,
  tab,
  busy,
  checking,
  checkTimedOut,
  readStale = false,
  checkProgress,
  onTab,
  onReload,
  onAdd,
  addLabel,
  addStatus,
  addDisabled,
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
  const taskStatus =
    addStatus === undefined
      ? undefined
      : addStatus === 'installing'
        ? t('panels.market.installing')
        : t(ADD_STATUS_KEYS[addStatus]);

  return (
    <>
      <header className={styles.marketPageHead}>
        <div>
          <h1 className={styles.marketPageTitle}>{t('panels.tab.market')}</h1>
          <p className={styles.marketPageIntro}>{t('panels.market.lead')}</p>
        </div>
        <div className={styles.marketPageTools}>
          {addStatus === undefined || taskStatus === undefined ? null : (
            <MarketTaskPill
              label={t('panels.market.add.taskEntryLabel', {
                label: addLabel,
                status: t(ADD_STATUS_KEYS[addStatus]),
              })}
              status={taskStatus}
              running={addStatus === 'installing'}
              onOpen={onAdd}
            />
          )}
          {tab !== 'installed' ? null : (
            <Fragment>
              {checkTimedOut ? (
                <span className={styles.marketPageProgress} role="status">
                  {t('panels.market.checkFailed')}
                </span>
              ) : readStale ? (
                <StaleMark label={t('panels.market.checkFailedShort')} disabled={busy || checking} onRetry={onReload} />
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
                disabled={addDisabled}
                aria-label={t('panels.market.add.open')}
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
