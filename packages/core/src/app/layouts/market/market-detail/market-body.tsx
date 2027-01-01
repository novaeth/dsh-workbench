import { Fragment, createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import { FailureCard } from '../failure/FailureCard';
import { MarketEmpty } from '../market-sections/MarketStates';
import type { MarketFailure, MarketRow } from '../market-rows/market-row-types';
import type {
  MarketActionsView,
  MarketChecksView,
  MarketDisplayView,
  MarketListView,
} from '../market-sections/market-view-state';
import { marketRowTitle, updatablePlugins } from '../market-rows/market-rows';
import { marketOrder, marketSections } from '../market-sections/market-sections';
import { MarketSection } from '../market-sections/market-section';
import { MarketUnreadableBadge } from '../market-sections/market-unreadable-badge';
import { UpdateAllPlugins } from '../shared/UpdateAllPlugins';
import type { MarketDisplayState } from '../market-rows/market-display';
import { targetIdOfRow } from '../market-state/market-target';
import { failureForId } from '../failure/market-failure-pick';
import {
  marketRetryRunOf,
  marketSceneCardsOf,
  type MarketSceneCardSeat,
} from '../failure/market-failure-seat';
import rightStyles from '../market-rightbar.module.css';

const NO_ROWS: readonly MarketRow[] = [];

function failureSeat(
  t: Translate,
  card: MarketSceneCardSeat,
  onRecheck: () => void,
) {
  if (card.kind !== 'card') return null;
  return (
    <div className={rightStyles.marketFailureSeat}>
      <FailureCard
        t={t}
        model={card.model}
        extras={card.model}
        onRecheck={marketRetryRunOf(card.retry, { onRecheck })}
        rechecking={card.rechecking}
      />
    </div>
  );
}

function marketBodyFacts(input: {
  readonly t: Translate;
  readonly display: MarketDisplayState | undefined;
  readonly shown: readonly MarketRow[];
  readonly installedList: readonly MarketRow[];
  readonly pluginList: readonly MarketRow[];
}) {
  const { t, display } = input;
  const pluginRows = display === undefined ? input.pluginList : display.pluginList;
  const sections =
    display === undefined
      ? marketSections(marketOrder([...input.shown, ...input.installedList], (row) => marketRowTitle(row, t)))
      : display.sections.map((section) => ({
          ...section,
          rows: marketOrder(section.rows, (row) => marketRowTitle(row, t)),
        }));
  const installedRows = sections.find((section) => section.id === 'installed')?.rows ?? NO_ROWS;
  return {
    pluginRows,
    installedRows,
    pendingSection: sections.find((section) => section.id === 'not-installed'),
    pluginSection: sections.find((section) => section.id === 'plugin'),
  };
}

export function MarketBody({
  t,
  list,
  display,
  checks,
  actions,
}: {
  readonly t: Translate;
  readonly list: MarketListView;
  readonly display: MarketDisplayView;
  readonly checks: MarketChecksView;
  readonly actions: MarketActionsView;
}) {
  const { self, shown, pluginList, installedList, unreadable = [], runtimePluginMarket } = list;
  const {
    display: displayState,
    pending,
    failed,
    notice,
    noticeAction,
    noticeCard,
    snapshotRetrying = false,
  } = display;
  const { checks: checkNodes, workbenchCheck, onCheckWorkbench } = checks;
  const {
    act,
    onOpenDetail,
    onConfirming,
    setDefault,
    boardBusy,
    onRecheck,
    rechecking,
    onNoticeAction,
    onSnapshotRetry,
    onBuildModule,
  } = actions;
  const failureOf = (id: string): MarketFailure | null => failureForId(displayState, failed, id);
  const readFailure = displayState?.readFailure ?? null;
  const { pluginRows, installedRows, pendingSection, pluginSection } =
    marketBodyFacts({ t, display: displayState, shown, installedList, pluginList });
  const cards = marketSceneCardsOf({
    t,
    display: displayState,
    failed,
    self,
    noticeCard,
    onSnapshotRetry,
    snapshotRetrying,
    rechecking,
  });
  const common = {
    t,
    snapshotLoading: displayState?.snapshotLoading === true,
    progressOf: displayState === undefined ? undefined : (row: MarketRow) => displayState.progress.get(targetIdOfRow(row)),
    terminalOf: displayState === undefined ? undefined : (row: MarketRow) => displayState.terminal.get(targetIdOfRow(row)),
    onDefault: setDefault,
    boardBusy,
    pending,
    failureOf,
    act,
    onConfirming,
    onOpenDetail,
    onRecheck,
    rechecking,
  } as const;
  return (
    <>
      {cards.list.kind === 'none' && notice !== null ? (
        <div className={rightStyles.marketNote}>
          {notice}
          {noticeAction !== undefined && onNoticeAction !== undefined ? (
            <Button type="button" size="sm" variant="ghost" onClick={onNoticeAction}>
              {t('panels.market.retry')}
            </Button>
          ) : null}
        </div>
      ) : null}
      <MarketSection
        view={{
          ...common,
          failureOf: (id: string) => {
            const own = failureOf(id);
            if (own !== null) return own;
            return cards.selfFailure !== null && id === cards.selfFailure.id ? cards.selfFailure : null;
          },
          rechecking: cards.selfRechecking,
          check:
            onCheckWorkbench === undefined
              ? undefined
              : {
                  onCheck: onCheckWorkbench,
                  checking: workbenchCheck?.checking === true,
                  failed: workbenchCheck?.failed === true,
                },
        }}
        section={{ rows: self === undefined ? [] : [self] }}
      />
      {failureSeat(t, cards.selfCard, onRecheck)}
      {failureSeat(t, cards.list, onRecheck)}
      {readFailure !== null && installedRows.length === 0 ? null : (
        <MarketSection
          view={common}
          section={{
            titleKey: 'panels.market.sectionInstalled',
            rows: installedRows,
            keepHead: true,
            titleNote: h(MarketUnreadableBadge, { t, rows: unreadable }),
            headAction: checkNodes.modules,
          }}
        />
      )}
      {installedRows.length === 0 && readFailure === null && pendingSection === undefined ? (
        <div className={rightStyles.marketEmptyInline}>
          <MarketEmpty t={t} {...(onBuildModule === undefined ? {} : { onBuildModule })} />
        </div>
      ) : null}
      {pendingSection === undefined ? null : (
        <MarketSection
          view={common}
          section={{ titleKey: pendingSection.titleKey, rows: pendingSection.rows }}
        />
      )}
      {runtimePluginMarket === false ? null : (
        <MarketSection
          view={common}
          section={{
            titleKey: 'panels.market.sectionPlugins',
            rows: pluginSection?.rows ?? pluginRows,
            keepHead: cards.plugins.kind === 'card',
            headAction: (
              <Fragment>
                {checkNodes.plugins}
                {h(UpdateAllPlugins, { t, rows: updatablePlugins(pluginRows), act, pending })}
              </Fragment>
            ),
          }}
        />
      )}
      {failureSeat(t, cards.plugins, onRecheck)}
    </>
  );
}
