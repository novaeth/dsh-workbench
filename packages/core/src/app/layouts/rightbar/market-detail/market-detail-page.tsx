import { Fragment, createElement as h, useState } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import type { MarketFailure, MarketRow, MarketRowAction } from '../market-rows/market-row-types';
import type { Pending } from '../market-rows/market-pending-rows';
import type { DetailDependency } from './market-detail-deps';
import { targetIdOfRow } from '../market-rows/market-display';
import type { MarketDisplayState } from '../market-rows/market-display';
import { MarketDetail } from './market-detail';
import { UninstallConfirm } from './market-uninstall';
import { PackageRegistryDialog } from '../../market/registry/PackageRegistryDialog';
import { pushMarketToast } from '../market-state/market-action-runtime';
import { useInstalledInfo } from '../../market/market/use-installed-info';
import { runtimeProfileValue, useRuntimeStatuses } from '@/shared/hooks/runtime/use-runtime-capabilities';
import { runtimeText } from '@/shared/hooks/runtime/locale-text';
import { workbenchRuntimeFact } from '../market-rows/market-runtime-fact';
import type { DetailTab } from '../../market/detail/detail-tabs';

const CONFIRM_ACTIONS: readonly MarketRowAction[] = ['uninstall', 'remove-bundle', 'uninstall-plugin'];

export function MarketDetailPage({
  t,
  row,
  display,
  pending,
  failure,
  notice,
  boardBusy,
  confirming,
  confirmingRow,
  rowById,
  onBack,
  onConfirming,
  onDefault,
  onAct,
  onRecheck,
  rechecking,
  dependencies,
  depsUnknown,
}: {
  readonly t: Translate;
  readonly row: MarketRow;
  readonly display?: MarketDisplayState | undefined;
  readonly pending: Pending | null;
  readonly failure: MarketFailure | null;
  readonly notice: string | null;
  readonly boardBusy?: boolean | undefined;
  readonly confirming: string | null;
  readonly confirmingRow: MarketRow | undefined;
  readonly rowById: ReadonlyMap<string, MarketRow>;
  readonly onBack: () => void;
  readonly onConfirming: (id: string | null) => void;
  readonly onDefault: (id: string, next: boolean) => Promise<void>;
  readonly onAct: (
    id: string,
    action: MarketRowAction,
    options?: { readonly approvedBuilds?: readonly string[] | undefined },
  ) => Promise<void>;
  readonly onRecheck: () => void;
  readonly rechecking: boolean;
  readonly dependencies?: readonly DetailDependency[] | undefined;
  readonly depsUnknown?: boolean | undefined;
}) {
  const [tab, setTab] = useState<DetailTab>('overview');
  const [registryOpen, setRegistryOpen] = useState(false);
  const [saved, setSaved] = useState<
    { readonly rowId: string; readonly from: string | undefined; readonly registry: string | null } | null
  >(null);
  const savedRegistry =
    saved !== null && saved.rowId === row.id && saved.from === row.registry ? saved.registry : undefined;
  const displayRow = savedRegistry === undefined ? row : { ...row, registry: savedRegistry ?? undefined };
  const onEditRegistry =
    displayRow.registryManaged === true && displayRow.pkg !== undefined
      ? () => setRegistryOpen(true)
      : undefined;
  const retryAction = failure?.action;
  const retryBuilds = failure?.pendingBuilds;
  const onApproveBuilds =
    retryAction === undefined || retryBuilds === undefined
      ? undefined
      : (): void => void onAct(row.id, retryAction, { approvedBuilds: retryBuilds });
  const target = targetIdOfRow(row);
  const progress = display?.progress.get(target);
  const terminal = display?.terminal.get(target);
  const info = useInstalledInfo(row.pkg);
  const runtimes = useRuntimeStatuses();
  const runtime =
    row.workbench === true
      ? workbenchRuntimeFact(runtimes, runtimeProfileValue()?.label ?? '', runtimeText)
      : undefined;
  return (
    <>
      <MarketDetail
        t={t}
        row={displayRow}
        pending={pending}
        {...(progress === undefined ? {} : { progress })}
        {...(terminal === undefined ? {} : { terminal })}
        failure={failure}
        notice={notice}
        boardBusy={boardBusy}
        onBack={onBack}
        onRequest={(action) =>
          CONFIRM_ACTIONS.includes(action) ? onConfirming(row.id) : void onAct(row.id, action)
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
      <UninstallConfirm
        t={t}
        confirming={confirming}
        row={confirmingRow}
        onClose={() => onConfirming(null)}
        act={onAct}
        rowById={rowById}
      />
      {registryOpen && displayRow.pkg !== undefined && displayRow.pkg !== '' ? (
        <PackageRegistryDialog
          t={t}
          pkg={displayRow.pkg}
          current={displayRow.registry}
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
