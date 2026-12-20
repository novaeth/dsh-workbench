import { Fragment, createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import { FailureCard } from '../failure/FailureCard';
import { MarketEmpty } from '../market-sections/MarketStates';
import type { MarketFailure, MarketRow } from '../market-rows/market-row-types';
import type { FailureCardExtras, FailureCardModel } from '../failure/failure-card-text';
import type { MarketBodyExtras, MarketBodyProps } from './market-body-props';
import { marketFootVisible } from '../market-rows/market-view-text';
import { marketRowTitle, updatablePlugins } from '../market-rows/market-rows';
import { marketOrder, marketSections } from '../market-sections/market-sections';
import { MarketSection } from '../market-sections/market-section';
import { MarketUnreadableBadge } from '../market-sections/market-unreadable-badge';
import { problemCardOf } from '../failure/market-problem-card';
import { UpdateAllPlugins } from '../shell/UpdateAllPlugins';
import { marketSectionIcon } from '../market-sections/market-section-icon';
import { CONFIRM_ACTIONS } from '../market-state/market-actions';
import { targetIdOfRow, type MarketDisplayState } from '../market-rows/market-display';
import { failureForId } from '../failure/market-failure-pick';
import { PanelFoot } from '@/shared/components/PanelFoot';
import styles from '../../market/MarketPage.module.css';

const NO_ROWS: readonly MarketRow[] = [];

function failureSeat(
  t: Translate,
  model: FailureCardModel & FailureCardExtras,
  onRecheck: () => void,
  rechecking: boolean,
) {
  return (
    <div className={styles.marketFailureSeat}>
      <FailureCard t={t} model={model} extras={model} onRecheck={onRecheck} rechecking={rechecking} />
    </div>
  );
}

function marketBodyFacts(input: {
  readonly t: Translate;
  readonly display: MarketDisplayState | undefined;
  readonly shown: readonly MarketRow[];
  readonly installedList: readonly MarketRow[];
  readonly pluginList: readonly MarketRow[];
  readonly readFailure: string | null;
  readonly problems: MarketDisplayState['problems'] | null;
}) {
  const { t, display, readFailure, problems } = input;
  const pluginRows = display === undefined ? input.pluginList : display.pluginList;
  const shownInstalled = display === undefined ? input.installedList : display.installedList;
  const shownRows = display === undefined ? input.shown : display.marketRows;
  const foot =
    readFailure === null &&
    marketFootVisible(
      shownRows.filter((row) => row.plugin !== true),
      shownInstalled,
    );
  const sections =
    display === undefined
      ? marketSections(marketOrder([...input.shown, ...input.installedList], (row) => marketRowTitle(row, t)))
      : display.sections.map((section) => ({
          ...section,
          rows: marketOrder(section.rows, (row) => marketRowTitle(row, t)),
        }));
  const installedRows = sections.find((section) => section.id === 'installed')?.rows ?? NO_ROWS;
  const listProblem = problems?.list ?? null;
  const pluginsProblem = problems?.plugins ?? null;
  return {
    pluginRows,
    foot,
    installedRows,
    pendingSection: sections.find((section) => section.id === 'not-installed'),
    pluginSection: sections.find((section) => section.id === 'plugin'),
    listCard: listProblem === null ? undefined : problemCardOf(t, listProblem),
    pluginsCard: pluginsProblem === null ? undefined : problemCardOf(t, pluginsProblem),
  };
}

export function MarketBody({
  t,
  self,
  shown,
  display,
  pluginList,
  installedList,
  unreadable = [],
  pending,
  failed,
  notice,
  noticeAction,
  onNoticeAction,
  noticeCard,
  onSnapshotRetry,
  snapshotRetrying = false,
  act,
  onConfirming,
  setDefault,
  boardBusy,
  checks,
  workbenchCheck,
  onCheckWorkbench,
  onRecheck,
  rechecking,
  runtimePluginMarket,
  onOpenDetail,
  onBuildModule,
}: MarketBodyProps & MarketBodyExtras) {
  const failureOf = (id: string): MarketFailure | null => failureForId(display, failed, id);
  const readFailure = display?.readFailure ?? null;
  const { pluginRows, foot, installedRows, pendingSection, pluginSection, listCard, pluginsCard } =
    marketBodyFacts({ t, display, shown, installedList, pluginList, readFailure, problems: display?.problems ?? null });
  const selfFailure: MarketFailure | null =
    noticeCard === undefined || onSnapshotRetry === undefined || self === undefined
      ? null
      : { id: self.id, message: '', card: noticeCard, onRetry: onSnapshotRetry };
  const selfRowFailure =
    selfFailure !== null && self !== undefined && failureOf(self.id) === null ? selfFailure : null;
  const common = {
    t,
    snapshotLoading: display?.snapshotLoading === true,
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
      <MarketSection
        {...common}
        rows={self === undefined ? [] : [self]}
        failureOf={(id) => {
          const own = failureOf(id);
          if (own !== null) return own;
          return selfRowFailure !== null && id === selfRowFailure.id ? selfRowFailure : null;
        }}
        rechecking={selfRowFailure === null ? rechecking : snapshotRetrying}
        check={
          onCheckWorkbench === undefined
            ? undefined
            : {
                onCheck: onCheckWorkbench,
                checking: workbenchCheck?.checking === true,
                failed: workbenchCheck?.failed === true,
              }
        }
      />
      {self === undefined && noticeCard !== undefined && onSnapshotRetry !== undefined
        ? failureSeat(t, noticeCard, onSnapshotRetry, snapshotRetrying)
        : null}
      {self === undefined ? null : (
        <div className={styles.marketSelfDivider} aria-hidden="true" />
      )}
      {listCard === undefined ? null : failureSeat(t, listCard, onRecheck, rechecking)}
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
      {installedRows.length === 0 && readFailure === null && pendingSection === undefined ? (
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
          keepHead={pluginsCard !== undefined}
          headAction={
            <Fragment>
              {checks.plugins}
              {h(UpdateAllPlugins, { t, rows: updatablePlugins(pluginRows), act, pending })}
            </Fragment>
          }
        />
      )}
      {pluginsCard === undefined ? null : failureSeat(t, pluginsCard, onRecheck, rechecking)}

      {foot ? <PanelFoot size="md" text={t('panels.market.foot')} /> : null}
    </>
  );
}
