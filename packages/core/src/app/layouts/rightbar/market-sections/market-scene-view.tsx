import { Fragment, createElement as h } from 'react';
import type { MarketBodyProps, MarketSceneExtras } from '../market-detail/market-body-props';
import { MarketBody } from '../market-detail/market-body';
import { MarketChecking, MarketEmpty } from './MarketStates';
import { FailureCard } from '../failure/FailureCard';
import { marketApprovalOf, marketRetryRunOf, marketSceneCardsOf } from '../failure/market-failure-seat';
import { MarketUnreadableBadge } from './market-unreadable-badge';
import { MarketDetailPage } from '../market-detail/market-detail-page';
import { SharedDetailPage } from '../market-detail/market-shared-detail';
import { UninstallConfirm } from '../market-detail/market-uninstall';
import { failureForId } from '../failure/market-failure-pick';

export type MarketScene = MarketBodyProps & MarketSceneExtras;

export function MarketSceneView({ scene }: { readonly scene: MarketScene }) {
  const {
    t,
    display,
    unreadable = [],
    pending,
    failed,
    notice,
    act,
    onConfirming,
    setDefault,
    boardBusy,
    onRecheck,
    rechecking,
    detailRow,
    detailShared,
    detailDependencies,
    confirming,
    confirmingRow,
    rowById,
    settled,
    nothing,
    onBack,
    onBuildModule,
    self,
    noticeCard,
    onSnapshotRetry,
    snapshotRetrying,
  } = scene;
  const detailCommon = { t, display, pending, onBack, onRecheck, rechecking };
  const readFailure = display?.readFailure ?? null;
  const failureFor = (id: string): typeof failed => failureForId(display, failed, id);
  let content: JSX.Element;
  if (detailShared !== undefined) {
    const sharedFailure = failureFor(detailShared.id);
    content = (
      <SharedDetailPage
        key={detailShared.id}
        row={detailShared}
        {...detailCommon}
        failure={sharedFailure}
        onAct={(action) => void act(detailShared.id, action)}
        onApproveBuilds={() => {
          const approval = marketApprovalOf(sharedFailure);
          if (approval !== null) {
            void act(detailShared.id, approval.action, { approvedBuilds: approval.approvedBuilds });
          }
        }}
      />
    );
  } else if (detailRow !== undefined) {
    const moduleFailure = failureFor(detailRow.id);
    content = (
      <MarketDetailPage
        key={detailRow.id}
        row={detailRow}
        {...detailCommon}
        dependencies={detailDependencies}
        depsUnknown={display === undefined ? true : display.depsUnknownOf(detailRow.id)}
        failure={moduleFailure}
        notice={notice}
        boardBusy={boardBusy}
        onConfirming={onConfirming}
        onDefault={setDefault}
        onAct={act}
      />
    );
  } else if (!settled) {
    const cards = marketSceneCardsOf({
      t,
      display,
      failed,
      self,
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
  } else if (nothing && readFailure === null) {
    content = (
      <>
        {h(MarketUnreadableBadge, { t, rows: unreadable })}
        <MarketEmpty t={t} {...(onBuildModule === undefined ? {} : { onBuildModule })} />
      </>
    );
  } else {
    content = <MarketBody {...scene} />;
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
