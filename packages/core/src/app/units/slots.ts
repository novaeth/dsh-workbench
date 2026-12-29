import { createElement } from 'react';
import type {
  DshClientContext,
  MainPanelId,
  MessagesContribution,
  SessionId,
  SessionTarget,
  UnitClientApi,
  UnitClientFace,
  WorkspaceId,
} from '@dsh-workbench/shared';
import {
  LOCALE_NS,
  SIDEBAR_CHILD_SLOTS,
  UNITS_SERVICE,
  dictionaries,
  mergeMessagesSkipping,
} from '@dsh-workbench/shared';
import { createClientUnitRegistry } from '@/kernel/client/registry';
import { currentSessionId, type SessionSearch } from '@/modules/sessions';
import { SchemaCard } from '@/shared/components/SchemaCard';
import { boundaryOf } from '@/shared/components/EntryBoundary';
import { clientSurface } from '@/shared/api/platform/client';
import { createWorkspaceSnapshotAdapter } from '@/shared/api/workspace-snapshot';
import { installContextChips } from '@/shared/api/context-chips';
import { WORKSHOP_PAST_TITLES, WORKSHOP_TITLE, diyDraftOptions } from '@/shared/api/diy';
import { findWorkshop } from '@/shared/api/workshop-state';
import { openDataReadGate } from '@/shared/hooks/data/data-read-gate';
import { setRuntimeTextResolver } from '@/shared/hooks/runtime/locale-text';
import { setWriteSessionSource } from '@/shared/hooks/runtime/write-session';
import { attemptEntry, guardedEffect, reportEntryFailure } from '@/shared/hooks/runtime/entry-report';
import { assembleClientUnits } from '@/app/units';
import { createUnitManifestsReader } from '@/app/units/manifests';
import { unitTitlesOf } from '@/app/units/unit-titles';
import { createSidebarEditionBoot } from '@/app/layouts/sidebar/sidebar-edition-boot';
import { Sidebar } from '@/app/layouts/sidebar/Sidebar';
import { readPanels, sessionMenuSeat, shortcutSeat, workspaceMenuSeat } from '@/app/layouts/sidebar/sidebar-inject';
import { PanelIcon } from '@/app/layouts/sidebar/panel/PanelIcon';
import { PanelTrailing } from '@/app/layouts/sidebar/panel/PanelTrailing';
import { LongTaskDot } from '@/app/layouts/sidebar/footer/LongTaskDot';
import { LongTaskHover } from '@/app/layouts/sidebar/footer/LongTaskHover';
import { LongTaskFooterAction } from '@/app/layouts/sidebar/footer/LongTaskFooterAction';
import { DebugFooterAction } from '@/app/layouts/sidebar/footer/DebugFooterAction';
import {
  DEBUG_FOOTER_ID,
  LONG_TASK_FOOTER_ID,
} from '@/app/layouts/sidebar/footer/footer-actions';
import { installWorkshopPreset } from '@/app/layouts/sidebar/workshop-preset';
import { longTaskWorkspaceOpener } from '@/app/layouts/sidebar/workspace-state/long-task-workspace';
import { WorkbenchSettingsIcon } from '@/app/layouts/workbench-settings/rows/WorkbenchSettingsIcon';
import { WorkbenchSettingsSection } from '@/app/layouts/workbench-settings/rows/WorkbenchSettingsSection';
import { LeadingControls } from '@/app/layouts/shell/LeadingControls';
import {
  MARKET_PANEL_ID,
  MarketPanel,
  makeMarketEntryIcon,
  marketTitleResolver,
} from '@/app/layouts/market/panel';
import { startMarketAutoCheck } from '@/app/layouts/market/market/market-auto-check';
import { startMarketActionRuntime } from '@/app/layouts/rightbar/market-state/market-action-runtime';
import { adoptRightbarWidth } from '@/app/layouts/rightbar/shell/rightbar-width';
import { createPanelColumnRuntime } from '@/app/layouts/rightbar/runtime/panel-column-runtime';
import { ColumnSwitch } from '@/app/layouts/rightbar/board/ColumnSwitch';
import { shellApprovalRenderer, WorkbenchApprovalDetail } from '@/app/layouts/approval-detail';
import { currentSessionIdOf, currentWorkspacePathOf } from '@/app/layouts/approval-workspace';
import { FlowProgress } from '@/app/layouts/flow/FlowProgress';
import { dockSessionId } from '@/app/layouts/flow/dock-session';
import { mountClientTeardown } from '@/app/layouts/client-teardown';
import { createBootGate, type BootGate } from '@/app/layouts/env-gate/boot-gate';
import { releaseGate } from '@/app/layouts/env-gate/gate-release';
import {
  injectSlot,
  registerFactory,
  registerSeat,
  seatOf,
  type ClientSeatSpec,
  type ClientSlotName,
} from './seat-table';

