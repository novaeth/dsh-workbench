import '@/shared/styles/index.css';
import { createElement } from 'react';
import type {
  DshClientContext,
  DshLayoutPanels,
  MainPanelId,
  PanelStep,
  SessionTarget,
  WorkspaceId,
} from '@dsh-workbench/shared';
import { LOCALE_NS, UNITS_SERVICE } from '@dsh-workbench/shared';
import { sidebarChildren } from '@/app/layouts/sidebar/children';
import { readPanels, sessionMenuSeat, shortcutSeat, workspaceMenuSeat } from '@/app/layouts/sidebar/sidebar-inject';
import { MARKET_PANEL_ID, registerMarketPanel } from '@/app/layouts/market/panel';
import { startMarketAutoCheck } from '@/app/layouts/market/market/market-auto-check';
import { startMarketActionRuntime } from '@/app/layouts/rightbar/market-state/market-action-runtime';
import { registerFooterActions } from '@/app/layouts/sidebar/footer/footer-actions';
import { connectLongTaskWorkspace } from '@/app/layouts/sidebar/workspace-state/long-task-workspace';
import { clientSurface } from '@/shared/api/platform/client';
import { registerWorkbenchSettings } from '@/app/layouts/workbench-settings/options/register';
import { selectProject, selectProjectForSession } from '@/app/layouts/project-selection';
import { WORKSHOP_PAST_TITLES, WORKSHOP_TITLE, diyDraftOptions } from '@/shared/api/diy';
import { findWorkshop } from '@/shared/api/workshop-state';
import { installWorkshopPreset } from '@/app/layouts/sidebar/workshop-preset';
import type { MessagesContribution } from '@dsh-workbench/shared';
import { assembleClientUnits } from '@/app/units';
import { unitTitlesOf } from '@/app/units/unit-titles';
import { createClientUnitRegistry } from '@/kernel/client/registry';
import { SchemaCard } from '@/shared/components/SchemaCard';
import { createUnitManifestLoader } from '@/app/units/manifests';
import type { UnitClientApi, UnitClientFace } from '@dsh-workbench/shared';
import { createBootGate, type BootGate } from '@/app/layouts/env-gate/boot-gate';
import { openDataReadGate } from '@/shared/hooks/data/data-read-gate';
import { releaseCapability } from '@/app/layouts/env-gate/gate-release-capability';
import { shellApprovalRenderer, WorkbenchApprovalDetail } from '@/app/layouts/approval-detail';
import { ColumnSwitch } from '@/app/layouts/rightbar/board/ColumnSwitch';
import { createDshColumnSource } from '@/app/layouts/rightbar/board/dsh-column-source';
import { createDshBorrow } from '@/app/layouts/rightbar/board/dsh-borrow';
import { createPanelActiveSource, createRightbarTrack } from '@/app/layouts/rightbar/board/rightbar-track';
import { Tip } from '@/shared/components/Tip';
import { dockSessionId } from '@/app/layouts/flow/dock-session';
import { FlowProgress } from '@/app/layouts/flow/FlowProgress';
import { Rightbar } from '@/app/layouts/rightbar/shell/Rightbar';
import { installContextChips } from '@/shared/api/context-chips';
import { setRuntimeTextResolver } from '@/shared/hooks/runtime/locale-text';
import { reportBootOk } from '@/shared/hooks/runtime/boot-ok';
import { currentSessionId, sessionDirectoryOf, workspaceOfSession, type SessionSearch } from '@/modules/sessions';
import type { DshSidebarRight } from '@dsh-workbench/shared';
import { createRightbarStore, type RightbarColumn, type RightbarState } from '@/app/layouts/rightbar/shell/store';
import {
  adoptRightbarWidth,
  seedRightbarWidth,
} from '@/app/layouts/rightbar/shell/rightbar-width';
import { Sidebar } from '@/app/layouts/sidebar/Sidebar';
import { sidebarFactories } from '@/app/layouts/sidebar/factories';
import { registerLeadingSeat } from '@/app/layouts/shell/register-leading';
import {
  runtimeSidebarEdition,
  subscribeSidebarEdition,
} from '@/app/layouts/sidebar/edition';
import { bootSidebarEdition } from '@/app/layouts/sidebar/edition-boot';
import { mountClientTeardown } from '@/app/layouts/client-teardown';
import { LongTaskDot } from '@/app/layouts/sidebar/footer/LongTaskDot';
import { LongTaskSection } from '@/shared/components/long-task/LongTaskSection';
import { LongTaskHover } from '@/app/layouts/sidebar/footer/LongTaskHover';
import * as chipsModule from '@/shared/api/context-chips';
import * as apiResourceModule from '@/shared/hooks/data/use-api-resource';
import * as cardSummaryModule from '@/shared/hooks/unit/use-card-summary';
import * as factsModule from '@/shared/hooks/data/use-facts';
import { useHostWrite } from '@/shared/hooks/runtime/use-host-write';
import { setWriteSessionSource } from '@/shared/hooks/runtime/write-session';
import { openBootLongTaskDetail, setLongTaskDetailOpener } from '@/shared/hooks/data/long-task-detail';
import * as capabilityGateModule from '@/shared/hooks/runtime/use-capability-gate';
import * as unitBoardModule from '@/shared/hooks/unit/use-unit-board';
import * as visibleBusyModule from '@/shared/hooks/data/use-visible-busy';
import { usePlatform } from '@/shared/hooks/runtime/use-platform';
import * as blockerStateModule from '@/shared/components/blocker/BlockerState';
import { UnitBlocker } from '@/shared/components/blocker/UnitBlocker';
import { useUnitSetup } from '@/shared/hooks/unit/use-unit-setup';
import {
  ActivityAction, ActivityBlock, ActivityLine, ApprovalDetail, ApprovalPlan, Card, CardAnchor, CardBoundary,
  CardHead, CenteredState, ChoiceGroup, ConfirmBar, EmptyState, Field, Form, FormActions, FormRow, FormRows,
  IconBrandMark, IconConversation, IconModuleMark, IconNpm, IconOpencli, IconPanelScreen, Link, LongTaskRow,
} from '@dsh-workbench/shared';
import {
  longTaskIsLive,
  MIN_BUSY_MS, Note, Row, Rows, SaveBar, SelectField, SettingsSection, SetupShell, SkeletonRows, Spinner, Stack,
  StateBlock, TextField, WarningConfirm, apiGet, apiPost, blockerOf, blockerOfCapability, blockerOfError, cardIdOf, cx,
  defaultSelectFilter, dictionaries, duplicateKeysOf, errorReasonOf, excerpt, factOfRoute, filterSelectOptions,
  firstProblemOf, formFirstProblemOf, formValuesOf, holdBusy, mergeMessagesSkipping, parseJsonLoose,
  parseLocalTimestamp, pathBase, readText, relativeTime, relativeTimeAgo, relativeTimeBucket, relativeTimeCompact,
  revealFirstProblem, searchTextOf, selectCursorValue, selectEntries, shortenPath, stepSelectCursor,
  workspaceRootOf, writeText,
} from '@dsh-workbench/shared';
export { SchemaCardView as schemaCard } from '@/shared/components/SchemaCardView';
import { attemptEntry, guardedEffect, reportEntryFailure } from '@/shared/hooks/runtime/entry-report';
import { boundaryOf } from '@/shared/components/EntryBoundary';

