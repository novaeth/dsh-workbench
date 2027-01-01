import { useCallback, useState, useSyncExternalStore } from 'react';
import type {
  DshClientContext,
  DshLayoutPanels,
  EnvironmentView,
  PanelStep,
  SessionsSnapshot,
  SnapshotSelectorHook,
  UnitManifest,
  WorkspaceSnapshot,
} from '@dsh-workbench/shared';
import { createLifetime } from '@/kernel/client/store-kit';
import type { ClientUnitRegistry } from '@/kernel/client/registry';
import type { UnitManifests, UnitManifestsSnapshot } from '@/kernel/client/unit-manifests';
import type { BoardRegistry } from '@/kernel/client/board-registry';
import type { CapabilityMap } from '@/shared/hooks/runtime/capability-store';
import { useCapabilityMap } from '@/shared/hooks/runtime/use-capability-gate';
import { selectorHookOf } from '@/shared/hooks/runtime/selector-hook';
import type { StepTitleKeyOf } from './board/Breadcrumbs';
import { seedRightbarWidth } from './shell/rightbar-width';
import { createRightbarStore, type RightbarState, type RightbarStore } from './shell/store';
import type { LocalSnapshotPersistence } from '@/shared/hooks/runtime/browser-prefs';
import { currentContextViewOf, type CurrentContextView } from '@/app/layouts/current-context';
import {
  createPanelActiveSource,
  createRightbarTrack,
  type RightbarTrackPresentation,
} from './runtime/rightbar-track';

export interface RightbarWiringSlots {
  readonly useSessions: SnapshotSelectorHook<SessionsSnapshot>;
  readonly useWorkspaces: SnapshotSelectorHook<WorkspaceSnapshot>;
  readonly useEnvironments: SnapshotSelectorHook<readonly EnvironmentView[]>;
  readonly useWorkbenchWorkspaces?: SnapshotSelectorHook<WorkspaceSnapshot> | undefined;
}

export interface RightbarWiringInput {
  readonly units: ClientUnitRegistry;
  readonly manifestSnapshot: UnitManifestsSnapshot;
  readonly state: RightbarState;
  readonly sessions: SessionsSnapshot;
  readonly workspaces: WorkspaceSnapshot;
  readonly environments: readonly EnvironmentView[];
  readonly capabilities: CapabilityMap | null;
  readonly panelToken: number;
  readonly refreshPanel: () => void;
  readonly reloadManifests: () => void;
}

export interface RightbarHeaderScene {
  readonly trail: readonly PanelStep[];
  readonly detailOpen: boolean;
  readonly titleKeyOf: StepTitleKeyOf;
  readonly noProject: boolean;
  readonly refreshToken: number;
  readonly onRetryRead: () => void;
}

export interface RightbarBoardScene {
  readonly modules: BoardRegistry;
  readonly manifests: readonly UnitManifest[];
  readonly manifestReadFailure: string | null;
  readonly manifestsSettled: boolean;
  readonly state: RightbarState;
  readonly sessions: SessionsSnapshot;
  readonly workspaces: WorkspaceSnapshot;
  readonly environments: readonly EnvironmentView[];
  readonly panelToken: number;
  readonly refreshPanel: () => void;
  readonly retryBoardRead: () => void;
  readonly capabilities: CapabilityMap | null;
  readonly board: CurrentContextView;
}

export interface RightbarScene {
  readonly header: RightbarHeaderScene;
  readonly board: RightbarBoardScene;
}

export interface RightbarController {
  readonly store: RightbarStore;
  readonly useRightbar: SnapshotSelectorHook<RightbarState>;
  readonly usePanelActive: SnapshotSelectorHook<boolean>;
  useWiring(slots: RightbarWiringSlots): RightbarScene;
  applyRightbar: (presentation: RightbarTrackPresentation) => void;
  releaseRightbar: () => void;
  openMarket: () => void;
  buildModule: (prompt?: string) => void;
  dispose: () => void;
}

export interface RightbarControllerOptions {
  readonly units: ClientUnitRegistry;
  readonly manifestReads: UnitManifests;
  readonly buildModule: (prompt?: string) => void;
  readonly reloadManifests: () => void;
  readonly openMarket: () => void;
  readonly persistence?: LocalSnapshotPersistence | undefined;
}