export { CLIENT_SEATS, type ClientSeatSpec, type ClientSlotName } from './seat-table';

const AGENT_PRESET_LOCALE_NS = 'settings.agentPreset';

function messagesOf(units: readonly UnitClientFace[]): MessagesContribution[] {
  return units.map((face) => ({
    unit: face.unit,
    ...(face.messages === undefined ? {} : { messages: face.messages }),
  }));
}

export function assembleClientSlots(ctx: DshClientContext): void {
  attemptEntry('locale', () => {
    setRuntimeTextResolver((text) => ctx.locale.resolveText?.({ zh: text.zh, en: text.en }) ?? text.zh);
  });
  const manifestReads = createUnitManifestsReader();
  const units = createClientUnitRegistry({
    manifests: manifestReads,
    onUnknownUnit: () => manifestReads.refresh(),
    viewOf: (view, manifest) => (props) =>
      createElement(SchemaCard, { ...props, unit: manifest.id, view }),
  });
  attemptEntry('units', () => {
    ctx.provide(UNITS_SERVICE, {
      registerUnit: (face: UnitClientFace) => units.register(face),
      manifests: () => units.manifests(),
    } satisfies UnitClientApi);
    assembleClientUnits(units);
  });
  attemptEntry('units-manifests', () => manifestReads.refresh());
  const sessionNow = (): string | undefined => {
    const sessions = ctx.get('sessions');
    const snapshot = sessions?.list.getSnapshot();
    return snapshot === undefined ? undefined : currentSessionId(snapshot, false);
  };
  const workspaceSnapshots = createWorkspaceSnapshotAdapter({
    workspaces: ctx.workspaces.list,
    environments: ctx.workspaces.environments,
  });
  ctx.effect(() => {
    const dispose = ctx.slots.provideRoot({
      hooks: {
        environments: workspaceSnapshots.environments,
        workbenchWorkspaces: workspaceSnapshots.workspaces,
      },
    });
    return () => {
      dispose();
      workspaceSnapshots.dispose();
    };
  }, 'dsh-workbench: environments hook');
  setWriteSessionSource(sessionNow);
  attemptEntry('context-chips', () => installContextChips(ctx, { currentSessionId: sessionNow }));
  ctx.effect(() => guardedEffect('dictionaries', () => {
    let disposeDictionary: (() => void) | undefined;
    const publish = (): void => {
      disposeDictionary?.();
      const { dictionaries: merged, problems } = mergeMessagesSkipping(dictionaries, [
        unitTitlesOf(units.manifests()),
        ...messagesOf(units.all()),
      ]);
      for (const problem of problems) {
        console.warn(`[dsh-workbench] 模块 ${problem.unit} 的文案未合并（只有它少了这几句）：${problem.reason}`);
      }
      disposeDictionary = ctx.locale.register(LOCALE_NS, merged);
    };
    publish();
    const unsubscribe = units.subscribe(publish);
    return () => {
      unsubscribe();
      disposeDictionary?.();
    };
  }), 'dsh-workbench: dictionaries');

  const workshopOf = () =>
    findWorkshop(
      workspaceSnapshots.workspaces.getSnapshot().items,
      workspaceSnapshots.environments.getSnapshot(),
    );

  const startSessionIn = (workspaceId: string | undefined, prompt?: string): void => {
    const workshop = workshopOf();
    const options =
      workspaceId === undefined
        ? undefined
        : diyDraftOptions(
            workspaceId,
            workshop?.state === 'ready' ? workshop.workspace.workspaceId : undefined,
            prompt,
          );
    if (workspaceId === undefined) ctx.uiWorkspace.startSession(undefined);
    else if (options === undefined) ctx.uiWorkspace.startSession(workspaceId as WorkspaceId);
    else ctx.uiWorkspace.startSession(workspaceId as WorkspaceId, options);
  };

  const buildModule = (prompt?: string): void => {
    const workshop = workshopOf();
    if (workshop === null) {
      console.warn('[dsh-workbench] 工坊还没登记成工作区 —— 重启一次工作台');
      return;
    }
    if (workshop.state !== 'ready') {
      ctx.get('contextMenus')?.notify(ctx.locale.bind(LOCALE_NS)('project.workshop.notMain'), false);
      return;
    }
    startSessionIn(workshop.workspace.workspaceId, prompt);
  };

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
    seat: { name: rightbarSeat.slot, priority: rightbarSeat.priority ?? 0 },
  });
  mountClientTeardown(ctx, panelColumn);
  attemptEntry('rightbar-column', () => panelColumn.start());

  let ownSidebarRegistered = false;

  const searchSessions: SessionSearch = (request, signal) => {
    const sessions = ctx.get('sessions');
    if (sessions === undefined) throw new Error('sessions service unavailable');
    return sessions.searchStream(
      {
        query: request.query,
        ...(request.archived === undefined ? {} : { archived: request.archived }),
        ...(request.expanded === undefined ? {} : { expanded: request.expanded }),
        ...(request.seen === undefined ? {} : { seen: request.seen as readonly SessionId[] }),
        ...(request.continuation === undefined ? {} : { continuation: request.continuation }),
      },
      signal,
    );
  };

  const registerOwnSidebar = (): void => {
    if (ownSidebarRegistered) return;
    ownSidebarRegistered = true;
    const sessionMenu = sessionMenuSeat(ctx);
    const workspaceMenu = workspaceMenuSeat(ctx, workspaceSnapshots);
    const shortcuts = shortcutSeat(ctx);
    const sidebarSeat = seatOf('sidebar');
    const iconSeat = seatOf('sidebar.panel.icon');
    const trailingSeat = seatOf('sidebar.panel.trailing');
    injectSlot(ctx, sidebarSeat.slot, function* () {
      yield registerFactory(
        ctx,
        {
          name: iconSeat.slot,
          scope: 'root',
          children: { 'sidebar.panellist': { kind: 'list', scope: 'root' } },
        },
        boundaryOf(iconSeat.slot, PanelIcon),
      );
      yield registerFactory(
        ctx,
        {
          name: trailingSeat.slot,
          scope: 'root',
          inline: true,
          children: { 'sidebar.panellist.trailing': { kind: 'list', scope: 'root', inline: true } },
        },
        boundaryOf(trailingSeat.slot, PanelTrailing),
      );
      yield registerSeat(
        ctx,
        sidebarSeat,
        {
          children: SIDEBAR_CHILD_SLOTS,
          inject: () => ({
            ...sessionMenu,
            ...workspaceMenu,
            hooks: { ...sessionMenu.hooks, ...workspaceMenu.hooks, ...shortcuts.hooks },
            listPanels: () => readPanels(ctx),
            hasPanelActions: () => ctx.slots.entriesOfSlot('sidebar.panellist.actions').length > 0,
            subscribePanels: (callback: () => void) => {
              const offPanels = ctx.slots.subscribe('sidebar.panellist', callback);
              const offActions = ctx.slots.subscribe('sidebar.panellist.actions', callback);
              return () => {
                offPanels();
                offActions();
              };
            },
            openWorkspace: (workspaceId: string) => {
              void ctx.uiWorkspace.openWorkspace(workspaceId as WorkspaceId);
            },
            createWorkspace: (path: string) => ctx.workspaces.create({ path }),
            pickDirectory: () => ctx.uiWorkspace.pickDirectory(),
            openSession: (sessionId: string) => {
              ctx.uiWorkspace.openSession(sessionId as SessionTarget);
            },
            startSession: startSessionIn,
            toggleSidebar: () => ctx.layout.toggleSidebar(),
            selectPanel: (panelId: string | null) => ctx.layout.selectPanel(panelId as MainPanelId | null),
            searchSessions,
          }),
        },
        boundaryOf(sidebarSeat.slot, Sidebar),
      );
    });
  };
  attemptEntry('sidebar', () => createSidebarEditionBoot({ ctx, register: registerOwnSidebar }).start());

  attemptEntry('shell-leading', () => {
    const seat = seatOf('shell.leading');
    const startSession = (): void => {
      startSessionIn(undefined);
    };
    ctx.effect(
      () => injectSlot(ctx, seat.slot, () =>
        registerSeat(
          ctx,
          seat,
          { inject: () => ({ toggleSidebar: () => ctx.layout.toggleSidebar(), startSession }) },
          boundaryOf(seat.slot, LeadingControls),
        ),
      ),
      'dsh-workbench: 窗口左上角的重开与新建',
    );
  });

  const registerLongTaskSeat = (slot: ClientSlotName, component: unknown): void => {
    const seat = seatOf(slot, { id: 'long-task' });
    attemptEntry(seat.slot, () =>
      injectSlot(ctx, seat.slot, () =>
        registerSeat(
          ctx,
          seat,
          { inject: () => ({ t: ctx.locale.bind(LOCALE_NS) }) },
          boundaryOf(seat.slot, component as never),
        ),
      ),
    );
  };
  registerLongTaskSeat('sidebar.session.row.leading', LongTaskDot);
  registerLongTaskSeat('sidebar.session.row.hover', LongTaskHover);

  attemptEntry('market-panel', () => {
    const t = ctx.locale.bind(LOCALE_NS);
    const titleOf = marketTitleResolver(ctx);
    const entrySeat = seatOf('sidebar.panellist', { id: MARKET_PANEL_ID });
    injectSlot(ctx, entrySeat.slot, () =>
      registerSeat(
        ctx,
        entrySeat,
        {
          label: () => t('panels.tab.market'),
        },
        makeMarketEntryIcon(units, manifestReads, t, titleOf),
      ),
    );
    const panelSeat = seatOf('main', { key: MARKET_PANEL_ID });
    injectSlot(ctx, panelSeat.slot, () =>
      registerSeat(
        ctx,
        panelSeat,
        {
          inject: () => ({ units, manifestReads, titleOf, buildModule }),
        },
        MarketPanel,
      ),
    );
  });
  attemptEntry('market-auto-check', () => {
    ctx.effect(() => startMarketAutoCheck(), 'dsh-workbench: market auto check');
  });
  attemptEntry('market-action-runtime', () => {
    ctx.effect(
      () => startMarketActionRuntime(ctx.locale.bind(LOCALE_NS)),
      'dsh-workbench: market action runtime',
    );
  });
  attemptEntry('footer-actions', () => {
    const debug = clientSurface().capabilities.debugFooter;
    const longTaskSeat = seatOf('sidebar.footer.action', { id: LONG_TASK_FOOTER_ID });
    const debugSeat = seatOf('sidebar.footer.action', { id: DEBUG_FOOTER_ID });
    injectSlot(ctx, longTaskSeat.slot, () => {
      const disposers = [
        registerSeat(ctx, longTaskSeat, {}, LongTaskFooterAction),
      ];
      if (debug) {
        disposers.push(registerSeat(ctx, debugSeat, {}, DebugFooterAction));
      }
      return () => {
        for (const dispose of disposers) dispose();
      };
    });
  });
  attemptEntry('workbench-settings', () => {
    const sectionSeat = seatOf('settings.section');
    injectSlot(ctx, sectionSeat.slot, () =>
      registerSeat(
        ctx,
        sectionSeat,
        {
          label: () => ctx.locale.bind(LOCALE_NS)('workbenchSettings.nav'),
          inject: () => ({
            t: ctx.locale.bind(LOCALE_NS),
            official: ctx.locale.bind(AGENT_PRESET_LOCALE_NS),
          }),
        },
        WorkbenchSettingsSection,
      ),
    );
    const iconSeat = seatOf('settings.section.icon');
    injectSlot(ctx, iconSeat.slot, () =>
      registerSeat(ctx, iconSeat, {}, WorkbenchSettingsIcon),
    );
  });
  ctx.effect(() => {
    const workshop = workshopOf()?.workspace;
    if (workshop === undefined) return () => undefined;
    const title = workspaceSnapshots.workspaces.getSnapshot().items.find((item) => item.workspaceId === workshop.workspaceId)?.title;
    if (title !== undefined && WORKSHOP_PAST_TITLES.includes(title) && title !== WORKSHOP_TITLE) {
      void ctx.workspaces.rename(workshop.workspaceId as WorkspaceId, WORKSHOP_TITLE).catch((error: unknown) => {
        ctx.logger?.warn?.(
          `[dsh-workbench] 工坊那一行的旧名字没换成「${WORKSHOP_TITLE}」：${error instanceof Error ? error.message : String(error)}`,
        );
      });
    }
    return () => undefined;
  }, 'dsh-workbench: 工坊那一行的旧名字换成新名字');

  ctx.effect(
    () => guardedEffect('workshop-preset', () => installWorkshopPreset(ctx, workspaceSnapshots)),
    'dsh-workbench: dsh 自己起的工坊空白会话补上 DIY 模式',
  );

  attemptEntry('env-gate', () => {
    let gate: BootGate | undefined;
    try {
      gate = createBootGate(ctx, { onReleased: () => releaseGate(ctx.layout) });
    } catch (error) {
      openDataReadGate();
      reportEntryFailure('env-gate', error);
    }
    if (gate === undefined) return;
    ctx.effect(() => () => gate.close(), 'dsh-workbench: env gate');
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
    ...panelColumn.rightbarHooks,
  });
  const injectSeat = (
    spec: ClientSeatSpec,
    component: unknown,
    inject: (session: unknown) => Record<string, unknown>,
  ): void => {
    attemptEntry(spec.slot, () =>
      injectSlot(ctx, spec.slot, () => registerSeat(ctx, spec, { inject }, component)),
    );
  };
  injectSeat(approvalSeat, boundaryOf(approvalSeat.slot, WorkbenchApprovalDetail), approvalDetailInject);
  injectSeat(inputDockSeat, boundaryOf(inputDockSeat.slot, FlowProgress), inputDockInject);
  injectSeat(headerCornerSeat, boundaryOf(headerCornerSeat.slot, ColumnSwitch), headerCornerInject);
}
