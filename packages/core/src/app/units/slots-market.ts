import type { DshClientContext, MainPanelId } from '@dsh-workbench/shared';
import { LOCALE_NS } from '@dsh-workbench/shared';
import type { ClientUnitRegistry } from '@/kernel/client/registry';
import type { UnitManifests } from '@/kernel/client/unit-manifests';
import type { WorkspaceSnapshotAdapter } from '@/shared/api/workspace-snapshot';
import { attemptEntry } from '@/shared/hooks/runtime/entry-report';
import { createMarketActionBoot } from '@/app/layouts/rightbar/market-state/market-action-runtime';
import { adoptRightbarWidth } from '@/app/layouts/rightbar/shell/rightbar-width';
import {
  createPanelColumnRuntime,
  type PanelColumnRuntime,
} from '@/app/layouts/rightbar/runtime/panel-column-runtime';
import { ColumnSwitch } from '@/app/layouts/rightbar/board/ColumnSwitch';
import { shellApprovalRenderer, WorkbenchApprovalDetail } from '@/app/layouts/approval-detail';
import { currentSessionIdOf, currentWorkspacePathOf } from '@/app/layouts/approval-workspace';
import { FlowProgress } from '@/app/layouts/flow/FlowProgress';
import { dockSessionId } from '@/app/layouts/flow/dock-session';
import { longTaskWorkspaceOpener } from '@/app/layouts/sidebar/workspace-state/long-task-workspace';
import {
  MARKET_PANEL_ID,
  MarketPanel,
  makeMarketEntryIcon,
  marketTitleResolver,
} from '@/app/layouts/market/panel';
import { startMarketAutoCheck } from '@/app/layouts/market/market/market-auto-check';
import { mountClientTeardown } from '@/app/layouts/client-teardown';
import { mountColumn, mountSeat, seatOf, type ClientSeatSpec } from './seat-table';

export interface MarketSeatsInput {
  readonly ctx: DshClientContext;
  readonly units: ClientUnitRegistry;
  readonly manifestReads: UnitManifests;
  readonly workspaceSnapshots: WorkspaceSnapshotAdapter;
  readonly buildModule: (prompt?: string) => void;
}

export interface MarketSeats {
  readonly panelColumn: PanelColumnRuntime;
  readonly marketAction: ReturnType<typeof createMarketActionBoot>;
}

function injectSeat(
  ctx: DshClientContext,
  spec: ClientSeatSpec,
  component: unknown,
  inject: (session: unknown) => Record<string, unknown>,
): void {
  mountSeat(ctx, spec, { inject }, component);
}

export function assembleMarketSeats(input: MarketSeatsInput): MarketSeats {
  const { ctx, units, manifestReads, workspaceSnapshots, buildModule } = input;
  attemptEntry('rightbar-width', () => adoptRightbarWidth());
  const rightbarSeat = seatOf('rightbar');
  const panelColumn = createPanelColumnRuntime({
    ctx,
    units,
    manifestReads,
    buildModule,
    reloadManifests: () => manifestReads.refresh(),
    openMarket: () => ctx.layout.selectPanel(MARKET_PANEL_ID as MainPanelId),
    openWorkspace: longTaskWorkspaceOpener(ctx, workspaceSnapshots),
    seat: rightbarSeat,
    mountColumn: (seat, inject, component) => mountColumn(ctx, seat, inject, component),
  });
  mountClientTeardown(ctx, panelColumn);
  attemptEntry('rightbar-column', () => panelColumn.start());

  const marketAction = createMarketActionBoot(ctx.locale.bind(LOCALE_NS));
  attemptEntry('market-panel', () => {
    const t = ctx.locale.bind(LOCALE_NS);
    const titleOf = marketTitleResolver(ctx);
    mountSeat(
      ctx,
      seatOf('sidebar.panellist', { id: MARKET_PANEL_ID }),
      {
        label: () => t('panels.tab.market'),
      },
      makeMarketEntryIcon(units, manifestReads, t, titleOf),
    );
    mountSeat(
      ctx,
      seatOf('main', { key: MARKET_PANEL_ID }),
      {
        inject: () => ({ units, manifestReads, titleOf, buildModule, add: marketAction.add }),
      },
      MarketPanel,
    );
  });
  attemptEntry('market-auto-check', () => {
    ctx.effect(() => startMarketAutoCheck(), 'dsh-workbench: market auto check');
  });
  attemptEntry('market-action-runtime', () => {
    ctx.effect(() => marketAction.start(), 'dsh-workbench: market action runtime');
  });

  const approvalSeat = seatOf('conversation.approval.detail');
  const inputDockSeat = seatOf('conversation.input.dock');
  const headerCornerSeat = seatOf('conversation.session.header.corner');
  const approvalDetailInject = () => ({
    t: ctx.locale.bind(LOCALE_NS),
    units: units.all(),
    renderShell: shellApprovalRenderer(
      () => manifestReads.snapshot().manifests,
      () => currentWorkspacePathOf(ctx, workspaceSnapshots),
      () => currentSessionIdOf(ctx, workspaceSnapshots),
    ),
  });
  const inputDockInject = (session: unknown) => ({
    t: ctx.locale.bind(LOCALE_NS),
    flowSessionId: dockSessionId(session),
  });
  const headerCornerInject = () => ({
    selectColumn: panelColumn.selectColumn,
    dshColumn: panelColumn.dshColumn,
    useRightbar: panelColumn.controller.useRightbar,
  });
  injectSeat(ctx, approvalSeat, WorkbenchApprovalDetail, approvalDetailInject);
  injectSeat(ctx, inputDockSeat, FlowProgress, inputDockInject);
  injectSeat(ctx, headerCornerSeat, ColumnSwitch, headerCornerInject);

  return { panelColumn, marketAction };
}
