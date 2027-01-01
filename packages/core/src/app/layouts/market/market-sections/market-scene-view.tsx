import { Fragment, createElement as h } from 'react';
import type { MarketViewState } from './market-view-state';
import { MarketBody } from '../market-detail/market-body';
import { MarketChecking, MarketEmpty } from './MarketStates';
import { FailureCard } from '../failure/FailureCard';
import { marketRetryRunOf, marketSceneCardsOf } from '../failure/market-failure-seat';
import { MarketUnreadableBadge } from './market-unreadable-badge';
import { MarketDetailPage } from '../market-detail/market-detail-page';
import { SharedDetailPage } from '../market-detail/market-shared-detail';
import { UninstallConfirm } from '../market-detail/market-uninstall';

export function MarketSceneView({ state }: { readonly state: MarketViewState }) {
  const { t, list, display, checks, detail, actions } = state;
  const { display: displayState, failed, noticeCard, snapshotRetrying } = display;
  const { settled } = checks;
  const { detailRow, detailShared, confirming, confirmingRow, rowById } = detail;
  const { act, onConfirming, onRecheck, rechecking, onSnapshotRetry } = actions;
  const readFailure = displayState?.readFailure ?? null;
  const page = { t, detail, display, actions };
  let content: JSX.Element;
  if (detailShared !== undefined) {
    content = <SharedDetailPage key={detailShared.id} row={detailShared} {...page} />;
  } else if (detailRow !== undefined) {
    content = <MarketDetailPage key={detailRow.id} row={detailRow} {...page} />;
  } else if (!settled) {
    const cards = marketSceneCardsOf({
      t,
      display: displayState,
      failed,
      self: list.self,
      noticeCard,
      onSnapshotRetry,
      snapshotRetrying,
      rechecking,
    });
    if (cards.capability.kind === 'card') {
      content = (
        <FailureCard
          t={t}
          model={cards.capability.model}
          extras={cards.capability.model}
          onRecheck={marketRetryRunOf(cards.capability.retry, { onRecheck })}
          rechecking={cards.capability.rechecking}
        />
      );
    } else {
      content = <MarketChecking t={t} />;
    }
  } else if (list.nothing && readFailure === null) {
    content = (
      <>
        {h(MarketUnreadableBadge, { t, rows: list.unreadable })}
        <MarketEmpty t={t} {...(actions.onBuildModule === undefined ? {} : { onBuildModule: actions.onBuildModule })} />
      </>
    );
  } else {
    content = <MarketBody t={t} list={list} display={display} checks={checks} actions={actions} />;
  }
  return (
    <>
      {content}
      <UninstallConfirm
        t={t}
        confirming={confirming}
        row={confirmingRow}
        onClose={() => onConfirming(null)}
        act={act}
        rowById={rowById}
      />
    </>
  );
}
