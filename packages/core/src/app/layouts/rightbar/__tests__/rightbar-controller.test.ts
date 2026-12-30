import { describe, expect, it, vi } from 'vitest';
import type { DshClientContext, UnitManifest } from '@dsh-workbench/shared';
import type { ClientUnitRegistry } from '@/kernel/client/registry';
import type { UnitManifests, UnitManifestsSnapshot } from '@/kernel/client/unit-manifests';
import type { BoardRegistry } from '@/kernel/client/board-registry';
import type { RightbarState } from '../shell/store';
import {
  createRightbarController,
  rightbarWiringOf,
  type RightbarControllerOptions,
  type RightbarWiringInput,
} from '../rightbar-controller';

function fixture(options: { buildModule?: (prompt?: string) => void; openMarket?: () => void } = {}) {
  const closeRightbar = vi.fn();
  const openRightbar = vi.fn();
  const selectPanel = vi.fn();
  const buildModule = options.buildModule ?? vi.fn();
  const reloadManifests = vi.fn();
  const openMarket = options.openMarket ?? vi.fn();
  const manifestReads = {
    snapshot: () => ({ manifests: [], installable: null, settled: false, problem: null }),
    subscribe: () => () => undefined,
    refresh: () => undefined,
  } as UnitManifests;
  const units = {
    board: { stepOwner: () => undefined, byId: () => undefined } as unknown as BoardRegistry,
    manifests: () => [],
    version: () => 0,
    subscribe: () => () => undefined,
  } as unknown as ClientUnitRegistry;
  const ctx = {
    layout: {
      closeRightbar,
      openRightbar,
      selectPanel,
      panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => undefined },
    },
    get: () => undefined,
  } as unknown as DshClientContext;
  const controllerOptions: RightbarControllerOptions = {
    units,
    manifestReads,
    buildModule,
    reloadManifests,
    openMarket,
  };
  return { ctx, controllerOptions, units, manifestReads, buildModule, reloadManifests, openMarket };
}

describe('右栏 controller', () => {
  it('动作写进同一份快照，清理后不再改状态', () => {
    const { ctx, controllerOptions, units, manifestReads, buildModule, openMarket } = fixture();
    const controller = createRightbarController(ctx, controllerOptions);

    expect(controller.units).toBe(units);
    expect(controller.manifestReads).toBe(manifestReads);
    expect(controller.buildModule).toBe(buildModule);

    controller.openMarket();
    expect(openMarket).toHaveBeenCalledTimes(1);

    controller.setExpanded(false);
    expect(controller.getSnapshot().expanded).toBe(false);
    controller.toggleRightbar();
    expect(controller.getSnapshot().expanded).toBe(true);
    controller.openPanel({ kind: 'issues' });
    expect(controller.getSnapshot().trail).toEqual([{ kind: 'board' }, { kind: 'issues' }]);
    controller.goToPanel(0);
    expect(controller.getSnapshot().trail).toEqual([{ kind: 'board' }]);
    controller.openDetail('unit-demo', 'task-1');
    expect(controller.getSnapshot().detail).toEqual({ unit: 'unit-demo', id: 'task-1' });
    controller.closeDetail();
    expect(controller.getSnapshot().detail).toBeNull();
    controller.setColumn('dsh');
    expect(controller.getSnapshot().column).toBe('dsh');

    controller.dispose();
    controller.openMarket();
    controller.setExpanded(false);
    controller.openPanel({ kind: 'issues' });
    expect(openMarket).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().expanded).toBe(true);
    expect(controller.getSnapshot().trail).toEqual([{ kind: 'board' }]);
  });
});

function wiringInput(overrides: Partial<RightbarWiringInput> = {}): {
  input: RightbarWiringInput;
  stepOwner: ReturnType<typeof vi.fn>;
  refreshPanel: ReturnType<typeof vi.fn>;
  reloadManifests: ReturnType<typeof vi.fn>;
  state: RightbarState;
  manifest: UnitManifest;
} {
  const manifest = { id: 'issues', titleKey: 'issues.mine' } as UnitManifest;
  const stepOwner = vi.fn((kind: string) =>
    kind === 'issues' ? { steps: { issues: { titleKey: 'issues.step' } } } : undefined,
  );
  const units = {
    board: { stepOwner, byId: () => undefined } as unknown as BoardRegistry,
    manifests: () => [manifest],
    version: () => 3,
    subscribe: () => () => undefined,
  } as unknown as ClientUnitRegistry;
  const state: RightbarState = { expanded: true, column: 'workbench', trail: [{ kind: 'board' }], detail: null };
  const refreshPanel = vi.fn();
  const reloadManifests = vi.fn();
  const input: RightbarWiringInput = {
    units,
    manifestSnapshot: {
      manifests: [manifest],
      installable: null,
      settled: true,
      problem: { kind: 'error', message: '坏清单' },
    } as UnitManifestsSnapshot,
    state,
    sessions: { byId: {}, projectionsBySession: {}, phase: 'ready' },
    workspaces: { items: [], archivedSessionIds: [], pinnedSessionIds: [], phase: 'ready' },
    environments: [],
    capabilities: null,
    panelToken: 2,
    refreshPanel,
    reloadManifests,
    ...overrides,
  };
  return { input, stepOwner, refreshPanel, reloadManifests, state, manifest };
}

describe('右栏 wiring 推导', () => {
  it('把单位、清单、标题键与看板状态收进 header / board 两个场景切片，重试同时刷新面板与清单', () => {
    const { input, refreshPanel, reloadManifests, state, manifest } = wiringInput();
    const scene = rightbarWiringOf(input);

    expect(scene.board.modules).toBe(input.units.board);
    expect(scene.board.manifests).toEqual([manifest]);
    expect(scene.board.manifestReadFailure).toBe('坏清单');
    expect(scene.board.manifestsSettled).toBe(true);
    expect(scene.board.state).toBe(state);
    expect(scene.board.sessions).toBe(input.sessions);
    expect(scene.board.workspaces).toBe(input.workspaces);
    expect(scene.board.environments).toBe(input.environments);
    expect(scene.board.panelToken).toBe(2);
    expect(scene.board.refreshPanel).toBe(refreshPanel);
    expect(scene.board.capabilities).toBeNull();
    expect(scene.board.board.pending).toBe(false);

    expect(scene.header.trail).toBe(state.trail);
    expect(scene.header.detailOpen).toBe(false);
    expect(scene.header.noProject).toBe(scene.board.board.noProject);
    expect(scene.header.refreshToken).toBe(2);
    expect(scene.header.onRetryRead).toBe(scene.board.retryBoardRead);
    expect(scene.header.titleKeyOf('issues')).toBe('issues.step');
    expect(scene.header.titleKeyOf('other')).toBeUndefined();

    scene.header.onRetryRead();
    expect(refreshPanel).toHaveBeenCalledTimes(1);
    expect(reloadManifests).toHaveBeenCalledTimes(1);
  });

  it('清单读失败为空时不出失败文案，待定快照直接标成待定', () => {
    const { input } = wiringInput({
      manifestSnapshot: { manifests: [], installable: null, settled: false, problem: null } as UnitManifestsSnapshot,
      sessions: { byId: {}, projectionsBySession: {}, phase: 'pending' },
    });
    const scene = rightbarWiringOf(input);

    expect(scene.board.manifestReadFailure).toBeNull();
    expect(scene.board.manifestsSettled).toBe(false);
    expect(scene.board.board.pending).toBe(true);
  });
});