const cardComponents = {
  ActivityAction, ActivityBlock, ActivityLine, ApprovalDetail, ApprovalPlan, Card, CardAnchor, CardBoundary,
  CardHead, CenteredState, ChoiceGroup, ConfirmBar, EmptyState, Field, Form, FormActions, FormRow, FormRows,
  IconBrandMark, IconConversation, IconModuleMark, IconNpm, IconOpencli, IconPanelScreen, Link, LongTaskRow,
  Note, Row, Rows,
};

const stateComponents = {
  SaveBar, SelectField, SettingsSection, SetupShell, SkeletonRows, Spinner, Stack, StateBlock, TextField, WarningConfirm,
};

export const kit = {
  hooks: {
    ...apiResourceModule,
    ...cardSummaryModule,
    ...factsModule,
    useHostWrite,
    ...capabilityGateModule,
    ...unitBoardModule,
    ...visibleBusyModule,
    usePlatform,
    useUnitSetup,
  },
  components: { ...blockerStateModule, ...cardComponents, ...stateComponents, LongTaskSection, Tip, UnitBlocker },

  api: { apiGet, apiPost, factOfRoute, ...chipsModule },
  lib: {
    longTaskIsLive,
    MIN_BUSY_MS, blockerOf, blockerOfCapability, blockerOfError, cardIdOf, cx, defaultSelectFilter, duplicateKeysOf,
    errorReasonOf, excerpt, filterSelectOptions, firstProblemOf, formFirstProblemOf, formValuesOf, holdBusy,
    parseJsonLoose, parseLocalTimestamp, pathBase, readText, relativeTime, relativeTimeAgo, relativeTimeBucket,
    relativeTimeCompact, revealFirstProblem, searchTextOf, selectCursorValue, selectEntries, shortenPath,
    stepSelectCursor, writeText,

  },
};

