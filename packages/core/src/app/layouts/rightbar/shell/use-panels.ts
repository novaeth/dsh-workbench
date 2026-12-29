import { useEffect, useState, useSyncExternalStore } from 'react';
import { apiGet } from '@dsh-workbench/shared';
import { PANELS_FACT } from '@dsh-workbench/shared/contract/facts';
import {
  PANELS_ROUTE,
  type PanelPluginView as PanelPluginUnit,
  type PanelUnitView as PanelUnit,
  type PanelsPayload,
} from '@dsh-workbench/shared/contract/protocol/panels';

import { subscribeFactRevision } from '@/shared/hooks/data/use-facts';
import type { EnvironmentView, SessionsSnapshot, WorkspaceSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import { currentContextOf } from '@/app/layouts/current-context';
import {
  createPanelBoardStore,
  type PanelBoardRead,
  type PanelBoardReadResponse,
  type PanelBoardStore,
  type PanelBoardView,
} from '../board/panel-board-store';

export type { PanelPluginUnit, PanelUnit };

export type { PanelBoardRead, PanelBoardView } from '../board/panel-board-store';
export { shouldDropPanels } from '../board/panel-board-store';

function readPanels(workspace: string | null): Promise<PanelBoardReadResponse> {
  return apiGet<PanelsPayload>(PANELS_ROUTE, workspace === null ? {} : { path: workspace });
}

export function useEnabledUnitsState(
  refreshToken: number,
  workspace: string | null,
  active = true,
): PanelBoardRead {
  const [store] = useState<PanelBoardStore>(() =>
    createPanelBoardStore({
      read: readPanels,
      subscribeFact: (listener) => subscribeFactRevision(PANELS_FACT, listener),
    }),
  );
  useEffect(() => {
    store.sync({ refreshToken, workspace, active });
  }, [store, refreshToken, workspace, active]);
  useEffect(() => () => store.dispose(), [store]);
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

export function useEnabledUnits(
  refreshToken: number,
  workspace: string | null,
): PanelBoardView | null {
  return useEnabledUnitsState(refreshToken, workspace).board;
}

export function useBoardWorkspace(
  workspaces: WorkspaceSnapshot,
  sessions: SessionsSnapshot,
  environments: readonly EnvironmentView[] = [],
): {
  readonly workspace: WorkspaceView | null;
  readonly path: string | null;
  readonly noProject: boolean;
  readonly pending: boolean;
} {
  if (workspaces.phase === 'pending' || sessions.phase === 'pending') {
    return { workspace: null, path: null, noProject: false, pending: true };
  }
  const context = currentContextOf({
    workspaces: workspaces.items,
    sessions,
    environments,
  });
  return {
    workspace: context.workspace,
    path: context.root,
    noProject: context.sessionId !== null && context.workspace === null && context.root === null,
    pending: false,
  };
}
