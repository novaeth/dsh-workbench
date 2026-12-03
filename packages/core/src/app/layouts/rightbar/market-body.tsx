import { Fragment, createElement as h } from 'react';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import { FailureCard } from './FailureCard';
import { MarketEmpty } from './MarketStates';
import type { MarketFailure, MarketRow } from './market-row-types';
import type { MarketBodyExtras, MarketBodyProps } from './market-body-props';
import { marketFootVisible } from './market-view-text';
import { marketRowTitle, updatablePlugins } from './market-rows';
import { marketOrder, marketSections } from './market-sections';
import { MarketSection } from './market-section';
import { MarketUnreadableBadge } from './market-unreadable-badge';
import { listReadCardOf } from './market-problem-card';
import { UpdateAllPlugins } from './UpdateAllPlugins';
import { marketSectionIcon } from './market-section-icon';
import { CONFIRM_ACTIONS } from './market-actions';
import { targetIdOfRow } from './market-display';
import { PanelFoot } from '@/shared/components/PanelFoot';
import styles from '../market/MarketPage.module.css';

const NO_ROWS: readonly MarketRow[] = [];

export function MarketBody({
  t,
  self,
  shown,
  display,
  pluginList,
  installedList,
  unreadable = [],
  readStale = false,
  pending,
  failed,
  notice,
  noticeAction,
  onNoticeAction,
  readFailure = null,
  act,
  onConfirming,
  setDefault,
  boardBusy,
  checks,
  onRecheck,
  rechecking,
  runtimePluginMarket,
  onOpenDetail,
  onBuildModule,
}: MarketBodyProps & MarketBodyExtras) {
  const failureOf = (id: string): MarketFailure | null =>
    display?.failures.find((failure) => failure.id === id) ?? (failed?.id === id ? failed : null);
  const pluginRows = display === undefined ? pluginList : display.pluginList;
  const shownInstalled = display === undefined ? installedList : display.installedList;
  const shownRows = display === undefined ? shown : display.marketRows;
  const foot =
    readFailure === null &&
    marketFootVisible(
      shownRows.filter((row) => row.plugin !== true),
      shownInstalled,
    );
  const sections =
    display === undefined
      ? marketSections(marketOrder([...shown, ...installedList], (row) => marketRowTitle(row, t)))
      : display.sections.map((section) => ({
          ...section,
          rows: marketOrder(section.rows, (row) => marketRowTitle(row, t)),
        }));
  const inProgressSection = sections.find((section) => section.id === 'in-progress');
  const installed = sections.find((section) => section.id === 'installed');
  const installedRows = installed?.rows ?? NO_ROWS;
  const pendingSection = sections.find((section) => section.id === 'not-installed');
  const pluginSection = sections.find((section) => section.id === 'plugin');
  const readFailureText =
    readFailure === null
      ? null
      : t(readFailure === 'timeout' ? 'panels.market.terminalTimeout' : 'panels.market.terminalUnknown');
  const listCard = readFailureText === null ? undefined : listReadCardOf(t, readFailureText);
  const common = {
    t,
    progressOf: display === undefined ? undefined : (row: MarketRow) => display.progress.get(targetIdOfRow(row)),
    terminalOf: display === undefined ? undefined : (row: MarketRow) => display.terminal.get(targetIdOfRow(row)),
    onDefault: setDefault,
    boardBusy,
    pending,
    failureOf,
    act,
    confirmActions: CONFIRM_ACTIONS,
    onConfirming,
    onOpenDetail,
    onRecheck,
    rechecking,
  } as const;
  return (
    <>
      {listCard === undefined && notice !== null ? (
        <div className={styles.marketNote}>
          {notice}
          {noticeAction !== undefined && onNoticeAction !== undefined ? (
            <Button type="button" size="sm" variant="ghost" onClick={onNoticeAction}>
              {t('panels.market.retry')}
            </Button>
          ) : null}
        </div>
      ) : null}
      {readStale ? <div className={styles.marketNote}>{t('panels.staleNote')}</div> : null}
      <MarketSection {...common} rows={self === undefined ? [] : [self]} />
      {self === undefined ? null : (
        <div className={styles.marketSelfDivider} aria-hidden="true" />
      )}
      {inProgressSection === undefined ? null : (
        <MarketSection
          {...common}
          titleKey="panels.market.inProgress"
          icon={marketSectionIcon('in-progress')}
          rows={inProgressSection.rows}
          keepHead
        />
      )}
      {listCard === undefined ? null : (
        <div className={styles.marketFailureSeat}>
          <FailureCard t={t} model={listCard} extras={listCard} onRecheck={onRecheck} rechecking={rechecking} />
        </div>
      )}
      {readFailure !== null && installedRows.length === 0 ? null : (
        <MarketSection
          {...common}
          titleKey="panels.market.sectionInstalled"
          icon={marketSectionIcon('installed')}
          rows={installedRows}
          keepHead
          titleNote={h(MarketUnreadableBadge, { t, rows: unreadable })}
          headAction={checks.modules}
        />
      )}
      {installedRows.length === 0 &&
      inProgressSection === undefined &&
      readFailure === null &&
      pendingSection === undefined ? (
        <div className={styles.marketEmptyInline}>
          <MarketEmpty t={t} {...(onBuildModule === undefined ? {} : { onBuildModule })} />
        </div>
      ) : null}
      {pendingSection === undefined ? null : (
        <MarketSection
          {...common}
          titleKey={pendingSection.titleKey}
          icon={marketSectionIcon('pending')}
          rows={pendingSection.rows}
        />
      )}
      {runtimePluginMarket === false ? null : (
        <MarketSection
          {...common}
          titleKey="panels.market.sectionPlugins"
          icon={marketSectionIcon('plugins')}
          rows={pluginSection?.rows ?? pluginRows}
          headAction={
            <Fragment>
              {checks.plugins}
              {h(UpdateAllPlugins, { t, rows: updatablePlugins(pluginRows), act })}
            </Fragment>
          }
        />
      )}

      {foot ? <PanelFoot size="md" text={t('panels.market.foot')} /> : null}
    </>
  );
}