function messagesOf(units: readonly UnitClientFace[]): MessagesContribution[] {
  return units.map((face) => ({
    unit: face.unit,
    ...(face.messages === undefined ? {} : { messages: face.messages }),
  }));
}

const rightbarStore = createRightbarStore();

type RightbarObservable = {
  getSnapshot(): RightbarState;
  subscribe(listener: () => void): () => void;
};

export const inject = ['slots', 'locale', 'layout', 'uiWorkspace', 'workspaces', 'remote', 'remote:session', 'remote:agentPresets', 'inputTriggers', 'conversation', 'contextMenus', 'sessions'];

export function apply(ctx: DshClientContext): void {
  try {
    mount(ctx);
  } catch (error) {
    reportEntryFailure('mount', error);
    return;
  }
  reportBootOk();
}

function mount(ctx: DshClientContext): void {
  attemptEntry('locale', () => {
    setRuntimeTextResolver((text) => ctx.locale.resolveText?.({ zh: text.zh, en: text.en }) ?? text.zh);
  });
  const loadUnitManifests = createUnitManifestLoader();
  const units = createClientUnitRegistry({
    onUnknownUnit: () => loadUnitManifests(units),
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
  attemptEntry('units-manifests', () => loadUnitManifests(units));
  const store = rightbarStore;
  const observable: RightbarObservable = {
    getSnapshot: () => store.getSnapshot(),
    subscribe: (listener) => store.subscribe(listener),
  };

  const sessionNow = (): string | undefined => {
    const sessions = ctx.get('sessions');
    const snapshot = sessions?.list.getSnapshot();
    return snapshot === undefined ? undefined : currentSessionId(snapshot, false);
  };
  ctx.effect(() => {
    const dispose = ctx.slots.provideRoot({ hooks: { environments: ctx.workspaces.environments } });
    return () => dispose();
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
      ctx.workspaces.list.getSnapshot().items,
      ctx.workspaces.environments.getSnapshot(),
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
    selectProject(workshop.workspace.workspaceId);
    startSessionIn(workshop.workspace.workspaceId, prompt);
  };

  const layoutPanels = (ctx.layout as typeof ctx.layout & { readonly panels?: DshLayoutPanels }).panels;
  attemptEntry('rightbar-width', () => adoptRightbarWidth());
  const rightbarTrack = createRightbarTrack(ctx.layout);
  ctx.effect(() => () => rightbarTrack.dispose(), 'dsh-workbench: 右栏轨道守护');
  let rightbarWidthSeeded = false;
  const seedWidthOnce = (): void => {
    if (rightbarWidthSeeded) return;
    rightbarWidthSeeded = true;
    seedRightbarWidth(layoutPanels);
  };

  const rightbarActions = {
    openMarket: () => ctx.layout.selectPanel(MARKET_PANEL_ID as MainPanelId),
    applyRightbar: ({ shown, track, fullscreen }: { shown: boolean; track: boolean; fullscreen: boolean }) => {
      rightbarTrack.apply({ shown, track, fullscreen });
      if (shown) seedWidthOnce();
    },
    releaseRightbar: () => rightbarTrack.release(),
    toggleRightbar: () => {
      store.toggleExpanded();
    },
    setExpanded: (expanded: boolean) => {
      store.setExpanded(expanded);
    },
    openPanel: (step: PanelStep) => store.open(step),
    goToPanel: (index: number) => store.goTo(index),
    closeDetail: () => store.closeDetail(),
    buildModule,
    reloadManifests: () => loadUnitManifests(units),
  };
  const rightbarHooks = { hooks: { rightbar: observable } };

  const sidebarRight = (): DshSidebarRight | undefined => ctx.get('sidebarRight');

  let workbenchColumnArmed = false;
  let disposeWorkbenchColumn: (() => void) | undefined;

  const armWorkbenchColumn = (): void => {
    if (workbenchColumnArmed) return;
    workbenchColumnArmed = true;
    disposeWorkbenchColumn = ctx.slots.inject('rightbar', () =>
      ctx.slots.register(
        { name: 'rightbar', priority: -1, locale: LOCALE_NS, inject: () => ({ ...rightbarActions, hooks: { rightbar: observable, panelActive: createPanelActiveSource(ctx.layout.panelInfo) }, units }) },
        boundaryOf('rightbar', Rightbar),
      ),
    );
  };

  const releaseWorkbenchColumn = (): void => {
    workbenchColumnArmed = false;
    disposeWorkbenchColumn?.();
    disposeWorkbenchColumn = undefined;
  };

  const borrow = createDshBorrow({
    official: sidebarRight,
    yieldColumn: () => {
      rightbarTrack.release();
      store.setColumn('dsh');
      ctx.layout.closeRightbar();
      releaseWorkbenchColumn();
    },
    reclaimColumn: () => {
      store.setColumn('workbench');
      armWorkbenchColumn();
      store.setExpanded(true);
    },
  });

  const dshColumn = createDshColumnSource(() => borrow.open(), [
    ctx.layout.panelInfo,
    {
      subscribe: (listener) => sidebarRight()?.mounted.subscribe(listener) ?? (() => undefined),
    },
    { subscribe: (listener) => store.subscribe(listener) },
  ]);

  const selectColumn = (column: RightbarColumn): void => {
    if (store.getSnapshot().column === column) {
      if (column === 'workbench') {
        rightbarActions.toggleRightbar();
        return;
      }
      borrow.toggle();
      return;
    }
    if (column === 'workbench') {
      borrow.back();
      return;
    }
    borrow.use();
  };

  ctx.effect(() => () => borrow.dispose(), 'dsh-workbench: 官方椅面订阅与借道');
  mountClientTeardown(ctx, store, rightbarTrack);

  const openLongTaskDetail = (unit: string, id: string): void => {
    borrow.back();
    store.openDetail(unit, id);
    store.setExpanded(true);
  };
  setLongTaskDetailOpener(openLongTaskDetail);
  connectLongTaskWorkspace(ctx);
  openBootLongTaskDetail();

  attemptEntry('rightbar-column', () => borrow.start());

  if (store.getSnapshot().column === 'workbench') armWorkbenchColumn();

  const longTaskEntry = <K extends 'sidebar.session.row.leading' | 'sidebar.session.row.hover'>(slot: K) => ({
    name: slot,
    id: 'long-task',
    order: 50,
    locale: LOCALE_NS as typeof LOCALE_NS,
    inject: () => ({ t: ctx.locale.bind(LOCALE_NS) }),
  });

  let ownSidebarRegistered = false;

  const searchSessions: SessionSearch = async (query, signal) => {
    const sessions = ctx.get('sessions');
    if (sessions === undefined) throw new Error('sessions service unavailable');
    const result = await sessions.search(query, signal);
    if (!result.ok) throw new Error(result.error.message);
    return {
      items: result.value.items.map((item) => ({ sessionId: item.sessionId, snippet: item.snippet })),
      hasMore: result.value.hasMore,
    };
  };

  const registerOwnSidebar = (): void => {
    if (ownSidebarRegistered) return;
    ownSidebarRegistered = true;
    const sessionMenu = sessionMenuSeat(ctx), workspaceMenu = workspaceMenuSeat(ctx), shortcuts = shortcutSeat(ctx);
    ctx.slots.inject('sidebar', function* () {
      yield* sidebarFactories(ctx);
      yield ctx.slots.register(
        {
          name: 'sidebar',
          priority: -1,
          locale: LOCALE_NS,
          children: sidebarChildren(),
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
              selectProjectForSession(ctx.workspaces.list.getSnapshot().items, sessionId);
              ctx.uiWorkspace.openSession(sessionId as SessionTarget);
            },
            startSession: startSessionIn,
            toggleSidebar: () => ctx.layout.toggleSidebar(),
            selectPanel: (panelId: string | null) => ctx.layout.selectPanel(panelId as MainPanelId | null),
            searchSessions,
          }),
        },
        boundaryOf('sidebar', Sidebar),
      );
    });
  };
  attemptEntry('sidebar', () => bootSidebarEdition(ctx, registerOwnSidebar));
  attemptEntry('shell-leading', () => {
    registerLeadingSeat(ctx, { startSession: (workspaceId) => startSessionIn(workspaceId) });
  });
  attemptEntry('sidebar.session.row.leading', () => ctx.slots.inject('sidebar.session.row.leading', () =>
    ctx.slots.register(longTaskEntry('sidebar.session.row.leading'), boundaryOf('sidebar.session.row.leading', LongTaskDot)),
  ));
  attemptEntry('sidebar.session.row.hover', () => ctx.slots.inject('sidebar.session.row.hover', () =>
    ctx.slots.register(longTaskEntry('sidebar.session.row.hover'), boundaryOf('sidebar.session.row.hover', LongTaskHover)),
  ));
  ctx.effect(() => {
    const mirror = (): void => {
      if (runtimeSidebarEdition() !== 'official') return;
      const sessions = ctx.get('sessions');
      if (sessions === undefined) return;
      const current = currentSessionId(sessions.list.getSnapshot(), false);
      selectProjectForSession(ctx.workspaces.list.getSnapshot().items, current);
    };
    const sessions = ctx.get('sessions');
    const offWorkspaces = ctx.workspaces.list.subscribe(mirror);
    const offSessions = sessions?.list.subscribe?.(mirror) ?? (() => {});
    const offEdition = subscribeSidebarEdition(mirror);
    return () => {
      offWorkspaces();
      offSessions();
      offEdition();
    };
  }, 'dsh-workbench: 官方左栏选中的项目就是右栏的项目');

  attemptEntry('market-panel', () => registerMarketPanel(ctx, units, buildModule));
  attemptEntry('market-auto-check', () => {
    ctx.effect(() => startMarketAutoCheck(), 'dsh-workbench: market auto check');
  });
  attemptEntry('market-action-runtime', () => {
    ctx.effect(
      () => startMarketActionRuntime(ctx.locale.bind(LOCALE_NS)),
      'dsh-workbench: market action runtime',
    );
  });
  attemptEntry('footer-actions', () =>
    registerFooterActions(ctx, clientSurface().capabilities.debugFooter),
  );
  attemptEntry('workbench-settings', () => registerWorkbenchSettings(ctx));
  ctx.effect(() => {
    const workshop = workshopOf()?.workspace;
    if (workshop === undefined) return () => undefined;
    const title = ctx.workspaces.list.getSnapshot().items.find((item) => item.workspaceId === workshop.workspaceId)?.title;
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
    () => guardedEffect('workshop-preset', () => installWorkshopPreset(ctx)),
    'dsh-workbench: dsh 自己起的工坊空白会话补上 DIY 模式',
  );

  attemptEntry('env-gate', () => {
    let gate: BootGate | undefined;
    try {
      gate = createBootGate(ctx, { onReleased: releaseCapability });
    } catch (error) {
      openDataReadGate();
      reportEntryFailure('env-gate', error);
    }
    if (gate === undefined) return;
    ctx.effect(() => () => gate.close(), 'dsh-workbench: env gate');
  });

  const sessionWorkspacePath = (): string | null => {
    const sessions = ctx.get('sessions');
    if (sessions === undefined) return null;
    const snapshot = sessions.list.getSnapshot();
    const current = currentSessionId(snapshot, false);
    const workspace = workspaceOfSession(ctx.workspaces.list.getSnapshot().items, current);
    if (workspace === null) return null;
    return workspaceRootOf({
      workspace,
      session: sessionDirectoryOf(snapshot, current),
      environments: ctx.workspaces.environments.getSnapshot(),
    });
  };

  attemptEntry('conversation.approval.detail', () => ctx.slots.inject('conversation.approval.detail', () =>
    ctx.slots.register(
      {
        name: 'conversation.approval.detail',
        priority: -1,
        locale: LOCALE_NS,
        inject: () => ({
          t: ctx.locale.bind(LOCALE_NS),
          units: units.all(),
          renderShell: shellApprovalRenderer(units.declared, sessionWorkspacePath),
        }),
      },
      boundaryOf('conversation.approval.detail', WorkbenchApprovalDetail),
    ),
  ));

  attemptEntry('conversation.input.dock', () => ctx.slots.inject('conversation.input.dock', () =>
    ctx.slots.register(
      {
        name: 'conversation.input.dock',
        id: 'workbench-flow',
        order: 10,
        locale: LOCALE_NS,
        inject: (session: unknown) => ({
          t: ctx.locale.bind(LOCALE_NS),
          flowSessionId: dockSessionId(session),
        }),
      },
      boundaryOf('conversation.input.dock', FlowProgress),
    ),
  ));

  attemptEntry('conversation.session.header.corner', () => ctx.slots.inject('conversation.session.header.corner', () =>
    ctx.slots.register(
      {
        name: 'conversation.session.header.corner',
        priority: -1,
        locale: LOCALE_NS,
        inject: () => ({ selectColumn, dshColumn, ...rightbarHooks }),
      },
      boundaryOf('conversation.session.header.corner', ColumnSwitch),
    ),
  ));
}


export type Kit = typeof kit;
export type { ResourceState } from '@/shared/hooks/data/use-api-resource';
export type { CardSummary } from '@/shared/hooks/unit/use-card-summary';
export type { CardFeed, UnitBoard } from '@/shared/hooks/unit/use-unit-board';