function selectAll<T>(value: T): T {
  return value;
}

export function rightbarWiringOf(input: RightbarWiringInput): RightbarScene {
  const { units, state, sessions, workspaces, environments, capabilities, panelToken, refreshPanel, reloadManifests } = input;
  const modules = units.board;
  const manifests = units.manifests();
  const manifestReadFailure = input.manifestSnapshot.problem?.message ?? null;
  const manifestsSettled = input.manifestSnapshot.settled;
  const titleKeyOf: StepTitleKeyOf = (kind) => modules.stepOwner(kind)?.steps?.[kind]?.titleKey;
  const retryBoardRead = (): void => {
    refreshPanel();
    reloadManifests();
  };
  const board = currentContextViewOf({ workspaces, sessions, environments });
  return {
    header: {
      trail: state.trail,
      detailOpen: state.detail !== null,
      titleKeyOf,
      noProject: board.noProject,
      refreshToken: panelToken,
      onRetryRead: retryBoardRead,
    },
    board: {
      modules,
      manifests,
      manifestReadFailure,
      manifestsSettled,
      state,
      sessions,
      workspaces,
      environments,
      panelToken,
      refreshPanel,
      retryBoardRead,
      capabilities,
      board,
    },
  };
}

export function createRightbarController(
  ctx: DshClientContext,
  options: RightbarControllerOptions,
): RightbarController {
  const store = createRightbarStore(options.persistence);
  const track = createRightbarTrack(ctx.layout);
  const panelActive = createPanelActiveSource(ctx.layout.panelInfo);
  const layoutPanels = (ctx.layout as typeof ctx.layout & { readonly panels?: DshLayoutPanels }).panels;
  const units = options.units;
  const manifestReads = options.manifestReads;
  let widthSeeded = false;
  const lifetime = createLifetime();

  const seedWidthOnce = (): void => {
    if (widthSeeded || lifetime.disposed) return;
    widthSeeded = true;
    seedRightbarWidth(layoutPanels);
  };

  const useRightbar = selectorHookOf(store);
  const usePanelActive = selectorHookOf(panelActive);

  const useWiring = (slots: RightbarWiringSlots): RightbarScene => {
    const subscribeUnits = useCallback((listener: () => void) => units.subscribe(listener), []);
    const unitsRevision = useCallback(() => units.version(), []);
    useSyncExternalStore(subscribeUnits, unitsRevision);
    const subscribeManifests = useCallback((listener: () => void) => manifestReads.subscribe(listener), []);
    const manifestsSnapshot = useCallback(() => manifestReads.snapshot(), []);
    const manifestSnapshot = useSyncExternalStore(subscribeManifests, manifestsSnapshot, manifestsSnapshot);
    const state = useRightbar(selectAll);
    const sessions = slots.useSessions(selectAll);
    const useWorkspaces = slots.useWorkbenchWorkspaces ?? slots.useWorkspaces;
    const workspaces = useWorkspaces(selectAll);
    const environments = slots.useEnvironments(selectAll);
    const [panelToken, setPanelToken] = useState(0);
    const refreshPanel = useCallback(() => setPanelToken((value) => value + 1), []);
    const { capabilities } = useCapabilityMap(panelToken);
    return rightbarWiringOf({
      units,
      manifestSnapshot,
      state,
      sessions,
      workspaces,
      environments,
      capabilities,
      panelToken,
      refreshPanel,
      reloadManifests: options.reloadManifests,
    });
  };

  lifetime.onDispose(() => {
    store.dispose();
    track.dispose();
  });

  return {
    store,
    openMarket: () => {
      if (!lifetime.disposed) options.openMarket();
    },
    applyRightbar: (presentation) => {
      if (lifetime.disposed) return;
      track.apply(presentation);
      if (presentation.shown) seedWidthOnce();
    },
    releaseRightbar: () => {
      if (!lifetime.disposed) track.release();
    },
    buildModule: (prompt) => {
      if (!lifetime.disposed) options.buildModule(prompt);
    },
    useRightbar,
    usePanelActive,
    useWiring,
    dispose: () => {
      lifetime.dispose();
    },
  };
}