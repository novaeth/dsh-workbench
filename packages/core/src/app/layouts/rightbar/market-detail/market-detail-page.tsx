import { Fragment, createElement as h, useState } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import type { MarketRow } from '../market-rows/market-row-types';
import { targetIdOfRow } from '../market-state/market-target';
import { actionSpecOf } from '../market-state/market-action-spec';
import { MarketDetail } from './market-detail';
import { PackageRegistryDialog } from '../../market/registry/PackageRegistryDialog';
import { pushMarketToast } from '../market-state/market-action-runtime';
import { marketApprovalOf } from '../failure/market-failure-seat';
import { failureForId } from '../failure/market-failure-pick';
import { useInstalledInfo } from '../../market/market/use-installed-info';
import { runtimeProfileValue, useRuntimeStatuses } from '@/shared/hooks/runtime/use-runtime-capabilities';
import { runtimeText } from '@/shared/hooks/runtime/locale-text';
import { workbenchRuntimeFact } from './market-detail-facts';
import type { DetailTab } from '../../market/detail/detail-tabs';
import type {
  MarketActionsView,
  MarketDetailView,
  MarketDisplayView,
} from '../market-sections/market-view-state';

export function MarketDetailPage({
  t,
  row,
  detail,
  display,
  actions,
}: {
  readonly t: Translate;
  readonly row: MarketRow;
  readonly detail: MarketDetailView;
  readonly display: MarketDisplayView;
  readonly actions: MarketActionsView;
}) {
  const { display: displayState, pending, failed, notice } = display;
  const { detailDependencies: dependencies, onBack } = detail;
  const { act: onAct, onConfirming, setDefault: onDefault, boardBusy, onRecheck, rechecking } = actions;
  const failure = failureForId(displayState, failed, row.id);
  const depsUnknown = displayState === undefined ? true : displayState.depsUnknownOf(row.id);
  const [tab, setTab] = useState<DetailTab>('overview');
  const [registryOpen, setRegistryOpen] = useState(false);
  const [saved, setSaved] = useState<
    { readonly rowId: string; readonly from: string | undefined; readonly registry: string | null } | null
  >(null);
  const savedRegistry =
    saved !== null && saved.rowId === row.id && saved.from === row.registry ? saved.registry : undefined;
  const onEditRegistry =
    row.registryManaged === true && row.pkg !== undefined
      ? () => setRegistryOpen(true)
      : undefined;
  const approval = marketApprovalOf(failure);
  const onApproveBuilds =
    approval === null
      ? undefined
      : (): void => void onAct(row.id, approval.action, { approvedBuilds: approval.approvedBuilds });
  const target = targetIdOfRow(row);
  const progress = displayState?.progress.get(target);
  const terminal = displayState?.terminal.get(target);
  const info = useInstalledInfo(row.pkg);
  const runtimes = useRuntimeStatuses();
  const runtime =
    row.kind === 'workbench'
      ? workbenchRuntimeFact(runtimes, runtimeProfileValue()?.label ?? '', runtimeText)
      : undefined;
  return (
    <>
      <MarketDetail
        t={t}
        row={row}
        registryOverride={savedRegistry}
        pending={pending}
        {...(progress === undefined ? {} : { progress })}
        {...(terminal === undefined ? {} : { terminal })}
        failure={failure}
        notice={notice}
        boardBusy={boardBusy}
        onBack={onBack}
        onRequest={(action) =>
          actionSpecOf(action).confirm.kind === 'page' ? onConfirming(row.id) : void onAct(row.id, action)
        }
        onDefault={(next) => void onDefault(row.id, next)}
        onApproveBuilds={onApproveBuilds}
        onRecheck={onRecheck}
        rechecking={rechecking}
        tab={tab}
        onTab={setTab}
        info={info}
        dependencies={dependencies}
        {...(depsUnknown === undefined ? {} : { depsUnknown })}
        runtime={runtime}
        {...(onEditRegistry === undefined ? {} : { onEditRegistry })}
      />
      {registryOpen && row.pkg !== undefined && row.pkg !== '' ? (
        <PackageRegistryDialog
          t={t}
          pkg={row.pkg}
          current={savedRegistry === undefined ? row.registry : savedRegistry ?? undefined}
          onClose={() => setRegistryOpen(false)}
          onSaved={(registry) => {
            setRegistryOpen(false);
            setSaved({ rowId: row.id, from: row.registry, registry });
            pushMarketToast(t('panels.market.registrySaved'));
          }}
        />
      ) : null}
    </>
  );
}
