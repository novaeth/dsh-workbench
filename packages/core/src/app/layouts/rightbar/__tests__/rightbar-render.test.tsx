import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type {
  EnvironmentView,
  SessionsSnapshot,
  SnapshotSelectorHook,
  Translate,
  WorkspaceSnapshot,
} from '@dsh-workbench/shared';
import type { ClientUnitRegistry } from '@/kernel/client/registry';
import type { BoardRegistry } from '@/kernel/client/board-registry';
import type { RightbarController, RightbarScene } from '../rightbar-controller';
import type { RightbarState } from '../shell/store';
import { Rightbar, type RightbarProps } from '../shell/Rightbar';

vi.mock('@/shared/hooks/runtime/use-capability-gate', () => ({
  useCapabilityMap: () => ({
    capabilities: null,
    checkedAt: null,
    checking: false,
    failed: false,
    forceProbe: () => undefined,
    reload: () => undefined,
  }),
}));

vi.mock('../shell/use-panels', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../shell/use-panels')>();
  return {
    ...actual,
    useEnabledUnitsState: () => ({
      board: null,
      failed: false,
      detail: null,
      code: null,
      stale: false,
    }),
  };
});

const t = ((key: string) => key) as Translate;

function hookOf<T>(value: T): SnapshotSelectorHook<T> {
  return <S,>(select: (snapshot: T) => S): S => select(value);
}

function fixture() {
  const state: RightbarState = { expanded: true, column: 'workbench', trail: [{ kind: 'board' }], detail: null };
  const sessions: SessionsSnapshot = { byId: {}, projectionsBySession: {}, phase: 'ready' };
  const workspaces: WorkspaceSnapshot = { items: [], archivedSessionIds: [], pinnedSessionIds: [], phase: 'ready' };
  const environments: readonly EnvironmentView[] = [];
  const modules = { stepOwner: () => undefined, byId: () => undefined } as unknown as BoardRegistry;
  const units = { board: modules, manifests: () => [] } as unknown as ClientUnitRegistry;
  const wiring: RightbarScene = {
    header: {
      trail: state.trail,
      detailOpen: false,
      titleKeyOf: () => undefined,
      noProject: true,
      refreshToken: 0,
      onRetryRead: vi.fn(),
    },
    board: {
      modules,
      manifests: [],
      manifestReadFailure: null,
      manifestsSettled: true,
      state,
      sessions,
      workspaces,
      environments,
      panelToken: 0,
      refreshPanel: vi.fn(),
      retryBoardRead: vi.fn(),
      capabilities: null,
      board: { sessionId: null, workspace: null, root: null, noProject: true, pending: false },
    },
  };
  const useWiring = vi.fn((_slots: unknown) => wiring);
  const controller = {
    applyRightbar: vi.fn(),
    releaseRightbar: vi.fn(),
    toggleRightbar: vi.fn(),
    setExpanded: vi.fn(),
    openPanel: vi.fn(),
    goToPanel: vi.fn(),
    closeDetail: vi.fn(),
    openMarket: vi.fn(),
    buildModule: vi.fn(),
    units,
    manifestReads: {} as never,
    useRightbar: hookOf(state),
    usePanelActive: hookOf(false),
    useWiring,
    getSnapshot: () => state,
    subscribe: () => () => undefined,
    setColumn: vi.fn(),
    openDetail: vi.fn(),
    dispose: vi.fn(),
  } satisfies RightbarController;
  const props: RightbarProps = {
    t,
    width: 420,
    viewportWidth: 1280,
    canShow: true,
    useEnvironments: hookOf(environments),
    useSessions: hookOf(sessions),
    useWorkspaces: hookOf(workspaces),
    rightbar: controller,
  };
  return { props, controller, useWiring };
}

describe('右栏组件 · controller 渲染', () => {
  it('★ 只从 controller 取接线与状态：展开时挂上已打开标记，无项目时落到空态', () => {
    const { props, controller, useWiring } = fixture();
    const html = renderToStaticMarkup(h(Rightbar, props));

    expect(useWiring).toHaveBeenCalledTimes(1);
    expect(useWiring.mock.calls[0]?.[0]).toMatchObject({
      t: props.t,
      rightbar: controller,
      useSessions: props.useSessions,
      useWorkspaces: props.useWorkspaces,
      useEnvironments: props.useEnvironments,
    });
    expect(html).toContain('wb-rightbar');
    expect(html).toContain('data-wb-open=""');
    expect(html).toContain('aria-label="rightbar.label"');
    expect(html).toContain('rightbar.noProject');
    expect(controller.setExpanded).not.toHaveBeenCalled();
    expect(controller.openMarket).not.toHaveBeenCalled();
  });

  it('收起时不再挂打开标记，宽度照给的像素走', () => {
    const { props, controller } = fixture();
    const scene = controller.useWiring(props);
    vi.mocked(controller.useWiring).mockReturnValue({
      ...scene,
      board: {
        ...scene.board,
        state: { expanded: false, column: 'workbench', trail: [{ kind: 'board' }], detail: null },
      },
    });
    const html = renderToStaticMarkup(h(Rightbar, props));

    expect(html).not.toContain('data-wb-open=""');
    expect(html).toContain('width:420px');
  });
});