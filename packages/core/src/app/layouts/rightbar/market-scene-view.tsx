import { Fragment, createElement as h } from 'react';
import type { MarketBodyProps, MarketSceneExtras } from './market-body-props';
import { MarketBody } from './market-body';
import { MarketChecking, MarketEmpty } from './MarketStates';
import { FailureCard } from './FailureCard';
import { capabilityReadCardOf } from './market-problem-card';
import { MarketUnreadableBadge } from './market-unreadable-badge';
import { MarketDetailPage } from './market-detail-page';
import { SharedDetailPage } from './market-shared-detail';
import { UninstallConfirm } from './market-uninstall';
import { failureForId } from './market-failure-pick';

export function MarketSceneView(props: MarketBodyProps & MarketSceneExtras) {
  const {
    t,
    display,
    unreadable = [],
    pending,
    failed,
    notice,
    readFailure = null,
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
    detailDepsUnknown,
    capabilityFailed,
    capabilityDetail,
    onBack,
    onBuildModule,
  } = props;
  const detailCommon = { t, display, pending, onBack, onRecheck, rechecking };
  const failureFor = (id: string): typeof failed => failureForId(display, failed, id);
  if (detailShared !== undefined) {
    const sharedFailure = failureFor(detailShared.id);
    return (
      <SharedDetailPage
        key={detailShared.id}
        row={detailShared}
        {...detailCommon}
        failure={sharedFailure}
        onAct={(action) => void act(detailShared.id, action)}
        onApproveBuilds={() => {
          if (sharedFailure?.pendingBuilds !== undefined && sharedFailure.action !== undefined) {
            void act(detailShared.id, sharedFailure.action, { approvedBuilds: sharedFailure.pendingBuilds });
          }
        }}
      />
    );
  }
  if (detailRow !== undefined) {
    const moduleFailure = failureFor(detailRow.id);
    return (
      <MarketDetailPage
        key={detailRow.id}
        row={detailRow}
        {...detailCommon}
        dependencies={detailDependencies}
        depsUnknown={detailDepsUnknown}
        failure={moduleFailure}
        notice={notice}
        boardBusy={boardBusy}
        confirming={confirming}
        confirmingRow={confirmingRow}
        rowById={rowById}
        onConfirming={onConfirming}
        onDefault={setDefault}
        onAct={act}
      />
    );
  }
  if (!settled) {
    if (capabilityFailed === true) {
      const card = capabilityReadCardOf(t, capabilityDetail);
      return (
        <FailureCard
          t={t}
          model={card}
          extras={card}
          onRecheck={onRecheck}
          rechecking={rechecking}
        />
      );
    }
    return <MarketChecking t={t} />;
  }
  if (nothing && readFailure === null) {
    return (
      <>
        {h(MarketUnreadableBadge, { t, rows: unreadable })}
        <MarketEmpty t={t} {...(onBuildModule === undefined ? {} : { onBuildModule })} />
      </>
    );
  }
  return (
    <>
      <MarketBody {...props} readFailure={readFailure ?? null} />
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
